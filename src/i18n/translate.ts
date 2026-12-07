import type { UiLocale } from '@/stores/ui-store'
import { MESSAGES_BY_LOCALE } from './messages'
import type { Messages, TranslateParams, TranslationKey } from './types'

function getNestedValue(obj: unknown, path: string): string | undefined {
  let current: unknown = obj
  for (const segment of path.split('.')) {
    if (!current || typeof current !== 'object') return undefined
    current = (current as Record<string, unknown>)[segment]
  }
  return typeof current === 'string' ? current : undefined
}

export function interpolate(template: string, params?: TranslateParams): string {
  if (!params) return template
  return template.replace(/\{\{(\w+)\}\}/g, (_match, key: string) => {
    const val = params[key]
    return val === null || val === undefined ? '' : String(val)
  })
}

export function translate(locale: UiLocale, key: TranslationKey, params?: TranslateParams): string {
  const dict = MESSAGES_BY_LOCALE[locale] ?? MESSAGES_BY_LOCALE.en
  const raw = getNestedValue(dict, key) ?? getNestedValue(MESSAGES_BY_LOCALE.en, key) ?? key
  return interpolate(raw, params)
}

export interface PluralForms {
  zero?: string
  one: string
  two?: string
  few?: string
  many?: string
  other: string
}

export function pluralize(locale: UiLocale, count: number, forms: PluralForms): string {
  const rules = new Intl.PluralRules(locale === 'ar' ? 'ar-EG' : 'en-US')
  const category = rules.select(count)
  const template =
    (category === 'zero' ? forms.zero : undefined) ??
    (category === 'one' ? forms.one : undefined) ??
    (category === 'two' ? forms.two : undefined) ??
    (category === 'few' ? forms.few : undefined) ??
    (category === 'many' ? forms.many : undefined) ??
    forms.other
  return interpolate(template, { count })
}

export function translateStatus(locale: UiLocale, status: string, explicitLabel?: string): string {
  if (explicitLabel) return explicitLabel
  const normalized = status.trim().toLowerCase()
  const statuses = (MESSAGES_BY_LOCALE[locale] ?? MESSAGES_BY_LOCALE.en).common.statuses as Record<
    string,
    string
  >
  const enStatuses = MESSAGES_BY_LOCALE.en.common.statuses as Record<string, string>
  if (statuses[normalized]) return statuses[normalized]
  if (enStatuses[normalized]) return enStatuses[normalized]
  return normalized
    .split('_')
    .map((part) => (part ? part.charAt(0).toUpperCase() + part.slice(1) : ''))
    .join(' ')
}

export function resolveLocalizedText(
  locale: UiLocale,
  baseText: string,
  translations: unknown,
  fieldKey: string,
): string {
  if (locale === 'en') return baseText
  if (!translations || typeof translations !== 'object' || Array.isArray(translations)) {
    return baseText
  }
  const byLocale = (translations as Record<string, unknown>)[locale]
  if (!byLocale || typeof byLocale !== 'object' || Array.isArray(byLocale)) {
    return baseText
  }
  const candidate = (byLocale as Record<string, unknown>)[fieldKey]
  return typeof candidate === 'string' && candidate.trim().length > 0 ? candidate : baseText
}

export function resolveLocalizedStringArray(
  locale: UiLocale,
  baseItems: string[],
  translations: unknown,
  fieldKey: string,
): string[] {
  if (locale === 'en') return baseItems
  if (!translations || typeof translations !== 'object' || Array.isArray(translations)) {
    return baseItems
  }
  const byLocale = (translations as Record<string, unknown>)[locale]
  if (!byLocale || typeof byLocale !== 'object' || Array.isArray(byLocale)) {
    return baseItems
  }
  const candidate = (byLocale as Record<string, unknown>)[fieldKey]
  if (!Array.isArray(candidate)) return baseItems
  const filtered = candidate.filter(
    (item): item is string => typeof item === 'string' && item.trim().length > 0,
  )
  return filtered.length > 0 ? filtered : baseItems
}

export function getCatalogMessages(locale: UiLocale): Messages['catalog'] {
  return (MESSAGES_BY_LOCALE[locale] ?? MESSAGES_BY_LOCALE.en).catalog
}

export function translateInterval(locale: UiLocale, code: string, fallbackName?: string): string {
  const key = code.trim().toLowerCase()
  const dict = (MESSAGES_BY_LOCALE[locale] ?? MESSAGES_BY_LOCALE.en).common.intervals as Record<
    string,
    string
  >
  return dict[key] ?? fallbackName ?? code
}

export function translateModuleName(
  locale: UiLocale,
  codeOrName: string,
  fallback: string = codeOrName,
): string {
  const dict = getCatalogMessages(locale).platformModules as Record<string, string>
  if (dict[codeOrName]) return dict[codeOrName]
  const enMods = MESSAGES_BY_LOCALE.en.catalog.platformModules as Record<string, string>
  const matchedKey = Object.keys(enMods).find(
    (k) => enMods[k]?.toLowerCase() === codeOrName.trim().toLowerCase(),
  )
  return matchedKey ? (dict[matchedKey] ?? fallback) : fallback
}

export function translateScreenTitle(locale: UiLocale, code: string, fallback: string): string {
  const dict = getCatalogMessages(locale).platformScreens as Record<string, string>
  return dict[code] ?? fallback
}

export function translateRoleName(locale: UiLocale, code: string, fallback: string): string {
  const dict = getCatalogMessages(locale).platformRoles as Record<
    string,
    { name: string; description: string }
  >
  return dict[code]?.name ?? fallback
}

export function translateRoleDescription(
  locale: UiLocale,
  code: string,
  fallback: string | null,
): string | null {
  const dict = getCatalogMessages(locale).platformRoles as Record<
    string,
    { name: string; description: string }
  >
  return dict[code]?.description ?? fallback
}

export function translateCategoryName(locale: UiLocale, code: string, fallback: string): string {
  const dict = getCatalogMessages(locale).productCategories as Record<string, string>
  return dict[code] ?? fallback
}

export function translateProductField(
  locale: UiLocale,
  code: string,
  field: 'name' | 'shortDescription' | 'detailedDescription' | 'versionNotes',
  fallback: string,
): string {
  const dict = getCatalogMessages(locale).products as Record<
    string,
    Record<'name' | 'shortDescription' | 'detailedDescription' | 'versionNotes', string>
  >
  return dict[code]?.[field] ?? fallback
}

export function translateProductModuleField(
  locale: UiLocale,
  code: string,
  field: 'name' | 'description',
  fallback: string,
): string {
  const dict = getCatalogMessages(locale).productModules as Record<
    string,
    Record<'name' | 'description', string>
  >
  return dict[code]?.[field] ?? fallback
}

export function translatePlanField(
  locale: UiLocale,
  code: string,
  field: 'name' | 'description',
  fallback: string,
): string {
  const dict = getCatalogMessages(locale).plans as Record<
    string,
    Record<'name' | 'description', string>
  >
  return dict[code]?.[field] ?? fallback
}

export function translateFeatureField(
  locale: UiLocale,
  code: string,
  field: 'name' | 'unit',
  fallback: string,
): string {
  const dict = getCatalogMessages(locale).features as Record<
    string,
    Record<'name' | 'unit', string>
  >
  const val = dict[code]?.[field]
  return val !== undefined && val.length > 0 ? val : fallback
}

export function translateAddonField(
  locale: UiLocale,
  code: string,
  field: 'name' | 'description',
  fallback: string,
): string {
  const dict = getCatalogMessages(locale).planAddons as Record<
    string,
    Record<'name' | 'description', string>
  >
  return dict[code]?.[field] ?? fallback
}

export function translateActivityField(
  locale: UiLocale,
  code: string,
  field: 'name' | 'description',
  fallback: string,
): string {
  const dict = getCatalogMessages(locale).businessActivities as Record<
    string,
    Record<'name' | 'description', string>
  >
  return dict[code]?.[field] ?? fallback
}

export function translateCountryName(locale: UiLocale, iso2: string, fallback: string): string {
  const dict = getCatalogMessages(locale).countries as Record<string, string>
  return dict[iso2.trim().toUpperCase()] ?? fallback
}

export function translateCurrencyName(locale: UiLocale, code: string, fallback: string): string {
  const dict = getCatalogMessages(locale).currencies as Record<string, string>
  return dict[code.trim().toUpperCase()] ?? fallback
}

export function translateUsageMetricField(
  locale: UiLocale,
  code: string,
  field: 'name' | 'unit',
  fallback: string,
): string {
  const dict = getCatalogMessages(locale).usageMetrics as Record<
    string,
    Record<'name' | 'unit', string>
  >
  return dict[code]?.[field] ?? fallback
}

export function translateSupportCategory(
  locale: UiLocale,
  codeOrName: string,
  fallback: string = codeOrName,
): string {
  const dict = getCatalogMessages(locale).supportCategories as Record<string, string>
  if (dict[codeOrName]) return dict[codeOrName]
  const enCats = MESSAGES_BY_LOCALE.en.catalog.supportCategories as Record<string, string>
  const matchedKey = Object.keys(enCats).find(
    (k) => enCats[k]?.toLowerCase() === codeOrName.trim().toLowerCase(),
  )
  return matchedKey ? (dict[matchedKey] ?? fallback) : fallback
}

export function translateSupportPriority(
  locale: UiLocale,
  code: string,
  fallback: string = code,
): string {
  const dict = getCatalogMessages(locale).supportPriorities as Record<string, string>
  return dict[code.toLowerCase()] ?? dict[code] ?? fallback
}

export function translateInquiryType(locale: UiLocale, code: string, fallback?: string): string {
  const dict = getCatalogMessages(locale).inquiryTypes as Record<string, string>
  return dict[code] ?? fallback ?? code
}

export function translatePaymentProvider(
  locale: UiLocale,
  code: string,
  fallback: string = code,
): string {
  const dict = getCatalogMessages(locale).paymentProviders as Record<string, string>
  return dict[code] ?? fallback
}

export function translatePaymentMethod(
  locale: UiLocale,
  code: string,
  fallback: string = code,
): string {
  const dict = getCatalogMessages(locale).paymentMethods as Record<string, string>
  return dict[code] ?? fallback
}
