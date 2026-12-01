import { createServerFn } from '@tanstack/react-start'
import { rateLimitMiddleware } from '@/server/middleware/rate-limit'
import { requestContextMiddleware } from '@/server/middleware/request-context'
import {
  handleSubmitPublicInquiry,
  handleSubmitWorkspaceRegistration,
  loadWorkspaceFormCatalog,
} from './public-forms.server'

export const getPublicRegistrationFormData = createServerFn({ method: 'GET' })
  .middleware([requestContextMiddleware])
  .handler(async () => loadWorkspaceFormCatalog())

export const getWorkspaceFormCatalog = getPublicRegistrationFormData

export const submitWorkspaceRegistration = createServerFn({ method: 'POST' })
  .middleware([rateLimitMiddleware('registration')])
  .validator((data: unknown) => data)
  .handler(async ({ data, context }) => handleSubmitWorkspaceRegistration(data, context))

export const submitPublicInquiry = createServerFn({ method: 'POST' })
  .middleware([rateLimitMiddleware('inquiry')])
  .validator((data: unknown) => data)
  .handler(async ({ data, context }) => handleSubmitPublicInquiry(data, context))
