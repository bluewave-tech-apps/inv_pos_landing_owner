import { createServerFn } from '@tanstack/react-start'
import { PERMISSIONS } from '@/lib/permissions'
import { requirePermission } from '@/server/middleware/rbac'
import { getAnalyticsReportHandler, getDashboardMetricsHandler } from './analytics.server'

export const getDashboardMetrics = createServerFn({ method: 'GET' })
  .middleware([requirePermission(PERMISSIONS.DASHBOARD_VIEW)])
  .validator((data: unknown) => data)
  .handler(async ({ data, context }) => getDashboardMetricsHandler(context, data))

export const getAnalyticsReport = createServerFn({ method: 'GET' })
  .middleware([requirePermission(PERMISSIONS.REPORTS_VIEW)])
  .validator((data: unknown) => data)
  .handler(async ({ data, context }) => getAnalyticsReportHandler(context, data))
