import crypto from 'node:crypto'
import { addMinutes } from 'date-fns'
import { z } from 'zod'
import { hasPermission, PERMISSIONS } from '@/lib/permissions'
import { writeAuditLog } from '@/server/audit'
import {
  AppError,
  AuthorizationError,
  NotFoundError,
  ValidationError,
} from '@/server/middleware/error'
import { createSupabaseAdminClient } from '@/server/supabase'
import type { SupportTicketStatus } from '@/types/domain'
import { requireStaffPermission } from './auth.server'
import type { StaffActionContext } from './rbac.server'

export interface SupportTicketListItem {
  id: string
  ticketNumber: string
  subject: string
  status: SupportTicketStatus
  categoryName: string
  priorityCode: string
  priorityName: string
  tenantId: string | null
  companyName: string | null
  requesterName: string
  requesterEmail: string
  assignedToId: string | null
  assignedToName: string | null
  firstResponseDueAt: string | null
  resolutionDueAt: string | null
  slaBreached: boolean
  createdAt: string
}

export interface SupportTicketMessageDTO {
  id: string
  authorType: 'staff' | 'customer' | 'system'
  authorName: string
  body: string
  isInternalNote: boolean
  createdAt: string
}

export interface SupportTicketDetailDTO extends SupportTicketListItem {
  messages: SupportTicketMessageDTO[]
  assignments: Array<{
    id: string
    toName: string | null
    note: string | null
    createdAt: string
  }>
  staffMembers: Array<{ id: string; fullName: string; email: string }>
}

export interface CustomerTicketPayloadDTO {
  id: string
  ticketNumber: string
  subject: string
  status: SupportTicketStatus
  messages: Array<{
    id: string
    authorType: 'staff' | 'customer' | 'system'
    authorName: string
    body: string
    createdAt: string
  }>
}

export const createTicketSchema = z.object({
  tenantId: z.string().uuid().optional().nullable(),
  categoryId: z.string().uuid(),
  priorityId: z.string().uuid(),
  subject: z.string().trim().min(3).max(200),
  requesterName: z.string().trim().min(2).max(120),
  requesterEmail: z.string().trim().email().toLowerCase(),
  initialMessage: z.string().trim().min(3).max(5000),
})

export const replyToTicketSchema = z.object({
  ticketId: z.string().uuid(),
  body: z.string().trim().min(1).max(5000),
  isInternalNote: z.boolean().default(false),
  nextStatus: z
    .enum(['open', 'assigned', 'in_progress', 'waiting_for_customer', 'resolved', 'closed'])
    .optional(),
})

export const assignTicketSchema = z.object({
  ticketId: z.string().uuid(),
  assignedTo: z.string().uuid().nullable(),
  note: z.string().trim().max(400).optional(),
})

export async function listTicketsHandler(ctx: StaffActionContext): Promise<{
  items: SupportTicketListItem[]
  categories: Array<{ id: string; code: string; name: string }>
  priorities: Array<{ id: string; code: string; name: string }>
  tenants: Array<{ id: string; tenantCode: string; companyName: string }>
}> {
  requireStaffPermission(ctx, PERMISSIONS.SUPPORT_VIEW)
  const admin = createSupabaseAdminClient()

  const [ticketsRes, catRes, prioRes, tenantsRes] = await Promise.all([
    admin
      .from('support_tickets')
      .select(
        '*, support_categories(name), support_priorities(code, name), tenants(company_name), platform_users!support_tickets_assigned_to_fkey(full_name)',
      )
      .order('created_at', { ascending: false })
      .limit(200),
    admin
      .from('support_categories')
      .select('id, code, name')
      .eq('is_active', true)
      .order('display_order'),
    admin
      .from('support_priorities')
      .select('id, code, name')
      .eq('is_active', true)
      .order('severity_rank'),
    admin
      .from('tenants')
      .select('id, tenant_code, company_name')
      .is('deleted_at', null)
      .order('company_name'),
  ])

  if (ticketsRes.error) {
    throw new AppError(`Failed to load support tickets: ${ticketsRes.error.message}`, {
      statusCode: 500,
      code: 'SUPPORT_LIST_FAILED',
    })
  }

  return {
    items: (ticketsRes.data ?? []).map((t) => {
      const cat = Array.isArray(t.support_categories)
        ? t.support_categories[0]
        : t.support_categories
      const prio = Array.isArray(t.support_priorities)
        ? t.support_priorities[0]
        : t.support_priorities
      const tenant = Array.isArray(t.tenants) ? t.tenants[0] : t.tenants
      const assignee = Array.isArray(t.platform_users) ? t.platform_users[0] : t.platform_users
      return {
        id: t.id,
        ticketNumber: t.ticket_number,
        subject: t.subject,
        status: t.status as SupportTicketStatus,
        categoryName: cat?.name ?? 'General',
        priorityCode: prio?.code ?? 'normal',
        priorityName: prio?.name ?? 'Normal',
        tenantId: t.tenant_id,
        companyName: tenant?.company_name ?? null,
        requesterName: t.requester_name,
        requesterEmail: t.requester_email,
        assignedToId: t.assigned_to,
        assignedToName: assignee?.full_name ?? null,
        firstResponseDueAt: t.first_response_due_at,
        resolutionDueAt: t.resolution_due_at,
        slaBreached: t.sla_breached,
        createdAt: t.created_at,
      }
    }),
    categories: catRes.data ?? [],
    priorities: prioRes.data ?? [],
    tenants: (tenantsRes.data ?? []).map((t) => ({
      id: t.id,
      tenantCode: t.tenant_code,
      companyName: t.company_name,
    })),
  }
}

export async function getTicketDetailHandler(
  ctx: StaffActionContext,
  rawTicketId: unknown,
): Promise<SupportTicketDetailDTO> {
  requireStaffPermission(ctx, PERMISSIONS.SUPPORT_VIEW)
  const idParsed = z.string().uuid().safeParse(rawTicketId)
  if (!idParsed.success) throw new ValidationError('Invalid ticket ID.')
  const ticketId = idParsed.data
  const admin = createSupabaseAdminClient()

  const canSeeInternalNotes = hasPermission(ctx.permissions, PERMISSIONS.SUPPORT_INTERNAL_NOTES)

  let msgQuery = admin
    .from('support_ticket_messages')
    .select('*')
    .eq('ticket_id', ticketId)
    .order('created_at', { ascending: true })

  if (!canSeeInternalNotes) {
    msgQuery = msgQuery.eq('is_internal_note', false)
  }

  const [ticketRes, msgRes, assignRes, staffRes] = await Promise.all([
    admin
      .from('support_tickets')
      .select(
        '*, support_categories(name), support_priorities(code, name), tenants(company_name), platform_users!support_tickets_assigned_to_fkey(full_name)',
      )
      .eq('id', ticketId)
      .maybeSingle(),
    msgQuery,
    admin
      .from('support_assignments')
      .select(
        'id, note, created_at, platform_users!support_assignments_to_platform_user_id_fkey(full_name)',
      )
      .eq('ticket_id', ticketId)
      .order('created_at', { ascending: false }),
    admin
      .from('platform_users')
      .select('id, full_name, email')
      .eq('is_active', true)
      .eq('status', 'active')
      .order('full_name'),
  ])

  const t = ticketRes.data
  if (!t) throw new NotFoundError('Support ticket was not found.')

  const cat = Array.isArray(t.support_categories) ? t.support_categories[0] : t.support_categories
  const prio = Array.isArray(t.support_priorities) ? t.support_priorities[0] : t.support_priorities
  const tenant = Array.isArray(t.tenants) ? t.tenants[0] : t.tenants
  const assignee = Array.isArray(t.platform_users) ? t.platform_users[0] : t.platform_users

  return {
    id: t.id,
    ticketNumber: t.ticket_number,
    subject: t.subject,
    status: t.status as SupportTicketStatus,
    categoryName: cat?.name ?? 'General',
    priorityCode: prio?.code ?? 'normal',
    priorityName: prio?.name ?? 'Normal',
    tenantId: t.tenant_id,
    companyName: tenant?.company_name ?? null,
    requesterName: t.requester_name,
    requesterEmail: t.requester_email,
    assignedToId: t.assigned_to,
    assignedToName: assignee?.full_name ?? null,
    firstResponseDueAt: t.first_response_due_at,
    resolutionDueAt: t.resolution_due_at,
    slaBreached: t.sla_breached,
    createdAt: t.created_at,
    messages: (msgRes.data ?? []).map((m) => ({
      id: m.id,
      authorType: m.author_type as 'staff' | 'customer' | 'system',
      authorName: m.author_name,
      body: m.body,
      isInternalNote: m.is_internal_note,
      createdAt: m.created_at,
    })),
    assignments: (assignRes.data ?? []).map((a) => {
      const u = Array.isArray(a.platform_users) ? a.platform_users[0] : a.platform_users
      return {
        id: a.id,
        toName: u?.full_name ?? null,
        note: a.note,
        createdAt: a.created_at,
      }
    }),
    staffMembers: (staffRes.data ?? []).map((u) => ({
      id: u.id,
      fullName: u.full_name,
      email: u.email,
    })),
  }
}

export async function getCustomerTicketPayload(
  ticketId: string,
): Promise<CustomerTicketPayloadDTO> {
  const admin = createSupabaseAdminClient()

  const [{ data: ticket }, { data: messages }] = await Promise.all([
    admin
      .from('support_tickets')
      .select('id, ticket_number, subject, status')
      .eq('id', ticketId)
      .maybeSingle(),
    admin
      .from('support_ticket_messages')
      .select('id, author_type, author_name, body, created_at')
      .eq('ticket_id', ticketId)
      .eq('is_internal_note', false)
      .order('created_at', { ascending: true }),
  ])

  if (!ticket) throw new NotFoundError('Ticket was not found.')

  return {
    id: ticket.id,
    ticketNumber: ticket.ticket_number,
    subject: ticket.subject,
    status: ticket.status as SupportTicketStatus,
    messages: (messages ?? []).map((m) => ({
      id: m.id,
      authorType: m.author_type as 'staff' | 'customer' | 'system',
      authorName: m.author_name,
      body: m.body,
      createdAt: m.created_at,
    })),
  }
}

export async function createTicketHandler(
  ctx: StaffActionContext,
  rawInput: unknown,
): Promise<{
  ticketId: string
  ticketNumber: string
  firstResponseDueAt: string | null
  resolutionDueAt: string | null
}> {
  requireStaffPermission(ctx, PERMISSIONS.SUPPORT_MANAGE)
  const parsed = createTicketSchema.safeParse(rawInput)
  if (!parsed.success) {
    throw new ValidationError('Invalid support ticket payload.', parsed.error.flatten())
  }
  const input = parsed.data
  const admin = createSupabaseAdminClient()

  const { data: slaPolicy } = await admin
    .from('support_sla_policies')
    .select('id, first_response_minutes, resolution_minutes')
    .eq('priority_id', input.priorityId)
    .eq('is_active', true)
    .maybeSingle()

  const now = new Date()
  const firstDue = slaPolicy
    ? addMinutes(now, slaPolicy.first_response_minutes).toISOString()
    : null
  const resolutionDue = slaPolicy
    ? addMinutes(now, slaPolicy.resolution_minutes).toISOString()
    : null
  const ticketNumber = `BW-TKT-${now.getFullYear()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`

  const { data: ticket, error } = await admin
    .from('support_tickets')
    .insert({
      ticket_number: ticketNumber,
      tenant_id: input.tenantId ?? null,
      category_id: input.categoryId,
      priority_id: input.priorityId,
      sla_policy_id: slaPolicy?.id ?? null,
      subject: input.subject,
      requester_name: input.requesterName,
      requester_email: input.requesterEmail,
      status: 'open',
      first_response_due_at: firstDue,
      resolution_due_at: resolutionDue,
      created_by: ctx.platformUser.id,
    })
    .select('id, ticket_number, first_response_due_at, resolution_due_at')
    .single()

  if (error || !ticket) {
    throw new AppError(`Failed to create support ticket: ${error?.message ?? 'unknown'}`, {
      statusCode: 500,
      code: 'TICKET_CREATE_FAILED',
    })
  }

  await admin.from('support_ticket_messages').insert({
    ticket_id: ticket.id,
    author_type: 'customer',
    author_platform_user_id: null,
    author_name: input.requesterName,
    body: input.initialMessage,
    is_internal_note: false,
  })

  await writeAuditLog({
    actorPlatformUserId: ctx.platformUser.id,
    actorRoleCode: ctx.roles[0]?.code ?? null,
    action: 'support.ticket_created',
    moduleCode: 'support',
    entityType: 'support_ticket',
    entityId: ticket.id,
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
    correlationId: ctx.correlationId,
    afterData: { ticketNumber: ticket.ticket_number, subject: input.subject },
  })

  return {
    ticketId: ticket.id,
    ticketNumber: ticket.ticket_number,
    firstResponseDueAt: ticket.first_response_due_at,
    resolutionDueAt: ticket.resolution_due_at,
  }
}

export async function replyToTicketHandler(
  ctx: StaffActionContext,
  rawInput: unknown,
): Promise<{ messageId: string; status: SupportTicketStatus }> {
  requireStaffPermission(ctx, PERMISSIONS.SUPPORT_MANAGE)
  const parsed = replyToTicketSchema.safeParse(rawInput)
  if (!parsed.success) {
    throw new ValidationError('Invalid ticket reply payload.', parsed.error.flatten())
  }
  const input = parsed.data

  if (input.isInternalNote && !hasPermission(ctx.permissions, PERMISSIONS.SUPPORT_INTERNAL_NOTES)) {
    throw new AuthorizationError('Missing permission to write internal staff notes.')
  }

  const admin = createSupabaseAdminClient()
  const { data: ticket } = await admin
    .from('support_tickets')
    .select('id, status, first_responded_at')
    .eq('id', input.ticketId)
    .maybeSingle()

  if (!ticket) throw new NotFoundError('Support ticket was not found.')

  const { data: msg, error } = await admin
    .from('support_ticket_messages')
    .insert({
      ticket_id: ticket.id,
      author_type: 'staff',
      author_platform_user_id: ctx.platformUser.id,
      author_name: ctx.platformUser.fullName,
      body: input.body,
      is_internal_note: input.isInternalNote,
    })
    .select('id')
    .single()

  if (error || !msg) {
    throw new AppError(`Failed to post ticket message: ${error?.message ?? 'unknown'}`, {
      statusCode: 500,
      code: 'TICKET_REPLY_FAILED',
    })
  }

  const nextStatus =
    input.nextStatus ??
    (input.isInternalNote ? (ticket.status as SupportTicketStatus) : 'waiting_for_customer')

  const nowIso = new Date().toISOString()
  await admin
    .from('support_tickets')
    .update({
      status: nextStatus,
      first_responded_at:
        !input.isInternalNote && !ticket.first_responded_at ? nowIso : ticket.first_responded_at,
      resolved_at: nextStatus === 'resolved' ? nowIso : undefined,
      closed_at: nextStatus === 'closed' ? nowIso : undefined,
    })
    .eq('id', ticket.id)

  await writeAuditLog({
    actorPlatformUserId: ctx.platformUser.id,
    actorRoleCode: ctx.roles[0]?.code ?? null,
    action: input.isInternalNote ? 'support.internal_note_added' : 'support.reply_sent',
    moduleCode: 'support',
    entityType: 'support_ticket',
    entityId: ticket.id,
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
    correlationId: ctx.correlationId,
    afterData: { messageId: msg.id, isInternalNote: input.isInternalNote, nextStatus },
  })

  return { messageId: msg.id, status: nextStatus }
}

export async function assignTicketHandler(
  ctx: StaffActionContext,
  rawInput: unknown,
): Promise<{ ticketId: string; assignedTo: string | null }> {
  requireStaffPermission(ctx, PERMISSIONS.SUPPORT_MANAGE)
  const parsed = assignTicketSchema.safeParse(rawInput)
  if (!parsed.success) {
    throw new ValidationError('Invalid ticket assignment payload.', parsed.error.flatten())
  }
  const input = parsed.data
  const admin = createSupabaseAdminClient()

  const { data: ticket } = await admin
    .from('support_tickets')
    .select('id, assigned_to, status')
    .eq('id', input.ticketId)
    .maybeSingle()

  if (!ticket) throw new NotFoundError('Support ticket was not found.')

  await admin
    .from('support_tickets')
    .update({
      assigned_to: input.assignedTo,
      status: input.assignedTo && ticket.status === 'open' ? 'assigned' : ticket.status,
    })
    .eq('id', ticket.id)

  await admin.from('support_assignments').insert({
    ticket_id: ticket.id,
    from_platform_user_id: ticket.assigned_to,
    to_platform_user_id: input.assignedTo,
    assigned_by: ctx.platformUser.id,
    note: input.note ?? null,
  })

  await writeAuditLog({
    actorPlatformUserId: ctx.platformUser.id,
    actorRoleCode: ctx.roles[0]?.code ?? null,
    action: 'support.ticket_assigned',
    moduleCode: 'support',
    entityType: 'support_ticket',
    entityId: ticket.id,
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
    correlationId: ctx.correlationId,
    afterData: { assignedTo: input.assignedTo },
  })

  return { ticketId: ticket.id, assignedTo: input.assignedTo }
}
