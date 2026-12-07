import { createServerFn } from '@tanstack/react-start'
import { PERMISSIONS } from '@/lib/permissions'
import { requirePermission } from '@/server/middleware/rbac'
import {
  createDraftInvoiceHandler,
  finalizeInvoiceHandler,
  generateSubscriptionInvoiceHandler,
  getInvoiceDetailHandler,
  getTenantBillingPreviewHandler,
  issueCreditNoteHandler,
  listInvoicesHandler,
  voidInvoiceHandler,
} from './invoices.server'

export const listInvoices = createServerFn({ method: 'GET' })
  .middleware([requirePermission(PERMISSIONS.INVOICES_VIEW)])
  .validator((data: unknown) => data)
  .handler(async ({ data, context }) => listInvoicesHandler(context, data))

export const getInvoiceDetail = createServerFn({ method: 'GET' })
  .middleware([requirePermission(PERMISSIONS.INVOICES_VIEW)])
  .validator((data: unknown) => data)
  .handler(async ({ data, context }) => getInvoiceDetailHandler(context, data))

export const getTenantBillingPreview = createServerFn({ method: 'GET' })
  .middleware([requirePermission(PERMISSIONS.INVOICES_VIEW)])
  .validator((data: unknown) => data)
  .handler(async ({ data, context }) => getTenantBillingPreviewHandler(context, data))

export const createDraftInvoice = createServerFn({ method: 'POST' })
  .middleware([requirePermission(PERMISSIONS.INVOICES_CREATE)])
  .validator((data: unknown) => data)
  .handler(async ({ data, context }) => createDraftInvoiceHandler(context, data))

export const generateSubscriptionInvoice = createServerFn({ method: 'POST' })
  .middleware([requirePermission(PERMISSIONS.INVOICES_CREATE)])
  .validator((data: unknown) => data)
  .handler(async ({ data, context }) => generateSubscriptionInvoiceHandler(context, data))

export const finalizeInvoice = createServerFn({ method: 'POST' })
  .middleware([requirePermission(PERMISSIONS.INVOICES_FINALIZE)])
  .validator((data: unknown) => data)
  .handler(async ({ data, context }) => finalizeInvoiceHandler(context, data))

export const voidInvoice = createServerFn({ method: 'POST' })
  .middleware([requirePermission(PERMISSIONS.INVOICES_VOID)])
  .validator((data: unknown) => data)
  .handler(async ({ data, context }) => voidInvoiceHandler(context, data))

export const issueCreditNote = createServerFn({ method: 'POST' })
  .middleware([requirePermission(PERMISSIONS.CREDIT_NOTES_ISSUE)])
  .validator((data: unknown) => data)
  .handler(async ({ data, context }) => issueCreditNoteHandler(context, data))
