import { addDays, addMonths } from 'date-fns'
import { z } from 'zod'
import { PERMISSIONS } from '@/lib/permissions'
import { writeAuditLog } from '@/server/audit'
import { computeProrationAmount } from '@/server/billing/invoice-calculator'
import { resolveTenantEntitlements } from '@/server/entitlements'
import { AppError, ConflictError, NotFoundError, ValidationError } from '@/server/middleware/error'
import { syncTenantProductsForPlanVersion } from '@/server/services/plan-products-sync.server'
import { createSupabaseAdminClient } from '@/server/supabase'
import type { Json, SubscriptionStatus } from '@/types/domain'
import { requireStaffPermission } from './auth.server'
import { createSubscriptionInvoiceCore, ensureBillingCustomer } from './invoices.server'
import type { StaffActionContext } from './rbac.server'

export interface SubscriptionListItem {
  id: string
  tenantId: string
  tenantCode: string
  companyName: string
  planId: string
  planName: string
  planVersionNumber: number
  billingIntervalCode: string
  currencyCode: string
  status: SubscriptionStatus
  currentPeriodStart: string
  currentPeriodEnd: string
  cancelAtPeriodEnd: boolean
  unitAmount: number
}

export interface SubscriptionPlanOption {
  id: string
  name: string
  status: string
  pricingModel: string
  trialDays: number
  activeVersionId: string | null
  prices: Array<{
    billingIntervalCode: string
    currencyCode: string
    unitAmount: number
  }>
  includedProducts: Array<{
    id: string
    code: string
    name: string
  }>
}

export interface SubscriptionDetailDTO {
  id: string
  tenantId: string
  tenantCode: string
  companyName: string
  planId: string
  planName: string
  planVersionId: string
  planVersionNumber: number
  billingIntervalCode: string
  currencyCode: string
  isPrimary: boolean
  status: SubscriptionStatus
  currentPeriodStart: string
  currentPeriodEnd: string
  trialStartAt: string | null
  trialEndAt: string | null
  graceUntil: string | null
  cancelAtPeriodEnd: boolean
  cancelledAt: string | null
  endedAt: string | null
  prorationBehavior: string
  includedProducts: Array<{
    productId: string
    productCode: string
    productName: string
    modules: Array<{
      moduleId: string
      moduleName: string
      isCore: boolean
      isEnabled: boolean
    }>
  }>
  invoices: Array<{
    id: string
    invoiceNumber: string | null
    invoiceType: string
    status: string
    totalAmount: number
    currencyCode: string
    issuedAt: string | null
    createdAt: string
  }>
  items: Array<{
    id: string
    itemType: string
    quantity: number
    unitAmount: number
    isActive: boolean
  }>
  history: Array<{
    id: string
    fromStatus: string | null
    toStatus: string
    note: string | null
    createdAt: string
  }>
  changes: Array<{
    id: string
    changeType: string
    effectiveAt: string
    prorationAmount: number
  }>
  schedules: Array<{
    id: string
    targetPlanVersionId: string
    targetBillingIntervalCode: string
    scheduledEffectiveAt: string
    status: string
  }>
  availablePlans: Array<{
    planId: string
    planName: string
    pricingModel: string
    planVersionId: string
    versionNumber: number
    prices: Array<{ billingIntervalCode: string; currencyCode: string; unitAmount: number }>
  }>
}

export const createSubscriptionSchema = z.object({
  tenantId: z.string().uuid(),
  planId: z.string().uuid(),
  planVersionId: z.string().uuid().optional(),
  billingIntervalCode: z
    .enum(['free', 'trial', 'monthly', 'quarterly', 'annual', 'custom'])
    .default('monthly'),
  currencyCode: z.string().trim().length(3).toUpperCase().default('USD'),
  startAsTrial: z.boolean().default(false),
  trialDays: z.number().int().min(0).max(365).optional(),
  customUnitAmount: z.number().min(0).optional(),
  generateDraftInvoice: z.boolean().default(false),
})

export const changeSubscriptionPlanSchema = z.object({
  subscriptionId: z.string().uuid(),
  targetPlanId: z.string().uuid(),
  targetPlanVersionId: z.string().uuid().optional(),
  targetBillingIntervalCode: z
    .enum(['free', 'trial', 'monthly', 'quarterly', 'annual', 'custom'])
    .optional(),
  timing: z.enum(['immediate', 'period_end']).default('immediate'),
  prorationBehavior: z
    .enum(['create_prorations', 'none', 'always_invoice'])
    .default('create_prorations'),
  generateProrationInvoice: z.boolean().default(false),
})

export const pauseOrResumeSubscriptionSchema = z.object({
  subscriptionId: z.string().uuid(),
  action: z.enum(['pause', 'resume']),
  reason: z.string().trim().max(400).optional(),
  resumeScheduledAt: z.string().datetime().optional().nullable(),
})

export const cancelSubscriptionSchema = z.object({
  subscriptionId: z.string().uuid(),
  cancelMode: z.enum(['immediate', 'period_end']).default('period_end'),
  reasonCode: z.string().trim().max(80).optional(),
  reasonNote: z.string().trim().max(500).optional(),
})

function computePeriodEnd(start: Date, intervalCode: string, trialDays: number): Date {
  if (intervalCode === 'trial') return addDays(start, Math.max(1, trialDays || 14))
  if (intervalCode === 'quarterly') return addMonths(start, 3)
  if (intervalCode === 'annual') return addMonths(start, 12)
  return addMonths(start, 1)
}

export async function listSubscriptionsHandler(
  ctx: StaffActionContext,
  rawTenantId?: unknown,
): Promise<{
  items: SubscriptionListItem[]
  tenants: Array<{ id: string; tenantCode: string; companyName: string }>
  plans: SubscriptionPlanOption[]
}> {
  requireStaffPermission(ctx, PERMISSIONS.SUBSCRIPTIONS_VIEW)
  const admin = createSupabaseAdminClient()

  let query = admin
    .from('subscriptions')
    .select(
      '*, tenants(tenant_code, company_name), plans(name), plan_versions(version_number), subscription_items(unit_amount, item_type, is_active)',
    )
    .order('created_at', { ascending: false })
    .limit(200)

  if (typeof rawTenantId === 'string' && rawTenantId.length > 0) {
    const tenantIdParsed = z.string().uuid().safeParse(rawTenantId)
    if (!tenantIdParsed.success) {
      throw new ValidationError('Invalid tenant ID filter.')
    }
    query = query.eq('tenant_id', tenantIdParsed.data)
  }

  const [subRes, tenantsRes, plansRes] = await Promise.all([
    query,
    admin
      .from('tenants')
      .select('id, tenant_code, company_name')
      .is('deleted_at', null)
      .order('company_name'),
    admin
      .from('plans')
      .select(
        'id, name, status, pricing_model, trial_days, plan_versions(id, version_number, is_active, plan_prices(billing_interval_code, currency_code, unit_amount, is_active), plan_version_products(products(id, code, name)))',
      )
      .is('deleted_at', null)
      .order('display_order'),
  ])

  if (subRes.error) {
    throw new AppError(`Failed to load subscriptions: ${subRes.error.message}`, {
      statusCode: 500,
      code: 'SUBSCRIPTIONS_LIST_FAILED',
    })
  }

  return {
    items: (subRes.data ?? []).map((s) => {
      const tenant = Array.isArray(s.tenants) ? s.tenants[0] : s.tenants
      const plan = Array.isArray(s.plans) ? s.plans[0] : s.plans
      const pv = Array.isArray(s.plan_versions) ? s.plan_versions[0] : s.plan_versions
      const items = Array.isArray(s.subscription_items) ? s.subscription_items : []
      const baseItem = items.find((i) => i.item_type === 'plan_base' && i.is_active) ?? items[0]
      return {
        id: s.id,
        tenantId: s.tenant_id,
        tenantCode: tenant?.tenant_code ?? '',
        companyName: tenant?.company_name ?? '',
        planId: s.plan_id,
        planName: plan?.name ?? '',
        planVersionNumber: pv?.version_number ?? 1,
        billingIntervalCode: s.billing_interval_code,
        currencyCode: s.currency_code,
        status: s.status as SubscriptionStatus,
        currentPeriodStart: s.current_period_start,
        currentPeriodEnd: s.current_period_end,
        cancelAtPeriodEnd: s.cancel_at_period_end,
        unitAmount: baseItem ? Number(baseItem.unit_amount) : 0,
      }
    }),
    tenants: (tenantsRes.data ?? []).map((t) => ({
      id: t.id,
      tenantCode: t.tenant_code,
      companyName: t.company_name,
    })),
    plans: (plansRes.data ?? []).map((p) => {
      const vers = Array.isArray(p.plan_versions) ? p.plan_versions : []
      const active =
        vers.filter((v) => v.is_active).sort((a, b) => b.version_number - a.version_number)[0] ??
        vers[0]
      const prices = active && Array.isArray(active.plan_prices) ? active.plan_prices : []
      const pvps =
        active && Array.isArray(active.plan_version_products) ? active.plan_version_products : []
      const includedProducts = pvps
        .map((pvp) => {
          const prod = Array.isArray(pvp.products) ? pvp.products[0] : pvp.products
          return prod ? { id: prod.id, code: prod.code, name: prod.name } : null
        })
        .filter((x): x is { id: string; code: string; name: string } => Boolean(x))

      return {
        id: p.id,
        name: p.name,
        status: p.status,
        pricingModel: p.pricing_model,
        trialDays: p.trial_days,
        activeVersionId: active?.id ?? null,
        prices: prices
          .filter((pr) => pr.is_active)
          .map((pr) => ({
            billingIntervalCode: pr.billing_interval_code,
            currencyCode: pr.currency_code,
            unitAmount: Number(pr.unit_amount),
          })),
        includedProducts,
      }
    }),
  }
}

export async function getSubscriptionDetailHandler(
  ctx: StaffActionContext,
  rawSubId: unknown,
): Promise<SubscriptionDetailDTO> {
  requireStaffPermission(ctx, PERMISSIONS.SUBSCRIPTIONS_VIEW)
  const idParsed = z.string().uuid().safeParse(rawSubId)
  if (!idParsed.success) throw new ValidationError('Invalid subscription ID.')
  const subId = idParsed.data
  const admin = createSupabaseAdminClient()

  const { data: s, error } = await admin
    .from('subscriptions')
    .select('*, tenants(tenant_code, company_name), plans(name), plan_versions(version_number)')
    .eq('id', subId)
    .maybeSingle()

  if (error) {
    throw new AppError(`Failed to load subscription: ${error.message}`, {
      statusCode: 500,
      code: 'SUBSCRIPTION_LOAD_FAILED',
    })
  }
  if (!s) throw new NotFoundError('Subscription was not found.')

  const [itemsRes, histRes, chgRes, schRes, plansRes, pvpRes, invRes] = await Promise.all([
    admin.from('subscription_items').select('*').eq('subscription_id', subId).order('created_at'),
    admin
      .from('subscription_history')
      .select('*')
      .eq('subscription_id', subId)
      .order('created_at', { ascending: false }),
    admin
      .from('subscription_changes')
      .select('*')
      .eq('subscription_id', subId)
      .order('effective_at', { ascending: false }),
    admin
      .from('subscription_schedules')
      .select('*')
      .eq('subscription_id', subId)
      .order('scheduled_effective_at', { ascending: false }),
    admin
      .from('plans')
      .select(
        'id, name, pricing_model, plan_versions(id, version_number, is_active, plan_prices(billing_interval_code, currency_code, unit_amount, is_active))',
      )
      .is('deleted_at', null)
      .order('display_order'),
    admin
      .from('plan_version_products')
      .select(
        'product_id, products(code, name), plan_version_product_modules(product_module_id, is_enabled, product_modules(name, is_core))',
      )
      .eq('plan_version_id', s.plan_version_id),
    admin
      .from('invoices')
      .select(
        'id, invoice_number, invoice_type, status, total_amount, currency_code, issued_at, created_at',
      )
      .eq('subscription_id', subId)
      .order('created_at', { ascending: false })
      .limit(10),
  ])

  const tenant = Array.isArray(s.tenants) ? s.tenants[0] : s.tenants
  const plan = Array.isArray(s.plans) ? s.plans[0] : s.plans
  const pv = Array.isArray(s.plan_versions) ? s.plan_versions[0] : s.plan_versions

  return {
    id: s.id,
    tenantId: s.tenant_id,
    tenantCode: tenant?.tenant_code ?? '',
    companyName: tenant?.company_name ?? '',
    planId: s.plan_id,
    planName: plan?.name ?? '',
    planVersionId: s.plan_version_id,
    planVersionNumber: pv?.version_number ?? 1,
    billingIntervalCode: s.billing_interval_code,
    currencyCode: s.currency_code,
    isPrimary: s.is_primary,
    status: s.status as SubscriptionStatus,
    currentPeriodStart: s.current_period_start,
    currentPeriodEnd: s.current_period_end,
    trialStartAt: s.trial_start_at,
    trialEndAt: s.trial_end_at,
    graceUntil: s.grace_until,
    cancelAtPeriodEnd: s.cancel_at_period_end,
    cancelledAt: s.cancelled_at,
    endedAt: s.ended_at,
    prorationBehavior: s.proration_behavior,
    includedProducts: (pvpRes.data ?? []).map((pvp) => {
      const prod = Array.isArray(pvp.products) ? pvp.products[0] : pvp.products
      const mods = Array.isArray(pvp.plan_version_product_modules)
        ? pvp.plan_version_product_modules
        : []
      return {
        productId: pvp.product_id,
        productCode: prod?.code ?? '',
        productName: prod?.name ?? '',
        modules: mods.map((m) => {
          const pm = Array.isArray(m.product_modules) ? m.product_modules[0] : m.product_modules
          return {
            moduleId: m.product_module_id,
            moduleName: pm?.name ?? '',
            isCore: Boolean(pm?.is_core),
            isEnabled: Boolean(m.is_enabled),
          }
        }),
      }
    }),
    invoices: (invRes.data ?? []).map((inv) => ({
      id: inv.id,
      invoiceNumber: inv.invoice_number,
      invoiceType: inv.invoice_type,
      status: inv.status,
      totalAmount: Number(inv.total_amount),
      currencyCode: inv.currency_code,
      issuedAt: inv.issued_at,
      createdAt: inv.created_at,
    })),
    items: (itemsRes.data ?? []).map((i) => ({
      id: i.id,
      itemType: i.item_type,
      quantity: Number(i.quantity),
      unitAmount: Number(i.unit_amount),
      isActive: i.is_active,
    })),
    history: (histRes.data ?? []).map((h) => ({
      id: h.id,
      fromStatus: h.from_status,
      toStatus: h.to_status,
      note: h.note,
      createdAt: h.created_at,
    })),
    changes: (chgRes.data ?? []).map((c) => ({
      id: c.id,
      changeType: c.change_type,
      effectiveAt: c.effective_at,
      prorationAmount: Number(c.proration_amount),
    })),
    schedules: (schRes.data ?? []).map((sc) => ({
      id: sc.id,
      targetPlanVersionId: sc.target_plan_version_id,
      targetBillingIntervalCode: sc.target_billing_interval_code,
      scheduledEffectiveAt: sc.scheduled_effective_at,
      status: sc.status,
    })),
    availablePlans: (plansRes.data ?? [])
      .map((pl) => {
        const vers = Array.isArray(pl.plan_versions) ? pl.plan_versions : []
        const activeVer =
          vers.filter((v) => v.is_active).sort((a, b) => b.version_number - a.version_number)[0] ??
          vers[0]
        if (!activeVer) return null
        const prices = Array.isArray(activeVer.plan_prices) ? activeVer.plan_prices : []
        return {
          planId: pl.id,
          planName: pl.name,
          pricingModel: pl.pricing_model,
          planVersionId: activeVer.id,
          versionNumber: activeVer.version_number,
          prices: prices
            .filter((pr) => pr.is_active)
            .map((pr) => ({
              billingIntervalCode: pr.billing_interval_code,
              currencyCode: pr.currency_code,
              unitAmount: Number(pr.unit_amount),
            })),
        }
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x)),
  }
}

export async function createSubscriptionHandler(
  ctx: StaffActionContext,
  rawInput: unknown,
): Promise<{ subscriptionId: string; status: SubscriptionStatus; invoiceId: string | null }> {
  requireStaffPermission(ctx, PERMISSIONS.SUBSCRIPTIONS_MANAGE)

  const parsed = createSubscriptionSchema.safeParse(rawInput)
  if (!parsed.success) {
    throw new ValidationError('Invalid subscription payload.', parsed.error.flatten())
  }
  const input = parsed.data
  if (input.generateDraftInvoice) {
    requireStaffPermission(ctx, PERMISSIONS.INVOICES_CREATE)
  }
  const admin = createSupabaseAdminClient()

  const { data: planRow } = await admin
    .from('plans')
    .select('id, code, name, pricing_model, trial_days')
    .eq('id', input.planId)
    .is('deleted_at', null)
    .maybeSingle()

  if (!planRow) throw new NotFoundError('Plan was not found.')

  let versionId = input.planVersionId
  if (versionId) {
    const { data: explicitVer } = await admin
      .from('plan_versions')
      .select('id')
      .eq('id', versionId)
      .eq('plan_id', input.planId)
      .maybeSingle()
    if (!explicitVer) {
      throw new ValidationError('Selected plan version does not belong to the chosen plan.')
    }
  } else {
    const { data: activeVer } = await admin
      .from('plan_versions')
      .select('id')
      .eq('plan_id', input.planId)
      .eq('is_active', true)
      .order('version_number', { ascending: false })
      .limit(1)
      .maybeSingle()
    versionId = activeVer?.id
  }
  if (!versionId) {
    throw new ValidationError('No active plan version found for selected plan.')
  }

  const { data: priceRow } = await admin
    .from('plan_prices')
    .select('unit_amount, is_active')
    .eq('plan_version_id', versionId)
    .eq('billing_interval_code', input.billingIntervalCode)
    .eq('currency_code', input.currencyCode)
    .eq('is_active', true)
    .maybeSingle()

  const requiresConfiguredPrice =
    planRow.pricing_model === 'fixed' || planRow.pricing_model === 'hybrid'

  if (!priceRow && requiresConfiguredPrice) {
    throw new ValidationError(
      `No active price configured on "${planRow.name}" for ${input.billingIntervalCode} (${input.currencyCode}).`,
    )
  }

  const unitAmount = priceRow
    ? Number(priceRow.unit_amount)
    : planRow.pricing_model === 'custom_enterprise' && input.customUnitAmount !== undefined
      ? input.customUnitAmount
      : 0

  const now = new Date()
  const trialDays = input.trialDays ?? planRow.trial_days ?? 14
  const isTrial = input.startAsTrial && trialDays > 0
  const status: SubscriptionStatus = isTrial ? 'trialing' : 'active'
  const periodEnd = isTrial
    ? addDays(now, trialDays)
    : computePeriodEnd(now, input.billingIntervalCode, trialDays)

  const { data: sub, error: subErr } = await admin
    .from('subscriptions')
    .insert({
      tenant_id: input.tenantId,
      plan_id: input.planId,
      plan_version_id: versionId,
      billing_interval_code: input.billingIntervalCode,
      currency_code: input.currencyCode,
      is_primary: true,
      status,
      current_period_start: now.toISOString(),
      current_period_end: periodEnd.toISOString(),
      trial_start_at: isTrial ? now.toISOString() : null,
      trial_end_at: isTrial ? periodEnd.toISOString() : null,
    })
    .select('id, status')
    .single()

  if (subErr || !sub) {
    if (subErr?.code === '23505') {
      throw new ConflictError('Tenant already has an active primary subscription.')
    }
    throw new AppError(`Failed to create subscription: ${subErr?.message ?? 'unknown'}`, {
      statusCode: 500,
      code: 'SUBSCRIPTION_CREATE_FAILED',
    })
  }

  await admin.from('subscription_items').insert({
    subscription_id: sub.id,
    item_type: 'plan_base',
    quantity: 1,
    unit_amount: unitAmount,
    is_active: true,
  })

  if (isTrial) {
    await admin.from('subscription_trials').insert({
      subscription_id: sub.id,
      trial_starts_at: now.toISOString(),
      trial_ends_at: periodEnd.toISOString(),
    })
  }

  await admin.from('subscription_history').insert({
    subscription_id: sub.id,
    from_status: null,
    to_status: status,
    note: isTrial ? `Started ${trialDays}-day trial` : 'Subscription activated',
    changed_by: ctx.platformUser.id,
  })

  // Sync tenant lifecycle status if onboarding/pending
  const { data: tenantRow } = await admin
    .from('tenants')
    .select('status')
    .eq('id', input.tenantId)
    .maybeSingle()

  const nextTenantStatus = isTrial ? 'trial' : 'active'
  if (
    tenantRow &&
    tenantRow.status !== nextTenantStatus &&
    ['pending', 'onboarding', 'trial'].includes(tenantRow.status)
  ) {
    await admin.from('tenants').update({ status: nextTenantStatus }).eq('id', input.tenantId)
    await admin.from('tenant_status_history').insert({
      tenant_id: input.tenantId,
      from_status: tenantRow.status,
      to_status: nextTenantStatus,
      reason: `Subscription ${sub.id} created (${status}).`,
      changed_by: ctx.platformUser.id,
    })
  }

  await syncTenantProductsForPlanVersion(input.tenantId, versionId)
  await resolveTenantEntitlements(input.tenantId)

  let invoiceId: string | null = null
  if (input.generateDraftInvoice && !isTrial && unitAmount > 0) {
    const createdInv = await createSubscriptionInvoiceCore({
      ctx,
      tenantId: input.tenantId,
      subscriptionId: sub.id,
      invoiceType: 'subscription',
      includeAddons: true,
      includeUnbilledUsage: false,
      finalizeImmediately: false,
      allowDuplicatePeriod: false,
    })
    invoiceId = createdInv.invoiceId
  }

  await writeAuditLog({
    actorPlatformUserId: ctx.platformUser.id,
    actorRoleCode: ctx.roles[0]?.code ?? null,
    action: 'subscription.created',
    moduleCode: 'subscriptions',
    entityType: 'subscription',
    entityId: sub.id,
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
    correlationId: ctx.correlationId,
    afterData: {
      tenantId: input.tenantId,
      planId: input.planId,
      planVersionId: versionId,
      status,
      unitAmount,
      invoiceId,
    },
  })

  return { subscriptionId: sub.id, status, invoiceId }
}

export async function changeSubscriptionPlanHandler(
  ctx: StaffActionContext,
  rawInput: unknown,
): Promise<{
  subscriptionId: string
  prorationAmount: number
  scheduled: boolean
  prorationInvoiceId: string | null
}> {
  requireStaffPermission(ctx, PERMISSIONS.SUBSCRIPTIONS_MANAGE)

  const parsed = changeSubscriptionPlanSchema.safeParse(rawInput)
  if (!parsed.success) {
    throw new ValidationError('Invalid subscription plan change payload.', parsed.error.flatten())
  }
  const input = parsed.data
  if (input.prorationBehavior === 'always_invoice' || input.generateProrationInvoice) {
    requireStaffPermission(ctx, PERMISSIONS.INVOICES_CREATE)
  }
  const admin = createSupabaseAdminClient()

  const { data: sub } = await admin
    .from('subscriptions')
    .select('*, subscription_items(id, item_type, unit_amount, is_active)')
    .eq('id', input.subscriptionId)
    .maybeSingle()

  if (!sub) throw new NotFoundError('Subscription was not found.')
  if (sub.status === 'cancelled' || sub.status === 'expired') {
    throw new ValidationError(`Cannot change plan of ${sub.status} subscription.`)
  }

  const { data: targetPlanRow } = await admin
    .from('plans')
    .select('id, code, name, pricing_model')
    .eq('id', input.targetPlanId)
    .is('deleted_at', null)
    .maybeSingle()

  if (!targetPlanRow) throw new NotFoundError('Target plan was not found.')

  let targetVersionId = input.targetPlanVersionId
  if (targetVersionId) {
    const { data: explicitVer } = await admin
      .from('plan_versions')
      .select('id')
      .eq('id', targetVersionId)
      .eq('plan_id', input.targetPlanId)
      .maybeSingle()
    if (!explicitVer) {
      throw new ValidationError('Selected target plan version does not belong to target plan.')
    }
  } else {
    const { data: activeVer } = await admin
      .from('plan_versions')
      .select('id')
      .eq('plan_id', input.targetPlanId)
      .eq('is_active', true)
      .order('version_number', { ascending: false })
      .limit(1)
      .maybeSingle()
    targetVersionId = activeVer?.id
  }
  if (!targetVersionId) {
    throw new ValidationError('No active version found for target plan.')
  }

  const targetInterval = input.targetBillingIntervalCode ?? sub.billing_interval_code

  if (input.timing === 'period_end') {
    await admin.from('subscription_schedules').insert({
      subscription_id: sub.id,
      target_plan_version_id: targetVersionId,
      target_billing_interval_code: targetInterval,
      scheduled_effective_at: sub.current_period_end,
      status: 'scheduled',
    })

    await writeAuditLog({
      actorPlatformUserId: ctx.platformUser.id,
      actorRoleCode: ctx.roles[0]?.code ?? null,
      action: 'subscription.change_scheduled',
      moduleCode: 'subscriptions',
      entityType: 'subscription',
      entityId: sub.id,
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      correlationId: ctx.correlationId,
      afterData: { targetPlanVersionId: targetVersionId, effectiveAt: sub.current_period_end },
    })

    return {
      subscriptionId: sub.id,
      prorationAmount: 0,
      scheduled: true,
      prorationInvoiceId: null,
    }
  }

  const { data: targetPrice } = await admin
    .from('plan_prices')
    .select('unit_amount')
    .eq('plan_version_id', targetVersionId)
    .eq('billing_interval_code', targetInterval)
    .eq('currency_code', sub.currency_code)
    .eq('is_active', true)
    .maybeSingle()

  if (
    !targetPrice &&
    (targetPlanRow.pricing_model === 'fixed' || targetPlanRow.pricing_model === 'hybrid')
  ) {
    throw new ValidationError(
      `No active price configured on "${targetPlanRow.name}" for ${targetInterval} (${sub.currency_code}).`,
    )
  }

  const newAmount = targetPrice ? Number(targetPrice.unit_amount) : 0
  const items = Array.isArray(sub.subscription_items) ? sub.subscription_items : []
  const oldBaseItem = items.find((i) => i.item_type === 'plan_base' && i.is_active)
  const oldAmount = oldBaseItem ? Number(oldBaseItem.unit_amount) : 0

  const prorationAmount =
    input.prorationBehavior === 'none'
      ? 0
      : computeProrationAmount({
          oldPeriodAmount: oldAmount,
          newPeriodAmount: newAmount,
          periodStart: new Date(sub.current_period_start),
          periodEnd: new Date(sub.current_period_end),
          effectiveAt: new Date(),
        })

  const changeType = newAmount >= oldAmount ? 'upgrade' : 'downgrade'
  const nextStatus = sub.status === 'trialing' ? 'active' : sub.status

  await admin
    .from('subscriptions')
    .update({
      plan_id: input.targetPlanId,
      plan_version_id: targetVersionId,
      billing_interval_code: targetInterval,
      status: nextStatus,
      proration_behavior: input.prorationBehavior,
    })
    .eq('id', sub.id)

  if (oldBaseItem) {
    await admin
      .from('subscription_items')
      .update({ unit_amount: newAmount })
      .eq('id', oldBaseItem.id)
  }

  await admin.from('subscription_changes').insert({
    subscription_id: sub.id,
    change_type: changeType,
    from_plan_version_id: sub.plan_version_id,
    to_plan_version_id: targetVersionId,
    effective_at: new Date().toISOString(),
    proration_amount: prorationAmount,
    created_by: ctx.platformUser.id,
  })

  if (nextStatus !== sub.status) {
    await admin.from('subscription_history').insert({
      subscription_id: sub.id,
      from_status: sub.status,
      to_status: nextStatus,
      note: 'Converted to active on immediate plan change.',
      changed_by: ctx.platformUser.id,
    })
  }

  await syncTenantProductsForPlanVersion(sub.tenant_id, targetVersionId)
  await resolveTenantEntitlements(sub.tenant_id)

  let prorationInvoiceId: string | null = null
  if (
    (input.prorationBehavior === 'always_invoice' || input.generateProrationInvoice) &&
    prorationAmount > 0
  ) {
    const customer = await ensureBillingCustomer(sub.tenant_id, sub.currency_code)
    const nowIso = new Date().toISOString()
    const { data: prInv } = await admin
      .from('invoices')
      .insert({
        billing_customer_id: customer.id,
        tenant_id: sub.tenant_id,
        subscription_id: sub.id,
        invoice_type: 'adjustment',
        status: 'draft',
        currency_code: sub.currency_code,
        subtotal_amount: prorationAmount,
        discount_amount: 0,
        tax_amount: 0,
        total_amount: prorationAmount,
        amount_paid: 0,
        amount_due: prorationAmount,
      })
      .select('id')
      .single()

    if (prInv) {
      prorationInvoiceId = prInv.id
      await admin.from('invoice_lines').insert({
        invoice_id: prInv.id,
        line_type: 'proration',
        description: `Plan ${changeType} proration (${targetPlanRow.name})`,
        quantity: 1,
        unit_amount: prorationAmount,
        discount_amount: 0,
        tax_amount: 0,
        line_total: prorationAmount,
        period_start: nowIso,
        period_end: sub.current_period_end,
        metadata: {
          planId: targetPlanRow.id,
          planCode: targetPlanRow.code,
          planVersionId: targetVersionId,
          changeType,
        } as NonNullable<Json>,
      })
      await admin.from('invoice_events').insert({
        invoice_id: prInv.id,
        event_type: 'invoice.draft_created',
        actor_platform_user_id: ctx.platformUser.id,
        payload: { prorationAmount, targetPlanCode: targetPlanRow.code },
      })
    }
  }

  await writeAuditLog({
    actorPlatformUserId: ctx.platformUser.id,
    actorRoleCode: ctx.roles[0]?.code ?? null,
    action: 'subscription.plan_changed',
    moduleCode: 'subscriptions',
    entityType: 'subscription',
    entityId: sub.id,
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
    correlationId: ctx.correlationId,
    beforeData: { planVersionId: sub.plan_version_id, unitAmount: oldAmount },
    afterData: {
      planVersionId: targetVersionId,
      unitAmount: newAmount,
      prorationAmount,
      prorationInvoiceId,
    },
  })

  return { subscriptionId: sub.id, prorationAmount, scheduled: false, prorationInvoiceId }
}

export async function pauseOrResumeSubscriptionHandler(
  ctx: StaffActionContext,
  rawInput: unknown,
): Promise<{ subscriptionId: string; status: SubscriptionStatus }> {
  requireStaffPermission(ctx, PERMISSIONS.SUBSCRIPTIONS_MANAGE)

  const parsed = pauseOrResumeSubscriptionSchema.safeParse(rawInput)
  if (!parsed.success) {
    throw new ValidationError('Invalid pause/resume payload.', parsed.error.flatten())
  }
  const input = parsed.data
  const admin = createSupabaseAdminClient()

  const { data: sub } = await admin
    .from('subscriptions')
    .select('id, tenant_id, status')
    .eq('id', input.subscriptionId)
    .maybeSingle()

  if (!sub) throw new NotFoundError('Subscription was not found.')

  if (input.action === 'pause' && !['active', 'trialing', 'past_due'].includes(sub.status)) {
    throw new ValidationError(`Cannot pause subscription from status '${sub.status}'.`)
  }
  if (input.action === 'resume' && sub.status !== 'paused') {
    throw new ValidationError(
      `Only paused subscriptions can be resumed (current status: '${sub.status}').`,
    )
  }

  const nextStatus: SubscriptionStatus = input.action === 'pause' ? 'paused' : 'active'
  await admin.from('subscriptions').update({ status: nextStatus }).eq('id', sub.id)

  if (input.action === 'pause') {
    await admin.from('subscription_pauses').insert({
      subscription_id: sub.id,
      paused_at: new Date().toISOString(),
      resume_scheduled_at: input.resumeScheduledAt ?? null,
      reason: input.reason ?? 'Paused by administrator',
      paused_by: ctx.platformUser.id,
    })
  } else {
    await admin
      .from('subscription_pauses')
      .update({ resumed_at: new Date().toISOString() })
      .eq('subscription_id', sub.id)
      .is('resumed_at', null)
  }

  await admin.from('subscription_history').insert({
    subscription_id: sub.id,
    from_status: sub.status,
    to_status: nextStatus,
    note: input.reason ?? `Subscription ${input.action}d`,
    changed_by: ctx.platformUser.id,
  })

  await resolveTenantEntitlements(sub.tenant_id)

  await writeAuditLog({
    actorPlatformUserId: ctx.platformUser.id,
    actorRoleCode: ctx.roles[0]?.code ?? null,
    action: `subscription.${input.action}d`,
    moduleCode: 'subscriptions',
    entityType: 'subscription',
    entityId: sub.id,
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
    correlationId: ctx.correlationId,
    beforeData: { status: sub.status },
    afterData: { status: nextStatus },
  })

  return { subscriptionId: sub.id, status: nextStatus }
}

export async function cancelSubscriptionHandler(
  ctx: StaffActionContext,
  rawInput: unknown,
): Promise<{ subscriptionId: string; status: SubscriptionStatus; cancelAtPeriodEnd: boolean }> {
  requireStaffPermission(ctx, PERMISSIONS.SUBSCRIPTIONS_MANAGE)

  const parsed = cancelSubscriptionSchema.safeParse(rawInput)
  if (!parsed.success) {
    throw new ValidationError('Invalid cancellation payload.', parsed.error.flatten())
  }
  const input = parsed.data
  const admin = createSupabaseAdminClient()

  const { data: sub } = await admin
    .from('subscriptions')
    .select('id, tenant_id, status, current_period_end')
    .eq('id', input.subscriptionId)
    .maybeSingle()

  if (!sub) throw new NotFoundError('Subscription was not found.')
  if (sub.status === 'cancelled' || sub.status === 'expired') {
    throw new ValidationError(`Subscription is already ${sub.status}.`)
  }

  const nowIso = new Date().toISOString()
  const isImmediate = input.cancelMode === 'immediate'
  const nextStatus: SubscriptionStatus = isImmediate
    ? 'cancelled'
    : (sub.status as SubscriptionStatus)

  await admin
    .from('subscriptions')
    .update({
      status: nextStatus,
      cancel_at_period_end: !isImmediate,
      cancelled_at: nowIso,
      ended_at: isImmediate ? nowIso : null,
    })
    .eq('id', sub.id)

  await admin.from('subscription_cancellations').insert({
    subscription_id: sub.id,
    cancel_mode: input.cancelMode,
    reason_code: input.reasonCode ?? null,
    reason_note: input.reasonNote ?? null,
    requested_by: ctx.platformUser.id,
    effective_at: isImmediate ? nowIso : sub.current_period_end,
  })

  await admin.from('subscription_history').insert({
    subscription_id: sub.id,
    from_status: sub.status,
    to_status: nextStatus,
    note: `Cancelled (${input.cancelMode})${input.reasonNote ? `: ${input.reasonNote}` : ''}`,
    changed_by: ctx.platformUser.id,
  })

  await resolveTenantEntitlements(sub.tenant_id)

  await writeAuditLog({
    actorPlatformUserId: ctx.platformUser.id,
    actorRoleCode: ctx.roles[0]?.code ?? null,
    action: 'subscription.cancelled',
    moduleCode: 'subscriptions',
    entityType: 'subscription',
    entityId: sub.id,
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
    correlationId: ctx.correlationId,
    afterData: {
      cancelMode: input.cancelMode,
      status: nextStatus,
      cancelAtPeriodEnd: !isImmediate,
    },
  })

  return {
    subscriptionId: sub.id,
    status: nextStatus,
    cancelAtPeriodEnd: !isImmediate,
  }
}
