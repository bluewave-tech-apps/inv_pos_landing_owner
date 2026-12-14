import crypto from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import postgres from 'postgres'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { getServerEnv } from '@/server/env'
import { resolveAuthenticatedPlatformContext } from '@/server/functions/auth.server'
import {
  inviteOrUpdatePlatformUserHandler,
  type StaffActionContext,
  updateRolePermissionsHandler,
} from '@/server/functions/rbac.server'
import { upsertTenantDomainHandler } from '@/server/functions/tenants.server'
import { AuthorizationError, ConflictError } from '@/server/middleware/error'
import { createSupabaseAdminClient } from '@/server/supabase'
import type { Database } from '@/types/database.types'

const env = getServerEnv()
const sql = postgres(env.DIRECT_URL ?? env.DATABASE_URL, { max: 2 })
const admin = createSupabaseAdminClient()

const PREFIX = '__tsec_'
const PASSWORD = 'TestPassword!2026#'

const createdAuthUserIds: string[] = []
const createdPlatformUserIds: string[] = []
const createdRoleIds: string[] = []
const createdTenantIds: string[] = []
const createdPlanIds: string[] = []

let operationalAccessToken = ''
let appOwnerCtx: StaffActionContext
let limitedManagerCtx: StaffActionContext
let sysAdminRoleId = ''
let supportAgentRoleId = ''
let limitedManagerRoleId = ''
let tenantAId = ''
let tenantBId = ''
let hiddenPlanCode = ''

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

async function createStaffWithToken(emailSlug: string, roleId: string | null) {
  const email = `${PREFIX}${emailSlug}_${crypto.randomBytes(3).toString('hex')}@example.com`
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
  if (roleId) {
    const [pu] = await sql<{ id: string }[]>`
      INSERT INTO bluewave_core.platform_users (auth_user_id, email, full_name, status, is_active)
      VALUES (${authRes.user.id}, ${email}, ${`TSEC ${emailSlug}`}, 'active', true)
      RETURNING id
    `
    if (!pu) {
      throw new Error(`Failed creating platform user ${email}`)
    }
    platformUserId = pu.id
    createdPlatformUserIds.push(platformUserId)

    await sql`
      INSERT INTO bluewave_core.platform_user_roles (platform_user_id, role_id)
      VALUES (${platformUserId}, ${roleId})
    `
  }

  const client = createClient<Database, 'bluewave_core'>(
    env.VITE_SUPABASE_URL,
    env.supabaseAnonKey,
    {
      db: { schema: 'bluewave_core' },
      auth: { persistSession: false, autoRefreshToken: false },
    },
  )
  const { data: signInData, error: signInErr } = await client.auth.signInWithPassword({
    email,
    password: PASSWORD,
  })
  if (signInErr || !signInData.session?.access_token) {
    throw new Error(`Failed signing in ${email}: ${signInErr?.message}`)
  }

  return {
    email,
    authUserId: authRes.user.id,
    platformUserId,
    accessToken: signInData.session.access_token,
  }
}

beforeAll(async () => {
  const roles = await sql<{ id: string; code: string }[]>`
    SELECT id, code FROM bluewave_core.platform_roles
    WHERE code IN ('sys_admin', 'app_owner', 'support_agent')
  `
  const sysAdminRole = roles.find((r) => r.code === 'sys_admin')
  const appOwnerRole = roles.find((r) => r.code === 'app_owner')
  const supportRole = roles.find((r) => r.code === 'support_agent')
  if (!sysAdminRole || !appOwnerRole || !supportRole) {
    throw new Error('Missing seeded roles required for security regression tests.')
  }
  sysAdminRoleId = sysAdminRole.id
  supportAgentRoleId = supportRole.id

  const [limitedRole] = await sql<{ id: string }[]>`
    INSERT INTO bluewave_core.platform_roles (code, name, description, is_system, is_active)
    VALUES (${`${PREFIX}limited_mgr`}, 'Limited Manager', 'Only platform_users.manage + tenants.update', false, true)
    RETURNING id
  `
  if (!limitedRole) {
    throw new Error('Failed creating limited manager test role.')
  }
  limitedManagerRoleId = limitedRole.id
  createdRoleIds.push(limitedManagerRoleId)

  await sql`
    INSERT INTO bluewave_core.platform_role_permissions (role_id, permission_id)
    SELECT ${limitedManagerRoleId}, id
    FROM bluewave_core.platform_permissions
    WHERE code IN ('platform_users.manage', 'roles.manage', 'tenants.update')
  `

  const op = await createStaffWithToken('op_user', null)
  operationalAccessToken = op.accessToken

  const appOwner = await createStaffWithToken('app_owner', appOwnerRole.id)
  appOwnerCtx = await resolveAuthenticatedPlatformContext(createAuthedClient(appOwner.accessToken))

  const limited = await createStaffWithToken('limited_mgr', limitedManagerRoleId)
  limitedManagerCtx = await resolveAuthenticatedPlatformContext(
    createAuthedClient(limited.accessToken),
  )

  const [tA] = await sql<{ id: string }[]>`
    INSERT INTO bluewave_core.tenants (tenant_code, slug, company_name, legal_name, email, status)
    VALUES (${`${PREFIX}TA`}, ${`${PREFIX}ta`}, 'Tenant Alpha', 'Tenant Alpha LLC', ${`${PREFIX}ta@example.com`}, 'active')
    RETURNING id
  `
  const [tB] = await sql<{ id: string }[]>`
    INSERT INTO bluewave_core.tenants (tenant_code, slug, company_name, legal_name, email, status)
    VALUES (${`${PREFIX}TB`}, ${`${PREFIX}tb`}, 'Tenant Beta', 'Tenant Beta LLC', ${`${PREFIX}tb@example.com`}, 'active')
    RETURNING id
  `
  if (!tA || !tB) {
    throw new Error('Failed creating tenant fixtures.')
  }
  tenantAId = tA.id
  tenantBId = tB.id
  createdTenantIds.push(tenantAId, tenantBId)

  hiddenPlanCode = `${PREFIX}hidden_plan_${crypto.randomBytes(2).toString('hex')}`
  const [planRow] = await sql<{ id: string }[]>`
    INSERT INTO bluewave_core.plans (code, name, slug, pricing_model, status, is_public)
    VALUES (${hiddenPlanCode}, 'Internal Enterprise Plan', ${hiddenPlanCode}, 'fixed', 'published', false)
    RETURNING id
  `
  if (!planRow) {
    throw new Error('Failed creating hidden plan fixture.')
  }
  createdPlanIds.push(planRow.id)
})

afterAll(async () => {
  try {
    await sql.begin(async (tx) => {
      await tx`SET LOCAL session_replication_role = 'replica'`
      await tx`
        DELETE FROM bluewave_core.platform_audit_logs
        WHERE metadata::text LIKE ${`%${PREFIX}%`}
           OR after_data::text LIKE ${`%${PREFIX}%`}
      `
      if (createdPlatformUserIds.length > 0) {
        await tx`
          DELETE FROM bluewave_core.platform_audit_logs
          WHERE actor_platform_user_id IN ${tx(createdPlatformUserIds)}
        `
      }
    })
    if (createdTenantIds.length > 0) {
      await sql`DELETE FROM bluewave_core.tenant_domains WHERE tenant_id IN ${sql(createdTenantIds)}`
      await sql`DELETE FROM bluewave_core.tenants WHERE id IN ${sql(createdTenantIds)}`
    }
    if (createdPlanIds.length > 0) {
      await sql`DELETE FROM bluewave_core.plans WHERE id IN ${sql(createdPlanIds)}`
    }
    if (createdPlatformUserIds.length > 0) {
      await sql`DELETE FROM bluewave_core.platform_user_roles WHERE platform_user_id IN ${sql(createdPlatformUserIds)}`
      await sql`DELETE FROM bluewave_core.platform_users WHERE id IN ${sql(createdPlatformUserIds)}`
    }
    if (createdRoleIds.length > 0) {
      await sql`DELETE FROM bluewave_core.platform_role_permissions WHERE role_id IN ${sql(createdRoleIds)}`
      await sql`DELETE FROM bluewave_core.platform_roles WHERE id IN ${sql(createdRoleIds)}`
    }
    for (const uid of createdAuthUserIds) {
      await admin.auth.admin.deleteUser(uid).catch(() => {})
    }
  } finally {
    await sql.end({ timeout: 5 })
  }
})

describe('Security hardening live regression checks', () => {
  it('CRIT-01: blocks non-sys_admin privilege escalation and self-privilege modification', async () => {
    await expect(
      inviteOrUpdatePlatformUserHandler(limitedManagerCtx, {
        email: `${PREFIX}escalated@example.com`,
        fullName: 'Escalated Admin',
        roleIds: [sysAdminRoleId],
      }),
    ).rejects.toMatchObject({
      code: 'PRIVILEGE_ESCALATION_FORBIDDEN',
    })

    // Cannot assign a role containing permissions the caller does not hold (app_owner / support_agent)
    await expect(
      inviteOrUpdatePlatformUserHandler(limitedManagerCtx, {
        email: `${PREFIX}overprivileged@example.com`,
        fullName: 'Overprivileged Staff',
        roleIds: [supportAgentRoleId],
      }),
    ).rejects.toMatchObject({
      code: 'PRIVILEGE_ESCALATION_FORBIDDEN',
    })

    // Cannot modify own user status or roles (caller holds platform_users.manage + tenants.update)
    await expect(
      inviteOrUpdatePlatformUserHandler(limitedManagerCtx, {
        platformUserId: limitedManagerCtx.platformUser.id,
        email: limitedManagerCtx.platformUser.email,
        fullName: limitedManagerCtx.platformUser.fullName,
        roleIds: [limitedManagerRoleId],
      }),
    ).rejects.toMatchObject({
      code: 'SELF_PRIVILEGE_MODIFICATION_FORBIDDEN',
    })

    // Cannot modify sys_admin role permissions as non-sys_admin
    await expect(
      updateRolePermissionsHandler(limitedManagerCtx, {
        roleId: sysAdminRoleId,
        permissionIds: [],
      }),
    ).rejects.toMatchObject({
      code: 'PRIVILEGE_ESCALATION_FORBIDDEN',
    })

    // Cannot modify permissions of caller's own assigned role
    await expect(
      updateRolePermissionsHandler(limitedManagerCtx, {
        roleId: limitedManagerRoleId,
        permissionIds: [],
      }),
    ).rejects.toMatchObject({
      code: 'SELF_PRIVILEGE_MODIFICATION_FORBIDDEN',
    })
  })

  it('CRIT-03: prevents cross-tenant domain takeover on upsertTenantDomainHandler', async () => {
    const claimedDomain = 'tsec-shared.example.com'
    const created = await upsertTenantDomainHandler(appOwnerCtx, {
      tenantId: tenantAId,
      domain: claimedDomain,
      isPrimary: true,
      verificationStatus: 'verified',
    })
    expect(created.domainId).toBeTruthy()

    let err: unknown
    try {
      await upsertTenantDomainHandler(appOwnerCtx, {
        tenantId: tenantBId,
        domain: claimedDomain,
        isPrimary: true,
        verificationStatus: 'verified',
      })
    } catch (caught) {
      err = caught
    }

    expect(err).toBeInstanceOf(ConflictError)

    const [domainRow] = await sql<{ tenant_id: string }[]>`
      SELECT tenant_id FROM bluewave_core.tenant_domains WHERE domain = ${claimedDomain}
    `
    expect(domainRow?.tenant_id).toBe(tenantAId)
  })

  it('HIGH-01..05: blocks anon and operational users from internal bluewave_core tables and privileged RPCs', async () => {
    for (const bearerToken of [env.supabaseAnonKey, operationalAccessToken]) {
      const headers = {
        apikey: env.supabaseAnonKey,
        Authorization: `Bearer ${bearerToken}`,
        Accept: 'application/json',
        'Content-Type': 'application/json',
        'Accept-Profile': 'bluewave_core',
        'Content-Profile': 'bluewave_core',
      }

      const usersRes = await fetch(
        `${env.VITE_SUPABASE_URL}/rest/v1/platform_users?select=id&limit=1`,
        {
          headers,
        },
      )
      if (bearerToken === env.supabaseAnonKey) {
        expect([401, 403]).toContain(usersRes.status)
      } else if (usersRes.status === 200) {
        expect(await usersRes.json()).toEqual([])
      } else {
        expect([401, 403]).toContain(usersRes.status)
      }

      const rpcResolve = await fetch(
        `${env.VITE_SUPABASE_URL}/rest/v1/rpc/resolve_tenant_entitlements`,
        {
          method: 'POST',
          headers,
          body: JSON.stringify({ p_tenant_id: tenantAId }),
        },
      )
      expect([401, 403]).toContain(rpcResolve.status)

      const rpcApprove = await fetch(
        `${env.VITE_SUPABASE_URL}/rest/v1/rpc/approve_tenant_registration`,
        {
          method: 'POST',
          headers,
          body: JSON.stringify({
            p_request_id: crypto.randomUUID(),
            p_actor_platform_user_id: appOwnerCtx.platformUser.id,
          }),
        },
      )
      expect([401, 403]).toContain(rpcApprove.status)
    }

    const anonClient = createClient<Database, 'bluewave_core'>(
      env.VITE_SUPABASE_URL,
      env.supabaseAnonKey,
      {
        db: { schema: 'bluewave_core' },
        auth: { persistSession: false, autoRefreshToken: false },
      },
    )

    const { data: hiddenPlans } = await anonClient
      .from('v_public_plans')
      .select('code')
      .eq('code', hiddenPlanCode)
    expect(hiddenPlans ?? []).toHaveLength(0)

    const [originalSetting] = await sql<{ id: string; show_public_customers: boolean }[]>`
      SELECT id, show_public_customers FROM bluewave_core.public_site_settings
      WHERE setting_key = 'default'
      LIMIT 1
    `
    if (originalSetting) {
      await sql`
        UPDATE bluewave_core.public_site_settings
        SET show_public_customers = false
        WHERE id = ${originalSetting.id}
      `
      try {
        const { data: hiddenCustomers } = await anonClient.from('v_public_customers').select('id')
        expect(hiddenCustomers ?? []).toHaveLength(0)
      } finally {
        await sql`
          UPDATE bluewave_core.public_site_settings
          SET show_public_customers = ${originalSetting.show_public_customers}
          WHERE id = ${originalSetting.id}
        `
      }
    }
  })

  it('HIGH-07 & MED-05: rejects non-staff from platform context and disallows image/svg+xml in public assets bucket', async () => {
    const opClient = createAuthedClient(operationalAccessToken)
    await expect(resolveAuthenticatedPlatformContext(opClient)).rejects.toBeInstanceOf(
      AuthorizationError,
    )

    const [bucket] = await sql<{ allowed_mime_types: string[] | null }[]>`
      SELECT allowed_mime_types FROM storage.buckets WHERE id = 'bluewave-public-assets'
    `
    expect(bucket?.allowed_mime_types ?? []).not.toContain('image/svg+xml')
  })
})
