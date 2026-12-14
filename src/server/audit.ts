import type { AuditLogInput, Json } from '@/types/domain'
import { createSupabaseAdminClient } from './supabase'

const SENSITIVE_KEY_PATTERN =
  /(password|passphrase|secret|token|otp|credential|session_?id|api_?key|service_role|private_?key|signing_?key|encryption_?key|authorization|cookie|credit_card|card_number|cvv|(?:^|[_-])pan(?:$|[_-]))/i

const SENSITIVE_VALUE_PATTERN =
  /^(?:eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*|sb_secret_[A-Za-z0-9_-]+|sk_(?:live|test)_[A-Za-z0-9]+|whsec_[A-Za-z0-9]+|re_[A-Za-z0-9_]{12,}|Bearer\s+\S+)$/

function sanitizeAuditValueInner(
  value: unknown,
  seen: WeakSet<object>,
  depth: number,
): Json | null {
  if (value === null || value === undefined) return null
  if (typeof value === 'string') {
    return SENSITIVE_VALUE_PATTERN.test(value.trim()) ? '[REDACTED]' : value
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return value
  }
  if (value instanceof Date) {
    return value.toISOString()
  }
  if (depth > 16) {
    return '[TRUNCATED]'
  }
  if (typeof value === 'object') {
    if (seen.has(value)) {
      return '[CIRCULAR]'
    }
    seen.add(value)

    if (Array.isArray(value)) {
      return value.map((item) => sanitizeAuditValueInner(item, seen, depth + 1) ?? null)
    }

    const out: Record<string, Json | undefined> = {}
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_PATTERN.test(key)) {
        out[key] = '[REDACTED]'
      } else {
        out[key] = sanitizeAuditValueInner(val, seen, depth + 1) ?? null
      }
    }
    return out
  }
  return String(value)
}

export function sanitizeAuditValue(value: unknown): Json | null {
  return sanitizeAuditValueInner(value, new WeakSet<object>(), 0)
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

export async function safeWriteAuditLog(input: AuditLogInput): Promise<void> {
  try {
    await writeAuditLog(input)
  } catch (err) {
    console.error('[audit:write_failed]', {
      action: input.action,
      entityType: input.entityType,
      correlationId: input.correlationId ?? null,
      error: err instanceof Error ? err.message : String(err),
    })
  }
}
