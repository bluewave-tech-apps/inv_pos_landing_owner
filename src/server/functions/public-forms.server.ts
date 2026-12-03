import crypto from 'node:crypto'
import { format } from 'date-fns'
import {
  publicInquirySchema,
  workspaceRegistrationSchema,
  type PublicInquiryInput,
  type WorkspaceRegistrationInput,
} from '@/features/public/schemas'
import {
  resolveLocalizedText,
  translateActivityField,
  translateCountryName,
  translatePlanField,
  translateProductField,
} from '@/i18n'
import { PERMISSIONS } from '@/lib/permissions'
import type { UiLocale } from '@/stores/ui-store'
import { writeAuditLog } from '@/server/audit'
import { AppError, ConflictError, RateLimitError, ValidationError } from '@/server/middleware/error'
import {
  checkSlidingWindowRateLimit,
  type RateLimitBucket,
} from '@/server/middleware/rate-limit.server'
import {
  dispatchNotificationEvent,
  resolveActiveStaffIdsWithPermission,
} from '@/server/notifications/dispatcher'
import { getPrismaClient } from '@/server/prisma'
import { createSupabaseAdminClient, type BluewaveSupabaseClient } from '@/server/supabase'

const MIN_HUMAN_SUBMIT_AGE_MS = 1500
const MAX_CLOCK_SKEW_MS = 60_000
const UNKNOWN_CLIENT_FALLBACK = 'unknown-client'

export interface PublicFormRequestContext {
  correlationId: string
  ipAddress: string | null
  userAgent: string | null
  supabase?: BluewaveSupabaseClient
  rateLimitAppliedBucket?: RateLimitBucket
}

export interface WorkspaceFormCatalog {
  countries: Array<{
    id: string
    iso2: string
    name: string
    phoneCode: string | null
  }>
  businessActivities: Array<{
    id: string
    code: string
    name: string
    description: string | null
  }>
  products: Array<{
    id: string
    code: string
    name: string
    slug: string
    shortDescription: string
    productType: string
    status: string
  }>
  plans: Array<{
    id: string
    code: string
    name: string
    slug: string
    trialDays: number
  }>
}

export interface WorkspaceRegistrationResult {
  requestId: string
  requestCode: string
  status: 'pending'
}

export interface PublicInquiryResult {
  inquiryId: string
  inquiryCode: string
  status: 'new'
}

function generateReferenceCode(prefix: 'BW-REQ' | 'BW-INQ'): string {
  const datePart = format(new Date(), 'yyyyMMdd')
  const randomPart = crypto.randomBytes(4).toString('hex').toUpperCase().slice(0, 6)
  return `${prefix}-${datePart}-${randomPart}`
}

function assertNotBotSubmission(
  honeypot: string | undefined,
  formStartedAt: number | undefined,
  formRenderedAt: number | undefined,
): void {
  if (honeypot && honeypot.trim().length > 0) {
    throw new ValidationError('Submission rejected by automated spam protection.', {
      code: 'SPAM_DETECTED',
    })
  }

  const startedAt =
    typeof formStartedAt === 'number' && Number.isFinite(formStartedAt)
      ? formStartedAt
      : typeof formRenderedAt === 'number' && Number.isFinite(formRenderedAt)
        ? formRenderedAt
        : undefined

  if (startedAt !== undefined) {
    const now = Date.now()
    if (startedAt > now + MAX_CLOCK_SKEW_MS) {
      throw new ValidationError('Invalid form timing metadata.', { code: 'INVALID_TIMING' })
    }
    const elapsedMs = now - startedAt
    if (elapsedMs < MIN_HUMAN_SUBMIT_AGE_MS) {
      throw new ValidationError('Form submitted too quickly. Please review and try again.', {
        code: 'SUBMIT_TOO_FAST',
      })
    }
  }
}

function uniqueStrings(values: readonly string[]): string[] {
  return [...new Set(values)]
}

async function dispatchPublicFormNotificationBestEffort(params: {
  eventType: 'registration.submitted' | 'inquiry.submitted'
  entityType: 'tenant_registration_requests' | 'public_inquiries'
  entityId: string
  actionUrl: string
  permissionCode: string
  payload: Record<string, unknown>
}): Promise<void> {
  try {
    const recipientPlatformUserIds = await resolveActiveStaffIdsWithPermission(
      params.permissionCode,
    )
    await dispatchNotificationEvent({
      eventType: params.eventType,
      entityType: params.entityType,
      entityId: params.entityId,
      severity: 'info',
      actionUrl: params.actionUrl,
      recipientPlatformUserIds,
      payload: params.payload,
    })
  } catch (err) {
    // Notification delivery must never fail a valid public submission
    console.error('[public-forms] Failed to dispatch notification:', err)
  }
}

export async function loadWorkspaceFormCatalog(
  locale: UiLocale = 'en',
): Promise<WorkspaceFormCatalog> {
  const admin = createSupabaseAdminClient()

  const [countriesRes, activitiesRes, productsRes, plansRes] = await Promise.all([
    admin
      .from('countries')
      .select('id, iso2, name, phone_code')
      .eq('is_active', true)
      .order('name', { ascending: true }),
    admin
      .from('business_activities')
      .select('id, code, name, description')
      .eq('is_active', true)
      .order('display_order', { ascending: true }),
    admin
      .from('v_public_products')
      .select('id, code, name, slug, short_description, product_type, status, translations')
      .order('display_order', { ascending: true }),
    admin
      .from('v_public_plans')
      .select('id, code, name, slug, trial_days, translations')
      .order('display_order', { ascending: true }),
  ])

  if (countriesRes.error || activitiesRes.error || productsRes.error || plansRes.error) {
    throw new AppError('Unable to load workspace registration form catalog.', {
      statusCode: 500,
      code: 'FORM_CATALOG_LOAD_FAILED',
    })
  }

  return {
    countries: (countriesRes.data ?? []).map((c) => ({
      id: c.id,
      iso2: c.iso2,
      name: translateCountryName(locale, c.iso2, c.name),
      phoneCode: c.phone_code,
    })),
    businessActivities: (activitiesRes.data ?? []).map((a) => ({
      id: a.id,
      code: a.code,
      name: translateActivityField(locale, a.code, 'name', a.name),
      description:
        a.description !== null && a.description !== undefined
          ? translateActivityField(locale, a.code, 'description', a.description)
          : null,
    })),
    products: (productsRes.data ?? [])
      .filter((p): p is typeof p & { id: string; code: string; name: string; slug: string } =>
        Boolean(p.id && p.code && p.name && p.slug),
      )
      .map((p) => {
        const fallbackName = translateProductField(locale, p.code, 'name', p.name)
        const fallbackShort = translateProductField(
          locale,
          p.code,
          'shortDescription',
          p.short_description ?? '',
        )
        return {
          id: p.id,
          code: p.code,
          name:
            locale === 'ar'
              ? resolveLocalizedText(locale, fallbackName, p.translations, 'name')
              : p.name,
          slug: p.slug,
          shortDescription:
            locale === 'ar'
              ? resolveLocalizedText(locale, fallbackShort, p.translations, 'short_description')
              : (p.short_description ?? ''),
          productType: p.product_type ?? 'core_app',
          status: p.status ?? 'published',
        }
      }),
    plans: (plansRes.data ?? [])
      .filter((pl): pl is typeof pl & { id: string; code: string; name: string; slug: string } =>
        Boolean(pl.id && pl.code && pl.name && pl.slug),
      )
      .map((pl) => {
        const fallbackPlanName = translatePlanField(locale, pl.code, 'name', pl.name)
        return {
          id: pl.id,
          code: pl.code,
          name:
            locale === 'ar'
              ? resolveLocalizedText(locale, fallbackPlanName, pl.translations, 'name')
              : pl.name,
          slug: pl.slug,
          trialDays: pl.trial_days ?? 0,
        }
      }),
  }
}

export async function handleSubmitWorkspaceRegistration(
  rawInput: unknown,
  context: PublicFormRequestContext,
): Promise<WorkspaceRegistrationResult> {
  const clientIp = context.ipAddress ?? UNKNOWN_CLIENT_FALLBACK
  if (context.rateLimitAppliedBucket !== 'registration') {
    const ipVerdict = checkSlidingWindowRateLimit('registration', clientIp)
    if (!ipVerdict.allowed) {
      throw new RateLimitError(ipVerdict.retryAfterSeconds)
    }
  }

  const parsedResult = workspaceRegistrationSchema.safeParse(rawInput)
  if (!parsedResult.success) {
    throw new ValidationError(
      'Please check the workspace registration fields and try again.',
      parsedResult.error.flatten(),
    )
  }

  const input: WorkspaceRegistrationInput = parsedResult.data
  assertNotBotSubmission(input.honeypot, input.formStartedAt, input.formRenderedAt)

  const ipEmailVerdict = checkSlidingWindowRateLimit('registration', `${clientIp}:${input.email}`)
  if (!ipEmailVerdict.allowed) {
    throw new RateLimitError(ipEmailVerdict.retryAfterSeconds)
  }

  const emailVerdict = checkSlidingWindowRateLimit('registration', `email:${input.email}`)
  if (!emailVerdict.allowed) {
    throw new RateLimitError(emailVerdict.retryAfterSeconds)
  }

  const activityIds = uniqueStrings(input.activityIds)
  const productIds = uniqueStrings(input.productIds)
  const desiredPlanId = input.desiredPlanId?.trim() || null
  const employeeCountRange = input.employeeCountRange?.trim() || null
  const admin = createSupabaseAdminClient()

  const [countryRes, activitiesRes, productsRes, planRes] = await Promise.all([
    admin
      .from('countries')
      .select('id')
      .eq('id', input.countryId)
      .eq('is_active', true)
      .maybeSingle(),
    admin.from('business_activities').select('id').in('id', activityIds).eq('is_active', true),
    admin
      .from('products')
      .select('id')
      .in('id', productIds)
      .in('status', ['published', 'coming_soon'])
      .eq('is_public_visible', true)
      .is('deleted_at', null),
    desiredPlanId
      ? admin
          .from('plans')
          .select('id')
          .eq('id', desiredPlanId)
          .eq('status', 'published')
          .eq('is_public', true)
          .is('deleted_at', null)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ])

  if (countryRes.error || !countryRes.data) {
    throw new ValidationError('Selected country is invalid or inactive.', {
      field: 'countryId',
    })
  }
  if (activitiesRes.error || (activitiesRes.data?.length ?? 0) !== activityIds.length) {
    throw new ValidationError('One or more selected business activities are invalid or inactive.', {
      field: 'activityIds',
    })
  }
  if (productsRes.error || (productsRes.data?.length ?? 0) !== productIds.length) {
    throw new ValidationError('One or more selected products are unavailable for registration.', {
      field: 'productIds',
    })
  }
  if (desiredPlanId && (planRes.error || !planRes.data)) {
    throw new ValidationError('Selected plan is unavailable for registration.', {
      field: 'desiredPlanId',
    })
  }

  const requestCode = generateReferenceCode('BW-REQ')
  const contactName = `${input.firstName} ${input.lastName}`
  const prisma = getPrismaClient()

  const [existingEmployee, existingTenant, existingRequest] = await Promise.all([
    prisma.employees.findFirst({
      where: { email: { equals: input.email, mode: 'insensitive' } },
      select: { id: true },
    }),
    prisma.tenants.findFirst({
      where: {
        deleted_at: null,
        OR: [
          { email: { equals: input.email, mode: 'insensitive' } },
          { owner_email: { equals: input.email, mode: 'insensitive' } },
        ],
      },
      select: { id: true },
    }),
    prisma.tenant_registration_requests.findFirst({
      where: {
        email: { equals: input.email, mode: 'insensitive' },
        status: { in: ['pending', 'under_review', 'approved'] },
      },
      select: { id: true, status: true },
    }),
  ])

  if (existingEmployee || existingTenant) {
    throw new ConflictError('An account with this email already exists.')
  }
  if (existingRequest) {
    throw new ConflictError('A workspace request for this email is already pending or approved.')
  }

  const { data: insertedReq, error: insertError } = await admin
    .from('tenant_registration_requests')
    .insert({
      request_code: requestCode,
      company_name: input.companyName,
      first_name: input.firstName,
      last_name: input.lastName,
      contact_name: contactName,
      email: input.email,
      phone: input.phone,
      country_id: input.countryId,
      desired_plan_id: desiredPlanId,
      employee_count_range: employeeCountRange,
      additional_notes: input.additionalNotes?.trim() || null,
      status: 'pending',
      source_ip: context.ipAddress ?? null,
    })
    .select('id, request_code, status')
    .single()

  if (insertError || !insertedReq) {
    throw new AppError('Failed to persist workspace registration request.', {
      statusCode: 500,
      code: 'REGISTRATION_INSERT_FAILED',
    })
  }

  try {
    const { error: actError } = await admin.from('tenant_registration_request_activities').insert(
      activityIds.map((businessActivityId) => ({
        request_id: insertedReq.id,
        business_activity_id: businessActivityId,
      })),
    )
    if (actError) throw actError

    const { error: prodError } = await admin.from('tenant_registration_request_products').insert(
      productIds.map((productId) => ({
        request_id: insertedReq.id,
        product_id: productId,
      })),
    )
    if (prodError) throw prodError

    const { error: histError } = await admin.from('tenant_registration_request_history').insert({
      request_id: insertedReq.id,
      from_status: null,
      to_status: 'pending',
      note: 'Workspace registration submitted from public portal.',
      changed_by: null,
    })
    if (histError) throw histError
  } catch {
    await admin.from('tenant_registration_requests').delete().eq('id', insertedReq.id)
    throw new AppError('Failed to save workspace registration associations.', {
      statusCode: 500,
      code: 'REGISTRATION_RELATIONS_FAILED',
    })
  }

  await writeAuditLog({
    action: 'registration.submitted',
    moduleCode: 'registrations',
    entityType: 'tenant_registration_requests',
    entityId: insertedReq.id,
    ipAddress: context.ipAddress,
    userAgent: context.userAgent,
    correlationId: context.correlationId,
    afterData: {
      requestCode: insertedReq.request_code,
      companyName: input.companyName,
      firstName: input.firstName,
      lastName: input.lastName,
      contactName,
      email: input.email,
      countryId: input.countryId,
      desiredPlanId,
      activityCount: activityIds.length,
      productCount: productIds.length,
    },
  })

  await dispatchPublicFormNotificationBestEffort({
    eventType: 'registration.submitted',
    entityType: 'tenant_registration_requests',
    entityId: insertedReq.id,
    actionUrl: `/admin/registrations/${insertedReq.id}`,
    permissionCode: PERMISSIONS.REGISTRATIONS_APPROVE,
    payload: {
      requestId: insertedReq.id,
      requestCode: insertedReq.request_code,
      companyName: input.companyName,
      firstName: input.firstName,
      lastName: input.lastName,
      contactName,
      email: input.email,
      desiredPlanId,
    },
  })

  return {
    requestId: insertedReq.id,
    requestCode: insertedReq.request_code,
    status: 'pending',
  }
}

export async function handleSubmitPublicInquiry(
  rawInput: unknown,
  context: PublicFormRequestContext,
): Promise<PublicInquiryResult> {
  const clientIp = context.ipAddress ?? UNKNOWN_CLIENT_FALLBACK
  if (context.rateLimitAppliedBucket !== 'inquiry') {
    const ipVerdict = checkSlidingWindowRateLimit('inquiry', clientIp)
    if (!ipVerdict.allowed) {
      throw new RateLimitError(ipVerdict.retryAfterSeconds)
    }
  }

  const parsedResult = publicInquirySchema.safeParse(rawInput)
  if (!parsedResult.success) {
    throw new ValidationError(
      'Please check your inquiry details and try again.',
      parsedResult.error.flatten(),
    )
  }

  const input: PublicInquiryInput = parsedResult.data
  assertNotBotSubmission(input.honeypot, input.formStartedAt, input.formRenderedAt)

  const ipEmailVerdict = checkSlidingWindowRateLimit('inquiry', `${clientIp}:${input.email}`)
  if (!ipEmailVerdict.allowed) {
    throw new RateLimitError(ipEmailVerdict.retryAfterSeconds)
  }

  const emailVerdict = checkSlidingWindowRateLimit('inquiry', `email:${input.email}`)
  if (!emailVerdict.allowed) {
    throw new RateLimitError(emailVerdict.retryAfterSeconds)
  }

  const admin = createSupabaseAdminClient()
  const inquiryCode = generateReferenceCode('BW-INQ')

  const { data: insertedInq, error: insertError } = await admin
    .from('public_inquiries')
    .insert({
      inquiry_code: inquiryCode,
      inquiry_type: input.inquiryType,
      full_name: input.fullName,
      email: input.email,
      phone: input.phone?.trim() || null,
      company_name: input.companyName?.trim() || null,
      subject: input.subject,
      message: input.message,
      status: 'new',
      source_ip: context.ipAddress ?? null,
    })
    .select('id, inquiry_code, status')
    .single()

  if (insertError || !insertedInq) {
    throw new AppError('Failed to submit your inquiry. Please try again.', {
      statusCode: 500,
      code: 'INQUIRY_INSERT_FAILED',
    })
  }

  const { error: histError } = await admin.from('inquiry_history').insert({
    inquiry_id: insertedInq.id,
    from_status: null,
    to_status: 'new',
    note: `Public inquiry submitted (${input.inquiryType}).`,
    changed_by: null,
  })

  if (histError) {
    await admin.from('public_inquiries').delete().eq('id', insertedInq.id)
    throw new AppError('Failed to record inquiry history.', {
      statusCode: 500,
      code: 'INQUIRY_HISTORY_FAILED',
    })
  }

  await writeAuditLog({
    action: 'inquiry.submitted',
    moduleCode: 'inquiries',
    entityType: 'public_inquiries',
    entityId: insertedInq.id,
    ipAddress: context.ipAddress,
    userAgent: context.userAgent,
    correlationId: context.correlationId,
    afterData: {
      inquiryCode: insertedInq.inquiry_code,
      inquiryType: input.inquiryType,
      email: input.email,
      subject: input.subject,
    },
  })

  await dispatchPublicFormNotificationBestEffort({
    eventType: 'inquiry.submitted',
    entityType: 'public_inquiries',
    entityId: insertedInq.id,
    actionUrl: '/admin/inquiries',
    permissionCode: PERMISSIONS.INQUIRIES_VIEW,
    payload: {
      inquiryId: insertedInq.id,
      inquiryCode: insertedInq.inquiry_code,
      inquiryType: input.inquiryType,
      fullName: input.fullName,
      email: input.email,
      subject: input.subject,
    },
  })

  return {
    inquiryId: insertedInq.id,
    inquiryCode: insertedInq.inquiry_code,
    status: 'new',
  }
}
