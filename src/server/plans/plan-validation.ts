import { ValidationError } from '@/server/middleware/error'

export type PlanPricingModel =
  | 'free'
  | 'trial'
  | 'fixed'
  | 'custom_enterprise'
  | 'usage_based'
  | 'hybrid'

export interface PlanPriceDraft {
  billingIntervalCode: string
  currencyCode: string
  unitAmount: number
}

export interface PublishedProductCatalogModule {
  id: string
  code: string
  name: string
  isCore: boolean
}

export interface PublishedProductCatalogItem {
  id: string
  code: string
  name: string
  status: string
  deletedAt: string | null
  modules: PublishedProductCatalogModule[]
}

export interface PlanProductSelectionInput {
  productId: string
  moduleIds: string[]
}

export interface NormalizedPlanProductSelection {
  productId: string
  moduleIds: string[]
}

export interface CatalogFeatureItem {
  id: string
  code: string
  name: string
  valueType: 'boolean' | 'numeric_limit' | 'tier' | 'metered'
  isActive: boolean
}

export interface PlanFeatureDraft {
  featureId: string
  isEnabled: boolean
  tierValue?: string | null
  displayLabel?: string | null
}

export interface PlanLimitDraft {
  featureId: string
  limitValue: number | null
  isUnlimited: boolean
}

export function validatePlanPricingMatrix(params: {
  pricingModel: PlanPricingModel
  prices: PlanPriceDraft[]
  activeCurrencyCodes: string[]
  validIntervalCodes: string[]
}): PlanPriceDraft[] {
  const activeCurrencies = new Set(params.activeCurrencyCodes.map((c) => c.trim().toUpperCase()))
  const validIntervals = new Set(params.validIntervalCodes.map((i) => i.trim()))

  if (
    (params.pricingModel === 'fixed' || params.pricingModel === 'hybrid') &&
    params.prices.length === 0
  ) {
    throw new ValidationError(
      `Pricing model "${params.pricingModel}" requires at least one configured price.`,
    )
  }

  const seenPairs = new Set<string>()
  const normalized: PlanPriceDraft[] = []

  for (const row of params.prices) {
    const interval = row.billingIntervalCode.trim()
    const currency = row.currencyCode.trim().toUpperCase()
    const unitAmount = Number(row.unitAmount)

    if (!validIntervals.has(interval)) {
      throw new ValidationError(`Invalid billing interval "${interval}".`)
    }
    if (!activeCurrencies.has(currency)) {
      throw new ValidationError(`Currency "${currency}" is not active or supported.`)
    }
    if (!Number.isFinite(unitAmount) || unitAmount < 0) {
      throw new ValidationError(`Price amount for ${currency}/${interval} must be 0 or greater.`)
    }
    if (params.pricingModel === 'free' && unitAmount > 0) {
      throw new ValidationError('Free plans cannot have positive prices.')
    }

    const pairKey = `${interval}::${currency}`
    if (seenPairs.has(pairKey)) {
      throw new ValidationError(
        `Duplicate price entry for interval "${interval}" and currency "${currency}".`,
      )
    }
    seenPairs.add(pairKey)

    normalized.push({
      billingIntervalCode: interval,
      currencyCode: currency,
      unitAmount,
    })
  }

  return normalized
}

export function resolvePublishedProductSelections(
  requested: PlanProductSelectionInput[],
  catalog: PublishedProductCatalogItem[],
): NormalizedPlanProductSelection[] {
  const publishedMap = new Map<string, PublishedProductCatalogItem>()
  for (const prod of catalog) {
    if (prod.status === 'published' && prod.deletedAt === null) {
      publishedMap.set(prod.id, prod)
    }
  }

  const mergedByProduct = new Map<string, Set<string>>()

  for (const item of requested) {
    const prod = publishedMap.get(item.productId)
    if (!prod) {
      throw new ValidationError('Only active, published products can be included in a plan.')
    }

    const validModuleIds = new Set(prod.modules.map((m) => m.id))
    let selectedModules = mergedByProduct.get(prod.id)
    if (!selectedModules) {
      selectedModules = new Set<string>()
      mergedByProduct.set(prod.id, selectedModules)
    }

    for (const modId of item.moduleIds) {
      if (!validModuleIds.has(modId)) {
        throw new ValidationError(
          `Module ${modId} does not belong to published product "${prod.name}".`,
        )
      }
      selectedModules.add(modId)
    }

    // Always auto-include core modules for every selected published product
    for (const mod of prod.modules) {
      if (mod.isCore) {
        selectedModules.add(mod.id)
      }
    }
  }

  return Array.from(mergedByProduct.entries()).map(([productId, modSet]) => ({
    productId,
    moduleIds: Array.from(modSet),
  }))
}

export function validatePlanFeaturesAndLimits(params: {
  features: PlanFeatureDraft[]
  limits: PlanLimitDraft[]
  catalogFeatures: CatalogFeatureItem[]
}): {
  features: Array<{
    featureId: string
    isEnabled: boolean
    tierValue: string | null
    displayLabel: string | null
  }>
  limits: Array<{
    featureId: string
    limitValue: number | null
    isUnlimited: boolean
  }>
} {
  const activeFeatureMap = new Map<string, CatalogFeatureItem>()
  for (const feat of params.catalogFeatures) {
    if (feat.isActive) {
      activeFeatureMap.set(feat.id, feat)
    }
  }

  const dedupedFeatures = new Map<
    string,
    {
      featureId: string
      isEnabled: boolean
      tierValue: string | null
      displayLabel: string | null
    }
  >()
  for (const f of params.features) {
    if (!activeFeatureMap.has(f.featureId)) {
      throw new ValidationError(`Feature ${f.featureId} is not active or does not exist.`)
    }
    dedupedFeatures.set(f.featureId, {
      featureId: f.featureId,
      isEnabled: Boolean(f.isEnabled),
      tierValue: f.tierValue?.trim() || null,
      displayLabel: f.displayLabel?.trim() || null,
    })
  }

  const dedupedLimits = new Map<
    string,
    {
      featureId: string
      limitValue: number | null
      isUnlimited: boolean
    }
  >()
  for (const l of params.limits) {
    if (!activeFeatureMap.has(l.featureId)) {
      throw new ValidationError(`Limit feature ${l.featureId} is not active or does not exist.`)
    }
    if (l.isUnlimited) {
      dedupedLimits.set(l.featureId, {
        featureId: l.featureId,
        limitValue: null,
        isUnlimited: true,
      })
    } else {
      if (l.limitValue === null || !Number.isFinite(l.limitValue) || l.limitValue < 0) {
        throw new ValidationError(
          `Limit value for feature ${l.featureId} must be a non-negative number when not unlimited.`,
        )
      }
      dedupedLimits.set(l.featureId, {
        featureId: l.featureId,
        limitValue: l.limitValue,
        isUnlimited: false,
      })
    }
  }

  return {
    features: Array.from(dedupedFeatures.values()),
    limits: Array.from(dedupedLimits.values()),
  }
}
