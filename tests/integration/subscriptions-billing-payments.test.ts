import crypto from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import postgres from 'postgres'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { getServerEnv, resetEnvCacheForTest } from '@/server/env'
import { resolveAuthenticatedPlatformContext } from '@/server/functions/auth.server'
import {
  createDraftInvoiceHandler,
  finalizeInvoiceHandler,
  generateAndCacheInvoicePdf,
  getInvoiceDetailHandler,
  issueCreditNoteHandler,
} from '@/server/functions/invoices.server'
import {
  allocatePaymentToInvoicesHandler,
  getPaymentDetailHandler,
  processPaymentWebhookRequest,
  recordManualPaymentHandler,
  refundPaymentHandler,
} from '@/server/functions/payments.server'
import {
  cancelSubscriptionHandler,
  changeSubscriptionPlanHandler,
  createSubscriptionHandler,
  getSubscriptionDetailHandler,
  pauseOrResumeSubscriptionHandler,
} from '@/server/functions/subscriptions.server'
import { AuthorizationError } from '@/server/middleware/error'
import { createSupabaseAdminClient } from '@/server/supabase'
import type { Database } from '@/types/database.types'

const env = getServerEnv()
const sql = postgres(env.DIRECT_URL ?? env.DATABASE_URL, { max: 2 })
const admin = createSupabaseAdminClient()

const PREFIX = '__t068_'
const PASSWORD = 'TestPassword!2026#'

const createdAuthUserIds: string[] = []
const createdPlatformUserIds: string[] = []
const createdTenantIds: string[] = []
const createdSubscriptionIds: string[] = []
const createdInvoiceIds: string[] = []
const createdPaymentIds: string[] = []
const createdWebhookIds: string[] = []

let sysAdminCtx: Awaited<ReturnType<typeof resolveAuthenticatedPlatformContext>>
let supportCtx: Awaited<ReturnType<typeof resolveAuthenticatedPlatformContext>>
let tenantId = ''
let starterPlanId = ''
let starterVersionId = ''
let enterprisePlanId = ''
let enterpriseVersionId = ''
let vatTaxRateId = ''
let originalStripeSecret: string | undefined

async function createStaffContext(roleCode: 'sys_admin' | 'support_agent') {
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
    VALUES (${authRes.user.id}, ${email}, ${`T068 ${roleCode}`}, 'active', true)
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

beforeAll(async () => {
  originalStripeSecret = process.env.STRIPE_WEBHOOK_SECRET
  process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test_t068_secret_value'
  resetEnvCacheForTest()

  sysAdminCtx = await createStaffContext('sys_admin')
  supportCtx = await createStaffContext('support_agent')

  const [country] = await sql<{ id: string }[]>`
    SELECT id FROM bluewave_core.countries WHERE is_active = true LIMIT 1
  `
  const tenantCode = `BW-T068-${crypto.randomBytes(2).toString('hex').toUpperCase()}`
  const tenantSlug = tenantCode.toLowerCase()
  const [tenantRow] = await sql<{ id: string }[]>`
    INSERT INTO bluewave_core.tenants (
      tenant_code, slug, company_name, legal_name, email, country_id, status, default_currency_code
    )
    VALUES (
      ${tenantCode},
      ${tenantSlug},
      ${`${PREFIX}Billing Corp`},
      ${`${PREFIX}Billing Corp LLC`},
      ${`${PREFIX}billing@example.com`},
      ${country!.id},
      'active',
      'USD'
    )
    RETURNING id
  `
  tenantId = tenantRow!.id
  createdTenantIds.push(tenantId)

  const [starter] = await sql<{ id: string; version_id: string }[]>`
    SELECT p.id, pv.id AS version_id
    FROM bluewave_core.plans p
    JOIN bluewave_core.plan_versions pv ON pv.plan_id = p.id AND pv.is_active = true
    WHERE p.code = 'starter'
    LIMIT 1
  `
  const [enterprise] = await sql<{ id: string; version_id: string }[]>`
    SELECT p.id, pv.id AS version_id
    FROM bluewave_core.plans p
    JOIN bluewave_core.plan_versions pv ON pv.plan_id = p.id AND pv.is_active = true
    WHERE p.code = 'enterprise'
    LIMIT 1
  `
  starterPlanId = starter!.id
  starterVersionId = starter!.version_id
  enterprisePlanId = enterprise!.id
  enterpriseVersionId = enterprise!.version_id

  const [taxRow] = await sql<{ id: string }[]>`
    SELECT id FROM bluewave_core.tax_rates WHERE is_active = true AND rate_percent > 0 ORDER BY rate_percent DESC LIMIT 1
  `
  vatTaxRateId = taxRow!.id
})

afterAll(async () => {
  process.env.STRIPE_WEBHOOK_SECRET = originalStripeSecret
  resetEnvCacheForTest()

  await sql.begin(async (tx) => {
    await tx`SET LOCAL session_replication_role = 'replica'`

    if (createdWebhookIds.length > 0) {
      await tx`DELETE FROM bluewave_core.payment_webhook_events WHERE id IN ${tx(createdWebhookIds)}`
    }
    if (createdPaymentIds.length > 0) {
      await tx`DELETE FROM bluewave_core.payment_allocations WHERE payment_id IN ${tx(createdPaymentIds)}`
      await tx`DELETE FROM bluewave_core.refunds WHERE payment_id IN ${tx(createdPaymentIds)}`
      await tx`DELETE FROM bluewave_core.payment_transactions WHERE payment_id IN ${tx(createdPaymentIds)}`
      await tx`DELETE FROM bluewave_core.payments WHERE id IN ${tx(createdPaymentIds)}`
    }
    if (createdInvoiceIds.length > 0) {
      await tx`DELETE FROM bluewave_core.coupon_redemptions WHERE invoice_id IN ${tx(createdInvoiceIds)}`
      await tx`DELETE FROM bluewave_core.billing_documents WHERE invoice_id IN ${tx(createdInvoiceIds)}`
      await tx`DELETE FROM bluewave_core.credit_note_lines WHERE credit_note_id IN (SELECT id FROM bluewave_core.credit_notes WHERE invoice_id IN ${tx(createdInvoiceIds)})`
      await tx`DELETE FROM bluewave_core.credit_notes WHERE invoice_id IN ${tx(createdInvoiceIds)}`
      await tx`DELETE FROM bluewave_core.invoice_events WHERE invoice_id IN ${tx(createdInvoiceIds)}`
      await tx`DELETE FROM bluewave_core.invoice_taxes WHERE invoice_id IN ${tx(createdInvoiceIds)}`
      await tx`DELETE FROM bluewave_core.invoice_lines WHERE invoice_id IN ${tx(createdInvoiceIds)}`
      await tx`DELETE FROM bluewave_core.invoices WHERE id IN ${tx(createdInvoiceIds)}`
    }
    if (createdSubscriptionIds.length > 0) {
      await tx`DELETE FROM bluewave_core.subscription_discounts WHERE subscription_id IN ${tx(createdSubscriptionIds)}`
      await tx`DELETE FROM bluewave_core.subscription_pauses WHERE subscription_id IN ${tx(createdSubscriptionIds)}`
      await tx`DELETE FROM bluewave_core.subscription_cancellations WHERE subscription_id IN ${tx(createdSubscriptionIds)}`
      await tx`DELETE FROM bluewave_core.subscription_trials WHERE subscription_id IN ${tx(createdSubscriptionIds)}`
      await tx`DELETE FROM bluewave_core.subscription_schedules WHERE subscription_id IN ${tx(createdSubscriptionIds)}`
      await tx`DELETE FROM bluewave_core.subscription_changes WHERE subscription_id IN ${tx(createdSubscriptionIds)}`
      await tx`DELETE FROM bluewave_core.subscription_history WHERE subscription_id IN ${tx(createdSubscriptionIds)}`
      await tx`DELETE FROM bluewave_core.subscription_items WHERE subscription_id IN ${tx(createdSubscriptionIds)}`
      await tx`DELETE FROM bluewave_core.subscriptions WHERE id IN ${tx(createdSubscriptionIds)}`
    }
    if (createdTenantIds.length > 0) {
      await tx`DELETE FROM bluewave_core.platform_audit_logs WHERE entity_id IN ${tx(createdTenantIds)}`
      await tx`DELETE FROM bluewave_core.billing_profiles WHERE billing_customer_id IN (SELECT id FROM bluewave_core.billing_customers WHERE tenant_id IN ${tx(createdTenantIds)})`
      await tx`DELETE FROM bluewave_core.billing_customers WHERE tenant_id IN ${tx(createdTenantIds)}`
      await tx`DELETE FROM bluewave_core.tenant_entitlements WHERE tenant_id IN ${tx(createdTenantIds)}`
      await tx`DELETE FROM bluewave_core.tenants WHERE id IN ${tx(createdTenantIds)}`
    }
    if (createdPlatformUserIds.length > 0) {
      await tx`DELETE FROM bluewave_core.platform_audit_logs WHERE actor_platform_user_id IN ${tx(createdPlatformUserIds)}`
      await tx`DELETE FROM bluewave_core.platform_user_roles WHERE platform_user_id IN ${tx(createdPlatformUserIds)}`
      await tx`DELETE FROM bluewave_core.platform_users WHERE id IN ${tx(createdPlatformUserIds)}`
    }
  })

  for (const authUserId of createdAuthUserIds) {
    await admin.auth.admin.deleteUser(authUserId).catch(() => {})
  }

  await sql.end({ timeout: 5 })
})

describe('T068: Subscriptions, Immutable Billing, Payments & Webhooks Integration', () => {
  let subscriptionId = ''
  let invoiceId = ''
  let paymentId = ''

  it('provisions a trial subscription, upgrades plan with proration, pauses/resumes, and schedules cancellation', async () => {
    const created = await createSubscriptionHandler(sysAdminCtx, {
      tenantId,
      planId: starterPlanId,
      planVersionId: starterVersionId,
      billingIntervalCode: 'monthly',
      currencyCode: 'USD',
      startAsTrial: true,
      trialDays: 14,
    })
    subscriptionId = created.subscriptionId
    createdSubscriptionIds.push(subscriptionId)
    expect(created.status).toBe('trialing')

    const upgraded = await changeSubscriptionPlanHandler(sysAdminCtx, {
      subscriptionId,
      targetPlanId: enterprisePlanId,
      targetPlanVersionId: enterpriseVersionId,
      targetBillingIntervalCode: 'monthly',
      timing: 'immediate',
      prorationBehavior: 'create_prorations',
    })
    expect(upgraded.scheduled).toBe(false)

    await pauseOrResumeSubscriptionHandler(sysAdminCtx, {
      subscriptionId,
      action: 'pause',
      reason: 'Customer requested seasonal freeze',
    })
    const paused = await getSubscriptionDetailHandler(sysAdminCtx, subscriptionId)
    expect(paused.status).toBe('paused')

    await pauseOrResumeSubscriptionHandler(sysAdminCtx, {
      subscriptionId,
      action: 'resume',
    })
    const resumed = await getSubscriptionDetailHandler(sysAdminCtx, subscriptionId)
    expect(resumed.status).toBe('active')

    await cancelSubscriptionHandler(sysAdminCtx, {
      subscriptionId,
      cancelMode: 'period_end',
      reasonCode: 'test_cancel',
    })
    const scheduledCancel = await getSubscriptionDetailHandler(sysAdminCtx, subscriptionId)
    expect(scheduledCancel.cancelAtPeriodEnd).toBe(true)
  })

  it('enforces RBAC denial for support_agent trying to finalize invoices', async () => {
    const draft = await createDraftInvoiceHandler(sysAdminCtx, {
      tenantId,
      subscriptionId,
      invoiceType: 'subscription',
      currencyCode: 'USD',
      couponCode: 'WELCOME20',
      taxRateId: vatTaxRateId,
      lines: [
        {
          lineType: 'subscription',
          description: 'Enterprise Monthly License',
          quantity: 1,
          unitAmount: 500,
        },
      ],
    })
    invoiceId = draft.invoiceId
    createdInvoiceIds.push(invoiceId)

    await expect(finalizeInvoiceHandler(supportCtx, invoiceId)).rejects.toBeInstanceOf(
      AuthorizationError,
    )
  })

  it('finalizes draft invoice with coupon + tax, enforces SQL immutability triggers, issues credit note, and generates PDF', async () => {
    const finalized = await finalizeInvoiceHandler(sysAdminCtx, invoiceId)
    expect(finalized.invoiceNumber).toMatch(/^BW-INV-/)
    expect(finalized.totalAmount).toBeGreaterThan(0)

    // Verify PostgreSQL immutability trigger rejects mutation of finalized invoice totalAmount & lines
    await expect(
      sql`UPDATE bluewave_core.invoices SET total_amount = 999999 WHERE id = ${invoiceId}`,
    ).rejects.toThrow()

    await expect(
      sql`INSERT INTO bluewave_core.invoice_lines (invoice_id, line_type, description, quantity, unit_amount, line_total) VALUES (${invoiceId}, 'one_time', 'Tamper line', 1, 100, 100)`,
    ).rejects.toThrow()

    // Issue partial credit note
    const cn = await issueCreditNoteHandler(sysAdminCtx, {
      invoiceId,
      reason: 'Goodwill discount credit',
      lines: [
        {
          description: 'Goodwill adjustment',
          quantity: 1,
          unitAmount: 50,
          taxAmount: 0,
        },
      ],
    })
    expect(cn.creditNoteNumber).toMatch(/^BW-CN-/)

    const detail = await getInvoiceDetailHandler(sysAdminCtx, invoiceId)
    expect(detail.creditNotes.length).toBe(1)
    expect(detail.amountDue).toBeLessThan(detail.totalAmount)

    // Generate PDF bytes cleanly
    const pdf = await generateAndCacheInvoicePdf(sysAdminCtx, invoiceId, false)
    expect(Buffer.from(pdf.bytes).toString('utf8', 0, 8)).toContain('%PDF-1.7')
  })

  it('records manual payment, allocates partially then fully to invoice, and processes a refund', async () => {
    const detailBefore = await getInvoiceDetailHandler(sysAdminCtx, invoiceId)
    const payAmount = detailBefore.amountDue

    const payment = await recordManualPaymentHandler(sysAdminCtx, {
      tenantId,
      providerCode: 'manual_bank_transfer',
      methodCode: 'bank_transfer',
      currencyCode: 'USD',
      amount: payAmount,
      externalReference: 'WIRE-T068-001',
    })
    paymentId = payment.paymentId
    createdPaymentIds.push(paymentId)

    const half = Number((payAmount / 2).toFixed(2))
    const remainder = Number((payAmount - half).toFixed(4))

    await allocatePaymentToInvoicesHandler(sysAdminCtx, {
      paymentId,
      allocations: [{ invoiceId, amount: half }],
    })

    const partiallyPaid = await getInvoiceDetailHandler(sysAdminCtx, invoiceId)
    expect(partiallyPaid.status).toBe('partially_paid')

    await allocatePaymentToInvoicesHandler(sysAdminCtx, {
      paymentId,
      allocations: [{ invoiceId, amount: remainder }],
    })

    const fullyPaid = await getInvoiceDetailHandler(sysAdminCtx, invoiceId)
    expect(fullyPaid.status).toBe('paid')
    expect(fullyPaid.amountDue).toBe(0)

    const refund = await refundPaymentHandler(sysAdminCtx, {
      paymentId,
      amount: 25,
      reason: 'Partial refund test',
    })
    expect(refund.refundNumber).toMatch(/^BW-REF-/)

    const payDetail = await getPaymentDetailHandler(sysAdminCtx, paymentId)
    expect(payDetail.refundedAmount).toBe(25)
    expect(payDetail.status).toBe('partially_refunded')
  })

  it('verifies Stripe webhook HMAC signature (401 invalid, 200 valid, 200 deduplicated replay)', async () => {
    const payload = JSON.stringify({
      id: `evt_t068_${crypto.randomBytes(4).toString('hex')}`,
      type: 'payment_intent.succeeded',
      data: {
        object: {
          id: `pi_t068_${crypto.randomBytes(4).toString('hex')}`,
          amount_received: 19900,
          currency: 'usd',
          metadata: { tenantId, invoiceId },
        },
      },
    })

    // 1. Invalid signature -> 401
    const badRes = await processPaymentWebhookRequest(
      'stripe',
      payload,
      new Headers({ 'stripe-signature': `t=${Math.floor(Date.now() / 1000)},v1=deadbeef` }),
    )
    expect(badRes.statusCode).toBe(401)

    // 2. Valid signature -> 200
    const ts = Math.floor(Date.now() / 1000)
    const sig = crypto
      .createHmac('sha256', process.env.STRIPE_WEBHOOK_SECRET!)
      .update(`${ts}.${payload}`, 'utf8')
      .digest('hex')

    const validHeaders = new Headers({ 'stripe-signature': `t=${ts},v1=${sig}` })
    const okRes = await processPaymentWebhookRequest('stripe', payload, validHeaders)
    expect(okRes.statusCode).toBe(200)
    expect(okRes.body.deduplicated).toBe(false)
    if (typeof okRes.body.eventId === 'string') {
      createdWebhookIds.push(okRes.body.eventId)
    }

    // 3. Replay -> 200 deduplicated: true
    const replayRes = await processPaymentWebhookRequest('stripe', payload, validHeaders)
    expect(replayRes.statusCode).toBe(200)
    expect(replayRes.body.deduplicated).toBe(true)
  })
})
