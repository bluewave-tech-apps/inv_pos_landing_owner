import crypto from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import postgres from 'postgres'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { getServerEnv } from '@/server/env'
import { resolveAuthenticatedPlatformContext } from '@/server/functions/auth.server'
import {
  createTenantHandler,
  getTenantDetailHandler,
  provisionTenantWorkspaceHandler,
} from '@/server/functions/tenants.server'
import { AuthorizationError, ConflictError } from '@/server/middleware/error'
import { PUBLIC_SUPER_ADMIN_ROLE_KEY } from '@/server/services/workspace-provisioning.server'
import { createSupabaseAdminClient } from '@/server/supabase'
import type { Database } from '@/types/database.types'

const env = getServerEnv()
const sql = postgres(env.DIRECT_URL ?? env.DATABASE_URL, { max: 2 })
const admin = createSupabaseAdminClient()

const PREFIX = '__tmantp_'
const PASSWORD = 'TestPassword!2026#'

const createdAuthUserIds: string[] = []
const createdPlatformUserIds: string[] = []
const createdTenantIds: string[] = []
const createdTenantSchemas: string[] = []

let sysAdminContext: Awaited<ReturnType<typeof resolveAuthenticatedPlatformContext>>
let appOwnerContext: Awaited<ReturnType<typeof resolveAuthenticatedPlatformContext>>
let salesManagerContext: Awaited<ReturnType<typeof resolveAuthenticatedPlatformContext>>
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
    VALUES (${authRes.user.id}, ${email}, ${`TMANTP ${roleCode}`}, 'active', true)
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

async function cleanup() {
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

    if (createdTenantIds.length > 0) {
      await tx`DELETE FROM bluewave_core.platform_audit_logs WHERE entity_id IN ${tx(createdTenantIds)}`
      await tx`DELETE FROM bluewave_core.tenant_status_history WHERE tenant_id IN ${tx(createdTenantIds)}`
      await tx`DELETE FROM bluewave_core.tenant_onboarding_steps WHERE tenant_id IN ${tx(createdTenantIds)}`
      await tx`DELETE FROM bluewave_core.tenant_products WHERE tenant_id IN ${tx(createdTenantIds)}`
      await tx`DELETE FROM bluewave_core.tenant_business_activities WHERE tenant_id IN ${tx(createdTenantIds)}`
      await tx`DELETE FROM bluewave_core.tenant_deployments WHERE tenant_id IN ${tx(createdTenantIds)}`
      await tx`DELETE FROM bluewave_core.tenant_contacts WHERE tenant_id IN ${tx(createdTenantIds)}`
      await tx`DELETE FROM bluewave_core.tenant_settings WHERE tenant_id IN ${tx(createdTenantIds)}`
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
  seededCountryId = country!.id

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

describe('Manual tenant creation & on-demand dedicated schema provisioning', () => {
  it('auto-provisions dedicated schema, auth user, company, HQ branch, and super_admin when creating a tenant with dedicated_schema', async () => {
    const unique = crypto.randomBytes(3).toString('hex')
    const orgEmail = `${PREFIX}org_${unique}@example.com`
    const ownerEmail = `${PREFIX}owner_${unique}@example.com`

    const res = await createTenantHandler(sysAdminContext, {
      companyName: `${PREFIX}Auto Provision Corp ${unique}`,
      email: orgEmail,
      countryId: seededCountryId,
      defaultCurrencyCode: 'EGP',
      ownerName: 'Ziad Hassan',
      ownerEmail,
      deploymentMode: 'dedicated_schema',
    })

    createdTenantIds.push(res.tenantId)
    expect(res.tenantSchemaName).toMatch(/^tenant_[a-z0-9][a-z0-9_]*$/)
    expect(res.tenantSchemaName!.length).toBeLessThanOrEqual(63)
    createdTenantSchemas.push(res.tenantSchemaName!)
    expect(res.deploymentMode).toBe('dedicated_schema')
    expect(res.provisioning).not.toBeNull()
    expect(res.provisioning?.alreadyProvisioned).toBe(false)
    expect(res.provisioning?.temporaryPassword).toBeTruthy()
    createdAuthUserIds.push(res.provisioning!.authUserId)

    const [tenantRow] = await sql<
      { tenant_schema_name: string | null; owner_auth_user_id: string | null }[]
    >`
      SELECT tenant_schema_name, owner_auth_user_id
      FROM bluewave_core.tenants
      WHERE id = ${res.tenantId}
    `
    expect(tenantRow?.tenant_schema_name).toBe(res.tenantSchemaName)
    expect(tenantRow?.owner_auth_user_id).toBe(res.provisioning?.authUserId)

    const [depRow] = await sql<
      {
        deployment_mode: string
        provision_status: string
        database_ref: string | null
        external_company_id: string | null
      }[]
    >`
      SELECT deployment_mode, provision_status, database_ref, external_company_id::text AS external_company_id
      FROM bluewave_core.tenant_deployments
      WHERE tenant_id = ${res.tenantId}
    `
    expect(depRow).toEqual({
      deployment_mode: 'dedicated_schema',
      provision_status: 'active',
      database_ref: res.tenantSchemaName,
      external_company_id: String(res.provisioning!.companyId),
    })

    const [companyRow] = await sql<{ id: string; email: string; currency_code: string }[]>`
      SELECT c.id::text AS id, c.email, cur.code AS currency_code
      FROM ${sql(res.tenantSchemaName!)}.companies c
      JOIN ${sql(res.tenantSchemaName!)}.currencies cur ON cur.id = c.default_currency_id
      WHERE c.id = ${res.provisioning!.companyId}::bigint
    `
    expect(companyRow?.email).toBe(orgEmail)
    expect(companyRow?.currency_code).toBe('EGP')

    const [expectedSuperAdminRole] = await sql<{ id: string }[]>`
      SELECT id::text AS id
      FROM ${sql(res.tenantSchemaName!)}.roles
      WHERE lower(key) = ${PUBLIC_SUPER_ADMIN_ROLE_KEY}
      LIMIT 1
    `
    expect(expectedSuperAdminRole?.id).toBeTruthy()
    expect(res.provisioning?.roleId).toBe(expectedSuperAdminRole!.id)

    const [roleAssign] = await sql<{ role_id: string; status: string }[]>`
      SELECT role_id, status
      FROM ${sql(res.tenantSchemaName!)}.employee_role_assignments
      WHERE employee_id = ${res.provisioning!.employeeId}::bigint
    `
    expect(roleAssign).toEqual({
      role_id: expectedSuperAdminRole!.id,
      status: 'ACTIVE',
    })

    const detail = await getTenantDetailHandler(sysAdminContext, res.tenantId)
    expect(detail.hasProvisionedOwner).toBe(true)
    expect(detail.tenantSchemaName).toBe(res.tenantSchemaName)
  }, 60_000)

  it('rejects manual dedicated_schema creation with ConflictError when ownerEmail already exists in auth.users without creating orphan tenant rows', async () => {
    const unique = crypto.randomBytes(3).toString('hex')
    const existingEmail = `${PREFIX}dup_${unique}@example.com`
    const companyName = `${PREFIX}Should Rollback ${unique}`

    const { data: authRes, error: authErr } = await admin.auth.admin.createUser({
      email: existingEmail,
      password: PASSWORD,
      email_confirm: true,
    })
    if (authErr || !authRes.user) {
      throw new Error(`Failed creating duplicate test user: ${authErr?.message}`)
    }
    createdAuthUserIds.push(authRes.user.id)

    await expect(
      createTenantHandler(sysAdminContext, {
        companyName,
        email: existingEmail,
        ownerName: 'Duplicate User',
        ownerEmail: existingEmail,
        deploymentMode: 'dedicated_schema',
      }),
    ).rejects.toBeInstanceOf(ConflictError)

    const [orphan] = await sql<{ id: string }[]>`
      SELECT id FROM bluewave_core.tenants WHERE company_name = ${companyName}
    `
    expect(orphan).toBeUndefined()
  }, 30_000)

  it('creates manual_pending tenant without schema, then provisions schema & workspace on demand idempotently via provisionTenantWorkspaceHandler', async () => {
    const unique = crypto.randomBytes(3).toString('hex')
    const initialEmail = `${PREFIX}pending_${unique}@example.com`
    const overrideOwnerEmail = `${PREFIX}resolved_owner_${unique}@example.com`

    const created = await createTenantHandler(sysAdminContext, {
      companyName: `${PREFIX}Manual Pending Co ${unique}`,
      email: initialEmail,
      ownerName: 'Initial Name',
      ownerEmail: initialEmail,
      deploymentMode: 'manual_pending',
    })
    createdTenantIds.push(created.tenantId)

    expect(created.tenantSchemaName).toBeNull()
    expect(created.provisioning).toBeNull()
    expect(created.deploymentMode).toBe('manual_pending')

    const beforeDetail = await getTenantDetailHandler(sysAdminContext, created.tenantId)
    expect(beforeDetail.tenantSchemaName).toBeNull()
    expect(beforeDetail.hasProvisionedOwner).toBe(false)

    // app_owner has tenants.update and can trigger on-demand workspace provisioning
    const firstProvision = await provisionTenantWorkspaceHandler(appOwnerContext, {
      tenantId: created.tenantId,
      ownerName: 'Updated Owner',
      ownerEmail: overrideOwnerEmail,
    })

    expect(firstProvision.tenantSchemaName).toMatch(/^tenant_[a-z0-9][a-z0-9_]*$/)
    createdTenantSchemas.push(firstProvision.tenantSchemaName)
    expect(firstProvision.schemaAlreadyExisted).toBe(false)
    expect(firstProvision.provisioning.alreadyProvisioned).toBe(false)
    expect(firstProvision.provisioning.email).toBe(overrideOwnerEmail)
    expect(firstProvision.provisioning.temporaryPassword).toBeTruthy()
    createdAuthUserIds.push(firstProvision.provisioning.authUserId)

    // Idempotent second call returns existing schema and owner without creating duplicates
    const secondProvision = await provisionTenantWorkspaceHandler(appOwnerContext, {
      tenantId: created.tenantId,
    })
    expect(secondProvision.tenantSchemaName).toBe(firstProvision.tenantSchemaName)
    expect(secondProvision.schemaAlreadyExisted).toBe(true)
    expect(secondProvision.provisioning.alreadyProvisioned).toBe(true)
    expect(secondProvision.provisioning.temporaryPassword).toBeNull()
    expect(secondProvision.provisioning.authUserId).toBe(firstProvision.provisioning.authUserId)

    const afterDetail = await getTenantDetailHandler(sysAdminContext, created.tenantId)
    expect(afterDetail.tenantSchemaName).toBe(firstProvision.tenantSchemaName)
    expect(afterDetail.hasProvisionedOwner).toBe(true)
    expect(afterDetail.ownerName).toBe('Updated Owner')
    expect(afterDetail.ownerEmail).toBe(overrideOwnerEmail)
    expect(afterDetail.deployment?.deploymentMode).toBe('dedicated_schema')
    expect(afterDetail.deployment?.provisionStatus).toBe('active')
  }, 60_000)

  it('provisions operational workspace when cloned schema super_admin role has a non-dev environment UUID', async () => {
    const unique = crypto.randomBytes(3).toString('hex')
    const orgEmail = `${PREFIX}rotorg_${unique}@example.com`
    const ownerEmail = `${PREFIX}rotowner_${unique}@example.com`

    const created = await createTenantHandler(sysAdminContext, {
      companyName: `${PREFIX}Rotated Role UUID Co ${unique}`,
      email: orgEmail,
      ownerName: 'Rotated Role Owner',
      ownerEmail,
      deploymentMode: 'manual_pending',
    })
    createdTenantIds.push(created.tenantId)

    // Clone schema first via RPC so <tenantSchema>.roles exists before operational workspace provisioning
    const { data: rpcRes, error: rpcErr } = await admin.rpc('provision_tenant_schema_for_tenant', {
      p_tenant_id: created.tenantId,
    })
    if (rpcErr || !rpcRes || typeof rpcRes !== 'object' || Array.isArray(rpcRes)) {
      throw new Error(`Failed cloning schema in test setup: ${rpcErr?.message ?? 'empty'}`)
    }
    const schemaName = (rpcRes as Record<string, unknown>).tenant_schema_name as string
    createdTenantSchemas.push(schemaName)

    const rotatedRoleId = crypto.randomUUID()
    await sql.begin(async (tx) => {
      const [origRole] = await tx<{ id: string }[]>`
        SELECT id::text AS id
        FROM ${tx(schemaName)}.roles
        WHERE lower(key) = ${PUBLIC_SUPER_ADMIN_ROLE_KEY}
        LIMIT 1
      `
      if (!origRole) {
        throw new Error(`Expected ${PUBLIC_SUPER_ADMIN_ROLE_KEY} role in ${schemaName}`)
      }
      await tx`
        INSERT INTO ${tx(schemaName)}.roles (
          id, name, description, is_active, is_system_protected, key, role_type, channel_priority
        )
        SELECT
          ${rotatedRoleId}::uuid, name, description, is_active, is_system_protected, '__tmp_super_admin', role_type, channel_priority
        FROM ${tx(schemaName)}.roles
        WHERE id = ${origRole.id}::uuid
      `
      await tx`
        UPDATE ${tx(schemaName)}.role_permissions
        SET role_id = ${rotatedRoleId}::uuid
        WHERE role_id = ${origRole.id}::uuid
      `
      await tx`
        DELETE FROM ${tx(schemaName)}.roles
        WHERE id = ${origRole.id}::uuid
      `
      await tx`
        UPDATE ${tx(schemaName)}.roles
        SET key = ${PUBLIC_SUPER_ADMIN_ROLE_KEY}
        WHERE id = ${rotatedRoleId}::uuid
      `
    })

    const provisioned = await provisionTenantWorkspaceHandler(sysAdminContext, {
      tenantId: created.tenantId,
    })
    createdAuthUserIds.push(provisioned.provisioning.authUserId)

    expect(provisioned.schemaAlreadyExisted).toBe(true)
    expect(provisioned.provisioning.roleId).toBe(rotatedRoleId)

    const [roleAssign] = await sql<{ role_id: string; status: string }[]>`
      SELECT role_id, status
      FROM ${sql(schemaName)}.employee_role_assignments
      WHERE employee_id = ${provisioned.provisioning.employeeId}::bigint
    `
    expect(roleAssign).toEqual({
      role_id: rotatedRoleId,
      status: 'ACTIVE',
    })
  }, 60_000)

  it('denies manual tenant creation and workspace provisioning for roles lacking required permissions', async () => {
    await expect(
      createTenantHandler(salesManagerContext, {
        companyName: `${PREFIX}Denied Co`,
        email: `${PREFIX}denied@example.com`,
        ownerName: 'Denied User',
        ownerEmail: `${PREFIX}denied@example.com`,
        deploymentMode: 'dedicated_schema',
      }),
    ).rejects.toBeInstanceOf(AuthorizationError)

    await expect(
      createTenantHandler(appOwnerContext, {
        companyName: `${PREFIX}Denied AppOwner Co`,
        email: `${PREFIX}denied_ao@example.com`,
        ownerName: 'Denied AppOwner',
        ownerEmail: `${PREFIX}denied_ao@example.com`,
        deploymentMode: 'dedicated_schema',
      }),
    ).rejects.toBeInstanceOf(AuthorizationError)

    const targetId = createdTenantIds[0]
    if (targetId) {
      await expect(
        provisionTenantWorkspaceHandler(salesManagerContext, { tenantId: targetId }),
      ).rejects.toBeInstanceOf(AuthorizationError)
    }
  })
})
