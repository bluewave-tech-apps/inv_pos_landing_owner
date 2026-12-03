import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'
import { normalizeLocale } from '@/i18n'
import { resolveServerLocale } from '@/i18n/locale.server'
import { rateLimitMiddleware } from '@/server/middleware/rate-limit'
import { requestContextMiddleware } from '@/server/middleware/request-context'
import {
  handleSubmitPublicInquiry,
  handleSubmitWorkspaceRegistration,
  loadWorkspaceFormCatalog,
} from './public-forms.server'

const formCatalogInputSchema = z
  .object({
    locale: z.string().min(2).max(10).optional(),
  })
  .optional()

export const getPublicRegistrationFormData = createServerFn({ method: 'GET' })
  .middleware([requestContextMiddleware])
  .validator(formCatalogInputSchema)
  .handler(async ({ data }) => {
    const locale = data?.locale ? normalizeLocale(data.locale) : await resolveServerLocale()
    return loadWorkspaceFormCatalog(locale)
  })

export const getWorkspaceFormCatalog = getPublicRegistrationFormData

export const submitWorkspaceRegistration = createServerFn({ method: 'POST' })
  .middleware([rateLimitMiddleware('registration')])
  .validator((data: unknown) => data)
  .handler(async ({ data, context }) => handleSubmitWorkspaceRegistration(data, context))

export const submitPublicInquiry = createServerFn({ method: 'POST' })
  .middleware([rateLimitMiddleware('inquiry')])
  .validator((data: unknown) => data)
  .handler(async ({ data, context }) => handleSubmitPublicInquiry(data, context))
