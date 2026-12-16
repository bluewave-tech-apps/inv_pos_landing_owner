import crypto from 'node:crypto'
import { format } from 'date-fns'
import postgres, { type Sql } from 'postgres'
import { getServerEnv, resolvePgSslConfig } from '@/server/env'
import { AppError, ConflictError, ValidationError } from '@/server/middleware/error'
import { createSupabaseAdminClient } from '@/server/supabase'

export const PUBLIC_SUPER_ADMIN_ROLE_KEY = 'super_admin'
export const HEAD_OFFICE_BRANCH_TYPE_CODE = 'HEAD_OFFICE'
export const DEFAULT_ROLE_SCOPE_TYPE = 'COMPANY'

const TENANT_SCHEMA_NAME_REGEX = /^tenant_[a-z0-9][a-z0-9_]{0,55}$/

export interface ProvisionOperationalWorkspaceParams {
  tenantId: string
  tenantCode: string
  tenantSchemaName: string
  companyName: string
  companyEmail?: string | null
  firstName: string
  lastName: string
  email: string
  phone: string | null
  bluewaveCountryId: string | null
  defaultCurrencyCode?: string | null
  requestCode?: string | null
  assignmentReason?: string | null
}

export interface WorkspaceProvisioningResult {
  alreadyProvisioned: boolean
  tenantSchemaName: string
  authUserId: string
  companyId: string
  branchId: string
  employeeId: string
  employeeNumber: string
  roleId: string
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

const globalForOperationalSql = globalThis as unknown as {
  __bluewaveOperationalSql?: Sql
}

function getOperationalSql(): Sql {
  if (typeof window !== 'undefined') {
    throw new Error('getOperationalSql() must NEVER be called in browser context.')
  }

  if (!globalForOperationalSql.__bluewaveOperationalSql) {
    const env = getServerEnv()
    const ssl = resolvePgSslConfig(env)
    const connectTimeout =
      env.PG_CONNECTION_TIMEOUT_MS !== undefined
        ? Math.max(1, Math.ceil(env.PG_CONNECTION_TIMEOUT_MS / 1000))
        : 15
    const idleTimeout =
      env.PG_IDLE_TIMEOUT_MS !== undefined
        ? Math.max(1, Math.ceil(env.PG_IDLE_TIMEOUT_MS / 1000))
        : 20

    globalForOperationalSql.__bluewaveOperationalSql = postgres(
      env.DIRECT_URL ?? env.DATABASE_URL,
      {
        max: 5,
        idle_timeout: idleTimeout,
        connect_timeout: connectTimeout,
        ...(ssl !== undefined ? { ssl } : {}),
      },
    )
  }

  return globalForOperationalSql.__bluewaveOperationalSql
}

/**
 * Validates that a tenant schema name matches the safe PostgreSQL identifier convention
 * (`tenant_<slug>_<short8>`, lowercase alphanumeric/underscore, max 63 chars).
 */
export function assertValidTenantSchemaName(schemaName: string): string {
  const trimmed = schemaName.trim()
  if (!TENANT_SCHEMA_NAME_REGEX.test(trimmed) || trimmed.length > 63) {
    throw new ValidationError(`Invalid tenant schema name: ${schemaName}`)
  }
  return trimmed
}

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
 * Pre-checks that an applicant email is not already owned by an existing tenant owner /
 * Supabase Auth user (or an operational employee inside `tenantSchemaName` when supplied).
 */
export async function assertEmailAvailableForProvisioning(
  email: string,
  tenantSchemaName?: string,
): Promise<void> {
  const normalizedEmail = email.trim().toLowerCase()
  const sql = getOperationalSql()

  if (tenantSchemaName) {
    const validSchema = assertValidTenantSchemaName(tenantSchemaName)
    const [existingEmp] = await sql<{ id: string }[]>`
      SELECT id
      FROM ${sql(validSchema)}.employees
      WHERE lower(email) = ${normalizedEmail}
      LIMIT 1
    `
    if (existingEmp) {
      throw new ConflictError(
        `Cannot provision workspace: operational employee with email ${normalizedEmail} already exists in ${validSchema}.`,
      )
    }
    return
  }

  const [existingAuth] = await sql<{ id: string }[]>`
    SELECT id
    FROM auth.users
    WHERE lower(email) = ${normalizedEmail}
      AND deleted_at IS NULL
    LIMIT 1
  `
  if (existingAuth) {
    throw new ConflictError(
      `Cannot provision workspace: a Supabase Auth account with email ${normalizedEmail} already exists.`,
    )
  }
}

async function runProvisionOperationalWorkspaceAdmin(
  params: ProvisionOperationalWorkspaceParams,
): Promise<WorkspaceProvisioningResult> {
  const tenantSchemaName = assertValidTenantSchemaName(params.tenantSchemaName)
  const sql = getOperationalSql()
  const admin = createSupabaseAdminClient()
  const normalizedEmail = params.email.trim().toLowerCase()
  const normalizedCompanyEmail = (params.companyEmail?.trim() || normalizedEmail)
    .toLowerCase()
    .slice(0, 150)
  const normalizedPhone = params.phone?.trim() ? params.phone.trim().slice(0, 30) : null
  const firstName = params.firstName.trim().slice(0, 100) || 'Workspace'
  const lastName = params.lastName.trim().slice(0, 100) || firstName

  // 0. Ensure target tenant schema exists in PostgreSQL
  const [schemaRow] = await sql<{ schema_name: string }[]>`
    SELECT schema_name
    FROM information_schema.schemata
    WHERE schema_name = ${tenantSchemaName}
    LIMIT 1
  `
  if (!schemaRow) {
    throw new AppError(`Provisioned tenant schema ${tenantSchemaName} does not exist.`, {
      statusCode: 500,
      code: 'TENANT_SCHEMA_MISSING',
    })
  }

  // 1. Resolve target <tenantSchema>.roles super_admin by natural unique key
  const [superAdminRole] = await sql<{ id: string; key: string; is_active: boolean }[]>`
    SELECT id::text AS id, key, is_active
    FROM ${sql(tenantSchemaName)}.roles
    WHERE lower(key) = ${PUBLIC_SUPER_ADMIN_ROLE_KEY}
    LIMIT 1
  `
  if (!superAdminRole || !superAdminRole.is_active) {
    throw new AppError(
      `Operational ${PUBLIC_SUPER_ADMIN_ROLE_KEY} role is missing or inactive in ${tenantSchemaName}.`,
      {
        statusCode: 500,
        code: 'PUBLIC_SUPER_ADMIN_ROLE_MISSING',
      },
    )
  }

  // 2. Idempotency check against existing tenant owner & operational employee in the tenant schema
  const [tenant] = await sql<{ owner_auth_user_id: string | null }[]>`
    SELECT owner_auth_user_id
    FROM bluewave_core.tenants
    WHERE id = ${params.tenantId}
    LIMIT 1
  `

  if (tenant?.owner_auth_user_id) {
    const [existingEmployee] = await sql<
      {
        id: string
        employee_number: string
        email: string
        primary_branch_id: string
        company_id: string
        role_assignment_id: string | null
      }[]
    >`
      SELECT
        e.id::text AS id,
        e.employee_number,
        e.email,
        e.primary_branch_id::text AS primary_branch_id,
        b.company_id::text AS company_id,
        (
          SELECT era.id::text
          FROM ${sql(tenantSchemaName)}.employee_role_assignments era
          WHERE era.employee_id = e.id
            AND era.role_id = ${superAdminRole.id}::uuid
            AND era.status = 'ACTIVE'
          ORDER BY era.created_at ASC
          LIMIT 1
        ) AS role_assignment_id
      FROM ${sql(tenantSchemaName)}.employees e
      JOIN ${sql(tenantSchemaName)}.branches b ON b.id = e.primary_branch_id
      WHERE e.auth_user_id = ${tenant.owner_auth_user_id}::uuid
      LIMIT 1
    `

    if (existingEmployee?.role_assignment_id) {
      return {
        alreadyProvisioned: true,
        tenantSchemaName,
        authUserId: tenant.owner_auth_user_id,
        companyId: existingEmployee.company_id,
        branchId: existingEmployee.primary_branch_id,
        employeeId: existingEmployee.id,
        employeeNumber: existingEmployee.employee_number,
        roleId: superAdminRole.id,
        roleAssignmentId: existingEmployee.role_assignment_id,
        email: existingEmployee.email,
        temporaryPassword: null,
      }
    }
  }

  // Ensure email isn't already bound to a different employee record inside this tenant schema
  await assertEmailAvailableForProvisioning(normalizedEmail, tenantSchemaName)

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
      tenant_schema_name: tenantSchemaName,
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

  // 4. Provision company, HQ branch, employee, role assignment inside <tenantSchemaName> & link tenant
  let provisioned: WorkspaceProvisioningResult
  try {
    provisioned = await sql.begin(async (tx) => {
      // Pin transaction-local search_path so triggers & constraints inside <tenantSchemaName> resolve locally
      await tx`SELECT set_config('search_path', ${`${tenantSchemaName}, public, extensions, auth`}, true)`

      const [bwCountry] = params.bluewaveCountryId
        ? await tx<
            {
              iso2: string
              iso3: string
              name: string
              phone_code: string | null
              default_currency_code: string | null
            }[]
          >`
            SELECT iso2, iso3, name, phone_code, default_currency_code
            FROM bluewave_core.countries
            WHERE id = ${params.bluewaveCountryId}::uuid
            LIMIT 1
          `
        : await tx<
            {
              iso2: string
              iso3: string
              name: string
              phone_code: string | null
              default_currency_code: string | null
            }[]
          >`
            SELECT iso2, iso3, name, phone_code, default_currency_code
            FROM bluewave_core.countries
            WHERE is_active = true
            ORDER BY name ASC
            LIMIT 1
          `

      let tenantCountry: { id: number } | undefined
      if (bwCountry) {
        const iso2 = bwCountry.iso2.trim().toUpperCase().slice(0, 2)
        const iso3 = bwCountry.iso3.trim().toUpperCase().slice(0, 3)
        ;[tenantCountry] = await tx<{ id: number }[]>`
          SELECT id
          FROM ${tx(tenantSchemaName)}.countries
          WHERE iso2 = ${iso2} OR iso3 = ${iso3}
          LIMIT 1
        `
        if (!tenantCountry) {
          ;[tenantCountry] = await tx<{ id: number }[]>`
            INSERT INTO ${tx(tenantSchemaName)}.countries (
              iso2, iso3, name, phone_code, is_active
            )
            VALUES (
              ${iso2},
              ${iso3},
              ${bwCountry.name.trim().slice(0, 100)},
              ${bwCountry.phone_code?.trim().slice(0, 10) ?? null},
              true
            )
            RETURNING id
          `
        }
      }

      if (!tenantCountry) {
        ;[tenantCountry] = await tx<{ id: number }[]>`
          SELECT id
          FROM ${tx(tenantSchemaName)}.countries
          WHERE is_active = true
          ORDER BY id ASC
          LIMIT 1
        `
      }

      if (!tenantCountry) {
        ;[tenantCountry] = await tx<{ id: number }[]>`
          INSERT INTO ${tx(tenantSchemaName)}.countries (
            iso2, iso3, name, phone_code, is_active
          )
          VALUES ('US', 'USA', 'United States', '+1', true)
          RETURNING id
        `
      }

      if (!tenantCountry) {
        throw new AppError(`Failed to resolve or seed country in ${tenantSchemaName}.`, {
          statusCode: 500,
          code: 'PUBLIC_COUNTRY_MISSING',
        })
      }

      const targetCurrencyCode =
        params.defaultCurrencyCode?.trim().toUpperCase() ||
        bwCountry?.default_currency_code?.trim().toUpperCase() ||
        'USD'
      let [tenantCurrency] = await tx<{ id: number }[]>`
        SELECT id
        FROM ${tx(tenantSchemaName)}.currencies
        WHERE code = ${targetCurrencyCode}
        LIMIT 1
      `

      if (!tenantCurrency) {
        const [bwCurrency] = await tx<
          { code: string; name: string; symbol: string; decimal_places: number }[]
        >`
          SELECT code, name, symbol, decimal_places
          FROM bluewave_core.currencies
          WHERE code IN (${targetCurrencyCode}, 'USD')
          ORDER BY (code = ${targetCurrencyCode}) DESC
          LIMIT 1
        `

        const currencyToInsert = bwCurrency ?? {
          code: targetCurrencyCode.slice(0, 10),
          name: targetCurrencyCode === 'USD' ? 'US Dollar' : targetCurrencyCode,
          symbol: targetCurrencyCode === 'USD' ? '$' : targetCurrencyCode,
          decimal_places: 2,
        }

        ;[tenantCurrency] = await tx<{ id: number }[]>`
          INSERT INTO ${tx(tenantSchemaName)}.currencies (
            code, name, symbol, decimal_places, is_active
          )
          VALUES (
            ${currencyToInsert.code.trim().toUpperCase()},
            ${currencyToInsert.name.trim().slice(0, 100)},
            ${currencyToInsert.symbol.trim().slice(0, 10)},
            ${currencyToInsert.decimal_places},
            true
          )
          ON CONFLICT (code) DO UPDATE SET is_active = true
          RETURNING id
        `
      }

      if (!tenantCurrency) {
        throw new AppError(`Failed to resolve or seed currency in ${tenantSchemaName}.`, {
          statusCode: 500,
          code: 'PUBLIC_CURRENCY_MISSING',
        })
      }

      let [branchType] = await tx<{ id: number }[]>`
        SELECT id
        FROM ${tx(tenantSchemaName)}.branch_types
        WHERE code = ${HEAD_OFFICE_BRANCH_TYPE_CODE}
        LIMIT 1
      `

      if (!branchType) {
        ;[branchType] = await tx<{ id: number }[]>`
          SELECT id
          FROM ${tx(tenantSchemaName)}.branch_types
          WHERE is_active = true
          ORDER BY id ASC
          LIMIT 1
        `
      }

      if (!branchType) {
        ;[branchType] = await tx<{ id: number }[]>`
          INSERT INTO ${tx(tenantSchemaName)}.branch_types (
            code, name, description, is_active
          )
          VALUES (
            ${HEAD_OFFICE_BRANCH_TYPE_CODE},
            'Head Office',
            'Primary company headquarters branch',
            true
          )
          RETURNING id
        `
      }

      if (!branchType) {
        throw new AppError(`Failed to resolve or seed branch_type in ${tenantSchemaName}.`, {
          statusCode: 500,
          code: 'PUBLIC_BRANCH_TYPE_MISSING',
        })
      }

      const baseCompanyCode = params.tenantCode.trim().slice(0, 30)
      const [existingCompanyWithCode] = await tx<{ id: number }[]>`
        SELECT id
        FROM ${tx(tenantSchemaName)}.companies
        WHERE code = ${baseCompanyCode}
        LIMIT 1
      `
      const companyCode = existingCompanyWithCode
        ? `${baseCompanyCode.slice(0, 23)}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`
        : baseCompanyCode

      const [company] = await tx<{ id: number }[]>`
        INSERT INTO ${tx(tenantSchemaName)}.companies (
          code,
          legal_name,
          commercial_name,
          country_id,
          default_currency_id,
          email,
          phone,
          is_active
        )
        VALUES (
          ${companyCode},
          ${params.companyName.trim().slice(0, 200)},
          ${params.companyName.trim().slice(0, 200)},
          ${tenantCountry.id},
          ${tenantCurrency.id},
          ${normalizedCompanyEmail},
          ${normalizedPhone},
          true
        )
        RETURNING id
      `

      const [branch] = await tx<{ id: number }[]>`
        INSERT INTO ${tx(tenantSchemaName)}.branches (
          company_id,
          branch_code,
          name,
          branch_type_id,
          email,
          phone,
          is_active
        )
        VALUES (
          ${company!.id},
          'HQ-01',
          ${`${params.companyName.trim().slice(0, 140)} HQ`},
          ${branchType.id},
          ${normalizedCompanyEmail},
          ${normalizedPhone},
          true
        )
        RETURNING id
      `

      const employeeNumber = generateEmployeeNumber()
      const [employee] = await tx<{ id: number; employee_number: string; email: string }[]>`
        INSERT INTO ${tx(tenantSchemaName)}.employees (
          auth_user_id,
          employee_number,
          first_name,
          last_name,
          email,
          phone,
          job_title,
          primary_branch_id,
          status,
          joined_at,
          is_password_changed
        )
        VALUES (
          ${createdAuthUserId}::uuid,
          ${employeeNumber},
          ${firstName},
          ${lastName},
          ${normalizedEmail.slice(0, 150)},
          ${normalizedPhone},
          'Super Administrator',
          ${branch!.id},
          'ACTIVE',
          now(),
          false
        )
        RETURNING id, employee_number, email
      `

      const assignmentReason =
        params.assignmentReason ??
        (params.requestCode
          ? `Provisioned super admin on approval of workspace request ${params.requestCode}`
          : `Provisioned super admin via control plane (${params.tenantCode})`)

      const roleAssignmentId = crypto.randomUUID()
      await tx`
        INSERT INTO ${tx(tenantSchemaName)}.employee_role_assignments (
          id,
          employee_id,
          role_id,
          scope_type,
          status,
          assignment_reason
        )
        VALUES (
          ${roleAssignmentId}::uuid,
          ${employee!.id},
          ${superAdminRole.id}::uuid,
          ${DEFAULT_ROLE_SCOPE_TYPE},
          'ACTIVE',
          ${assignmentReason}
        )
      `

      await tx`
        UPDATE bluewave_core.tenants
        SET owner_auth_user_id = ${createdAuthUserId}::uuid
        WHERE id = ${params.tenantId}::uuid
      `

      await tx`
        UPDATE bluewave_core.tenant_deployments
        SET external_company_id = ${company!.id},
            provision_status = 'active',
            provisioned_at = COALESCE(provisioned_at, now()),
            last_error = NULL
        WHERE tenant_id = ${params.tenantId}::uuid
      `

      return {
        alreadyProvisioned: false,
        tenantSchemaName,
        authUserId: createdAuthUserId,
        companyId: String(company!.id),
        branchId: String(branch!.id),
        employeeId: String(employee!.id),
        employeeNumber: employee!.employee_number,
        roleId: superAdminRole.id,
        roleAssignmentId,
        email: employee!.email,
        temporaryPassword,
      }
    })
  } catch (error) {
    // Compensating rollback so orphaned auth.users accounts are not left behind on DB failure
    await admin.auth.admin.deleteUser(createdAuthUserId).catch(() => {})
    throw error
  }

  let env: ReturnType<typeof getServerEnv> | null = null
  try {
    env = getServerEnv()
  } catch {
    env = null
  }
  const resendKey = env?.RESEND_API_KEY?.trim()
  if (resendKey && env) {
    const redirectTo = `${env.APP_URL.replace(/\/$/, '')}/auth/callback?next=/auth/reset-password`
    const { data: linkData, error: linkError } = await admin.auth.admin.generateLink({
      type: 'recovery',
      email: normalizedEmail,
      options: { redirectTo },
    })
    const actionLink = linkData?.properties?.action_link
    if (!linkError && actionLink) {
      try {
        const subject = `Set up your ${params.companyName} workspace`
          .replace(/[\r\n]+/g, ' ')
          .trim()
        const resp = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          signal: AbortSignal.timeout(10_000),
          headers: {
            Authorization: `Bearer ${resendKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            from: 'BlueWave Control Plane <noreply@bluewave.local>',
            to: [normalizedEmail],
            subject,
            text: `Welcome to BlueWave, ${firstName}.\n\nYour workspace (${params.companyName}) is ready. Complete your password setup using the link below:\n${actionLink}\n`,
          }),
        })
        if (resp.ok) {
          return {
            ...provisioned,
            temporaryPassword: null,
          }
        }
      } catch {
        // Fall through to returning one-time temporary password if email delivery fails
      }
    }
  }

  return provisioned
}

/**
 * Provisions a Supabase Auth account and creates the initial operational company,
 * HQ branch (`HEAD_OFFICE`), employee, and `super_admin` role assignment inside
 * the tenant's dedicated schema (`tenantSchemaName`).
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
