import { createServerFn } from '@tanstack/react-start'
import { PERMISSIONS } from '@/lib/permissions'
import { requirePermission } from '@/server/middleware/rbac'
import {
  allocatePaymentToInvoicesHandler,
  getPaymentDetailHandler,
  listPaymentsHandler,
  recordManualPaymentHandler,
  refundPaymentHandler,
} from './payments.server'

export const listPayments = createServerFn({ method: 'GET' })
  .middleware([requirePermission(PERMISSIONS.PAYMENTS_VIEW)])
  .handler(async ({ context }) => listPaymentsHandler(context))

export const getPaymentDetail = createServerFn({ method: 'GET' })
  .middleware([requirePermission(PERMISSIONS.PAYMENTS_VIEW)])
  .validator((data: unknown) => data)
  .handler(async ({ data, context }) => getPaymentDetailHandler(context, data))

export const recordManualPayment = createServerFn({ method: 'POST' })
  .middleware([requirePermission(PERMISSIONS.PAYMENTS_RECORD)])
  .validator((data: unknown) => data)
  .handler(async ({ data, context }) => recordManualPaymentHandler(context, data))

export const allocatePaymentToInvoices = createServerFn({ method: 'POST' })
  .middleware([requirePermission(PERMISSIONS.PAYMENTS_RECONCILE)])
  .validator((data: unknown) => data)
  .handler(async ({ data, context }) => allocatePaymentToInvoicesHandler(context, data))

export const refundPayment = createServerFn({ method: 'POST' })
  .middleware([requirePermission(PERMISSIONS.PAYMENTS_REFUND)])
  .validator((data: unknown) => data)
  .handler(async ({ data, context }) => refundPaymentHandler(context, data))
