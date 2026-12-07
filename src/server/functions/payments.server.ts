import crypto from 'node:crypto'
import { z } from 'zod'
import { PERMISSIONS } from '@/lib/permissions'
import { writeAuditLog } from '@/server/audit'
import { round4 } from '@/server/billing/invoice-calculator'
import { AppError, NotFoundError, ValidationError } from '@/server/middleware/error'
import { getPaymentProviderAdapter } from '@/server/payments/adapter'
import { createSupabaseAdminClient } from '@/server/supabase'
import type { Json, PaymentStatus } from '@/types/domain'
import { requireStaffPermission } from './auth.server'
import { ensureBillingCustomer } from './invoices.server'
import type { StaffActionContext } from './rbac.server'

export interface AdminPaymentListItem {
  id: string
  paymentNumber: string
  tenantId: string
  tenantCode: string
  companyName: string
  providerCode: string
  methodCode: string
  currencyCode: string
  amount: number
  allocatedAmount: number
  refundedAmount: number
  status: PaymentStatus
  externalReference: string | null
  receivedAt: string | null
  createdAt: string
}

export interface AdminPaymentDetailDTO {
  id: string
  paymentNumber: string
  tenantId: string
  tenantCode: string
  companyName: string
  providerCode: string
  providerName: string
  methodCode: string
  currencyCode: string
  amount: number
  allocatedAmount: number
  refundedAmount: number
  status: PaymentStatus
  externalReference: string | null
  receivedAt: string | null
  allocations: Array<{
    id: string
    invoiceId: string
    invoiceNumber: string | null
    amount: number
    allocatedAt: string
  }>
  refunds: Array<{
    id: string
    refundNumber: string
    amount: number
    status: string
    reason: string
    externalRefundId: string | null
    processedAt: string | null
  }>
  transactions: Array<{
    id: string
    transactionType: string
    providerTransactionId: string | null
    amount: number
    status: string
    createdAt: string
  }>
  openInvoices: Array<{
    id: string
    invoiceNumber: string | null
    currencyCode: string
    amountDue: number
  }>
}

export const recordManualPaymentSchema = z.object({
  tenantId: z.string().uuid(),
  providerCode: z.string().trim().default('manual_bank_transfer'),
  methodCode: z.string().trim().default('bank_transfer'),
  currencyCode: z.string().trim().length(3).toUpperCase().default('USD'),
  amount: z.number().positive(),
  externalReference: z.string().trim().max(160).optional().nullable(),
  invoiceId: z.string().uuid().optional().nullable(),
  allocationAmount: z.number().positive().optional(),
})

export const allocatePaymentSchema = z.object({
  paymentId: z.string().uuid(),
  allocations: z
    .array(
      z.object({
        invoiceId: z.string().uuid(),
        amount: z.number().positive(),
      }),
    )
    .min(1),
})

export const refundPaymentSchema = z.object({
  paymentId: z.string().uuid(),
  invoiceId: z.string().uuid().optional().nullable(),
  amount: z.number().positive(),
  reason: z.string().trim().min(3).max(500),
})

export async function listPaymentsHandler(ctx: StaffActionContext): Promise<{
  items: AdminPaymentListItem[]
  tenants: Array<{ id: string; tenantCode: string; companyName: string }>
}> {
  requireStaffPermission(ctx, PERMISSIONS.PAYMENTS_VIEW)
  const admin = createSupabaseAdminClient()

  const [payRes, tenantsRes] = await Promise.all([
    admin
      .from('payments')
      .select(
        '*, tenants(tenant_code, company_name), payment_providers(code), payment_methods(code)',
      )
      .order('created_at', { ascending: false }),
    admin
      .from('tenants')
      .select('id, tenant_code, company_name')
      .is('deleted_at', null)
      .order('company_name'),
  ])

  if (payRes.error) {
    throw new AppError(`Failed to load payments: ${payRes.error.message}`, {
      statusCode: 500,
      code: 'PAYMENTS_LIST_FAILED',
    })
  }

  return {
    items: (payRes.data ?? []).map((p) => {
      const tenant = Array.isArray(p.tenants) ? p.tenants[0] : p.tenants
      const prov = Array.isArray(p.payment_providers) ? p.payment_providers[0] : p.payment_providers
      const meth = Array.isArray(p.payment_methods) ? p.payment_methods[0] : p.payment_methods
      return {
        id: p.id,
        paymentNumber: p.payment_number,
        tenantId: p.tenant_id,
        tenantCode: tenant?.tenant_code ?? '',
        companyName: tenant?.company_name ?? '',
        providerCode: prov?.code ?? 'manual_bank_transfer',
        methodCode: meth?.code ?? 'bank_transfer',
        currencyCode: p.currency_code,
        amount: Number(p.amount),
        allocatedAmount: Number(p.allocated_amount),
        refundedAmount: Number(p.refunded_amount),
        status: p.status as PaymentStatus,
        externalReference: p.external_reference,
        receivedAt: p.received_at,
        createdAt: p.created_at,
      }
    }),
    tenants: (tenantsRes.data ?? []).map((t) => ({
      id: t.id,
      tenantCode: t.tenant_code,
      companyName: t.company_name,
    })),
  }
}

export async function getPaymentDetailHandler(
  ctx: StaffActionContext,
  rawPaymentId: unknown,
): Promise<AdminPaymentDetailDTO> {
  requireStaffPermission(ctx, PERMISSIONS.PAYMENTS_VIEW)
  const idParsed = z.string().uuid().safeParse(rawPaymentId)
  if (!idParsed.success) throw new ValidationError('Invalid payment ID.')
  const paymentId = idParsed.data
  const admin = createSupabaseAdminClient()

  const { data: p, error } = await admin
    .from('payments')
    .select(
      '*, tenants(tenant_code, company_name), payment_providers(code, name), payment_methods(code)',
    )
    .eq('id', paymentId)
    .maybeSingle()

  if (error) {
    throw new AppError(`Failed to load payment: ${error.message}`, {
      statusCode: 500,
      code: 'PAYMENT_LOAD_FAILED',
    })
  }
  if (!p) throw new NotFoundError('Payment was not found.')

  const [allocRes, refRes, txRes, openInvRes] = await Promise.all([
    admin
      .from('payment_allocations')
      .select('id, invoice_id, amount, allocated_at, invoices(invoice_number)')
      .eq('payment_id', paymentId),
    admin
      .from('refunds')
      .select('*')
      .eq('payment_id', paymentId)
      .order('created_at', { ascending: false }),
    admin
      .from('payment_transactions')
      .select('*')
      .eq('payment_id', paymentId)
      .order('created_at', { ascending: false }),
    admin
      .from('invoices')
      .select('id, invoice_number, currency_code, amount_due')
      .eq('tenant_id', p.tenant_id)
      .in('status', ['open', 'partially_paid', 'overdue'])
      .gt('amount_due', 0),
  ])

  const tenant = Array.isArray(p.tenants) ? p.tenants[0] : p.tenants
  const prov = Array.isArray(p.payment_providers) ? p.payment_providers[0] : p.payment_providers
  const meth = Array.isArray(p.payment_methods) ? p.payment_methods[0] : p.payment_methods

  return {
    id: p.id,
    paymentNumber: p.payment_number,
    tenantId: p.tenant_id,
    tenantCode: tenant?.tenant_code ?? '',
    companyName: tenant?.company_name ?? '',
    providerCode: prov?.code ?? '',
    providerName: prov?.name ?? '',
    methodCode: meth?.code ?? '',
    currencyCode: p.currency_code,
    amount: Number(p.amount),
    allocatedAmount: Number(p.allocated_amount),
    refundedAmount: Number(p.refunded_amount),
    status: p.status as PaymentStatus,
    externalReference: p.external_reference,
    receivedAt: p.received_at,
    allocations: (allocRes.data ?? []).map((a) => {
      const inv = Array.isArray(a.invoices) ? a.invoices[0] : a.invoices
      return {
        id: a.id,
        invoiceId: a.invoice_id,
        invoiceNumber: inv?.invoice_number ?? null,
        amount: Number(a.amount),
        allocatedAt: a.allocated_at,
      }
    }),
    refunds: (refRes.data ?? []).map((r) => ({
      id: r.id,
      refundNumber: r.refund_number,
      amount: Number(r.amount),
      status: r.status,
      reason: r.reason,
      externalRefundId: r.external_refund_id,
      processedAt: r.processed_at,
    })),
    transactions: (txRes.data ?? []).map((t) => ({
      id: t.id,
      transactionType: t.transaction_type,
      providerTransactionId: t.provider_transaction_id,
      amount: Number(t.amount),
      status: t.status,
      createdAt: t.created_at,
    })),
    openInvoices: (openInvRes.data ?? []).map((inv) => ({
      id: inv.id,
      invoiceNumber: inv.invoice_number,
      currencyCode: inv.currency_code,
      amountDue: Number(inv.amount_due),
    })),
  }
}

async function applyAllocationInternal(
  paymentId: string,
  invoiceId: string,
  amount: number,
  actorPlatformUserId: string | null,
) {
  const admin = createSupabaseAdminClient()

  const [{ data: pay }, { data: inv }] = await Promise.all([
    admin
      .from('payments')
      .select('id, amount, allocated_amount, currency_code')
      .eq('id', paymentId)
      .single(),
    admin
      .from('invoices')
      .select('id, total_amount, amount_paid, amount_due, currency_code, status, finalized_at')
      .eq('id', invoiceId)
      .single(),
  ])

  if (!pay || !inv) throw new NotFoundError('Payment or invoice not found for allocation.')
  if (!inv.finalized_at) {
    throw new ValidationError('Payments can only be allocated to finalized invoices.')
  }
  if (pay.currency_code !== inv.currency_code) {
    throw new ValidationError('Payment currency does not match invoice currency.')
  }

  const remainingPayment = round4(Number(pay.amount) - Number(pay.allocated_amount))
  const remainingInvoiceDue = Number(inv.amount_due)
  if (amount > remainingPayment + 0.0001) {
    throw new ValidationError('Allocation exceeds unallocated payment balance.')
  }
  if (amount > remainingInvoiceDue + 0.0001) {
    throw new ValidationError('Allocation exceeds invoice amount due.')
  }

  await admin.from('payment_allocations').insert({
    payment_id: paymentId,
    invoice_id: invoiceId,
    amount,
    allocated_by: actorPlatformUserId,
  })

  const newAllocated = round4(Number(pay.allocated_amount) + amount)
  await admin.from('payments').update({ allocated_amount: newAllocated }).eq('id', paymentId)

  const newPaid = round4(Number(inv.amount_paid) + amount)
  const newDue = round4(Math.max(0, remainingInvoiceDue - amount))
  const nextInvStatus = newDue <= 0.0001 ? 'paid' : 'partially_paid'
  const nowIso = new Date().toISOString()

  await admin
    .from('invoices')
    .update({
      amount_paid: newPaid,
      amount_due: newDue,
      status: nextInvStatus,
      paid_at: nextInvStatus === 'paid' ? nowIso : null,
    })
    .eq('id', invoiceId)

  await admin.from('invoice_events').insert({
    invoice_id: invoiceId,
    event_type: nextInvStatus === 'paid' ? 'invoice.paid' : 'invoice.partially_paid',
    actor_platform_user_id: actorPlatformUserId,
    payload: { paymentId, amount, newDue },
  })
}

export async function recordManualPaymentHandler(
  ctx: StaffActionContext,
  rawInput: unknown,
): Promise<{ paymentId: string; paymentNumber: string }> {
  requireStaffPermission(ctx, PERMISSIONS.PAYMENTS_RECORD)

  const parsed = recordManualPaymentSchema.safeParse(rawInput)
  if (!parsed.success) {
    throw new ValidationError('Invalid payment payload.', parsed.error.flatten())
  }
  const input = parsed.data
  const admin = createSupabaseAdminClient()

  const customer = await ensureBillingCustomer(input.tenantId, input.currencyCode)
  const [{ data: prov }, { data: meth }] = await Promise.all([
    admin.from('payment_providers').select('id').eq('code', input.providerCode).maybeSingle(),
    admin.from('payment_methods').select('id').eq('code', input.methodCode).maybeSingle(),
  ])

  if (!prov || !meth) {
    throw new ValidationError('Invalid payment provider or payment method.')
  }

  const paymentNumber = `BW-PAY-${new Date().getFullYear()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`
  const nowIso = new Date().toISOString()

  const { data: payment, error } = await admin
    .from('payments')
    .insert({
      payment_number: paymentNumber,
      tenant_id: input.tenantId,
      billing_customer_id: customer.id,
      provider_id: prov.id,
      payment_method_id: meth.id,
      currency_code: input.currencyCode,
      amount: input.amount,
      allocated_amount: 0,
      refunded_amount: 0,
      status: 'succeeded',
      external_reference: input.externalReference?.trim() || null,
      received_at: nowIso,
      recorded_by: ctx.platformUser.id,
    })
    .select('id, payment_number')
    .single()

  if (error || !payment) {
    throw new AppError(`Failed to record payment: ${error?.message ?? 'unknown'}`, {
      statusCode: 500,
      code: 'PAYMENT_RECORD_FAILED',
    })
  }

  await admin.from('payment_transactions').insert({
    payment_id: payment.id,
    transaction_type: 'settlement',
    provider_transaction_id: input.externalReference?.trim() || payment.payment_number,
    amount: input.amount,
    status: 'succeeded',
    raw_metadata: { recordedManually: true },
  })

  if (input.invoiceId) {
    const allocAmt = input.allocationAmount ?? input.amount
    await applyAllocationInternal(payment.id, input.invoiceId, allocAmt, ctx.platformUser.id)
  }

  await writeAuditLog({
    actorPlatformUserId: ctx.platformUser.id,
    actorRoleCode: ctx.roles[0]?.code ?? null,
    action: 'payment.recorded',
    moduleCode: 'payments',
    entityType: 'payment',
    entityId: payment.id,
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
    correlationId: ctx.correlationId,
    afterData: {
      paymentNumber: payment.payment_number,
      amount: input.amount,
      currencyCode: input.currencyCode,
      invoiceId: input.invoiceId ?? null,
    },
  })

  return { paymentId: payment.id, paymentNumber: payment.payment_number }
}

export async function allocatePaymentToInvoicesHandler(
  ctx: StaffActionContext,
  rawInput: unknown,
): Promise<{ paymentId: string; allocatedCount: number }> {
  requireStaffPermission(ctx, PERMISSIONS.PAYMENTS_RECONCILE)

  const parsed = allocatePaymentSchema.safeParse(rawInput)
  if (!parsed.success) {
    throw new ValidationError('Invalid allocation payload.', parsed.error.flatten())
  }
  const input = parsed.data

  for (const item of input.allocations) {
    await applyAllocationInternal(input.paymentId, item.invoiceId, item.amount, ctx.platformUser.id)
  }

  await writeAuditLog({
    actorPlatformUserId: ctx.platformUser.id,
    actorRoleCode: ctx.roles[0]?.code ?? null,
    action: 'payment.allocated',
    moduleCode: 'payments',
    entityType: 'payment',
    entityId: input.paymentId,
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
    correlationId: ctx.correlationId,
    afterData: input,
  })

  return { paymentId: input.paymentId, allocatedCount: input.allocations.length }
}

export async function refundPaymentHandler(
  ctx: StaffActionContext,
  rawInput: unknown,
): Promise<{ refundId: string; refundNumber: string; status: string }> {
  requireStaffPermission(ctx, PERMISSIONS.PAYMENTS_REFUND)

  const parsed = refundPaymentSchema.safeParse(rawInput)
  if (!parsed.success) {
    throw new ValidationError('Invalid refund payload.', parsed.error.flatten())
  }
  const input = parsed.data
  const admin = createSupabaseAdminClient()

  const { data: pay } = await admin
    .from('payments')
    .select('*, payment_providers(code)')
    .eq('id', input.paymentId)
    .maybeSingle()

  if (!pay) throw new NotFoundError('Payment was not found.')

  const refundable = round4(Number(pay.amount) - Number(pay.refunded_amount))
  if (input.amount > refundable + 0.0001) {
    throw new ValidationError(`Refund amount exceeds remaining refundable balance (${refundable}).`)
  }

  const prov = Array.isArray(pay.payment_providers)
    ? pay.payment_providers[0]
    : pay.payment_providers
  const providerCode = prov?.code ?? 'manual_bank_transfer'
  const adapter = getPaymentProviderAdapter(providerCode)
  const refundNumber = `BW-REF-${new Date().getFullYear()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`

  const adapterRes = adapter
    ? await adapter.refundPayment({
        paymentId: pay.id,
        externalReference: pay.external_reference ?? '',
        amount: input.amount.toFixed(4),
        currencyCode: pay.currency_code,
        reason: input.reason,
        idempotencyKey: refundNumber,
      })
    : { externalRefundId: refundNumber, status: 'succeeded' as const }

  const nowIso = new Date().toISOString()
  const { data: refund, error } = await admin
    .from('refunds')
    .insert({
      refund_number: refundNumber,
      payment_id: pay.id,
      invoice_id: input.invoiceId ?? null,
      amount: input.amount,
      currency_code: pay.currency_code,
      status: adapterRes.status,
      reason: input.reason,
      external_refund_id: adapterRes.externalRefundId || null,
      processed_by: ctx.platformUser.id,
      processed_at: adapterRes.status === 'succeeded' ? nowIso : null,
    })
    .select('id, refund_number, status')
    .single()

  if (error || !refund) {
    throw new AppError(`Failed to create refund: ${error?.message ?? 'unknown'}`, {
      statusCode: 500,
      code: 'REFUND_FAILED',
    })
  }

  if (adapterRes.status === 'succeeded') {
    const newRefunded = round4(Number(pay.refunded_amount) + input.amount)
    const nextPayStatus: PaymentStatus =
      newRefunded >= Number(pay.amount) - 0.0001 ? 'refunded' : 'partially_refunded'

    await admin
      .from('payments')
      .update({
        refunded_amount: newRefunded,
        status: nextPayStatus,
      })
      .eq('id', pay.id)
  }

  await writeAuditLog({
    actorPlatformUserId: ctx.platformUser.id,
    actorRoleCode: ctx.roles[0]?.code ?? null,
    action: 'payment.refunded',
    moduleCode: 'payments',
    entityType: 'refund',
    entityId: refund.id,
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
    correlationId: ctx.correlationId,
    afterData: {
      paymentId: pay.id,
      refundNumber: refund.refund_number,
      amount: input.amount,
      status: refund.status,
    },
  })

  return {
    refundId: refund.id,
    refundNumber: refund.refund_number,
    status: refund.status,
  }
}

export async function processPaymentWebhookRequest(
  providerCode: string,
  rawBody: string,
  headers: Headers,
): Promise<{ statusCode: number; body: Record<string, unknown> }> {
  const adapter = getPaymentProviderAdapter(providerCode)
  if (!adapter) {
    return { statusCode: 404, body: { error: 'Unknown payment provider.' } }
  }

  const admin = createSupabaseAdminClient()
  const { data: provRow } = await admin
    .from('payment_providers')
    .select('id, is_active, supports_webhooks')
    .eq('code', adapter.providerCode)
    .maybeSingle()

  if (!provRow || !provRow.is_active || !provRow.supports_webhooks) {
    return { statusCode: 404, body: { error: 'Payment provider webhook endpoint unavailable.' } }
  }

  const signatureOk = await adapter.verifyWebhookSignature(rawBody, headers)
  if (!signatureOk) {
    return { statusCode: 401, body: { error: 'Invalid webhook signature.' } }
  }

  const evt = await adapter.parseWebhookEvent(rawBody)

  const { data: insertedEvt, error: insertErr } = await admin
    .from('payment_webhook_events')
    .insert({
      provider_id: provRow.id,
      external_event_id: evt.externalEventId,
      event_type: evt.eventType,
      signature_verified: true,
      processing_status: 'received',
      sanitized_payload: (evt.sanitizedPayload ?? {}) as NonNullable<Json>,
    })
    .select('id')
    .single()

  if (insertErr) {
    if (insertErr.code === '23505') {
      return {
        statusCode: 200,
        body: { ok: true, deduplicated: true, externalEventId: evt.externalEventId },
      }
    }
    return { statusCode: 500, body: { error: 'Failed to persist webhook event.' } }
  }

  try {
    if (evt.externalPaymentReference && evt.status) {
      const { data: payRow } = await admin
        .from('payments')
        .select('id, status, amount')
        .eq('external_reference', evt.externalPaymentReference)
        .maybeSingle()

      if (payRow) {
        await admin
          .from('payments')
          .update({
            status: evt.status,
            received_at: evt.status === 'succeeded' ? new Date().toISOString() : null,
          })
          .eq('id', payRow.id)

        await admin.from('payment_transactions').insert({
          payment_id: payRow.id,
          transaction_type: evt.status === 'failed' ? 'failure' : 'settlement',
          provider_transaction_id: evt.externalEventId,
          amount: evt.amount ? Number(evt.amount) : Number(payRow.amount),
          status: evt.status,
          raw_metadata: (evt.sanitizedPayload ?? {}) as NonNullable<Json>,
        })
      }
    }

    await admin
      .from('payment_webhook_events')
      .update({
        processing_status: 'processed',
        processed_at: new Date().toISOString(),
      })
      .eq('id', insertedEvt!.id)

    return {
      statusCode: 200,
      body: { ok: true, deduplicated: false, eventId: insertedEvt!.id },
    }
  } catch (err) {
    await admin
      .from('payment_webhook_events')
      .update({
        processing_status: 'failed',
        error_message: err instanceof Error ? err.message : 'Webhook processing failed',
      })
      .eq('id', insertedEvt!.id)

    return { statusCode: 500, body: { error: 'Webhook processing failed.' } }
  }
}
