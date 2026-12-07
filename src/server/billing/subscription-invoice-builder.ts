import type { InvoiceLineDraftInput } from './invoice-calculator'

export interface SubscriptionInvoiceAddonItem {
  addonId: string
  addonCode: string
  addonName: string
  quantity: number
  unitAmount: number
}

export interface SubscriptionInvoiceUsageOverageItem {
  usageOverageId: string
  metricCode: string
  metricName: string
  overageQuantity: number
  unitPrice: number
  totalAmount: number
}

export interface BuildSubscriptionInvoiceLinesInput {
  planId: string
  planCode: string
  planName: string
  planVersionId: string
  planVersionNumber: number
  billingIntervalCode: string
  currencyCode: string
  baseUnitAmount: number
  periodStart: string
  periodEnd: string
  includedProducts: Array<{ id: string; code: string; name: string }>
  includeAddons?: boolean
  addons?: SubscriptionInvoiceAddonItem[]
  includeUnbilledUsage?: boolean
  unbilledOverages?: SubscriptionInvoiceUsageOverageItem[]
  extraLines?: InvoiceLineDraftInput[]
}

function formatShortIsoDate(iso: string): string {
  const parsed = new Date(iso)
  if (Number.isNaN(parsed.getTime())) return iso.slice(0, 10)
  return parsed.toISOString().slice(0, 10)
}

export function buildSubscriptionInvoiceLines(
  input: BuildSubscriptionInvoiceLinesInput,
): InvoiceLineDraftInput[] {
  const startLabel = formatShortIsoDate(input.periodStart)
  const endLabel = formatShortIsoDate(input.periodEnd)

  const lines: InvoiceLineDraftInput[] = [
    {
      lineType: 'subscription',
      description: `${input.planName} (v${input.planVersionNumber}) — ${input.billingIntervalCode} (${startLabel} – ${endLabel})`,
      quantity: 1,
      unitAmount: Math.max(0, Number(input.baseUnitAmount) || 0),
      periodStart: input.periodStart,
      periodEnd: input.periodEnd,
      metadata: {
        planId: input.planId,
        planCode: input.planCode,
        planName: input.planName,
        planVersionId: input.planVersionId,
        planVersionNumber: input.planVersionNumber,
        billingIntervalCode: input.billingIntervalCode,
        includedProducts: input.includedProducts.map((p) => ({
          id: p.id,
          code: p.code,
          name: p.name,
        })),
      },
    },
  ]

  if (input.includeAddons !== false && input.addons) {
    for (const addon of input.addons) {
      if (addon.quantity <= 0 || addon.unitAmount < 0) continue
      lines.push({
        lineType: 'addon',
        description: `${addon.addonName} (${startLabel} – ${endLabel})`,
        quantity: addon.quantity,
        unitAmount: addon.unitAmount,
        periodStart: input.periodStart,
        periodEnd: input.periodEnd,
        metadata: {
          addonId: addon.addonId,
          addonCode: addon.addonCode,
        },
      })
    }
  }

  if (input.includeUnbilledUsage && input.unbilledOverages) {
    for (const ov of input.unbilledOverages) {
      if (ov.overageQuantity <= 0 || ov.unitPrice < 0) continue
      lines.push({
        lineType: 'usage',
        description: `Usage Overage: ${ov.metricName}`,
        quantity: ov.overageQuantity,
        unitAmount: ov.unitPrice,
        periodStart: input.periodStart,
        periodEnd: input.periodEnd,
        metadata: {
          usageOverageId: ov.usageOverageId,
          metricCode: ov.metricCode,
        },
      })
    }
  }

  if (input.extraLines && input.extraLines.length > 0) {
    for (const extra of input.extraLines) {
      lines.push({
        ...extra,
        periodStart: extra.periodStart ?? input.periodStart,
        periodEnd: extra.periodEnd ?? input.periodEnd,
      })
    }
  }

  return lines
}
