import { createMiddleware } from '@tanstack/react-start'
import type { PermissionCode } from '@/lib/permissions'
import { createSupabaseAdminClient } from '@/server/supabase'
import type { PlatformRoleSummary, PlatformUserStatus, PlatformUserWithRoles } from '@/types/domain'
import { AuthenticationError, AuthorizationError } from './error'
import { requestContextMiddleware } from './request-context'

export interface AuthenticatedPlatformContext {
  authUser: {
    id: string
    email: string | null
  }
  platformUser: PlatformUserWithRoles
  roles: PlatformRoleSummary[]
  permissions: ReadonlySet<PermissionCode | string>
}

export const authMiddleware = createMiddleware({ type: 'function' })
  .middleware([requestContextMiddleware])
  .server(async ({ next, context }) => {
    const { data: userData, error: userError } = await context.supabase.auth.getUser()

    if (userError || !userData.user) {
      throw new AuthenticationError('Valid staff session is required.')
    }

    const admin = createSupabaseAdminClient()

    const { data: staffRow, error: staffError } = await admin
      .from('platform_users')
      .select(
        'id, auth_user_id, email, full_name, avatar_url, status, is_active, last_login_at, created_at',
      )
      .eq('auth_user_id', userData.user.id)
      .maybeSingle()

    if (staffError) {
      throw new AuthorizationError(
        'Unable to verify platform staff membership.',
        'STAFF_CHECK_FAILED',
      )
    }

    if (!staffRow || !staffRow.is_active || staffRow.status !== 'active') {
      throw new AuthorizationError(
        'Access restricted to active BlueWave platform staff.',
        'NOT_PLATFORM_STAFF',
      )
    }

    const { data: userRolesRows, error: rolesError } = await admin
      .from('platform_user_roles')
      .select('role_id, platform_roles(id, code, name, is_active)')
      .eq('platform_user_id', staffRow.id)

    if (rolesError) {
      throw new AuthorizationError('Unable to resolve platform staff roles.', 'ROLES_LOAD_FAILED')
    }

    const activeRoles: PlatformRoleSummary[] = []
    for (const row of userRolesRows ?? []) {
      const role = Array.isArray(row.platform_roles) ? row.platform_roles[0] : row.platform_roles
      if (role && role.is_active) {
        activeRoles.push({ id: role.id, code: role.code, name: role.name })
      }
    }

    if (activeRoles.length === 0) {
      throw new AuthorizationError(
        'Platform staff account has no active role assignments.',
        'NO_ACTIVE_PLATFORM_ROLES',
      )
    }

    const roleIds = activeRoles.map((r) => r.id)
    const { data: rolePermsRows, error: rolePermsError } = await admin
      .from('platform_role_permissions')
      .select('platform_permissions(code)')
      .in('role_id', roleIds)

    if (rolePermsError) {
      throw new AuthorizationError('Unable to resolve role permissions.', 'PERMS_LOAD_FAILED')
    }

    const effectivePermissions = new Set<string>()
    for (const row of rolePermsRows ?? []) {
      const perm = Array.isArray(row.platform_permissions)
        ? row.platform_permissions[0]
        : row.platform_permissions
      if (perm?.code) {
        effectivePermissions.add(perm.code)
      }
    }

    const { data: overrideRows, error: overrideError } = await admin
      .from('platform_user_permission_overrides')
      .select('effect, expires_at, platform_permissions(code)')
      .eq('platform_user_id', staffRow.id)

    if (overrideError) {
      throw new AuthorizationError(
        'Unable to resolve permission overrides.',
        'OVERRIDES_LOAD_FAILED',
      )
    }

    const nowMs = Date.now()
    for (const ov of overrideRows ?? []) {
      if (ov.expires_at && new Date(ov.expires_at).getTime() <= nowMs) {
        continue
      }
      const perm = Array.isArray(ov.platform_permissions)
        ? ov.platform_permissions[0]
        : ov.platform_permissions
      if (!perm?.code) continue
      if (ov.effect === 'allow') {
        effectivePermissions.add(perm.code)
      } else if (ov.effect === 'deny') {
        effectivePermissions.delete(perm.code)
      }
    }

    const platformUser: PlatformUserWithRoles = {
      id: staffRow.id,
      authUserId: staffRow.auth_user_id,
      email: staffRow.email,
      fullName: staffRow.full_name,
      avatarUrl: staffRow.avatar_url,
      status: staffRow.status as PlatformUserStatus,
      isActive: staffRow.is_active,
      lastLoginAt: staffRow.last_login_at,
      createdAt: staffRow.created_at,
      roles: activeRoles,
    }

    return next({
      context: {
        authUser: {
          id: userData.user.id,
          email: userData.user.email ?? null,
        },
        platformUser,
        roles: activeRoles,
        permissions: effectivePermissions,
      } satisfies AuthenticatedPlatformContext,
    })
  })
