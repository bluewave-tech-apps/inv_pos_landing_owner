import crypto from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import postgres from 'postgres'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { getServerEnv } from '@/server/env'
import { resolveAuthenticatedPlatformContext } from '@/server/functions/auth.server'
import {
  finalizeInvoiceHandler,
  generateAndCacheInvoicePdf,
  generateSubscriptionInvoiceHandler,
  getInvoiceDetailHandler,
  getTenantBillingPreviewHandler,
} from '@/server/functions/invoices.server'
import {
  createPlanHandler,
  createPlanVersionHandler,
  getPlanDetailAdminHandler,
  listPlansAdminHandler,
  updateDraftPlanVersionHandler,
  updatePlanMetadataHandler,
} from '@/server/functions/plans.server'
import {
  changeSubscriptionPlanHandler,
  createSubscriptionHandler,
} from '@/server/functions/subscriptions.server'
import { ConflictError, ValidationError } from '@/server/middleware/error'
import { createSupabaseAdminClient } from '@/server/supabase'
import type { Database } from '@/types/database.types'

const env = getServerEnv()
const sql = postgres(env.DIRECT_URL ?? env.DATABASE_URL, { max: 2 })
const admin = createSupabaseAdminClient()

const PREFIX = `__t_ppi_${crypto.randomBytes(2).toString('hex')}_`
const PASSWORD = 'TestPassword!2026#'

const createdAuthUserIds: string[] = []
const createdPlatformUserIds: string[] = []
const createdTenantIds: string[] = []
const createdPlanIds: string[] = []
const createdProductIds: string[] = []
const createdFeatureIds: string[] = []
const createdSubscriptionIds: string[] = []
const createdInvoiceIds: string[] = []

let sysAdminCtx: Awaited<ReturnType<typeof resolveAuthenticatedPlatformContext>>
let tenantId = ''
let publishedProdAId = ''
let publishedProdACoreModId = ''
let publishedProdAOptModId = ''
let publishedProdBId = ''
let draftProdId = ''
let activeFeatureId = ''
let activeLimitFeatureId = ''

beforeAll(async () => {
  const email = `${PREFIX}admin@example.com`
  const { data: authRes, error } = await admin.auth.admin.createUser({
    email,
    password: PASSWORD,
    email_confirm: true,
  })
  if (error || !authRes.user) throw new Error(`Auth create failed: ${error?.message}`)
  createdAuthUserIds.push(authRes.user.id)

  const [pu] = await sql<{ id: string }[]>`
    INSERT INTO bluewave_core.platform_users (auth_user_id, email, full_name, status, is_active)
    VALUES (${authRes.user.id}, ${email}, 'PPI Admin', 'active', true)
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

  const anonClient = createClient<Database, 'bluewave_core'>(
    env.VITE_SUPABASE_URL,
    env.supabaseAnonKey,
    {
      db: { schema: 'bluewave_core' },
      auth: { persistSession: false, autoRefreshToken: false },
    },
  )
  const signIn = await anonClient.auth.signInWithPassword({ email, password: PASSWORD })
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
  sysAdminCtx = await resolveAuthenticatedPlatformContext(authed)

  // Seed 2 published products + 1 draft product + modules
  const [prodA] = await sql<{ id: string }[]>`
    INSERT INTO bluewave_core.products (code, name, slug, short_description, product_type, status, is_public_visible)
    VALUES (${`${PREFIX}prod_a`}, 'Test Published Product A', ${`${PREFIX}prod-a`}, 'Published test product A', 'core_app', 'published', true)
    RETURNING id
  `
  publishedProdAId = prodA!.id
  createdProductIds.push(publishedProdAId)

  const [modCore] = await sql<{ id: string }[]>`
    INSERT INTO bluewave_core.product_modules (product_id, code, name, is_core, display_order)
    VALUES (${publishedProdAId}, 'core_mod', 'Core Module', true, 1)
    RETURNING id
  `
  publishedProdACoreModId = modCore!.id

  const [modOpt] = await sql<{ id: string }[]>`
    INSERT INTO bluewave_core.product_modules (product_id, code, name, is_core, display_order)
    VALUES (${publishedProdAId}, 'opt_mod', 'Optional Module', false, 2)
    RETURNING id
  `
  publishedProdAOptModId = modOpt!.id

  const [prodB] = await sql<{ id: string }[]>`
    INSERT INTO bluewave_core.products (code, name, slug, short_description, product_type, status, is_public_visible)
    VALUES (${`${PREFIX}prod_b`}, 'Test Published Product B', ${`${PREFIX}prod-b`}, 'Published test product B', 'addon_service', 'published', true)
    RETURNING id
  `
  publishedProdBId = prodB!.id
  createdProductIds.push(publishedProdBId)

  const [prodDraft] = await sql<{ id: string }[]>`
    INSERT INTO bluewave_core.products (code, name, slug, short_description, product_type, status, is_public_visible)
    VALUES (${`${PREFIX}prod_draft`}, 'Test Draft Product', ${`${PREFIX}prod-draft`}, 'Draft test product', 'core_app', 'draft', false)
    RETURNING id
  `
  draftProdId = prodDraft!.id
  createdProductIds.push(draftProdId)

  // Seed 2 features linked to Product A
  const [fBool] = await sql<{ id: string }[]>`
    INSERT INTO bluewave_core.features (product_id, code, name, value_type, is_active)
    VALUES (${publishedProdAId}, ${`${PREFIX}feat_bool`}, 'Test Boolean Feature', 'boolean', true)
    RETURNING id
  `
  activeFeatureId = fBool!.id
  createdFeatureIds.push(activeFeatureId)

  const [fLimit] = await sql<{ id: string }[]>`
    INSERT INTO bluewave_core.features (product_id, code, name, value_type, default_unit, is_active)
    VALUES (${publishedProdAId}, ${`${PREFIX}feat_limit`}, 'Test Numeric Limit', 'numeric_limit', 'seats', true)
    RETURNING id
  `
  activeLimitFeatureId = fLimit!.id
  createdFeatureIds.push(activeLimitFeatureId)

  const [country] = await sql<{ id: string }[]>`
    SELECT id FROM bluewave_core.countries WHERE is_active = true LIMIT 1
  `
  const tCode = `BW-PPI-${crypto.randomBytes(2).toString('hex').toUpperCase()}`
  const [tenant] = await sql<{ id: string }[]>`
    INSERT INTO bluewave_core.tenants (tenant_code, slug, company_name, legal_name, email, country_id, status, default_currency_code)
    VALUES (${tCode}, ${tCode.toLowerCase()}, ${`${PREFIX}Tenant Co`}, ${`${PREFIX}Tenant Co LLC`}, ${`${PREFIX}tenant@example.com`}, ${country!.id}, 'active', 'USD')
    RETURNING id
  `
  tenantId = tenant!.id
  createdTenantIds.push(tenantId)
})

afterAll(async () => {
  await sql.begin(async (tx) => {
    await tx`SET LOCAL session_replication_role = 'replica'`
    if (createdInvoiceIds.length > 0) {
      await tx`DELETE FROM bluewave_core.billing_documents WHERE invoice_id IN ${tx(createdInvoiceIds)}`
      await tx`DELETE FROM bluewave_core.invoice_events WHERE invoice_id IN ${tx(createdInvoiceIds)}`
      await tx`DELETE FROM bluewave_core.invoice_taxes WHERE invoice_id IN ${tx(createdInvoiceIds)}`
      await tx`DELETE FROM bluewave_core.invoice_lines WHERE invoice_id IN ${tx(createdInvoiceIds)}`
      await tx`DELETE FROM bluewave_core.invoices WHERE id IN ${tx(createdInvoiceIds)}`
    }
    if (createdSubscriptionIds.length > 0) {
      await tx`DELETE FROM bluewave_core.subscription_changes WHERE subscription_id IN ${tx(createdSubscriptionIds)}`
      await tx`DELETE FROM bluewave_core.subscription_history WHERE subscription_id IN ${tx(createdSubscriptionIds)}`
      await tx`DELETE FROM bluewave_core.subscription_items WHERE subscription_id IN ${tx(createdSubscriptionIds)}`
      await tx`DELETE FROM bluewave_core.subscriptions WHERE id IN ${tx(createdSubscriptionIds)}`
    }
    if (createdTenantIds.length > 0) {
      await tx`DELETE FROM bluewave_core.tenant_product_modules WHERE tenant_product_id IN (SELECT id FROM bluewave_core.tenant_products WHERE tenant_id IN ${tx(createdTenantIds)})`
      await tx`DELETE FROM bluewave_core.tenant_products WHERE tenant_id IN ${tx(createdTenantIds)}`
      await tx`DELETE FROM bluewave_core.tenant_entitlements WHERE tenant_id IN ${tx(createdTenantIds)}`
      await tx`DELETE FROM bluewave_core.billing_profiles WHERE billing_customer_id IN (SELECT id FROM bluewave_core.billing_customers WHERE tenant_id IN ${tx(createdTenantIds)})`
      await tx`DELETE FROM bluewave_core.billing_customers WHERE tenant_id IN ${tx(createdTenantIds)}`
      await tx`DELETE FROM bluewave_core.tenants WHERE id IN ${tx(createdTenantIds)}`
    }
    if (createdPlanIds.length > 0) {
      await tx`DELETE FROM bluewave_core.plan_change_history WHERE plan_id IN ${tx(createdPlanIds)}`
      await tx`DELETE FROM bluewave_core.plan_version_product_modules WHERE plan_version_product_id IN (SELECT id FROM bluewave_core.plan_version_products WHERE plan_version_id IN (SELECT id FROM bluewave_core.plan_versions WHERE plan_id IN ${tx(createdPlanIds)}))`
      await tx`DELETE FROM bluewave_core.plan_version_products WHERE plan_version_id IN (SELECT id FROM bluewave_core.plan_versions WHERE plan_id IN ${tx(createdPlanIds)})`
      await tx`DELETE FROM bluewave_core.plan_features WHERE plan_version_id IN (SELECT id FROM bluewave_core.plan_versions WHERE plan_id IN ${tx(createdPlanIds)})`
      await tx`DELETE FROM bluewave_core.plan_limits WHERE plan_version_id IN (SELECT id FROM bluewave_core.plan_versions WHERE plan_id IN ${tx(createdPlanIds)})`
      await tx`DELETE FROM bluewave_core.plan_prices WHERE plan_version_id IN (SELECT id FROM bluewave_core.plan_versions WHERE plan_id IN ${tx(createdPlanIds)})`
      await tx`DELETE FROM bluewave_core.plan_versions WHERE plan_id IN ${tx(createdPlanIds)}`
      await tx`DELETE FROM bluewave_core.plans WHERE id IN ${tx(createdPlanIds)}`
    }
    if (createdFeatureIds.length > 0) {
      await tx`DELETE FROM bluewave_core.features WHERE id IN ${tx(createdFeatureIds)}`
    }
    if (createdProductIds.length > 0) {
      await tx`DELETE FROM bluewave_core.product_modules WHERE product_id IN ${tx(createdProductIds)}`
      await tx`DELETE FROM bluewave_core.products WHERE id IN ${tx(createdProductIds)}`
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

describe('Plans, Published Products/Modules & Subscription-Driven Invoicing Integration', () => {
  let planAId = ''
  let planAVersion1Id = ''
  let planBId = ''
  let subscriptionId = ''

  it('lists only published active products and rejects draft products on plan creation', async () => {
    const listRes = await listPlansAdminHandler(sysAdminCtx)
    const prodIds = new Set(listRes.publishedProducts.map((p) => p.id))
    expect(prodIds.has(publishedProdAId)).toBe(true)
    expect(prodIds.has(publishedProdBId)).toBe(true)
    expect(prodIds.has(draftProdId)).toBe(false)

    await expect(
      createPlanHandler(sysAdminCtx, {
        code: `${PREFIX}bad_plan`,
        name: 'Bad Draft Product Plan',
        slug: `${PREFIX}bad-plan`,
        pricingModel: 'fixed',
        status: 'draft',
        prices: [{ billingIntervalCode: 'monthly', currencyCode: 'USD', unitAmount: 49 }],
        products: [{ productId: draftProdId, moduleIds: [] }],
      }),
    ).rejects.toBeInstanceOf(ValidationError)
  })

  it('creates draft plan with multi-currency prices, published products/modules & features, allows draft v1 edit, then enforces immutability after publish', async () => {
    const createdA = await createPlanHandler(sysAdminCtx, {
      code: `${PREFIX}plan_a`,
      name: 'PPI Plan A',
      slug: `${PREFIX}plan-a`,
      pricingModel: 'fixed',
      status: 'draft',
      isPublic: true,
      prices: [
        { billingIntervalCode: 'monthly', currencyCode: 'USD', unitAmount: 120 },
        { billingIntervalCode: 'annual', currencyCode: 'USD', unitAmount: 1200 },
      ],
      products: [{ productId: publishedProdAId, moduleIds: [publishedProdAOptModId] }],
      features: [{ featureId: activeFeatureId, isEnabled: true }],
      limits: [{ featureId: activeLimitFeatureId, limitValue: 25, isUnlimited: false }],
    })
    planAId = createdA.planId
    planAVersion1Id = createdA.planVersionId
    createdPlanIds.push(planAId)

    const detailDraft = await getPlanDetailAdminHandler(sysAdminCtx, planAId)
    expect(detailDraft.canEditDraftInPlace).toBe(true)
    // Core module must be auto-included alongside optional module
    expect(detailDraft.versions[0]?.products[0]?.modules.map((m) => m.moduleId).sort()).toEqual(
      [publishedProdACoreModId, publishedProdAOptModId].sort(),
    )

    // Edit draft v1 in place to add EGP pricing and update limit
    await updateDraftPlanVersionHandler(sysAdminCtx, {
      planId: planAId,
      planVersionId: planAVersion1Id,
      prices: [
        { billingIntervalCode: 'monthly', currencyCode: 'USD', unitAmount: 149 },
        { billingIntervalCode: 'monthly', currencyCode: 'EGP', unitAmount: 6500 },
      ],
      products: [
        { productId: publishedProdAId, moduleIds: [] }, // core module still auto-included
        { productId: publishedProdBId, moduleIds: [] },
      ],
      features: [{ featureId: activeFeatureId, isEnabled: true }],
      limits: [{ featureId: activeLimitFeatureId, limitValue: 50, isUnlimited: false }],
    })

    // Publish plan via metadata
    await updatePlanMetadataHandler(sysAdminCtx, {
      planId: planAId,
      name: 'PPI Plan A Published',
      description: 'Updated description',
      pricingModel: 'fixed',
      status: 'published',
      isPublic: true,
      isFeatured: true,
      trialDays: 14,
      displayOrder: 1,
    })

    // In-place edit must now be blocked
    await expect(
      updateDraftPlanVersionHandler(sysAdminCtx, {
        planId: planAId,
        planVersionId: planAVersion1Id,
        prices: [{ billingIntervalCode: 'monthly', currencyCode: 'USD', unitAmount: 199 }],
        products: [],
        features: [],
        limits: [],
      }),
    ).rejects.toBeInstanceOf(ValidationError)

    // Create Plan B (with only Product B) for downgrade sync testing
    const createdB = await createPlanHandler(sysAdminCtx, {
      code: `${PREFIX}plan_b`,
      name: 'PPI Plan B',
      slug: `${PREFIX}plan-b`,
      pricingModel: 'fixed',
      status: 'published',
      prices: [{ billingIntervalCode: 'monthly', currencyCode: 'USD', unitAmount: 249 }],
      products: [{ productId: publishedProdBId, moduleIds: [] }],
    })
    planBId = createdB.planId
    createdPlanIds.push(planBId)
  })

  it('auto-syncs tenant_products on subscription create & plan change, and generates accurate subscription invoices with duplicate-period guard & PDF summary', async () => {
    const subRes = await createSubscriptionHandler(sysAdminCtx, {
      tenantId,
      planId: planAId,
      billingIntervalCode: 'monthly',
      currencyCode: 'USD',
      startAsTrial: false,
      generateDraftInvoice: false,
    })
    subscriptionId = subRes.subscriptionId
    createdSubscriptionIds.push(subscriptionId)

    // Both Product A and Product B should be enabled in tenant_products
    const syncedRows = await sql<{ product_id: string; status: string }[]>`
      SELECT product_id, status FROM bluewave_core.tenant_products WHERE tenant_id = ${tenantId}
    `
    const statusByProd = new Map(syncedRows.map((r) => [r.product_id, r.status]))
    expect(statusByProd.get(publishedProdAId)).toBe('enabled')
    expect(statusByProd.get(publishedProdBId)).toBe('enabled')

    // Preview billing for tenant
    const preview = await getTenantBillingPreviewHandler(sysAdminCtx, tenantId)
    expect(preview.activeSubscription?.planName).toBe('PPI Plan A Published')
    expect(preview.activeSubscription?.baseUnitAmount).toBe(149)
    expect(preview.activeSubscription?.includedProducts.length).toBe(2)
    expect(preview.existingPeriodInvoice).toBeNull()

    // Generate subscription invoice
    const genInv = await generateSubscriptionInvoiceHandler(sysAdminCtx, {
      tenantId,
      invoiceType: 'subscription',
      includeAddons: true,
      includeUnbilledUsage: false,
      finalizeImmediately: false,
      allowDuplicatePeriod: false,
    })
    createdInvoiceIds.push(genInv.invoiceId)
    expect(genInv.totalAmount).toBe(149)

    // Duplicate period without override must throw ConflictError
    await expect(
      generateSubscriptionInvoiceHandler(sysAdminCtx, {
        tenantId,
        invoiceType: 'subscription',
        allowDuplicatePeriod: false,
      }),
    ).rejects.toBeInstanceOf(ConflictError)

    // Finalize & inspect detail + PDF
    const finalized = await finalizeInvoiceHandler(sysAdminCtx, genInv.invoiceId)
    expect(finalized.invoiceNumber).toMatch(/^BW-INV-/)

    const invDetail = await getInvoiceDetailHandler(sysAdminCtx, genInv.invoiceId)
    expect(invDetail.subscriptionSummary?.planName).toBe('PPI Plan A Published')
    expect(invDetail.subscriptionSummary?.includedProducts.length).toBe(2)

    const pdf = await generateAndCacheInvoicePdf(sysAdminCtx, genInv.invoiceId, false, 'en')
    expect(Buffer.from(pdf.bytes).toString('utf8', 0, 8)).toContain('%PDF-1.7')

    // Publish v2 of Plan A with applyToExistingSubscribers: true (only Product A)
    const v2 = await createPlanVersionHandler(sysAdminCtx, {
      planId: planAId,
      applyToExistingSubscribers: true,
      changeSummary: 'Drop Product B in v2',
      prices: [{ billingIntervalCode: 'monthly', currencyCode: 'USD', unitAmount: 179 }],
      products: [{ productId: publishedProdAId, moduleIds: [publishedProdAOptModId] }],
      features: [{ featureId: activeFeatureId, isEnabled: true }],
      limits: [{ featureId: activeLimitFeatureId, limitValue: 75, isUnlimited: false }],
    })
    expect(v2.versionNumber).toBe(2)

    const afterV2Rows = await sql<{ product_id: string; status: string }[]>`
      SELECT product_id, status FROM bluewave_core.tenant_products WHERE tenant_id = ${tenantId}
    `
    const afterV2Map = new Map(afterV2Rows.map((r) => [r.product_id, r.status]))
    expect(afterV2Map.get(publishedProdAId)).toBe('enabled')
    expect(afterV2Map.get(publishedProdBId)).toBe('disabled')

    // Switch subscription to Plan B (which includes Product B only) -> Product A disabled, Product B enabled
    const changed = await changeSubscriptionPlanHandler(sysAdminCtx, {
      subscriptionId,
      targetPlanId: planBId,
      targetBillingIntervalCode: 'monthly',
      timing: 'immediate',
      prorationBehavior: 'create_prorations',
    })
    expect(changed.scheduled).toBe(false)

    const afterChangeRows = await sql<{ product_id: string; status: string }[]>`
      SELECT product_id, status FROM bluewave_core.tenant_products WHERE tenant_id = ${tenantId}
    `
    const afterChangeMap = new Map(afterChangeRows.map((r) => [r.product_id, r.status]))
    expect(afterChangeMap.get(publishedProdAId)).toBe('disabled')
    expect(afterChangeMap.get(publishedProdBId)).toBe('enabled')
  })
})
