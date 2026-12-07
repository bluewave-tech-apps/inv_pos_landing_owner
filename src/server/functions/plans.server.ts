import { z } from 'zod'
import { PERMISSIONS } from '@/lib/permissions'
import { writeAuditLog } from '@/server/audit'
import { AppError, ConflictError, NotFoundError, ValidationError } from '@/server/middleware/error'
import { createSupabaseAdminClient } from '@/server/supabase'
import type { PlanStatus } from '@/types/domain'
import { requireStaffPermission } from './auth.server'
import type { StaffActionContext } from './rbac.server'

export interface AdminFeatureItem {
  id: string
  code: string
  name: string
  valueType: 'boolean' | 'numeric_limit' | 'tier' | 'metered'
  defaultUnit: string | null
  isActive: boolean
  categoryId: string | null
  categoryName: string | null
  productId: string | null
  productName: string | null
}

export interface AdminPlanListItem {
  id: string
  code: string
  name: string
  slug: string
  pricingModel: string
  isPublic: boolean
  isFeatured: boolean
  trialDays: number
  status: PlanStatus
  displayOrder: number
  activeVersionNumber: number | null
  versionCount: number
}

export interface AdminPlanDetail {
  id: string
  code: string
  name: string
  slug: string
  description: string | null
  pricingModel: string
  isPublic: boolean
  isFeatured: boolean
  trialDays: number
  status: PlanStatus
  displayOrder: number
  versions: Array<{
    id: string
    versionNumber: number
    effectiveFrom: string
    effectiveTo: string | null
    applyToExistingSubscribers: boolean
    isActive: boolean
    prices: Array<{
      id: string
      billingIntervalCode: string
      currencyCode: string
      unitAmount: number
    }>
    features: Array<{
      featureId: string
      featureCode: string
      featureName: string
      isEnabled: boolean
      tierValue: string | null
      displayLabel: string | null
    }>
    limits: Array<{
      featureId: string
      featureCode: string
      featureName: string
      limitValue: number | null
      isUnlimited: boolean
    }>
  }>
  allFeatures: AdminFeatureItem[]
  currencies: Array<{ code: string; name: string }>
  billingIntervals: Array<{ code: string; name: string }>
  changeHistory: Array<{
    id: string
    versionNumber: number | null
    changeSummary: string
    createdAt: string
  }>
}

export interface AdminPlanAddonItem {
  id: string
  planId: string | null
  planName: string | null
  code: string
  name: string
  description: string | null
  featureId: string | null
  featureCode: string | null
  quantityIncrement: number | null
  isPublic: boolean
  isActive: boolean
  prices: Array<{
    billingIntervalCode: string
    currencyCode: string
    unitAmount: number
  }>
}

export const upsertFeatureSchema = z.object({
  featureId: z.string().uuid().optional().nullable(),
  categoryId: z.string().uuid().optional().nullable(),
  productId: z.string().uuid().optional().nullable(),
  code: z.string().trim().min(2).max(80),
  name: z.string().trim().min(2).max(140),
  valueType: z.enum(['boolean', 'numeric_limit', 'tier', 'metered']),
  defaultUnit: z.string().trim().max(40).optional().nullable(),
  isActive: z.boolean().default(true),
})

export const planPriceInputSchema = z.object({
  billingIntervalCode: z.enum(['free', 'trial', 'monthly', 'quarterly', 'annual', 'custom']),
  currencyCode: z.string().trim().length(3).toUpperCase(),
  unitAmount: z.number().min(0),
})

export const planFeatureInputSchema = z.object({
  featureId: z.string().uuid(),
  isEnabled: z.boolean(),
  tierValue: z.string().trim().max(60).optional().nullable(),
  displayLabel: z.string().trim().max(120).optional().nullable(),
})

export const planLimitInputSchema = z.object({
  featureId: z.string().uuid(),
  limitValue: z.number().min(0).nullable(),
  isUnlimited: z.boolean(),
})

export const createPlanSchema = z.object({
  code: z.string().trim().min(2).max(64),
  name: z.string().trim().min(2).max(120),
  slug: z.string().trim().min(2).max(120),
  description: z.string().trim().max(1000).optional().nullable(),
  pricingModel: z.enum(['free', 'trial', 'fixed', 'custom_enterprise', 'usage_based', 'hybrid']),
  isPublic: z.boolean().default(true),
  isFeatured: z.boolean().default(false),
  trialDays: z.number().int().min(0).max(365).default(14),
  status: z.enum(['draft', 'published', 'archived']).default('draft'),
  displayOrder: z.number().int().min(0).default(0),
  prices: z.array(planPriceInputSchema).default([]),
  features: z.array(planFeatureInputSchema).default([]),
  limits: z.array(planLimitInputSchema).default([]),
})

export const createPlanVersionSchema = z.object({
  planId: z.string().uuid(),
  effectiveFrom: z.string().datetime().optional(),
  applyToExistingSubscribers: z.boolean().default(false),
  changeSummary: z.string().trim().min(2).max(500),
  prices: z.array(planPriceInputSchema).min(1, 'Provide at least one price entry.'),
  features: z.array(planFeatureInputSchema).default([]),
  limits: z.array(planLimitInputSchema).default([]),
})

export const upsertPlanAddonSchema = z.object({
  addonId: z.string().uuid().optional().nullable(),
  planId: z.string().uuid().optional().nullable(),
  code: z.string().trim().min(2).max(64),
  name: z.string().trim().min(2).max(140),
  description: z.string().trim().max(600).optional().nullable(),
  featureId: z.string().uuid().optional().nullable(),
  quantityIncrement: z.number().positive().optional().nullable(),
  isPublic: z.boolean().default(true),
  isActive: z.boolean().default(true),
  prices: z.array(planPriceInputSchema).default([]),
})

export async function listFeaturesHandler(ctx: StaffActionContext): Promise<{
  items: AdminFeatureItem[]
  categories: Array<{ id: string; code: string; name: string }>
  products: Array<{ id: string; code: string; name: string }>
}> {
  requireStaffPermission(ctx, PERMISSIONS.FEATURES_VIEW)
  const admin = createSupabaseAdminClient()

  const [featRes, catRes, prodRes] = await Promise.all([
    admin
      .from('features')
      .select('*, feature_categories(name), products(name)')
      .order('code', { ascending: true }),
    admin.from('feature_categories').select('id, code, name').order('display_order'),
    admin.from('products').select('id, code, name').is('deleted_at', null).order('display_order'),
  ])

  if (featRes.error) {
    throw new AppError(`Failed to load features: ${featRes.error.message}`, {
      statusCode: 500,
      code: 'FEATURES_LIST_FAILED',
    })
  }

  return {
    items: (featRes.data ?? []).map((f) => {
      const cat = Array.isArray(f.feature_categories)
        ? f.feature_categories[0]
        : f.feature_categories
      const prod = Array.isArray(f.products) ? f.products[0] : f.products
      return {
        id: f.id,
        code: f.code,
        name: f.name,
        valueType: f.value_type as AdminFeatureItem['valueType'],
        defaultUnit: f.default_unit,
        isActive: f.is_active,
        categoryId: f.category_id,
        categoryName: cat?.name ?? null,
        productId: f.product_id,
        productName: prod?.name ?? null,
      }
    }),
    categories: catRes.data ?? [],
    products: prodRes.data ?? [],
  }
}

export async function upsertFeatureHandler(
  ctx: StaffActionContext,
  rawInput: unknown,
): Promise<{ featureId: string }> {
  requireStaffPermission(ctx, PERMISSIONS.FEATURES_MANAGE)

  const parsed = upsertFeatureSchema.safeParse(rawInput)
  if (!parsed.success) {
    throw new ValidationError('Invalid feature payload.', parsed.error.flatten())
  }
  const input = parsed.data
  const admin = createSupabaseAdminClient()

  const row = {
    category_id: input.categoryId ?? null,
    product_id: input.productId ?? null,
    code: input.code,
    name: input.name,
    value_type: input.valueType,
    default_unit: input.defaultUnit?.trim() || null,
    is_active: input.isActive,
  }

  const res = input.featureId
    ? await admin.from('features').update(row).eq('id', input.featureId).select('id').single()
    : await admin.from('features').insert(row).select('id').single()

  if (res.error || !res.data) {
    if (res.error?.code === '23505') {
      throw new ConflictError('Feature code already exists.')
    }
    throw new AppError(`Failed to save feature: ${res.error?.message ?? 'unknown'}`, {
      statusCode: 500,
      code: 'FEATURE_SAVE_FAILED',
    })
  }

  await writeAuditLog({
    actorPlatformUserId: ctx.platformUser.id,
    actorRoleCode: ctx.roles[0]?.code ?? null,
    action: input.featureId ? 'feature.updated' : 'feature.created',
    moduleCode: 'features',
    entityType: 'feature',
    entityId: res.data.id,
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
    correlationId: ctx.correlationId,
    afterData: row,
  })

  return { featureId: res.data.id }
}

export async function listPlansAdminHandler(
  ctx: StaffActionContext,
): Promise<{ items: AdminPlanListItem[] }> {
  requireStaffPermission(ctx, PERMISSIONS.PLANS_VIEW)
  const admin = createSupabaseAdminClient()

  const { data, error } = await admin
    .from('plans')
    .select(
      'id, code, name, slug, pricing_model, is_public, is_featured, trial_days, status, display_order, plan_versions(version_number, is_active)',
    )
    .is('deleted_at', null)
    .order('display_order', { ascending: true })

  if (error) {
    throw new AppError(`Failed to load plans: ${error.message}`, {
      statusCode: 500,
      code: 'PLANS_LIST_FAILED',
    })
  }

  return {
    items: (data ?? []).map((p) => {
      const vers = Array.isArray(p.plan_versions) ? p.plan_versions : []
      const activeVer = vers
        .filter((v) => v.is_active)
        .sort((a, b) => b.version_number - a.version_number)[0]
      return {
        id: p.id,
        code: p.code,
        name: p.name,
        slug: p.slug,
        pricingModel: p.pricing_model,
        isPublic: p.is_public,
        isFeatured: p.is_featured,
        trialDays: p.trial_days,
        status: p.status as PlanStatus,
        displayOrder: p.display_order,
        activeVersionNumber: activeVer?.version_number ?? null,
        versionCount: vers.length,
      }
    }),
  }
}

export async function getPlanDetailAdminHandler(
  ctx: StaffActionContext,
  rawPlanId: unknown,
): Promise<AdminPlanDetail> {
  requireStaffPermission(ctx, PERMISSIONS.PLANS_VIEW)

  const idParsed = z.string().uuid().safeParse(rawPlanId)
  if (!idParsed.success) {
    throw new ValidationError('Invalid plan ID.')
  }
  const planId = idParsed.data
  const admin = createSupabaseAdminClient()

  const { data: plan, error } = await admin
    .from('plans')
    .select('*')
    .eq('id', planId)
    .is('deleted_at', null)
    .maybeSingle()

  if (error) {
    throw new AppError(`Failed to load plan detail: ${error.message}`, {
      statusCode: 500,
      code: 'PLAN_DETAIL_FAILED',
    })
  }
  if (!plan) {
    throw new NotFoundError('Plan was not found.')
  }

  const [verRes, featCatalogRes, curRes, intRes, histRes] = await Promise.all([
    admin
      .from('plan_versions')
      .select(
        '*, plan_prices(*), plan_features(*, features(code, name)), plan_limits(*, features(code, name))',
      )
      .eq('plan_id', planId)
      .order('version_number', { ascending: false }),
    admin
      .from('features')
      .select('*, feature_categories(name), products(name)')
      .eq('is_active', true)
      .order('code'),
    admin.from('currencies').select('code, name').eq('is_active', true).order('code'),
    admin.from('billing_intervals').select('code, name').order('display_order'),
    admin
      .from('plan_change_history')
      .select('id, change_summary, created_at, plan_versions(version_number)')
      .eq('plan_id', planId)
      .order('created_at', { ascending: false }),
  ])

  return {
    id: plan.id,
    code: plan.code,
    name: plan.name,
    slug: plan.slug,
    description: plan.description,
    pricingModel: plan.pricing_model,
    isPublic: plan.is_public,
    isFeatured: plan.is_featured,
    trialDays: plan.trial_days,
    status: plan.status as PlanStatus,
    displayOrder: plan.display_order,
    versions: (verRes.data ?? []).map((v) => ({
      id: v.id,
      versionNumber: v.version_number,
      effectiveFrom: v.effective_from,
      effectiveTo: v.effective_to,
      applyToExistingSubscribers: v.apply_to_existing_subscribers,
      isActive: v.is_active,
      prices: (Array.isArray(v.plan_prices) ? v.plan_prices : []).map((pp) => ({
        id: pp.id,
        billingIntervalCode: pp.billing_interval_code,
        currencyCode: pp.currency_code,
        unitAmount: Number(pp.unit_amount),
      })),
      features: (Array.isArray(v.plan_features) ? v.plan_features : []).map((pf) => {
        const f = Array.isArray(pf.features) ? pf.features[0] : pf.features
        return {
          featureId: pf.feature_id,
          featureCode: f?.code ?? '',
          featureName: f?.name ?? '',
          isEnabled: pf.is_enabled,
          tierValue: pf.tier_value,
          displayLabel: pf.display_label,
        }
      }),
      limits: (Array.isArray(v.plan_limits) ? v.plan_limits : []).map((pl) => {
        const f = Array.isArray(pl.features) ? pl.features[0] : pl.features
        return {
          featureId: pl.feature_id,
          featureCode: f?.code ?? '',
          featureName: f?.name ?? '',
          limitValue: pl.limit_value !== null ? Number(pl.limit_value) : null,
          isUnlimited: pl.is_unlimited,
        }
      }),
    })),
    allFeatures: (featCatalogRes.data ?? []).map((f) => {
      const cat = Array.isArray(f.feature_categories)
        ? f.feature_categories[0]
        : f.feature_categories
      const prod = Array.isArray(f.products) ? f.products[0] : f.products
      return {
        id: f.id,
        code: f.code,
        name: f.name,
        valueType: f.value_type as AdminFeatureItem['valueType'],
        defaultUnit: f.default_unit,
        isActive: f.is_active,
        categoryId: f.category_id,
        categoryName: cat?.name ?? null,
        productId: f.product_id,
        productName: prod?.name ?? null,
      }
    }),
    currencies: curRes.data ?? [],
    billingIntervals: intRes.data ?? [],
    changeHistory: (histRes.data ?? []).map((h) => {
      const pv = Array.isArray(h.plan_versions) ? h.plan_versions[0] : h.plan_versions
      return {
        id: h.id,
        versionNumber: pv?.version_number ?? null,
        changeSummary: h.change_summary,
        createdAt: h.created_at,
      }
    }),
  }
}

export async function createPlanHandler(
  ctx: StaffActionContext,
  rawInput: unknown,
): Promise<{ planId: string; planVersionId: string }> {
  requireStaffPermission(ctx, PERMISSIONS.PLANS_CREATE)

  const parsed = createPlanSchema.safeParse(rawInput)
  if (!parsed.success) {
    throw new ValidationError('Invalid plan creation payload.', parsed.error.flatten())
  }
  const input = parsed.data
  const admin = createSupabaseAdminClient()

  const { data: plan, error: planErr } = await admin
    .from('plans')
    .insert({
      code: input.code,
      name: input.name,
      slug: input.slug,
      description: input.description?.trim() || null,
      pricing_model: input.pricingModel,
      is_public: input.isPublic,
      is_featured: input.isFeatured,
      trial_days: input.trialDays,
      status: input.status,
      display_order: input.displayOrder,
    })
    .select('id')
    .single()

  if (planErr || !plan) {
    if (planErr?.code === '23505') {
      throw new ConflictError('Plan code or slug already exists.')
    }
    throw new AppError(`Failed to create plan: ${planErr?.message ?? 'unknown'}`, {
      statusCode: 500,
      code: 'PLAN_CREATE_FAILED',
    })
  }

  const { data: version, error: verErr } = await admin
    .from('plan_versions')
    .insert({
      plan_id: plan.id,
      version_number: 1,
      effective_from: new Date().toISOString(),
      apply_to_existing_subscribers: false,
      is_active: true,
      created_by: ctx.platformUser.id,
    })
    .select('id')
    .single()

  if (verErr || !version) {
    throw new AppError(`Failed to initialize plan version 1: ${verErr?.message ?? 'unknown'}`, {
      statusCode: 500,
      code: 'PLAN_VERSION_CREATE_FAILED',
    })
  }

  if (input.prices.length > 0) {
    await admin.from('plan_prices').insert(
      input.prices.map((pr) => ({
        plan_version_id: version.id,
        billing_interval_code: pr.billingIntervalCode,
        currency_code: pr.currencyCode,
        unit_amount: pr.unitAmount,
      })),
    )
  }
  if (input.features.length > 0) {
    await admin.from('plan_features').insert(
      input.features.map((pf) => ({
        plan_version_id: version.id,
        feature_id: pf.featureId,
        is_enabled: pf.isEnabled,
        tier_value: pf.tierValue ?? null,
        display_label: pf.displayLabel ?? null,
      })),
    )
  }
  if (input.limits.length > 0) {
    await admin.from('plan_limits').insert(
      input.limits.map((pl) => ({
        plan_version_id: version.id,
        feature_id: pl.featureId,
        limit_value: pl.isUnlimited ? null : pl.limitValue,
        is_unlimited: pl.isUnlimited,
      })),
    )
  }

  await admin.from('plan_change_history').insert({
    plan_id: plan.id,
    plan_version_id: version.id,
    change_summary: 'Created plan with initial version v1.',
    changed_by: ctx.platformUser.id,
  })

  await writeAuditLog({
    actorPlatformUserId: ctx.platformUser.id,
    actorRoleCode: ctx.roles[0]?.code ?? null,
    action: 'plan.created',
    moduleCode: 'plans',
    entityType: 'plan',
    entityId: plan.id,
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
    correlationId: ctx.correlationId,
    afterData: { code: input.code, name: input.name, versionNumber: 1 },
  })

  return { planId: plan.id, planVersionId: version.id }
}

export async function createPlanVersionHandler(
  ctx: StaffActionContext,
  rawInput: unknown,
): Promise<{ planVersionId: string; versionNumber: number }> {
  requireStaffPermission(ctx, PERMISSIONS.PLANS_UPDATE)

  const parsed = createPlanVersionSchema.safeParse(rawInput)
  if (!parsed.success) {
    throw new ValidationError('Invalid new plan version payload.', parsed.error.flatten())
  }
  const input = parsed.data
  const admin = createSupabaseAdminClient()

  const { data: existingVersions, error: verLoadErr } = await admin
    .from('plan_versions')
    .select('id, version_number')
    .eq('plan_id', input.planId)
    .order('version_number', { ascending: false })

  if (verLoadErr) {
    throw new AppError(`Unable to load existing plan versions: ${verLoadErr.message}`, {
      statusCode: 500,
      code: 'PLAN_VERSIONS_LOAD_FAILED',
    })
  }

  const nextNumber = (existingVersions?.[0]?.version_number ?? 0) + 1
  const effectiveFromIso = input.effectiveFrom ?? new Date().toISOString()

  // Non-retroactive: preserve all prior versions untouched; only set effective_to / is_active for new subscribers
  if (existingVersions && existingVersions.length > 0) {
    await admin
      .from('plan_versions')
      .update({ effective_to: effectiveFromIso, is_active: false })
      .eq('plan_id', input.planId)
      .eq('is_active', true)
  }

  const { data: createdVer, error: insertErr } = await admin
    .from('plan_versions')
    .insert({
      plan_id: input.planId,
      version_number: nextNumber,
      effective_from: effectiveFromIso,
      apply_to_existing_subscribers: input.applyToExistingSubscribers,
      is_active: true,
      created_by: ctx.platformUser.id,
    })
    .select('id, version_number')
    .single()

  if (insertErr || !createdVer) {
    throw new AppError(`Failed to create plan version: ${insertErr?.message ?? 'unknown'}`, {
      statusCode: 500,
      code: 'PLAN_VERSION_INSERT_FAILED',
    })
  }

  await admin.from('plan_prices').insert(
    input.prices.map((pr) => ({
      plan_version_id: createdVer.id,
      billing_interval_code: pr.billingIntervalCode,
      currency_code: pr.currencyCode,
      unit_amount: pr.unitAmount,
    })),
  )

  if (input.features.length > 0) {
    await admin.from('plan_features').insert(
      input.features.map((pf) => ({
        plan_version_id: createdVer.id,
        feature_id: pf.featureId,
        is_enabled: pf.isEnabled,
        tier_value: pf.tierValue ?? null,
        display_label: pf.displayLabel ?? null,
      })),
    )
  }

  if (input.limits.length > 0) {
    await admin.from('plan_limits').insert(
      input.limits.map((pl) => ({
        plan_version_id: createdVer.id,
        feature_id: pl.featureId,
        limit_value: pl.isUnlimited ? null : pl.limitValue,
        is_unlimited: pl.isUnlimited,
      })),
    )
  }

  await admin.from('plan_change_history').insert({
    plan_id: input.planId,
    plan_version_id: createdVer.id,
    change_summary: `v${nextNumber}: ${input.changeSummary}`,
    changed_by: ctx.platformUser.id,
  })

  await writeAuditLog({
    actorPlatformUserId: ctx.platformUser.id,
    actorRoleCode: ctx.roles[0]?.code ?? null,
    action: 'plan.version_created',
    moduleCode: 'plans',
    entityType: 'plan_version',
    entityId: createdVer.id,
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
    correlationId: ctx.correlationId,
    afterData: {
      planId: input.planId,
      versionNumber: nextNumber,
      applyToExistingSubscribers: input.applyToExistingSubscribers,
      changeSummary: input.changeSummary,
    },
  })

  return { planVersionId: createdVer.id, versionNumber: createdVer.version_number }
}

export async function listPlanAddonsAdminHandler(ctx: StaffActionContext): Promise<{
  items: AdminPlanAddonItem[]
  plans: Array<{ id: string; name: string }>
  features: AdminFeatureItem[]
}> {
  requireStaffPermission(ctx, PERMISSIONS.PLANS_VIEW)
  const admin = createSupabaseAdminClient()

  const [addonsRes, plansRes, featData] = await Promise.all([
    admin
      .from('plan_addons')
      .select('*, plans(name), features(code), plan_addon_prices(*)')
      .order('code'),
    admin.from('plans').select('id, name').is('deleted_at', null).order('display_order'),
    listFeaturesHandler(ctx),
  ])

  if (addonsRes.error) {
    throw new AppError(`Failed to load add-ons: ${addonsRes.error.message}`, {
      statusCode: 500,
      code: 'ADDONS_LOAD_FAILED',
    })
  }

  return {
    items: (addonsRes.data ?? []).map((a) => {
      const plan = Array.isArray(a.plans) ? a.plans[0] : a.plans
      const feat = Array.isArray(a.features) ? a.features[0] : a.features
      const prices = Array.isArray(a.plan_addon_prices) ? a.plan_addon_prices : []
      return {
        id: a.id,
        planId: a.plan_id,
        planName: plan?.name ?? null,
        code: a.code,
        name: a.name,
        description: a.description,
        featureId: a.feature_id,
        featureCode: feat?.code ?? null,
        quantityIncrement: a.quantity_increment !== null ? Number(a.quantity_increment) : null,
        isPublic: a.is_public,
        isActive: a.is_active,
        prices: prices.map((p) => ({
          billingIntervalCode: p.billing_interval_code,
          currencyCode: p.currency_code,
          unitAmount: Number(p.unit_amount),
        })),
      }
    }),
    plans: plansRes.data ?? [],
    features: featData.items,
  }
}

export async function upsertPlanAddonHandler(
  ctx: StaffActionContext,
  rawInput: unknown,
): Promise<{ addonId: string }> {
  requireStaffPermission(ctx, PERMISSIONS.PLANS_UPDATE)

  const parsed = upsertPlanAddonSchema.safeParse(rawInput)
  if (!parsed.success) {
    throw new ValidationError('Invalid add-on payload.', parsed.error.flatten())
  }
  const input = parsed.data
  const admin = createSupabaseAdminClient()

  const row = {
    plan_id: input.planId ?? null,
    code: input.code,
    name: input.name,
    description: input.description?.trim() || null,
    feature_id: input.featureId ?? null,
    quantity_increment: input.quantityIncrement ?? null,
    is_public: input.isPublic,
    is_active: input.isActive,
  }

  const res = input.addonId
    ? await admin.from('plan_addons').update(row).eq('id', input.addonId).select('id').single()
    : await admin.from('plan_addons').insert(row).select('id').single()

  if (res.error || !res.data) {
    throw new AppError(`Failed to save add-on: ${res.error?.message ?? 'unknown'}`, {
      statusCode: 500,
      code: 'ADDON_SAVE_FAILED',
    })
  }

  if (input.prices.length > 0) {
    for (const pr of input.prices) {
      await admin.from('plan_addon_prices').upsert(
        {
          addon_id: res.data.id,
          billing_interval_code: pr.billingIntervalCode,
          currency_code: pr.currencyCode,
          unit_amount: pr.unitAmount,
        },
        { onConflict: 'addon_id,billing_interval_code,currency_code' },
      )
    }
  }

  await writeAuditLog({
    actorPlatformUserId: ctx.platformUser.id,
    actorRoleCode: ctx.roles[0]?.code ?? null,
    action: input.addonId ? 'plan_addon.updated' : 'plan_addon.created',
    moduleCode: 'plans',
    entityType: 'plan_addon',
    entityId: res.data.id,
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
    correlationId: ctx.correlationId,
    afterData: row,
  })

  return { addonId: res.data.id }
}
