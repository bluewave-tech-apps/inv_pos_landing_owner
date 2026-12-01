import { createServerFn } from '@tanstack/react-start'
import { PERMISSIONS } from '@/lib/permissions'
import { requirePermission } from '@/server/middleware/rbac'
import {
  generateOverageInvoiceHandler,
  getTenantUsageSummaryHandler,
  grantUsagePackageHandler,
  listUsageSummaryHandler,
  listUsageTransactionsHandler,
  upsertTenantUsageLimitHandler,
  upsertUsagePricingRuleHandler,
} from './usage.server'

export const listUsageSummary = createServerFn({ method: 'GET' })
  .middleware([requirePermission(PERMISSIONS.USAGE_VIEW)])
  .handler(async ({ context }) => listUsageSummaryHandler(context))

export const listUsageTransactions = createServerFn({ method: 'GET' })
  .middleware([requirePermission(PERMISSIONS.USAGE_VIEW)])
  .validator((data: unknown) => data)
  .handler(async ({ data, context }) => listUsageTransactionsHandler(context, data))

export const getTenantUsageSummary = createServerFn({ method: 'GET' })
  .middleware([requirePermission(PERMISSIONS.USAGE_VIEW)])
  .validator((data: unknown) => data)
  .handler(async ({ data, context }) => getTenantUsageSummaryHandler(context, data))

export const upsertUsagePricingRule = createServerFn({ method: 'POST' })
  .middleware([requirePermission(PERMISSIONS.USAGE_MANAGE)])
  .validator((data: unknown) => data)
  .handler(async ({ data, context }) => upsertUsagePricingRuleHandler(context, data))

export const grantUsagePackage = createServerFn({ method: 'POST' })
  .middleware([requirePermission(PERMISSIONS.USAGE_ADJUST)])
  .validator((data: unknown) => data)
  .handler(async ({ data, context }) => grantUsagePackageHandler(context, data))

export const upsertTenantUsageLimit = createServerFn({ method: 'POST' })
  .middleware([requirePermission(PERMISSIONS.USAGE_MANAGE)])
  .validator((data: unknown) => data)
  .handler(async ({ data, context }) => upsertTenantUsageLimitHandler(context, data))

export const generateOverageInvoice = createServerFn({ method: 'POST' })
  .middleware([requirePermission(PERMISSIONS.INVOICES_CREATE)])
  .validator((data: unknown) => data)
  .handler(async ({ data, context }) => generateOverageInvoiceHandler(context, data))
