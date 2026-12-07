import { z } from 'zod'
import { PERMISSIONS } from '@/lib/permissions'
import { writeAuditLog } from '@/server/audit'
import { type ResolvedTenantEntitlements, resolveTenantEntitlements } from '@/server/entitlements'
import { AppError, NotFoundError, ValidationError } from '@/server/middleware/error'
import { createSupabaseAdminClient } from '@/server/supabase'
import type { Json } from '@/types/domain'
import { requireStaffPermission } from './auth.server'
import type { StaffActionContext } from './rbac.server'

export interface TenantEntitlementsView {
  resolved: ResolvedTenantEntitlements
  overrides: Array<{
    id: string
    featureId: string
    featureCode: string
    featureName: string
    overrideIsEnabled: boolean | null
    overrideLimitValue: number | null
    overrideIsUnlimited: boolean | null
    reason: string
    startsAt: string
    expiresAt: string | null
    revokedAt: string | null
    grantedByName: string | null
  }>
  history: Array<{
    id: string
    featureCode: string
    action: string
    newState: Json | null
    actorName: string | null
    createdAt: string
  }>
  availableFeatures: Array<{
    id: string
    code: string
    name: string
    valueType: string
  }>
}

export const grantEntitlementOverrideSchema = z.object({
  tenantId: z.string().uuid(),
  featureId: z.string().uuid(),
  overrideIsEnabled: z.boolean().nullable().optional(),
  overrideLimitValue: z.number().min(0).nullable().optional(),
  overrideIsUnlimited: z.boolean().nullable().optional(),
  reason: z
    .string()
    .trim()
    .min(3, 'Provide an audit reason for the entitlement override.')
    .max(500),
  startsAt: z.string().datetime().optional(),
  expiresAt: z.string().datetime().nullable().optional(),
})

export const revokeEntitlementOverrideSchema = z.object({
  tenantId: z.string().uuid(),
  overrideId: z.string().uuid(),
  reason: z.string().trim().min(2).max(400).optional(),
})

export async function getTenantEntitlementsHandler(
  ctx: StaffActionContext,
  rawTenantId: unknown,
): Promise<TenantEntitlementsView> {
  if (
    !ctx.permissions.has(PERMISSIONS.SUBSCRIPTIONS_VIEW) &&
    !ctx.permissions.has(PERMISSIONS.FEATURES_VIEW) &&
    !ctx.permissions.has(PERMISSIONS.TENANTS_VIEW)
  ) {
    requireStaffPermission(ctx, PERMISSIONS.SUBSCRIPTIONS_VIEW)
  }

  const parsed = z.string().uuid().safeParse(rawTenantId)
  if (!parsed.success) {
    throw new ValidationError('Invalid tenant ID.')
  }
  const tenantId = parsed.data
  const admin = createSupabaseAdminClient()

  const [resolved, ovRes, histRes, featRes] = await Promise.all([
    resolveTenantEntitlements(tenantId),
    admin
      .from('tenant_entitlement_overrides')
      .select('*, features(code, name), platform_users(full_name)')
      .eq('tenant_id', tenantId)
      .order('created_at', { ascending: false }),
    admin
      .from('entitlement_history')
      .select('id, action, new_state, created_at, features(code), platform_users(full_name)')
      .eq('tenant_id', tenantId)
      .order('created_at', { ascending: false })
      .limit(50),
    admin.from('features').select('id, code, name, value_type').eq('is_active', true).order('code'),
  ])

  return {
    resolved,
    overrides: (ovRes.data ?? []).map((ov) => {
      const feat = Array.isArray(ov.features) ? ov.features[0] : ov.features
      const granter = Array.isArray(ov.platform_users) ? ov.platform_users[0] : ov.platform_users
      return {
        id: ov.id,
        featureId: ov.feature_id,
        featureCode: feat?.code ?? '',
        featureName: feat?.name ?? '',
        overrideIsEnabled: ov.override_is_enabled,
        overrideLimitValue:
          ov.override_limit_value !== null ? Number(ov.override_limit_value) : null,
        overrideIsUnlimited: ov.override_is_unlimited,
        reason: ov.reason,
        startsAt: ov.starts_at,
        expiresAt: ov.expires_at,
        revokedAt: ov.revoked_at,
        grantedByName: granter?.full_name ?? null,
      }
    }),
    history: (histRes.data ?? []).map((h) => {
      const feat = Array.isArray(h.features) ? h.features[0] : h.features
      const actor = Array.isArray(h.platform_users) ? h.platform_users[0] : h.platform_users
      return {
        id: h.id,
        featureCode: feat?.code ?? '',
        action: h.action,
        newState: h.new_state,
        actorName: actor?.full_name ?? null,
        createdAt: h.created_at,
      }
    }),
    availableFeatures: (featRes.data ?? []).map((f) => ({
      id: f.id,
      code: f.code,
      name: f.name,
      valueType: f.value_type,
    })),
  }
}

export async function grantEntitlementOverrideHandler(
  ctx: StaffActionContext,
  rawInput: unknown,
): Promise<{ overrideId: string }> {
  requireStaffPermission(ctx, PERMISSIONS.FEATURES_OVERRIDE)

  const parsed = grantEntitlementOverrideSchema.safeParse(rawInput)
  if (!parsed.success) {
    throw new ValidationError('Invalid entitlement override payload.', parsed.error.flatten())
  }
  const input = parsed.data
  const admin = createSupabaseAdminClient()

  const { data: created, error } = await admin
    .from('tenant_entitlement_overrides')
    .insert({
      tenant_id: input.tenantId,
      feature_id: input.featureId,
      override_is_enabled: input.overrideIsEnabled ?? null,
      override_limit_value: input.overrideLimitValue ?? null,
      override_is_unlimited: input.overrideIsUnlimited ?? null,
      reason: input.reason,
      starts_at: input.startsAt ?? new Date().toISOString(),
      expires_at: input.expiresAt ?? null,
      granted_by: ctx.platformUser.id,
    })
    .select('id')
    .single()

  if (error || !created) {
    throw new AppError(`Failed to grant entitlement override: ${error?.message ?? 'unknown'}`, {
      statusCode: 500,
      code: 'OVERRIDE_GRANT_FAILED',
    })
  }

  await admin.from('entitlement_history').insert({
    tenant_id: input.tenantId,
    feature_id: input.featureId,
    action: 'override_granted',
    new_state: {
      overrideIsEnabled: input.overrideIsEnabled ?? null,
      overrideLimitValue: input.overrideLimitValue ?? null,
      overrideIsUnlimited: input.overrideIsUnlimited ?? null,
      expiresAt: input.expiresAt ?? null,
      reason: input.reason,
    },
    actor_platform_user_id: ctx.platformUser.id,
  })

  await resolveTenantEntitlements(input.tenantId)

  await writeAuditLog({
    actorPlatformUserId: ctx.platformUser.id,
    actorRoleCode: ctx.roles[0]?.code ?? null,
    action: 'entitlement.override_granted',
    moduleCode: 'features',
    entityType: 'tenant_entitlement_override',
    entityId: created.id,
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
    correlationId: ctx.correlationId,
    afterData: input,
  })

  return { overrideId: created.id }
}

export async function revokeEntitlementOverrideHandler(
  ctx: StaffActionContext,
  rawInput: unknown,
): Promise<{ overrideId: string }> {
  requireStaffPermission(ctx, PERMISSIONS.FEATURES_OVERRIDE)

  const parsed = revokeEntitlementOverrideSchema.safeParse(rawInput)
  if (!parsed.success) {
    throw new ValidationError('Invalid override revocation payload.', parsed.error.flatten())
  }
  const input = parsed.data
  const admin = createSupabaseAdminClient()

  const { data: existing } = await admin
    .from('tenant_entitlement_overrides')
    .select('id, feature_id')
    .eq('id', input.overrideId)
    .eq('tenant_id', input.tenantId)
    .maybeSingle()

  if (!existing) {
    throw new NotFoundError('Entitlement override was not found.')
  }

  const { error } = await admin
    .from('tenant_entitlement_overrides')
    .update({ revoked_at: new Date().toISOString() })
    .eq('id', input.overrideId)

  if (error) {
    throw new AppError(`Failed to revoke entitlement override: ${error.message}`, {
      statusCode: 500,
      code: 'OVERRIDE_REVOKE_FAILED',
    })
  }

  await admin.from('entitlement_history').insert({
    tenant_id: input.tenantId,
    feature_id: existing.feature_id,
    action: 'override_revoked',
    new_state: { overrideId: input.overrideId, reason: input.reason ?? 'Revoked by admin' },
    actor_platform_user_id: ctx.platformUser.id,
  })

  await resolveTenantEntitlements(input.tenantId)

  await writeAuditLog({
    actorPlatformUserId: ctx.platformUser.id,
    actorRoleCode: ctx.roles[0]?.code ?? null,
    action: 'entitlement.override_revoked',
    moduleCode: 'features',
    entityType: 'tenant_entitlement_override',
    entityId: input.overrideId,
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
    correlationId: ctx.correlationId,
    afterData: input,
  })

  return { overrideId: input.overrideId }
}

export async function listEntitlementHistoryHandler(ctx: StaffActionContext, rawTenantId: unknown) {
  const detail = await getTenantEntitlementsHandler(ctx, rawTenantId)
  return detail.history
}
