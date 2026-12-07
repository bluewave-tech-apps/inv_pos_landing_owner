import crypto from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import postgres from 'postgres'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { getServerEnv } from '@/server/env'
import { resolveAuthenticatedPlatformContext } from '@/server/functions/auth.server'
import {
  generateOverageInvoiceHandler,
  getTenantUsageSummaryHandler,
  grantUsagePackageHandler,
  upsertTenantUsageLimitHandler,
} from '@/server/functions/usage.server'
import { AppError } from '@/server/middleware/error'
import { createSupabaseAdminClient } from '@/server/supabase'
import { ingestUsageEvent } from '@/server/usage/metering-engine'
import type { Database } from '@/types/database.types'

const env = getServerEnv()
const sql = postgres(env.DIRECT_URL ?? env.DATABASE_URL, { max: 2 })
const admin = createSupabaseAdminClient()

const PREFIX = '__t081_'
const PASSWORD = 'TestPassword!2026#'

const createdAuthUserIds: string[] = []
const createdPlatformUserIds: string[] = []
const createdTenantIds: string[] = []
const createdInvoiceIds: string[] = []

let sysAdminCtx: Awaited<ReturnType<typeof resolveAuthenticatedPlatformContext>>
let tenantId = ''
let shipmentMetricId = ''
let orderMetricId = ''

async function createSysAdminContext() {
  const email = `${PREFIX}sys_${crypto.randomBytes(3).toString('hex')}@example.com`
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
    VALUES (${authRes.user.id}, ${email}, 'T081 SysAdmin', 'active', true)
    RETURNING id
  `
  createdPlatformUserIds.push(pu!.id)

  const [roleRow] = await sql<{ id: string }[]>`
    SELECT id FROM bluewave_core.platform_roles WHERE code = 'sys_admin'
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

beforeAll(async () => {
  sysAdminCtx = await createSysAdminContext()

  const [country] = await sql<{ id: string }[]>`
    SELECT id FROM bluewave_core.countries WHERE is_active = true LIMIT 1
  `
  const tenantCode = `BW-T081-${crypto.randomBytes(2).toString('hex').toUpperCase()}`
  const [tenantRow] = await sql<{ id: string }[]>`
    INSERT INTO bluewave_core.tenants (
      tenant_code, slug, company_name, legal_name, email, country_id, status, default_currency_code
    )
    VALUES (
      ${tenantCode},
      ${tenantCode.toLowerCase()},
      ${`${PREFIX}Ship Corp`},
      ${`${PREFIX}Ship Corp LLC`},
      ${`${PREFIX}ship@example.com`},
      ${country!.id},
      'active',
      'USD'
    )
    RETURNING id
  `
  tenantId = tenantRow!.id
  createdTenantIds.push(tenantId)

  const [shipM] = await sql<{ id: string }[]>`
    SELECT id FROM bluewave_core.usage_metrics WHERE code = 'shipment_created'
  `
  const [ordM] = await sql<{ id: string }[]>`
    SELECT id FROM bluewave_core.usage_metrics WHERE code = 'order_created'
  `
  shipmentMetricId = shipM!.id
  orderMetricId = ordM!.id
})

afterAll(async () => {
  await sql.begin(async (tx) => {
    await tx`SET LOCAL session_replication_role = 'replica'`

    if (createdInvoiceIds.length > 0) {
      await tx`DELETE FROM bluewave_core.invoice_events WHERE invoice_id IN ${tx(createdInvoiceIds)}`
      await tx`DELETE FROM bluewave_core.invoice_lines WHERE invoice_id IN ${tx(createdInvoiceIds)}`
      await tx`DELETE FROM bluewave_core.invoices WHERE id IN ${tx(createdInvoiceIds)}`
    }
    if (createdTenantIds.length > 0) {
      await tx`DELETE FROM bluewave_core.billing_profiles WHERE billing_customer_id IN (SELECT id FROM bluewave_core.billing_customers WHERE tenant_id IN ${tx(createdTenantIds)})`
      await tx`DELETE FROM bluewave_core.billing_customers WHERE tenant_id IN ${tx(createdTenantIds)}`
      await tx`DELETE FROM bluewave_core.tenant_usage_transactions WHERE tenant_id IN ${tx(createdTenantIds)}`
      await tx`DELETE FROM bluewave_core.tenant_usage_balances WHERE tenant_id IN ${tx(createdTenantIds)}`
      await tx`DELETE FROM bluewave_core.tenant_usage_packages WHERE tenant_id IN ${tx(createdTenantIds)}`
      await tx`DELETE FROM bluewave_core.usage_overages WHERE tenant_id IN ${tx(createdTenantIds)}`
      await tx`DELETE FROM bluewave_core.usage_alerts WHERE tenant_id IN ${tx(createdTenantIds)}`
      await tx`DELETE FROM bluewave_core.usage_limits WHERE tenant_id IN ${tx(createdTenantIds)}`
      await tx`DELETE FROM bluewave_core.usage_aggregations WHERE tenant_id IN ${tx(createdTenantIds)}`
      await tx`DELETE FROM bluewave_core.usage_records WHERE tenant_id IN ${tx(createdTenantIds)}`
      await tx`DELETE FROM bluewave_core.usage_events WHERE tenant_id IN ${tx(createdTenantIds)}`
      await tx`DELETE FROM bluewave_core.platform_audit_logs WHERE entity_id IN ${tx(createdTenantIds)}`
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
  await sql.end({ timeout: 5 })
})

describe('T081: Shipping & Usage-Based Metering Integration', () => {
  it('enforces strict idempotency on duplicate idempotencyKey without double counting', async () => {
    const key = `ship_idem_${crypto.randomBytes(4).toString('hex')}`
    const first = await ingestUsageEvent({
      tenantId,
      productCode: 'shipping_delivery',
      metricCode: 'shipment_created',
      idempotencyKey: key,
      quantity: 10,
      sourceSystem: 'fleetbase-connector',
    })
    expect(first.deduplicated).toBe(false)
    expect(first.allocationSource).toBe('included')
    expect(first.includedRemaining).toBe(90)

    const replay = await ingestUsageEvent({
      tenantId,
      productCode: 'shipping_delivery',
      metricCode: 'shipment_created',
      idempotencyKey: key,
      quantity: 10,
      sourceSystem: 'fleetbase-connector',
    })
    expect(replay.deduplicated).toBe(true)
    expect(replay.eventId).toBe(first.eventId)
    expect(replay.includedRemaining).toBe(90)
  })

  it('triggers 80% and 100% threshold alerts, consumes prepaid package FIFO, accrues overage, and generates invoice', async () => {
    // 10 already consumed from 100 included -> consume 75 more = 85 total (triggers 80% alert)
    const alert80 = await ingestUsageEvent({
      tenantId,
      metricCode: 'shipment_created',
      idempotencyKey: `ship_80_${crypto.randomBytes(3).toString('hex')}`,
      quantity: 75,
      sourceSystem: 'fleetbase-connector',
    })
    expect(alert80.triggeredThresholds).toContain(80)
    expect(alert80.includedRemaining).toBe(15)

    // Grant a 30-unit prepaid package
    await grantUsagePackageHandler(sysAdminCtx, {
      tenantId,
      metricId: shipmentMetricId,
      packageName: 'T081 Prepaid 30',
      purchasedUnits: 30,
      pricePaid: 10,
      currencyCode: 'USD',
    })

    // Consume 25 -> 15 from included + 10 from prepaid -> crosses 100% of included
    const consumePkg = await ingestUsageEvent({
      tenantId,
      metricCode: 'shipment_created',
      idempotencyKey: `ship_100_${crypto.randomBytes(3).toString('hex')}`,
      quantity: 25,
      sourceSystem: 'fleetbase-connector',
    })
    expect(consumePkg.triggeredThresholds).toContain(100)
    expect(consumePkg.allocationSource).toBe('prepaid_package')
    expect(consumePkg.includedRemaining).toBe(0)
    expect(consumePkg.prepaidRemaining).toBe(20)
    expect(consumePkg.overageAccrued).toBe(0)

    // Consume 30 -> 20 from remaining prepaid + 10 overage at $0.45 = $4.50
    const overageEvt = await ingestUsageEvent({
      tenantId,
      metricCode: 'shipment_created',
      idempotencyKey: `ship_over_${crypto.randomBytes(3).toString('hex')}`,
      quantity: 30,
      sourceSystem: 'fleetbase-connector',
    })
    expect(overageEvt.allocationSource).toBe('overage')
    expect(overageEvt.prepaidRemaining).toBe(0)
    expect(overageEvt.billableQuantity).toBe(10)
    expect(overageEvt.ratedAmount).toBeCloseTo(4.5, 2)
    expect(overageEvt.overageAccrued).toBe(10)

    const summary = await getTenantUsageSummaryHandler(sysAdminCtx, tenantId)
    expect(summary.alerts.some((a) => a.thresholdPercent === 80)).toBe(true)
    expect(summary.alerts.some((a) => a.thresholdPercent === 100)).toBe(true)

    const invRes = await generateOverageInvoiceHandler(sysAdminCtx, tenantId)
    expect(invRes.overageCount).toBe(1)
    expect(invRes.totalAmount).toBeCloseTo(4.5, 2)
    if (invRes.invoiceId) createdInvoiceIds.push(invRes.invoiceId)
  })

  it('rejects excess consumption when enforcement_mode=block without recording event', async () => {
    await upsertTenantUsageLimitHandler(sysAdminCtx, {
      tenantId,
      metricId: orderMetricId,
      hardLimit: 500,
      softAlertThresholds: [80, 100],
      enforcementMode: 'block',
    })

    // Consume all 500 included units of order_created
    const ok = await ingestUsageEvent({
      tenantId,
      metricCode: 'order_created',
      idempotencyKey: `ord_full_${crypto.randomBytes(3).toString('hex')}`,
      quantity: 500,
      sourceSystem: 'pos-sync',
    })
    expect(ok.includedRemaining).toBe(0)

    // Next order must fail with 429 USAGE_QUOTA_EXCEEDED
    const blockedKey = `ord_blocked_${crypto.randomBytes(3).toString('hex')}`
    await expect(
      ingestUsageEvent({
        tenantId,
        metricCode: 'order_created',
        idempotencyKey: blockedKey,
        quantity: 1,
        sourceSystem: 'pos-sync',
      }),
    ).rejects.toMatchObject({
      statusCode: 429,
      code: 'USAGE_QUOTA_EXCEEDED',
    })
    expect(AppError).toBeDefined()

    // Verify rejected event was NOT persisted
    const existing = await sql`
      SELECT id FROM bluewave_core.usage_events
      WHERE tenant_id = ${tenantId} AND idempotency_key = ${blockedKey}
    `
    expect(existing.length).toBe(0)
  })
})
