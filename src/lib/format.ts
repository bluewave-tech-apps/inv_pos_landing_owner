import { format as formatDateFns, isValid, parseISO } from 'date-fns'
import { arEG, enUS } from 'date-fns/locale'
import { getIntlLocale } from '@/i18n/config'

function resolveIntlLocale(locale?: string): string {
  if (!locale || locale === 'en') return 'en-US'
  if (locale === 'ar' || locale.toLowerCase().startsWith('ar')) {
    return getIntlLocale('ar')
  }
  return locale
}

export function formatCurrency(
  amount: number | string | null | undefined,
  currencyCode = 'USD',
  locale = 'en-US',
): string {
  const numeric = typeof amount === 'string' ? Number.parseFloat(amount) : (amount ?? 0)
  const safeValue = Number.isFinite(numeric) ? numeric : 0
  const normalizedCurrency = currencyCode.trim().toUpperCase() || 'USD'
  const intlLocale = resolveIntlLocale(locale)

  try {
    return new Intl.NumberFormat(intlLocale, {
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
  const intlLocale = resolveIntlLocale(locale)
  return new Intl.NumberFormat(intlLocale, { maximumFractionDigits }).format(safeValue)
}

function toValidDate(input: Date | string | null | undefined): Date | null {
  if (!input) return null
  const date = input instanceof Date ? input : parseISO(input)
  return isValid(date) ? date : null
}

function resolveDateArgs(
  patternOrLocale?: string,
  localeArg?: string,
): { pattern: string | undefined; locale: string } {
  if (!patternOrLocale) {
    return { pattern: undefined, locale: localeArg ?? 'en' }
  }
  if (/^(en|ar)(-|_|$)/i.test(patternOrLocale.trim()) && !localeArg) {
    return { pattern: undefined, locale: patternOrLocale }
  }
  return { pattern: patternOrLocale, locale: localeArg ?? 'en' }
}

export function formatDate(
  input: Date | string | null | undefined,
  patternOrLocale?: string,
  localeArg?: string,
): string {
  const date = toValidDate(input)
  if (!date) return '—'
  const { pattern, locale } = resolveDateArgs(patternOrLocale, localeArg)
  const isArabic = locale.toLowerCase().startsWith('ar')
  const effectivePattern = pattern ?? (isArabic ? 'd MMMM yyyy' : 'MMM d, yyyy')
  return formatDateFns(date, effectivePattern, {
    locale: isArabic ? arEG : enUS,
  })
}

export function formatDateTime(
  input: Date | string | null | undefined,
  patternOrLocale?: string,
  localeArg?: string,
): string {
  const date = toValidDate(input)
  if (!date) return '—'
  const { pattern, locale } = resolveDateArgs(patternOrLocale, localeArg)
  const isArabic = locale.toLowerCase().startsWith('ar')
  const effectivePattern = pattern ?? (isArabic ? 'd MMMM yyyy HH:mm' : 'MMM d, yyyy HH:mm')
  return formatDateFns(date, effectivePattern, {
    locale: isArabic ? arEG : enUS,
  })
}
