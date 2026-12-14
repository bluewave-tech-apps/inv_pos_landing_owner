import * as startServer from '@tanstack/react-start/server'
import type { UiLocale } from '@/stores/ui-store'
import {
  DEFAULT_LOCALE,
  isSupportedLocale,
  LOCALE_COOKIE_MAX_AGE,
  LOCALE_COOKIE_NAME,
  normalizeLocale,
} from './config'

export async function resolveServerLocale(): Promise<UiLocale> {
  if (typeof window !== 'undefined') {
    return DEFAULT_LOCALE
  }

  try {
    let queryLang: string | null = null
    if (typeof startServer.getRequestUrl === 'function') {
      const url = startServer.getRequestUrl()
      queryLang = url.searchParams.get('lang')
    }

    if (queryLang && (queryLang.toLowerCase() === 'ar' || queryLang.toLowerCase() === 'en')) {
      const normalized = normalizeLocale(queryLang)
      if (typeof startServer.setCookie === 'function') {
        startServer.setCookie(LOCALE_COOKIE_NAME, normalized, {
          path: '/',
          sameSite: 'lax',
          httpOnly: false,
          secure: process.env.NODE_ENV === 'production',
          maxAge: LOCALE_COOKIE_MAX_AGE,
        })
      }
      return normalized
    }

    if (typeof startServer.getCookie === 'function') {
      const cookieVal = startServer.getCookie(LOCALE_COOKIE_NAME)
      if (isSupportedLocale(cookieVal)) {
        return cookieVal
      }
    }
  } catch {
    // Outside an active TanStack Start request event (e.g., unit tests)
  }

  return DEFAULT_LOCALE
}

export function setServerLocaleCookie(locale: UiLocale): void {
  startServer.setCookie(LOCALE_COOKIE_NAME, locale, {
    path: '/',
    sameSite: 'lax',
    httpOnly: false,
    secure: process.env.NODE_ENV === 'production',
    maxAge: LOCALE_COOKIE_MAX_AGE,
  })
}
