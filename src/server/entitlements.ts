import { NotFoundError } from '@/server/middleware/error'
import { createSupabaseAdminClient } from '@/server/supabase'

export type EntitlementSource = 'plan' | 'addon' | 'override' | 'disabled'
export type FeatureValueType = 'boolean' | 'numeric_limit' | 'tier' | 'metered'

export interface ResolvedFeatureEntitlement {
  featureId: string
  featureCode: string
  valueType: FeatureValueType
  isEnabled: boolean
  limitValue: number | null
  isUnlimited: boolean
  tierValue: string | null
  source: EntitlementSource
  overrideExpiresAt: string | null
}

export interface ResolvedTenantEntitlements {
  tenantId: string
  tenantStatus: string
  subscriptionId: string | null
  subscriptionStatus: string | null
  planId: string | null
  planVersionId: string | null
  inGracePeriod: boolean
  resolvedAt: string
  features: Record<string, ResolvedFeatureEntitlement>
}

export interface LimitCheckResult {
  allowed: boolean
  featureCode: string
  currentUsage: number
  limitValue: number | null
  isUnlimited: boolean
  reason?: 'TENANT_SUSPENDED' | 'SUBSCRIPTION_INACTIVE' | 'FEATURE_DISABLED' | 'LIMIT_EXCEEDED'
}

export interface EntitlementComputationInput {
  tenantId: string
  tenantStatus: string
  now?: Date
  subscription: {
    id: string
    status: string
    planId: string
    planVersionId: string
    graceUntil: string | null
  } | null
  catalogFeatures: Array<{
    id: string
    code: string
    valueType: FeatureValueType
  }>
  planFeatures: Array<{
    featureId: string
    isEnabled: boolean
    tierValue: string | null
  }>
  planLimits: Array<{
    featureId: string
    limitValue: number | null
    isUnlimited: boolean
  }>
  activeAddons: Array<{
    featureId: string | null
    quantityIncrement: number | null
    quantity: number
  }>
  overrides: Array<{
    featureId: string
    overrideIsEnabled: boolean | null
    overrideLimitValue: number | null
    overrideIsUnlimited: boolean | null
    startsAt: string
    expiresAt: string | null
    revokedAt: string | null
    createdAt: string
  }>
}

const ELIGIBLE_TENANT_STATUSES = new Set(['onboarding', 'trial', 'active', 'past_due'])

export function isSubscriptionActiveForEntitlements(
  subscription: EntitlementComputationInput['subscription'],
  nowMs: number,
): { active: boolean; inGracePeriod: boolean } {
  if (!subscription) {
    return { active: false, inGracePeriod: false }
  }
  if (subscription.status === 'trialing' || subscription.status === 'active') {
    return { active: true, inGracePeriod: false }
  }
  if (subscription.status === 'past_due') {
    if (!subscription.graceUntil) {
      return { active: true, inGracePeriod: true }
    }
    const graceMs = new Date(subscription.graceUntil).getTime()
    if (Number.isFinite(graceMs) && graceMs >= nowMs) {
      return { active: true, inGracePeriod: true }
    }
  }
  return { active: false, inGracePeriod: false }
}

export function computeTenantEntitlements(
  input: EntitlementComputationInput,
): ResolvedTenantEntitlements {
  const now = input.now ?? new Date()
  const nowMs = now.getTime()
  const tenantAllowed = ELIGIBLE_TENANT_STATUSES.has(input.tenantStatus)
  const subCheck = tenantAllowed
    ? isSubscriptionActiveForEntitlements(input.subscription, nowMs)
    : { active: false, inGracePeriod: false }

  const planFeatMap = new Map(input.planFeatures.map((pf) => [pf.featureId, pf]))
  const planLimitMap = new Map(input.planLimits.map((pl) => [pl.featureId, pl]))

  const addonByFeature = new Map<string, { hasAddon: boolean; increment: number }>()
  if (tenantAllowed) {
    for (const addon of input.activeAddons) {
      if (!addon.featureId) continue
      const prev = addonByFeature.get(addon.featureId) ?? { hasAddon: false, increment: 0 }
      const inc =
        addon.quantityIncrement !== null && Number.isFinite(addon.quantityIncrement)
          ? addon.quantityIncrement * addon.quantity
          : 0
      addonByFeature.set(addon.featureId, {
        hasAddon: true,
        increment: prev.increment + inc,
      })
    }
  }

  const activeOverrideByFeature = new Map<
    string,
    EntitlementComputationInput['overrides'][number]
  >()
  if (tenantAllowed) {
    const sorted = [...input.overrides].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    )
    for (const ov of sorted) {
      if (ov.revokedAt !== null) continue
      const startsMs = new Date(ov.startsAt).getTime()
      if (startsMs > nowMs) continue
      if (ov.expiresAt !== null) {
        const expMs = new Date(ov.expiresAt).getTime()
        if (expMs <= nowMs) continue
      }
      if (!activeOverrideByFeature.has(ov.featureId)) {
        activeOverrideByFeature.set(ov.featureId, ov)
      }
    }
  }

  const features: Record<string, ResolvedFeatureEntitlement> = {}

  for (const feat of input.catalogFeatures) {
    if (!tenantAllowed) {
      features[feat.code] = {
        featureId: feat.id,
        featureCode: feat.code,
        valueType: feat.valueType,
        isEnabled: false,
        limitValue: null,
        isUnlimited: false,
        tierValue: null,
        source: 'disabled',
        overrideExpiresAt: null,
      }
      continue
    }

    const pf = subCheck.active ? planFeatMap.get(feat.id) : undefined
    const pl = subCheck.active ? planLimitMap.get(feat.id) : undefined
    const addon = addonByFeature.get(feat.id)
    const ov = activeOverrideByFeature.get(feat.id)

    let isEnabled = false
    let limitValue: number | null = null
    let isUnlimited = false
    const tierValue: string | null = pf?.tierValue ?? null
    let source: EntitlementSource = 'disabled'

    // Base plan
    if (pf || pl) {
      isEnabled = pf ? pf.isEnabled : true
      if (pl) {
        isUnlimited = pl.isUnlimited
        limitValue = pl.isUnlimited ? null : pl.limitValue
      }
      source = 'plan'
    }

    // Additive add-ons
    if (addon?.hasAddon) {
      if (!isEnabled) {
        isEnabled = true
        source = 'addon'
      }
      if (!isUnlimited && addon.increment > 0) {
        limitValue = (limitValue ?? 0) + addon.increment
        source = 'addon'
      }
    }

    // Active non-expired override (highest precedence)
    if (ov) {
      source = 'override'
      if (ov.overrideIsEnabled !== null) {
        isEnabled = ov.overrideIsEnabled
      } else if (ov.overrideIsUnlimited === true || (ov.overrideLimitValue ?? 0) > 0) {
        isEnabled = true
      }

      if (ov.overrideIsUnlimited !== null) {
        isUnlimited = ov.overrideIsUnlimited
        if (isUnlimited) {
          limitValue = null
        }
      }
      if (ov.overrideLimitValue !== null && !isUnlimited) {
        limitValue = ov.overrideLimitValue
      }
    }

    if (!isEnabled && source === 'disabled') {
      limitValue = null
      isUnlimited = false
    }

    features[feat.code] = {
      featureId: feat.id,
      featureCode: feat.code,
      valueType: feat.valueType,
      isEnabled,
      limitValue,
      isUnlimited,
      tierValue,
      source,
      overrideExpiresAt: ov?.expiresAt ?? null,
    }
  }

  return {
    tenantId: input.tenantId,
    tenantStatus: input.tenantStatus,
    subscriptionId: input.subscription?.id ?? null,
    subscriptionStatus: input.subscription?.status ?? null,
    planId: input.subscription?.planId ?? null,
    planVersionId: input.subscription?.planVersionId ?? null,
    inGracePeriod: subCheck.inGracePeriod,
    resolvedAt: now.toISOString(),
    features,
  }
}

export function evaluateTenantLimit(
  resolved: ResolvedTenantEntitlements,
  featureCode: string,
  currentUsage: number,
  delta = 1,
): LimitCheckResult {
  if (!ELIGIBLE_TENANT_STATUSES.has(resolved.tenantStatus)) {
    return {
      allowed: false,
      featureCode,
      currentUsage,
      limitValue: null,
      isUnlimited: false,
      reason: 'TENANT_SUSPENDED',
    }
  }

  const feature = resolved.features[featureCode]
  if (!feature || !feature.isEnabled) {
    return {
      allowed: false,
      featureCode,
      currentUsage,
      limitValue: feature?.limitValue ?? null,
      isUnlimited: feature?.isUnlimited ?? false,
      reason: resolved.subscriptionId ? 'FEATURE_DISABLED' : 'SUBSCRIPTION_INACTIVE',
    }
  }

  if (feature.isUnlimited || feature.limitValue === null) {
    return {
      allowed: true,
      featureCode,
      currentUsage,
      limitValue: null,
      isUnlimited: feature.isUnlimited,
    }
  }

  const allowed = currentUsage + delta <= feature.limitValue
  return {
    allowed,
    featureCode,
    currentUsage,
    limitValue: feature.limitValue,
    isUnlimited: false,
    ...(allowed ? {} : { reason: 'LIMIT_EXCEEDED' as const }),
  }
}

export async function resolveTenantEntitlements(
  tenantId: string,
): Promise<ResolvedTenantEntitlements> {
  const admin = createSupabaseAdminClient()

  const { data: tenant, error: tenantError } = await admin
    .from('tenants')
    .select('id, status')
    .eq('id', tenantId)
    .is('deleted_at', null)
    .maybeSingle()

  if (tenantError) {
    throw new Error(`Failed to fetch tenant for entitlements: ${tenantError.message}`)
  }
  if (!tenant) {
    throw new NotFoundError('Tenant was not found.')
  }

  // Load primary active-family subscription if 0009 subscriptions table exists
  let subscription: EntitlementComputationInput['subscription'] = null
  try {
    const adminUntyped = admin as unknown as {
      from: (table: string) => {
        select: (cols: string) => {
          eq: (
            col: string,
            val: unknown,
          ) => {
            eq: (
              col2: string,
              val2: unknown,
            ) => {
              in: (
                col3: string,
                vals: string[],
              ) => {
                order: (
                  col4: string,
                  opts: { ascending: boolean },
                ) => {
                  limit: (n: number) => {
                    maybeSingle: () => Promise<{
                      data: {
                        id: string
                        status: string
                        plan_id: string
                        plan_version_id: string
                        grace_until: string | null
                      } | null
                      error: { code?: string } | null
                    }>
                  }
                }
              }
            }
          }
        }
      }
    }
    const subRes = await adminUntyped
      .from('subscriptions')
      .select('id, status, plan_id, plan_version_id, grace_until')
      .eq('tenant_id', tenantId)
      .eq('is_primary', true)
      .in('status', ['trialing', 'active', 'past_due'])
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()

    if (!subRes.error && subRes.data) {
      subscription = {
        id: subRes.data.id,
        status: subRes.data.status,
        planId: subRes.data.plan_id,
        planVersionId: subRes.data.plan_version_id,
        graceUntil: subRes.data.grace_until,
      }
    }
  } catch {
    // 0009 subscriptions table lands in Phase 8
  }

  const [featuresRes, addonsRes, overridesRes, planFeatRes, planLimitRes] = await Promise.all([
    admin.from('features').select('id, code, value_type').eq('is_active', true),
    admin
      .from('tenant_addons')
      .select('quantity, plan_addons(feature_id, quantity_increment, is_active)')
      .eq('tenant_id', tenantId)
      .eq('status', 'active'),
    admin
      .from('tenant_entitlement_overrides')
      .select(
        'feature_id, override_is_enabled, override_limit_value, override_is_unlimited, starts_at, expires_at, revoked_at, created_at',
      )
      .eq('tenant_id', tenantId)
      .is('revoked_at', null),
    subscription
      ? admin
          .from('plan_features')
          .select('feature_id, is_enabled, tier_value')
          .eq('plan_version_id', subscription.planVersionId)
      : Promise.resolve({ data: [], error: null }),
    subscription
      ? admin
          .from('plan_limits')
          .select('feature_id, limit_value, is_unlimited')
          .eq('plan_version_id', subscription.planVersionId)
      : Promise.resolve({ data: [], error: null }),
  ])

  const catalogFeatures = (featuresRes.data ?? []).map((f) => ({
    id: f.id,
    code: f.code,
    valueType: f.value_type as FeatureValueType,
  }))

  const activeAddons = (addonsRes.data ?? [])
    .map((row) => {
      const addon = Array.isArray(row.plan_addons) ? row.plan_addons[0] : row.plan_addons
      if (!addon || !addon.is_active) return null
      return {
        featureId: addon.feature_id,
        quantityIncrement:
          addon.quantity_increment !== null ? Number(addon.quantity_increment) : null,
        quantity: Number(row.quantity),
      }
    })
    .filter((x): x is NonNullable<typeof x> => Boolean(x))

  const resolved = computeTenantEntitlements({
    tenantId,
    tenantStatus: tenant.status,
    subscription,
    catalogFeatures,
    planFeatures: (planFeatRes.data ?? []).map((pf) => ({
      featureId: pf.feature_id,
      isEnabled: pf.is_enabled,
      tierValue: pf.tier_value,
    })),
    planLimits: (planLimitRes.data ?? []).map((pl) => ({
      featureId: pl.feature_id,
      limitValue: pl.limit_value !== null ? Number(pl.limit_value) : null,
      isUnlimited: pl.is_unlimited,
    })),
    activeAddons,
    overrides: (overridesRes.data ?? []).map((ov) => ({
      featureId: ov.feature_id,
      overrideIsEnabled: ov.override_is_enabled,
      overrideLimitValue: ov.override_limit_value !== null ? Number(ov.override_limit_value) : null,
      overrideIsUnlimited: ov.override_is_unlimited,
      startsAt: ov.starts_at,
      expiresAt: ov.expires_at,
      revokedAt: ov.revoked_at,
      createdAt: ov.created_at,
    })),
  })

  // Sync resolved snapshot into bluewave_core.tenant_entitlements
  const snapshotRows = Object.values(resolved.features).map((feat) => ({
    tenant_id: tenantId,
    feature_id: feat.featureId,
    feature_code: feat.featureCode,
    is_enabled: feat.isEnabled,
    limit_value: feat.limitValue,
    is_unlimited: feat.isUnlimited,
    tier_value: feat.tierValue,
    source: feat.source,
    resolved_at: resolved.resolvedAt,
  }))

  if (snapshotRows.length > 0) {
    await admin
      .from('tenant_entitlements')
      .upsert(snapshotRows, { onConflict: 'tenant_id,feature_id' })
  }

  return resolved
}

export async function checkTenantLimit(
  tenantId: string,
  featureCode: string,
  currentUsage: number,
  delta = 1,
): Promise<LimitCheckResult> {
  const resolved = await resolveTenantEntitlements(tenantId)
  return evaluateTenantLimit(resolved, featureCode, currentUsage, delta)
}
