import { createServerFn } from '@tanstack/react-start'
import { PERMISSIONS } from '@/lib/permissions'
import { requirePermission } from '@/server/middleware/rbac'
import {
  listMyNotificationsHandler,
  markNotificationReadHandler,
  upsertNotificationTemplateHandler,
} from './notifications.server'

export const listMyNotifications = createServerFn({ method: 'GET' })
  .middleware([requirePermission(PERMISSIONS.NOTIFICATIONS_VIEW)])
  .handler(async ({ context }) => listMyNotificationsHandler(context))

export const markNotificationRead = createServerFn({ method: 'POST' })
  .middleware([requirePermission(PERMISSIONS.NOTIFICATIONS_VIEW)])
  .validator((data: unknown) => data)
  .handler(async ({ data, context }) => markNotificationReadHandler(context, data))

export const upsertNotificationTemplate = createServerFn({ method: 'POST' })
  .middleware([requirePermission(PERMISSIONS.NOTIFICATIONS_MANAGE)])
  .validator((data: unknown) => data)
  .handler(async ({ data, context }) => upsertNotificationTemplateHandler(context, data))
