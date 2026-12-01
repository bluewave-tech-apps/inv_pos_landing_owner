import { createServerFn } from '@tanstack/react-start'
import { PERMISSIONS } from '@/lib/permissions'
import { authMiddleware } from '@/server/middleware/auth'
import { requirePermission } from '@/server/middleware/rbac'
import {
  getPlatformSettingsHandler,
  inviteOrUpdatePlatformUserHandler,
  listAuditLogsHandler,
  listPlatformUsersHandler,
  listRolesAndPermissionsHandler,
  setUserPermissionOverrideHandler,
  updatePlatformSettingsHandler,
  updateRolePermissionsHandler,
} from './rbac.server'

export const listPlatformUsers = createServerFn({ method: 'GET' })
  .middleware([requirePermission(PERMISSIONS.PLATFORM_USERS_VIEW)])
  .handler(async ({ context }) => listPlatformUsersHandler(context))

export const inviteOrUpdatePlatformUser = createServerFn({ method: 'POST' })
  .middleware([requirePermission(PERMISSIONS.PLATFORM_USERS_MANAGE)])
  .validator((data: unknown) => data)
  .handler(async ({ data, context }) => inviteOrUpdatePlatformUserHandler(context, data))

export const listRolesAndPermissions = createServerFn({ method: 'GET' })
  .middleware([authMiddleware])
  .handler(async ({ context }) => listRolesAndPermissionsHandler(context))

export const updateRolePermissions = createServerFn({ method: 'POST' })
  .middleware([requirePermission(PERMISSIONS.ROLES_MANAGE)])
  .validator((data: unknown) => data)
  .handler(async ({ data, context }) => updateRolePermissionsHandler(context, data))

export const setUserPermissionOverride = createServerFn({ method: 'POST' })
  .middleware([requirePermission(PERMISSIONS.PERMISSIONS_OVERRIDE)])
  .validator((data: unknown) => data)
  .handler(async ({ data, context }) => setUserPermissionOverrideHandler(context, data))

export const getPlatformSettings = createServerFn({ method: 'GET' })
  .middleware([requirePermission(PERMISSIONS.SETTINGS_VIEW)])
  .handler(async ({ context }) => getPlatformSettingsHandler(context))

export const updatePlatformSettings = createServerFn({ method: 'POST' })
  .middleware([requirePermission(PERMISSIONS.SETTINGS_UPDATE)])
  .validator((data: unknown) => data)
  .handler(async ({ data, context }) => updatePlatformSettingsHandler(context, data))

export const listAuditLogs = createServerFn({ method: 'GET' })
  .middleware([requirePermission(PERMISSIONS.AUDIT_VIEW)])
  .validator((data: unknown) => data)
  .handler(async ({ data, context }) => listAuditLogsHandler(context, data))
