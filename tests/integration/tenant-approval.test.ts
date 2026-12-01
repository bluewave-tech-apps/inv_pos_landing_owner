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

let sysAdminContext: Awaited<ReturnType<typeof resolveAuthenticatedPlatformContext>>
let appOwnerContext: Awaited<ReturnType<typeof resolveAuthenticatedPlatformContext>>
let seededActivityId = ''
let seededProductId = ''
let seededCountryId = ''

async function createStaffContext(roleCode: 'sys_admin' | 'app_owner') {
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

  const client = createClient<Database, 'bluewave_core'>(env.VITE_SUPABASE_URL, env.supabaseAnonKey, {
    db: { schema: 'bluewave_core' },
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const signIn = await client.auth.signInWithPassword({ email, password: PASSWORD })
  if (signIn.error || !signIn.data.session?.access_token) {
    throw new Error(`Sign-in failed: ${signIn.error?.message}`)
  }

  const authed = createClient<Database, 'bluewave_core'>(env.VITE_SUPABASE_URL, env.supabaseAnonKey, {
    db: { schema: 'bluewave_core' },
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${signIn.data.session.access_token}` } },
  })

  return resolveAuthenticatedPlatformContext(authed)
}

async function createPendingRequest(tag: string): Promise<string> {
  const code = `BW-REQ-T052-${tag}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`
  const [req] = await sql<{ id: string }[]>`
    INSERT INTO bluewave_core.tenant_registration_requests (
      request_code, company_name, contact_name, email, phone, country_id, status
    )
    VALUES (
      ${code},
      ${`${PREFIX}Company ${tag}`},
      'Owner Contact',
      ${`${PREFIX}${tag}@example.com`},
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
    }

    if (createdRequestIds.length > 0) {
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

  for (const authId of createdAuthUserIds) {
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
    SELECT id FROM bluewave_core.products WHERE status = 'published' AND is_public_visible = true LIMIT 1
  `
  seededCountryId = country!.id
  seededActivityId = activity!.id
  seededProductId = product!.id

  sysAdminContext = await createStaffContext('sys_admin')
  appOwnerContext = await createStaffContext('app_owner')
})

afterAll(async () => {
  try {
    await cleanup()
  } finally {
    await sql.end({ timeout: 5 })
  }
})

describe('US4 registration approval idempotency & tenant lifecycle (T052)', () => {
  it('approves a pending registration idempotently (concurrent + sequential) as sys_admin creating exactly 1 tenant', async () => {
    const reqId = await createPendingRequest('idemp')

    const [first, second] = await Promise.all([
      approveRegistrationRequestHandler(sysAdminContext, {
        requestId: reqId,
        deploymentMode: 'manual_pending',
      }),
      approveRegistrationRequestHandler(sysAdminContext, {
        requestId: reqId,
        deploymentMode: 'manual_pending',
      }),
    ])

    createdTenantIds.push(first.tenantId)
    expect(first.tenantId).toBe(second.tenantId)
    expect(first.tenantCode).toBe(second.tenantCode)
    expect([first.wasAlreadyApproved, second.wasAlreadyApproved].sort()).toEqual([false, true])

    const third = await approveRegistrationRequestHandler(sysAdminContext, {
      requestId: reqId,
      deploymentMode: 'manual_pending',
    })
    expect(third.tenantId).toBe(first.tenantId)
    expect(third.wasAlreadyApproved).toBe(true)

    const [tenantCount] = await sql<{ count: string }[]>`
      SELECT count(*)::text AS count FROM bluewave_core.tenants WHERE id = ${first.tenantId}
    `
    const [contactCount] = await sql<{ count: string }[]>`
      SELECT count(*)::text AS count FROM bluewave_core.tenant_contacts WHERE tenant_id = ${first.tenantId} AND is_primary_owner = true
    `
    const [stepCount] = await sql<{ count: string }[]>`
      SELECT count(*)::text AS count FROM bluewave_core.tenant_onboarding_steps WHERE tenant_id = ${first.tenantId}
    `
    const [depRow] = await sql<{ deployment_mode: string; provision_status: string }[]>`
      SELECT deployment_mode, provision_status FROM bluewave_core.tenant_deployments WHERE tenant_id = ${first.tenantId}
    `
    expect(Number(tenantCount?.count)).toBe(1)
    expect(Number(contactCount?.count)).toBe(1)
    expect(Number(stepCount?.count)).toBe(4)
    expect(depRow).toEqual({ deployment_mode: 'manual_pending', provision_status: 'pending' })
  })

  it('denies app_owner from approving or rejecting at both server and RPC layers', async () => {
    const reqId = await createPendingRequest('appowner_deny')

    await expect(
      approveRegistrationRequestHandler(appOwnerContext, {
        requestId: reqId,
        deploymentMode: 'manual_pending',
      }),
    ).rejects.toBeInstanceOf(AuthorizationError)

    await expect(
      rejectRegistrationRequestHandler(appOwnerContext, {
        requestId: reqId,
        rejectionReason: 'App owner attempt',
      }),
    ).rejects.toBeInstanceOf(AuthorizationError)

    await expect(
      sql`
        SELECT * FROM bluewave_core.approve_tenant_registration(
          ${reqId}::uuid,
          ${appOwnerContext.platformUser.id}::uuid,
          'manual_pending'
        )
      `,
    ).rejects.toMatchObject({ code: '42501' })
  })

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
  })
})
