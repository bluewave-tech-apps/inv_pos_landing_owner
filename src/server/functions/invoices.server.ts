import crypto from 'node:crypto'
import { z } from 'zod'
import type { UiLocale } from '@/i18n/config'
import { PERMISSIONS } from '@/lib/permissions'
import { sanitizeFilename } from '@/lib/url-safety'
import { safeWriteAuditLog, writeAuditLog } from '@/server/audit'
import { calculateInvoiceAmounts } from '@/server/billing/invoice-calculator'
import { generateInvoicePdfBytes } from '@/server/billing/pdf-generator'
import {
  buildSubscriptionInvoiceLines,
  type SubscriptionInvoiceAddonItem,
  type SubscriptionInvoiceUsageOverageItem,
} from '@/server/billing/subscription-invoice-builder'
import {
  AppError,
  AuthorizationError,
  ConflictError,
  NotFoundError,
  ValidationError,
} from '@/server/middleware/error'
import { createSupabaseAdminClient } from '@/server/supabase'
import type { InvoiceStatus, InvoiceType, Json } from '@/types/domain'
import { requireStaffPermission } from './auth.server'
import type { StaffActionContext } from './rbac.server'

export interface AdminInvoiceListItem {
  id: string
  invoiceNumber: string | null
  tenantId: string
  tenantCode: string
  companyName: string
  invoiceType: InvoiceType
  status: InvoiceStatus
  currencyCode: string
  totalAmount: number
  amountPaid: number
  amountDue: number
  issuedAt: string | null
  dueAt: string | null
  finalizedAt: string | null
  createdAt: string
}

export interface InvoiceSubscriptionSummaryDTO {
  subscriptionId: string
  planCode: string
  planName: string
  planVersionNumber: number
  billingIntervalCode: string
  periodStart: string | null
  periodEnd: string | null
  includedProducts: Array<{ code: string; name: string }>
}

export interface AdminInvoiceDetailDTO {
  id: string
  invoiceNumber: string | null
  tenantId: string
  tenantCode: string
  companyName: string
  legalName: string
  billingEmail: string
  customerPhone: string | null
  billingAddressLines: string[]
  taxId: string | null
  taxExempt: boolean
  issuer: {
    name: string
    supportEmail: string | null
    supportPhone: string | null
    defaultDueDays: number | null
  }
  subscriptionId: string | null
  subscriptionSummary: InvoiceSubscriptionSummaryDTO | null
  invoiceType: InvoiceType
  status: InvoiceStatus
  currencyCode: string
  subtotalAmount: number
  discountAmount: number
  taxAmount: number
  totalAmount: number
  amountPaid: number
  amountDue: number
  issuedAt: string | null
  dueAt: string | null
  finalizedAt: string | null
  paidAt: string | null
  billingSnapshot: Json
  lines: Array<{
    id: string
    lineType: string
    description: string
    quantity: number
    unitAmount: number
    discountAmount: number
    taxAmount: number
    lineTotal: number
    periodStart: string | null
    periodEnd: string | null
    metadata: Json
  }>
  taxes: Array<{
    id: string
    taxName: string
    ratePercent: number
    taxableAmount: number
    taxAmount: number
  }>
  creditNotes: Array<{
    id: string
    creditNoteNumber: string
    status: string
    totalAmount: number
    reason: string
    issuedAt: string | null
  }>
  events: Array<{
    id: string
    eventType: string
    payload: Json
    createdAt: string
  }>
  allocations: Array<{
    id: string
    paymentId: string
    paymentNumber: string
    amount: number
    allocatedAt: string
  }>
}

export interface TenantBillingPreviewDTO {
  tenant: {
    id: string
    tenantCode: string
    companyName: string
    defaultCurrencyCode: string
    taxExempt: boolean
  }
  activeSubscription: {
    id: string
    status: string
    planId: string
    planCode: string
    planName: string
    planVersionId: string
    planVersionNumber: number
    billingIntervalCode: string
    currencyCode: string
    currentPeriodStart: string
    currentPeriodEnd: string
    baseUnitAmount: number
    includedProducts: Array<{
      id: string
      code: string
      name: string
      modules: string[]
    }>
  } | null
  addons: SubscriptionInvoiceAddonItem[]
  unbilledOverages: SubscriptionInvoiceUsageOverageItem[]
  existingPeriodInvoice: {
    id: string
    invoiceNumber: string | null
    status: string
    totalAmount: number
  } | null
  suggestedLines: Array<{
    lineType: string
    description: string
    quantity: number
    unitAmount: number
    periodStart: string | null
    periodEnd: string | null
  }>
}

const invoiceLineSchema = z.object({
  lineType: z
    .enum(['subscription', 'addon', 'usage', 'one_time', 'discount', 'proration', 'adjustment'])
    .default('one_time'),
  description: z.string().trim().min(2).max(240),
  quantity: z.number().positive(),
  unitAmount: z.number().min(0),
  discountAmount: z.number().min(0).optional(),
  periodStart: z.string().datetime().optional().nullable(),
  periodEnd: z.string().datetime().optional().nullable(),
  metadata: z.record(z.string(), z.unknown()).optional(),
})

export const createDraftInvoiceSchema = z.object({
  tenantId: z.string().uuid(),
  subscriptionId: z.string().uuid().optional().nullable(),
  invoiceType: z
    .enum(['subscription', 'renewal', 'addon', 'usage', 'one_time', 'adjustment'])
    .default('one_time'),
  currencyCode: z.string().trim().length(3).toUpperCase().default('USD'),
  couponCode: z.string().trim().toUpperCase().optional().nullable(),
  taxRateId: z.string().uuid().optional().nullable(),
  lines: z.array(invoiceLineSchema).min(1).max(200),
})

export const generateSubscriptionInvoiceSchema = z.object({
  tenantId: z.string().uuid(),
  subscriptionId: z.string().uuid().optional().nullable(),
  invoiceType: z.enum(['subscription', 'renewal']).default('subscription'),
  includeAddons: z.boolean().default(true),
  includeUnbilledUsage: z.boolean().default(false),
  extraLines: z.array(invoiceLineSchema).max(200).default([]),
  couponCode: z.string().trim().toUpperCase().optional().nullable(),
  taxRateId: z.string().uuid().optional().nullable(),
  finalizeImmediately: z.boolean().default(false),
  allowDuplicatePeriod: z.boolean().default(false),
})

export const issueCreditNoteSchema = z.object({
  invoiceId: z.string().uuid(),
  reason: z.string().trim().min(3).max(500),
  lines: z
    .array(
      z.object({
        invoiceLineId: z.string().uuid().optional().nullable(),
        description: z.string().trim().min(2).max(240),
        quantity: z.number().positive(),
        unitAmount: z.number().min(0),
        taxAmount: z.number().min(0).default(0),
      }),
    )
    .min(1)
    .max(200),
})

export async function ensureBillingCustomer(tenantId: string, currencyCode = 'USD') {
  const admin = createSupabaseAdminClient()
  const { data: existing } = await admin
    .from('billing_customers')
    .select('id, default_currency_code, tax_exempt')
    .eq('tenant_id', tenantId)
    .maybeSingle()

  if (existing) return existing

  const { data: tenant } = await admin
    .from('tenants')
    .select('id, company_name, legal_name, email, tax_registration_number, default_currency_code')
    .eq('id', tenantId)
    .maybeSingle()

  if (!tenant) throw new NotFoundError('Tenant was not found.')

  const { data: customer, error } = await admin
    .from('billing_customers')
    .insert({
      tenant_id: tenantId,
      default_currency_code: tenant.default_currency_code ?? currencyCode,
      tax_exempt: false,
    })
    .select('id, default_currency_code, tax_exempt')
    .single()

  if (error || !customer) {
    throw new AppError(`Failed to initialize billing customer: ${error?.message ?? 'unknown'}`, {
      statusCode: 500,
      code: 'BILLING_CUSTOMER_FAILED',
    })
  }

  await admin.from('billing_profiles').insert({
    billing_customer_id: customer.id,
    billing_name: tenant.legal_name || tenant.company_name,
    billing_email: tenant.email,
    billing_address: {},
    tax_id: tenant.tax_registration_number,
  })

  return customer
}

export async function listInvoicesHandler(
  ctx: StaffActionContext,
  rawTenantId?: unknown,
): Promise<{
  items: AdminInvoiceListItem[]
  tenants: Array<{ id: string; tenantCode: string; companyName: string }>
  taxRates: Array<{ id: string; code: string; name: string; ratePercent: number }>
  coupons: Array<{
    id: string
    code: string
    name: string
    discountType: string
    discountValue: number
  }>
}> {
  requireStaffPermission(ctx, PERMISSIONS.INVOICES_VIEW)
  const admin = createSupabaseAdminClient()

  let query = admin
    .from('invoices')
    .select('*, tenants(tenant_code, company_name)')
    .order('created_at', { ascending: false })
    .limit(200)

  if (typeof rawTenantId === 'string' && rawTenantId.length > 0) {
    const tenantIdParsed = z.string().uuid().safeParse(rawTenantId)
    if (!tenantIdParsed.success) {
      throw new ValidationError('Invalid tenant ID filter.')
    }
    query = query.eq('tenant_id', tenantIdParsed.data)
  }

  const [invRes, tenantsRes, taxRes, couponRes] = await Promise.all([
    query,
    admin
      .from('tenants')
      .select('id, tenant_code, company_name')
      .is('deleted_at', null)
      .order('company_name'),
    admin
      .from('tax_rates')
      .select('id, code, name, rate_percent')
      .eq('is_active', true)
      .order('code'),
    admin
      .from('coupons')
      .select('id, code, name, discount_type, discount_value')
      .eq('is_active', true)
      .order('code'),
  ])

  if (invRes.error) {
    throw new AppError(`Failed to load invoices: ${invRes.error.message}`, {
      statusCode: 500,
      code: 'INVOICES_LIST_FAILED',
    })
  }

  return {
    items: (invRes.data ?? []).map((inv) => {
      const tenant = Array.isArray(inv.tenants) ? inv.tenants[0] : inv.tenants
      return {
        id: inv.id,
        invoiceNumber: inv.invoice_number,
        tenantId: inv.tenant_id,
        tenantCode: tenant?.tenant_code ?? '',
        companyName: tenant?.company_name ?? '',
        invoiceType: inv.invoice_type as InvoiceType,
        status: inv.status as InvoiceStatus,
        currencyCode: inv.currency_code,
        totalAmount: Number(inv.total_amount),
        amountPaid: Number(inv.amount_paid),
        amountDue: Number(inv.amount_due),
        issuedAt: inv.issued_at,
        dueAt: inv.due_at,
        finalizedAt: inv.finalized_at,
        createdAt: inv.created_at,
      }
    }),
    tenants: (tenantsRes.data ?? []).map((t) => ({
      id: t.id,
      tenantCode: t.tenant_code,
      companyName: t.company_name,
    })),
    taxRates: (taxRes.data ?? []).map((tr) => ({
      id: tr.id,
      code: tr.code,
      name: tr.name,
      ratePercent: Number(tr.rate_percent),
    })),
    coupons: (couponRes.data ?? []).map((cp) => ({
      id: cp.id,
      code: cp.code,
      name: cp.name,
      discountType: cp.discount_type,
      discountValue: Number(cp.discount_value),
    })),
  }
}

function readAddressField(record: Record<string, unknown>, keys: string[]): string | null {
  for (const key of keys) {
    const val = record[key]
    if (typeof val === 'string' && val.trim().length > 0) {
      return val.trim()
    }
  }
  return null
}

function buildBillingAddressLines(
  billingAddressJson: Json | undefined,
  fallback: {
    addressLine1: string | null
    addressLine2: string | null
    city: string | null
    postalCode: string | null
    countryName: string | null
  },
): string[] {
  const addr =
    billingAddressJson &&
    typeof billingAddressJson === 'object' &&
    !Array.isArray(billingAddressJson)
      ? (billingAddressJson as Record<string, unknown>)
      : {}

  const line1 =
    readAddressField(addr, ['line1', 'address_line1', 'street']) ??
    fallback.addressLine1?.trim() ??
    null
  const line2 =
    readAddressField(addr, ['line2', 'address_line2']) ?? fallback.addressLine2?.trim() ?? null
  const city = readAddressField(addr, ['city']) ?? fallback.city?.trim() ?? null
  const state = readAddressField(addr, ['state', 'governorate', 'region'])
  const postal =
    readAddressField(addr, ['postalCode', 'postal_code', 'zip']) ??
    fallback.postalCode?.trim() ??
    null
  const country =
    readAddressField(addr, ['country', 'countryName', 'country_name']) ??
    fallback.countryName?.trim() ??
    null

  const lines: string[] = []
  if (line1) lines.push(line1)
  if (line2) lines.push(line2)
  const cityLine = [city, state, postal].filter(Boolean).join(', ')
  if (cityLine) lines.push(cityLine)
  if (country) lines.push(country)
  return lines
}

export async function getInvoiceDetailHandler(
  ctx: StaffActionContext,
  rawInvoiceId: unknown,
): Promise<AdminInvoiceDetailDTO> {
  requireStaffPermission(ctx, PERMISSIONS.INVOICES_VIEW)
  const idParsed = z.string().uuid().safeParse(rawInvoiceId)
  if (!idParsed.success) throw new ValidationError('Invalid invoice ID.')
  const invoiceId = idParsed.data
  const admin = createSupabaseAdminClient()

  const { data: inv, error } = await admin
    .from('invoices')
    .select(
      '*, tenants(tenant_code, company_name, legal_name, email, phone, tax_registration_number, address_line1, address_line2, city, postal_code, countries(name))',
    )
    .eq('id', invoiceId)
    .maybeSingle()

  if (error) {
    throw new AppError(`Failed to load invoice: ${error.message}`, {
      statusCode: 500,
      code: 'INVOICE_LOAD_FAILED',
    })
  }
  if (!inv) throw new NotFoundError('Invoice was not found.')

  const [
    linesRes,
    taxesRes,
    cnRes,
    evtRes,
    allocRes,
    profileRes,
    customerRes,
    settingsRes,
    subRes,
  ] = await Promise.all([
    admin.from('invoice_lines').select('*').eq('invoice_id', invoiceId).order('created_at'),
    admin.from('invoice_taxes').select('*').eq('invoice_id', invoiceId),
    admin
      .from('credit_notes')
      .select('*')
      .eq('invoice_id', invoiceId)
      .order('created_at', { ascending: false }),
    admin
      .from('invoice_events')
      .select('*')
      .eq('invoice_id', invoiceId)
      .order('created_at', { ascending: false }),
    admin
      .from('payment_allocations')
      .select('id, payment_id, amount, allocated_at, payments(payment_number)')
      .eq('invoice_id', invoiceId),
    admin
      .from('billing_profiles')
      .select('billing_name, billing_email, billing_address, tax_id')
      .eq('billing_customer_id', inv.billing_customer_id)
      .maybeSingle(),
    admin
      .from('billing_customers')
      .select('tax_exempt')
      .eq('id', inv.billing_customer_id)
      .maybeSingle(),
    admin
      .from('platform_settings')
      .select('platform_name, support_email, support_phone, default_invoice_due_days')
      .eq('setting_key', 'default')
      .maybeSingle(),
    inv.subscription_id
      ? admin
          .from('subscriptions')
          .select(
            'id, plan_version_id, billing_interval_code, current_period_start, current_period_end, plans(code, name), plan_versions(version_number)',
          )
          .eq('id', inv.subscription_id)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ])

  const tenant = Array.isArray(inv.tenants) ? inv.tenants[0] : inv.tenants
  const tenantCountry = tenant
    ? Array.isArray(tenant.countries)
      ? tenant.countries[0]
      : tenant.countries
    : null
  const billingAddressLines = buildBillingAddressLines(profileRes.data?.billing_address, {
    addressLine1: tenant?.address_line1 ?? null,
    addressLine2: tenant?.address_line2 ?? null,
    city: tenant?.city ?? null,
    postalCode: tenant?.postal_code ?? null,
    countryName: tenantCountry?.name ?? null,
  })
  const mappedLines = (linesRes.data ?? []).map((l) => ({
    id: l.id,
    lineType: l.line_type,
    description: l.description,
    quantity: Number(l.quantity),
    unitAmount: Number(l.unit_amount),
    discountAmount: Number(l.discount_amount),
    taxAmount: Number(l.tax_amount),
    lineTotal: Number(l.line_total),
    periodStart: l.period_start,
    periodEnd: l.period_end,
    metadata: l.metadata,
  }))

  let subscriptionSummary: InvoiceSubscriptionSummaryDTO | null = null
  if (subRes.data) {
    const s = subRes.data
    const plan = Array.isArray(s.plans) ? s.plans[0] : s.plans
    const pv = Array.isArray(s.plan_versions) ? s.plan_versions[0] : s.plan_versions
    const { data: pvpRows } = await admin
      .from('plan_version_products')
      .select('product_id, products(code, name)')
      .eq('plan_version_id', s.plan_version_id)

    const includedProducts = (pvpRows ?? [])
      .map((pvp) => {
        const prod = Array.isArray(pvp.products) ? pvp.products[0] : pvp.products
        return prod ? { code: prod.code, name: prod.name } : null
      })
      .filter((x): x is { code: string; name: string } => Boolean(x))

    const subLine = mappedLines.find((l) => l.lineType === 'subscription')
    subscriptionSummary = {
      subscriptionId: s.id,
      planCode: plan?.code ?? '',
      planName: plan?.name ?? '',
      planVersionNumber: pv?.version_number ?? 1,
      billingIntervalCode: s.billing_interval_code,
      periodStart: subLine?.periodStart ?? s.current_period_start,
      periodEnd: subLine?.periodEnd ?? s.current_period_end,
      includedProducts,
    }
  }

  return {
    id: inv.id,
    invoiceNumber: inv.invoice_number,
    tenantId: inv.tenant_id,
    tenantCode: tenant?.tenant_code ?? '',
    companyName: tenant?.company_name ?? '',
    legalName: profileRes.data?.billing_name ?? tenant?.legal_name ?? '',
    billingEmail: profileRes.data?.billing_email ?? tenant?.email ?? '',
    customerPhone: tenant?.phone ?? null,
    billingAddressLines,
    taxId: profileRes.data?.tax_id ?? tenant?.tax_registration_number ?? null,
    taxExempt: Boolean(customerRes.data?.tax_exempt),
    issuer: {
      name: settingsRes.data?.platform_name || 'BlueWave Tech',
      supportEmail: settingsRes.data?.support_email ?? null,
      supportPhone: settingsRes.data?.support_phone ?? null,
      defaultDueDays: settingsRes.data?.default_invoice_due_days ?? null,
    },
    subscriptionId: inv.subscription_id,
    subscriptionSummary,
    invoiceType: inv.invoice_type as InvoiceType,
    status: inv.status as InvoiceStatus,
    currencyCode: inv.currency_code,
    subtotalAmount: Number(inv.subtotal_amount),
    discountAmount: Number(inv.discount_amount),
    taxAmount: Number(inv.tax_amount),
    totalAmount: Number(inv.total_amount),
    amountPaid: Number(inv.amount_paid),
    amountDue: Number(inv.amount_due),
    issuedAt: inv.issued_at,
    dueAt: inv.due_at,
    finalizedAt: inv.finalized_at,
    paidAt: inv.paid_at,
    billingSnapshot: inv.billing_snapshot,
    lines: mappedLines,
    taxes: (taxesRes.data ?? []).map((t) => ({
      id: t.id,
      taxName: t.tax_name,
      ratePercent: Number(t.rate_percent),
      taxableAmount: Number(t.taxable_amount),
      taxAmount: Number(t.tax_amount),
    })),
    creditNotes: (cnRes.data ?? []).map((cn) => ({
      id: cn.id,
      creditNoteNumber: cn.credit_note_number,
      status: cn.status,
      totalAmount: Number(cn.total_amount),
      reason: cn.reason,
      issuedAt: cn.issued_at,
    })),
    events: (evtRes.data ?? []).map((e) => ({
      id: e.id,
      eventType: e.event_type,
      payload: e.payload,
      createdAt: e.created_at,
    })),
    allocations: (allocRes.data ?? []).map((a) => {
      const p = Array.isArray(a.payments) ? a.payments[0] : a.payments
      return {
        id: a.id,
        paymentId: a.payment_id,
        paymentNumber: p?.payment_number ?? '',
        amount: Number(a.amount),
        allocatedAt: a.allocated_at,
      }
    }),
  }
}

async function resolveSubscriptionBillingData(params: {
  tenantId: string
  subscriptionId?: string | null
}) {
  const admin = createSupabaseAdminClient()

  let subQuery = admin
    .from('subscriptions')
    .select(
      'id, tenant_id, plan_id, plan_version_id, billing_interval_code, currency_code, status, current_period_start, current_period_end, plans(id, code, name, pricing_model), plan_versions(id, version_number), subscription_items(id, item_type, addon_id, quantity, unit_amount, is_active, plan_addons(id, code, name))',
    )
    .eq('tenant_id', params.tenantId)

  if (params.subscriptionId) {
    subQuery = subQuery.eq('id', params.subscriptionId)
  } else {
    subQuery = subQuery
      .eq('is_primary', true)
      .in('status', ['trialing', 'active', 'past_due', 'incomplete'])
      .order('created_at', { ascending: false })
      .limit(1)
  }

  const { data: sub, error: subErr } = await subQuery.maybeSingle()
  if (subErr) {
    throw new AppError(`Failed to load tenant subscription: ${subErr.message}`, {
      statusCode: 500,
      code: 'SUBSCRIPTION_PREVIEW_FAILED',
    })
  }
  if (!sub) {
    return null
  }

  const plan = Array.isArray(sub.plans) ? sub.plans[0] : sub.plans
  const pv = Array.isArray(sub.plan_versions) ? sub.plan_versions[0] : sub.plan_versions
  const subItems = Array.isArray(sub.subscription_items) ? sub.subscription_items : []
  const baseItem = subItems.find((i) => i.item_type === 'plan_base' && i.is_active)

  const [
    planPricesRes,
    pvpRes,
    pvpmRes,
    tenantAddonsRes,
    addonPricesRes,
    overagesRes,
    existingPeriodRes,
  ] = await Promise.all([
    admin
      .from('plan_prices')
      .select('billing_interval_code, currency_code, unit_amount, is_active')
      .eq('plan_version_id', sub.plan_version_id),
    admin
      .from('plan_version_products')
      .select('id, product_id, products(id, code, name)')
      .eq('plan_version_id', sub.plan_version_id),
    admin
      .from('plan_version_product_modules')
      .select('plan_version_product_id, is_enabled, product_modules(name)'),
    admin
      .from('tenant_addons')
      .select('id, addon_id, quantity, plan_addons(id, code, name)')
      .eq('tenant_id', params.tenantId)
      .eq('status', 'active'),
    admin
      .from('plan_addon_prices')
      .select('addon_id, billing_interval_code, currency_code, unit_amount')
      .eq('billing_interval_code', sub.billing_interval_code)
      .eq('currency_code', sub.currency_code),
    admin
      .from('usage_overages')
      .select(
        'id, overage_quantity, unit_price, total_amount, currency_code, usage_metrics(code, name)',
      )
      .eq('tenant_id', params.tenantId)
      .eq('currency_code', sub.currency_code)
      .is('billed_invoice_id', null)
      .gt('total_amount', 0),
    admin
      .from('invoices')
      .select(
        'id, invoice_number, status, total_amount, invoice_lines(line_type, period_start, period_end)',
      )
      .eq('tenant_id', params.tenantId)
      .eq('subscription_id', sub.id)
      .neq('status', 'void')
      .in('invoice_type', ['subscription', 'renewal']),
  ])

  const matchingPlanPrice = (planPricesRes.data ?? []).find(
    (pp) =>
      pp.is_active &&
      pp.billing_interval_code === sub.billing_interval_code &&
      pp.currency_code === sub.currency_code,
  )

  const baseUnitAmount = baseItem
    ? Number(baseItem.unit_amount)
    : matchingPlanPrice
      ? Number(matchingPlanPrice.unit_amount)
      : 0

  const pvpIds = new Set((pvpRes.data ?? []).map((r) => r.id))
  const moduleNamesByPvpId = new Map<string, string[]>()
  for (const m of pvpmRes.data ?? []) {
    if (!m.is_enabled || !pvpIds.has(m.plan_version_product_id)) continue
    const pm = Array.isArray(m.product_modules) ? m.product_modules[0] : m.product_modules
    if (!pm?.name) continue
    const list = moduleNamesByPvpId.get(m.plan_version_product_id) ?? []
    list.push(pm.name)
    moduleNamesByPvpId.set(m.plan_version_product_id, list)
  }

  const includedProducts = (pvpRes.data ?? [])
    .map((pvp) => {
      const prod = Array.isArray(pvp.products) ? pvp.products[0] : pvp.products
      if (!prod) return null
      return {
        id: prod.id,
        code: prod.code,
        name: prod.name,
        modules: moduleNamesByPvpId.get(pvp.id) ?? [],
      }
    })
    .filter((x): x is { id: string; code: string; name: string; modules: string[] } => Boolean(x))

  const addonPriceByAddonId = new Map<string, number>()
  for (const ap of addonPricesRes.data ?? []) {
    addonPriceByAddonId.set(ap.addon_id, Number(ap.unit_amount))
  }

  const addonMap = new Map<string, SubscriptionInvoiceAddonItem>()
  for (const item of subItems) {
    if (item.item_type !== 'addon' || !item.is_active || !item.addon_id) continue
    const pa = Array.isArray(item.plan_addons) ? item.plan_addons[0] : item.plan_addons
    if (!pa) continue
    addonMap.set(item.addon_id, {
      addonId: pa.id,
      addonCode: pa.code,
      addonName: pa.name,
      quantity: Number(item.quantity),
      unitAmount: Number(item.unit_amount),
    })
  }
  for (const ta of tenantAddonsRes.data ?? []) {
    if (addonMap.has(ta.addon_id)) continue
    const pa = Array.isArray(ta.plan_addons) ? ta.plan_addons[0] : ta.plan_addons
    if (!pa) continue
    const matchedUnitAmount = addonPriceByAddonId.get(ta.addon_id)
    if (matchedUnitAmount === undefined) continue
    addonMap.set(ta.addon_id, {
      addonId: pa.id,
      addonCode: pa.code,
      addonName: pa.name,
      quantity: Number(ta.quantity),
      unitAmount: matchedUnitAmount,
    })
  }

  const unbilledOverages: SubscriptionInvoiceUsageOverageItem[] = (overagesRes.data ?? []).map(
    (ov) => {
      const m = Array.isArray(ov.usage_metrics) ? ov.usage_metrics[0] : ov.usage_metrics
      return {
        usageOverageId: ov.id,
        metricCode: m?.code ?? 'usage',
        metricName: m?.name ?? 'Metered Usage',
        overageQuantity: Number(ov.overage_quantity),
        unitPrice: Number(ov.unit_price),
        totalAmount: Number(ov.total_amount),
      }
    },
  )

  const targetStartMs = new Date(sub.current_period_start).getTime()
  const targetEndMs = new Date(sub.current_period_end).getTime()
  let existingPeriodInvoice: TenantBillingPreviewDTO['existingPeriodInvoice'] = null
  for (const inv of existingPeriodRes.data ?? []) {
    const lines = Array.isArray(inv.invoice_lines) ? inv.invoice_lines : []
    const matchesPeriod = lines.some((l) => {
      if (l.line_type !== 'subscription' || !l.period_start || !l.period_end) return false
      return (
        Math.abs(new Date(l.period_start).getTime() - targetStartMs) < 1000 &&
        Math.abs(new Date(l.period_end).getTime() - targetEndMs) < 1000
      )
    })
    if (matchesPeriod) {
      existingPeriodInvoice = {
        id: inv.id,
        invoiceNumber: inv.invoice_number,
        status: inv.status,
        totalAmount: Number(inv.total_amount),
      }
      break
    }
  }

  return {
    subscription: {
      id: sub.id,
      status: sub.status,
      planId: sub.plan_id,
      planCode: plan?.code ?? '',
      planName: plan?.name ?? '',
      planVersionId: sub.plan_version_id,
      planVersionNumber: pv?.version_number ?? 1,
      billingIntervalCode: sub.billing_interval_code,
      currencyCode: sub.currency_code,
      currentPeriodStart: sub.current_period_start,
      currentPeriodEnd: sub.current_period_end,
      baseUnitAmount,
      includedProducts,
    },
    addons: Array.from(addonMap.values()),
    unbilledOverages,
    existingPeriodInvoice,
  }
}

export async function getTenantBillingPreviewHandler(
  ctx: StaffActionContext,
  rawTenantId: unknown,
): Promise<TenantBillingPreviewDTO> {
  requireStaffPermission(ctx, PERMISSIONS.INVOICES_VIEW)
  const idParsed = z.string().uuid().safeParse(rawTenantId)
  if (!idParsed.success) {
    throw new ValidationError('Invalid tenant ID.')
  }
  const tenantId = idParsed.data
  const admin = createSupabaseAdminClient()

  const [{ data: tenant }, { data: billingCustomer }, billingData] = await Promise.all([
    admin
      .from('tenants')
      .select('id, tenant_code, company_name, default_currency_code')
      .eq('id', tenantId)
      .is('deleted_at', null)
      .maybeSingle(),
    admin
      .from('billing_customers')
      .select('tax_exempt, default_currency_code')
      .eq('tenant_id', tenantId)
      .maybeSingle(),
    resolveSubscriptionBillingData({ tenantId }),
  ])

  if (!tenant) {
    throw new NotFoundError('Tenant was not found.')
  }

  const suggestedLines = billingData
    ? buildSubscriptionInvoiceLines({
        planId: billingData.subscription.planId,
        planCode: billingData.subscription.planCode,
        planName: billingData.subscription.planName,
        planVersionId: billingData.subscription.planVersionId,
        planVersionNumber: billingData.subscription.planVersionNumber,
        billingIntervalCode: billingData.subscription.billingIntervalCode,
        currencyCode: billingData.subscription.currencyCode,
        baseUnitAmount: billingData.subscription.baseUnitAmount,
        periodStart: billingData.subscription.currentPeriodStart,
        periodEnd: billingData.subscription.currentPeriodEnd,
        includedProducts: billingData.subscription.includedProducts.map((p) => ({
          id: p.id,
          code: p.code,
          name: p.name,
        })),
        includeAddons: true,
        addons: billingData.addons,
        includeUnbilledUsage: false,
      }).map((l) => ({
        lineType: l.lineType,
        description: l.description,
        quantity: l.quantity,
        unitAmount: l.unitAmount,
        periodStart: l.periodStart ?? null,
        periodEnd: l.periodEnd ?? null,
      }))
    : []

  return {
    tenant: {
      id: tenant.id,
      tenantCode: tenant.tenant_code,
      companyName: tenant.company_name,
      defaultCurrencyCode:
        billingCustomer?.default_currency_code ?? tenant.default_currency_code ?? 'USD',
      taxExempt: Boolean(billingCustomer?.tax_exempt),
    },
    activeSubscription: billingData?.subscription ?? null,
    addons: billingData?.addons ?? [],
    unbilledOverages: billingData?.unbilledOverages ?? [],
    existingPeriodInvoice: billingData?.existingPeriodInvoice ?? null,
    suggestedLines,
  }
}

export async function createSubscriptionInvoiceCore(params: {
  ctx?: StaffActionContext | null
  tenantId: string
  subscriptionId?: string | null
  invoiceType?: 'subscription' | 'renewal'
  includeAddons?: boolean
  includeUnbilledUsage?: boolean
  extraLines?: Array<z.infer<typeof invoiceLineSchema>>
  couponCode?: string | null
  taxRateId?: string | null
  finalizeImmediately?: boolean
  allowDuplicatePeriod?: boolean
}): Promise<{
  invoiceId: string
  invoiceNumber: string | null
  status: string
  totalAmount: number
}> {
  const admin = createSupabaseAdminClient()
  const billingData = await resolveSubscriptionBillingData({
    tenantId: params.tenantId,
    subscriptionId: params.subscriptionId,
  })

  if (!billingData) {
    throw new ValidationError('No active subscription found for the selected tenant.')
  }

  if (billingData.existingPeriodInvoice && !params.allowDuplicatePeriod) {
    const label =
      billingData.existingPeriodInvoice.invoiceNumber ?? billingData.existingPeriodInvoice.id
    throw new ConflictError(`An invoice (${label}) already exists for the current billing period.`)
  }

  const sub = billingData.subscription
  const customer = await ensureBillingCustomer(params.tenantId, sub.currencyCode)

  const lines = buildSubscriptionInvoiceLines({
    planId: sub.planId,
    planCode: sub.planCode,
    planName: sub.planName,
    planVersionId: sub.planVersionId,
    planVersionNumber: sub.planVersionNumber,
    billingIntervalCode: sub.billingIntervalCode,
    currencyCode: sub.currencyCode,
    baseUnitAmount: sub.baseUnitAmount,
    periodStart: sub.currentPeriodStart,
    periodEnd: sub.currentPeriodEnd,
    includedProducts: sub.includedProducts.map((p) => ({
      id: p.id,
      code: p.code,
      name: p.name,
    })),
    includeAddons: params.includeAddons ?? true,
    addons: billingData.addons,
    includeUnbilledUsage: params.includeUnbilledUsage ?? false,
    unbilledOverages: billingData.unbilledOverages,
    extraLines: params.extraLines ?? [],
  })

  let couponRow: {
    id: string
    discount_type: string
    discount_value: number
    redeemed_count: number
    max_redemptions: number | null
  } | null = null
  if (params.couponCode) {
    const { data: cp } = await admin
      .from('coupons')
      .select(
        'id, discount_type, discount_value, redeemed_count, max_redemptions, is_active, valid_from, valid_until',
      )
      .eq('code', params.couponCode)
      .eq('is_active', true)
      .maybeSingle()

    if (!cp) throw new ValidationError(`Coupon ${params.couponCode} is invalid or inactive.`)
    const nowMs = Date.now()
    if (cp.valid_from && Date.parse(cp.valid_from) > nowMs) {
      throw new ValidationError(`Coupon ${params.couponCode} is not yet active.`)
    }
    if (cp.valid_until && Date.parse(cp.valid_until) < nowMs) {
      throw new ValidationError(`Coupon ${params.couponCode} has expired.`)
    }
    if (cp.max_redemptions !== null && cp.redeemed_count >= cp.max_redemptions) {
      throw new ValidationError(`Coupon ${params.couponCode} has reached maximum redemptions.`)
    }
    couponRow = {
      id: cp.id,
      discount_type: cp.discount_type,
      discount_value: Number(cp.discount_value),
      redeemed_count: cp.redeemed_count,
      max_redemptions: cp.max_redemptions,
    }
  }

  let taxRateInput: {
    taxRateId: string
    taxName: string
    ratePercent: number
    isInclusive: boolean
  } | null = null
  if (params.taxRateId) {
    const { data: tr } = await admin
      .from('tax_rates')
      .select('id, name, rate_percent, is_inclusive')
      .eq('id', params.taxRateId)
      .eq('is_active', true)
      .maybeSingle()
    if (!tr) throw new ValidationError('Selected tax rate is invalid or inactive.')
    taxRateInput = {
      taxRateId: tr.id,
      taxName: tr.name,
      ratePercent: Number(tr.rate_percent),
      isInclusive: tr.is_inclusive,
    }
  }

  const computed = calculateInvoiceAmounts({
    lines,
    coupon: couponRow
      ? {
          discountType: couponRow.discount_type as 'percent' | 'fixed_amount',
          discountValue: couponRow.discount_value,
        }
      : null,
    taxRate: taxRateInput,
    taxExempt: customer.tax_exempt,
  })

  const { data: invoice, error: invErr } = await admin
    .from('invoices')
    .insert({
      billing_customer_id: customer.id,
      tenant_id: params.tenantId,
      subscription_id: sub.id,
      invoice_type: params.invoiceType ?? 'subscription',
      status: 'draft',
      currency_code: sub.currencyCode,
      subtotal_amount: computed.subtotalAmount,
      discount_amount: computed.discountAmount,
      tax_amount: computed.taxAmount,
      total_amount: computed.totalAmount,
      amount_paid: 0,
      amount_due: computed.totalAmount,
    })
    .select('id')
    .single()

  if (invErr || !invoice) {
    throw new AppError(`Failed to create subscription invoice: ${invErr?.message ?? 'unknown'}`, {
      statusCode: 500,
      code: 'SUBSCRIPTION_INVOICE_CREATE_FAILED',
    })
  }

  const lineRows = computed.lines.map((l) => ({
    invoice_id: invoice.id,
    line_type: l.lineType,
    description: l.description,
    quantity: l.quantity,
    unit_amount: l.unitAmount,
    discount_amount: l.discountAmount,
    tax_amount: l.taxAmount,
    line_total: l.lineTotal,
    period_start: l.periodStart ?? null,
    period_end: l.periodEnd ?? null,
    metadata: (l.metadata ?? {}) as NonNullable<Json>,
  }))

  const couponDiscountAmt =
    computed.discountAmount - computed.lines.reduce((s, l) => s + l.discountAmount, 0)
  if (couponRow && couponDiscountAmt > 0) {
    lineRows.push({
      invoice_id: invoice.id,
      line_type: 'discount',
      description: `Coupon ${params.couponCode}`,
      quantity: 1,
      unit_amount: 0,
      discount_amount: 0,
      tax_amount: 0,
      line_total: -couponDiscountAmt,
      period_start: sub.currentPeriodStart,
      period_end: sub.currentPeriodEnd,
      metadata: { couponCode: params.couponCode } as NonNullable<Json>,
    })
  }

  await admin.from('invoice_lines').insert(lineRows)

  if (computed.taxes.length > 0) {
    await admin.from('invoice_taxes').insert(
      computed.taxes.map((t) => ({
        invoice_id: invoice.id,
        tax_rate_id: t.taxRateId,
        tax_name: t.taxName,
        rate_percent: t.ratePercent,
        taxable_amount: t.taxableAmount,
        tax_amount: t.taxAmount,
      })),
    )
  }

  if (params.includeUnbilledUsage && billingData.unbilledOverages.length > 0) {
    await admin
      .from('usage_overages')
      .update({ billed_invoice_id: invoice.id })
      .in(
        'id',
        billingData.unbilledOverages.map((u) => u.usageOverageId),
      )
      .is('billed_invoice_id', null)
  }

  if (couponRow) {
    const { error: redeemErr } = await admin.rpc('redeem_coupon_atomic', {
      p_coupon_id: couponRow.id,
      p_tenant_id: params.tenantId,
      p_subscription_id: sub.id,
      p_invoice_id: invoice.id,
    })
    if (redeemErr) {
      throw new ValidationError(redeemErr.message)
    }
  }

  await admin.from('invoice_events').insert({
    invoice_id: invoice.id,
    event_type: 'invoice.draft_created',
    actor_platform_user_id: params.ctx?.platformUser.id ?? null,
    payload: {
      subscriptionId: sub.id,
      planCode: sub.planCode,
      planVersionNumber: sub.planVersionNumber,
      totalAmount: computed.totalAmount,
    },
  })

  await writeAuditLog({
    actorPlatformUserId: params.ctx?.platformUser.id ?? null,
    actorRoleCode: params.ctx?.roles[0]?.code ?? null,
    action: 'invoice.subscription_draft_created',
    moduleCode: 'invoices',
    entityType: 'invoice',
    entityId: invoice.id,
    ipAddress: params.ctx?.ipAddress ?? null,
    userAgent: params.ctx?.userAgent ?? null,
    correlationId: params.ctx?.correlationId ?? null,
    afterData: {
      tenantId: params.tenantId,
      subscriptionId: sub.id,
      invoiceType: params.invoiceType ?? 'subscription',
      totalAmount: computed.totalAmount,
    },
  })

  if (params.finalizeImmediately && params.ctx) {
    const finalized = await finalizeInvoiceHandler(params.ctx, invoice.id)
    return {
      invoiceId: invoice.id,
      invoiceNumber: finalized.invoiceNumber,
      status: finalized.status,
      totalAmount: finalized.totalAmount,
    }
  }

  return {
    invoiceId: invoice.id,
    invoiceNumber: null,
    status: 'draft',
    totalAmount: computed.totalAmount,
  }
}

export async function generateSubscriptionInvoiceHandler(
  ctx: StaffActionContext,
  rawInput: unknown,
): Promise<{
  invoiceId: string
  invoiceNumber: string | null
  status: string
  totalAmount: number
}> {
  requireStaffPermission(ctx, PERMISSIONS.INVOICES_CREATE)

  const parsed = generateSubscriptionInvoiceSchema.safeParse(rawInput)
  if (!parsed.success) {
    throw new ValidationError('Invalid subscription invoice payload.', parsed.error.flatten())
  }
  const input = parsed.data
  if (input.finalizeImmediately) {
    requireStaffPermission(ctx, PERMISSIONS.INVOICES_FINALIZE)
  }

  return createSubscriptionInvoiceCore({
    ctx,
    tenantId: input.tenantId,
    subscriptionId: input.subscriptionId ?? null,
    invoiceType: input.invoiceType,
    includeAddons: input.includeAddons,
    includeUnbilledUsage: input.includeUnbilledUsage,
    extraLines: input.extraLines,
    couponCode: input.couponCode ?? null,
    taxRateId: input.taxRateId ?? null,
    finalizeImmediately: input.finalizeImmediately,
    allowDuplicatePeriod: input.allowDuplicatePeriod,
  })
}

export async function createDraftInvoiceHandler(
  ctx: StaffActionContext,
  rawInput: unknown,
): Promise<{ invoiceId: string; totalAmount: number }> {
  requireStaffPermission(ctx, PERMISSIONS.INVOICES_CREATE)

  const parsed = createDraftInvoiceSchema.safeParse(rawInput)
  if (!parsed.success) {
    throw new ValidationError('Invalid draft invoice payload.', parsed.error.flatten())
  }
  const input = parsed.data
  const admin = createSupabaseAdminClient()
  const customer = await ensureBillingCustomer(input.tenantId, input.currencyCode)

  let couponRow: {
    id: string
    discount_type: string
    discount_value: number
    redeemed_count: number
    max_redemptions: number | null
  } | null = null
  if (input.couponCode) {
    const { data: cp } = await admin
      .from('coupons')
      .select(
        'id, discount_type, discount_value, redeemed_count, max_redemptions, is_active, valid_from, valid_until',
      )
      .eq('code', input.couponCode)
      .eq('is_active', true)
      .maybeSingle()

    if (!cp) throw new ValidationError(`Coupon ${input.couponCode} is invalid or inactive.`)
    const nowMs = Date.now()
    if (cp.valid_from && Date.parse(cp.valid_from) > nowMs) {
      throw new ValidationError(`Coupon ${input.couponCode} is not yet active.`)
    }
    if (cp.valid_until && Date.parse(cp.valid_until) < nowMs) {
      throw new ValidationError(`Coupon ${input.couponCode} has expired.`)
    }
    if (cp.max_redemptions !== null && cp.redeemed_count >= cp.max_redemptions) {
      throw new ValidationError(`Coupon ${input.couponCode} has reached maximum redemptions.`)
    }
    couponRow = {
      id: cp.id,
      discount_type: cp.discount_type,
      discount_value: Number(cp.discount_value),
      redeemed_count: cp.redeemed_count,
      max_redemptions: cp.max_redemptions,
    }
  }

  let taxRateInput: {
    taxRateId: string
    taxName: string
    ratePercent: number
    isInclusive: boolean
  } | null = null
  if (input.taxRateId) {
    const { data: tr } = await admin
      .from('tax_rates')
      .select('id, name, rate_percent, is_inclusive')
      .eq('id', input.taxRateId)
      .eq('is_active', true)
      .maybeSingle()
    if (!tr) throw new ValidationError('Selected tax rate is invalid or inactive.')
    taxRateInput = {
      taxRateId: tr.id,
      taxName: tr.name,
      ratePercent: Number(tr.rate_percent),
      isInclusive: tr.is_inclusive,
    }
  }

  const computed = calculateInvoiceAmounts({
    lines: input.lines,
    coupon: couponRow
      ? {
          discountType: couponRow.discount_type as 'percent' | 'fixed_amount',
          discountValue: couponRow.discount_value,
        }
      : null,
    taxRate: taxRateInput,
    taxExempt: customer.tax_exempt,
  })

  const { data: invoice, error: invErr } = await admin
    .from('invoices')
    .insert({
      billing_customer_id: customer.id,
      tenant_id: input.tenantId,
      subscription_id: input.subscriptionId ?? null,
      invoice_type: input.invoiceType,
      status: 'draft',
      currency_code: input.currencyCode,
      subtotal_amount: computed.subtotalAmount,
      discount_amount: computed.discountAmount,
      tax_amount: computed.taxAmount,
      total_amount: computed.totalAmount,
      amount_paid: 0,
      amount_due: computed.totalAmount,
    })
    .select('id')
    .single()

  if (invErr || !invoice) {
    throw new AppError(`Failed to create draft invoice: ${invErr?.message ?? 'unknown'}`, {
      statusCode: 500,
      code: 'INVOICE_DRAFT_FAILED',
    })
  }

  const lineRows = computed.lines.map((l) => ({
    invoice_id: invoice.id,
    line_type: l.lineType,
    description: l.description,
    quantity: l.quantity,
    unit_amount: l.unitAmount,
    discount_amount: l.discountAmount,
    tax_amount: l.taxAmount,
    line_total: l.lineTotal,
    period_start: l.periodStart ?? null,
    period_end: l.periodEnd ?? null,
    metadata: (l.metadata ?? {}) as NonNullable<Json>,
  }))

  // Record explicit discount line for coupon if applied so finalize_invoice preserves exact coupon discount
  const couponDiscountAmt =
    computed.discountAmount - computed.lines.reduce((s, l) => s + l.discountAmount, 0)
  if (couponRow && couponDiscountAmt > 0) {
    lineRows.push({
      invoice_id: invoice.id,
      line_type: 'discount',
      description: `Coupon ${input.couponCode}`,
      quantity: 1,
      unit_amount: 0,
      discount_amount: 0,
      tax_amount: 0,
      line_total: -couponDiscountAmt,
      period_start: null,
      period_end: null,
      metadata: {} as NonNullable<Json>,
    })
  }

  await admin.from('invoice_lines').insert(lineRows)

  if (computed.taxes.length > 0) {
    await admin.from('invoice_taxes').insert(
      computed.taxes.map((t) => ({
        invoice_id: invoice.id,
        tax_rate_id: t.taxRateId,
        tax_name: t.taxName,
        rate_percent: t.ratePercent,
        taxable_amount: t.taxableAmount,
        tax_amount: t.taxAmount,
      })),
    )
  }

  if (couponRow) {
    const { error: redeemErr } = await admin.rpc('redeem_coupon_atomic', {
      p_coupon_id: couponRow.id,
      p_tenant_id: input.tenantId,
      p_subscription_id: input.subscriptionId ?? undefined,
      p_invoice_id: invoice.id,
    })
    if (redeemErr) {
      throw new ValidationError(redeemErr.message)
    }
  }

  await admin.from('invoice_events').insert({
    invoice_id: invoice.id,
    event_type: 'invoice.draft_created',
    actor_platform_user_id: ctx.platformUser.id,
    payload: { totalAmount: computed.totalAmount },
  })

  await writeAuditLog({
    actorPlatformUserId: ctx.platformUser.id,
    actorRoleCode: ctx.roles[0]?.code ?? null,
    action: 'invoice.draft_created',
    moduleCode: 'invoices',
    entityType: 'invoice',
    entityId: invoice.id,
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
    correlationId: ctx.correlationId,
    afterData: { tenantId: input.tenantId, totalAmount: computed.totalAmount },
  })

  return { invoiceId: invoice.id, totalAmount: computed.totalAmount }
}

export async function finalizeInvoiceHandler(
  ctx: StaffActionContext,
  rawInvoiceId: unknown,
): Promise<{
  invoiceId: string
  invoiceNumber: string
  status: string
  totalAmount: number
  wasAlreadyFinalized: boolean
}> {
  requireStaffPermission(ctx, PERMISSIONS.INVOICES_FINALIZE)
  const idParsed = z.string().uuid().safeParse(rawInvoiceId)
  if (!idParsed.success) throw new ValidationError('Invalid invoice ID.')
  const invoiceId = idParsed.data
  const admin = createSupabaseAdminClient()

  const { data, error } = await admin.rpc('finalize_invoice', {
    p_invoice_id: invoiceId,
    p_actor_platform_user_id: ctx.platformUser.id,
  })

  if (error) {
    if (error.code === '42501') throw new AuthorizationError(error.message, 'PERMISSION_DENIED')
    if (error.code === 'P0002') throw new NotFoundError(error.message)
    if (error.code === '22023') throw new ValidationError(error.message)
    throw new AppError(`Failed to finalize invoice: ${error.message}`, {
      statusCode: 500,
      code: 'INVOICE_FINALIZE_FAILED',
    })
  }

  const row = Array.isArray(data) ? data[0] : data
  if (!row) {
    throw new AppError('Invoice finalization RPC returned empty row.', {
      statusCode: 500,
      code: 'INVOICE_FINALIZE_EMPTY',
    })
  }

  if (!row.was_already_finalized) {
    await writeAuditLog({
      actorPlatformUserId: ctx.platformUser.id,
      actorRoleCode: ctx.roles[0]?.code ?? null,
      action: 'invoice.finalized',
      moduleCode: 'invoices',
      entityType: 'invoice',
      entityId: invoiceId,
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      correlationId: ctx.correlationId,
      afterData: {
        invoiceNumber: row.invoice_number,
        totalAmount: Number(row.total_amount),
      },
    })
  }

  return {
    invoiceId: row.invoice_id,
    invoiceNumber: row.invoice_number,
    status: row.status,
    totalAmount: Number(row.total_amount),
    wasAlreadyFinalized: Boolean(row.was_already_finalized),
  }
}

export async function voidInvoiceHandler(
  ctx: StaffActionContext,
  rawInvoiceId: unknown,
): Promise<{ invoiceId: string; status: 'void' }> {
  requireStaffPermission(ctx, PERMISSIONS.INVOICES_VOID)
  const idParsed = z.string().uuid().safeParse(rawInvoiceId)
  if (!idParsed.success) throw new ValidationError('Invalid invoice ID.')
  const invoiceId = idParsed.data
  const admin = createSupabaseAdminClient()

  const { data: inv } = await admin
    .from('invoices')
    .select('id, status, amount_paid')
    .eq('id', invoiceId)
    .maybeSingle()

  if (!inv) throw new NotFoundError('Invoice was not found.')
  if (Number(inv.amount_paid) > 0) {
    throw new ValidationError(
      'Paid or partially paid invoices cannot be voided; issue a credit note.',
    )
  }

  const { data: voidedRow, error } = await admin
    .from('invoices')
    .update({ status: 'void', amount_due: 0 })
    .eq('id', invoiceId)
    .eq('amount_paid', 0)
    .neq('status', 'void')
    .select('id')
    .maybeSingle()

  if (error) {
    throw new AppError(`Failed to void invoice: ${error.message}`, {
      statusCode: 500,
      code: 'INVOICE_VOID_FAILED',
    })
  }
  if (!voidedRow) {
    throw new ValidationError(
      'Invoice cannot be voided because it is already voided or has received payments.',
    )
  }

  await admin.from('invoice_events').insert({
    invoice_id: invoiceId,
    event_type: 'invoice.voided',
    actor_platform_user_id: ctx.platformUser.id,
    payload: { previousStatus: inv.status },
  })

  await writeAuditLog({
    actorPlatformUserId: ctx.platformUser.id,
    actorRoleCode: ctx.roles[0]?.code ?? null,
    action: 'invoice.voided',
    moduleCode: 'invoices',
    entityType: 'invoice',
    entityId: invoiceId,
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
    correlationId: ctx.correlationId,
    beforeData: { status: inv.status },
    afterData: { status: 'void' },
  })

  return { invoiceId, status: 'void' }
}

export async function issueCreditNoteHandler(
  ctx: StaffActionContext,
  rawInput: unknown,
): Promise<{ creditNoteId: string; creditNoteNumber: string; totalAmount: number }> {
  requireStaffPermission(ctx, PERMISSIONS.CREDIT_NOTES_ISSUE)

  const parsed = issueCreditNoteSchema.safeParse(rawInput)
  if (!parsed.success) {
    throw new ValidationError('Invalid credit note payload.', parsed.error.flatten())
  }
  const input = parsed.data
  const admin = createSupabaseAdminClient()

  const { data: inv } = await admin
    .from('invoices')
    .select('id, tenant_id, currency_code, finalized_at, total_amount, amount_due, status')
    .eq('id', input.invoiceId)
    .maybeSingle()

  if (!inv) throw new NotFoundError('Invoice was not found.')
  if (!inv.finalized_at) {
    throw new ValidationError('Credit notes can only be issued for finalized invoices.')
  }
  if (inv.status === 'void' || inv.status === 'uncollectible') {
    throw new ValidationError(`Credit notes cannot be issued for ${inv.status} invoices.`)
  }

  const subtotal = input.lines.reduce((s, l) => s + l.quantity * l.unitAmount, 0)
  const tax = input.lines.reduce((s, l) => s + l.taxAmount, 0)
  const total = subtotal + tax

  const { data: existingCns } = await admin
    .from('credit_notes')
    .select('total_amount, status')
    .eq('invoice_id', inv.id)
    .neq('status', 'void')

  const alreadyCredited = (existingCns ?? []).reduce((s, c) => s + Number(c.total_amount), 0)
  if (alreadyCredited + total > Number(inv.total_amount) + 0.0001) {
    throw new ValidationError(
      `Credit note total (${total}) exceeds remaining creditable invoice total (${Math.max(0, Number(inv.total_amount) - alreadyCredited)}).`,
    )
  }
  const cnNumber = `BW-CN-${new Date().getFullYear()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`
  const nowIso = new Date().toISOString()

  const { data: cn, error: cnErr } = await admin
    .from('credit_notes')
    .insert({
      credit_note_number: cnNumber,
      invoice_id: inv.id,
      tenant_id: inv.tenant_id,
      currency_code: inv.currency_code,
      status: 'issued',
      subtotal_amount: subtotal,
      tax_amount: tax,
      total_amount: total,
      reason: input.reason,
      issued_at: nowIso,
    })
    .select('id, credit_note_number')
    .single()

  if (cnErr || !cn) {
    throw new AppError(`Failed to issue credit note: ${cnErr?.message ?? 'unknown'}`, {
      statusCode: 500,
      code: 'CREDIT_NOTE_FAILED',
    })
  }

  await admin.from('credit_note_lines').insert(
    input.lines.map((l) => ({
      credit_note_id: cn.id,
      invoice_line_id: l.invoiceLineId ?? null,
      description: l.description,
      quantity: l.quantity,
      unit_amount: l.unitAmount,
      tax_amount: l.taxAmount,
      line_total: l.quantity * l.unitAmount + l.taxAmount,
    })),
  )

  const newDue = Math.max(0, Number(inv.amount_due) - total)
  if (inv.status === 'open' || inv.status === 'partially_paid' || inv.status === 'overdue') {
    await admin
      .from('invoices')
      .update({
        amount_due: newDue,
        status: newDue === 0 ? 'paid' : inv.status,
        paid_at: newDue === 0 ? nowIso : null,
      })
      .eq('id', inv.id)
  }

  await admin.from('invoice_events').insert({
    invoice_id: inv.id,
    event_type: 'credit_note.issued',
    actor_platform_user_id: ctx.platformUser.id,
    payload: { creditNoteNumber: cn.credit_note_number, totalAmount: total },
  })

  await writeAuditLog({
    actorPlatformUserId: ctx.platformUser.id,
    actorRoleCode: ctx.roles[0]?.code ?? null,
    action: 'credit_note.issued',
    moduleCode: 'invoices',
    entityType: 'credit_note',
    entityId: cn.id,
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
    correlationId: ctx.correlationId,
    afterData: { invoiceId: inv.id, creditNoteNumber: cn.credit_note_number, totalAmount: total },
  })

  return {
    creditNoteId: cn.id,
    creditNoteNumber: cn.credit_note_number,
    totalAmount: total,
  }
}

export async function generateAndCacheInvoicePdf(
  ctx: StaffActionContext,
  invoiceId: string,
  allowDraftPreview = false,
  locale: UiLocale = 'en',
): Promise<{ filename: string; bytes: Uint8Array }> {
  const detail = await getInvoiceDetailHandler(ctx, invoiceId)
  if (!detail.finalizedAt && !allowDraftPreview) {
    throw new ValidationError(
      'Official PDF is only available for finalized invoices (use ?preview=true for drafts).',
    )
  }

  const rawInvoiceNumber = detail.invoiceNumber ?? `DRAFT-${detail.id.slice(0, 8).toUpperCase()}`
  const safeInvoiceNumber = sanitizeFilename(
    rawInvoiceNumber,
    `INV-${detail.id.slice(0, 8).toUpperCase()}`,
  ).replace(/\.pdf$/i, '')
  const bytes = await generateInvoicePdfBytes({
    invoiceNumber: rawInvoiceNumber,
    invoiceType: detail.invoiceType,
    status: detail.status,
    currencyCode: detail.currencyCode,
    issuedAt: detail.issuedAt,
    dueAt: detail.dueAt,
    paidAt: detail.paidAt,
    isDraft: !detail.finalizedAt,
    tenantCode: detail.tenantCode,
    companyName: detail.companyName,
    legalName: detail.legalName,
    billingEmail: detail.billingEmail,
    customerPhone: detail.customerPhone,
    billingAddressLines: detail.billingAddressLines,
    taxId: detail.taxId,
    taxExempt: detail.taxExempt,
    issuer: detail.issuer,
    subtotalAmount: detail.subtotalAmount,
    discountAmount: detail.discountAmount,
    taxAmount: detail.taxAmount,
    totalAmount: detail.totalAmount,
    amountPaid: detail.amountPaid,
    amountDue: detail.amountDue,
    locale,
    subscriptionSummary: detail.subscriptionSummary
      ? {
          planName: detail.subscriptionSummary.planName,
          planVersionNumber: detail.subscriptionSummary.planVersionNumber,
          billingIntervalCode: detail.subscriptionSummary.billingIntervalCode,
          periodStart: detail.subscriptionSummary.periodStart,
          periodEnd: detail.subscriptionSummary.periodEnd,
          includedProducts: detail.subscriptionSummary.includedProducts.map((p) => p.name),
        }
      : null,
    taxes: detail.taxes.map((t) => ({
      taxName: t.taxName,
      ratePercent: t.ratePercent,
      taxableAmount: t.taxableAmount,
      taxAmount: t.taxAmount,
    })),
    allocations: detail.allocations.map((a) => ({
      paymentNumber: a.paymentNumber,
      amount: a.amount,
      allocatedAt: a.allocatedAt,
    })),
    creditNotes: detail.creditNotes.map((cn) => ({
      creditNoteNumber: cn.creditNoteNumber,
      reason: cn.reason,
      totalAmount: cn.totalAmount,
      issuedAt: cn.issuedAt,
    })),
    lines: detail.lines.map((l) => ({
      lineType: l.lineType,
      description: l.description,
      quantity: l.quantity,
      unitAmount: l.unitAmount,
      discountAmount: l.discountAmount,
      taxAmount: l.taxAmount,
      lineTotal: l.lineTotal,
      periodStart: l.periodStart,
      periodEnd: l.periodEnd,
      metadata:
        l.metadata && typeof l.metadata === 'object' && !Array.isArray(l.metadata)
          ? (l.metadata as Record<string, unknown>)
          : undefined,
    })),
  })

  if (detail.finalizedAt) {
    const admin = createSupabaseAdminClient()
    const storagePath = `invoices/${detail.tenantId}/${safeInvoiceNumber}${locale === 'ar' ? '-ar' : ''}.pdf`
    await admin.storage
      .from('bluewave-private-docs')
      .upload(storagePath, bytes, { contentType: 'application/pdf', upsert: true })
      .catch(() => {})

    const { data: existingDoc } = await admin
      .from('billing_documents')
      .select('id')
      .eq('invoice_id', detail.id)
      .eq('document_type', 'invoice_pdf')
      .maybeSingle()

    if (!existingDoc) {
      await admin.from('billing_documents').insert({
        tenant_id: detail.tenantId,
        invoice_id: detail.id,
        document_type: 'invoice_pdf',
        storage_path: storagePath,
      })
    }
  }

  return { filename: sanitizeFilename(`${safeInvoiceNumber}.pdf`), bytes }
}
