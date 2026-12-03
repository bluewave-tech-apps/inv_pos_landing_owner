import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'
import {
  DEFAULT_LOCALE,
  LOCALE_COOKIE_MAX_AGE,
  LOCALE_COOKIE_NAME,
  getDirection,
  isSupportedLocale,
  normalizeLocale,
} from './config'
import type { UiDirection, UiLocale } from '@/stores/ui-store'

export async function resolveServerLocale(): Promise<UiLocale> {
  if (typeof window !== 'undefined') {
    return DEFAULT_LOCALE
  }

  try {
    const startServer = await import('@tanstack/react-start/server')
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

export const getRequestLocale = createServerFn({ method: 'GET' }).handler(
  async (): Promise<{ locale: UiLocale; dir: UiDirection }> => {
    const locale = await resolveServerLocale()
    return {
      locale,
      dir: getDirection(locale),
    }
  },
)

const setLocaleSchema = z.object({
  locale: z.enum(['en', 'ar']),
})

export const setLocalePreference = createServerFn({ method: 'POST' })
  .validator(setLocaleSchema)
  .handler(async ({ data }): Promise<{ locale: UiLocale; dir: UiDirection }> => {
    const startServer = await import('@tanstack/react-start/server')
    startServer.setCookie(LOCALE_COOKIE_NAME, data.locale, {
      path: '/',
      sameSite: 'lax',
      httpOnly: false,
      maxAge: LOCALE_COOKIE_MAX_AGE,
    })
    return {
      locale: data.locale,
      dir: getDirection(data.locale),
    }
  })
