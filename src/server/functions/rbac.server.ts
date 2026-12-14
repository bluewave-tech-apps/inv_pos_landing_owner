import { z } from 'zod'
import { PERMISSIONS } from '@/lib/permissions'
import { escapeSqlLikePattern } from '@/lib/url-safety'
import { safeWriteAuditLog, writeAuditLog } from '@/server/audit'
import { getServerEnv } from '@/server/env'
import type { AuthenticatedPlatformContext } from '@/server/middleware/auth'
import {
  AppError,
  AuthorizationError,
  ConflictError,
  NotFoundError,
  ValidationError,
} from '@/server/middleware/error'
import { createSupabaseAdminClient } from '@/server/supabase'
import type {
  Json,
  PaginatedResult,
  PlatformSettingsDTO,
  PlatformUserStatus,
  PlatformUserWithRoles,
} from '@/types/domain'
import { requireStaffPermission } from './auth.server'

export type StaffActionContext = AuthenticatedPlatformContext & {
  ipAddress?: string | null
  userAgent?: string | null
  correlationId?: string | null
}

export const inviteOrUpdatePlatformUserSchema = z.object({
  platformUserId: z.string().uuid().optional().nullable(),
  email: z.string().trim().toLowerCase().email('Please provide a valid staff email.'),
  fullName: z.string().trim().min(2, 'Full name is required.').max(120),
  status: z.enum(['invited', 'active', 'suspended', 'deactivated']).default('active'),
  isActive: z.boolean().default(true),
  roleIds: z.array(z.string().uuid()).min(1, 'Assign at least one role.'),
  temporaryPassword: z.string().min(8).max(128).optional(),
})

export const updateRolePermissionsSchema = z.object({
  roleId: z.string().uuid(),
  permissionIds: z.array(z.string().uuid()),
})

export const setUserPermissionOverrideSchema = z.object({
  platformUserId: z.string().uuid(),
  permissionId: z.string().uuid(),
  effect: z.enum(['allow', 'deny', 'remove']),
  reason: z.string().trim().min(2, 'Provide an audit reason for the override.').max(400),
  expiresAt: z.string().datetime().nullable().optional(),
})

export const updatePlatformSettingsSchema = z.object({
  platformName: z.string().trim().min(2).max(140),
  defaultCurrencyCode: z.string().trim().length(3).toUpperCase(),
  defaultTimezone: z.string().trim().min(2).max(80),
  defaultLocale: z.string().trim().min(2).max(10),
  supportedLocales: z.array(z.string().trim().min(2).max(10)).min(1),
  defaultTrialDays: z.number().int().min(0).max(365),
  gracePeriodDays: z.number().int().min(0).max(90),
  paymentRetryMaxAttempts: z.number().int().min(0).max(20),
  paymentRetryIntervalHours: z.number().int().min(1).max(720),
  cancellationPolicy: z.enum(['end_of_period', 'immediate', 'configurable']),
  defaultInvoiceDueDays: z.number().int().min(0).max(180),
  invoiceNumberPrefix: z
    .string()
    .trim()
    .regex(
      /^[A-Z0-9_-]{2,24}$/,
      'Invoice prefix must be 2-24 uppercase alphanumeric, _ or - characters.',
    ),
  supportEmail: z.string().trim().email(),
  supportPhone: z.string().trim().max(40).nullable().optional(),
  emailFromName: z.string().trim().min(2).max(120),
  emailFromAddress: z.string().trim().email(),
  usageOveragePolicy: z.enum(['bill_overage', 'block', 'notify_only']),
})

export const listAuditLogsQuerySchema = z
  .object({
    moduleCode: z.string().trim().max(64).optional(),
    action: z.string().trim().max(100).optional(),
    entityType: z.string().trim().max(64).optional(),
    actorPlatformUserId: z.string().uuid().optional(),
    search: z.string().trim().max(100).optional(),
    page: z.number().int().min(1).default(1),
    pageSize: z.number().int().min(1).max(100).default(25),
  })
  .default({ page: 1, pageSize: 25 })

export interface PlatformUserListItem extends PlatformUserWithRoles {
  createdAt: string
  overridesCount: number
}

export interface RolesAndPermissionsData {
  roles: Array<{
    id: string
    code: string
    name: string
    description: string | null
    isSystem: boolean
    isActive: boolean
    permissionIds: string[]
  }>
  permissions: Array<{
    id: string
    code: string
    action: string
    description: string | null
    moduleCode: string
    moduleName: string
  }>
  overrides: Array<{
    id: string
    platformUserId: string
    userEmail: string
    userFullName: string
    permissionId: string
    permissionCode: string
    effect: 'allow' | 'deny'
    reason: string
    expiresAt: string | null
    createdAt: string
  }>
}

export interface AuditLogListItem {
  id: string
  actorPlatformUserId: string | null
  actorRoleCode: string | null
  action: string
  moduleCode: string
  entityType: string
  entityId: string | null
  ipAddress: string | null
  correlationId: string | null
  beforeData: Json | null
  afterData: Json | null
  metadata: Json | null
  createdAt: string
}

export async function listPlatformUsersHandler(ctx: StaffActionContext): Promise<{
  users: PlatformUserListItem[]
  availableRoles: Array<{ id: string; code: string; name: string }>
}> {
  requireStaffPermission(ctx, PERMISSIONS.PLATFORM_USERS_VIEW)
  const admin = createSupabaseAdminClient()

  const [usersRes, userRolesRes, rolesRes, overridesRes] = await Promise.all([
    admin
      .from('platform_users')
      .select(
        'id, auth_user_id, email, full_name, avatar_url, status, is_active, last_login_at, created_at',
      )
      .order('created_at', { ascending: false }),
    admin
      .from('platform_user_roles')
      .select('platform_user_id, role_id, platform_roles(id, code, name, is_active)'),
    admin
      .from('platform_roles')
      .select('id, code, name')
      .eq('is_active', true)
      .order('name', { ascending: true }),
    admin.from('platform_user_permission_overrides').select('platform_user_id'),
  ])

  if (usersRes.error || userRolesRes.error || rolesRes.error || overridesRes.error) {
    throw new AppError('Failed to load platform staff directory.', { statusCode: 500 })
  }

  const rolesByUser = new Map<string, Array<{ id: string; code: string; name: string }>>()
  for (const row of userRolesRes.data ?? []) {
    const role = Array.isArray(row.platform_roles) ? row.platform_roles[0] : row.platform_roles
    if (!role) continue
    const list = rolesByUser.get(row.platform_user_id) ?? []
    list.push({ id: role.id, code: role.code, name: role.name })
    rolesByUser.set(row.platform_user_id, list)
  }

  const overrideCounts = new Map<string, number>()
  for (const row of overridesRes.data ?? []) {
    overrideCounts.set(row.platform_user_id, (overrideCounts.get(row.platform_user_id) ?? 0) + 1)
  }

  return {
    users: (usersRes.data ?? []).map((u) => ({
      id: u.id,
      authUserId: u.auth_user_id,
      email: u.email,
      fullName: u.full_name,
      avatarUrl: u.avatar_url,
      status: u.status as PlatformUserStatus,
      isActive: u.is_active,
      lastLoginAt: u.last_login_at,
      createdAt: u.created_at,
      roles: rolesByUser.get(u.id) ?? [],
      overridesCount: overrideCounts.get(u.id) ?? 0,
    })),
    availableRoles: rolesRes.data ?? [],
  }
}

const CRITICAL_SYS_ADMIN_PERMISSIONS = [
  'roles.manage',
  'platform_users.manage',
  'permissions.override',
  'audit.view',
  'settings.update',
  'registrations.approve',
] as const

function isCallerSysAdmin(ctx: StaffActionContext): boolean {
  return ctx.roles.some((r) => r.code === 'sys_admin')
}

async function getUserRoleCodes(
  admin: ReturnType<typeof createSupabaseAdminClient>,
  platformUserId: string,
): Promise<string[]> {
  const { data } = await admin
    .from('platform_user_roles')
    .select('platform_roles!inner(code)')
    .eq('platform_user_id', platformUserId)

  return (data ?? []).map((row) => {
    const role = Array.isArray(row.platform_roles) ? row.platform_roles[0] : row.platform_roles
    return role?.code ?? ''
  })
}

export async function inviteOrUpdatePlatformUserHandler(
  ctx: StaffActionContext,
  rawInput: unknown,
): Promise<PlatformUserWithRoles> {
  requireStaffPermission(ctx, PERMISSIONS.PLATFORM_USERS_MANAGE)
  const parsed = inviteOrUpdatePlatformUserSchema.safeParse(rawInput)
  if (!parsed.success) {
    throw new ValidationError('Invalid platform staff input.', parsed.error.flatten())
  }

  const input = parsed.data
  const admin = createSupabaseAdminClient()
  const callerIsSysAdmin = isCallerSysAdmin(ctx)

  if (input.platformUserId && input.platformUserId === ctx.platformUser.id) {
    throw new AuthorizationError(
      'You cannot modify your own roles or account status.',
      'SELF_PRIVILEGE_MODIFICATION_FORBIDDEN',
    )
  }

  const uniqueRoleIds = [...new Set(input.roleIds)]
  const { data: targetRoles, error: rolesErr } = await admin
    .from('platform_roles')
    .select('id, code, name')
    .in('id', uniqueRoleIds)
    .eq('is_active', true)

  if (rolesErr || !targetRoles || targetRoles.length !== uniqueRoleIds.length) {
    throw new ValidationError('One or more selected roles are invalid or inactive.')
  }

  const sysAdminRole = targetRoles.find((r) => r.code === 'sys_admin')
  if (sysAdminRole && !callerIsSysAdmin) {
    throw new AuthorizationError(
      'Only an active sys_admin may assign the sys_admin role.',
      'PRIVILEGE_ESCALATION_FORBIDDEN',
    )
  }

  if (!callerIsSysAdmin) {
    const { data: rolePerms } = await admin
      .from('platform_role_permissions')
      .select('role_id, platform_permissions!inner(code)')
      .in('role_id', uniqueRoleIds)

    for (const rp of rolePerms ?? []) {
      const perm = Array.isArray(rp.platform_permissions)
        ? rp.platform_permissions[0]
        : rp.platform_permissions
      if (perm?.code && !ctx.permissions.has(perm.code)) {
        throw new AuthorizationError(
          `Cannot assign role containing permission '${perm.code}' that you do not hold.`,
          'PRIVILEGE_ESCALATION_FORBIDDEN',
        )
      }
    }
  }

  if (input.platformUserId) {
    const { data: existingUser, error: existingErr } = await admin
      .from('platform_users')
      .select('id, auth_user_id, email, full_name, avatar_url, status, is_active, last_login_at')
      .eq('id', input.platformUserId)
      .maybeSingle()

    if (existingErr || !existingUser) {
      throw new NotFoundError('Platform staff account not found.')
    }

    const existingRoleCodes = await getUserRoleCodes(admin, existingUser.id)
    if (existingRoleCodes.includes('sys_admin') && !callerIsSysAdmin) {
      throw new AuthorizationError(
        'Only an active sys_admin may modify a sys_admin account.',
        'PRIVILEGE_ESCALATION_FORBIDDEN',
      )
    }

    // Prevent removing sys_admin or deactivating the last active sys_admin
    const { data: sysAdminRoleRow } = await admin
      .from('platform_roles')
      .select('id')
      .eq('code', 'sys_admin')
      .maybeSingle()

    if (sysAdminRoleRow) {
      const { data: activeSysAdmins } = await admin
        .from('platform_user_roles')
        .select('platform_user_id, platform_users!inner(is_active, status)')
        .eq('role_id', sysAdminRoleRow.id)
        .eq('platform_users.is_active', true)
        .eq('platform_users.status', 'active')

      const activeSysAdminIds = (activeSysAdmins ?? []).map((row) => row.platform_user_id)
      const isCurrentlyActiveSysAdmin = activeSysAdminIds.includes(existingUser.id)
      const remainsActiveSysAdmin = Boolean(
        sysAdminRole && input.isActive && input.status === 'active',
      )

      if (isCurrentlyActiveSysAdmin && !remainsActiveSysAdmin && activeSysAdminIds.length <= 1) {
        throw new ConflictError(
          'Cannot deactivate or remove sys_admin role from the last active system administrator.',
          'LAST_SYS_ADMIN_PROTECTED',
        )
      }
    }

    const { data: updatedRow, error: updateErr } = await admin
      .from('platform_users')
      .update({
        full_name: input.fullName,
        status: input.status,
        is_active: input.isActive,
      })
      .eq('id', existingUser.id)
      .select('id, auth_user_id, email, full_name, avatar_url, status, is_active, last_login_at')
      .single()

    if (updateErr || !updatedRow) {
      throw new AppError('Failed to update platform user.', { statusCode: 500 })
    }

    const { error: roleDeleteErr } = await admin
      .from('platform_user_roles')
      .delete()
      .eq('platform_user_id', existingUser.id)
    if (roleDeleteErr) {
      throw new AppError('Failed to update platform user role assignments.', { statusCode: 500 })
    }

    const { error: roleAssignErr } = await admin.from('platform_user_roles').insert(
      targetRoles.map((r) => ({
        platform_user_id: existingUser.id,
        role_id: r.id,
        assigned_by: ctx.platformUser.id,
      })),
    )
    if (roleAssignErr) {
      throw new AppError('Failed to update platform user role assignments.', { statusCode: 500 })
    }

    // Revoke / restore Supabase Auth session validity when staff status changes
    const shouldBan =
      !input.isActive || input.status === 'suspended' || input.status === 'deactivated'
    const wasBanned =
      !existingUser.is_active ||
      existingUser.status === 'suspended' ||
      existingUser.status === 'deactivated'
    if (shouldBan !== wasBanned) {
      await admin.auth.admin
        .updateUserById(existingUser.auth_user_id, {
          ban_duration: shouldBan ? '876000h' : 'none',
        })
        .catch(() => {})
    }

    await safeWriteAuditLog({
      actorPlatformUserId: ctx.platformUser.id,
      actorRoleCode: ctx.roles[0]?.code ?? null,
      action: 'platform_user.updated',
      moduleCode: 'rbac',
      entityType: 'platform_user',
      entityId: existingUser.id,
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      correlationId: ctx.correlationId,
      beforeData: {
        fullName: existingUser.full_name,
        status: existingUser.status,
        isActive: existingUser.is_active,
      },
      afterData: {
        fullName: updatedRow.full_name,
        status: updatedRow.status,
        isActive: updatedRow.is_active,
        roles: targetRoles.map((r) => r.code),
      },
    })

    return {
      id: updatedRow.id,
      authUserId: updatedRow.auth_user_id,
      email: updatedRow.email,
      fullName: updatedRow.full_name,
      avatarUrl: updatedRow.avatar_url,
      status: updatedRow.status as PlatformUserStatus,
      isActive: updatedRow.is_active,
      lastLoginAt: updatedRow.last_login_at,
      roles: targetRoles,
    }
  }

  // Create new staff account via Supabase Auth admin API (or link existing auth user if invited)
  const { data: existingByEmail } = await admin
    .from('platform_users')
    .select('id')
    .eq('email', input.email)
    .maybeSingle()

  if (existingByEmail) {
    throw new ConflictError(`A platform staff record already exists for ${input.email}.`)
  }

  let authUserId: string
  let effectiveStatus: PlatformUserStatus = input.status
  if (input.temporaryPassword) {
    const { data: createdAuth, error: authErr } = await admin.auth.admin.createUser({
      email: input.email,
      password: input.temporaryPassword,
      email_confirm: true,
      user_metadata: { full_name: input.fullName },
    })
    if (authErr || !createdAuth.user) {
      throw new ValidationError(authErr?.message ?? 'Unable to create Supabase auth user.')
    }
    authUserId = createdAuth.user.id
  } else {
    const env = getServerEnv()
    const redirectTo = `${env.APP_URL.replace(/\/+$/, '')}/auth/callback?type=invite&next=/auth/reset-password`
    const { data: invitedAuth, error: inviteErr } = await admin.auth.admin.inviteUserByEmail(
      input.email,
      {
        redirectTo,
        data: { full_name: input.fullName },
      },
    )
    if (inviteErr || !invitedAuth.user) {
      throw new ValidationError(inviteErr?.message ?? 'Unable to invite staff user via email.')
    }
    authUserId = invitedAuth.user.id
    effectiveStatus = 'invited'
  }

  const { data: newStaff, error: insertErr } = await admin
    .from('platform_users')
    .insert({
      auth_user_id: authUserId,
      email: input.email,
      full_name: input.fullName,
      status: effectiveStatus,
      is_active: input.isActive,
    })
    .select('id, auth_user_id, email, full_name, avatar_url, status, is_active, last_login_at')
    .single()

  if (insertErr || !newStaff) {
    await admin.auth.admin.deleteUser(authUserId).catch(() => {})
    throw new AppError('Failed to create platform staff profile.', { statusCode: 500 })
  }

  const { error: assignErr } = await admin.from('platform_user_roles').insert(
    targetRoles.map((r) => ({
      platform_user_id: newStaff.id,
      role_id: r.id,
      assigned_by: ctx.platformUser.id,
    })),
  )

  if (assignErr) {
    await admin.from('platform_users').delete().eq('id', newStaff.id)
    await admin.auth.admin.deleteUser(authUserId).catch(() => {})
    throw new AppError('Failed to assign roles to new platform staff.', { statusCode: 500 })
  }

  await safeWriteAuditLog({
    actorPlatformUserId: ctx.platformUser.id,
    actorRoleCode: ctx.roles[0]?.code ?? null,
    action: 'platform_user.created',
    moduleCode: 'rbac',
    entityType: 'platform_user',
    entityId: newStaff.id,
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
    correlationId: ctx.correlationId,
    afterData: {
      email: newStaff.email,
      fullName: newStaff.full_name,
      status: newStaff.status,
      roles: targetRoles.map((r) => r.code),
    },
  })

  return {
    id: newStaff.id,
    authUserId: newStaff.auth_user_id,
    email: newStaff.email,
    fullName: newStaff.full_name,
    avatarUrl: newStaff.avatar_url,
    status: newStaff.status as PlatformUserStatus,
    isActive: newStaff.is_active,
    lastLoginAt: newStaff.last_login_at,
    roles: targetRoles,
  }
}

export async function listRolesAndPermissionsHandler(
  ctx: StaffActionContext,
): Promise<RolesAndPermissionsData> {
  if (
    !ctx.permissions.has(PERMISSIONS.ROLES_VIEW) &&
    !ctx.permissions.has(PERMISSIONS.PERMISSIONS_VIEW)
  ) {
    throw new AuthorizationError(
      'Permission roles.view or permissions.view is required.',
      'PERMISSION_DENIED',
    )
  }

  const admin = createSupabaseAdminClient()
  const canViewOverrides = ctx.permissions.has(PERMISSIONS.PERMISSIONS_OVERRIDE)

  const [rolesRes, permsRes, rolePermsRes, overridesRes] = await Promise.all([
    admin
      .from('platform_roles')
      .select('id, code, name, description, is_system, is_active')
      .order('name', { ascending: true }),
    admin
      .from('platform_permissions')
      .select('id, code, action, description, platform_modules(code, name)')
      .order('code', { ascending: true }),
    admin.from('platform_role_permissions').select('role_id, permission_id'),
    canViewOverrides
      ? admin
          .from('platform_user_permission_overrides')
          .select(
            'id, platform_user_id, permission_id, effect, reason, expires_at, created_at, platform_users!platform_user_permission_overrides_platform_user_id_fkey(email, full_name), platform_permissions(code)',
          )
          .order('created_at', { ascending: false })
      : Promise.resolve({ data: [], error: null }),
  ])

  if (rolesRes.error || permsRes.error || rolePermsRes.error || overridesRes.error) {
    throw new AppError('Failed to load RBAC matrix.', { statusCode: 500 })
  }

  const permsByRole = new Map<string, string[]>()
  for (const row of rolePermsRes.data ?? []) {
    const list = permsByRole.get(row.role_id) ?? []
    list.push(row.permission_id)
    permsByRole.set(row.role_id, list)
  }

  return {
    roles: (rolesRes.data ?? []).map((r) => ({
      id: r.id,
      code: r.code,
      name: r.name,
      description: r.description,
      isSystem: r.is_system,
      isActive: r.is_active,
      permissionIds: permsByRole.get(r.id) ?? [],
    })),
    permissions: (permsRes.data ?? []).map((p) => {
      const mod = Array.isArray(p.platform_modules) ? p.platform_modules[0] : p.platform_modules
      return {
        id: p.id,
        code: p.code,
        action: p.action,
        description: p.description,
        moduleCode: mod?.code ?? 'general',
        moduleName: mod?.name ?? 'General',
      }
    }),
    overrides: (overridesRes.data ?? []).map((ov) => {
      const user = Array.isArray(ov.platform_users) ? ov.platform_users[0] : ov.platform_users
      const perm = Array.isArray(ov.platform_permissions)
        ? ov.platform_permissions[0]
        : ov.platform_permissions
      return {
        id: ov.id,
        platformUserId: ov.platform_user_id,
        userEmail: user?.email ?? '',
        userFullName: user?.full_name ?? '',
        permissionId: ov.permission_id,
        permissionCode: perm?.code ?? '',
        effect: ov.effect as 'allow' | 'deny',
        reason: ov.reason,
        expiresAt: ov.expires_at,
        createdAt: ov.created_at,
      }
    }),
  }
}

export async function updateRolePermissionsHandler(
  ctx: StaffActionContext,
  rawInput: unknown,
): Promise<{ roleId: string; permissionCount: number }> {
  requireStaffPermission(ctx, PERMISSIONS.ROLES_MANAGE)
  const parsed = updateRolePermissionsSchema.safeParse(rawInput)
  if (!parsed.success) {
    throw new ValidationError('Invalid role permissions update.', parsed.error.flatten())
  }

  const input = parsed.data
  const admin = createSupabaseAdminClient()
  const callerIsSysAdmin = isCallerSysAdmin(ctx)

  const { data: roleRow, error: roleErr } = await admin
    .from('platform_roles')
    .select('id, code, name')
    .eq('id', input.roleId)
    .maybeSingle()

  if (roleErr || !roleRow) {
    throw new NotFoundError('Role not found.')
  }

  if (roleRow.code === 'sys_admin' && !callerIsSysAdmin) {
    throw new AuthorizationError(
      'Only an active sys_admin may modify sys_admin role permissions.',
      'PRIVILEGE_ESCALATION_FORBIDDEN',
    )
  }

  if (!callerIsSysAdmin && ctx.roles.some((r) => r.id === roleRow.id)) {
    throw new AuthorizationError(
      'You cannot modify permissions of a role assigned to yourself.',
      'SELF_PRIVILEGE_MODIFICATION_FORBIDDEN',
    )
  }

  const uniquePermIds = [...new Set(input.permissionIds)]

  if (uniquePermIds.length > 0) {
    const { data: targetPerms, error: targetPermsErr } = await admin
      .from('platform_permissions')
      .select('id, code')
      .in('id', uniquePermIds)

    if (targetPermsErr || !targetPerms || targetPerms.length !== uniquePermIds.length) {
      throw new ValidationError('One or more permissionIds do not exist.')
    }

    if (!callerIsSysAdmin) {
      const missingFromCaller = targetPerms.filter((p) => !ctx.permissions.has(p.code))
      if (missingFromCaller.length > 0) {
        throw new AuthorizationError(
          `Cannot grant permissions you do not hold: ${missingFromCaller.map((m) => m.code).join(', ')}.`,
          'PRIVILEGE_ESCALATION_FORBIDDEN',
        )
      }
    }
  }

  if (roleRow.code === 'sys_admin') {
    const { data: requiredSysAdminPerms } = await admin
      .from('platform_permissions')
      .select('id, code')
      .in('code', [...CRITICAL_SYS_ADMIN_PERMISSIONS])

    const missingCritical = (requiredSysAdminPerms ?? []).filter(
      (p) => !uniquePermIds.includes(p.id),
    )
    if (missingCritical.length > 0) {
      throw new ConflictError(
        `Cannot strip critical administrative permissions (${missingCritical.map((m) => m.code).join(', ')}) from sys_admin.`,
        'SYS_ADMIN_LOCKOUT_PREVENTED',
      )
    }
  }

  const { data: beforeMappings } = await admin
    .from('platform_role_permissions')
    .select('permission_id')
    .eq('role_id', roleRow.id)

  const { error: rpcErr } = await admin.rpc('replace_role_permissions_atomic', {
    p_role_id: roleRow.id,
    p_permission_ids: uniquePermIds,
  })

  if (rpcErr) {
    if (rpcErr.code === '42501') {
      throw new ConflictError(rpcErr.message, 'SYS_ADMIN_LOCKOUT_PREVENTED')
    }
    if (rpcErr.code === '22023') {
      throw new ValidationError(rpcErr.message)
    }
    throw new AppError('Failed to save role permissions.', { statusCode: 500 })
  }

  await safeWriteAuditLog({
    actorPlatformUserId: ctx.platformUser.id,
    actorRoleCode: ctx.roles[0]?.code ?? null,
    action: 'role_permissions.updated',
    moduleCode: 'rbac',
    entityType: 'platform_role',
    entityId: roleRow.id,
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
    correlationId: ctx.correlationId,
    beforeData: { permissionCount: beforeMappings?.length ?? 0 },
    afterData: { roleCode: roleRow.code, permissionCount: uniquePermIds.length },
  })

  return { roleId: roleRow.id, permissionCount: uniquePermIds.length }
}

export async function setUserPermissionOverrideHandler(
  ctx: StaffActionContext,
  rawInput: unknown,
): Promise<{ ok: true }> {
  requireStaffPermission(ctx, PERMISSIONS.PERMISSIONS_OVERRIDE)
  const parsed = setUserPermissionOverrideSchema.safeParse(rawInput)
  if (!parsed.success) {
    throw new ValidationError('Invalid permission override payload.', parsed.error.flatten())
  }

  const input = parsed.data
  const admin = createSupabaseAdminClient()
  const callerIsSysAdmin = isCallerSysAdmin(ctx)

  if (input.platformUserId === ctx.platformUser.id) {
    throw new AuthorizationError(
      'You cannot modify your own permission overrides.',
      'SELF_PRIVILEGE_MODIFICATION_FORBIDDEN',
    )
  }

  const [{ data: targetPerm }, targetRoleCodes] = await Promise.all([
    admin
      .from('platform_permissions')
      .select('id, code')
      .eq('id', input.permissionId)
      .maybeSingle(),
    getUserRoleCodes(admin, input.platformUserId),
  ])

  if (!targetPerm) {
    throw new NotFoundError('Permission not found.')
  }

  if (targetRoleCodes.includes('sys_admin') && !callerIsSysAdmin) {
    throw new AuthorizationError(
      'Only an active sys_admin may modify overrides on a sys_admin account.',
      'PRIVILEGE_ESCALATION_FORBIDDEN',
    )
  }

  if (!callerIsSysAdmin && input.effect === 'allow' && !ctx.permissions.has(targetPerm.code)) {
    throw new AuthorizationError(
      `Cannot grant override for permission '${targetPerm.code}' that you do not hold.`,
      'PRIVILEGE_ESCALATION_FORBIDDEN',
    )
  }

  if (
    input.effect === 'deny' &&
    targetRoleCodes.includes('sys_admin') &&
    (CRITICAL_SYS_ADMIN_PERMISSIONS as readonly string[]).includes(targetPerm.code)
  ) {
    const { data: sysAdminRoleRow } = await admin
      .from('platform_roles')
      .select('id')
      .eq('code', 'sys_admin')
      .maybeSingle()

    if (sysAdminRoleRow) {
      const { data: activeSysAdmins } = await admin
        .from('platform_user_roles')
        .select('platform_user_id, platform_users!inner(is_active, status)')
        .eq('role_id', sysAdminRoleRow.id)
        .eq('platform_users.is_active', true)
        .eq('platform_users.status', 'active')

      const activeIds = (activeSysAdmins ?? []).map((r) => r.platform_user_id)
      if (activeIds.includes(input.platformUserId) && activeIds.length <= 1) {
        throw new ConflictError(
          `Cannot deny critical permission '${targetPerm.code}' on the last active sys_admin.`,
          'LAST_SYS_ADMIN_PROTECTED',
        )
      }
    }
  }

  if (input.effect === 'remove') {
    await admin
      .from('platform_user_permission_overrides')
      .delete()
      .eq('platform_user_id', input.platformUserId)
      .eq('permission_id', input.permissionId)
  } else {
    const { error } = await admin.from('platform_user_permission_overrides').upsert(
      {
        platform_user_id: input.platformUserId,
        permission_id: input.permissionId,
        effect: input.effect,
        reason: input.reason,
        expires_at: input.expiresAt ?? null,
        granted_by: ctx.platformUser.id,
      },
      { onConflict: 'platform_user_id,permission_id' },
    )
    if (error) {
      throw new AppError('Failed to save permission override.', {
        statusCode: 500,
      })
    }
  }

  await safeWriteAuditLog({
    actorPlatformUserId: ctx.platformUser.id,
    actorRoleCode: ctx.roles[0]?.code ?? null,
    action: input.effect === 'remove' ? 'permission_override.removed' : 'permission_override.set',
    moduleCode: 'rbac',
    entityType: 'platform_user',
    entityId: input.platformUserId,
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
    correlationId: ctx.correlationId,
    afterData: {
      permissionId: input.permissionId,
      permissionCode: targetPerm.code,
      effect: input.effect,
      reason: input.reason,
      expiresAt: input.expiresAt ?? null,
    },
  })

  return { ok: true }
}

export async function getPlatformSettingsHandler(
  ctx: StaffActionContext,
): Promise<PlatformSettingsDTO> {
  requireStaffPermission(ctx, PERMISSIONS.SETTINGS_VIEW)
  const admin = createSupabaseAdminClient()

  const { data, error } = await admin
    .from('platform_settings')
    .select('*')
    .eq('setting_key', 'default')
    .single()

  if (error || !data) {
    throw new NotFoundError('Platform settings record not found.')
  }
  return data
}

export async function updatePlatformSettingsHandler(
  ctx: StaffActionContext,
  rawInput: unknown,
): Promise<PlatformSettingsDTO> {
  requireStaffPermission(ctx, PERMISSIONS.SETTINGS_UPDATE)
  const parsed = updatePlatformSettingsSchema.safeParse(rawInput)
  if (!parsed.success) {
    throw new ValidationError('Invalid platform settings values.', parsed.error.flatten())
  }

  const input = parsed.data
  const admin = createSupabaseAdminClient()

  const { data: beforeRow, error: beforeErr } = await admin
    .from('platform_settings')
    .select('*')
    .eq('setting_key', 'default')
    .single()

  if (beforeErr || !beforeRow) {
    throw new NotFoundError('Platform settings record not found.')
  }

  const { data: updatedRow, error: updateErr } = await admin
    .from('platform_settings')
    .update({
      platform_name: input.platformName,
      default_currency_code: input.defaultCurrencyCode,
      default_timezone: input.defaultTimezone,
      default_locale: input.defaultLocale,
      supported_locales: input.supportedLocales,
      default_trial_days: input.defaultTrialDays,
      grace_period_days: input.gracePeriodDays,
      payment_retry_max_attempts: input.paymentRetryMaxAttempts,
      payment_retry_interval_hours: input.paymentRetryIntervalHours,
      cancellation_policy: input.cancellationPolicy,
      default_invoice_due_days: input.defaultInvoiceDueDays,
      invoice_number_prefix: input.invoiceNumberPrefix,
      support_email: input.supportEmail,
      support_phone: input.supportPhone ?? null,
      email_from_name: input.emailFromName,
      email_from_address: input.emailFromAddress,
      usage_overage_policy: input.usageOveragePolicy,
      updated_by: ctx.platformUser.id,
    })
    .eq('id', beforeRow.id)
    .select('*')
    .single()

  if (updateErr || !updatedRow) {
    throw new AppError(`Failed to update platform settings: ${updateErr?.message}`, {
      statusCode: 500,
    })
  }

  await writeAuditLog({
    actorPlatformUserId: ctx.platformUser.id,
    actorRoleCode: ctx.roles[0]?.code ?? null,
    action: 'settings.updated',
    moduleCode: 'settings',
    entityType: 'platform_settings',
    entityId: updatedRow.id,
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
    correlationId: ctx.correlationId,
    beforeData: {
      defaultCurrencyCode: beforeRow.default_currency_code,
      defaultTrialDays: beforeRow.default_trial_days,
      gracePeriodDays: beforeRow.grace_period_days,
      usageOveragePolicy: beforeRow.usage_overage_policy,
    },
    afterData: {
      defaultCurrencyCode: updatedRow.default_currency_code,
      defaultTrialDays: updatedRow.default_trial_days,
      gracePeriodDays: updatedRow.grace_period_days,
      usageOveragePolicy: updatedRow.usage_overage_policy,
    },
  })

  return updatedRow
}

export async function listAuditLogsHandler(
  ctx: StaffActionContext,
  rawQuery: unknown = {},
): Promise<PaginatedResult<AuditLogListItem>> {
  requireStaffPermission(ctx, PERMISSIONS.AUDIT_VIEW)
  const parsed = listAuditLogsQuerySchema.safeParse(rawQuery)
  if (!parsed.success) {
    throw new ValidationError('Invalid audit log query filters.', parsed.error.flatten())
  }

  const query = parsed.data
  const admin = createSupabaseAdminClient()
  const from = (query.page - 1) * query.pageSize
  const to = from + query.pageSize - 1

  let builder = admin
    .from('platform_audit_logs')
    .select('*', { count: 'exact' })
    .order('created_at', { ascending: false })
    .range(from, to)

  if (query.moduleCode) {
    builder = builder.eq('module_code', query.moduleCode)
  }
  if (query.action) {
    builder = builder.ilike('action', `%${escapeSqlLikePattern(query.action)}%`)
  }
  if (query.entityType) {
    builder = builder.eq('entity_type', query.entityType)
  }
  if (query.actorPlatformUserId) {
    builder = builder.eq('actor_platform_user_id', query.actorPlatformUserId)
  }
  if (query.search) {
    const safeSearch = escapeSqlLikePattern(query.search.replace(/[(),."\\]/g, ' '))
    if (safeSearch) {
      builder = builder.or(`action.ilike.%${safeSearch}%,entity_type.ilike.%${safeSearch}%`)
    }
  }

  const { data, error, count } = await builder
  if (error) {
    throw new AppError('Failed to fetch audit logs.', { statusCode: 500 })
  }

  return {
    items: (data ?? []).map((row) => ({
      id: row.id,
      actorPlatformUserId: row.actor_platform_user_id,
      actorRoleCode: row.actor_role_code,
      action: row.action,
      moduleCode: row.module_code,
      entityType: row.entity_type,
      entityId: row.entity_id,
      ipAddress: row.ip_address ? String(row.ip_address) : null,
      correlationId: row.correlation_id,
      beforeData: row.before_data,
      afterData: row.after_data,
      metadata: row.metadata,
      createdAt: row.created_at,
    })),
    total: count ?? 0,
    page: query.page,
    pageSize: query.pageSize,
  }
}
