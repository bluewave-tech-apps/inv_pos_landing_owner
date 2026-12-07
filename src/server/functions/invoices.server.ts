import crypto from 'node:crypto'
import { z } from 'zod'
import type { UiLocale } from '@/i18n/config'
import { PERMISSIONS } from '@/lib/permissions'
import { writeAuditLog } from '@/server/audit'
import { calculateInvoiceAmounts } from '@/server/billing/invoice-calculator'
import { generateInvoicePdfBytes } from '@/server/billing/pdf-generator'
import {
  AppError,
  AuthorizationError,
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

export interface AdminInvoiceDetailDTO {
  id: string
  invoiceNumber: string | null
  tenantId: string
  tenantCode: string
  companyName: string
  legalName: string
  billingEmail: string
  taxId: string | null
  subscriptionId: string | null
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

export const createDraftInvoiceSchema = z.object({
  tenantId: z.string().uuid(),
  subscriptionId: z.string().uuid().optional().nullable(),
  invoiceType: z
    .enum(['subscription', 'renewal', 'addon', 'usage', 'one_time', 'adjustment'])
    .default('one_time'),
  currencyCode: z.string().trim().length(3).toUpperCase().default('USD'),
  couponCode: z.string().trim().toUpperCase().optional().nullable(),
  taxRateId: z.string().uuid().optional().nullable(),
  lines: z
    .array(
      z.object({
        lineType: z
          .enum([
            'subscription',
            'addon',
            'usage',
            'one_time',
            'discount',
            'proration',
            'adjustment',
          ])
          .default('one_time'),
        description: z.string().trim().min(2).max(240),
        quantity: z.number().positive(),
        unitAmount: z.number().min(0),
        discountAmount: z.number().min(0).optional(),
      }),
    )
    .min(1),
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
    .min(1),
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

  if (typeof rawTenantId === 'string' && rawTenantId.length > 0) {
    query = query.eq('tenant_id', rawTenantId)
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
    .select('*, tenants(tenant_code, company_name, legal_name, email, tax_registration_number)')
    .eq('id', invoiceId)
    .maybeSingle()

  if (error) {
    throw new AppError(`Failed to load invoice: ${error.message}`, {
      statusCode: 500,
      code: 'INVOICE_LOAD_FAILED',
    })
  }
  if (!inv) throw new NotFoundError('Invoice was not found.')

  const [linesRes, taxesRes, cnRes, evtRes, allocRes, profileRes] = await Promise.all([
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
      .select('billing_name, billing_email, tax_id')
      .eq('billing_customer_id', inv.billing_customer_id)
      .maybeSingle(),
  ])

  const tenant = Array.isArray(inv.tenants) ? inv.tenants[0] : inv.tenants

  return {
    id: inv.id,
    invoiceNumber: inv.invoice_number,
    tenantId: inv.tenant_id,
    tenantCode: tenant?.tenant_code ?? '',
    companyName: tenant?.company_name ?? '',
    legalName: profileRes.data?.billing_name ?? tenant?.legal_name ?? '',
    billingEmail: profileRes.data?.billing_email ?? tenant?.email ?? '',
    taxId: profileRes.data?.tax_id ?? tenant?.tax_registration_number ?? null,
    subscriptionId: inv.subscription_id,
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
    lines: (linesRes.data ?? []).map((l) => ({
      id: l.id,
      lineType: l.line_type,
      description: l.description,
      quantity: Number(l.quantity),
      unitAmount: Number(l.unit_amount),
      discountAmount: Number(l.discount_amount),
      taxAmount: Number(l.tax_amount),
      lineTotal: Number(l.line_total),
    })),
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
    await admin.from('coupon_redemptions').insert({
      coupon_id: couponRow.id,
      tenant_id: input.tenantId,
      subscription_id: input.subscriptionId ?? null,
      invoice_id: invoice.id,
    })
    await admin
      .from('coupons')
      .update({ redeemed_count: couponRow.redeemed_count + 1 })
      .eq('id', couponRow.id)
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

  const { error } = await admin
    .from('invoices')
    .update({ status: 'void', amount_due: 0 })
    .eq('id', invoiceId)

  if (error) {
    throw new AppError(`Failed to void invoice: ${error.message}`, {
      statusCode: 500,
      code: 'INVOICE_VOID_FAILED',
    })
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
    .select('id, tenant_id, currency_code, finalized_at, amount_due, status')
    .eq('id', input.invoiceId)
    .maybeSingle()

  if (!inv) throw new NotFoundError('Invoice was not found.')
  if (!inv.finalized_at) {
    throw new ValidationError('Credit notes can only be issued for finalized invoices.')
  }

  const subtotal = input.lines.reduce((s, l) => s + l.quantity * l.unitAmount, 0)
  const tax = input.lines.reduce((s, l) => s + l.taxAmount, 0)
  const total = subtotal + tax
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

  const invoiceNumber = detail.invoiceNumber ?? `DRAFT-${detail.id.slice(0, 8).toUpperCase()}`
  const bytes = await generateInvoicePdfBytes({
    invoiceNumber,
    status: detail.status,
    currencyCode: detail.currencyCode,
    issuedAt: detail.issuedAt,
    dueAt: detail.dueAt,
    companyName: detail.companyName,
    legalName: detail.legalName,
    billingEmail: detail.billingEmail,
    taxId: detail.taxId,
    subtotalAmount: detail.subtotalAmount,
    discountAmount: detail.discountAmount,
    taxAmount: detail.taxAmount,
    totalAmount: detail.totalAmount,
    amountPaid: detail.amountPaid,
    amountDue: detail.amountDue,
    locale,
    lines: detail.lines.map((l) => ({
      description: l.description,
      quantity: l.quantity,
      unitAmount: l.unitAmount,
      lineTotal: l.lineTotal,
    })),
  })

  if (detail.finalizedAt) {
    const admin = createSupabaseAdminClient()
    const storagePath = `invoices/${detail.tenantId}/${invoiceNumber}${locale === 'ar' ? '-ar' : ''}.pdf`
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

  return { filename: `${invoiceNumber}.pdf`, bytes }
}
