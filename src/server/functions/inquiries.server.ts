import { z } from 'zod'
import { PERMISSIONS } from '@/lib/permissions'
import { writeAuditLog } from '@/server/audit'
import { AppError, NotFoundError, ValidationError } from '@/server/middleware/error'
import { createSupabaseAdminClient } from '@/server/supabase'
import type { InquiryStatus } from '@/types/domain'
import { requireStaffPermission } from './auth.server'
import type { StaffActionContext } from './rbac.server'

export interface PublicInquiryDTO {
  id: string
  inquiryCode: string
  inquiryType: string
  fullName: string
  email: string
  phone: string | null
  companyName: string | null
  subject: string
  message: string
  status: InquiryStatus
  assignedToId: string | null
  assignedToName: string | null
  createdAt: string
}

export const updateInquiryStatusSchema = z.object({
  inquiryId: z.string().uuid(),
  status: z.enum(['new', 'in_review', 'responded', 'qualified', 'closed', 'spam']),
  assignedTo: z.string().uuid().optional().nullable(),
  note: z.string().trim().max(500).optional(),
})

export async function listInquiriesHandler(ctx: StaffActionContext): Promise<{
  items: PublicInquiryDTO[]
  staffMembers: Array<{ id: string; fullName: string }>
}> {
  requireStaffPermission(ctx, PERMISSIONS.INQUIRIES_VIEW)
  const admin = createSupabaseAdminClient()

  const [inqRes, staffRes] = await Promise.all([
    admin
      .from('public_inquiries')
      .select('*, platform_users!public_inquiries_assigned_to_fkey(full_name)')
      .order('created_at', { ascending: false })
      .limit(200),
    admin
      .from('platform_users')
      .select('id, full_name')
      .eq('is_active', true)
      .eq('status', 'active')
      .order('full_name'),
  ])

  if (inqRes.error) {
    throw new AppError(`Failed to load public inquiries: ${inqRes.error.message}`, {
      statusCode: 500,
      code: 'INQUIRIES_LIST_FAILED',
    })
  }

  return {
    items: (inqRes.data ?? []).map((row) => {
      const assignee = Array.isArray(row.platform_users)
        ? row.platform_users[0]
        : row.platform_users
      return {
        id: row.id,
        inquiryCode: row.inquiry_code,
        inquiryType: row.inquiry_type,
        fullName: row.full_name,
        email: row.email,
        phone: row.phone,
        companyName: row.company_name,
        subject: row.subject,
        message: row.message,
        status: row.status as InquiryStatus,
        assignedToId: row.assigned_to,
        assignedToName: assignee?.full_name ?? null,
        createdAt: row.created_at,
      }
    }),
    staffMembers: (staffRes.data ?? []).map((u) => ({
      id: u.id,
      fullName: u.full_name,
    })),
  }
}

export async function updateInquiryStatusHandler(
  ctx: StaffActionContext,
  rawInput: unknown,
): Promise<{ inquiryId: string; status: InquiryStatus }> {
  requireStaffPermission(ctx, PERMISSIONS.INQUIRIES_MANAGE)
  const parsed = updateInquiryStatusSchema.safeParse(rawInput)
  if (!parsed.success) {
    throw new ValidationError('Invalid inquiry update payload.', parsed.error.flatten())
  }
  const input = parsed.data
  const admin = createSupabaseAdminClient()

  const { data: existing } = await admin
    .from('public_inquiries')
    .select('id, status')
    .eq('id', input.inquiryId)
    .maybeSingle()

  if (!existing) throw new NotFoundError('Public inquiry was not found.')

  await admin
    .from('public_inquiries')
    .update({
      status: input.status,
      assigned_to: input.assignedTo === undefined ? undefined : input.assignedTo,
    })
    .eq('id', existing.id)

  await admin.from('inquiry_history').insert({
    inquiry_id: existing.id,
    from_status: existing.status,
    to_status: input.status,
    note: input.note ?? null,
    changed_by: ctx.platformUser.id,
  })

  await writeAuditLog({
    actorPlatformUserId: ctx.platformUser.id,
    actorRoleCode: ctx.roles[0]?.code ?? null,
    action: 'inquiries.status_updated',
    moduleCode: 'inquiries',
    entityType: 'public_inquiry',
    entityId: existing.id,
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
    correlationId: ctx.correlationId,
    beforeData: { status: existing.status },
    afterData: { status: input.status },
  })

  return { inquiryId: existing.id, status: input.status }
}
