import crypto from 'node:crypto'
import { format } from 'date-fns'
import { AppError, ConflictError } from '@/server/middleware/error'
import { getPrismaClient } from '@/server/prisma'
import { createSupabaseAdminClient } from '@/server/supabase'

export const PUBLIC_SUPER_ADMIN_ROLE_ID = '8a57074d-59cd-4eb5-a358-fa386088f4e5'
export const HEAD_OFFICE_BRANCH_TYPE_CODE = 'HEAD_OFFICE'
export const DEFAULT_ROLE_SCOPE_TYPE = 'COMPANY'

export interface ProvisionOperationalWorkspaceParams {
  tenantId: string
  tenantCode: string
  companyName: string
  firstName: string
  lastName: string
  email: string
  phone: string | null
  bluewaveCountryId: string | null
  requestCode: string
}

export interface WorkspaceProvisioningResult {
  alreadyProvisioned: boolean
  authUserId: string
  companyId: string
  branchId: string
  employeeId: string
  employeeNumber: string
  roleAssignmentId: string
  email: string
  temporaryPassword: string | null
}

const UPPERCASE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ'
const LOWERCASE_CHARS = 'abcdefghijkmnopqrstuvwxyz'
const DIGIT_CHARS = '23456789'
const SYMBOL_CHARS = '!@#$%^&*'
const ALL_PASSWORD_CHARS = `${UPPERCASE_CHARS}${LOWERCASE_CHARS}${DIGIT_CHARS}${SYMBOL_CHARS}`

const inFlightProvisioning = new Map<string, Promise<WorkspaceProvisioningResult>>()

function pickRandomChar(charset: string): string {
  return charset[crypto.randomInt(0, charset.length)]!
}

/**
 * Generates a 16-character cryptographically random temporary password containing
 * uppercase, lowercase, digit, and symbol characters.
 */
export function generateTemporaryPassword(): string {
  const chars = [
    pickRandomChar(UPPERCASE_CHARS),
    pickRandomChar(LOWERCASE_CHARS),
    pickRandomChar(DIGIT_CHARS),
    pickRandomChar(SYMBOL_CHARS),
  ]

  while (chars.length < 16) {
    chars.push(pickRandomChar(ALL_PASSWORD_CHARS))
  }

  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(0, i + 1)
    ;[chars[i], chars[j]] = [chars[j]!, chars[i]!]
  }

  return chars.join('')
}

/**
 * Resolves non-empty firstName and lastName (each <= 100 chars), falling back to
 * splitting contactName on whitespace for legacy registration requests.
 */
export function splitContactName(
  firstName: string | null | undefined,
  lastName: string | null | undefined,
  contactName: string,
): { firstName: string; lastName: string } {
  const cleanFirst = firstName?.trim() ?? ''
  const cleanLast = lastName?.trim() ?? ''
  if (cleanFirst.length > 0 && cleanLast.length > 0) {
    return {
      firstName: cleanFirst.slice(0, 100),
      lastName: cleanLast.slice(0, 100),
    }
  }

  const tokens = contactName.trim().split(/\s+/).filter(Boolean)
  const resolvedFirst = (cleanFirst || tokens[0] || 'Workspace').slice(0, 100)
  const resolvedLast = (
    cleanLast || (tokens.length > 1 ? tokens.slice(1).join(' ') : resolvedFirst)
  ).slice(0, 100)

  return {
    firstName: resolvedFirst,
    lastName: resolvedLast,
  }
}

function generateEmployeeNumber(): string {
  const datePart = format(new Date(), 'yyyyMMdd')
  const suffix = crypto.randomBytes(3).toString('hex').toUpperCase()
  return `EMP-${datePart}-${suffix}`
}

function isDuplicateAuthEmailError(message: string | undefined, status?: number): boolean {
  if (status === 422) return true
  const normalized = (message ?? '').toLowerCase()
  return (
    normalized.includes('already been registered') ||
    normalized.includes('already exists') ||
    normalized.includes('duplicate')
  )
}

/**
 * Pre-checks that an applicant email is not already owned by an operational employee
 * before approving an unapproved registration request.
 */
export async function assertEmailAvailableForProvisioning(email: string): Promise<void> {
  const normalizedEmail = email.trim().toLowerCase()
  const prisma = getPrismaClient()
  const existing = await prisma.employees.findUnique({
    where: { email: normalizedEmail },
    select: { id: true },
  })
  if (existing) {
    throw new ConflictError(
      `Cannot approve workspace request: operational employee with email ${normalizedEmail} already exists.`,
    )
  }
}

async function runProvisionOperationalWorkspaceAdmin(
  params: ProvisionOperationalWorkspaceParams,
): Promise<WorkspaceProvisioningResult> {
  const prisma = getPrismaClient()
  const admin = createSupabaseAdminClient()
  const normalizedEmail = params.email.trim().toLowerCase()
  const normalizedPhone = params.phone?.trim() ? params.phone.trim().slice(0, 30) : null
  const firstName = params.firstName.trim().slice(0, 100) || 'Workspace'
  const lastName = params.lastName.trim().slice(0, 100) || firstName

  // 1. Idempotency check against existing tenant owner & operational employee
  const tenant = await prisma.tenants.findUnique({
    where: { id: params.tenantId },
    select: { owner_auth_user_id: true },
  })

  if (tenant?.owner_auth_user_id) {
    const existingEmployee = await prisma.employees.findUnique({
      where: { auth_user_id: tenant.owner_auth_user_id },
      include: {
        branches_employees_primary_branch_idTobranches: {
          select: { id: true, company_id: true },
        },
        employee_role_assignments_employee_role_assignments_employee_idToemployees: {
          where: {
            role_id: PUBLIC_SUPER_ADMIN_ROLE_ID,
            status: 'ACTIVE',
          },
          orderBy: { created_at: 'asc' },
          take: 1,
        },
      },
    })

    const existingAssignment =
      existingEmployee
        ?.employee_role_assignments_employee_role_assignments_employee_idToemployees[0]

    if (existingEmployee && existingAssignment) {
      return {
        alreadyProvisioned: true,
        authUserId: tenant.owner_auth_user_id,
        companyId: String(
          existingEmployee.branches_employees_primary_branch_idTobranches.company_id,
        ),
        branchId: String(existingEmployee.primary_branch_id),
        employeeId: String(existingEmployee.id),
        employeeNumber: existingEmployee.employee_number,
        roleAssignmentId: existingAssignment.id,
        email: existingEmployee.email,
        temporaryPassword: null,
      }
    }
  }

  // Ensure email isn't already bound to a different employee record
  await assertEmailAvailableForProvisioning(normalizedEmail)

  // 2. Verify target public.roles super_admin exists and is active
  const superAdminRole = await prisma.roles.findUnique({
    where: { id: PUBLIC_SUPER_ADMIN_ROLE_ID },
    select: { id: true, is_active: true },
  })
  if (!superAdminRole || !superAdminRole.is_active) {
    throw new AppError(
      `Operational super_admin role (${PUBLIC_SUPER_ADMIN_ROLE_ID}) is missing or inactive.`,
      {
        statusCode: 500,
        code: 'PUBLIC_SUPER_ADMIN_ROLE_MISSING',
      },
    )
  }

  // 3. Create Supabase Auth user with temporary password & metadata
  const temporaryPassword = generateTemporaryPassword()
  const { data: authCreated, error: authError } = await admin.auth.admin.createUser({
    email: normalizedEmail,
    password: temporaryPassword,
    email_confirm: true,
    user_metadata: {
      first_name: firstName,
      last_name: lastName,
      full_name: `${firstName} ${lastName}`,
      phone: normalizedPhone,
      tenant_id: params.tenantId,
      tenant_code: params.tenantCode,
    },
  })

  if (authError || !authCreated.user) {
    if (isDuplicateAuthEmailError(authError?.message, authError?.status)) {
      throw new ConflictError(
        `A Supabase Auth account with email ${normalizedEmail} already exists.`,
      )
    }
    throw new AppError(
      `Failed to create Supabase Auth user for workspace owner: ${authError?.message ?? 'Unknown error'}`,
      {
        statusCode: 500,
        code: 'AUTH_USER_CREATE_FAILED',
      },
    )
  }

  const createdAuthUserId = authCreated.user.id

  // 4. Provision public schema company, HQ branch, employee, role assignment & link tenant
  try {
    const provisioned = await prisma.$transaction(async (tx) => {
      const bwCountry = params.bluewaveCountryId
        ? await tx.countries.findUnique({
            where: { id: params.bluewaveCountryId },
            select: {
              iso2: true,
              iso3: true,
              name: true,
              phone_code: true,
              default_currency_code: true,
            },
          })
        : null

      let publicCountry = bwCountry
        ? await tx.public_countries.findFirst({
            where: {
              OR: [
                { iso2: bwCountry.iso2.trim().toUpperCase() },
                { iso3: bwCountry.iso3.trim().toUpperCase() },
              ],
            },
            select: { id: true },
          })
        : null

      if (!publicCountry && bwCountry) {
        publicCountry = await tx.public_countries.create({
          data: {
            iso2: bwCountry.iso2.trim().toUpperCase().slice(0, 2),
            iso3: bwCountry.iso3.trim().toUpperCase().slice(0, 3),
            name: bwCountry.name.trim().slice(0, 100),
            phone_code: bwCountry.phone_code?.trim().slice(0, 10) ?? null,
            is_active: true,
          },
          select: { id: true },
        })
      }

      if (!publicCountry) {
        publicCountry = await tx.public_countries.findFirst({
          where: { is_active: true },
          orderBy: { id: 'asc' },
          select: { id: true },
        })
      }

      if (!publicCountry) {
        throw new AppError('No active country available in public.countries.', {
          statusCode: 500,
          code: 'PUBLIC_COUNTRY_MISSING',
        })
      }

      const targetCurrencyCode = bwCountry?.default_currency_code?.trim().toUpperCase() || 'USD'
      const publicCurrency =
        (await tx.public_currencies.findUnique({
          where: { code: targetCurrencyCode },
          select: { id: true },
        })) ??
        (await tx.public_currencies.findUnique({
          where: { code: 'USD' },
          select: { id: true },
        })) ??
        (await tx.public_currencies.findFirst({
          where: { is_active: true },
          orderBy: { id: 'asc' },
          select: { id: true },
        }))

      if (!publicCurrency) {
        throw new AppError('No active currency available in public.currencies.', {
          statusCode: 500,
          code: 'PUBLIC_CURRENCY_MISSING',
        })
      }

      const branchType =
        (await tx.branch_types.findUnique({
          where: { code: HEAD_OFFICE_BRANCH_TYPE_CODE },
          select: { id: true },
        })) ??
        (await tx.branch_types.findFirst({
          where: { is_active: true },
          orderBy: { id: 'asc' },
          select: { id: true },
        }))

      if (!branchType) {
        throw new AppError('No active branch type available in public.branch_types.', {
          statusCode: 500,
          code: 'PUBLIC_BRANCH_TYPE_MISSING',
        })
      }

      const baseCompanyCode = params.tenantCode.trim().slice(0, 30)
      const existingCompanyWithCode = await tx.companies.findUnique({
        where: { code: baseCompanyCode },
        select: { id: true },
      })
      const companyCode = existingCompanyWithCode
        ? `${baseCompanyCode.slice(0, 23)}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`
        : baseCompanyCode

      const company = await tx.companies.create({
        data: {
          code: companyCode,
          legal_name: params.companyName.trim().slice(0, 200),
          commercial_name: params.companyName.trim().slice(0, 200),
          country_id: publicCountry.id,
          default_currency_id: publicCurrency.id,
          email: normalizedEmail.slice(0, 150),
          phone: normalizedPhone,
          is_active: true,
        },
        select: { id: true },
      })

      const branch = await tx.branches.create({
        data: {
          company_id: company.id,
          branch_code: 'HQ-01',
          name: `${params.companyName.trim().slice(0, 140)} HQ`,
          branch_type_id: branchType.id,
          email: normalizedEmail.slice(0, 150),
          phone: normalizedPhone,
          is_active: true,
        },
        select: { id: true },
      })

      const employee = await tx.employees.create({
        data: {
          auth_user_id: createdAuthUserId,
          employee_number: generateEmployeeNumber(),
          first_name: firstName,
          last_name: lastName,
          email: normalizedEmail.slice(0, 150),
          phone: normalizedPhone,
          job_title: 'Super Administrator',
          primary_branch_id: branch.id,
          status: 'ACTIVE',
          joined_at: new Date(),
          is_password_changed: false,
        },
        select: { id: true, employee_number: true, email: true },
      })

      const roleAssignment = await tx.employee_role_assignments.create({
        data: {
          id: crypto.randomUUID(),
          employee_id: employee.id,
          role_id: PUBLIC_SUPER_ADMIN_ROLE_ID,
          scope_type: DEFAULT_ROLE_SCOPE_TYPE,
          status: 'ACTIVE',
          assignment_reason: `Provisioned super admin on approval of workspace request ${params.requestCode}`,
        },
        select: { id: true },
      })

      await tx.tenants.update({
        where: { id: params.tenantId },
        data: { owner_auth_user_id: createdAuthUserId },
      })

      return {
        alreadyProvisioned: false,
        authUserId: createdAuthUserId,
        companyId: String(company.id),
        branchId: String(branch.id),
        employeeId: String(employee.id),
        employeeNumber: employee.employee_number,
        roleAssignmentId: roleAssignment.id,
        email: employee.email,
        temporaryPassword,
      }
    })

    return provisioned
  } catch (error) {
    // Compensating rollback so orphaned auth.users accounts are not left behind on DB failure
    await admin.auth.admin.deleteUser(createdAuthUserId).catch(() => {})
    throw error
  }
}

/**
 * Provisions a Supabase Auth account, public.companies, public.branches (HEAD_OFFICE),
 * public.employees, and super_admin public.employee_role_assignments for an approved tenant.
 * Idempotent across concurrent and repeated calls for the same tenantId.
 */
export async function provisionOperationalWorkspaceAdmin(
  params: ProvisionOperationalWorkspaceParams,
): Promise<WorkspaceProvisioningResult> {
  const existingFlight = inFlightProvisioning.get(params.tenantId)
  if (existingFlight) {
    const firstResult = await existingFlight
    return {
      ...firstResult,
      alreadyProvisioned: true,
      temporaryPassword: null,
    }
  }

  const promise = runProvisionOperationalWorkspaceAdmin(params)
  inFlightProvisioning.set(params.tenantId, promise)
  try {
    return await promise
  } finally {
    inFlightProvisioning.delete(params.tenantId)
  }
}
