import { z } from 'zod'
import { PERMISSIONS } from '@/lib/permissions'
import { sanitizePostgrestSearchTerm } from '@/lib/url-safety'
import { writeAuditLog } from '@/server/audit'
import {
  AppError,
  AuthorizationError,
  NotFoundError,
  ValidationError,
} from '@/server/middleware/error'
import {
  dispatchNotificationEvent,
  resolveActiveStaffIdsWithPermission,
} from '@/server/notifications/dispatcher'
import {
  assertEmailAvailableForProvisioning,
  PUBLIC_SUPER_ADMIN_ROLE_ID,
  provisionOperationalWorkspaceAdmin,
  splitContactName,
  type WorkspaceProvisioningResult,
} from '@/server/services/workspace-provisioning.server'
import { createSupabaseAdminClient } from '@/server/supabase'
import type { DeploymentMode, PaginatedResult, RegistrationStatus } from '@/types/domain'
import { requireStaffPermission } from './auth.server'
import type { StaffActionContext } from './rbac.server'

export interface RegistrationRequestListItem {
  id: string
  requestCode: string
  companyName: string
  contactName: string
  email: string
  phone: string
  countryName: string | null
  employeeCountRange: string | null
  status: RegistrationStatus
  approvedTenantId: string | null
  tenantSchemaName: string | null
  reviewedAt: string | null
  createdAt: string
}

export interface RegistrationRequestDetail {
  id: string
  requestCode: string
  companyName: string
  firstName: string
  lastName: string
  contactName: string
  email: string
  phone: string
  country: { id: string; iso2: string; name: string } | null
  desiredPlan: { id: string; code: string; name: string; slug: string } | null
  employeeCountRange: string | null
  additionalNotes: string | null
  status: RegistrationStatus
  rejectionReason: string | null
  reviewedBy: { id: string; fullName: string; email: string } | null
  reviewedAt: string | null
  approvedTenantId: string | null
  tenantSchemaName: string | null
  sourceIp: string | null
  createdAt: string
  updatedAt: string
  activities: Array<{ id: string; code: string; name: string }>
  products: Array<{ id: string; code: string; name: string; slug: string }>
  history: Array<{
    id: string
    fromStatus: string | null
    toStatus: string
    note: string | null
    changedByName: string | null
    createdAt: string
  }>
}

export const listRegistrationsQuerySchema = z
  .object({
    status: z
      .enum(['pending', 'under_review', 'approved', 'rejected', 'cancelled', 'all'])
      .optional(),
    search: z.string().trim().optional(),
    page: z.number().int().min(1).default(1),
    pageSize: z.number().int().min(1).max(100).default(25),
  })
  .default({ page: 1, pageSize: 25 })

export const markUnderReviewSchema = z.object({
  requestId: z.string().uuid(),
  note: z.string().trim().max(500).optional(),
})

export const approveRegistrationSchema = z.object({
  requestId: z.string().uuid(),
  deploymentMode: z
    .enum(['manual_pending', 'shared_schema', 'dedicated_schema', 'dedicated_db'])
    .default('dedicated_schema'),
})

export const rejectRegistrationSchema = z.object({
  requestId: z.string().uuid(),
  rejectionReason: z
    .string()
    .trim()
    .min(3, 'Please provide a clear reason for rejecting this registration request.')
    .max(1000),
})

async function emitRegistrationNotificationBestEffort(params: {
  eventType: 'registration.approved' | 'registration.rejected'
  entityId: string
  actionUrl: string
  severity: 'success' | 'warning'
  payload: Record<string, unknown>
}): Promise<void> {
  try {
    const recipientPlatformUserIds = await resolveActiveStaffIdsWithPermission(
      PERMISSIONS.REGISTRATIONS_APPROVE,
    )
    await dispatchNotificationEvent({
      eventType: params.eventType,
      entityType: 'tenant_registration_requests',
      entityId: params.entityId,
      severity: params.severity,
      actionUrl: params.actionUrl,
      recipientPlatformUserIds,
      payload: params.payload,
    })
  } catch (err) {
    console.error('[registrations] Failed to dispatch notification:', err)
  }
}

export async function listRegistrationRequestsHandler(
  ctx: StaffActionContext,
  rawQuery?: unknown,
): Promise<PaginatedResult<RegistrationRequestListItem>> {
  requireStaffPermission(ctx, PERMISSIONS.REGISTRATIONS_VIEW)

  const parsed = listRegistrationsQuerySchema.safeParse(rawQuery)
  if (!parsed.success) {
    throw new ValidationError('Invalid registration filter parameters.', parsed.error.flatten())
  }
  const query = parsed.data
  const admin = createSupabaseAdminClient()

  let dbQuery = admin
    .from('tenant_registration_requests')
    .select(
      'id, request_code, company_name, contact_name, email, phone, employee_count_range, status, approved_tenant_id, tenant_schema_name, reviewed_at, created_at, countries(name)',
      { count: 'exact' },
    )

  if (query.status && query.status !== 'all') {
    dbQuery = dbQuery.eq('status', query.status)
  }
  if (query.search && query.search.length > 0) {
    const term = sanitizePostgrestSearchTerm(query.search)
    if (term.length > 0) {
      dbQuery = dbQuery.or(
        `company_name.ilike.%${term}%,request_code.ilike.%${term}%,email.ilike.%${term}%,contact_name.ilike.%${term}%`,
      )
    }
  }

  const from = (query.page - 1) * query.pageSize
  const to = from + query.pageSize - 1

  const { data, error, count } = await dbQuery
    .order('created_at', { ascending: false })
    .range(from, to)

  if (error) {
    throw new AppError(`Failed to load registration requests: ${error.message}`, {
      statusCode: 500,
      code: 'REGISTRATIONS_LIST_FAILED',
    })
  }

  return {
    items: (data ?? []).map((row) => {
      const country = Array.isArray(row.countries) ? row.countries[0] : row.countries
      return {
        id: row.id,
        requestCode: row.request_code,
        companyName: row.company_name,
        contactName: row.contact_name,
        email: row.email,
        phone: row.phone,
        countryName: country?.name ?? null,
        employeeCountRange: row.employee_count_range,
        status: row.status as RegistrationStatus,
        approvedTenantId: row.approved_tenant_id,
        tenantSchemaName: row.tenant_schema_name,
        reviewedAt: row.reviewed_at,
        createdAt: row.created_at,
      }
    }),
    total: count ?? 0,
    page: query.page,
    pageSize: query.pageSize,
  }
}

export async function getRegistrationDetailHandler(
  ctx: StaffActionContext,
  rawRequestId: unknown,
): Promise<RegistrationRequestDetail> {
  requireStaffPermission(ctx, PERMISSIONS.REGISTRATIONS_VIEW)

  const idParsed = z.string().uuid().safeParse(rawRequestId)
  if (!idParsed.success) {
    throw new ValidationError('Invalid registration request ID.')
  }
  const requestId = idParsed.data
  const admin = createSupabaseAdminClient()

  const { data: reqRow, error: reqError } = await admin
    .from('tenant_registration_requests')
    .select(
      '*, countries(id, iso2, name), platform_users!tenant_registration_requests_reviewed_by_fkey(id, full_name, email)',
    )
    .eq('id', requestId)
    .maybeSingle()

  if (reqError) {
    throw new AppError(`Unable to load registration detail: ${reqError.message}`, {
      statusCode: 500,
      code: 'REGISTRATION_DETAIL_FAILED',
    })
  }
  if (!reqRow) {
    throw new NotFoundError('Registration request was not found.')
  }

  const [actRes, prodRes, histRes, planRes] = await Promise.all([
    admin
      .from('tenant_registration_request_activities')
      .select('business_activities(id, code, name)')
      .eq('request_id', requestId),
    admin
      .from('tenant_registration_request_products')
      .select('products(id, code, name, slug)')
      .eq('request_id', requestId),
    admin
      .from('tenant_registration_request_history')
      .select('id, from_status, to_status, note, created_at, platform_users(full_name)')
      .eq('request_id', requestId)
      .order('created_at', { ascending: true }),
    reqRow.desired_plan_id
      ? admin
          .from('plans')
          .select('id, code, name, slug')
          .eq('id', reqRow.desired_plan_id)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ])

  const country = Array.isArray(reqRow.countries) ? reqRow.countries[0] : reqRow.countries
  const reviewer = Array.isArray(reqRow.platform_users)
    ? reqRow.platform_users[0]
    : reqRow.platform_users
  const { firstName, lastName } = splitContactName(
    reqRow.first_name,
    reqRow.last_name,
    reqRow.contact_name,
  )

  return {
    id: reqRow.id,
    requestCode: reqRow.request_code,
    companyName: reqRow.company_name,
    firstName,
    lastName,
    contactName: reqRow.contact_name,
    email: reqRow.email,
    phone: reqRow.phone,
    country: country ? { id: country.id, iso2: country.iso2, name: country.name } : null,
    desiredPlan: planRes.data
      ? {
          id: planRes.data.id,
          code: planRes.data.code,
          name: planRes.data.name,
          slug: planRes.data.slug,
        }
      : null,
    employeeCountRange: reqRow.employee_count_range,
    additionalNotes: reqRow.additional_notes,
    status: reqRow.status as RegistrationStatus,
    rejectionReason: reqRow.rejection_reason,
    reviewedBy: reviewer
      ? { id: reviewer.id, fullName: reviewer.full_name, email: reviewer.email }
      : null,
    reviewedAt: reqRow.reviewed_at,
    approvedTenantId: reqRow.approved_tenant_id,
    tenantSchemaName: reqRow.tenant_schema_name,
    sourceIp: reqRow.source_ip ? String(reqRow.source_ip) : null,
    createdAt: reqRow.created_at,
    updatedAt: reqRow.updated_at,
    activities: (actRes.data ?? [])
      .map((a) =>
        Array.isArray(a.business_activities) ? a.business_activities[0] : a.business_activities,
      )
      .filter((a): a is { id: string; code: string; name: string } => Boolean(a)),
    products: (prodRes.data ?? [])
      .map((p) => (Array.isArray(p.products) ? p.products[0] : p.products))
      .filter((p): p is { id: string; code: string; name: string; slug: string } => Boolean(p)),
    history: (histRes.data ?? []).map((h) => {
      const actor = Array.isArray(h.platform_users) ? h.platform_users[0] : h.platform_users
      return {
        id: h.id,
        fromStatus: h.from_status,
        toStatus: h.to_status,
        note: h.note,
        changedByName: actor?.full_name ?? null,
        createdAt: h.created_at,
      }
    }),
  }
}

export async function markRegistrationUnderReviewHandler(
  ctx: StaffActionContext,
  rawInput: unknown,
): Promise<{ requestId: string; status: 'under_review' }> {
  if (
    !ctx.permissions.has(PERMISSIONS.REGISTRATIONS_APPROVE) &&
    !ctx.permissions.has(PERMISSIONS.REGISTRATIONS_REJECT)
  ) {
    throw new AuthorizationError(
      'Only sys_admin or app_owner staff can move a registration request into review.',
      'PERMISSION_DENIED',
    )
  }

  const parsed = markUnderReviewSchema.safeParse(rawInput)
  if (!parsed.success) {
    throw new ValidationError('Invalid review payload.', parsed.error.flatten())
  }
  const { requestId, note } = parsed.data
  const admin = createSupabaseAdminClient()

  const { data: existing, error: fetchError } = await admin
    .from('tenant_registration_requests')
    .select('id, status')
    .eq('id', requestId)
    .maybeSingle()

  if (fetchError || !existing) {
    throw new NotFoundError('Registration request was not found.')
  }
  if (existing.status !== 'pending') {
    throw new ValidationError(
      `Only pending requests can enter under_review (current status: ${existing.status}).`,
    )
  }

  const { error: updateErr } = await admin
    .from('tenant_registration_requests')
    .update({ status: 'under_review', reviewed_by: ctx.platformUser.id })
    .eq('id', requestId)
    .eq('status', 'pending')

  if (updateErr) {
    throw new AppError(`Failed to update registration status: ${updateErr.message}`, {
      statusCode: 500,
      code: 'REGISTRATION_REVIEW_FAILED',
    })
  }

  await admin.from('tenant_registration_request_history').insert({
    request_id: requestId,
    from_status: 'pending',
    to_status: 'under_review',
    note: note ?? 'Marked under review by platform administrator.',
    changed_by: ctx.platformUser.id,
  })

  await writeAuditLog({
    actorPlatformUserId: ctx.platformUser.id,
    actorRoleCode: ctx.roles[0]?.code ?? null,
    action: 'registration.under_review',
    moduleCode: 'registrations',
    entityType: 'tenant_registration_request',
    entityId: requestId,
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
    correlationId: ctx.correlationId,
    beforeData: { status: 'pending' },
    afterData: { status: 'under_review', note: note ?? null },
  })

  return { requestId, status: 'under_review' }
}

export async function approveRegistrationRequestHandler(
  ctx: StaffActionContext,
  rawInput: unknown,
): Promise<{
  tenantId: string
  tenantCode: string
  tenantSchemaName: string
  requestStatus: 'approved'
  wasAlreadyApproved: boolean
  deploymentMode: DeploymentMode
  provisioning: WorkspaceProvisioningResult
}> {
  requireStaffPermission(ctx, PERMISSIONS.REGISTRATIONS_APPROVE)

  const parsed = approveRegistrationSchema.safeParse(rawInput)
  if (!parsed.success) {
    throw new ValidationError('Invalid approval input.', parsed.error.flatten())
  }
  const { requestId, deploymentMode } = parsed.data
  const admin = createSupabaseAdminClient()

  const { data: reqRow, error: reqFetchError } = await admin
    .from('tenant_registration_requests')
    .select(
      'id, request_code, status, company_name, first_name, last_name, contact_name, email, phone, country_id',
    )
    .eq('id', requestId)
    .maybeSingle()

  if (reqFetchError) {
    throw new AppError(`Failed to load registration request: ${reqFetchError.message}`, {
      statusCode: 500,
      code: 'REGISTRATION_FETCH_FAILED',
    })
  }
  if (!reqRow) {
    throw new NotFoundError(`Registration request ${requestId} was not found.`)
  }

  if (reqRow.status !== 'approved') {
    await assertEmailAvailableForProvisioning(reqRow.email)
  }

  const { data, error } = await admin.rpc('approve_tenant_registration', {
    p_request_id: requestId,
    p_actor_platform_user_id: ctx.platformUser.id,
    p_deployment_mode: deploymentMode,
  })

  if (error) {
    if (error.code === '42501') {
      throw new AuthorizationError(error.message, 'PERMISSION_DENIED')
    }
    if (error.code === 'P0002') {
      throw new NotFoundError(error.message)
    }
    if (error.code === '22023') {
      throw new ValidationError(error.message)
    }
    throw new AppError(`Failed to approve registration request: ${error.message}`, {
      statusCode: 500,
      code: 'REGISTRATION_APPROVE_FAILED',
    })
  }

  const row = Array.isArray(data) ? data[0] : data
  if (!row || !row.tenant_schema_name) {
    throw new AppError('Approval RPC returned empty result or missing tenant_schema_name.', {
      statusCode: 500,
      code: 'REGISTRATION_APPROVE_EMPTY',
    })
  }

  const { firstName, lastName } = splitContactName(
    reqRow.first_name,
    reqRow.last_name,
    reqRow.contact_name,
  )

  const provisioning = await provisionOperationalWorkspaceAdmin({
    tenantId: row.tenant_id,
    tenantCode: row.tenant_code,
    tenantSchemaName: row.tenant_schema_name,
    companyName: reqRow.company_name,
    firstName,
    lastName,
    email: reqRow.email,
    phone: reqRow.phone,
    bluewaveCountryId: reqRow.country_id,
    requestCode: reqRow.request_code,
  })

  if (!row.was_already_approved || !provisioning.alreadyProvisioned) {
    await writeAuditLog({
      actorPlatformUserId: ctx.platformUser.id,
      actorRoleCode: ctx.roles[0]?.code ?? null,
      action: 'registration.approved',
      moduleCode: 'registrations',
      entityType: 'tenant_registration_request',
      entityId: requestId,
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      correlationId: ctx.correlationId,
      afterData: {
        tenantId: row.tenant_id,
        tenantCode: row.tenant_code,
        tenantSchemaName: row.tenant_schema_name,
        deploymentMode,
        authUserId: provisioning.authUserId,
        companyId: provisioning.companyId,
        branchId: provisioning.branchId,
        employeeId: provisioning.employeeId,
        employeeNumber: provisioning.employeeNumber,
        roleId: PUBLIC_SUPER_ADMIN_ROLE_ID,
      },
    })

    await emitRegistrationNotificationBestEffort({
      eventType: 'registration.approved',
      entityId: requestId,
      actionUrl: `/admin/tenants/${row.tenant_id}`,
      severity: 'success',
      payload: {
        requestId,
        requestCode: reqRow.request_code,
        companyName: reqRow.company_name,
        tenantId: row.tenant_id,
        tenantCode: row.tenant_code,
        tenantSchemaName: row.tenant_schema_name,
        deploymentMode,
        employeeNumber: provisioning.employeeNumber,
      },
    })
  }

  return {
    tenantId: row.tenant_id,
    tenantCode: row.tenant_code,
    tenantSchemaName: row.tenant_schema_name,
    requestStatus: 'approved',
    wasAlreadyApproved: Boolean(row.was_already_approved),
    deploymentMode,
    provisioning,
  }
}

export async function rejectRegistrationRequestHandler(
  ctx: StaffActionContext,
  rawInput: unknown,
): Promise<{ requestId: string; requestStatus: 'rejected' }> {
  requireStaffPermission(ctx, PERMISSIONS.REGISTRATIONS_REJECT)

  const parsed = rejectRegistrationSchema.safeParse(rawInput)
  if (!parsed.success) {
    throw new ValidationError('Rejection reason is required.', parsed.error.flatten())
  }
  const { requestId, rejectionReason } = parsed.data
  const admin = createSupabaseAdminClient()

  const { data, error } = await admin.rpc('reject_tenant_registration', {
    p_request_id: requestId,
    p_actor_platform_user_id: ctx.platformUser.id,
    p_rejection_reason: rejectionReason,
  })

  if (error) {
    if (error.code === '42501') {
      throw new AuthorizationError(error.message, 'PERMISSION_DENIED')
    }
    if (error.code === 'P0002') {
      throw new NotFoundError(error.message)
    }
    if (error.code === '22023') {
      throw new ValidationError(error.message)
    }
    throw new AppError(`Failed to reject registration request: ${error.message}`, {
      statusCode: 500,
      code: 'REGISTRATION_REJECT_FAILED',
    })
  }

  const row = Array.isArray(data) ? data[0] : data
  await writeAuditLog({
    actorPlatformUserId: ctx.platformUser.id,
    actorRoleCode: ctx.roles[0]?.code ?? null,
    action: 'registration.rejected',
    moduleCode: 'registrations',
    entityType: 'tenant_registration_request',
    entityId: requestId,
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
    correlationId: ctx.correlationId,
    afterData: {
      rejectionReason,
    },
  })

  const { data: rejectedMeta } = await admin
    .from('tenant_registration_requests')
    .select('company_name, request_code')
    .eq('id', requestId)
    .maybeSingle()

  await emitRegistrationNotificationBestEffort({
    eventType: 'registration.rejected',
    entityId: requestId,
    actionUrl: `/admin/registrations/${requestId}`,
    severity: 'warning',
    payload: {
      requestId,
      requestCode: rejectedMeta?.request_code ?? null,
      companyName: rejectedMeta?.company_name ?? null,
      rejectionReason,
    },
  })

  return {
    requestId: row?.request_id ?? requestId,
    requestStatus: 'rejected',
  }
}
