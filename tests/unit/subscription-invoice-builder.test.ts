import { describe, expect, it } from 'vitest'
import { calculateInvoiceAmounts } from '@/server/billing/invoice-calculator'
import { buildSubscriptionInvoiceLines } from '@/server/billing/subscription-invoice-builder'

describe('subscription-invoice-builder unit tests', () => {
  it('builds itemized subscription, addon, usage, and extra lines and computes invoice totals', () => {
    const lines = buildSubscriptionInvoiceLines({
      planId: 'plan-1',
      planCode: 'growth',
      planName: 'Growth Suite',
      planVersionId: 'pv-2',
      planVersionNumber: 2,
      billingIntervalCode: 'monthly',
      currencyCode: 'USD',
      baseUnitAmount: 299,
      periodStart: '2026-12-01T00:00:00.000Z',
      periodEnd: '2027-01-01T00:00:00.000Z',
      includedProducts: [
        { id: 'p-1', code: 'inventory', name: 'Inventory' },
        { id: 'p-2', code: 'pos', name: 'POS' },
      ],
      includeAddons: true,
      addons: [
        {
          addonId: 'ad-1',
          addonCode: 'extra_branches',
          addonName: 'Extra Branch Pack',
          quantity: 2,
          unitAmount: 25,
        },
      ],
      includeUnbilledUsage: true,
      unbilledOverages: [
        {
          usageOverageId: 'ov-1',
          metricCode: 'shipments',
          metricName: 'Built-In Shipments',
          overageQuantity: 100,
          unitPrice: 0.5,
          totalAmount: 50,
        },
      ],
      extraLines: [
        {
          lineType: 'one_time',
          description: 'Onboarding Setup',
          quantity: 1,
          unitAmount: 100,
        },
      ],
    })

    expect(lines).toHaveLength(4)
    expect(lines[0]?.lineType).toBe('subscription')
    expect(lines[0]?.description).toContain('Growth Suite (v2)')
    expect(lines[0]?.periodStart).toBe('2026-12-01T00:00:00.000Z')
    expect(lines[0]?.metadata).toMatchObject({
      planCode: 'growth',
      planVersionNumber: 2,
    })

    const totals = calculateInvoiceAmounts({
      lines,
      coupon: { discountType: 'percent', discountValue: 10 },
      taxRate: { taxName: 'VAT', ratePercent: 14 },
      taxExempt: false,
    })

    // Subtotal = 299 + (2*25) + (100*0.5) + 100 = 499
    // Discount = 49.9 -> Taxable = 449.1
    // Tax = 449.1 * 0.14 = 62.874 -> Total = 511.974
    expect(totals.subtotalAmount).toBe(499)
    expect(totals.discountAmount).toBe(49.9)
    expect(totals.taxAmount).toBe(62.874)
    expect(totals.totalAmount).toBe(511.974)
  })
})
