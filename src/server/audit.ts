import type { AuditLogInput, Json } from '@/types/domain'
import { createSupabaseAdminClient } from './supabase'

const SENSITIVE_KEY_PATTERN =
  /(password|secret|token|api_?key|service_role|private_?key|signing_?key|encryption_?key|authorization|cookie|credit_card|card_number|cvv|(?:^|[_-])pan(?:$|[_-]))/i

export function sanitizeAuditValue(value: unknown): Json | null {
  if (value === null || value === undefined) return null
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return value
  }
  if (value instanceof Date) {
    return value.toISOString()
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeAuditValue(item) ?? null)
  }
  if (typeof value === 'object') {
    const out: Record<string, Json | undefined> = {}
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_PATTERN.test(key)) {
        out[key] = '[REDACTED]'
      } else {
        out[key] = sanitizeAuditValue(val) ?? null
      }
    }
    return out
  }
  return String(value)
}

export async function writeAuditLog(input: AuditLogInput): Promise<{ id: string } | null> {
  const admin = createSupabaseAdminClient()

  const { data, error } = await admin
    .from('platform_audit_logs')
    .insert({
      actor_platform_user_id: input.actorPlatformUserId ?? null,
      actor_role_code: input.actorRoleCode ?? null,
      action: input.action,
      module_code: input.moduleCode,
      entity_type: input.entityType,
      entity_id: input.entityId ?? null,
      ip_address: input.ipAddress ?? null,
      user_agent: input.userAgent ?? null,
      correlation_id: input.correlationId ?? null,
      before_data: sanitizeAuditValue(input.beforeData),
      after_data: sanitizeAuditValue(input.afterData),
      metadata: sanitizeAuditValue(input.metadata ?? {}) ?? {},
    })
    .select('id')
    .single()

  if (error) {
    throw new Error(`Failed to persist platform audit log: ${error.message}`)
  }

  return data
}
