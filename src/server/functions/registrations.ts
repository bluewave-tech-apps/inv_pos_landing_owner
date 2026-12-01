import { createServerFn } from '@tanstack/react-start'
import { PERMISSIONS } from '@/lib/permissions'
import { authMiddleware } from '@/server/middleware/auth'
import { requirePermission } from '@/server/middleware/rbac'
import {
  approveRegistrationRequestHandler,
  getRegistrationDetailHandler,
  listRegistrationRequestsHandler,
  markRegistrationUnderReviewHandler,
  rejectRegistrationRequestHandler,
} from './registrations.server'

export const listRegistrationRequests = createServerFn({ method: 'GET' })
  .middleware([requirePermission(PERMISSIONS.REGISTRATIONS_VIEW)])
  .validator((data: unknown) => data)
  .handler(async ({ data, context }) => listRegistrationRequestsHandler(context, data))

export const getRegistrationDetail = createServerFn({ method: 'GET' })
  .middleware([requirePermission(PERMISSIONS.REGISTRATIONS_VIEW)])
  .validator((data: unknown) => data)
  .handler(async ({ data, context }) => getRegistrationDetailHandler(context, data))

export const markRegistrationUnderReview = createServerFn({ method: 'POST' })
  .middleware([authMiddleware])
  .validator((data: unknown) => data)
  .handler(async ({ data, context }) => markRegistrationUnderReviewHandler(context, data))

export const approveRegistrationRequest = createServerFn({ method: 'POST' })
  .middleware([requirePermission(PERMISSIONS.REGISTRATIONS_APPROVE)])
  .validator((data: unknown) => data)
  .handler(async ({ data, context }) => approveRegistrationRequestHandler(context, data))

export const rejectRegistrationRequest = createServerFn({ method: 'POST' })
  .middleware([requirePermission(PERMISSIONS.REGISTRATIONS_REJECT)])
  .validator((data: unknown) => data)
  .handler(async ({ data, context }) => rejectRegistrationRequestHandler(context, data))
