import { z } from 'zod'
import { writeAuditLog } from '@/server/audit'
import { getServerEnv } from '@/server/env'
import { ensureBillingCustomer } from '@/server/functions/invoices.server'
import { AppError, ValidationError } from '@/server/middleware/error'
import { createSupabaseAdminClient } from '@/server/supabase'
import type { Json } from '@/types/domain'

export const ingestUsageEventSchema = z.object({
  tenantId: z.string().uuid(),
  productCode: z.string().trim().min(1).max(80).optional(),
  metricCode: z.string().trim().min(1).max(80),
  idempotencyKey: z.string().trim().min(1).max(160),
  quantity: z.number().positive(),
  occurredAt: z.string().datetime().optional(),
  sourceSystem: z.string().trim().min(1).max(80).default('shipping-engine'),
  metadata: z.record(z.string(), z.unknown()).optional(),
})

export type IngestUsageEventInput = z.infer<typeof ingestUsageEventSchema>

export interface UsageIngestResult {
  eventId: string
  deduplicated: boolean
  allocationSource: string
  billableQuantity: number
  ratedAmount: number
  includedRemaining: number
  prepaidRemaining: number
  overageAccrued: number
  triggeredThresholds: number[]
}

export async function ingestUsageEvent(rawInput: unknown): Promise<UsageIngestResult> {
  const parsed = ingestUsageEventSchema.safeParse(rawInput)
  if (!parsed.success) {
    throw new ValidationError('Invalid usage event payload.', parsed.error.flatten())
  }
  const input = parsed.data
  const admin = createSupabaseAdminClient()

  let productId: string | null = null
  if (input.productCode) {
    const { data: prod } = await admin
      .from('products')
      .select('id')
      .eq('code', input.productCode)
      .maybeSingle()
    productId = prod?.id ?? null
  }

  const { data, error } = await admin.rpc('record_usage_event', {
    p_tenant_id: input.tenantId,
    p_metric_code: input.metricCode,
    p_idempotency_key: input.idempotencyKey,
    p_quantity: input.quantity,
    p_occurred_at: input.occurredAt ?? new Date().toISOString(),
    p_source_system: input.sourceSystem,
    p_product_id: productId ?? undefined,
    p_metadata: (input.metadata ?? {}) as NonNullable<Json>,
  })

  if (error) {
    if (error.code === 'BW429' || error.message.includes('enforcement_mode=block')) {
      throw new AppError(error.message, {
        statusCode: 429,
        code: 'USAGE_QUOTA_EXCEEDED',
      })
    }
    if (error.code === 'P0002') {
      throw new AppError(error.message, {
        statusCode: 404,
        code: 'USAGE_TARGET_NOT_FOUND',
      })
    }
    if (error.code === '42501') {
      throw new AppError(error.message, {
        statusCode: 403,
        code: 'TENANT_USAGE_SUSPENDED',
      })
    }
    throw new AppError(`Failed to meter usage event: ${error.message}`, {
      statusCode: 500,
      code: 'USAGE_INGEST_FAILED',
    })
  }

  const row = Array.isArray(data) ? data[0] : data
  if (!row) {
    throw new AppError('Usage metering RPC returned no result.', {
      statusCode: 500,
      code: 'USAGE_EMPTY_RESULT',
    })
  }

  const triggeredThresholds = Array.isArray(row.triggered_thresholds)
    ? row.triggered_thresholds.map((t) => Number(t))
    : []

  if (!row.deduplicated && triggeredThresholds.length > 0) {
    await recordUsageThresholdNotifications(
      input.tenantId,
      input.metricCode,
      triggeredThresholds,
      row.event_id,
    ).catch(() => {})
  }

  return {
    eventId: row.event_id,
    deduplicated: Boolean(row.deduplicated),
    allocationSource: row.allocation_source,
    billableQuantity: Number(row.billable_quantity),
    ratedAmount: Number(row.rated_amount),
    includedRemaining: Number(row.included_remaining),
    prepaidRemaining: Number(row.prepaid_remaining),
    overageAccrued: Number(row.overage_accrued),
    triggeredThresholds,
  }
}

async function recordUsageThresholdNotifications(
  tenantId: string,
  metricCode: string,
  thresholds: number[],
  eventId: string,
) {
  const admin = createSupabaseAdminClient()
  await writeAuditLog({
    actorPlatformUserId: null,
    actorRoleCode: null,
    action: 'usage.threshold_alert',
    moduleCode: 'usage',
    entityType: 'usage_event',
    entityId: eventId,
    afterData: {
      tenantId,
      metricCode,
      triggeredThresholds: thresholds,
    },
  })

  // Record in notification_events if notification tables exist
  const { error } = await admin
    .from('platform_settings')
    .select('id')
    .eq('setting_key', 'default')
    .maybeSingle()
  if (error) return
  void getServerEnv()
}

export async function generateOverageInvoiceForTenant(
  tenantId: string,
  actorPlatformUserId: string | null = null,
): Promise<{ invoiceId: string | null; overageCount: number; totalAmount: number }> {
  const admin = createSupabaseAdminClient()

  const { data: unbilled, error } = await admin
    .from('usage_overages')
    .select(
      'id, metric_id, overage_quantity, unit_price, total_amount, currency_code, usage_metrics(name, code)',
    )
    .eq('tenant_id', tenantId)
    .is('billed_invoice_id', null)
    .gt('total_amount', 0)

  if (error) {
    throw new AppError(`Failed to query unbilled usage overages: ${error.message}`, {
      statusCode: 500,
      code: 'OVERAGE_QUERY_FAILED',
    })
  }

  const allRows = unbilled ?? []
  if (allRows.length === 0) {
    return { invoiceId: null, overageCount: 0, totalAmount: 0 }
  }

  // Group by currency so single invoice never mixes multi-currency overages
  const currencyCode = allRows[0]!.currency_code
  const rows = allRows.filter((r) => r.currency_code === currencyCode)
  const customer = await ensureBillingCustomer(tenantId, currencyCode)
  const subtotal = Number(rows.reduce((acc, r) => acc + Number(r.total_amount), 0).toFixed(4))

  const { data: inv, error: invErr } = await admin
    .from('invoices')
    .insert({
      billing_customer_id: customer.id,
      tenant_id: tenantId,
      invoice_type: 'usage',
      status: 'draft',
      currency_code: currencyCode,
      subtotal_amount: subtotal,
      discount_amount: 0,
      tax_amount: 0,
      total_amount: subtotal,
      amount_paid: 0,
      amount_due: subtotal,
    })
    .select('id')
    .single()

  if (invErr || !inv) {
    throw new AppError(`Failed to create overage invoice: ${invErr?.message ?? 'unknown'}`, {
      statusCode: 500,
      code: 'OVERAGE_INVOICE_FAILED',
    })
  }

  // Atomically claim only unbilled rows to prevent concurrent double-billing
  const { data: claimedRows, error: claimErr } = await admin
    .from('usage_overages')
    .update({ billed_invoice_id: inv.id })
    .in(
      'id',
      rows.map((r) => r.id),
    )
    .is('billed_invoice_id', null)
    .select('id')

  if (claimErr || !claimedRows || claimedRows.length === 0) {
    await admin.from('invoices').delete().eq('id', inv.id)
    return { invoiceId: null, overageCount: 0, totalAmount: 0 }
  }

  const claimedIds = new Set(claimedRows.map((c) => c.id))
  const finalRows = rows.filter((r) => claimedIds.has(r.id))
  const finalSubtotal = Number(
    finalRows.reduce((acc, r) => acc + Number(r.total_amount), 0).toFixed(4),
  )

  if (finalRows.length !== rows.length) {
    await admin
      .from('invoices')
      .update({
        subtotal_amount: finalSubtotal,
        total_amount: finalSubtotal,
        amount_due: finalSubtotal,
      })
      .eq('id', inv.id)
  }

  await admin.from('invoice_lines').insert(
    finalRows.map((r) => {
      const m = Array.isArray(r.usage_metrics) ? r.usage_metrics[0] : r.usage_metrics
      return {
        invoice_id: inv.id,
        line_type: 'usage',
        description: `Usage overage: ${m?.name ?? r.metric_id} (${Number(r.overage_quantity)} excess units)`,
        quantity: Number(r.overage_quantity),
        unit_amount: Number(r.unit_price),
        discount_amount: 0,
        tax_amount: 0,
        line_total: Number(r.total_amount),
        metadata: { metricCode: m?.code ?? null, usageOverageId: r.id } as NonNullable<Json>,
      }
    }),
  )

  await admin.from('invoice_events').insert({
    invoice_id: inv.id,
    event_type: 'invoice.usage_overage_generated',
    actor_platform_user_id: actorPlatformUserId,
    payload: { overageCount: finalRows.length, subtotal: finalSubtotal },
  })

  return {
    invoiceId: inv.id,
    overageCount: finalRows.length,
    totalAmount: finalSubtotal,
  }
}
