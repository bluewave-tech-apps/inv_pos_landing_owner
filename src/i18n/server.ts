import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'
import type { UiDirection, UiLocale } from '@/stores/ui-store'
import { getDirection } from './config'
import { resolveServerLocale, setServerLocaleCookie } from './locale.server'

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
    setServerLocaleCookie(data.locale)
    return {
      locale: data.locale,
      dir: getDirection(data.locale),
    }
  })
