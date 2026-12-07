import { createServerFn } from '@tanstack/react-start'
import { PERMISSIONS } from '@/lib/permissions'
import { requirePermission } from '@/server/middleware/rbac'
import {
  createPlanHandler,
  createPlanVersionHandler,
  getPlanDetailAdminHandler,
  listFeaturesHandler,
  listPlanAddonsAdminHandler,
  listPlansAdminHandler,
  updateDraftPlanVersionHandler,
  updatePlanMetadataHandler,
  upsertFeatureHandler,
  upsertPlanAddonHandler,
} from './plans.server'

export const listFeatures = createServerFn({ method: 'GET' })
  .middleware([requirePermission(PERMISSIONS.FEATURES_VIEW)])
  .handler(async ({ context }) => listFeaturesHandler(context))

export const upsertFeature = createServerFn({ method: 'POST' })
  .middleware([requirePermission(PERMISSIONS.FEATURES_MANAGE)])
  .validator((data: unknown) => data)
  .handler(async ({ data, context }) => upsertFeatureHandler(context, data))

export const listPlansAdmin = createServerFn({ method: 'GET' })
  .middleware([requirePermission(PERMISSIONS.PLANS_VIEW)])
  .handler(async ({ context }) => listPlansAdminHandler(context))

export const getPlanDetailAdmin = createServerFn({ method: 'GET' })
  .middleware([requirePermission(PERMISSIONS.PLANS_VIEW)])
  .validator((data: unknown) => data)
  .handler(async ({ data, context }) => getPlanDetailAdminHandler(context, data))

export const createPlan = createServerFn({ method: 'POST' })
  .middleware([requirePermission(PERMISSIONS.PLANS_CREATE)])
  .validator((data: unknown) => data)
  .handler(async ({ data, context }) => createPlanHandler(context, data))

export const updatePlanMetadata = createServerFn({ method: 'POST' })
  .middleware([requirePermission(PERMISSIONS.PLANS_UPDATE)])
  .validator((data: unknown) => data)
  .handler(async ({ data, context }) => updatePlanMetadataHandler(context, data))

export const updateDraftPlanVersion = createServerFn({ method: 'POST' })
  .middleware([requirePermission(PERMISSIONS.PLANS_UPDATE)])
  .validator((data: unknown) => data)
  .handler(async ({ data, context }) => updateDraftPlanVersionHandler(context, data))

export const createPlanVersion = createServerFn({ method: 'POST' })
  .middleware([requirePermission(PERMISSIONS.PLANS_UPDATE)])
  .validator((data: unknown) => data)
  .handler(async ({ data, context }) => createPlanVersionHandler(context, data))

export const listPlanAddonsAdmin = createServerFn({ method: 'GET' })
  .middleware([requirePermission(PERMISSIONS.PLANS_VIEW)])
  .handler(async ({ context }) => listPlanAddonsAdminHandler(context))

export const upsertPlanAddon = createServerFn({ method: 'POST' })
  .middleware([requirePermission(PERMISSIONS.PLANS_UPDATE)])
  .validator((data: unknown) => data)
  .handler(async ({ data, context }) => upsertPlanAddonHandler(context, data))
