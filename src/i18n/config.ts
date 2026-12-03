import type { UiDirection, UiLocale } from '@/stores/ui-store'

export type { UiDirection, UiLocale }

export const SUPPORTED_LOCALES = ['en', 'ar'] as const
export const DEFAULT_LOCALE: UiLocale = 'en'
export const LOCALE_COOKIE_NAME = 'bw_locale'
export const LOCALE_COOKIE_MAX_AGE = 60 * 60 * 24 * 365 // 1 year

export function isSupportedLocale(value: string | null | undefined): value is UiLocale {
  return value === 'en' || value === 'ar'
}

export function normalizeLocale(value: string | null | undefined): UiLocale {
  if (!value) return DEFAULT_LOCALE
  const lower = value.trim().toLowerCase()
  if (lower === 'ar' || lower.startsWith('ar-') || lower.startsWith('ar_')) {
    return 'ar'
  }
  return 'en'
}

export function getDirection(locale: UiLocale): UiDirection {
  return locale === 'ar' ? 'rtl' : 'ltr'
}

export function getIntlLocale(locale: UiLocale | string | null | undefined): string {
  const normalized = typeof locale === 'string' && locale.trim().toLowerCase().startsWith('ar')
    ? 'ar'
    : 'en'
  // Always use Western digits (0-9) in Arabic for crisp tabular-nums B2B SaaS alignment
  return normalized === 'ar' ? 'ar-EG-u-nu-latn' : 'en-US'
}
