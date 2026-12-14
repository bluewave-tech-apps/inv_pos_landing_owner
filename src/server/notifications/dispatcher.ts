import type { PermissionCode } from '@/lib/permissions'
import { getServerEnv } from '@/server/env'
import { createSupabaseAdminClient } from '@/server/supabase'
import type { Json } from '@/types/domain'

export async function resolveActiveStaffIdsWithPermission(
  permissionCode: PermissionCode | string,
): Promise<string[]> {
  const admin = createSupabaseAdminClient()

  const [{ data: activeUsers }, { data: permRow }] = await Promise.all([
    admin.from('platform_users').select('id').eq('is_active', true).eq('status', 'active'),
    admin.from('platform_permissions').select('id').eq('code', permissionCode).maybeSingle(),
  ])

  const activeUserIds = new Set((activeUsers ?? []).map((u) => u.id))
  if (activeUserIds.size === 0 || !permRow) {
    return []
  }

  const [{ data: rolePermRows }, { data: overrideRows }] = await Promise.all([
    admin
      .from('platform_role_permissions')
      .select('role_id, platform_roles!inner(id, is_active)')
      .eq('permission_id', permRow.id)
      .eq('platform_roles.is_active', true),
    admin
      .from('platform_user_permission_overrides')
      .select('platform_user_id, effect, expires_at')
      .eq('permission_id', permRow.id),
  ])

  const activeRoleIds = (rolePermRows ?? []).map((rp) => rp.role_id)
  const eligibleUserIds = new Set<string>()

  if (activeRoleIds.length > 0) {
    const { data: userRoleRows } = await admin
      .from('platform_user_roles')
      .select('platform_user_id')
      .in('role_id', activeRoleIds)

    for (const ur of userRoleRows ?? []) {
      if (activeUserIds.has(ur.platform_user_id)) {
        eligibleUserIds.add(ur.platform_user_id)
      }
    }
  }

  const nowMs = Date.now()
  for (const ov of overrideRows ?? []) {
    if (ov.expires_at && new Date(ov.expires_at).getTime() <= nowMs) {
      continue
    }
    if (!activeUserIds.has(ov.platform_user_id)) {
      continue
    }
    if (ov.effect === 'allow') {
      eligibleUserIds.add(ov.platform_user_id)
    } else if (ov.effect === 'deny') {
      eligibleUserIds.delete(ov.platform_user_id)
    }
  }

  return Array.from(eligibleUserIds)
}

export interface DispatchNotificationInput {
  eventType: string
  entityType?: string | null
  entityId?: string | null
  title?: string
  body?: string
  severity?: 'info' | 'success' | 'warning' | 'critical'
  actionUrl?: string | null
  payload?: Record<string, unknown>
  recipientPlatformUserIds?: string[]
  templateCode?: string
}

function renderTemplateText(tpl: string, vars: Record<string, unknown>): string {
  return tpl.replaceAll(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_match, key: string) => {
    const val = vars[key]
    return val === undefined || val === null ? '' : String(val)
  })
}

export async function dispatchNotificationEvent(input: DispatchNotificationInput): Promise<{
  eventId: string
  notificationId: string
  recipientCount: number
  deliveryCount: number
}> {
  const admin = createSupabaseAdminClient()
  const vars = input.payload ?? {}

  const { data: evt, error: evtErr } = await admin
    .from('notification_events')
    .insert({
      event_type: input.eventType,
      entity_type: input.entityType ?? null,
      entity_id: input.entityId ?? null,
      payload: vars as NonNullable<Json>,
      status: 'pending',
    })
    .select('id')
    .single()

  if (evtErr || !evt) {
    throw new Error(`Failed creating notification event: ${evtErr?.message ?? 'unknown'}`)
  }

  let tplQuery = admin.from('notification_templates').select('*').eq('is_active', true)
  tplQuery = input.templateCode
    ? tplQuery.eq('code', input.templateCode)
    : tplQuery.eq('event_type', input.eventType)

  const { data: tpl } = await tplQuery.limit(1).maybeSingle()

  const title =
    input.title ??
    (tpl ? renderTemplateText(tpl.subject_template, vars) : `Platform Event: ${input.eventType}`)
  const body =
    input.body ?? (tpl ? renderTemplateText(tpl.body_template, vars) : JSON.stringify(vars))

  const { data: notification, error: notifErr } = await admin
    .from('notifications')
    .insert({
      event_id: evt.id,
      template_id: tpl?.id ?? null,
      title,
      body,
      severity: input.severity ?? 'info',
      action_url: input.actionUrl ?? null,
      metadata: vars as NonNullable<Json>,
    })
    .select('id')
    .single()

  if (notifErr || !notification) {
    throw new Error(`Failed creating notification: ${notifErr?.message ?? 'unknown'}`)
  }

  // Resolve target active staff recipients
  let targetUsers: Array<{ id: string; email: string }> = []
  if (input.recipientPlatformUserIds === undefined) {
    const { data: recipients } = await admin
      .from('platform_users')
      .select('id, email')
      .eq('is_active', true)
      .eq('status', 'active')
    targetUsers = recipients ?? []
  } else if (input.recipientPlatformUserIds.length > 0) {
    const { data: recipients } = await admin
      .from('platform_users')
      .select('id, email')
      .eq('is_active', true)
      .eq('status', 'active')
      .in('id', input.recipientPlatformUserIds)
    targetUsers = recipients ?? []
  }

  let deliveryCount = 0
  if (targetUsers.length > 0) {
    await admin.from('notification_recipients').insert(
      targetUsers.map((u) => ({
        notification_id: notification.id,
        recipient_platform_user_id: u.id,
      })),
    )

    const { data: prefs } = await admin
      .from('notification_preferences')
      .select('platform_user_id, in_app_enabled, email_enabled')
      .eq('event_type', input.eventType)
      .in(
        'platform_user_id',
        targetUsers.map((u) => u.id),
      )

    const prefMap = new Map((prefs ?? []).map((p) => [p.platform_user_id, p]))
    const channels = tpl?.default_channels ?? ['in_app']
    let resendKey: string | undefined
    try {
      resendKey = getServerEnv().RESEND_API_KEY
    } catch {
      resendKey = process.env.RESEND_API_KEY
    }

    const logs: Array<{
      notification_id: string
      channel_code: 'in_app' | 'email'
      recipient_address: string
      status: 'queued' | 'sent' | 'failed' | 'skipped'
      provider_message_id?: string | null
    }> = []

    for (const user of targetUsers) {
      const p = prefMap.get(user.id)
      if (channels.includes('in_app') && (p?.in_app_enabled ?? true)) {
        logs.push({
          notification_id: notification.id,
          channel_code: 'in_app',
          recipient_address: user.id,
          status: 'sent',
          provider_message_id: `inapp_${notification.id.slice(0, 8)}`,
        })
      }
      if (channels.includes('email') && (p?.email_enabled ?? true)) {
        let emailStatus: 'queued' | 'sent' | 'failed' = 'queued'
        let msgId: string | null = null
        if (resendKey) {
          try {
            const safeSubject = title.replace(/[\r\n]+/g, ' ').trim()
            const resp = await fetch('https://api.resend.com/emails', {
              method: 'POST',
              signal: AbortSignal.timeout(10_000),
              headers: {
                Authorization: `Bearer ${resendKey}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({
                from: 'BlueWave Control Plane <noreply@bluewave.local>',
                to: [user.email],
                subject: safeSubject,
                text: body,
              }),
            })
            if (resp.ok) {
              const json = (await resp.json()) as { id?: string }
              emailStatus = 'sent'
              msgId = json.id ?? null
            } else {
              emailStatus = 'failed'
            }
          } catch {
            emailStatus = 'failed'
          }
        }
        logs.push({
          notification_id: notification.id,
          channel_code: 'email',
          recipient_address: user.email,
          status: emailStatus,
          provider_message_id: msgId,
        })
      }
    }

    if (logs.length > 0) {
      await admin.from('notification_delivery_logs').insert(logs)
      deliveryCount = logs.length
    }
  }

  await admin
    .from('notification_events')
    .update({
      status: 'dispatched',
      processed_at: new Date().toISOString(),
    })
    .eq('id', evt.id)

  return {
    eventId: evt.id,
    notificationId: notification.id,
    recipientCount: targetUsers.length,
    deliveryCount,
  }
}
