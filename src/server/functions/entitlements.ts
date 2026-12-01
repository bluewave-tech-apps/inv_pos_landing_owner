import { createServerFn } from '@tanstack/react-start'
import { PERMISSIONS } from '@/lib/permissions'
import { authMiddleware } from '@/server/middleware/auth'
import { requirePermission } from '@/server/middleware/rbac'
import {
  getTenantEntitlementsHandler,
  grantEntitlementOverrideHandler,
  listEntitlementHistoryHandler,
  revokeEntitlementOverrideHandler,
} from './entitlements.server'

export const getTenantEntitlements = createServerFn({ method: 'GET' })
  .middleware([authMiddleware])
  .validator((data: unknown) => data)
  .handler(async ({ data, context }) => getTenantEntitlementsHandler(context, data))

export const grantEntitlementOverride = createServerFn({ method: 'POST' })
  .middleware([requirePermission(PERMISSIONS.FEATURES_OVERRIDE)])
  .validator((data: unknown) => data)
  .handler(async ({ data, context }) => grantEntitlementOverrideHandler(context, data))

export const revokeEntitlementOverride = createServerFn({ method: 'POST' })
  .middleware([requirePermission(PERMISSIONS.FEATURES_OVERRIDE)])
  .validator((data: unknown) => data)
  .handler(async ({ data, context }) => revokeEntitlementOverrideHandler(context, data))

export const listEntitlementHistory = createServerFn({ method: 'GET' })
  .middleware([authMiddleware])
  .validator((data: unknown) => data)
  .handler(async ({ data, context }) => listEntitlementHistoryHandler(context, data))
