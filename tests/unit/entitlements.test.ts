import crypto from 'node:crypto'
import postgres from 'postgres'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  checkTenantLimit,
  computeTenantEntitlements,
  evaluateTenantLimit,
  resolveTenantEntitlements,
} from '@/server/entitlements'
import { getServerEnv } from '@/server/env'

const env = getServerEnv()
const sql = postgres(env.DIRECT_URL ?? env.DATABASE_URL, { max: 2 })

const PREFIX = '__t059_'
const createdTenantIds: string[] = []
const createdFeatureIds: string[] = []
const createdAddonIds: string[] = []
let actorPlatformUserId = ''

async function cleanupDb() {
  await sql.begin(async (tx) => {
    await tx`SET LOCAL session_replication_role = 'replica'`
    if (createdTenantIds.length > 0) {
      await tx`DELETE FROM bluewave_core.entitlement_history WHERE tenant_id IN ${tx(createdTenantIds)}`
      await tx`DELETE FROM bluewave_core.tenant_entitlement_overrides WHERE tenant_id IN ${tx(createdTenantIds)}`
      await tx`DELETE FROM bluewave_core.tenant_entitlements WHERE tenant_id IN ${tx(createdTenantIds)}`
      await tx`DELETE FROM bluewave_core.tenant_addons WHERE tenant_id IN ${tx(createdTenantIds)}`
      await tx`DELETE FROM bluewave_core.tenants WHERE id IN ${tx(createdTenantIds)}`
    }
    if (createdAddonIds.length > 0) {
      await tx`DELETE FROM bluewave_core.plan_addons WHERE id IN ${tx(createdAddonIds)}`
    }
    if (createdFeatureIds.length > 0) {
      await tx`DELETE FROM bluewave_core.features WHERE id IN ${tx(createdFeatureIds)}`
    }
  })
}

beforeAll(async () => {
  const [pu] = await sql<{ id: string }[]>`
    SELECT id FROM bluewave_core.platform_users WHERE is_active = true LIMIT 1
  `
  if (pu) {
    actorPlatformUserId = pu.id
  } else {
    const [authUser] = await sql<{ id: string; email: string }[]>`
      SELECT id, email FROM auth.users LIMIT 1
    `
    if (authUser) {
      const [inserted] = await sql<{ id: string }[]>`
        INSERT INTO bluewave_core.platform_users (auth_user_id, email, full_name, status, is_active)
        VALUES (${authUser.id}, ${`${PREFIX}staff@example.com`}, 'T059 Temp Staff', 'active', true)
        ON CONFLICT (auth_user_id) DO UPDATE SET is_active = true
        RETURNING id
      `
      actorPlatformUserId = inserted!.id
    }
  }
})

afterAll(async () => {
  try {
    await cleanupDb()
  } finally {
    await sql.end({ timeout: 5 })
  }
})

describe('resolveTenantEntitlements unit precedence & limits (T059)', () => {
  const fUsers = { id: 'feat-users', code: 'max_users', valueType: 'numeric_limit' as const }
  const fPos = { id: 'feat-pos', code: 'module.pos', valueType: 'boolean' as const }
  const fShip = { id: 'feat-ship', code: 'shipping.integration', valueType: 'boolean' as const }

  it('computes plan baseline + additive add-ons + active override precedence', () => {
    const now = new Date('2026-12-01T12:00:00Z')
    const resolved = computeTenantEntitlements({
      tenantId: 'tenant-1',
      tenantStatus: 'active',
      now,
      subscription: {
        id: 'sub-1',
        status: 'active',
        planId: 'plan-1',
        planVersionId: 'pv-1',
        graceUntil: null,
      },
      catalogFeatures: [fUsers, fPos, fShip],
      planFeatures: [
        { featureId: fPos.id, isEnabled: true, tierValue: null },
        { featureId: fShip.id, isEnabled: false, tierValue: null },
      ],
      planLimits: [{ featureId: fUsers.id, limitValue: 10, isUnlimited: false }],
      activeAddons: [
        { featureId: fUsers.id, quantityIncrement: 5, quantity: 2 },
        { featureId: fShip.id, quantityIncrement: null, quantity: 1 },
      ],
      overrides: [
        {
          featureId: fUsers.id,
          overrideIsEnabled: true,
          overrideLimitValue: 50,
          overrideIsUnlimited: false,
          startsAt: '2026-11-30T00:00:00Z',
          expiresAt: '2026-12-10T00:00:00Z',
          revokedAt: null,
          createdAt: '2026-12-01T00:00:00Z',
        },
      ],
    })

    expect(resolved.features.module_pos).toBeUndefined()
    expect(resolved.features['module.pos']?.isEnabled).toBe(true)
    expect(resolved.features['module.pos']?.source).toBe('plan')
    expect(resolved.features['shipping.integration']?.isEnabled).toBe(true)
    expect(resolved.features['shipping.integration']?.source).toBe('addon')
    expect(resolved.features.max_users?.limitValue).toBe(50)
    expect(resolved.features.max_users?.source).toBe('override')
  })

  it('automatically revokes expired overrides and falls back to plan + add-on sum', () => {
    const now = new Date('2026-12-15T12:00:00Z')
    const resolved = computeTenantEntitlements({
      tenantId: 'tenant-1',
      tenantStatus: 'active',
      now,
      subscription: {
        id: 'sub-1',
        status: 'active',
        planId: 'plan-1',
        planVersionId: 'pv-1',
        graceUntil: null,
      },
      catalogFeatures: [fUsers, fPos],
      planFeatures: [{ featureId: fPos.id, isEnabled: true, tierValue: null }],
      planLimits: [{ featureId: fUsers.id, limitValue: 10, isUnlimited: false }],
      activeAddons: [{ featureId: fUsers.id, quantityIncrement: 5, quantity: 2 }],
      overrides: [
        {
          featureId: fUsers.id,
          overrideIsEnabled: true,
          overrideLimitValue: 99,
          overrideIsUnlimited: false,
          startsAt: '2026-12-01T00:00:00Z',
          expiresAt: '2026-12-10T00:00:00Z',
          revokedAt: null,
          createdAt: '2026-12-01T00:00:00Z',
        },
      ],
    })

    expect(resolved.features.max_users?.limitValue).toBe(20)
    expect(resolved.features.max_users?.source).toBe('addon')
    expect(evaluateTenantLimit(resolved, 'max_users', 18, 2).allowed).toBe(true)
    expect(evaluateTenantLimit(resolved, 'max_users', 20, 1)).toMatchObject({
      allowed: false,
      reason: 'LIMIT_EXCEEDED',
    })
  })

  it('disables all paid entitlements when tenant is suspended or past grace period', () => {
    const resolved = computeTenantEntitlements({
      tenantId: 'tenant-1',
      tenantStatus: 'suspended',
      subscription: {
        id: 'sub-1',
        status: 'active',
        planId: 'plan-1',
        planVersionId: 'pv-1',
        graceUntil: null,
      },
      catalogFeatures: [fUsers, fPos],
      planFeatures: [{ featureId: fPos.id, isEnabled: true, tierValue: null }],
      planLimits: [{ featureId: fUsers.id, limitValue: 10, isUnlimited: false }],
      activeAddons: [],
      overrides: [
        {
          featureId: fPos.id,
          overrideIsEnabled: true,
          overrideLimitValue: null,
          overrideIsUnlimited: null,
          startsAt: '2026-11-01T00:00:00Z',
          expiresAt: null,
          revokedAt: null,
          createdAt: '2026-11-01T00:00:00Z',
        },
      ],
    })

    expect(resolved.features['module.pos']?.isEnabled).toBe(false)
    expect(resolved.features['module.pos']?.source).toBe('disabled')
    expect(evaluateTenantLimit(resolved, 'max_users', 0, 1)).toMatchObject({
      allowed: false,
      reason: 'TENANT_SUSPENDED',
    })
  })
})

describe('resolveTenantEntitlements DB synchronization & auto-expiring overrides (T059)', () => {
  it('syncs snapshot to bluewave_core.tenant_entitlements and enforces active vs expired DB overrides', async () => {
    const codeSuffix = crypto.randomBytes(3).toString('hex')
    const [tenant] = await sql<{ id: string }[]>`
      INSERT INTO bluewave_core.tenants (
        tenant_code, slug, company_name, legal_name, email, status
      )
      VALUES (
        ${`BW-T-${PREFIX}${codeSuffix}`},
        ${`${PREFIX}${codeSuffix}`},
        'T059 Entitlement Co',
        'T059 Entitlement Co',
        ${`${PREFIX}${codeSuffix}@example.com`},
        'active'
      )
      RETURNING id
    `
    createdTenantIds.push(tenant!.id)

    const featCode = `${PREFIX}branches_${codeSuffix}`
    const [feat] = await sql<{ id: string }[]>`
      INSERT INTO bluewave_core.features (code, name, value_type, default_unit)
      VALUES (${featCode}, 'T059 Branches', 'numeric_limit', 'branches')
      RETURNING id
    `
    createdFeatureIds.push(feat!.id)

    const [addon] = await sql<{ id: string }[]>`
      INSERT INTO bluewave_core.plan_addons (code, name, feature_id, quantity_increment, is_public, is_active)
      VALUES (${`${PREFIX}addon_${codeSuffix}`}, 'Extra Branches Pack', ${feat!.id}, 3, false, true)
      RETURNING id
    `
    createdAddonIds.push(addon!.id)

    await sql`
      INSERT INTO bluewave_core.tenant_addons (tenant_id, addon_id, quantity, status)
      VALUES (${tenant!.id}, ${addon!.id}, 2, 'active')
    `

    // Active override: limit 25
    const [activeOv] = await sql<{ id: string }[]>`
      INSERT INTO bluewave_core.tenant_entitlement_overrides (
        tenant_id, feature_id, override_is_enabled, override_limit_value, reason, starts_at, expires_at, granted_by
      )
      VALUES (
        ${tenant!.id}, ${feat!.id}, true, 25, 'Temporary enterprise burst', now() - interval '1 hour', now() + interval '1 day', ${actorPlatformUserId}
      )
      RETURNING id
    `

    const duringOverride = await resolveTenantEntitlements(tenant!.id)
    expect(duringOverride.features[featCode]?.isEnabled).toBe(true)
    expect(duringOverride.features[featCode]?.limitValue).toBe(25)
    expect(duringOverride.features[featCode]?.source).toBe('override')

    const limitOk = await checkTenantLimit(tenant!.id, featCode, 20, 5)
    expect(limitOk.allowed).toBe(true)

    // Expire override -> auto-reverts to additive add-on (3 * 2 = 6)
    await sql`
      UPDATE bluewave_core.tenant_entitlement_overrides
      SET expires_at = now() - interval '5 minutes'
      WHERE id = ${activeOv!.id}
    `

    const afterExpiry = await resolveTenantEntitlements(tenant!.id)
    expect(afterExpiry.features[featCode]?.limitValue).toBe(6)
    expect(afterExpiry.features[featCode]?.source).toBe('addon')

    const limitFail = await checkTenantLimit(tenant!.id, featCode, 6, 1)
    expect(limitFail.allowed).toBe(false)
    expect(limitFail.reason).toBe('LIMIT_EXCEEDED')

    const [snapshotRow] = await sql<{ limit_value: string; source: string }[]>`
      SELECT limit_value::text AS limit_value, source
      FROM bluewave_core.tenant_entitlements
      WHERE tenant_id = ${tenant!.id} AND feature_id = ${feat!.id}
    `
    expect(Number(snapshotRow?.limit_value)).toBe(6)
    expect(snapshotRow?.source).toBe('addon')
  })
})
