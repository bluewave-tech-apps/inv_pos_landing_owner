import { z } from 'zod'
import { PERMISSIONS } from '@/lib/permissions'
import { writeAuditLog } from '@/server/audit'
import { AppError, ValidationError } from '@/server/middleware/error'
import { createSupabaseAdminClient } from '@/server/supabase'
import { requireStaffPermission } from './auth.server'
import type { StaffActionContext } from './rbac.server'

export interface StaffNotificationDTO {
  recipientRowId: string
  notificationId: string
  title: string
  body: string
  severity: 'info' | 'success' | 'warning' | 'critical'
  actionUrl: string | null
  readAt: string | null
  createdAt: string
}

export interface NotificationTemplateDTO {
  id: string
  code: string
  name: string
  eventType: string
  subjectTemplate: string
  bodyTemplate: string
  defaultChannels: string[]
  isActive: boolean
}

export interface NotificationDeliveryLogDTO {
  id: string
  channelCode: string
  recipientAddress: string
  status: string
  attemptedAt: string
}

export const upsertNotificationTemplateSchema = z.object({
  id: z.string().uuid().optional(),
  code: z.string().trim().min(2).max(80),
  name: z.string().trim().min(2).max(160),
  eventType: z.string().trim().min(2).max(80),
  subjectTemplate: z.string().trim().min(2).max(240),
  bodyTemplate: z.string().trim().min(2).max(4000),
  defaultChannels: z
    .array(z.enum(['in_app', 'email']))
    .min(1)
    .default(['in_app', 'email']),
  isActive: z.boolean().default(true),
})

export async function listMyNotificationsHandler(ctx: StaffActionContext): Promise<{
  inbox: StaffNotificationDTO[]
  unreadCount: number
  templates: NotificationTemplateDTO[]
  deliveryLogs: NotificationDeliveryLogDTO[]
}> {
  requireStaffPermission(ctx, PERMISSIONS.NOTIFICATIONS_VIEW)
  const canManage = ctx.permissions.has(PERMISSIONS.NOTIFICATIONS_MANAGE)
  const admin = createSupabaseAdminClient()

  const [inboxRes, tplRes, logsRes] = await Promise.all([
    admin
      .from('notification_recipients')
      .select(
        'id, read_at, created_at, notifications(id, title, body, severity, action_url, created_at)',
      )
      .eq('recipient_platform_user_id', ctx.platformUser.id)
      .is('archived_at', null)
      .order('created_at', { ascending: false })
      .limit(100),
    canManage
      ? admin.from('notification_templates').select('*').order('code')
      : Promise.resolve({ data: [], error: null }),
    canManage
      ? admin
          .from('notification_delivery_logs')
          .select('*')
          .order('attempted_at', { ascending: false })
          .limit(100)
      : Promise.resolve({ data: [], error: null }),
  ])

  if (inboxRes.error) {
    throw new AppError(`Failed to load notifications: ${inboxRes.error.message}`, {
      statusCode: 500,
      code: 'NOTIFICATIONS_LIST_FAILED',
    })
  }

  const inbox: StaffNotificationDTO[] = (inboxRes.data ?? []).map((r) => {
    const n = Array.isArray(r.notifications) ? r.notifications[0] : r.notifications
    return {
      recipientRowId: r.id,
      notificationId: n?.id ?? '',
      title: n?.title ?? '',
      body: n?.body ?? '',
      severity: (n?.severity as 'info' | 'success' | 'warning' | 'critical') ?? 'info',
      actionUrl: n?.action_url ?? null,
      readAt: r.read_at,
      createdAt: n?.created_at ?? r.created_at,
    }
  })

  return {
    inbox,
    unreadCount: inbox.filter((i) => i.readAt === null).length,
    templates: (tplRes.data ?? []).map((t) => ({
      id: t.id,
      code: t.code,
      name: t.name,
      eventType: t.event_type,
      subjectTemplate: t.subject_template,
      bodyTemplate: t.body_template,
      defaultChannels: t.default_channels,
      isActive: t.is_active,
    })),
    deliveryLogs: (logsRes.data ?? []).map((d) => ({
      id: d.id,
      channelCode: d.channel_code,
      recipientAddress: d.recipient_address,
      status: d.status,
      attemptedAt: d.attempted_at,
    })),
  }
}

export async function markNotificationReadHandler(
  ctx: StaffActionContext,
  rawRecipientRowId: unknown,
): Promise<{ marked: boolean }> {
  requireStaffPermission(ctx, PERMISSIONS.NOTIFICATIONS_VIEW)
  const admin = createSupabaseAdminClient()

  if (rawRecipientRowId === 'ALL') {
    await admin
      .from('notification_recipients')
      .update({ read_at: new Date().toISOString() })
      .eq('recipient_platform_user_id', ctx.platformUser.id)
      .is('read_at', null)
    return { marked: true }
  }

  const parsed = z.string().uuid().safeParse(rawRecipientRowId)
  if (!parsed.success) throw new ValidationError('Invalid notification recipient ID.')

  await admin
    .from('notification_recipients')
    .update({ read_at: new Date().toISOString() })
    .eq('id', parsed.data)
    .eq('recipient_platform_user_id', ctx.platformUser.id)

  return { marked: true }
}

export async function upsertNotificationTemplateHandler(
  ctx: StaffActionContext,
  rawInput: unknown,
): Promise<{ templateId: string }> {
  requireStaffPermission(ctx, PERMISSIONS.NOTIFICATIONS_MANAGE)
  const parsed = upsertNotificationTemplateSchema.safeParse(rawInput)
  if (!parsed.success) {
    throw new ValidationError('Invalid notification template payload.', parsed.error.flatten())
  }
  const input = parsed.data
  const admin = createSupabaseAdminClient()

  const { data, error } = await admin
    .from('notification_templates')
    .upsert(
      {
        code: input.code,
        name: input.name,
        event_type: input.eventType,
        subject_template: input.subjectTemplate,
        body_template: input.bodyTemplate,
        default_channels: input.defaultChannels,
        is_active: input.isActive,
      },
      { onConflict: 'code' },
    )
    .select('id')
    .single()

  if (error || !data) {
    throw new AppError(`Failed to save notification template: ${error?.message ?? 'unknown'}`, {
      statusCode: 500,
      code: 'NOTIFICATION_TEMPLATE_FAILED',
    })
  }

  await writeAuditLog({
    actorPlatformUserId: ctx.platformUser.id,
    actorRoleCode: ctx.roles[0]?.code ?? null,
    action: 'notifications.template_upserted',
    moduleCode: 'notifications',
    entityType: 'notification_template',
    entityId: data.id,
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
    correlationId: ctx.correlationId,
    afterData: input,
  })

  return { templateId: data.id }
}
