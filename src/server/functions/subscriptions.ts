import { createServerFn } from '@tanstack/react-start'
import { PERMISSIONS } from '@/lib/permissions'
import { requirePermission } from '@/server/middleware/rbac'
import {
  cancelSubscriptionHandler,
  changeSubscriptionPlanHandler,
  createSubscriptionHandler,
  getSubscriptionDetailHandler,
  listSubscriptionsHandler,
  pauseOrResumeSubscriptionHandler,
} from './subscriptions.server'

export const listSubscriptions = createServerFn({ method: 'GET' })
  .middleware([requirePermission(PERMISSIONS.SUBSCRIPTIONS_VIEW)])
  .validator((data: unknown) => data)
  .handler(async ({ data, context }) => listSubscriptionsHandler(context, data))

export const getSubscriptionDetail = createServerFn({ method: 'GET' })
  .middleware([requirePermission(PERMISSIONS.SUBSCRIPTIONS_VIEW)])
  .validator((data: unknown) => data)
  .handler(async ({ data, context }) => getSubscriptionDetailHandler(context, data))

export const createSubscription = createServerFn({ method: 'POST' })
  .middleware([requirePermission(PERMISSIONS.SUBSCRIPTIONS_MANAGE)])
  .validator((data: unknown) => data)
  .handler(async ({ data, context }) => createSubscriptionHandler(context, data))

export const changeSubscriptionPlan = createServerFn({ method: 'POST' })
  .middleware([requirePermission(PERMISSIONS.SUBSCRIPTIONS_MANAGE)])
  .validator((data: unknown) => data)
  .handler(async ({ data, context }) => changeSubscriptionPlanHandler(context, data))

export const pauseOrResumeSubscription = createServerFn({ method: 'POST' })
  .middleware([requirePermission(PERMISSIONS.SUBSCRIPTIONS_MANAGE)])
  .validator((data: unknown) => data)
  .handler(async ({ data, context }) => pauseOrResumeSubscriptionHandler(context, data))

export const cancelSubscription = createServerFn({ method: 'POST' })
  .middleware([requirePermission(PERMISSIONS.SUBSCRIPTIONS_MANAGE)])
  .validator((data: unknown) => data)
  .handler(async ({ data, context }) => cancelSubscriptionHandler(context, data))
