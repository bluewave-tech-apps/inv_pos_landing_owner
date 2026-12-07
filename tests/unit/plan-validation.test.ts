import { describe, expect, it } from 'vitest'
import { ValidationError } from '@/server/middleware/error'
import {
  resolvePublishedProductSelections,
  validatePlanFeaturesAndLimits,
  validatePlanPricingMatrix,
} from '@/server/plans/plan-validation'

describe('plan-validation unit tests', () => {
  const activeCurrencies = ['USD', 'EGP', 'SAR']
  const validIntervals = ['free', 'trial', 'monthly', 'quarterly', 'annual', 'custom']

  describe('validatePlanPricingMatrix', () => {
    it('accepts valid multi-currency and multi-interval pricing for fixed plans', () => {
      const result = validatePlanPricingMatrix({
        pricingModel: 'fixed',
        prices: [
          { billingIntervalCode: 'monthly', currencyCode: 'usd', unitAmount: 99 },
          { billingIntervalCode: 'annual', currencyCode: 'USD', unitAmount: 990 },
          { billingIntervalCode: 'monthly', currencyCode: 'EGP', unitAmount: 4500 },
        ],
        activeCurrencyCodes: activeCurrencies,
        validIntervalCodes: validIntervals,
      })

      expect(result).toEqual([
        { billingIntervalCode: 'monthly', currencyCode: 'USD', unitAmount: 99 },
        { billingIntervalCode: 'annual', currencyCode: 'USD', unitAmount: 990 },
        { billingIntervalCode: 'monthly', currencyCode: 'EGP', unitAmount: 4500 },
      ])
    })

    it('rejects empty prices for fixed and hybrid plans', () => {
      expect(() =>
        validatePlanPricingMatrix({
          pricingModel: 'fixed',
          prices: [],
          activeCurrencyCodes: activeCurrencies,
          validIntervalCodes: validIntervals,
        }),
      ).toThrow(ValidationError)

      expect(() =>
        validatePlanPricingMatrix({
          pricingModel: 'hybrid',
          prices: [],
          activeCurrencyCodes: activeCurrencies,
          validIntervalCodes: validIntervals,
        }),
      ).toThrow(ValidationError)
    })

    it('rejects duplicate interval + currency rows and positive prices on free plans', () => {
      expect(() =>
        validatePlanPricingMatrix({
          pricingModel: 'fixed',
          prices: [
            { billingIntervalCode: 'monthly', currencyCode: 'USD', unitAmount: 50 },
            { billingIntervalCode: 'monthly', currencyCode: 'usd', unitAmount: 60 },
          ],
          activeCurrencyCodes: activeCurrencies,
          validIntervalCodes: validIntervals,
        }),
      ).toThrow(ValidationError)

      expect(() =>
        validatePlanPricingMatrix({
          pricingModel: 'free',
          prices: [{ billingIntervalCode: 'free', currencyCode: 'USD', unitAmount: 10 }],
          activeCurrencyCodes: activeCurrencies,
          validIntervalCodes: validIntervals,
        }),
      ).toThrow(ValidationError)
    })
  })

  describe('resolvePublishedProductSelections', () => {
    const catalog = [
      {
        id: 'prod-pub',
        code: 'pos',
        name: 'POS Suite',
        status: 'published',
        deletedAt: null,
        modules: [
          { id: 'mod-core', code: 'core', name: 'Core Register', isCore: true },
          { id: 'mod-opt', code: 'offline', name: 'Offline Sync', isCore: false },
        ],
      },
      {
        id: 'prod-draft',
        code: 'beta',
        name: 'Beta App',
        status: 'draft',
        deletedAt: null,
        modules: [{ id: 'mod-beta', code: 'beta_core', name: 'Beta Core', isCore: true }],
      },
      {
        id: 'prod-deleted',
        code: 'legacy',
        name: 'Legacy App',
        status: 'published',
        deletedAt: '2026-01-01T00:00:00Z',
        modules: [],
      },
    ]

    it('auto-includes core modules alongside selected optional modules', () => {
      const res = resolvePublishedProductSelections(
        [{ productId: 'prod-pub', moduleIds: ['mod-opt'] }],
        catalog,
      )
      expect(res).toEqual([
        {
          productId: 'prod-pub',
          moduleIds: ['mod-opt', 'mod-core'],
        },
      ])
    })

    it('rejects draft or deleted products and foreign module IDs', () => {
      expect(() =>
        resolvePublishedProductSelections([{ productId: 'prod-draft', moduleIds: [] }], catalog),
      ).toThrow(ValidationError)

      expect(() =>
        resolvePublishedProductSelections([{ productId: 'prod-deleted', moduleIds: [] }], catalog),
      ).toThrow(ValidationError)

      expect(() =>
        resolvePublishedProductSelections(
          [{ productId: 'prod-pub', moduleIds: ['mod-beta'] }],
          catalog,
        ),
      ).toThrow(ValidationError)
    })
  })

  describe('validatePlanFeaturesAndLimits', () => {
    const catalogFeatures = [
      { id: 'f-bool', code: 'api.access', name: 'API Access', valueType: 'boolean' as const, isActive: true },
      { id: 'f-lim', code: 'max_users', name: 'Max Users', valueType: 'numeric_limit' as const, isActive: true },
      { id: 'f-old', code: 'old_feat', name: 'Old Feature', valueType: 'boolean' as const, isActive: false },
    ]

    it('validates active features and normalizes unlimited limits', () => {
      const out = validatePlanFeaturesAndLimits({
        features: [{ featureId: 'f-bool', isEnabled: true, displayLabel: 'Included' }],
        limits: [{ featureId: 'f-lim', limitValue: 50, isUnlimited: true }],
        catalogFeatures,
      })

      expect(out.features).toEqual([
        { featureId: 'f-bool', isEnabled: true, tierValue: null, displayLabel: 'Included' },
      ])
      expect(out.limits).toEqual([{ featureId: 'f-lim', limitValue: null, isUnlimited: true }])
    })

    it('rejects inactive features and negative or missing finite limits', () => {
      expect(() =>
        validatePlanFeaturesAndLimits({
          features: [{ featureId: 'f-old', isEnabled: true }],
          limits: [],
          catalogFeatures,
        }),
      ).toThrow(ValidationError)

      expect(() =>
        validatePlanFeaturesAndLimits({
          features: [],
          limits: [{ featureId: 'f-lim', limitValue: null, isUnlimited: false }],
          catalogFeatures,
        }),
      ).toThrow(ValidationError)
    })
  })
})
