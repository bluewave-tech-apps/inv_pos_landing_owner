import { addDays, addMonths } from 'date-fns'
import { z } from 'zod'
import { PERMISSIONS } from '@/lib/permissions'
import { writeAuditLog } from '@/server/audit'
import { computeProrationAmount } from '@/server/billing/invoice-calculator'
import { resolveTenantEntitlements } from '@/server/entitlements'
import { AppError, ConflictError, NotFoundError, ValidationError } from '@/server/middleware/error'
import { createSupabaseAdminClient } from '@/server/supabase'
import type { SubscriptionStatus } from '@/types/domain'
import { requireStaffPermission } from './auth.server'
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
  plans: Array<{ id: string; name: string; activeVersionId: string | null }>
}> {
  requireStaffPermission(ctx, PERMISSIONS.SUBSCRIPTIONS_VIEW)
  const admin = createSupabaseAdminClient()

  let query = admin
    .from('subscriptions')
    .select(
      '*, tenants(tenant_code, company_name), plans(name), plan_versions(version_number), subscription_items(unit_amount, item_type, is_active)',
    )
    .order('created_at', { ascending: false })

  if (typeof rawTenantId === 'string' && rawTenantId.length > 0) {
    query = query.eq('tenant_id', rawTenantId)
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
      .select('id, name, plan_versions(id, version_number, is_active)')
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
      const active = vers.find((v) => v.is_active) ?? vers[0]
      return { id: p.id, name: p.name, activeVersionId: active?.id ?? null }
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

  const [itemsRes, histRes, chgRes, schRes, plansRes] = await Promise.all([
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
        'id, name, plan_versions(id, version_number, is_active, plan_prices(billing_interval_code, currency_code, unit_amount))',
      )
      .is('deleted_at', null)
      .order('display_order'),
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
        const activeVer = vers.find((v) => v.is_active) ?? vers[0]
        if (!activeVer) return null
        const prices = Array.isArray(activeVer.plan_prices) ? activeVer.plan_prices : []
        return {
          planId: pl.id,
          planName: pl.name,
          planVersionId: activeVer.id,
          versionNumber: activeVer.version_number,
          prices: prices.map((pr) => ({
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
): Promise<{ subscriptionId: string; status: SubscriptionStatus }> {
  requireStaffPermission(ctx, PERMISSIONS.SUBSCRIPTIONS_MANAGE)

  const parsed = createSubscriptionSchema.safeParse(rawInput)
  if (!parsed.success) {
    throw new ValidationError('Invalid subscription payload.', parsed.error.flatten())
  }
  const input = parsed.data
  const admin = createSupabaseAdminClient()

  const { data: planRow } = await admin
    .from('plans')
    .select('id, trial_days')
    .eq('id', input.planId)
    .is('deleted_at', null)
    .maybeSingle()

  if (!planRow) throw new NotFoundError('Plan was not found.')

  let versionId = input.planVersionId
  if (!versionId) {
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
    .select('unit_amount')
    .eq('plan_version_id', versionId)
    .eq('billing_interval_code', input.billingIntervalCode)
    .eq('currency_code', input.currencyCode)
    .maybeSingle()

  const unitAmount = priceRow ? Number(priceRow.unit_amount) : 0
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

  await resolveTenantEntitlements(input.tenantId)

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
    },
  })

  return { subscriptionId: sub.id, status }
}

export async function changeSubscriptionPlanHandler(
  ctx: StaffActionContext,
  rawInput: unknown,
): Promise<{ subscriptionId: string; prorationAmount: number; scheduled: boolean }> {
  requireStaffPermission(ctx, PERMISSIONS.SUBSCRIPTIONS_MANAGE)

  const parsed = changeSubscriptionPlanSchema.safeParse(rawInput)
  if (!parsed.success) {
    throw new ValidationError('Invalid subscription plan change payload.', parsed.error.flatten())
  }
  const input = parsed.data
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

  let targetVersionId = input.targetPlanVersionId
  if (!targetVersionId) {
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

    return { subscriptionId: sub.id, prorationAmount: 0, scheduled: true }
  }

  const { data: targetPrice } = await admin
    .from('plan_prices')
    .select('unit_amount')
    .eq('plan_version_id', targetVersionId)
    .eq('billing_interval_code', targetInterval)
    .eq('currency_code', sub.currency_code)
    .maybeSingle()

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

  await resolveTenantEntitlements(sub.tenant_id)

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
    afterData: { planVersionId: targetVersionId, unitAmount: newAmount, prorationAmount },
  })

  return { subscriptionId: sub.id, prorationAmount, scheduled: false }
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
