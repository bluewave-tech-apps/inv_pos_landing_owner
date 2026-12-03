import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import { useUiStore, type UiDirection, type UiLocale } from '@/stores/ui-store'
import {
  DEFAULT_LOCALE,
  LOCALE_COOKIE_MAX_AGE,
  LOCALE_COOKIE_NAME,
  getDirection,
  normalizeLocale,
} from './config'
import { setLocalePreference } from './server'
import { translate } from './translate'
import type { TranslateParams, TranslationKey } from './types'

export type TranslateFn = (key: TranslationKey, params?: TranslateParams) => string

export interface I18nContextValue {
  locale: UiLocale
  dir: UiDirection
  isRtl: boolean
  t: TranslateFn
  switchLocale: (nextLocale: UiLocale) => Promise<void>
}

const I18nContext = createContext<I18nContextValue | null>(null)

function syncDocumentAttributes(locale: UiLocale) {
  if (typeof document === 'undefined') return
  const dir = getDirection(locale)
  document.documentElement.lang = locale
  document.documentElement.dir = dir
}

function writeBrowserLocaleCookie(locale: UiLocale) {
  if (typeof document === 'undefined') return
  document.cookie = `${LOCALE_COOKIE_NAME}=${locale}; Path=/; Max-Age=${LOCALE_COOKIE_MAX_AGE}; SameSite=Lax`
}

export interface I18nProviderProps {
  initialLocale?: UiLocale
  onLocaleChanged?: (nextLocale: UiLocale) => void | Promise<void>
  children: ReactNode
}

export function I18nProvider({
  initialLocale = DEFAULT_LOCALE,
  onLocaleChanged,
  children,
}: I18nProviderProps) {
  const normalizedInitial = normalizeLocale(initialLocale)
  const [overrideLocale, setOverrideLocale] = useState<{
    base: UiLocale
    value: UiLocale
  } | null>(null)
  const locale: UiLocale =
    overrideLocale && overrideLocale.base === normalizedInitial
      ? overrideLocale.value
      : normalizedInitial
  const storeSetLocale = useUiStore((s) => s.setLocale)

  useEffect(() => {
    storeSetLocale(locale)
    syncDocumentAttributes(locale)
  }, [locale, storeSetLocale])

  const switchLocale = useCallback(
    async (nextLocale: UiLocale) => {
      const normalized = normalizeLocale(nextLocale)
      setOverrideLocale({ base: normalizedInitial, value: normalized })
      storeSetLocale(normalized)
      syncDocumentAttributes(normalized)
      writeBrowserLocaleCookie(normalized)

      await setLocalePreference({ data: { locale: normalized } }).catch(() => undefined)
      await onLocaleChanged?.(normalized)
    },
    [normalizedInitial, onLocaleChanged, storeSetLocale],
  )

  const t = useCallback<TranslateFn>(
    (key, params) => translate(locale, key, params),
    [locale],
  )

  const dir = getDirection(locale)

  const value = useMemo<I18nContextValue>(
    () => ({
      locale,
      dir,
      isRtl: dir === 'rtl',
      t,
      switchLocale,
    }),
    [dir, locale, switchLocale, t],
  )

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext)
  const storeLocale = useUiStore((s) => s.locale)
  const storeSetLocale = useUiStore((s) => s.setLocale)

  if (ctx) {
    return ctx
  }

  // Fallback for isolated unit tests rendered outside <I18nProvider>
  const dir = getDirection(storeLocale)
  return {
    locale: storeLocale,
    dir,
    isRtl: dir === 'rtl',
    t: (key, params) => translate(storeLocale, key, params),
    switchLocale: async (nextLocale) => {
      const normalized = normalizeLocale(nextLocale)
      storeSetLocale(normalized)
      syncDocumentAttributes(normalized)
      writeBrowserLocaleCookie(normalized)
    },
  }
}

export function useT(): TranslateFn {
  return useI18n().t
}

export function useLocale(): UiLocale {
  return useI18n().locale
}

export function useDirection(): UiDirection {
  return useI18n().dir
}
