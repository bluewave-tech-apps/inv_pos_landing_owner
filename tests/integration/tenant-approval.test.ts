import crypto from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import postgres from 'postgres'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { getServerEnv } from '@/server/env'
import { resolveAuthenticatedPlatformContext } from '@/server/functions/auth.server'
import {
  approveRegistrationRequestHandler,
  rejectRegistrationRequestHandler,
} from '@/server/functions/registrations.server'
import {
  changeTenantStatusHandler,
  togglePublicReferenceHandler,
} from '@/server/functions/tenants.server'
import { AuthorizationError, ValidationError } from '@/server/middleware/error'
import { PUBLIC_SUPER_ADMIN_ROLE_KEY } from '@/server/services/workspace-provisioning.server'
import { createSupabaseAdminClient } from '@/server/supabase'
import type { Database } from '@/types/database.types'

const env = getServerEnv()
const sql = postgres(env.DIRECT_URL ?? env.DATABASE_URL, { max: 2 })
const admin = createSupabaseAdminClient()

const PREFIX = '__t052_'
const PASSWORD = 'TestPassword!2026#'

const createdAuthUserIds: string[] = []
const createdPlatformUserIds: string[] = []
const createdRequestIds: string[] = []
const createdTenantIds: string[] = []
const createdTenantSchemas: string[] = []
const createdProvisionedEmails: string[] = []

let sysAdminContext: Awaited<ReturnType<typeof resolveAuthenticatedPlatformContext>>
let appOwnerContext: Awaited<ReturnType<typeof resolveAuthenticatedPlatformContext>>
let salesManagerContext: Awaited<ReturnType<typeof resolveAuthenticatedPlatformContext>>
let seededActivityId = ''
let seededProductId = ''
let seededCountryId = ''

async function createStaffContext(roleCode: 'sys_admin' | 'app_owner' | 'sales_manager') {
  const email = `${PREFIX}${roleCode}_${crypto.randomBytes(3).toString('hex')}@example.com`
  const { data: authRes, error } = await admin.auth.admin.createUser({
    email,
    password: PASSWORD,
    email_confirm: true,
  })
  if (error || !authRes.user) {
    throw new Error(`Failed creating auth user: ${error?.message}`)
  }
  createdAuthUserIds.push(authRes.user.id)

  const [pu] = await sql<{ id: string }[]>`
    INSERT INTO bluewave_core.platform_users (auth_user_id, email, full_name, status, is_active)
    VALUES (${authRes.user.id}, ${email}, ${`T052 ${roleCode}`}, 'active', true)
    RETURNING id
  `
  createdPlatformUserIds.push(pu!.id)

  const [roleRow] = await sql<{ id: string }[]>`
    SELECT id FROM bluewave_core.platform_roles WHERE code = ${roleCode}
  `
  await sql`
    INSERT INTO bluewave_core.platform_user_roles (platform_user_id, role_id)
    VALUES (${pu!.id}, ${roleRow!.id})
  `

  const client = createClient<Database, 'bluewave_core'>(
    env.VITE_SUPABASE_URL,
    env.supabaseAnonKey,
    {
      db: { schema: 'bluewave_core' },
      auth: { persistSession: false, autoRefreshToken: false },
    },
  )
  const signIn = await client.auth.signInWithPassword({ email, password: PASSWORD })
  if (signIn.error || !signIn.data.session?.access_token) {
    throw new Error(`Sign-in failed: ${signIn.error?.message}`)
  }

  const authed = createClient<Database, 'bluewave_core'>(
    env.VITE_SUPABASE_URL,
    env.supabaseAnonKey,
    {
      db: { schema: 'bluewave_core' },
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: `Bearer ${signIn.data.session.access_token}` } },
    },
  )

  return resolveAuthenticatedPlatformContext(authed)
}

async function createPendingRequest(
  tag: string,
  firstName = 'Owner',
  lastName = 'Contact',
): Promise<string> {
  const code = `BW-REQ-T052-${tag}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`
  const email = `${PREFIX}${tag}_${crypto.randomBytes(2).toString('hex')}@example.com`
  createdProvisionedEmails.push(email)
  const [req] = await sql<{ id: string }[]>`
    INSERT INTO bluewave_core.tenant_registration_requests (
      request_code, company_name, first_name, last_name, contact_name, email, phone, country_id, status
    )
    VALUES (
      ${code},
      ${`${PREFIX}Company ${tag}`},
      ${firstName},
      ${lastName},
      ${`${firstName} ${lastName}`},
      ${email},
      '+15550001122',
      ${seededCountryId},
      'pending'
    )
    RETURNING id
  `
  const reqId = req!.id
  createdRequestIds.push(reqId)

  await sql`
    INSERT INTO bluewave_core.tenant_registration_request_activities (request_id, business_activity_id)
    VALUES (${reqId}, ${seededActivityId})
  `
  await sql`
    INSERT INTO bluewave_core.tenant_registration_request_products (request_id, product_id)
    VALUES (${reqId}, ${seededProductId})
  `
  await sql`
    INSERT INTO bluewave_core.tenant_registration_request_history (request_id, from_status, to_status, note)
    VALUES (${reqId}, NULL, 'pending', 'Seeded for T052')
  `
  return reqId
}

async function cleanup() {
  // Drop each cloned tenant schema in its own transaction to stay well within max_locks_per_transaction
  const schemasToDrop = new Set<string>(createdTenantSchemas)
  if (createdTenantIds.length > 0) {
    const tenantRows = await sql<
      { owner_auth_user_id: string | null; tenant_schema_name: string | null }[]
    >`
      SELECT owner_auth_user_id, tenant_schema_name
      FROM bluewave_core.tenants
      WHERE id IN ${sql(createdTenantIds)}
    `
    for (const row of tenantRows) {
      if (row.owner_auth_user_id) {
        createdAuthUserIds.push(row.owner_auth_user_id)
      }
      if (row.tenant_schema_name) {
        schemasToDrop.add(row.tenant_schema_name)
      }
    }
  }

  for (const schemaName of schemasToDrop) {
    if (/^tenant_[a-z0-9][a-z0-9_]*$/.test(schemaName)) {
      await sql.unsafe(`DROP SCHEMA IF EXISTS "${schemaName}" CASCADE`)
    }
  }

  await sql.begin(async (tx) => {
    await tx`SET LOCAL session_replication_role = 'replica'`

    if (createdProvisionedEmails.length > 0) {
      const empRows = await tx<
        { id: string; auth_user_id: string | null; primary_branch_id: string }[]
      >`
        SELECT id, auth_user_id, primary_branch_id
        FROM public.employees
        WHERE email IN ${tx(createdProvisionedEmails)}
      `
      for (const emp of empRows) {
        if (emp.auth_user_id) {
          createdAuthUserIds.push(emp.auth_user_id)
        }
      }
      const empIds = empRows.map((e) => e.id)
      const branchIds = empRows.map((e) => e.primary_branch_id)
      if (empIds.length > 0) {
        await tx`DELETE FROM public.employee_role_assignments WHERE employee_id IN ${tx(empIds)}`
        await tx`DELETE FROM public.employees WHERE id IN ${tx(empIds)}`
      }
      if (branchIds.length > 0) {
        const branches = await tx<{ company_id: string }[]>`
          SELECT DISTINCT company_id FROM public.branches WHERE id IN ${tx(branchIds)}
        `
        await tx`DELETE FROM public.branches WHERE id IN ${tx(branchIds)}`
        const companyIds = branches.map((b) => b.company_id)
        if (companyIds.length > 0) {
          await tx`DELETE FROM public.companies WHERE id IN ${tx(companyIds)}`
        }
      }
    }

    if (createdTenantIds.length > 0) {
      await tx`DELETE FROM bluewave_core.platform_audit_logs WHERE entity_id IN ${tx(createdTenantIds)}`
      await tx`DELETE FROM bluewave_core.tenant_status_history WHERE tenant_id IN ${tx(createdTenantIds)}`
      await tx`DELETE FROM bluewave_core.tenant_onboarding_steps WHERE tenant_id IN ${tx(createdTenantIds)}`
      await tx`DELETE FROM bluewave_core.tenant_products WHERE tenant_id IN ${tx(createdTenantIds)}`
      await tx`DELETE FROM bluewave_core.tenant_business_activities WHERE tenant_id IN ${tx(createdTenantIds)}`
      await tx`DELETE FROM bluewave_core.tenant_deployments WHERE tenant_id IN ${tx(createdTenantIds)}`
      await tx`DELETE FROM bluewave_core.tenant_contacts WHERE tenant_id IN ${tx(createdTenantIds)}`
      await tx`DELETE FROM bluewave_core.tenant_settings WHERE tenant_id IN ${tx(createdTenantIds)}`
    }

    if (createdRequestIds.length > 0) {
      const evtRows = await tx<{ id: string }[]>`
        SELECT id FROM bluewave_core.notification_events
        WHERE entity_id IN ${tx(createdRequestIds)}
      `
      const evtIds = evtRows.map((e) => e.id)
      if (evtIds.length > 0) {
        const notifRows = await tx<{ id: string }[]>`
          SELECT id FROM bluewave_core.notifications
          WHERE event_id IN ${tx(evtIds)}
        `
        const notifIds = notifRows.map((n) => n.id)
        if (notifIds.length > 0) {
          await tx`DELETE FROM bluewave_core.notification_delivery_logs WHERE notification_id IN ${tx(notifIds)}`
          await tx`DELETE FROM bluewave_core.notification_recipients WHERE notification_id IN ${tx(notifIds)}`
          await tx`DELETE FROM bluewave_core.notifications WHERE id IN ${tx(notifIds)}`
        }
        await tx`DELETE FROM bluewave_core.notification_events WHERE id IN ${tx(evtIds)}`
      }
      await tx`DELETE FROM bluewave_core.platform_audit_logs WHERE entity_id IN ${tx(createdRequestIds)}`
      await tx`DELETE FROM bluewave_core.tenant_registration_request_history WHERE request_id IN ${tx(createdRequestIds)}`
      await tx`DELETE FROM bluewave_core.tenant_registration_request_products WHERE request_id IN ${tx(createdRequestIds)}`
      await tx`DELETE FROM bluewave_core.tenant_registration_request_activities WHERE request_id IN ${tx(createdRequestIds)}`
      await tx`DELETE FROM bluewave_core.tenant_registration_requests WHERE id IN ${tx(createdRequestIds)}`
    }

    if (createdTenantIds.length > 0) {
      await tx`DELETE FROM bluewave_core.tenants WHERE id IN ${tx(createdTenantIds)}`
    }

    if (createdPlatformUserIds.length > 0) {
      await tx`DELETE FROM bluewave_core.platform_audit_logs WHERE actor_platform_user_id IN ${tx(createdPlatformUserIds)}`
      await tx`DELETE FROM bluewave_core.platform_user_roles WHERE platform_user_id IN ${tx(createdPlatformUserIds)}`
      await tx`DELETE FROM bluewave_core.platform_users WHERE id IN ${tx(createdPlatformUserIds)}`
    }
  })

  for (const authId of new Set(createdAuthUserIds)) {
    await admin.auth.admin.deleteUser(authId).catch(() => {})
  }
}

beforeAll(async () => {
  const [country] = await sql<{ id: string }[]>`
    SELECT id FROM bluewave_core.countries WHERE is_active = true LIMIT 1
  `
  const [activity] = await sql<{ id: string }[]>`
    SELECT id FROM bluewave_core.business_activities WHERE is_active = true LIMIT 1
  `
  const [product] = await sql<{ id: string }[]>`
    SELECT id FROM bluewave_core.products
    WHERE status = 'published' AND is_public_visible = true AND code NOT LIKE '__t%'
    ORDER BY code ASC
    LIMIT 1
  `
  seededCountryId = country!.id
  seededActivityId = activity!.id
  seededProductId = product!.id

  sysAdminContext = await createStaffContext('sys_admin')
  appOwnerContext = await createStaffContext('app_owner')
  salesManagerContext = await createStaffContext('sales_manager')
})

afterAll(async () => {
  try {
    await cleanup()
  } finally {
    await sql.end({ timeout: 5 })
  }
}, 60_000)

describe('US4 registration approval idempotency & tenant lifecycle (T052)', () => {
  it('approves a pending registration idempotently (concurrent + sequential) as sys_admin creating exactly 1 tenant, dedicated tenant schema, auth user, company, branch, employee, and super_admin assignment', async () => {
    const reqId = await createPendingRequest('idemp', 'Sarah', 'Connor')

    const [first, second] = await Promise.all([
      approveRegistrationRequestHandler(sysAdminContext, {
        requestId: reqId,
        deploymentMode: 'dedicated_schema',
      }),
      approveRegistrationRequestHandler(sysAdminContext, {
        requestId: reqId,
        deploymentMode: 'dedicated_schema',
      }),
    ])

    createdTenantIds.push(first.tenantId)
    createdTenantSchemas.push(first.tenantSchemaName)
    expect(first.tenantId).toBe(second.tenantId)
    expect(first.tenantCode).toBe(second.tenantCode)
    expect(first.tenantSchemaName).toMatch(/^tenant_[a-z0-9][a-z0-9_]*$/)
    expect(first.tenantSchemaName.length).toBeLessThanOrEqual(63)
    expect(first.tenantSchemaName).toBe(second.tenantSchemaName)
    expect(first.provisioning.tenantSchemaName).toBe(first.tenantSchemaName)
    expect([first.wasAlreadyApproved, second.wasAlreadyApproved].sort()).toEqual([false, true])

    const passwords = [
      first.provisioning.temporaryPassword,
      second.provisioning.temporaryPassword,
    ].filter(Boolean)
    expect(passwords).toHaveLength(1)
    const tempPassword = passwords[0]!

    const third = await approveRegistrationRequestHandler(sysAdminContext, {
      requestId: reqId,
      deploymentMode: 'dedicated_schema',
    })
    expect(third.tenantId).toBe(first.tenantId)
    expect(third.tenantSchemaName).toBe(first.tenantSchemaName)
    expect(third.wasAlreadyApproved).toBe(true)
    expect(third.provisioning.alreadyProvisioned).toBe(true)
    expect(third.provisioning.temporaryPassword).toBeNull()
    expect(third.provisioning.authUserId).toBe(first.provisioning.authUserId)
    expect(third.provisioning.employeeId).toBe(first.provisioning.employeeId)

    const [tenantRow] = await sql<
      { owner_auth_user_id: string | null; tenant_schema_name: string | null }[]
    >`
        SELECT owner_auth_user_id, tenant_schema_name
        FROM bluewave_core.tenants
        WHERE id = ${first.tenantId}
      `
    expect(tenantRow?.owner_auth_user_id).toBe(first.provisioning.authUserId)
    expect(tenantRow?.tenant_schema_name).toBe(first.tenantSchemaName)

    const [reqSchemaRow] = await sql<{ tenant_schema_name: string | null }[]>`
        SELECT tenant_schema_name
        FROM bluewave_core.tenant_registration_requests
        WHERE id = ${reqId}
      `
    expect(reqSchemaRow?.tenant_schema_name).toBe(first.tenantSchemaName)

    const [empRow] = await sql<
      {
        id: string
        auth_user_id: string | null
        first_name: string
        last_name: string
        email: string
        phone: string | null
        primary_branch_id: string
        status: string
        is_password_changed: boolean
      }[]
    >`
        SELECT id::text AS id, auth_user_id, first_name, last_name, email, phone, primary_branch_id::text AS primary_branch_id, status, is_password_changed
        FROM ${sql(first.tenantSchemaName)}.employees
        WHERE id = ${first.provisioning.employeeId}::bigint
      `
    expect(empRow).toBeDefined()
    expect(empRow?.auth_user_id).toBe(first.provisioning.authUserId)
    expect(empRow?.first_name).toBe('Sarah')
    expect(empRow?.last_name).toBe('Connor')
    expect(empRow?.phone).toBe('+15550001122')
    expect(empRow?.status).toBe('ACTIVE')
    expect(empRow?.is_password_changed).toBe(false)

    // Confirm public.employees template remained untouched
    const [publicEmpCount] = await sql<{ count: string }[]>`
        SELECT count(*)::text AS count
        FROM public.employees
        WHERE lower(email) = ${first.provisioning.email.toLowerCase()}
      `
    expect(Number(publicEmpCount?.count)).toBe(0)

    const [expectedSuperAdminRole] = await sql<{ id: string }[]>`
        SELECT id::text AS id
        FROM ${sql(first.tenantSchemaName)}.roles
        WHERE lower(key) = ${PUBLIC_SUPER_ADMIN_ROLE_KEY}
        LIMIT 1
      `
    expect(expectedSuperAdminRole?.id).toBeTruthy()
    expect(first.provisioning.roleId).toBe(expectedSuperAdminRole!.id)

    const [roleAssignRow] = await sql<{ role_id: string; scope_type: string; status: string }[]>`
        SELECT role_id, scope_type, status
        FROM ${sql(first.tenantSchemaName)}.employee_role_assignments
        WHERE employee_id = ${first.provisioning.employeeId}::bigint
      `
    expect(roleAssignRow).toEqual({
      role_id: expectedSuperAdminRole!.id,
      scope_type: 'COMPANY',
      status: 'ACTIVE',
    })

    // Confirm newly provisioned Supabase Auth user can sign in with temporaryPassword
    const loginClient = createClient<Database, 'bluewave_core'>(
      env.VITE_SUPABASE_URL,
      env.supabaseAnonKey,
      {
        db: { schema: 'bluewave_core' },
        auth: { persistSession: false, autoRefreshToken: false },
      },
    )
    const signInRes = await loginClient.auth.signInWithPassword({
      email: first.provisioning.email,
      password: tempPassword,
    })
    expect(signInRes.error).toBeNull()
    expect(signInRes.data.user?.id).toBe(first.provisioning.authUserId)

    const [tenantCount] = await sql<{ count: string }[]>`
        SELECT count(*)::text AS count FROM bluewave_core.tenants WHERE id = ${first.tenantId}
      `
    const [contactCount] = await sql<{ count: string }[]>`
        SELECT count(*)::text AS count FROM bluewave_core.tenant_contacts WHERE tenant_id = ${first.tenantId} AND is_primary_owner = true
      `
    const [stepCount] = await sql<{ count: string }[]>`
        SELECT count(*)::text AS count FROM bluewave_core.tenant_onboarding_steps WHERE tenant_id = ${first.tenantId}
      `
    const [depRow] = await sql<
      { deployment_mode: string; provision_status: string; database_ref: string | null }[]
    >`
        SELECT deployment_mode, provision_status, database_ref
        FROM bluewave_core.tenant_deployments
        WHERE tenant_id = ${first.tenantId}
      `
    expect(Number(tenantCount?.count)).toBe(1)
    expect(Number(contactCount?.count)).toBe(1)
    expect(Number(stepCount?.count)).toBe(4)
    expect(depRow).toEqual({
      deployment_mode: 'dedicated_schema',
      provision_status: 'active',
      database_ref: first.tenantSchemaName,
    })
  }, 60_000)

  it('allows app_owner to approve and provision operational employee in dedicated schema, while denying sales_manager at both server and RPC layers', async () => {
    const appOwnerReqId = await createPendingRequest('appowner_allow', 'Nadia', 'Hassan')
    const approved = await approveRegistrationRequestHandler(appOwnerContext, {
      requestId: appOwnerReqId,
      deploymentMode: 'dedicated_schema',
    })
    createdTenantIds.push(approved.tenantId)
    createdTenantSchemas.push(approved.tenantSchemaName)
    expect(approved.requestStatus).toBe('approved')
    expect(approved.tenantSchemaName).toMatch(/^tenant_[a-z0-9][a-z0-9_]*$/)
    expect(approved.provisioning.temporaryPassword).toBeTruthy()

    const [expectedAppOwnerSuperAdmin] = await sql<{ id: string }[]>`
        SELECT id::text AS id
        FROM ${sql(approved.tenantSchemaName)}.roles
        WHERE lower(key) = ${PUBLIC_SUPER_ADMIN_ROLE_KEY}
        LIMIT 1
      `
    expect(expectedAppOwnerSuperAdmin?.id).toBeTruthy()
    expect(approved.provisioning.roleId).toBe(expectedAppOwnerSuperAdmin!.id)

    const [roleAssign] = await sql<{ role_id: string }[]>`
        SELECT role_id
        FROM ${sql(approved.tenantSchemaName)}.employee_role_assignments
        WHERE id = ${approved.provisioning.roleAssignmentId}
      `
    expect(roleAssign?.role_id).toBe(expectedAppOwnerSuperAdmin!.id)

    const deniedReqId = await createPendingRequest('sales_deny')

    await expect(
      approveRegistrationRequestHandler(salesManagerContext, {
        requestId: deniedReqId,
        deploymentMode: 'dedicated_schema',
      }),
    ).rejects.toBeInstanceOf(AuthorizationError)

    await expect(
      rejectRegistrationRequestHandler(salesManagerContext, {
        requestId: deniedReqId,
        rejectionReason: 'Sales manager attempt',
      }),
    ).rejects.toBeInstanceOf(AuthorizationError)

    await expect(
      sql`
          SELECT * FROM bluewave_core.approve_tenant_registration(
            ${deniedReqId}::uuid,
            ${salesManagerContext.platformUser.id}::uuid,
            'dedicated_schema'
          )
        `,
    ).rejects.toMatchObject({ code: '42501' })
  }, 60_000)

  it('requires non-empty rejection reason and records rejection history', async () => {
    const reqId = await createPendingRequest('reject')

    await expect(
      rejectRegistrationRequestHandler(sysAdminContext, {
        requestId: reqId,
        rejectionReason: '   ',
      }),
    ).rejects.toBeInstanceOf(ValidationError)

    const rejected = await rejectRegistrationRequestHandler(sysAdminContext, {
      requestId: reqId,
      rejectionReason: 'Incomplete commercial registration documentation.',
    })
    expect(rejected.requestStatus).toBe('rejected')

    const [row] = await sql<{ status: string; rejection_reason: string }[]>`
      SELECT status, rejection_reason FROM bluewave_core.tenant_registration_requests WHERE id = ${reqId}
    `
    expect(row).toEqual({
      status: 'rejected',
      rejection_reason: 'Incomplete commercial registration documentation.',
    })
  })

  it('appends tenant_status_history and excludes opted-out tenants from v_public_customers', async () => {
    const reqId = await createPendingRequest('lifecycle')
    const approved = await approveRegistrationRequestHandler(sysAdminContext, {
      requestId: reqId,
      deploymentMode: 'shared_schema',
    })
    createdTenantIds.push(approved.tenantId)
    createdTenantSchemas.push(approved.tenantSchemaName)

    await changeTenantStatusHandler(sysAdminContext, {
      tenantId: approved.tenantId,
      toStatus: 'active',
      reason: 'Onboarding completed',
    })

    const hist = await sql<{ from_status: string | null; to_status: string }[]>`
      SELECT from_status, to_status FROM bluewave_core.tenant_status_history
      WHERE tenant_id = ${approved.tenantId}
      ORDER BY created_at ASC
    `
    expect(hist).toEqual([
      { from_status: null, to_status: 'onboarding' },
      { from_status: 'onboarding', to_status: 'active' },
    ])

    await togglePublicReferenceHandler(sysAdminContext, {
      tenantId: approved.tenantId,
      isPublicReference: true,
      publicReferenceOptedOut: false,
    })

    const visibleBefore = await sql<{ id: string }[]>`
      SELECT id FROM bluewave_core.v_public_customers WHERE id = ${approved.tenantId}
    `
    expect(visibleBefore).toHaveLength(1)

    await togglePublicReferenceHandler(sysAdminContext, {
      tenantId: approved.tenantId,
      isPublicReference: true,
      publicReferenceOptedOut: true,
    })

    const visibleAfter = await sql<{ id: string }[]>`
      SELECT id FROM bluewave_core.v_public_customers WHERE id = ${approved.tenantId}
    `
    expect(visibleAfter).toHaveLength(0)
  }, 60_000)
})
