import { createServerFn } from '@tanstack/react-start'
import { PERMISSIONS } from '@/lib/permissions'
import { authMiddleware } from '@/server/middleware/auth'
import { requirePermission } from '@/server/middleware/rbac'
import {
  changeTenantStatusHandler,
  createTenantHandler,
  getTenantDetailHandler,
  listTenantsHandler,
  manageBusinessActivitiesHandler,
  provisionTenantWorkspaceHandler,
  requestTenantDeletionOrExportHandler,
  togglePublicReferenceHandler,
  updateOnboardingStepHandler,
  updateTenantDeploymentHandler,
  updateTenantProfileHandler,
  upsertTenantContactHandler,
  upsertTenantDomainHandler,
} from './tenants.server'

export const listTenants = createServerFn({ method: 'GET' })
  .middleware([requirePermission(PERMISSIONS.TENANTS_VIEW)])
  .validator((data: unknown) => data)
  .handler(async ({ data, context }) => listTenantsHandler(context, data))

export const getTenantDetail = createServerFn({ method: 'GET' })
  .middleware([requirePermission(PERMISSIONS.TENANTS_VIEW)])
  .validator((data: unknown) => data)
  .handler(async ({ data, context }) => getTenantDetailHandler(context, data))

export const createTenant = createServerFn({ method: 'POST' })
  .middleware([requirePermission(PERMISSIONS.TENANTS_CREATE)])
  .validator((data: unknown) => data)
  .handler(async ({ data, context }) => createTenantHandler(context, data))

export const updateTenantProfile = createServerFn({ method: 'POST' })
  .middleware([requirePermission(PERMISSIONS.TENANTS_UPDATE)])
  .validator((data: unknown) => data)
  .handler(async ({ data, context }) => updateTenantProfileHandler(context, data))

export const changeTenantStatus = createServerFn({ method: 'POST' })
  .middleware([authMiddleware])
  .validator((data: unknown) => data)
  .handler(async ({ data, context }) => changeTenantStatusHandler(context, data))

export const manageBusinessActivities = createServerFn({ method: 'POST' })
  .middleware([requirePermission(PERMISSIONS.TENANTS_UPDATE)])
  .validator((data: unknown) => data)
  .handler(async ({ data, context }) => manageBusinessActivitiesHandler(context, data))

export const upsertTenantDomain = createServerFn({ method: 'POST' })
  .middleware([requirePermission(PERMISSIONS.TENANTS_UPDATE)])
  .validator((data: unknown) => data)
  .handler(async ({ data, context }) => upsertTenantDomainHandler(context, data))

export const upsertTenantContact = createServerFn({ method: 'POST' })
  .middleware([requirePermission(PERMISSIONS.TENANTS_UPDATE)])
  .validator((data: unknown) => data)
  .handler(async ({ data, context }) => upsertTenantContactHandler(context, data))

export const updateOnboardingStep = createServerFn({ method: 'POST' })
  .middleware([requirePermission(PERMISSIONS.TENANTS_UPDATE)])
  .validator((data: unknown) => data)
  .handler(async ({ data, context }) => updateOnboardingStepHandler(context, data))

export const updateTenantDeployment = createServerFn({ method: 'POST' })
  .middleware([requirePermission(PERMISSIONS.TENANTS_UPDATE)])
  .validator((data: unknown) => data)
  .handler(async ({ data, context }) => updateTenantDeploymentHandler(context, data))

export const provisionTenantWorkspace = createServerFn({ method: 'POST' })
  .middleware([requirePermission(PERMISSIONS.TENANTS_UPDATE)])
  .validator((data: unknown) => data)
  .handler(async ({ data, context }) => provisionTenantWorkspaceHandler(context, data))

export const togglePublicReference = createServerFn({ method: 'POST' })
  .middleware([requirePermission(PERMISSIONS.TENANTS_UPDATE)])
  .validator((data: unknown) => data)
  .handler(async ({ data, context }) => togglePublicReferenceHandler(context, data))

export const requestTenantDeletionOrExport = createServerFn({ method: 'POST' })
  .middleware([authMiddleware])
  .validator((data: unknown) => data)
  .handler(async ({ data, context }) => requestTenantDeletionOrExportHandler(context, data))
