import crypto from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import * as startServer from '@tanstack/react-start/server'
import type { PermissionCode } from '@/lib/permissions'
import { safeWriteAuditLog, writeAuditLog } from '@/server/audit'
import { getServerEnv } from '@/server/env'
import type { AuthenticatedPlatformContext } from '@/server/middleware/auth'
import {
  AppError,
  AuthenticationError,
  AuthorizationError,
  ValidationError,
} from '@/server/middleware/error'
import { enforceAccountRateLimit } from '@/server/middleware/rate-limit.server'
import { type BluewaveSupabaseClient, createSupabaseAdminClient } from '@/server/supabase'
import type {
  Database,
  PlatformRoleSummary,
  PlatformScreenNavItem,
  PlatformSession,
  PlatformUserStatus,
  PlatformUserWithRoles,
  ProfileActivityItem,
} from '@/types/domain'

export type PlatformSessionLookupResult =
  | { authenticated: false; reason: 'UNAUTHENTICATED' }
  | {
      authenticated: false
      reason: 'NOT_PLATFORM_STAFF'
      authUser: { id: string; email: string | null }
    }
  | { authenticated: true; session: PlatformSession }

export interface StaffRequestMeta {
  ipAddress?: string | null
  userAgent?: string | null
  correlationId?: string | null
}

async function resolveStaffRecord(authUserId: string): Promise<{
  platformUser: PlatformUserWithRoles
  roles: PlatformRoleSummary[]
  permissions: Set<string>
} | null> {
  const admin = createSupabaseAdminClient()

  const { data: staffRow, error: staffError } = await admin
    .from('platform_users')
    .select(
      'id, auth_user_id, email, full_name, avatar_url, status, is_active, last_login_at, created_at',
    )
    .eq('auth_user_id', authUserId)
    .maybeSingle()

  if (staffError) {
    throw new AuthorizationError(
      'Unable to verify platform staff membership.',
      'STAFF_CHECK_FAILED',
    )
  }

  if (!staffRow || !staffRow.is_active || staffRow.status !== 'active') {
    return null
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
    return null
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
    throw new AuthorizationError('Unable to resolve permission overrides.', 'OVERRIDES_LOAD_FAILED')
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

  return {
    platformUser: {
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
    },
    roles: activeRoles,
    permissions: effectivePermissions,
  }
}

async function loadSidebarScreens(
  permissions: ReadonlySet<string>,
): Promise<PlatformScreenNavItem[]> {
  const admin = createSupabaseAdminClient()
  const { data: screenRows, error } = await admin
    .from('platform_screens')
    .select(
      'id, code, route_path, title, required_permission_code, display_order, is_sidebar_visible, platform_modules(code, name, display_order)',
    )
    .eq('is_sidebar_visible', true)
    .order('display_order', { ascending: true })

  if (error) {
    throw new AuthorizationError('Unable to load navigation screens.', 'SCREENS_LOAD_FAILED')
  }

  const items: Array<PlatformScreenNavItem & { moduleOrder: number }> = []
  for (const row of screenRows ?? []) {
    if (row.required_permission_code && !permissions.has(row.required_permission_code)) {
      continue
    }
    const mod = Array.isArray(row.platform_modules) ? row.platform_modules[0] : row.platform_modules
    items.push({
      id: row.id,
      moduleCode: mod?.code ?? 'general',
      moduleName: mod?.name ?? 'General',
      code: row.code,
      routePath: row.route_path,
      title: row.title,
      requiredPermissionCode: row.required_permission_code,
      displayOrder: row.display_order,
      isSidebarVisible: row.is_sidebar_visible,
      moduleOrder: mod?.display_order ?? 999,
    })
  }

  items.sort((a, b) => a.moduleOrder - b.moduleOrder || a.displayOrder - b.displayOrder)
  return items.map(({ moduleOrder: _unused, ...rest }) => rest)
}

export async function resolveCurrentPlatformSession(
  supabase: BluewaveSupabaseClient,
): Promise<PlatformSessionLookupResult> {
  const { data: userData, error: userError } = await supabase.auth.getUser()
  if (userError || !userData.user) {
    return { authenticated: false, reason: 'UNAUTHENTICATED' }
  }

  const resolved = await resolveStaffRecord(userData.user.id)
  if (!resolved) {
    return {
      authenticated: false,
      reason: 'NOT_PLATFORM_STAFF',
      authUser: {
        id: userData.user.id,
        email: userData.user.email ?? null,
      },
    }
  }

  const sidebarScreens = await loadSidebarScreens(resolved.permissions)

  return {
    authenticated: true,
    session: {
      authUser: {
        id: userData.user.id,
        email: userData.user.email ?? null,
      },
      platformUser: resolved.platformUser,
      permissions: Array.from(resolved.permissions) as PermissionCode[],
      sidebarScreens,
    },
  }
}

export async function resolveAuthenticatedPlatformContext(
  supabase: BluewaveSupabaseClient,
): Promise<AuthenticatedPlatformContext> {
  const { data: userData, error: userError } = await supabase.auth.getUser()
  if (userError || !userData.user) {
    throw new AuthenticationError('Valid staff session is required.')
  }

  const resolved = await resolveStaffRecord(userData.user.id)
  if (!resolved) {
    throw new AuthorizationError(
      'Access restricted to active BlueWave platform staff.',
      'NOT_PLATFORM_STAFF',
    )
  }

  return {
    authUser: {
      id: userData.user.id,
      email: userData.user.email ?? null,
    },
    platformUser: resolved.platformUser,
    roles: resolved.roles,
    permissions: resolved.permissions,
  }
}

export function requireStaffPermission(
  context: AuthenticatedPlatformContext,
  required: PermissionCode | readonly PermissionCode[],
): void {
  const requiredList = Array.isArray(required) ? required : [required]
  for (const perm of requiredList) {
    if (!context.permissions.has(perm)) {
      throw new AuthorizationError(
        `Permission '${perm}' is required for this operation.`,
        'PERMISSION_DENIED',
      )
    }
  }
}

const RECOVERY_COOKIE_NAME = 'bw_recovery_intent'
const RECOVERY_COOKIE_TTL_MS = 15 * 60 * 1000

function getRecoverySigningSecret(): string {
  const env = getServerEnv()
  return env.JOB_RUNNER_SECRET ?? env.SUPABASE_SERVICE_ROLE_KEY
}

function signRecoveryPayload(authUserId: string, expMs: number): string {
  const payload = `${authUserId}.${expMs}`
  const sig = crypto
    .createHmac('sha256', getRecoverySigningSecret())
    .update(payload)
    .digest('base64url')
  return `${payload}.${sig}`
}

export function issueRecoveryIntentCookie(authUserId: string): string {
  const env = getServerEnv()
  const expMs = Date.now() + RECOVERY_COOKIE_TTL_MS
  const token = signRecoveryPayload(authUserId, expMs)
  try {
    if (typeof startServer.setCookie === 'function') {
      startServer.setCookie(RECOVERY_COOKIE_NAME, token, {
        path: '/',
        httpOnly: true,
        sameSite: 'lax',
        secure: env.NODE_ENV === 'production',
        maxAge: Math.floor(RECOVERY_COOKIE_TTL_MS / 1000),
      })
    }
  } catch {
    // Outside active request event (unit tests)
  }
  return token
}

function clearRecoveryIntentCookie(): void {
  try {
    if (typeof startServer.setCookie === 'function') {
      const isProd = process.env.NODE_ENV === 'production'
      startServer.setCookie(RECOVERY_COOKIE_NAME, '', {
        path: '/',
        httpOnly: true,
        sameSite: 'lax',
        secure: isProd,
        maxAge: 0,
      })
    }
  } catch {
    // Outside active request event
  }
}

export function verifyAndConsumeRecoveryIntentToken(
  token: string | undefined,
  expectedAuthUserId: string,
): boolean {
  if (!token) return false
  const parts = token.split('.')
  if (parts.length !== 3) return false
  const [uid, expStr, providedSig] = parts
  if (!uid || !expStr || !providedSig || uid !== expectedAuthUserId) return false
  const expMs = Number(expStr)
  if (!Number.isFinite(expMs) || expMs <= Date.now()) return false

  const expectedToken = signRecoveryPayload(uid, expMs)
  const expectedSig = expectedToken.split('.')[2] ?? ''
  const a = Buffer.from(providedSig)
  const b = Buffer.from(expectedSig)
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return false
  }
  return true
}

function verifyAndConsumeRecoveryCookie(expectedAuthUserId: string): boolean {
  let rawCookie: string | undefined
  try {
    if (typeof startServer.getCookie === 'function') {
      rawCookie = startServer.getCookie(RECOVERY_COOKIE_NAME)
    }
  } catch {
    return false
  }
  const ok = verifyAndConsumeRecoveryIntentToken(rawCookie, expectedAuthUserId)
  if (ok) {
    clearRecoveryIntentCookie()
  }
  return ok
}

export async function handlePlatformLogin(
  supabase: BluewaveSupabaseClient,
  email: string,
  password: string,
  meta: StaffRequestMeta = {},
): Promise<{ status: 'authenticated'; redirectTo: string } | { status: 'unauthorized' }> {
  const normalizedEmail = email.trim().toLowerCase()
  await enforceAccountRateLimit('auth', normalizedEmail, meta.ipAddress ?? null)

  const { data, error } = await supabase.auth.signInWithPassword({
    email: normalizedEmail,
    password,
  })

  if (error || !data.user) {
    await safeWriteAuditLog({
      action: 'auth.login_failed',
      moduleCode: 'rbac',
      entityType: 'auth_user',
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      correlationId: meta.correlationId,
      afterData: { email: normalizedEmail },
    })
    throw new AuthenticationError('Invalid email or password.')
  }

  const resolved = await resolveStaffRecord(data.user.id)
  if (!resolved) {
    await supabase.auth.signOut().catch(() => {})
    await safeWriteAuditLog({
      action: 'auth.rejected_non_staff',
      moduleCode: 'rbac',
      entityType: 'auth_user',
      entityId: data.user.id,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      correlationId: meta.correlationId,
      afterData: { email: normalizedEmail, reason: 'NOT_PLATFORM_STAFF' },
    })
    return { status: 'unauthorized' }
  }

  const admin = createSupabaseAdminClient()
  await admin
    .from('platform_users')
    .update({ last_login_at: new Date().toISOString() })
    .eq('id', resolved.platformUser.id)

  await safeWriteAuditLog({
    actorPlatformUserId: resolved.platformUser.id,
    actorRoleCode: resolved.roles[0]?.code ?? null,
    action: 'auth.login',
    moduleCode: 'rbac',
    entityType: 'platform_user',
    entityId: resolved.platformUser.id,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
    correlationId: meta.correlationId,
    afterData: { email: normalizedEmail },
  })

  return { status: 'authenticated', redirectTo: '/admin' }
}

export async function handlePlatformLogout(
  supabase: BluewaveSupabaseClient,
  meta: StaffRequestMeta = {},
): Promise<{ ok: true }> {
  const { data: userData } = await supabase.auth.getUser()
  if (userData.user) {
    const resolved = await resolveStaffRecord(userData.user.id).catch(() => null)
    if (resolved) {
      await safeWriteAuditLog({
        actorPlatformUserId: resolved.platformUser.id,
        actorRoleCode: resolved.roles[0]?.code ?? null,
        action: 'auth.logout',
        moduleCode: 'rbac',
        entityType: 'platform_user',
        entityId: resolved.platformUser.id,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        correlationId: meta.correlationId,
      })
    }
  }
  clearRecoveryIntentCookie()
  await supabase.auth.signOut()
  return { ok: true }
}

export interface AuthCallbackInput {
  code?: string
  tokenHash?: string
  type?: 'invite' | 'recovery' | 'email' | 'magiclink'
}

async function exchangeCallbackCredentials(
  supabase: BluewaveSupabaseClient,
  input: AuthCallbackInput,
): Promise<{ message: string } | null> {
  if (input.code) {
    const { error } = await supabase.auth.exchangeCodeForSession(input.code)
    return error
  }
  if (input.tokenHash && input.type) {
    const { error } = await supabase.auth.verifyOtp({
      token_hash: input.tokenHash,
      type: input.type,
    })
    return error
  }
  throw new ValidationError('Missing authentication callback code or verification token.')
}

export async function handleAuthCallback(
  supabase: BluewaveSupabaseClient,
  input: AuthCallbackInput,
  meta: StaffRequestMeta = {},
): Promise<
  { status: 'authenticated'; staffStatus: PlatformUserStatus } | { status: 'unauthorized' }
> {
  const authError = await exchangeCallbackCredentials(supabase, input)
  if (authError) {
    throw new ValidationError('Authentication link is invalid or expired.')
  }

  const { data: userData, error: userError } = await supabase.auth.getUser()
  if (userError || !userData.user) {
    throw new AuthenticationError('Unable to verify authenticated session.')
  }

  const admin = createSupabaseAdminClient()
  const { data: staffRow, error: staffError } = await admin
    .from('platform_users')
    .select(
      'id, status, is_active, email, platform_user_roles(role_id, platform_roles!inner(code, is_active))',
    )
    .eq('auth_user_id', userData.user.id)
    .maybeSingle()

  if (staffError) {
    throw new AuthorizationError(
      'Unable to verify platform staff membership.',
      'STAFF_CHECK_FAILED',
    )
  }

  const hasActiveRole = Array.isArray(staffRow?.platform_user_roles)
    ? staffRow.platform_user_roles.some((mapping) => {
        const role = Array.isArray(mapping.platform_roles)
          ? mapping.platform_roles[0]
          : mapping.platform_roles
        return Boolean(role?.is_active)
      })
    : false

  if (
    !staffRow ||
    !staffRow.is_active ||
    !hasActiveRole ||
    (staffRow.status !== 'active' && staffRow.status !== 'invited')
  ) {
    await supabase.auth.signOut().catch(() => {})
    await safeWriteAuditLog({
      action: 'auth.callback_rejected',
      moduleCode: 'rbac',
      entityType: 'auth_user',
      entityId: userData.user.id,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      correlationId: meta.correlationId,
      afterData: { email: userData.user.email ?? null },
    })
    return { status: 'unauthorized' }
  }

  await admin
    .from('platform_users')
    .update({ last_login_at: new Date().toISOString() })
    .eq('id', staffRow.id)

  if (
    input.type === 'recovery' ||
    input.type === 'invite' ||
    staffRow.status === 'invited' ||
    input.code
  ) {
    issueRecoveryIntentCookie(userData.user.id)
  }

  await safeWriteAuditLog({
    actorPlatformUserId: staffRow.id,
    action: 'auth.callback_authenticated',
    moduleCode: 'rbac',
    entityType: 'platform_user',
    entityId: staffRow.id,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
    correlationId: meta.correlationId,
    afterData: { type: input.type ?? 'pkce_code', status: staffRow.status },
  })

  return {
    status: 'authenticated',
    staffStatus: staffRow.status as PlatformUserStatus,
  }
}

export async function handleRequestPasswordReset(
  supabase: BluewaveSupabaseClient,
  email: string,
  meta: StaffRequestMeta = {},
): Promise<{ ok: true }> {
  const env = getServerEnv()
  const normalizedEmail = email.trim().toLowerCase()
  await enforceAccountRateLimit('auth', normalizedEmail, meta.ipAddress ?? null, {
    maxRequests: 5,
  })

  const { error } = await supabase.auth.resetPasswordForEmail(normalizedEmail, {
    redirectTo: `${env.APP_URL.replace(/\/+$/, '')}/auth/callback?type=recovery&next=/auth/reset-password`,
  })
  if (error) {
    console.error('[auth:reset_request_provider_error]', {
      correlationId: meta.correlationId ?? null,
      message: error.message,
    })
  }
  await safeWriteAuditLog({
    action: 'auth.password_reset_requested',
    moduleCode: 'rbac',
    entityType: 'auth_user',
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
    correlationId: meta.correlationId,
    afterData: { email: normalizedEmail },
  })
  return { ok: true }
}

export interface UpdatePasswordOptions {
  requireRecoveryIntent?: boolean
}

export async function handleUpdatePassword(
  supabase: BluewaveSupabaseClient,
  newPassword: string,
  meta: StaffRequestMeta = {},
  options: UpdatePasswordOptions = {},
): Promise<{ ok: true; activated: boolean }> {
  if (newPassword.length < 8 || newPassword.length > 128) {
    throw new ValidationError('Password must be between 8 and 128 characters.')
  }

  const { data: userData, error: userErr } = await supabase.auth.getUser()
  if (userErr || !userData.user) {
    throw new AuthenticationError('Valid session is required to reset password.')
  }

  const admin = createSupabaseAdminClient()
  const { data: staffRow } = await admin
    .from('platform_users')
    .select('id, status, is_active')
    .eq('auth_user_id', userData.user.id)
    .maybeSingle()

  if (options.requireRecoveryIntent) {
    if (
      !staffRow ||
      !staffRow.is_active ||
      (staffRow.status !== 'active' && staffRow.status !== 'invited')
    ) {
      throw new AuthorizationError(
        'Access restricted to active or invited BlueWave platform staff.',
        'NOT_PLATFORM_STAFF',
      )
    }

    const recoveryOk = verifyAndConsumeRecoveryCookie(userData.user.id)
    if (!recoveryOk) {
      throw new AuthorizationError(
        'Valid password recovery or invite verification is required.',
        'RECOVERY_SESSION_REQUIRED',
      )
    }
  }

  const { error } = await supabase.auth.updateUser({ password: newPassword })
  if (error) {
    throw new ValidationError('Unable to update password.')
  }

  await supabase.auth.signOut({ scope: 'others' }).catch(() => {})

  let activated = false
  if (staffRow && staffRow.is_active && staffRow.status === 'invited') {
    const { error: activateErr } = await admin
      .from('platform_users')
      .update({ status: 'active' })
      .eq('id', staffRow.id)

    if (!activateErr) {
      activated = true
      await safeWriteAuditLog({
        actorPlatformUserId: staffRow.id,
        action: 'platform_user.invite_activated',
        moduleCode: 'rbac',
        entityType: 'platform_user',
        entityId: staffRow.id,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        correlationId: meta.correlationId,
        beforeData: { status: 'invited' },
        afterData: { status: 'active' },
      })
    }
  }

  if (staffRow) {
    await safeWriteAuditLog({
      actorPlatformUserId: staffRow.id,
      action: 'auth.password_reset_completed',
      moduleCode: 'rbac',
      entityType: 'platform_user',
      entityId: staffRow.id,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      correlationId: meta.correlationId,
      afterData: { activated },
    })
  }

  return { ok: true, activated }
}

export async function handleUpdateProfileName(
  ctx: AuthenticatedPlatformContext,
  fullName: string,
  meta: StaffRequestMeta = {},
): Promise<{ fullName: string }> {
  const trimmed = fullName.trim()
  if (trimmed.length < 2 || trimmed.length > 120) {
    throw new ValidationError('Full name must be between 2 and 120 characters.')
  }

  if (trimmed === ctx.platformUser.fullName) {
    return { fullName: trimmed }
  }

  const admin = createSupabaseAdminClient()
  const { error: updateErr } = await admin
    .from('platform_users')
    .update({
      full_name: trimmed,
      updated_at: new Date().toISOString(),
    })
    .eq('id', ctx.platformUser.id)

  if (updateErr) {
    throw new AppError('Unable to update your display name.', {
      statusCode: 500,
      code: 'PROFILE_UPDATE_FAILED',
    })
  }

  // Best-effort sync to Supabase Auth user_metadata so auth profile stays consistent
  await admin.auth.admin
    .updateUserById(ctx.authUser.id, {
      user_metadata: { full_name: trimmed },
    })
    .catch(() => {})

  await writeAuditLog({
    actorPlatformUserId: ctx.platformUser.id,
    actorRoleCode: ctx.roles[0]?.code ?? null,
    action: 'profile.name_updated',
    moduleCode: 'rbac',
    entityType: 'platform_user',
    entityId: ctx.platformUser.id,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
    correlationId: meta.correlationId,
    beforeData: { full_name: ctx.platformUser.fullName },
    afterData: { full_name: trimmed },
  }).catch(() => {})

  return { fullName: trimmed }
}

export async function handleChangeMyPassword(
  supabase: BluewaveSupabaseClient,
  ctx: AuthenticatedPlatformContext,
  input: {
    currentPassword: string
    newPassword: string
    confirmPassword: string
  },
  meta: StaffRequestMeta = {},
): Promise<{ ok: true }> {
  if (input.newPassword.length < 8 || input.newPassword.length > 128) {
    throw new ValidationError('New password must be between 8 and 128 characters.')
  }
  if (input.newPassword !== input.confirmPassword) {
    throw new ValidationError('Passwords do not match.')
  }
  if (input.newPassword === input.currentPassword) {
    throw new ValidationError('New password must be different from your current password.')
  }

  const normalizedEmail = ctx.platformUser.email.trim().toLowerCase()
  await enforceAccountRateLimit('auth', normalizedEmail, meta.ipAddress ?? null)

  // Verify current password using an ephemeral non-persisting client so active cookies are untouched
  const env = getServerEnv()
  const verifierClient = createClient<Database, 'bluewave_core'>(
    env.VITE_SUPABASE_URL,
    env.supabaseAnonKey,
    {
      db: { schema: 'bluewave_core' },
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    },
  )

  const { data: verifyData, error: verifyError } = await verifierClient.auth.signInWithPassword({
    email: ctx.platformUser.email,
    password: input.currentPassword,
  })

  if (verifyError || !verifyData.user || verifyData.user.id !== ctx.authUser.id) {
    throw new ValidationError('Current password is incorrect.')
  }

  const { error: updateError } = await supabase.auth.updateUser({
    password: input.newPassword,
  })
  if (updateError) {
    throw new ValidationError('Unable to update password.')
  }

  await supabase.auth.signOut({ scope: 'others' }).catch(() => {})

  await safeWriteAuditLog({
    actorPlatformUserId: ctx.platformUser.id,
    actorRoleCode: ctx.roles[0]?.code ?? null,
    action: 'auth.password_changed',
    moduleCode: 'rbac',
    entityType: 'platform_user',
    entityId: ctx.platformUser.id,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
    correlationId: meta.correlationId,
    metadata: { source: 'profile_self_service' },
  })

  return { ok: true }
}

export async function handleGetMyProfileActivity(
  ctx: AuthenticatedPlatformContext,
  limit = 10,
): Promise<ProfileActivityItem[]> {
  const admin = createSupabaseAdminClient()
  const { data, error } = await admin
    .from('platform_audit_logs')
    .select('id, action, module_code, entity_type, ip_address, user_agent, created_at')
    .eq('actor_platform_user_id', ctx.platformUser.id)
    .order('created_at', { ascending: false })
    .limit(limit)

  if (error) {
    throw new AppError('Unable to load recent account activity.', {
      statusCode: 500,
      code: 'PROFILE_ACTIVITY_FAILED',
    })
  }

  return (data ?? []).map((row) => ({
    id: row.id,
    action: row.action,
    moduleCode: row.module_code,
    entityType: row.entity_type,
    ipAddress:
      typeof row.ip_address === 'string'
        ? row.ip_address
        : row.ip_address == null
          ? null
          : String(row.ip_address),
    userAgent: row.user_agent,
    createdAt: row.created_at,
  }))
}
