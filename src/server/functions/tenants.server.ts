import { z } from 'zod'
import { PERMISSIONS } from '@/lib/permissions'
import { safeHttpUrlSchema, sanitizePostgrestSearchTerm } from '@/lib/url-safety'
import { safeWriteAuditLog, writeAuditLog } from '@/server/audit'
import { resolveTenantEntitlements } from '@/server/entitlements'
import {
  AppError,
  AuthorizationError,
  ConflictError,
  NotFoundError,
  ValidationError,
} from '@/server/middleware/error'
import {
  assertEmailAvailableForProvisioning,
  PUBLIC_SUPER_ADMIN_ROLE_ID,
  provisionOperationalWorkspaceAdmin,
  splitContactName,
  type WorkspaceProvisioningResult,
} from '@/server/services/workspace-provisioning.server'
import { createSupabaseAdminClient } from '@/server/supabase'
import type { DeploymentMode, PaginatedResult, TenantStatus } from '@/types/domain'
import { requireStaffPermission } from './auth.server'
import type { StaffActionContext } from './rbac.server'

export const TENANT_STATUS_VALUES = [
  'pending',
  'onboarding',
  'trial',
  'active',
  'past_due',
  'suspended',
  'cancelled',
  'archived',
] as const

export interface TenantListItem {
  id: string
  tenantCode: string
  slug: string
  tenantSchemaName: string | null
  companyName: string
  email: string
  status: TenantStatus
  defaultCurrencyCode: string
  countryName: string | null
  deploymentMode: DeploymentMode | null
  isPublicReference: boolean
  publicReferenceOptedOut: boolean
  registeredAt: string
}

export interface TenantDetailDTO {
  id: string
  tenantCode: string
  slug: string
  tenantSchemaName: string | null
  companyName: string
  legalName: string
  logoUrl: string | null
  email: string
  phone: string | null
  countryId: string | null
  countryName: string | null
  addressLine1: string | null
  addressLine2: string | null
  city: string | null
  postalCode: string | null
  taxRegistrationNumber: string | null
  timezone: string
  defaultCurrencyCode: string
  ownerName: string | null
  ownerEmail: string | null
  hasProvisionedOwner: boolean
  status: TenantStatus
  isPublicReference: boolean
  publicReferenceApprovedAt: string | null
  publicReferenceOptedOut: boolean
  publicWebsiteUrl: string | null
  registeredAt: string
  settings: {
    locale: string
    invoiceEmail: string | null
    autoRenewEnabled: boolean
    overagePolicyOverride: string | null
    allowMarketingShowcase: boolean
  } | null
  deployment: {
    id: string
    deploymentMode: DeploymentMode
    externalCompanyId: number | null
    databaseRef: string | null
    provisionStatus: string
    provisionedAt: string | null
    lastError: string | null
  } | null
  domains: Array<{
    id: string
    domain: string
    isPrimary: boolean
    verificationStatus: string
    verifiedAt: string | null
  }>
  contacts: Array<{
    id: string
    fullName: string
    email: string
    phone: string | null
    roleTitle: string | null
    isPrimaryOwner: boolean
    isBillingContact: boolean
    isTechnicalContact: boolean
  }>
  businessActivities: Array<{
    id: string
    code: string
    name: string
    isPrimary: boolean
  }>
  availableActivities: Array<{ id: string; code: string; name: string }>
  availableCountries: Array<{ id: string; iso2: string; name: string }>
  availableCurrencies: Array<{ code: string; name: string; symbol: string }>
  products: Array<{
    id: string
    productId: string
    code: string
    name: string
    status: string
    enabledAt: string | null
  }>
  onboardingSteps: Array<{
    id: string
    stepCode: string
    title: string
    status: string
    stepOrder: number
    completedAt: string | null
  }>
  statusHistory: Array<{
    id: string
    fromStatus: string | null
    toStatus: string
    reason: string | null
    changedByName: string | null
    createdAt: string
  }>
  deletionRequests: Array<{
    id: string
    reason: string
    status: string
    scheduledFor: string | null
    createdAt: string
  }>
  dataExports: Array<{
    id: string
    status: string
    storagePath: string | null
    expiresAt: string | null
    createdAt: string
  }>
}

export const listTenantsQuerySchema = z
  .object({
    status: z.enum([...TENANT_STATUS_VALUES, 'all']).optional(),
    search: z.string().trim().optional(),
    page: z.number().int().min(1).default(1),
    pageSize: z.number().int().min(1).max(100).default(25),
  })
  .default({ page: 1, pageSize: 25 })

export const createTenantSchema = z.object({
  companyName: z.string().trim().min(2).max(160),
  legalName: z.string().trim().min(2).max(160).optional(),
  email: z.string().trim().toLowerCase().email(),
  phone: z.string().trim().max(40).optional().nullable(),
  countryId: z.string().uuid().optional().nullable(),
  defaultCurrencyCode: z.string().trim().length(3).toUpperCase().default('USD'),
  timezone: z.string().trim().min(2).max(80).default('UTC'),
  ownerName: z.string().trim().min(2).max(120),
  ownerEmail: z.string().trim().toLowerCase().email(),
  deploymentMode: z
    .enum(['manual_pending', 'shared_schema', 'dedicated_schema', 'dedicated_db'])
    .default('dedicated_schema'),
})

export const provisionTenantWorkspaceSchema = z.object({
  tenantId: z.string().uuid(),
  ownerName: z.string().trim().min(2).max(120).optional(),
  ownerEmail: z.string().trim().toLowerCase().email().optional(),
})

const TENANT_DOMAIN_REGEX = /^(?=.{3,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/

export const updateTenantProfileSchema = z.object({
  tenantId: z.string().uuid(),
  companyName: z.string().trim().min(2).max(160),
  legalName: z.string().trim().min(2).max(160),
  email: z.string().trim().toLowerCase().email(),
  phone: z.string().trim().max(40).optional().nullable(),
  countryId: z.string().uuid().optional().nullable(),
  addressLine1: z.string().trim().max(200).optional().nullable(),
  addressLine2: z.string().trim().max(200).optional().nullable(),
  city: z.string().trim().max(100).optional().nullable(),
  postalCode: z.string().trim().max(40).optional().nullable(),
  taxRegistrationNumber: z.string().trim().max(80).optional().nullable(),
  timezone: z.string().trim().min(2).max(80),
  defaultCurrencyCode: z.string().trim().length(3).toUpperCase(),
  publicWebsiteUrl: safeHttpUrlSchema.optional().nullable().or(z.literal('')),
  logoUrl: safeHttpUrlSchema.optional().nullable().or(z.literal('')),
  invoiceEmail: z.string().trim().toLowerCase().email().optional().nullable().or(z.literal('')),
  autoRenewEnabled: z.boolean().optional(),
})

export const changeTenantStatusSchema = z.object({
  tenantId: z.string().uuid(),
  toStatus: z.enum(TENANT_STATUS_VALUES),
  reason: z.string().trim().min(2, 'Provide a reason for changing tenant status.').max(500),
})

export const manageBusinessActivitiesSchema = z.object({
  tenantId: z.string().uuid(),
  activityIds: z.array(z.string().uuid()).min(1),
  primaryActivityId: z.string().uuid().optional().nullable(),
})

export const upsertTenantDomainSchema = z.object({
  tenantId: z.string().uuid(),
  domain: z
    .string()
    .trim()
    .toLowerCase()
    .min(3)
    .max(253)
    .regex(TENANT_DOMAIN_REGEX, 'Must be a valid domain hostname.'),
  isPrimary: z.boolean().default(false),
  verificationStatus: z.enum(['pending', 'verified', 'failed']).default('pending'),
})

export const upsertTenantContactSchema = z.object({
  tenantId: z.string().uuid(),
  contactId: z.string().uuid().optional().nullable(),
  fullName: z.string().trim().min(2).max(120),
  email: z.string().trim().toLowerCase().email(),
  phone: z.string().trim().max(40).optional().nullable(),
  roleTitle: z.string().trim().max(100).optional().nullable(),
  isPrimaryOwner: z.boolean().default(false),
  isBillingContact: z.boolean().default(false),
  isTechnicalContact: z.boolean().default(false),
})

export const updateOnboardingStepSchema = z.object({
  tenantId: z.string().uuid(),
  stepId: z.string().uuid(),
  status: z.enum(['pending', 'in_progress', 'completed', 'skipped']),
})

export const updateTenantDeploymentSchema = z.object({
  tenantId: z.string().uuid(),
  deploymentMode: z.enum(['manual_pending', 'shared_schema', 'dedicated_schema', 'dedicated_db']),
  externalCompanyId: z.number().int().positive().nullable().optional(),
  databaseRef: z.string().trim().max(200).nullable().optional(),
  provisionStatus: z.enum(['pending', 'provisioning', 'active', 'failed', 'suspended']),
  lastError: z.string().trim().max(1000).nullable().optional(),
})

export const togglePublicReferenceSchema = z.object({
  tenantId: z.string().uuid(),
  isPublicReference: z.boolean(),
  publicReferenceOptedOut: z.boolean(),
})

export const tenantComplianceRequestSchema = z.object({
  tenantId: z.string().uuid(),
  kind: z.enum(['deletion', 'export']),
  reason: z.string().trim().max(1000).optional(),
})

async function markDeploymentFailedBestEffort(tenantId: string, error: unknown): Promise<void> {
  try {
    const admin = createSupabaseAdminClient()
    const message = error instanceof Error ? error.message : String(error)
    await admin
      .from('tenant_deployments')
      .update({
        provision_status: 'failed',
        last_error: message.slice(0, 1000),
      })
      .eq('tenant_id', tenantId)
  } catch (err) {
    console.error('[tenants] Failed to record deployment failure:', err)
  }
}

export async function listTenantsHandler(
  ctx: StaffActionContext,
  rawQuery?: unknown,
): Promise<PaginatedResult<TenantListItem>> {
  requireStaffPermission(ctx, PERMISSIONS.TENANTS_VIEW)

  const parsed = listTenantsQuerySchema.safeParse(rawQuery)
  if (!parsed.success) {
    throw new ValidationError('Invalid tenant query parameters.', parsed.error.flatten())
  }
  const query = parsed.data
  const admin = createSupabaseAdminClient()

  let dbQuery = admin
    .from('tenants')
    .select(
      'id, tenant_code, slug, tenant_schema_name, company_name, email, status, default_currency_code, is_public_reference, public_reference_opted_out, registered_at, countries(name), tenant_deployments(deployment_mode)',
      { count: 'exact' },
    )
    .is('deleted_at', null)

  if (query.status && query.status !== 'all') {
    dbQuery = dbQuery.eq('status', query.status)
  }
  if (query.search && query.search.length > 0) {
    const term = sanitizePostgrestSearchTerm(query.search)
    if (term.length > 0) {
      dbQuery = dbQuery.or(
        `company_name.ilike.%${term}%,tenant_code.ilike.%${term}%,email.ilike.%${term}%,slug.ilike.%${term}%`,
      )
    }
  }

  const from = (query.page - 1) * query.pageSize
  const to = from + query.pageSize - 1

  const { data, error, count } = await dbQuery
    .order('created_at', { ascending: false })
    .range(from, to)

  if (error) {
    throw new AppError(`Failed to load tenants: ${error.message}`, {
      statusCode: 500,
      code: 'TENANTS_LIST_FAILED',
    })
  }

  return {
    items: (data ?? []).map((row) => {
      const country = Array.isArray(row.countries) ? row.countries[0] : row.countries
      const dep = Array.isArray(row.tenant_deployments)
        ? row.tenant_deployments[0]
        : row.tenant_deployments
      return {
        id: row.id,
        tenantCode: row.tenant_code,
        slug: row.slug,
        tenantSchemaName: row.tenant_schema_name,
        companyName: row.company_name,
        email: row.email,
        status: row.status as TenantStatus,
        defaultCurrencyCode: row.default_currency_code,
        countryName: country?.name ?? null,
        deploymentMode: (dep?.deployment_mode as DeploymentMode | undefined) ?? null,
        isPublicReference: row.is_public_reference,
        publicReferenceOptedOut: row.public_reference_opted_out,
        registeredAt: row.registered_at,
      }
    }),
    total: count ?? 0,
    page: query.page,
    pageSize: query.pageSize,
  }
}

export async function getTenantDetailHandler(
  ctx: StaffActionContext,
  rawTenantId: unknown,
): Promise<TenantDetailDTO> {
  requireStaffPermission(ctx, PERMISSIONS.TENANTS_VIEW)

  const idParsed = z.string().uuid().safeParse(rawTenantId)
  if (!idParsed.success) {
    throw new ValidationError('Invalid tenant ID.')
  }
  const tenantId = idParsed.data
  const admin = createSupabaseAdminClient()

  const { data: tRow, error: tErr } = await admin
    .from('tenants')
    .select('*, countries(id, name)')
    .eq('id', tenantId)
    .is('deleted_at', null)
    .maybeSingle()

  if (tErr) {
    throw new AppError(`Failed to load tenant: ${tErr.message}`, {
      statusCode: 500,
      code: 'TENANT_LOAD_FAILED',
    })
  }
  if (!tRow) {
    throw new NotFoundError('Tenant was not found.')
  }

  const [
    settingsRes,
    depRes,
    domainsRes,
    contactsRes,
    tActRes,
    allActRes,
    countriesRes,
    currenciesRes,
    prodRes,
    stepsRes,
    histRes,
    delRes,
    expRes,
  ] = await Promise.all([
    admin.from('tenant_settings').select('*').eq('tenant_id', tenantId).maybeSingle(),
    admin.from('tenant_deployments').select('*').eq('tenant_id', tenantId).maybeSingle(),
    admin.from('tenant_domains').select('*').eq('tenant_id', tenantId).order('created_at'),
    admin
      .from('tenant_contacts')
      .select('*')
      .eq('tenant_id', tenantId)
      .order('is_primary_owner', { ascending: false }),
    admin
      .from('tenant_business_activities')
      .select('is_primary, business_activities(id, code, name)')
      .eq('tenant_id', tenantId),
    admin
      .from('business_activities')
      .select('id, code, name')
      .eq('is_active', true)
      .order('display_order'),
    admin.from('countries').select('id, iso2, name').eq('is_active', true).order('name'),
    admin.from('currencies').select('code, name, symbol').eq('is_active', true).order('code'),
    admin
      .from('tenant_products')
      .select('id, product_id, status, enabled_at, products(code, name)')
      .eq('tenant_id', tenantId),
    admin.from('tenant_onboarding_steps').select('*').eq('tenant_id', tenantId).order('step_order'),
    admin
      .from('tenant_status_history')
      .select('id, from_status, to_status, reason, created_at, platform_users(full_name)')
      .eq('tenant_id', tenantId)
      .order('created_at', { ascending: false }),
    admin
      .from('tenant_deletion_requests')
      .select('id, reason, status, scheduled_for, created_at')
      .eq('tenant_id', tenantId)
      .order('created_at', { ascending: false }),
    admin
      .from('tenant_data_exports')
      .select('id, status, storage_path, expires_at, created_at')
      .eq('tenant_id', tenantId)
      .order('created_at', { ascending: false }),
  ])

  const country = Array.isArray(tRow.countries) ? tRow.countries[0] : tRow.countries

  return {
    id: tRow.id,
    tenantCode: tRow.tenant_code,
    slug: tRow.slug,
    tenantSchemaName: tRow.tenant_schema_name,
    companyName: tRow.company_name,
    legalName: tRow.legal_name,
    logoUrl: tRow.logo_url,
    email: tRow.email,
    phone: tRow.phone,
    countryId: tRow.country_id,
    countryName: country?.name ?? null,
    addressLine1: tRow.address_line1,
    addressLine2: tRow.address_line2,
    city: tRow.city,
    postalCode: tRow.postal_code,
    taxRegistrationNumber: tRow.tax_registration_number,
    timezone: tRow.timezone,
    defaultCurrencyCode: tRow.default_currency_code,
    ownerName: tRow.owner_name,
    ownerEmail: tRow.owner_email,
    hasProvisionedOwner: Boolean(tRow.owner_auth_user_id),
    status: tRow.status as TenantStatus,
    isPublicReference: tRow.is_public_reference,
    publicReferenceApprovedAt: tRow.public_reference_approved_at,
    publicReferenceOptedOut: tRow.public_reference_opted_out,
    publicWebsiteUrl: tRow.public_website_url,
    registeredAt: tRow.registered_at,
    settings: settingsRes.data
      ? {
          locale: settingsRes.data.locale,
          invoiceEmail: settingsRes.data.invoice_email,
          autoRenewEnabled: settingsRes.data.auto_renew_enabled,
          overagePolicyOverride: settingsRes.data.overage_policy_override,
          allowMarketingShowcase: settingsRes.data.allow_marketing_showcase,
        }
      : null,
    deployment: depRes.data
      ? {
          id: depRes.data.id,
          deploymentMode: depRes.data.deployment_mode as DeploymentMode,
          externalCompanyId: depRes.data.external_company_id,
          databaseRef: depRes.data.database_ref,
          provisionStatus: depRes.data.provision_status,
          provisionedAt: depRes.data.provisioned_at,
          lastError: depRes.data.last_error,
        }
      : null,
    domains: (domainsRes.data ?? []).map((d) => ({
      id: d.id,
      domain: d.domain,
      isPrimary: d.is_primary,
      verificationStatus: d.verification_status,
      verifiedAt: d.verified_at,
    })),
    contacts: (contactsRes.data ?? []).map((c) => ({
      id: c.id,
      fullName: c.full_name,
      email: c.email,
      phone: c.phone,
      roleTitle: c.role_title,
      isPrimaryOwner: c.is_primary_owner,
      isBillingContact: c.is_billing_contact,
      isTechnicalContact: c.is_technical_contact,
    })),
    businessActivities: (tActRes.data ?? [])
      .map((a) => {
        const act = Array.isArray(a.business_activities)
          ? a.business_activities[0]
          : a.business_activities
        if (!act) return null
        return {
          id: act.id,
          code: act.code,
          name: act.name,
          isPrimary: a.is_primary,
        }
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x)),
    availableActivities: allActRes.data ?? [],
    availableCountries: countriesRes.data ?? [],
    availableCurrencies: currenciesRes.data ?? [],
    products: (prodRes.data ?? []).map((p) => {
      const prod = Array.isArray(p.products) ? p.products[0] : p.products
      return {
        id: p.id,
        productId: p.product_id,
        code: prod?.code ?? 'unknown',
        name: prod?.name ?? 'Unknown Product',
        status: p.status,
        enabledAt: p.enabled_at,
      }
    }),
    onboardingSteps: (stepsRes.data ?? []).map((s) => ({
      id: s.id,
      stepCode: s.step_code,
      title: s.title,
      status: s.status,
      stepOrder: s.step_order,
      completedAt: s.completed_at,
    })),
    statusHistory: (histRes.data ?? []).map((h) => {
      const actor = Array.isArray(h.platform_users) ? h.platform_users[0] : h.platform_users
      return {
        id: h.id,
        fromStatus: h.from_status,
        toStatus: h.to_status,
        reason: h.reason,
        changedByName: actor?.full_name ?? null,
        createdAt: h.created_at,
      }
    }),
    deletionRequests: (delRes.data ?? []).map((d) => ({
      id: d.id,
      reason: d.reason,
      status: d.status,
      scheduledFor: d.scheduled_for,
      createdAt: d.created_at,
    })),
    dataExports: (expRes.data ?? []).map((e) => ({
      id: e.id,
      status: e.status,
      storagePath: e.storage_path,
      expiresAt: e.expires_at,
      createdAt: e.created_at,
    })),
  }
}

export async function createTenantHandler(
  ctx: StaffActionContext,
  rawInput: unknown,
): Promise<{
  tenantId: string
  tenantCode: string
  tenantSchemaName: string | null
  deploymentMode: DeploymentMode
  provisioning: WorkspaceProvisioningResult | null
}> {
  requireStaffPermission(ctx, PERMISSIONS.TENANTS_CREATE)

  const parsed = createTenantSchema.safeParse(rawInput)
  if (!parsed.success) {
    throw new ValidationError('Invalid tenant creation payload.', parsed.error.flatten())
  }
  const input = parsed.data
  const admin = createSupabaseAdminClient()

  if (input.deploymentMode === 'dedicated_schema') {
    await assertEmailAvailableForProvisioning(input.ownerEmail)
  }

  const { data: rpcData, error: rpcError } = await admin.rpc('create_tenant_with_provisioning', {
    p_actor_platform_user_id: ctx.platformUser.id,
    p_company_name: input.companyName,
    p_legal_name: input.legalName ?? input.companyName,
    p_email: input.email,
    p_phone: input.phone?.trim() || undefined,
    p_country_id: input.countryId ?? undefined,
    p_default_currency_code: input.defaultCurrencyCode,
    p_timezone: input.timezone,
    p_owner_name: input.ownerName,
    p_owner_email: input.ownerEmail,
    p_deployment_mode: input.deploymentMode,
  })

  if (rpcError) {
    if (rpcError.code === '42501') {
      throw new AuthorizationError(rpcError.message, 'PERMISSION_DENIED')
    }
    if (rpcError.code === '22023') {
      throw new ValidationError(rpcError.message)
    }
    if (rpcError.code === '23505') {
      throw new ConflictError(rpcError.message)
    }
    throw new AppError(`Failed to create tenant: ${rpcError.message}`, {
      statusCode: 500,
      code: 'TENANT_CREATE_FAILED',
    })
  }

  const created = Array.isArray(rpcData) ? rpcData[0] : rpcData
  if (!created?.tenant_id || !created?.tenant_code) {
    throw new AppError('Tenant creation RPC returned an empty result.', {
      statusCode: 500,
      code: 'TENANT_CREATE_EMPTY',
    })
  }

  let provisioning: WorkspaceProvisioningResult | null = null
  const tenantSchemaName = created.tenant_schema_name ?? null

  if (input.deploymentMode === 'dedicated_schema') {
    if (!tenantSchemaName) {
      throw new AppError('Dedicated schema provisioning did not return a tenant_schema_name.', {
        statusCode: 500,
        code: 'TENANT_SCHEMA_MISSING',
      })
    }

    const { firstName, lastName } = splitContactName(null, null, input.ownerName)
    try {
      provisioning = await provisionOperationalWorkspaceAdmin({
        tenantId: created.tenant_id,
        tenantCode: created.tenant_code,
        tenantSchemaName,
        companyName: input.companyName,
        companyEmail: input.email,
        firstName,
        lastName,
        email: input.ownerEmail,
        phone: input.phone?.trim() || null,
        bluewaveCountryId: input.countryId ?? null,
        defaultCurrencyCode: input.defaultCurrencyCode,
        assignmentReason: `Provisioned super admin on manual tenant creation (${created.tenant_code})`,
      })
    } catch (err) {
      await markDeploymentFailedBestEffort(created.tenant_id, err)
      throw err
    }
  }

  await writeAuditLog({
    actorPlatformUserId: ctx.platformUser.id,
    actorRoleCode: ctx.roles[0]?.code ?? null,
    action: 'tenant.created',
    moduleCode: 'tenants',
    entityType: 'tenant',
    entityId: created.tenant_id,
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
    correlationId: ctx.correlationId,
    afterData: {
      tenantCode: created.tenant_code,
      companyName: input.companyName,
      deploymentMode: input.deploymentMode,
      tenantSchemaName,
      ...(provisioning
        ? {
            authUserId: provisioning.authUserId,
            companyId: provisioning.companyId,
            branchId: provisioning.branchId,
            employeeId: provisioning.employeeId,
            employeeNumber: provisioning.employeeNumber,
            roleId: PUBLIC_SUPER_ADMIN_ROLE_ID,
          }
        : {}),
    },
  })

  return {
    tenantId: created.tenant_id,
    tenantCode: created.tenant_code,
    tenantSchemaName,
    deploymentMode: input.deploymentMode,
    provisioning,
  }
}

export async function provisionTenantWorkspaceHandler(
  ctx: StaffActionContext,
  rawInput: unknown,
): Promise<{
  tenantId: string
  tenantCode: string
  tenantSchemaName: string
  deploymentMode: DeploymentMode
  schemaAlreadyExisted: boolean
  provisioning: WorkspaceProvisioningResult
}> {
  requireStaffPermission(ctx, PERMISSIONS.TENANTS_UPDATE)

  const parsed = provisionTenantWorkspaceSchema.safeParse(rawInput)
  if (!parsed.success) {
    throw new ValidationError('Invalid workspace provisioning payload.', parsed.error.flatten())
  }
  const input = parsed.data
  const admin = createSupabaseAdminClient()

  const { data: tenant, error: fetchError } = await admin
    .from('tenants')
    .select(
      'id, tenant_code, slug, tenant_schema_name, company_name, email, phone, country_id, default_currency_code, owner_name, owner_email, owner_auth_user_id',
    )
    .eq('id', input.tenantId)
    .is('deleted_at', null)
    .maybeSingle()

  if (fetchError) {
    throw new AppError(`Failed to load tenant for provisioning: ${fetchError.message}`, {
      statusCode: 500,
      code: 'TENANT_LOAD_FAILED',
    })
  }
  if (!tenant) {
    throw new NotFoundError('Tenant was not found.')
  }

  const effectiveOwnerName =
    input.ownerName?.trim() || tenant.owner_name?.trim() || tenant.company_name.trim()
  const effectiveOwnerEmail = (
    input.ownerEmail?.trim() ||
    tenant.owner_email?.trim() ||
    tenant.email
  )
    .trim()
    .toLowerCase()

  if (!tenant.owner_auth_user_id) {
    await assertEmailAvailableForProvisioning(effectiveOwnerEmail)
  }

  if (
    effectiveOwnerName !== (tenant.owner_name ?? '') ||
    effectiveOwnerEmail !== (tenant.owner_email ?? '').toLowerCase()
  ) {
    const { error: ownerUpdateError } = await admin
      .from('tenants')
      .update({
        owner_name: effectiveOwnerName,
        owner_email: effectiveOwnerEmail,
      })
      .eq('id', tenant.id)

    if (ownerUpdateError) {
      throw new AppError(`Failed to update tenant owner details: ${ownerUpdateError.message}`, {
        statusCode: 500,
        code: 'TENANT_OWNER_UPDATE_FAILED',
      })
    }

    await admin
      .from('tenant_contacts')
      .update({
        full_name: effectiveOwnerName,
        email: effectiveOwnerEmail,
      })
      .eq('tenant_id', tenant.id)
      .eq('is_primary_owner', true)
  }

  const { error: deployUpsertError } = await admin.from('tenant_deployments').upsert(
    {
      tenant_id: tenant.id,
      deployment_mode: 'dedicated_schema',
      provision_status: 'provisioning',
      last_error: null,
    },
    { onConflict: 'tenant_id' },
  )

  if (deployUpsertError) {
    throw new AppError(
      `Failed to prepare deployment record for provisioning: ${deployUpsertError.message}`,
      {
        statusCode: 500,
        code: 'TENANT_DEPLOYMENT_FAILED',
      },
    )
  }

  const { data: provisionData, error: provisionError } = await admin.rpc(
    'provision_tenant_schema_for_tenant',
    {
      p_tenant_id: tenant.id,
    },
  )

  if (provisionError) {
    await markDeploymentFailedBestEffort(tenant.id, provisionError)
    if (provisionError.code === 'P0002') {
      throw new NotFoundError(provisionError.message)
    }
    if (provisionError.code === '22023') {
      throw new ValidationError(provisionError.message)
    }
    if (provisionError.code === '23505') {
      throw new ConflictError(provisionError.message)
    }
    throw new AppError(`Failed to provision tenant schema: ${provisionError.message}`, {
      statusCode: 500,
      code: 'TENANT_SCHEMA_PROVISION_FAILED',
    })
  }

  const provisionObj =
    provisionData && typeof provisionData === 'object' && !Array.isArray(provisionData)
      ? (provisionData as Record<string, unknown>)
      : null
  const tenantSchemaName =
    typeof provisionObj?.tenant_schema_name === 'string' ? provisionObj.tenant_schema_name : null

  if (!tenantSchemaName) {
    throw new AppError('Schema provisioner returned an empty tenant_schema_name.', {
      statusCode: 500,
      code: 'TENANT_SCHEMA_PROVISION_EMPTY',
    })
  }

  const schemaAlreadyExisted = provisionObj?.status === 'already_provisioned'
  const { firstName, lastName } = splitContactName(null, null, effectiveOwnerName)

  let provisioning: WorkspaceProvisioningResult
  try {
    provisioning = await provisionOperationalWorkspaceAdmin({
      tenantId: tenant.id,
      tenantCode: tenant.tenant_code,
      tenantSchemaName,
      companyName: tenant.company_name,
      companyEmail: tenant.email,
      firstName,
      lastName,
      email: effectiveOwnerEmail,
      phone: tenant.phone,
      bluewaveCountryId: tenant.country_id,
      defaultCurrencyCode: tenant.default_currency_code,
      assignmentReason: `Provisioned super admin via control plane (${tenant.tenant_code})`,
    })
  } catch (err) {
    await markDeploymentFailedBestEffort(tenant.id, err)
    throw err
  }

  if (!schemaAlreadyExisted || !provisioning.alreadyProvisioned) {
    await writeAuditLog({
      actorPlatformUserId: ctx.platformUser.id,
      actorRoleCode: ctx.roles[0]?.code ?? null,
      action: 'tenant.workspace_provisioned',
      moduleCode: 'tenants',
      entityType: 'tenant',
      entityId: tenant.id,
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      correlationId: ctx.correlationId,
      afterData: {
        tenantCode: tenant.tenant_code,
        tenantSchemaName,
        deploymentMode: 'dedicated_schema',
        schemaAlreadyExisted,
        authUserId: provisioning.authUserId,
        companyId: provisioning.companyId,
        branchId: provisioning.branchId,
        employeeId: provisioning.employeeId,
        employeeNumber: provisioning.employeeNumber,
        roleId: PUBLIC_SUPER_ADMIN_ROLE_ID,
      },
    })
  }

  return {
    tenantId: tenant.id,
    tenantCode: tenant.tenant_code,
    tenantSchemaName,
    deploymentMode: 'dedicated_schema',
    schemaAlreadyExisted,
    provisioning,
  }
}

export async function updateTenantProfileHandler(
  ctx: StaffActionContext,
  rawInput: unknown,
): Promise<{ tenantId: string }> {
  requireStaffPermission(ctx, PERMISSIONS.TENANTS_UPDATE)

  const parsed = updateTenantProfileSchema.safeParse(rawInput)
  if (!parsed.success) {
    throw new ValidationError('Invalid tenant profile payload.', parsed.error.flatten())
  }
  const input = parsed.data
  const admin = createSupabaseAdminClient()

  const { data: existing } = await admin
    .from('tenants')
    .select('id, company_name, legal_name, email, default_currency_code')
    .eq('id', input.tenantId)
    .is('deleted_at', null)
    .maybeSingle()

  if (!existing) {
    throw new NotFoundError('Tenant was not found.')
  }

  const { error } = await admin
    .from('tenants')
    .update({
      company_name: input.companyName,
      legal_name: input.legalName,
      email: input.email,
      phone: input.phone?.trim() || null,
      country_id: input.countryId ?? null,
      address_line1: input.addressLine1?.trim() || null,
      address_line2: input.addressLine2?.trim() || null,
      city: input.city?.trim() || null,
      postal_code: input.postalCode?.trim() || null,
      tax_registration_number: input.taxRegistrationNumber?.trim() || null,
      timezone: input.timezone,
      default_currency_code: input.defaultCurrencyCode,
      public_website_url: input.publicWebsiteUrl?.trim() || null,
      logo_url: input.logoUrl?.trim() || null,
    })
    .eq('id', input.tenantId)

  if (error) {
    throw new AppError(`Failed to update tenant profile: ${error.message}`, {
      statusCode: 500,
      code: 'TENANT_UPDATE_FAILED',
    })
  }

  if (input.invoiceEmail !== undefined || input.autoRenewEnabled !== undefined) {
    await admin.from('tenant_settings').upsert(
      {
        tenant_id: input.tenantId,
        ...(input.invoiceEmail !== undefined
          ? { invoice_email: input.invoiceEmail?.trim() || null }
          : {}),
        ...(input.autoRenewEnabled !== undefined
          ? { auto_renew_enabled: input.autoRenewEnabled }
          : {}),
      },
      { onConflict: 'tenant_id' },
    )
  }

  await writeAuditLog({
    actorPlatformUserId: ctx.platformUser.id,
    actorRoleCode: ctx.roles[0]?.code ?? null,
    action: 'tenant.profile_updated',
    moduleCode: 'tenants',
    entityType: 'tenant',
    entityId: input.tenantId,
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
    correlationId: ctx.correlationId,
    beforeData: existing,
    afterData: {
      companyName: input.companyName,
      legalName: input.legalName,
      email: input.email,
      defaultCurrencyCode: input.defaultCurrencyCode,
    },
  })

  return { tenantId: input.tenantId }
}

export async function changeTenantStatusHandler(
  ctx: StaffActionContext,
  rawInput: unknown,
): Promise<{ tenantId: string; status: TenantStatus }> {
  const parsed = changeTenantStatusSchema.safeParse(rawInput)
  if (!parsed.success) {
    throw new ValidationError('Invalid tenant status change payload.', parsed.error.flatten())
  }
  const { tenantId, toStatus, reason } = parsed.data

  if (toStatus === 'suspended' || toStatus === 'cancelled' || toStatus === 'archived') {
    requireStaffPermission(ctx, PERMISSIONS.TENANTS_SUSPEND)
  } else {
    requireStaffPermission(ctx, PERMISSIONS.TENANTS_UPDATE)
  }

  const admin = createSupabaseAdminClient()
  const { data: existing } = await admin
    .from('tenants')
    .select('id, status')
    .eq('id', tenantId)
    .is('deleted_at', null)
    .maybeSingle()

  if (!existing) {
    throw new NotFoundError('Tenant was not found.')
  }

  // Reactivating or modifying a suspended/cancelled/archived tenant also requires TENANTS_SUSPEND
  if (
    ['suspended', 'cancelled', 'archived'].includes(existing.status) &&
    existing.status !== toStatus
  ) {
    requireStaffPermission(ctx, PERMISSIONS.TENANTS_SUSPEND)
  }

  if (existing.status !== toStatus) {
    const { error } = await admin.from('tenants').update({ status: toStatus }).eq('id', tenantId)

    if (error) {
      throw new AppError(`Failed to update tenant status: ${error.message}`, {
        statusCode: 500,
        code: 'TENANT_STATUS_FAILED',
      })
    }

    await admin.from('tenant_status_history').insert({
      tenant_id: tenantId,
      from_status: existing.status,
      to_status: toStatus,
      reason,
      changed_by: ctx.platformUser.id,
    })

    await resolveTenantEntitlements(tenantId)

    await writeAuditLog({
      actorPlatformUserId: ctx.platformUser.id,
      actorRoleCode: ctx.roles[0]?.code ?? null,
      action: 'tenant.status_changed',
      moduleCode: 'tenants',
      entityType: 'tenant',
      entityId: tenantId,
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      correlationId: ctx.correlationId,
      beforeData: { status: existing.status },
      afterData: { status: toStatus, reason },
    })
  }

  return { tenantId, status: toStatus }
}

export async function manageBusinessActivitiesHandler(
  ctx: StaffActionContext,
  rawInput: unknown,
): Promise<{ tenantId: string; count: number }> {
  requireStaffPermission(ctx, PERMISSIONS.TENANTS_UPDATE)

  const parsed = manageBusinessActivitiesSchema.safeParse(rawInput)
  if (!parsed.success) {
    throw new ValidationError('Invalid business activities payload.', parsed.error.flatten())
  }
  const { tenantId, activityIds, primaryActivityId } = parsed.data
  const uniqueIds = [...new Set(activityIds)]
  const primaryId =
    primaryActivityId && uniqueIds.includes(primaryActivityId) ? primaryActivityId : uniqueIds[0]!
  const admin = createSupabaseAdminClient()

  await admin.from('tenant_business_activities').delete().eq('tenant_id', tenantId)
  const { error } = await admin.from('tenant_business_activities').insert(
    uniqueIds.map((id) => ({
      tenant_id: tenantId,
      business_activity_id: id,
      is_primary: id === primaryId,
    })),
  )

  if (error) {
    throw new AppError(`Failed to update tenant business activities: ${error.message}`, {
      statusCode: 500,
      code: 'TENANT_ACTIVITIES_FAILED',
    })
  }

  await writeAuditLog({
    actorPlatformUserId: ctx.platformUser.id,
    actorRoleCode: ctx.roles[0]?.code ?? null,
    action: 'tenant.activities_updated',
    moduleCode: 'tenants',
    entityType: 'tenant',
    entityId: tenantId,
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
    correlationId: ctx.correlationId,
    afterData: { activityIds: uniqueIds, primaryActivityId: primaryId },
  })

  return { tenantId, count: uniqueIds.length }
}

export async function upsertTenantDomainHandler(
  ctx: StaffActionContext,
  rawInput: unknown,
): Promise<{ domainId: string }> {
  requireStaffPermission(ctx, PERMISSIONS.TENANTS_UPDATE)

  const parsed = upsertTenantDomainSchema.safeParse(rawInput)
  if (!parsed.success) {
    throw new ValidationError('Invalid domain payload.', parsed.error.flatten())
  }
  const input = parsed.data
  const admin = createSupabaseAdminClient()

  const { data: existingDomain, error: lookupError } = await admin
    .from('tenant_domains')
    .select('id, tenant_id')
    .eq('domain', input.domain)
    .maybeSingle()

  if (lookupError) {
    throw new AppError(`Failed to check existing domain: ${lookupError.message}`, {
      statusCode: 500,
      code: 'TENANT_DOMAIN_LOOKUP_FAILED',
    })
  }

  if (existingDomain && existingDomain.tenant_id !== input.tenantId) {
    throw new ConflictError('Domain is already registered to another tenant.')
  }

  if (input.isPrimary) {
    await admin.from('tenant_domains').update({ is_primary: false }).eq('tenant_id', input.tenantId)
  }

  const domainPayload = {
    tenant_id: input.tenantId,
    domain: input.domain,
    is_primary: input.isPrimary,
    verification_status: input.verificationStatus,
    verified_at: input.verificationStatus === 'verified' ? new Date().toISOString() : null,
  }

  const { data, error } = existingDomain
    ? await admin
        .from('tenant_domains')
        .update(domainPayload)
        .eq('id', existingDomain.id)
        .eq('tenant_id', input.tenantId)
        .select('id')
        .single()
    : await admin.from('tenant_domains').insert(domainPayload).select('id').single()

  if (error || !data) {
    if (error?.code === '23505') {
      throw new ConflictError('Domain is already registered to another tenant.')
    }
    throw new AppError(`Failed to save tenant domain: ${error?.message ?? 'unknown'}`, {
      statusCode: 500,
      code: 'TENANT_DOMAIN_FAILED',
    })
  }

  await writeAuditLog({
    actorPlatformUserId: ctx.platformUser.id,
    actorRoleCode: ctx.roles[0]?.code ?? null,
    action: 'tenant.domain_upserted',
    moduleCode: 'tenants',
    entityType: 'tenant_domain',
    entityId: data.id,
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
    correlationId: ctx.correlationId,
    afterData: input,
  })

  return { domainId: data.id }
}

export async function upsertTenantContactHandler(
  ctx: StaffActionContext,
  rawInput: unknown,
): Promise<{ contactId: string }> {
  requireStaffPermission(ctx, PERMISSIONS.TENANTS_UPDATE)

  const parsed = upsertTenantContactSchema.safeParse(rawInput)
  if (!parsed.success) {
    throw new ValidationError('Invalid contact payload.', parsed.error.flatten())
  }
  const input = parsed.data
  const admin = createSupabaseAdminClient()

  const row = {
    tenant_id: input.tenantId,
    full_name: input.fullName,
    email: input.email,
    phone: input.phone?.trim() || null,
    role_title: input.roleTitle?.trim() || null,
    is_primary_owner: input.isPrimaryOwner,
    is_billing_contact: input.isBillingContact,
    is_technical_contact: input.isTechnicalContact,
  }

  const result = input.contactId
    ? await admin
        .from('tenant_contacts')
        .update(row)
        .eq('id', input.contactId)
        .eq('tenant_id', input.tenantId)
        .select('id')
        .single()
    : await admin.from('tenant_contacts').insert(row).select('id').single()

  if (result.error || !result.data) {
    throw new AppError(`Failed to save tenant contact: ${result.error?.message ?? 'unknown'}`, {
      statusCode: 500,
      code: 'TENANT_CONTACT_FAILED',
    })
  }

  await safeWriteAuditLog({
    actorPlatformUserId: ctx.platformUser.id,
    actorRoleCode: ctx.roles[0]?.code ?? null,
    action: input.contactId ? 'tenant.contact_updated' : 'tenant.contact_created',
    moduleCode: 'tenants',
    entityType: 'tenant_contact',
    entityId: result.data.id,
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
    correlationId: ctx.correlationId,
    afterData: {
      tenantId: input.tenantId,
      email: input.email,
      isPrimaryOwner: input.isPrimaryOwner,
      isBillingContact: input.isBillingContact,
      isTechnicalContact: input.isTechnicalContact,
    },
  })

  return { contactId: result.data.id }
}

export async function updateOnboardingStepHandler(
  ctx: StaffActionContext,
  rawInput: unknown,
): Promise<{ stepId: string; status: string }> {
  requireStaffPermission(ctx, PERMISSIONS.TENANTS_UPDATE)

  const parsed = updateOnboardingStepSchema.safeParse(rawInput)
  if (!parsed.success) {
    throw new ValidationError('Invalid onboarding step update.', parsed.error.flatten())
  }
  const { tenantId, stepId, status } = parsed.data
  const admin = createSupabaseAdminClient()

  const { error } = await admin
    .from('tenant_onboarding_steps')
    .update({
      status,
      completed_at: status === 'completed' ? new Date().toISOString() : null,
      completed_by: status === 'completed' ? ctx.platformUser.id : null,
    })
    .eq('id', stepId)
    .eq('tenant_id', tenantId)

  if (error) {
    throw new AppError(`Failed to update onboarding step: ${error.message}`, {
      statusCode: 500,
      code: 'ONBOARDING_STEP_FAILED',
    })
  }

  await writeAuditLog({
    actorPlatformUserId: ctx.platformUser.id,
    actorRoleCode: ctx.roles[0]?.code ?? null,
    action: 'tenant.onboarding_step_updated',
    moduleCode: 'tenants',
    entityType: 'tenant_onboarding_step',
    entityId: stepId,
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
    correlationId: ctx.correlationId,
    afterData: { tenantId, status },
  })

  return { stepId, status }
}

export async function updateTenantDeploymentHandler(
  ctx: StaffActionContext,
  rawInput: unknown,
): Promise<{ tenantId: string; deploymentMode: DeploymentMode }> {
  requireStaffPermission(ctx, PERMISSIONS.TENANTS_UPDATE)

  const parsed = updateTenantDeploymentSchema.safeParse(rawInput)
  if (!parsed.success) {
    throw new ValidationError('Invalid deployment configuration.', parsed.error.flatten())
  }
  const input = parsed.data
  const admin = createSupabaseAdminClient()

  const { error } = await admin.from('tenant_deployments').upsert(
    {
      tenant_id: input.tenantId,
      deployment_mode: input.deploymentMode,
      external_company_id: input.externalCompanyId ?? null,
      database_ref: input.databaseRef?.trim() || null,
      provision_status: input.provisionStatus,
      provisioned_at: input.provisionStatus === 'active' ? new Date().toISOString() : null,
      last_error: input.lastError?.trim() || null,
    },
    { onConflict: 'tenant_id' },
  )

  if (error) {
    throw new AppError(`Failed to update tenant deployment: ${error.message}`, {
      statusCode: 500,
      code: 'TENANT_DEPLOYMENT_FAILED',
    })
  }

  await writeAuditLog({
    actorPlatformUserId: ctx.platformUser.id,
    actorRoleCode: ctx.roles[0]?.code ?? null,
    action: 'tenant.deployment_updated',
    moduleCode: 'tenants',
    entityType: 'tenant',
    entityId: input.tenantId,
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
    correlationId: ctx.correlationId,
    afterData: input,
  })

  return { tenantId: input.tenantId, deploymentMode: input.deploymentMode }
}

export async function togglePublicReferenceHandler(
  ctx: StaffActionContext,
  rawInput: unknown,
): Promise<{ tenantId: string; isPublicReference: boolean; publicReferenceOptedOut: boolean }> {
  requireStaffPermission(ctx, PERMISSIONS.TENANTS_UPDATE)

  const parsed = togglePublicReferenceSchema.safeParse(rawInput)
  if (!parsed.success) {
    throw new ValidationError('Invalid public reference setting.', parsed.error.flatten())
  }
  const { tenantId, isPublicReference, publicReferenceOptedOut } = parsed.data
  const admin = createSupabaseAdminClient()

  const { data: existing } = await admin
    .from('tenants')
    .select('id, is_public_reference, public_reference_approved_at, public_reference_opted_out')
    .eq('id', tenantId)
    .is('deleted_at', null)
    .maybeSingle()

  if (!existing) {
    throw new NotFoundError('Tenant was not found.')
  }

  const effectivePublicRef = publicReferenceOptedOut ? false : isPublicReference
  const approvedAt =
    effectivePublicRef && !existing.public_reference_approved_at
      ? new Date().toISOString()
      : effectivePublicRef
        ? existing.public_reference_approved_at
        : null

  const { error } = await admin
    .from('tenants')
    .update({
      is_public_reference: effectivePublicRef,
      public_reference_opted_out: publicReferenceOptedOut,
      public_reference_approved_at: approvedAt,
      public_reference_approved_by: effectivePublicRef ? ctx.platformUser.id : null,
    })
    .eq('id', tenantId)

  if (error) {
    throw new AppError(`Failed to update public reference flag: ${error.message}`, {
      statusCode: 500,
      code: 'TENANT_PUBLIC_REF_FAILED',
    })
  }

  await writeAuditLog({
    actorPlatformUserId: ctx.platformUser.id,
    actorRoleCode: ctx.roles[0]?.code ?? null,
    action: 'tenant.public_reference_updated',
    moduleCode: 'tenants',
    entityType: 'tenant',
    entityId: tenantId,
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
    correlationId: ctx.correlationId,
    beforeData: {
      isPublicReference: existing.is_public_reference,
      publicReferenceOptedOut: existing.public_reference_opted_out,
    },
    afterData: {
      isPublicReference: effectivePublicRef,
      publicReferenceOptedOut,
    },
  })

  return {
    tenantId,
    isPublicReference: effectivePublicRef,
    publicReferenceOptedOut,
  }
}

export async function requestTenantDeletionOrExportHandler(
  ctx: StaffActionContext,
  rawInput: unknown,
): Promise<{ requestId: string; kind: 'deletion' | 'export' }> {
  const parsed = tenantComplianceRequestSchema.safeParse(rawInput)
  if (!parsed.success) {
    throw new ValidationError('Invalid compliance request payload.', parsed.error.flatten())
  }
  const { tenantId, kind, reason } = parsed.data
  const admin = createSupabaseAdminClient()

  if (kind === 'deletion') {
    requireStaffPermission(ctx, PERMISSIONS.TENANTS_DELETE)
    const trimmed = reason?.trim() ?? ''
    if (trimmed.length < 3) {
      throw new ValidationError('A deletion reason is required.')
    }
    const { data, error } = await admin
      .from('tenant_deletion_requests')
      .insert({
        tenant_id: tenantId,
        requested_by: ctx.platformUser.id,
        reason: trimmed,
        status: 'pending',
      })
      .select('id')
      .single()

    if (error || !data) {
      throw new AppError(`Failed to create deletion request: ${error?.message ?? 'unknown'}`, {
        statusCode: 500,
        code: 'TENANT_DELETION_REQUEST_FAILED',
      })
    }

    await writeAuditLog({
      actorPlatformUserId: ctx.platformUser.id,
      actorRoleCode: ctx.roles[0]?.code ?? null,
      action: 'tenant.deletion_requested',
      moduleCode: 'tenants',
      entityType: 'tenant_deletion_request',
      entityId: data.id,
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      correlationId: ctx.correlationId,
      afterData: { tenantId, reason: trimmed },
    })

    return { requestId: data.id, kind: 'deletion' }
  }

  requireStaffPermission(ctx, PERMISSIONS.TENANTS_EXPORT)
  const { data, error } = await admin
    .from('tenant_data_exports')
    .insert({
      tenant_id: tenantId,
      requested_by: ctx.platformUser.id,
      status: 'queued',
    })
    .select('id')
    .single()

  if (error || !data) {
    throw new AppError(`Failed to queue tenant export: ${error?.message ?? 'unknown'}`, {
      statusCode: 500,
      code: 'TENANT_EXPORT_FAILED',
    })
  }

  await writeAuditLog({
    actorPlatformUserId: ctx.platformUser.id,
    actorRoleCode: ctx.roles[0]?.code ?? null,
    action: 'tenant.export_queued',
    moduleCode: 'tenants',
    entityType: 'tenant_data_export',
    entityId: data.id,
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
    correlationId: ctx.correlationId,
    afterData: { tenantId },
  })

  return { requestId: data.id, kind: 'export' }
}
