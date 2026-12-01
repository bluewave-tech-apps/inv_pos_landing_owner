import { z } from 'zod'
import { PERMISSIONS } from '@/lib/permissions'
import { writeAuditLog } from '@/server/audit'
import { AppError, NotFoundError, ValidationError } from '@/server/middleware/error'
import { createSupabaseAdminClient } from '@/server/supabase'
import { generateOverageInvoiceForTenant } from '@/server/usage/metering-engine'
import { requireStaffPermission } from './auth.server'
import type { StaffActionContext } from './rbac.server'

export interface UsageMetricOverviewItem {
  id: string
  code: string
  name: string
  unitLabel: string
  aggregationMethod: string
  isActive: boolean
}

export interface UsagePricingRuleDTO {
  id: string
  metricId: string
  metricCode: string
  metricName: string
  planVersionId: string | null
  planLabel: string
  currencyCode: string
  includedQuantity: number
  overageUnitPrice: number
  overageBlockSize: number
  enforcementMode: 'bill_overage' | 'block' | 'notify_only'
  isActive: boolean
}

export interface UsageTenantSummaryRow {
  tenantId: string
  tenantCode: string
  companyName: string
  metricId: string
  metricCode: string
  metricName: string
  periodStart: string
  periodEnd: string
  totalQuantity: number
  includedQuantity: number
  prepaidUsedQuantity: number
  overageQuantity: number
  overageAmount: number
  includedRemaining: number
  prepaidRemaining: number
}

export interface UsageTransactionDTO {
  id: string
  tenantId: string
  tenantCode: string
  companyName: string
  metricCode: string
  metricName: string
  transactionType: string
  unitsDelta: number
  referenceId: string | null
  createdAt: string
}

export interface TenantUsageDetailDTO {
  tenantId: string
  tenantCode: string
  companyName: string
  defaultCurrencyCode: string
  metrics: UsageMetricOverviewItem[]
  balances: Array<{
    metricId: string
    metricCode: string
    metricName: string
    unitLabel: string
    periodStart: string
    periodEnd: string
    totalQuantity: number
    includedQuantity: number
    includedRemaining: number
    prepaidRemaining: number
    overageQuantity: number
    overageAmount: number
  }>
  packages: Array<{
    id: string
    metricCode: string
    metricName: string
    packageName: string
    purchasedUnits: number
    remainingUnits: number
    pricePaid: number
    currencyCode: string
    status: string
    expiresAt: string | null
    createdAt: string
  }>
  alerts: Array<{
    id: string
    metricCode: string
    thresholdPercent: number
    periodStart: string
    triggeredAt: string
  }>
  limits: Array<{
    metricId: string
    metricCode: string
    hardLimit: number | null
    softAlertThresholds: number[]
    enforcementMode: 'bill_overage' | 'block' | 'notify_only'
  }>
}

export const upsertUsagePricingRuleSchema = z.object({
  metricId: z.string().uuid(),
  planVersionId: z.string().uuid().optional().nullable(),
  currencyCode: z.string().trim().length(3).toUpperCase().default('USD'),
  includedQuantity: z.number().min(0),
  overageUnitPrice: z.number().min(0),
  overageBlockSize: z.number().positive().default(1),
  enforcementMode: z.enum(['bill_overage', 'block', 'notify_only']).default('bill_overage'),
  isActive: z.boolean().default(true),
})

export const grantUsagePackageSchema = z.object({
  tenantId: z.string().uuid(),
  metricId: z.string().uuid(),
  packageName: z.string().trim().min(2).max(160),
  purchasedUnits: z.number().positive(),
  pricePaid: z.number().min(0).default(0),
  currencyCode: z.string().trim().length(3).toUpperCase().default('USD'),
  expiresAt: z.string().datetime().optional().nullable(),
})

export const upsertTenantUsageLimitSchema = z.object({
  tenantId: z.string().uuid(),
  metricId: z.string().uuid(),
  hardLimit: z.number().min(0).optional().nullable(),
  softAlertThresholds: z.array(z.number().int().min(1).max(1000)).min(1).default([80, 100]),
  enforcementMode: z.enum(['bill_overage', 'block', 'notify_only']).default('bill_overage'),
})

export async function listUsageSummaryHandler(ctx: StaffActionContext): Promise<{
  metrics: UsageMetricOverviewItem[]
  rules: UsagePricingRuleDTO[]
  aggregations: UsageTenantSummaryRow[]
  tenants: Array<{ id: string; tenantCode: string; companyName: string }>
}> {
  requireStaffPermission(ctx, PERMISSIONS.USAGE_VIEW)
  const admin = createSupabaseAdminClient()

  const [metricsRes, rulesRes, aggRes, balRes, tenantsRes] = await Promise.all([
    admin.from('usage_metrics').select('*').order('code'),
    admin
      .from('usage_pricing_rules')
      .select('*, usage_metrics(code, name), plan_versions(version_number, plans(name))')
      .order('created_at', { ascending: false }),
    admin
      .from('usage_aggregations')
      .select('*, tenants(tenant_code, company_name), usage_metrics(code, name)')
      .order('period_start', { ascending: false })
      .limit(100),
    admin.from('tenant_usage_balances').select('*'),
    admin
      .from('tenants')
      .select('id, tenant_code, company_name')
      .is('deleted_at', null)
      .order('company_name'),
  ])

  if (metricsRes.error) {
    throw new AppError(`Failed to load usage metrics: ${metricsRes.error.message}`, {
      statusCode: 500,
      code: 'USAGE_METRICS_FAILED',
    })
  }

  const balanceMap = new Map<string, { includedRemaining: number; prepaidRemaining: number }>()
  for (const b of balRes.data ?? []) {
    balanceMap.set(`${b.tenant_id}:${b.metric_id}:${b.period_start}`, {
      includedRemaining: Number(b.included_remaining),
      prepaidRemaining: Number(b.prepaid_remaining),
    })
  }

  return {
    metrics: (metricsRes.data ?? []).map((m) => ({
      id: m.id,
      code: m.code,
      name: m.name,
      unitLabel: m.unit_label,
      aggregationMethod: m.aggregation_method,
      isActive: m.is_active,
    })),
    rules: (rulesRes.data ?? []).map((r) => {
      const m = Array.isArray(r.usage_metrics) ? r.usage_metrics[0] : r.usage_metrics
      const pv = Array.isArray(r.plan_versions) ? r.plan_versions[0] : r.plan_versions
      const planRel = pv && pv.plans ? (Array.isArray(pv.plans) ? pv.plans[0] : pv.plans) : null
      return {
        id: r.id,
        metricId: r.metric_id,
        metricCode: m?.code ?? '',
        metricName: m?.name ?? '',
        planVersionId: r.plan_version_id,
        planLabel: pv ? `${planRel?.name ?? 'Plan'} v${pv.version_number}` : 'Global Default',
        currencyCode: r.currency_code,
        includedQuantity: Number(r.included_quantity),
        overageUnitPrice: Number(r.overage_unit_price),
        overageBlockSize: Number(r.overage_block_size),
        enforcementMode: r.enforcement_mode as 'bill_overage' | 'block' | 'notify_only',
        isActive: r.is_active,
      }
    }),
    aggregations: (aggRes.data ?? []).map((a) => {
      const t = Array.isArray(a.tenants) ? a.tenants[0] : a.tenants
      const m = Array.isArray(a.usage_metrics) ? a.usage_metrics[0] : a.usage_metrics
      const bal = balanceMap.get(`${a.tenant_id}:${a.metric_id}:${a.period_start}`)
      return {
        tenantId: a.tenant_id,
        tenantCode: t?.tenant_code ?? '',
        companyName: t?.company_name ?? '',
        metricId: a.metric_id,
        metricCode: m?.code ?? '',
        metricName: m?.name ?? '',
        periodStart: a.period_start,
        periodEnd: a.period_end,
        totalQuantity: Number(a.total_quantity),
        includedQuantity: Number(a.included_quantity),
        prepaidUsedQuantity: Number(a.prepaid_used_quantity),
        overageQuantity: Number(a.overage_quantity),
        overageAmount: Number(a.overage_amount),
        includedRemaining: bal?.includedRemaining ?? 0,
        prepaidRemaining: bal?.prepaidRemaining ?? 0,
      }
    }),
    tenants: (tenantsRes.data ?? []).map((t) => ({
      id: t.id,
      tenantCode: t.tenant_code,
      companyName: t.company_name,
    })),
  }
}

export async function listUsageTransactionsHandler(
  ctx: StaffActionContext,
  rawTenantId?: unknown,
): Promise<{ items: UsageTransactionDTO[] }> {
  requireStaffPermission(ctx, PERMISSIONS.USAGE_VIEW)
  const admin = createSupabaseAdminClient()

  let query = admin
    .from('tenant_usage_transactions')
    .select('*, tenants(tenant_code, company_name), usage_metrics(code, name)')
    .order('created_at', { ascending: false })
    .limit(200)

  if (typeof rawTenantId === 'string' && rawTenantId.length > 0) {
    query = query.eq('tenant_id', rawTenantId)
  }

  const { data, error } = await query
  if (error) {
    throw new AppError(`Failed to load usage transactions: ${error.message}`, {
      statusCode: 500,
      code: 'USAGE_TX_FAILED',
    })
  }

  return {
    items: (data ?? []).map((row) => {
      const t = Array.isArray(row.tenants) ? row.tenants[0] : row.tenants
      const m = Array.isArray(row.usage_metrics) ? row.usage_metrics[0] : row.usage_metrics
      return {
        id: row.id,
        tenantId: row.tenant_id,
        tenantCode: t?.tenant_code ?? '',
        companyName: t?.company_name ?? '',
        metricCode: m?.code ?? '',
        metricName: m?.name ?? '',
        transactionType: row.transaction_type,
        unitsDelta: Number(row.units_delta),
        referenceId: row.reference_id,
        createdAt: row.created_at,
      }
    }),
  }
}

export async function upsertUsagePricingRuleHandler(
  ctx: StaffActionContext,
  rawInput: unknown,
): Promise<{ ruleId: string }> {
  requireStaffPermission(ctx, PERMISSIONS.USAGE_MANAGE)
  const parsed = upsertUsagePricingRuleSchema.safeParse(rawInput)
  if (!parsed.success) {
    throw new ValidationError('Invalid usage pricing rule payload.', parsed.error.flatten())
  }
  const input = parsed.data
  const admin = createSupabaseAdminClient()

  // Lookup existing matching rule to update cleanly across NULL plan_version_id
  let existingQuery = admin
    .from('usage_pricing_rules')
    .select('id')
    .eq('metric_id', input.metricId)
    .eq('currency_code', input.currencyCode)

  existingQuery = input.planVersionId
    ? existingQuery.eq('plan_version_id', input.planVersionId)
    : existingQuery.is('plan_version_id', null)

  const { data: existing } = await existingQuery.maybeSingle()

  let ruleId: string
  if (existing) {
    const { error } = await admin
      .from('usage_pricing_rules')
      .update({
        included_quantity: input.includedQuantity,
        overage_unit_price: input.overageUnitPrice,
        overage_block_size: input.overageBlockSize,
        enforcement_mode: input.enforcementMode,
        is_active: input.isActive,
      })
      .eq('id', existing.id)
    if (error) {
      throw new AppError(`Failed to update pricing rule: ${error.message}`, {
        statusCode: 500,
        code: 'USAGE_RULE_UPDATE_FAILED',
      })
    }
    ruleId = existing.id
  } else {
    const { data: created, error } = await admin
      .from('usage_pricing_rules')
      .insert({
        metric_id: input.metricId,
        plan_version_id: input.planVersionId ?? null,
        currency_code: input.currencyCode,
        included_quantity: input.includedQuantity,
        overage_unit_price: input.overageUnitPrice,
        overage_block_size: input.overageBlockSize,
        enforcement_mode: input.enforcementMode,
        is_active: input.isActive,
      })
      .select('id')
      .single()

    if (error || !created) {
      throw new AppError(`Failed to create pricing rule: ${error?.message ?? 'unknown'}`, {
        statusCode: 500,
        code: 'USAGE_RULE_CREATE_FAILED',
      })
    }
    ruleId = created.id
  }

  await writeAuditLog({
    actorPlatformUserId: ctx.platformUser.id,
    actorRoleCode: ctx.roles[0]?.code ?? null,
    action: 'usage.pricing_rule_upserted',
    moduleCode: 'usage',
    entityType: 'usage_pricing_rule',
    entityId: ruleId,
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
    correlationId: ctx.correlationId,
    afterData: input,
  })

  return { ruleId }
}

export async function grantUsagePackageHandler(
  ctx: StaffActionContext,
  rawInput: unknown,
): Promise<{ packageId: string; remainingUnits: number }> {
  requireStaffPermission(ctx, PERMISSIONS.USAGE_ADJUST)
  const parsed = grantUsagePackageSchema.safeParse(rawInput)
  if (!parsed.success) {
    throw new ValidationError('Invalid prepaid usage package payload.', parsed.error.flatten())
  }
  const input = parsed.data
  const admin = createSupabaseAdminClient()

  const { data: pkg, error } = await admin
    .from('tenant_usage_packages')
    .insert({
      tenant_id: input.tenantId,
      metric_id: input.metricId,
      package_name: input.packageName,
      purchased_units: input.purchasedUnits,
      remaining_units: input.purchasedUnits,
      price_paid: input.pricePaid,
      currency_code: input.currencyCode,
      expires_at: input.expiresAt ?? null,
      status: 'active',
    })
    .select('id, remaining_units')
    .single()

  if (error || !pkg) {
    throw new AppError(`Failed to grant usage package: ${error?.message ?? 'unknown'}`, {
      statusCode: 500,
      code: 'USAGE_PACKAGE_FAILED',
    })
  }

  await admin.from('tenant_usage_transactions').insert({
    tenant_id: input.tenantId,
    metric_id: input.metricId,
    transaction_type: 'grant_package',
    units_delta: input.purchasedUnits,
    reference_id: pkg.id,
  })

  // Refresh any current period balance snapshot
  const { data: latestBal } = await admin
    .from('tenant_usage_balances')
    .select('id, prepaid_remaining')
    .eq('tenant_id', input.tenantId)
    .eq('metric_id', input.metricId)
    .order('period_start', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (latestBal) {
    await admin
      .from('tenant_usage_balances')
      .update({
        prepaid_remaining: Number(latestBal.prepaid_remaining) + input.purchasedUnits,
      })
      .eq('id', latestBal.id)
  }

  await writeAuditLog({
    actorPlatformUserId: ctx.platformUser.id,
    actorRoleCode: ctx.roles[0]?.code ?? null,
    action: 'usage.package_granted',
    moduleCode: 'usage',
    entityType: 'tenant_usage_package',
    entityId: pkg.id,
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
    correlationId: ctx.correlationId,
    afterData: input,
  })

  return { packageId: pkg.id, remainingUnits: Number(pkg.remaining_units) }
}

export async function upsertTenantUsageLimitHandler(
  ctx: StaffActionContext,
  rawInput: unknown,
): Promise<{ limitId: string }> {
  requireStaffPermission(ctx, PERMISSIONS.USAGE_MANAGE)
  const parsed = upsertTenantUsageLimitSchema.safeParse(rawInput)
  if (!parsed.success) {
    throw new ValidationError('Invalid usage limit payload.', parsed.error.flatten())
  }
  const input = parsed.data
  const admin = createSupabaseAdminClient()

  const { data, error } = await admin
    .from('usage_limits')
    .upsert(
      {
        tenant_id: input.tenantId,
        metric_id: input.metricId,
        hard_limit: input.hardLimit ?? null,
        soft_alert_thresholds: input.softAlertThresholds,
        enforcement_mode: input.enforcementMode,
      },
      { onConflict: 'tenant_id,metric_id' },
    )
    .select('id')
    .single()

  if (error || !data) {
    throw new AppError(`Failed to update tenant usage limit: ${error?.message ?? 'unknown'}`, {
      statusCode: 500,
      code: 'USAGE_LIMIT_FAILED',
    })
  }

  await writeAuditLog({
    actorPlatformUserId: ctx.platformUser.id,
    actorRoleCode: ctx.roles[0]?.code ?? null,
    action: 'usage.limit_updated',
    moduleCode: 'usage',
    entityType: 'usage_limit',
    entityId: data.id,
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
    correlationId: ctx.correlationId,
    afterData: input,
  })

  return { limitId: data.id }
}

export async function getTenantUsageSummaryHandler(
  ctx: StaffActionContext,
  rawTenantId: unknown,
): Promise<TenantUsageDetailDTO> {
  requireStaffPermission(ctx, PERMISSIONS.USAGE_VIEW)
  const idParsed = z.string().uuid().safeParse(rawTenantId)
  if (!idParsed.success) throw new ValidationError('Invalid tenant ID.')
  const tenantId = idParsed.data
  const admin = createSupabaseAdminClient()

  const [tenantRes, metricsRes, aggRes, balRes, pkgRes, alertRes, limitRes] = await Promise.all([
    admin
      .from('tenants')
      .select('id, tenant_code, company_name, default_currency_code')
      .eq('id', tenantId)
      .maybeSingle(),
    admin.from('usage_metrics').select('*').order('code'),
    admin
      .from('usage_aggregations')
      .select('*, usage_metrics(code, name, unit_label)')
      .eq('tenant_id', tenantId)
      .order('period_start', { ascending: false }),
    admin.from('tenant_usage_balances').select('*').eq('tenant_id', tenantId),
    admin
      .from('tenant_usage_packages')
      .select('*, usage_metrics(code, name)')
      .eq('tenant_id', tenantId)
      .order('created_at', { ascending: false }),
    admin
      .from('usage_alerts')
      .select('*, usage_metrics(code)')
      .eq('tenant_id', tenantId)
      .order('triggered_at', { ascending: false })
      .limit(50),
    admin.from('usage_limits').select('*, usage_metrics(code)').eq('tenant_id', tenantId),
  ])

  if (!tenantRes.data) throw new NotFoundError('Tenant was not found.')

  const balMap = new Map<string, { includedRemaining: number; prepaidRemaining: number }>()
  for (const b of balRes.data ?? []) {
    balMap.set(`${b.metric_id}:${b.period_start}`, {
      includedRemaining: Number(b.included_remaining),
      prepaidRemaining: Number(b.prepaid_remaining),
    })
  }

  return {
    tenantId: tenantRes.data.id,
    tenantCode: tenantRes.data.tenant_code,
    companyName: tenantRes.data.company_name,
    defaultCurrencyCode: tenantRes.data.default_currency_code,
    metrics: (metricsRes.data ?? []).map((m) => ({
      id: m.id,
      code: m.code,
      name: m.name,
      unitLabel: m.unit_label,
      aggregationMethod: m.aggregation_method,
      isActive: m.is_active,
    })),
    balances: (aggRes.data ?? []).map((a) => {
      const m = Array.isArray(a.usage_metrics) ? a.usage_metrics[0] : a.usage_metrics
      const bal = balMap.get(`${a.metric_id}:${a.period_start}`)
      return {
        metricId: a.metric_id,
        metricCode: m?.code ?? '',
        metricName: m?.name ?? '',
        unitLabel: m?.unit_label ?? 'units',
        periodStart: a.period_start,
        periodEnd: a.period_end,
        totalQuantity: Number(a.total_quantity),
        includedQuantity: Number(a.included_quantity),
        includedRemaining: bal?.includedRemaining ?? 0,
        prepaidRemaining: bal?.prepaidRemaining ?? 0,
        overageQuantity: Number(a.overage_quantity),
        overageAmount: Number(a.overage_amount),
      }
    }),
    packages: (pkgRes.data ?? []).map((p) => {
      const m = Array.isArray(p.usage_metrics) ? p.usage_metrics[0] : p.usage_metrics
      return {
        id: p.id,
        metricCode: m?.code ?? '',
        metricName: m?.name ?? '',
        packageName: p.package_name,
        purchasedUnits: Number(p.purchased_units),
        remainingUnits: Number(p.remaining_units),
        pricePaid: Number(p.price_paid),
        currencyCode: p.currency_code,
        status: p.status,
        expiresAt: p.expires_at,
        createdAt: p.created_at,
      }
    }),
    alerts: (alertRes.data ?? []).map((al) => {
      const m = Array.isArray(al.usage_metrics) ? al.usage_metrics[0] : al.usage_metrics
      return {
        id: al.id,
        metricCode: m?.code ?? '',
        thresholdPercent: al.threshold_percent,
        periodStart: al.period_start,
        triggeredAt: al.triggered_at,
      }
    }),
    limits: (limitRes.data ?? []).map((l) => {
      const m = Array.isArray(l.usage_metrics) ? l.usage_metrics[0] : l.usage_metrics
      return {
        metricId: l.metric_id,
        metricCode: m?.code ?? '',
        hardLimit: l.hard_limit !== null ? Number(l.hard_limit) : null,
        softAlertThresholds: l.soft_alert_thresholds,
        enforcementMode: l.enforcement_mode as 'bill_overage' | 'block' | 'notify_only',
      }
    }),
  }
}

export async function generateOverageInvoiceHandler(
  ctx: StaffActionContext,
  rawTenantId: unknown,
): Promise<{ invoiceId: string | null; overageCount: number; totalAmount: number }> {
  requireStaffPermission(ctx, PERMISSIONS.INVOICES_CREATE)
  const idParsed = z.string().uuid().safeParse(rawTenantId)
  if (!idParsed.success) throw new ValidationError('Invalid tenant ID.')
  return generateOverageInvoiceForTenant(idParsed.data, ctx.platformUser.id)
}
