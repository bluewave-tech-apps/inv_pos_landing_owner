import { format as formatDateFns, isValid, parseISO } from 'date-fns'

export function formatCurrency(
  amount: number | string | null | undefined,
  currencyCode = 'USD',
  locale = 'en-US',
): string {
  const numeric = typeof amount === 'string' ? Number.parseFloat(amount) : (amount ?? 0)
  const safeValue = Number.isFinite(numeric) ? numeric : 0
  const normalizedCurrency = currencyCode.trim().toUpperCase() || 'USD'

  try {
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency: normalizedCurrency,
      minimumFractionDigits: normalizedCurrency === 'JPY' ? 0 : 2,
      maximumFractionDigits:
        normalizedCurrency === 'KWD' ? 3 : normalizedCurrency === 'JPY' ? 0 : 2,
    }).format(safeValue)
  } catch {
    return `${normalizedCurrency} ${safeValue.toFixed(2)}`
  }
}

export function formatNumber(
  value: number | string | null | undefined,
  locale = 'en-US',
  maximumFractionDigits = 2,
): string {
  const numeric = typeof value === 'string' ? Number.parseFloat(value) : (value ?? 0)
  const safeValue = Number.isFinite(numeric) ? numeric : 0
  return new Intl.NumberFormat(locale, { maximumFractionDigits }).format(safeValue)
}

function toValidDate(input: Date | string | null | undefined): Date | null {
  if (!input) return null
  const date = input instanceof Date ? input : parseISO(input)
  return isValid(date) ? date : null
}

export function formatDate(
  input: Date | string | null | undefined,
  pattern = 'MMM d, yyyy',
): string {
  const date = toValidDate(input)
  if (!date) return '—'
  return formatDateFns(date, pattern)
}

export function formatDateTime(
  input: Date | string | null | undefined,
  pattern = 'MMM d, yyyy HH:mm',
): string {
  const date = toValidDate(input)
  if (!date) return '—'
  return formatDateFns(date, pattern)
}
