import { createServerFn } from '@tanstack/react-start'
import { PERMISSIONS } from '@/lib/permissions'
import { requirePermission } from '@/server/middleware/rbac'
import { listInquiriesHandler, updateInquiryStatusHandler } from './inquiries.server'

export const listInquiries = createServerFn({ method: 'GET' })
  .middleware([requirePermission(PERMISSIONS.INQUIRIES_VIEW)])
  .handler(async ({ context }) => listInquiriesHandler(context))

export const updateInquiryStatus = createServerFn({ method: 'POST' })
  .middleware([requirePermission(PERMISSIONS.INQUIRIES_MANAGE)])
  .validator((data: unknown) => data)
  .handler(async ({ data, context }) => updateInquiryStatusHandler(context, data))
