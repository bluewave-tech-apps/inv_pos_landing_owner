import crypto from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import postgres from 'postgres'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { getServerEnv } from '@/server/env'
import {
  handleUpdatePassword,
  requireStaffPermission,
  resolveAuthenticatedPlatformContext,
  resolveCurrentPlatformSession,
} from '@/server/functions/auth.server'
import {
  getPlatformSettingsHandler,
  inviteOrUpdatePlatformUserHandler,
  listAuditLogsHandler,
  listPlatformUsersHandler,
  listRolesAndPermissionsHandler,
  setUserPermissionOverrideHandler,
  updatePlatformSettingsHandler,
  updateRolePermissionsHandler,
} from '@/server/functions/rbac.server'
import { AuthenticationError, AuthorizationError, ConflictError } from '@/server/middleware/error'
import { createSupabaseAdminClient } from '@/server/supabase'
import type { Database } from '@/types/database.types'

const env = getServerEnv()
const sql = postgres(env.DIRECT_URL ?? env.DATABASE_URL, { max: 2 })
const admin = createSupabaseAdminClient()

const PREFIX = '__t044_'
const PASSWORD = 'TestPassword!2026#'

interface TestUserRecord {
  authUserId: string
  platformUserId: string | null
  email: string
  accessToken: string
}

const createdAuthUserIds: string[] = []
const createdPlatformUserIds: string[] = []

let operationalUser: TestUserRecord
let disabledStaffUser: TestUserRecord
let appOwnerUser: TestUserRecord
let sysAdminUser: TestUserRecord
let extraStaffUser: TestUserRecord

function createAuthedClient(accessToken: string) {
  return createClient<Database, 'bluewave_core'>(env.VITE_SUPABASE_URL, env.supabaseAnonKey, {
    db: { schema: 'bluewave_core' },
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    },
  })
}

async function signInAndGetToken(email: string): Promise<string> {
  const client = createClient<Database, 'bluewave_core'>(
    env.VITE_SUPABASE_URL,
    env.supabaseAnonKey,
    {
      db: { schema: 'bluewave_core' },
      auth: { persistSession: false, autoRefreshToken: false },
    },
  )
  const { data, error } = await client.auth.signInWithPassword({ email, password: PASSWORD })
  if (error || !data.session?.access_token) {
    throw new Error(`Failed to sign in test user ${email}: ${error?.message}`)
  }
  return data.session.access_token
}

async function createAuthAndStaffUser(opts: {
  slug: string
  roleCode: string | null
  isActive?: boolean
  status?: 'invited' | 'active' | 'suspended' | 'deactivated'
}): Promise<TestUserRecord> {
  const email = `${PREFIX}${opts.slug}_${crypto.randomBytes(3).toString('hex')}@example.com`
  const { data: authRes, error: authErr } = await admin.auth.admin.createUser({
    email,
    password: PASSWORD,
    email_confirm: true,
  })
  if (authErr || !authRes.user) {
    throw new Error(`Failed creating auth user ${email}: ${authErr?.message}`)
  }
  createdAuthUserIds.push(authRes.user.id)

  let platformUserId: string | null = null
  if (opts.roleCode !== null) {
    const [pu] = await sql<{ id: string }[]>`
      INSERT INTO bluewave_core.platform_users (auth_user_id, email, full_name, status, is_active)
      VALUES (${authRes.user.id}, ${email}, ${`T044 ${opts.slug}`}, ${opts.status ?? 'active'}, ${opts.isActive ?? true})
      RETURNING id
    `
    platformUserId = pu!.id
    createdPlatformUserIds.push(platformUserId)

    const [roleRow] = await sql<{ id: string }[]>`
      SELECT id FROM bluewave_core.platform_roles WHERE code = ${opts.roleCode}
    `
    if (!roleRow) {
      throw new Error(`Missing seeded role ${opts.roleCode}`)
    }
    await sql`
      INSERT INTO bluewave_core.platform_user_roles (platform_user_id, role_id)
      VALUES (${platformUserId}, ${roleRow.id})
    `
  }

  const accessToken = await signInAndGetToken(email)
  return {
    authUserId: authRes.user.id,
    platformUserId,
    email,
    accessToken,
  }
}

async function cleanupFixtures() {
  if (createdPlatformUserIds.length > 0) {
    await sql`
      DELETE FROM bluewave_core.platform_user_permission_overrides
      WHERE platform_user_id IN ${sql(createdPlatformUserIds)}
    `
    await sql`
      DELETE FROM bluewave_core.platform_user_roles
      WHERE platform_user_id IN ${sql(createdPlatformUserIds)}
    `
  }
  await sql.begin(async (tx) => {
    await tx`SET LOCAL session_replication_role = 'replica'`
    await tx`
      DELETE FROM bluewave_core.platform_audit_logs
      WHERE metadata::text LIKE ${`%${PREFIX}%`}
         OR after_data::text LIKE ${`%${PREFIX}%`}
         OR before_data::text LIKE ${`%${PREFIX}%`}
    `
    if (createdPlatformUserIds.length > 0) {
      await tx`
        DELETE FROM bluewave_core.platform_audit_logs
        WHERE actor_platform_user_id IN ${tx(createdPlatformUserIds)}
      `
    }
  })

  await sql`
    DELETE FROM bluewave_core.platform_user_roles
    WHERE platform_user_id IN (
      SELECT id FROM bluewave_core.platform_users WHERE email LIKE ${`${PREFIX}%`}
    )
  `
  await sql`
    DELETE FROM bluewave_core.platform_users WHERE email LIKE ${`${PREFIX}%`}
  `

  for (const uid of createdAuthUserIds) {
    await admin.auth.admin.deleteUser(uid).catch(() => {})
  }
}

beforeAll(async () => {
  await sql`DELETE FROM bluewave_core.platform_users WHERE email LIKE ${`${PREFIX}%`}`

  operationalUser = await createAuthAndStaffUser({
    slug: 'operational_tenant_user',
    roleCode: null,
  })
  disabledStaffUser = await createAuthAndStaffUser({
    slug: 'suspended_staff',
    roleCode: 'support_agent',
    isActive: false,
    status: 'suspended',
  })
  appOwnerUser = await createAuthAndStaffUser({
    slug: 'app_owner',
    roleCode: 'app_owner',
  })
  sysAdminUser = await createAuthAndStaffUser({
    slug: 'sys_admin',
    roleCode: 'sys_admin',
  })
  extraStaffUser = await createAuthAndStaffUser({
    slug: 'auditor_staff',
    roleCode: 'auditor',
  })
})

afterAll(async () => {
  try {
    await cleanupFixtures()
  } finally {
    await sql.end({ timeout: 5 })
  }
})

describe('US3 internal platform auth, identity separation & RBAC enforcement (T044)', () => {
  it('rejects anonymous requests with AuthenticationError (401) and unauthenticated session state', async () => {
    const anonClient = createClient<Database, 'bluewave_core'>(
      env.VITE_SUPABASE_URL,
      env.supabaseAnonKey,
      {
        db: { schema: 'bluewave_core' },
        auth: { persistSession: false, autoRefreshToken: false },
      },
    )

    const sessionRes = await resolveCurrentPlatformSession(anonClient)
    expect(sessionRes).toEqual({ authenticated: false, reason: 'UNAUTHENTICATED' })

    await expect(resolveAuthenticatedPlatformContext(anonClient)).rejects.toBeInstanceOf(
      AuthenticationError,
    )
  })

  it('strictly excludes operational auth.users without platform_users record (403 NOT_PLATFORM_STAFF) and blocks RLS', async () => {
    const opClient = createAuthedClient(operationalUser.accessToken)

    const sessionRes = await resolveCurrentPlatformSession(opClient)
    expect(sessionRes).toMatchObject({
      authenticated: false,
      reason: 'NOT_PLATFORM_STAFF',
      authUser: { id: operationalUser.authUserId, email: operationalUser.email },
    })

    let caught: unknown
    try {
      await resolveAuthenticatedPlatformContext(opClient)
    } catch (err) {
      caught = err
    }
    expect(caught).toBeInstanceOf(AuthorizationError)
    expect((caught as AuthorizationError).statusCode).toBe(403)
    expect((caught as AuthorizationError).code).toBe('NOT_PLATFORM_STAFF')

    // Verify Postgres RLS blocks operational user from base tables
    const { data: settingsRows } = await opClient.from('platform_settings').select('id')
    expect(settingsRows ?? []).toHaveLength(0)

    const { data: usersRows } = await opClient.from('platform_users').select('id')
    expect(usersRows ?? []).toHaveLength(0)
  })

  it('rejects suspended/inactive platform_users accounts from control-plane access', async () => {
    const suspendedClient = createAuthedClient(disabledStaffUser.accessToken)
    const sessionRes = await resolveCurrentPlatformSession(suspendedClient)
    expect(sessionRes).toMatchObject({
      authenticated: false,
      reason: 'NOT_PLATFORM_STAFF',
    })
    await expect(resolveAuthenticatedPlatformContext(suspendedClient)).rejects.toMatchObject({
      statusCode: 403,
      code: 'NOT_PLATFORM_STAFF',
    })
  })

  it('allows app_owner registrations.approve and registrations.reject while denying audit.view, and denies auditor registration approvals at server RBAC and Postgres RLS layers', async () => {
    const appOwnerClient = createAuthedClient(appOwnerUser.accessToken)
    const sessionRes = await resolveCurrentPlatformSession(appOwnerClient)
    expect(sessionRes.authenticated).toBe(true)
    if (!sessionRes.authenticated) return

    expect(sessionRes.session.permissions).toContain('dashboard.view')
    expect(sessionRes.session.permissions).toContain('registrations.view')
    expect(sessionRes.session.permissions).toContain('registrations.approve')
    expect(sessionRes.session.permissions).toContain('registrations.reject')
    expect(sessionRes.session.permissions).not.toContain('audit.view')

    const ctx = await resolveAuthenticatedPlatformContext(appOwnerClient)
    expect(() => requireStaffPermission(ctx, 'registrations.approve')).not.toThrow()
    expect(() => requireStaffPermission(ctx, 'registrations.reject')).not.toThrow()
    await expect(listAuditLogsHandler(ctx, {})).rejects.toMatchObject({
      statusCode: 403,
      code: 'PERMISSION_DENIED',
    })

    // Postgres RLS check via authenticated app_owner client
    const { data: auditRows } = await appOwnerClient
      .from('platform_audit_logs')
      .select('id')
      .limit(5)
    expect(auditRows ?? []).toHaveLength(0)

    const { data: rlsApprove } = await appOwnerClient.rpc('has_platform_permission', {
      p_permission_code: 'registrations.approve',
    })
    expect(rlsApprove).toBe(true)

    const { data: rlsReject } = await appOwnerClient.rpc('has_platform_permission', {
      p_permission_code: 'registrations.reject',
    })
    expect(rlsReject).toBe(true)

    // Non-approver role (auditor) remains denied at both server RBAC and Postgres RLS layers
    const auditorClient = createAuthedClient(extraStaffUser.accessToken)
    const auditorCtx = await resolveAuthenticatedPlatformContext(auditorClient)
    expect(() => requireStaffPermission(auditorCtx, 'registrations.approve')).toThrow(
      AuthorizationError,
    )
    expect(() => requireStaffPermission(auditorCtx, 'registrations.reject')).toThrow(
      AuthorizationError,
    )

    const { data: auditorRlsApprove } = await auditorClient.rpc('has_platform_permission', {
      p_permission_code: 'registrations.approve',
    })
    expect(auditorRlsApprove).toBe(false)
  })

  it('allows sys_admin full RBAC management, permission overrides (deny > allow), typed settings updates, and audit visibility', async () => {
    const sysAdminClient = createAuthedClient(sysAdminUser.accessToken)
    const sysCtx = await resolveAuthenticatedPlatformContext(sysAdminClient)

    // 1. List platform users & roles
    const usersList = await listPlatformUsersHandler(sysCtx)
    expect(usersList.users.some((u) => u.id === sysAdminUser.platformUserId)).toBe(true)

    const rbacMatrix = await listRolesAndPermissionsHandler(sysCtx)
    expect(rbacMatrix.roles.length).toBeGreaterThanOrEqual(6)
    expect(rbacMatrix.permissions.length).toBeGreaterThan(20)

    // 2. Grant & verify override on extraStaffUser (auditor normally lacks settings.update, grant allow then deny)
    const settingsUpdatePerm = rbacMatrix.permissions.find((p) => p.code === 'settings.update')
    expect(settingsUpdatePerm).toBeDefined()

    await setUserPermissionOverrideHandler(sysCtx, {
      platformUserId: extraStaffUser.platformUserId!,
      permissionId: settingsUpdatePerm!.id,
      effect: 'allow',
      reason: `${PREFIX} temporary settings grant`,
      expiresAt: null,
    })

    const auditorClient = createAuthedClient(extraStaffUser.accessToken)
    const auditorCtxAllowed = await resolveAuthenticatedPlatformContext(auditorClient)
    expect(auditorCtxAllowed.permissions.has('settings.update')).toBe(true)

    // Now test explicit deny override taking precedence
    const dashboardViewPerm = rbacMatrix.permissions.find((p) => p.code === 'dashboard.view')!
    await setUserPermissionOverrideHandler(sysCtx, {
      platformUserId: extraStaffUser.platformUserId!,
      permissionId: dashboardViewPerm.id,
      effect: 'deny',
      reason: `${PREFIX} temporary dashboard deny`,
      expiresAt: null,
    })
    const auditorCtxDenied = await resolveAuthenticatedPlatformContext(auditorClient)
    expect(auditorCtxDenied.permissions.has('dashboard.view')).toBe(false)

    // Remove overrides
    await setUserPermissionOverrideHandler(sysCtx, {
      platformUserId: extraStaffUser.platformUserId!,
      permissionId: settingsUpdatePerm!.id,
      effect: 'remove',
      reason: `${PREFIX} cleanup`,
    })
    await setUserPermissionOverrideHandler(sysCtx, {
      platformUserId: extraStaffUser.platformUserId!,
      permissionId: dashboardViewPerm.id,
      effect: 'remove',
      reason: `${PREFIX} cleanup`,
    })

    // 3. Prevent removing roles.manage from sys_admin role
    const sysAdminRole = rbacMatrix.roles.find((r) => r.code === 'sys_admin')!
    await expect(
      updateRolePermissionsHandler(sysCtx, {
        roleId: sysAdminRole.id,
        permissionIds: [],
      }),
    ).rejects.toBeInstanceOf(ConflictError)

    // 4. Invite/update platform user & audit logs
    const updatedStaff = await inviteOrUpdatePlatformUserHandler(sysCtx, {
      platformUserId: extraStaffUser.platformUserId!,
      email: extraStaffUser.email,
      fullName: `${PREFIX}Updated Auditor Name`,
      status: 'active',
      isActive: true,
      roleIds: [rbacMatrix.roles.find((r) => r.code === 'auditor')!.id],
    })
    expect(updatedStaff.fullName).toBe(`${PREFIX}Updated Auditor Name`)

    // 5. Read and update typed platform settings cleanly (and restore)
    const currentSettings = await getPlatformSettingsHandler(sysCtx)
    const originalTrialDays = currentSettings.default_trial_days
    const updatedSettings = await updatePlatformSettingsHandler(sysCtx, {
      platformName: currentSettings.platform_name,
      defaultCurrencyCode: currentSettings.default_currency_code,
      defaultTimezone: currentSettings.default_timezone,
      defaultLocale: currentSettings.default_locale,
      supportedLocales: currentSettings.supported_locales,
      defaultTrialDays: originalTrialDays + 1,
      gracePeriodDays: currentSettings.grace_period_days,
      paymentRetryMaxAttempts: currentSettings.payment_retry_max_attempts,
      paymentRetryIntervalHours: currentSettings.payment_retry_interval_hours,
      cancellationPolicy: currentSettings.cancellation_policy as
        | 'end_of_period'
        | 'immediate'
        | 'configurable',
      defaultInvoiceDueDays: currentSettings.default_invoice_due_days,
      invoiceNumberPrefix: currentSettings.invoice_number_prefix,
      supportEmail: currentSettings.support_email,
      supportPhone: currentSettings.support_phone,
      emailFromName: currentSettings.email_from_name,
      emailFromAddress: currentSettings.email_from_address,
      usageOveragePolicy: currentSettings.usage_overage_policy as
        | 'bill_overage'
        | 'block'
        | 'notify_only',
    })
    expect(updatedSettings.default_trial_days).toBe(originalTrialDays + 1)

    // Restore trial days
    await updatePlatformSettingsHandler(sysCtx, {
      platformName: currentSettings.platform_name,
      defaultCurrencyCode: currentSettings.default_currency_code,
      defaultTimezone: currentSettings.default_timezone,
      defaultLocale: currentSettings.default_locale,
      supportedLocales: currentSettings.supported_locales,
      defaultTrialDays: originalTrialDays,
      gracePeriodDays: currentSettings.grace_period_days,
      paymentRetryMaxAttempts: currentSettings.payment_retry_max_attempts,
      paymentRetryIntervalHours: currentSettings.payment_retry_interval_hours,
      cancellationPolicy: currentSettings.cancellation_policy as
        | 'end_of_period'
        | 'immediate'
        | 'configurable',
      defaultInvoiceDueDays: currentSettings.default_invoice_due_days,
      invoiceNumberPrefix: currentSettings.invoice_number_prefix,
      supportEmail: currentSettings.support_email,
      supportPhone: currentSettings.support_phone,
      emailFromName: currentSettings.email_from_name,
      emailFromAddress: currentSettings.email_from_address,
      usageOveragePolicy: currentSettings.usage_overage_policy as
        | 'bill_overage'
        | 'block'
        | 'notify_only',
    })

    // 6. Verify sys_admin can view audit logs
    const logs = await listAuditLogsHandler(sysCtx, { moduleCode: 'settings', pageSize: 10 })
    expect(logs.items.some((l) => l.action === 'settings.updated')).toBe(true)
  })

  it('authenticates default seeded sys_admin (admin@bluewavetech.io) with full permissions', async () => {
    const defaultAdminClient = createClient<Database, 'bluewave_core'>(
      env.VITE_SUPABASE_URL,
      env.supabaseAnonKey,
      {
        db: { schema: 'bluewave_core' },
        auth: { persistSession: false, autoRefreshToken: false },
      },
    )

    const adminEmail = process.env.TEST_ADMIN_EMAIL ?? 'admin@bluewavetech.io'
    const adminPassword = process.env.TEST_ADMIN_PASSWORD ?? 'BlueWaveAdmin!2026'

    const { data: signInData, error: signInErr } = await defaultAdminClient.auth.signInWithPassword(
      {
        email: adminEmail,
        password: adminPassword,
      },
    )
    expect(signInErr).toBeNull()
    expect(signInData.user?.email).toBe(adminEmail)

    const sessionRes = await resolveCurrentPlatformSession(defaultAdminClient)
    expect(sessionRes.authenticated).toBe(true)
    if (!sessionRes.authenticated) return

    expect(sessionRes.session.platformUser.roles.some((r) => r.code === 'sys_admin')).toBe(true)
    expect(sessionRes.session.permissions).toContain('platform_users.manage')
    expect(sessionRes.session.permissions).toContain('registrations.approve')
    expect(sessionRes.session.permissions).toContain('roles.manage')
    expect(sessionRes.session.permissions).toContain('audit.view')
  })

  it('activates invited active staff on handleUpdatePassword while leaving suspended staff blocked', async () => {
    const invitedStaff = await createAuthAndStaffUser({
      slug: 'invited_app_owner',
      roleCode: 'app_owner',
      status: 'invited',
      isActive: true,
    })

    const invitedClient = createClient<Database, 'bluewave_core'>(
      env.VITE_SUPABASE_URL,
      env.supabaseAnonKey,
      {
        db: { schema: 'bluewave_core' },
        auth: { persistSession: false, autoRefreshToken: false },
      },
    )
    const { error: invSignInErr } = await invitedClient.auth.signInWithPassword({
      email: invitedStaff.email,
      password: PASSWORD,
    })
    expect(invSignInErr).toBeNull()

    // Before password setup, invited user is still blocked
    const beforeSession = await resolveCurrentPlatformSession(invitedClient)
    expect(beforeSession).toMatchObject({
      authenticated: false,
      reason: 'NOT_PLATFORM_STAFF',
    })

    // Completing password setup transitions status: 'invited' -> 'active' and logs audit event
    const updateRes = await handleUpdatePassword(invitedClient, 'UpdatedStaffPass!2026#')
    expect(updateRes).toEqual({ ok: true, activated: true })

    const afterSession = await resolveCurrentPlatformSession(invitedClient)
    expect(afterSession.authenticated).toBe(true)
    if (afterSession.authenticated) {
      expect(afterSession.session.platformUser.status).toBe('active')
      expect(afterSession.session.permissions).toContain('registrations.approve')
    }

    const [auditRow] = await sql<{ action: string }[]>`
      SELECT action
      FROM bluewave_core.platform_audit_logs
      WHERE entity_id = ${invitedStaff.platformUserId}
        AND action = 'platform_user.invite_activated'
      ORDER BY created_at DESC
      LIMIT 1
    `
    expect(auditRow?.action).toBe('platform_user.invite_activated')

    // Suspended staff member updating password must NOT be activated
    const suspendedClient = createClient<Database, 'bluewave_core'>(
      env.VITE_SUPABASE_URL,
      env.supabaseAnonKey,
      {
        db: { schema: 'bluewave_core' },
        auth: { persistSession: false, autoRefreshToken: false },
      },
    )
    const { error: suspSignInErr } = await suspendedClient.auth.signInWithPassword({
      email: disabledStaffUser.email,
      password: PASSWORD,
    })
    expect(suspSignInErr).toBeNull()

    const suspUpdateRes = await handleUpdatePassword(suspendedClient, 'SuspendedPass!2026#')
    expect(suspUpdateRes).toEqual({ ok: true, activated: false })

    const suspAfter = await resolveCurrentPlatformSession(suspendedClient)
    expect(suspAfter).toMatchObject({
      authenticated: false,
      reason: 'NOT_PLATFORM_STAFF',
    })
  })
})
