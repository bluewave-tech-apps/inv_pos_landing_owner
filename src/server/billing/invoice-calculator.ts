export interface InvoiceLineDraftInput {
  lineType:
    | 'subscription'
    | 'addon'
    | 'usage'
    | 'one_time'
    | 'discount'
    | 'proration'
    | 'adjustment'
  description: string
  quantity: number
  unitAmount: number
  discountAmount?: number
  periodStart?: string | null
  periodEnd?: string | null
  metadata?: Record<string, unknown>
}

export interface InvoiceCouponInput {
  discountType: 'percent' | 'fixed_amount'
  discountValue: number
}

export interface InvoiceTaxRateInput {
  taxRateId?: string | null
  taxName: string
  ratePercent: number
  isInclusive?: boolean
}

export interface ComputedInvoiceTotals {
  subtotalAmount: number
  discountAmount: number
  taxableAmount: number
  taxAmount: number
  totalAmount: number
  lines: Array<
    InvoiceLineDraftInput & {
      discountAmount: number
      taxAmount: number
      lineTotal: number
    }
  >
  taxes: Array<{
    taxRateId: string | null
    taxName: string
    ratePercent: number
    taxableAmount: number
    taxAmount: number
  }>
}

export function round4(value: number): number {
  return Math.round((value + Number.EPSILON) * 10000) / 10000
}

export function computeProrationAmount(params: {
  oldPeriodAmount: number
  newPeriodAmount: number
  periodStart: Date
  periodEnd: Date
  effectiveAt: Date
}): number {
  const totalMs = params.periodEnd.getTime() - params.periodStart.getTime()
  if (totalMs <= 0) return 0
  const remainingMs = Math.max(
    0,
    Math.min(totalMs, params.periodEnd.getTime() - params.effectiveAt.getTime()),
  )
  const ratio = remainingMs / totalMs
  const unusedOldCredit = params.oldPeriodAmount * ratio
  const remainingNewCharge = params.newPeriodAmount * ratio
  return round4(remainingNewCharge - unusedOldCredit)
}

export function calculateInvoiceAmounts(params: {
  lines: InvoiceLineDraftInput[]
  coupon?: InvoiceCouponInput | null
  taxRate?: InvoiceTaxRateInput | null
  taxExempt?: boolean
}): ComputedInvoiceTotals {
  let subtotal = 0
  let lineDiscountSum = 0

  const normalizedLines = params.lines.map((line) => {
    const gross = round4(line.quantity * line.unitAmount)
    const lineDisc = round4(Math.max(0, line.discountAmount ?? 0))
    if (line.lineType === 'discount' || gross < 0) {
      lineDiscountSum = round4(lineDiscountSum + Math.abs(gross))
      return {
        ...line,
        discountAmount: lineDisc,
        taxAmount: 0,
        lineTotal: gross,
      }
    }
    subtotal = round4(subtotal + gross)
    lineDiscountSum = round4(lineDiscountSum + lineDisc)
    return {
      ...line,
      discountAmount: lineDisc,
      taxAmount: 0,
      lineTotal: round4(Math.max(0, gross - lineDisc)),
    }
  })

  const afterLineDiscounts = Math.max(0, round4(subtotal - lineDiscountSum))
  let couponDiscount = 0
  if (params.coupon && afterLineDiscounts > 0) {
    if (params.coupon.discountType === 'percent') {
      couponDiscount = round4((afterLineDiscounts * params.coupon.discountValue) / 100)
    } else {
      couponDiscount = round4(Math.min(afterLineDiscounts, params.coupon.discountValue))
    }
  }

  const totalDiscount = round4(lineDiscountSum + couponDiscount)
  const taxableBase = Math.max(0, round4(subtotal - totalDiscount))

  let taxAmount = 0
  const taxes: ComputedInvoiceTotals['taxes'] = []

  if (!params.taxExempt && params.taxRate && params.taxRate.ratePercent > 0 && taxableBase > 0) {
    const rate = params.taxRate.ratePercent
    if (params.taxRate.isInclusive) {
      taxAmount = round4(taxableBase - taxableBase / (1 + rate / 100))
    } else {
      taxAmount = round4((taxableBase * rate) / 100)
    }

    taxes.push({
      taxRateId: params.taxRate.taxRateId ?? null,
      taxName: params.taxRate.taxName,
      ratePercent: rate,
      taxableAmount: taxableBase,
      taxAmount,
    })
  }

  const totalAmount =
    params.taxRate?.isInclusive && !params.taxExempt ? taxableBase : round4(taxableBase + taxAmount)

  return {
    subtotalAmount: subtotal,
    discountAmount: totalDiscount,
    taxableAmount: taxableBase,
    taxAmount,
    totalAmount,
    lines: normalizedLines,
    taxes,
  }
}
