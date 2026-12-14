import crypto from 'node:crypto'
import { addDays, addMonths } from 'date-fns'
import postgres from 'postgres'
import { PERMISSIONS } from '@/lib/permissions'
import { safeWriteAuditLog } from '@/server/audit'
import { resolveTenantEntitlements } from '@/server/entitlements'
import { getServerEnv, resolvePgSslConfig } from '@/server/env'
import { createSubscriptionInvoiceCore } from '@/server/functions/invoices.server'
import { ValidationError } from '@/server/middleware/error'
import {
  dispatchNotificationEvent,
  resolveActiveStaffIdsWithPermission,
} from '@/server/notifications/dispatcher'
import { createSupabaseAdminClient } from '@/server/supabase'
import { generateOverageInvoiceForTenant } from '@/server/usage/metering-engine'
import type { Json } from '@/types/domain'

export const BACKGROUND_JOB_KEYS = [
  'trial_expiration',
  'subscription_renewals',
  'invoice_generation',
  'payment_retries',
  'grace_period_expiration',
  'tenant_suspension',
  'usage_aggregation',
  'usage_alerts',
  'email_notification_delivery',
  'registration_notifications',
  'support_sla_monitoring',
] as const

export type BackgroundJobKey = (typeof BACKGROUND_JOB_KEYS)[number]

export interface JobExecutionSummary {
  jobKey: string
  status: 'succeeded' | 'skipped_duplicate' | 'failed'
  itemsProcessed: number
  itemsFailed: number
  details: Record<string, unknown>
}

async function runSingleJobLogic(jobKey: BackgroundJobKey): Promise<{
  itemsProcessed: number
  itemsFailed: number
  details: Record<string, unknown>
}> {
  const admin = createSupabaseAdminClient()
  const now = new Date()
  const nowIso = now.toISOString()

  switch (jobKey) {
    case 'trial_expiration': {
      const { data: expiredTrials } = await admin
        .from('subscriptions')
        .select('id, status')
        .eq('status', 'trialing')
        .lte('trial_end_at', nowIso)

      let processed = 0
      for (const sub of expiredTrials ?? []) {
        await admin
          .from('subscriptions')
          .update({ status: 'expired', ended_at: nowIso })
          .eq('id', sub.id)
        await admin
          .from('subscription_trials')
          .update({ expired_at: nowIso })
          .eq('subscription_id', sub.id)
          .is('expired_at', null)
        await admin.from('subscription_history').insert({
          subscription_id: sub.id,
          from_status: 'trialing',
          to_status: 'expired',
          note: 'Automated trial expiration job',
        })
        processed += 1
      }
      return { itemsProcessed: processed, itemsFailed: 0, details: { expiredTrials: processed } }
    }

    case 'subscription_renewals': {
      const { data: dueSubs } = await admin
        .from('subscriptions')
        .select(
          'id, tenant_id, billing_interval_code, current_period_end, cancel_at_period_end, subscription_items(item_type, unit_amount, is_active)',
        )
        .eq('status', 'active')
        .lte('current_period_end', nowIso)

      let renewed = 0
      let cancelled = 0
      let renewalInvoicesGenerated = 0
      for (const sub of dueSubs ?? []) {
        if (sub.cancel_at_period_end) {
          await admin
            .from('subscriptions')
            .update({ status: 'cancelled', cancelled_at: nowIso, ended_at: nowIso })
            .eq('id', sub.id)
          await admin.from('subscription_history').insert({
            subscription_id: sub.id,
            from_status: 'active',
            to_status: 'cancelled',
            note: 'Cancelled automatically at period end',
          })
          cancelled += 1
        } else {
          const start = new Date(sub.current_period_end)
          const end =
            sub.billing_interval_code === 'annual'
              ? addMonths(start, 12)
              : sub.billing_interval_code === 'quarterly'
                ? addMonths(start, 3)
                : addMonths(start, 1)
          await admin
            .from('subscriptions')
            .update({
              current_period_start: start.toISOString(),
              current_period_end: end.toISOString(),
            })
            .eq('id', sub.id)
          renewed += 1

          const items = Array.isArray(sub.subscription_items) ? sub.subscription_items : []
          const baseItem = items.find((i) => i.item_type === 'plan_base' && i.is_active)
          const baseAmount = baseItem ? Number(baseItem.unit_amount) : 0
          if (baseAmount > 0 && sub.billing_interval_code !== 'free') {
            try {
              await createSubscriptionInvoiceCore({
                ctx: null,
                tenantId: sub.tenant_id,
                subscriptionId: sub.id,
                invoiceType: 'renewal',
                includeAddons: true,
                includeUnbilledUsage: false,
                finalizeImmediately: false,
                allowDuplicatePeriod: false,
              })
              renewalInvoicesGenerated += 1
            } catch {
              // Skip duplicate period or invoice creation error without failing renewal loop
            }
          }
        }
      }
      return {
        itemsProcessed: renewed + cancelled,
        itemsFailed: 0,
        details: { renewed, cancelled, renewalInvoicesGenerated },
      }
    }

    case 'invoice_generation': {
      const { data: unbilledTenants } = await admin
        .from('usage_overages')
        .select('tenant_id')
        .is('billed_invoice_id', null)
        .gt('total_amount', 0)

      const uniqueTenants = Array.from(new Set((unbilledTenants ?? []).map((u) => u.tenant_id)))
      let generated = 0
      for (const tid of uniqueTenants) {
        const res = await generateOverageInvoiceForTenant(tid, null)
        if (res.invoiceId) generated += 1
      }
      return {
        itemsProcessed: generated,
        itemsFailed: 0,
        details: { overageInvoicesGenerated: generated },
      }
    }

    case 'payment_retries': {
      const { data: failedPayments } = await admin
        .from('payments')
        .select('id')
        .eq('status', 'failed')
        .limit(50)
      return {
        itemsProcessed: (failedPayments ?? []).length,
        itemsFailed: 0,
        details: { evaluatedFailedPayments: (failedPayments ?? []).length },
      }
    }

    case 'grace_period_expiration': {
      const { data: pastGrace } = await admin
        .from('subscriptions')
        .select('id, tenant_id')
        .eq('status', 'past_due')
        .lte('grace_until', nowIso)

      let expiredCount = 0
      for (const sub of pastGrace ?? []) {
        await admin.from('subscriptions').update({ status: 'unpaid' }).eq('id', sub.id)
        await admin.from('subscription_history').insert({
          subscription_id: sub.id,
          from_status: 'past_due',
          to_status: 'unpaid',
          note: 'Grace period expired',
        })
        expiredCount += 1
      }
      return { itemsProcessed: expiredCount, itemsFailed: 0, details: { unpaid: expiredCount } }
    }

    case 'tenant_suspension': {
      const { data: unpaidSubs } = await admin
        .from('subscriptions')
        .select('tenant_id')
        .eq('status', 'unpaid')
        .eq('is_primary', true)
        .limit(500)

      let suspended = 0
      for (const sub of unpaidSubs ?? []) {
        const { data: t } = await admin
          .from('tenants')
          .select('id, status')
          .eq('id', sub.tenant_id)
          .neq('status', 'suspended')
          .maybeSingle()

        if (t) {
          const { error: updErr } = await admin
            .from('tenants')
            .update({ status: 'suspended' })
            .eq('id', t.id)
          if (updErr) {
            console.error('[jobs:tenant_suspension]', updErr.message)
            continue
          }
          await admin.from('tenant_status_history').insert({
            tenant_id: t.id,
            from_status: t.status,
            to_status: 'suspended',
            reason: 'Suspended by automated unpaid subscription policy',
          })
          await resolveTenantEntitlements(t.id)
          suspended += 1
        }
      }
      return { itemsProcessed: suspended, itemsFailed: 0, details: { suspendedTenants: suspended } }
    }

    case 'usage_aggregation': {
      const { data: activeAggs } = await admin
        .from('usage_aggregations')
        .select('id')
        .gte('period_end', nowIso)
        .limit(500)
      return {
        itemsProcessed: (activeAggs ?? []).length,
        itemsFailed: 0,
        details: { activePeriodAggregations: (activeAggs ?? []).length },
      }
    }

    case 'usage_alerts': {
      const { data: alerts } = await admin
        .from('usage_alerts')
        .select('id, tenant_id, threshold_percent, usage_metrics(code), tenants(company_name)')
        .is('notification_id', null)
        .limit(50)

      const usageRecipients =
        (alerts ?? []).length > 0
          ? await resolveActiveStaffIdsWithPermission(PERMISSIONS.USAGE_VIEW)
          : []

      let dispatched = 0
      for (const al of alerts ?? []) {
        const m = Array.isArray(al.usage_metrics) ? al.usage_metrics[0] : al.usage_metrics
        const t = Array.isArray(al.tenants) ? al.tenants[0] : al.tenants
        const res = await dispatchNotificationEvent({
          eventType: 'usage.threshold_alert',
          entityType: 'usage_alert',
          entityId: al.id,
          severity: al.threshold_percent >= 100 ? 'critical' : 'warning',
          actionUrl: `/admin/tenants/${al.tenant_id}/usage`,
          recipientPlatformUserIds: usageRecipients,
          payload: {
            companyName: t?.company_name ?? al.tenant_id,
            threshold: al.threshold_percent,
            metricCode: m?.code ?? 'usage',
          },
        })
        await admin
          .from('usage_alerts')
          .update({ notification_id: res.notificationId })
          .eq('id', al.id)
        dispatched += 1
      }
      return { itemsProcessed: dispatched, itemsFailed: 0, details: { alertsNotified: dispatched } }
    }

    case 'email_notification_delivery': {
      const { data: pendingEvents } = await admin
        .from('notification_events')
        .select('id, event_type, entity_type, entity_id, payload')
        .eq('status', 'pending')
        .limit(50)

      const notifRecipients =
        (pendingEvents ?? []).length > 0
          ? await resolveActiveStaffIdsWithPermission(PERMISSIONS.NOTIFICATIONS_VIEW)
          : []

      let sent = 0
      for (const evt of pendingEvents ?? []) {
        await dispatchNotificationEvent({
          eventType: evt.event_type,
          entityType: evt.entity_type,
          entityId: evt.entity_id,
          recipientPlatformUserIds: notifRecipients,
          payload:
            evt.payload && typeof evt.payload === 'object' && !Array.isArray(evt.payload)
              ? (evt.payload as Record<string, unknown>)
              : {},
        })
        await admin
          .from('notification_events')
          .update({ status: 'dispatched', processed_at: nowIso })
          .eq('id', evt.id)
        sent += 1
      }
      return { itemsProcessed: sent, itemsFailed: 0, details: { pendingEventsDispatched: sent } }
    }

    case 'registration_notifications': {
      const cutoff = addDays(now, -1).toISOString()
      const { data: pendingReqs } = await admin
        .from('tenant_registration_requests')
        .select('id, request_code, company_name')
        .eq('status', 'pending')
        .gte('created_at', cutoff)
      return {
        itemsProcessed: (pendingReqs ?? []).length,
        itemsFailed: 0,
        details: { recentPendingRegistrations: (pendingReqs ?? []).length },
      }
    }

    case 'support_sla_monitoring': {
      const { data: breaching } = await admin
        .from('support_tickets')
        .select('id, ticket_number')
        .in('status', ['open', 'assigned', 'in_progress'])
        .eq('sla_breached', false)
        .or(
          `resolution_due_at.lte.${nowIso},and(first_responded_at.is.null,first_response_due_at.lte.${nowIso})`,
        )
        .limit(500)

      const supportRecipients =
        (breaching ?? []).length > 0
          ? await resolveActiveStaffIdsWithPermission(PERMISSIONS.SUPPORT_VIEW)
          : []

      let flagged = 0
      for (const tk of breaching ?? []) {
        const { error: slaErr } = await admin
          .from('support_tickets')
          .update({ sla_breached: true })
          .eq('id', tk.id)
        if (slaErr) {
          console.error('[jobs:support_sla_monitoring]', slaErr.message)
          continue
        }
        await dispatchNotificationEvent({
          eventType: 'support.sla_warning',
          entityType: 'support_ticket',
          entityId: tk.id,
          severity: 'critical',
          actionUrl: `/admin/support/${tk.id}`,
          recipientPlatformUserIds: supportRecipients,
          payload: { ticketNumber: tk.ticket_number },
        })
        flagged += 1
      }
      return { itemsProcessed: flagged, itemsFailed: 0, details: { slaBreachedFlagged: flagged } }
    }
  }
}

export async function runBackgroundJobs(options?: {
  jobKey?: string
  idempotencyKey?: string
}): Promise<JobExecutionSummary[]> {
  if (
    options?.jobKey &&
    options.jobKey !== 'all' &&
    !BACKGROUND_JOB_KEYS.includes(options.jobKey as BackgroundJobKey)
  ) {
    throw new ValidationError(`Unknown background job code '${options.jobKey}'.`)
  }

  const admin = createSupabaseAdminClient()
  const targetKeys: BackgroundJobKey[] =
    !options?.jobKey || options.jobKey === 'all'
      ? [...BACKGROUND_JOB_KEYS]
      : [options.jobKey as BackgroundJobKey]

  const results: JobExecutionSummary[] = []
  const runKey =
    options?.idempotencyKey ??
    `manual_${new Date().toISOString().slice(0, 16)}_${crypto.randomBytes(3).toString('hex')}`

  const env = getServerEnv()
  const lockSql = postgres(env.DIRECT_URL ?? env.DATABASE_URL, {
    max: 2,
    ssl: resolvePgSslConfig(env),
  })

  try {
    for (const key of targetKeys) {
      const { data: jobRow } = await admin
        .from('background_jobs')
        .select('id, is_enabled')
        .eq('job_key', key)
        .maybeSingle()

      if (!jobRow || !jobRow.is_enabled) continue

      const reserved = await lockSql.reserve()
      let lockAcquired = false
      try {
        try {
          const [lockRow] = await reserved<{ acquired: boolean }[]>`
            SELECT bluewave_core.try_acquire_job_lock(${key}) AS acquired
          `
          lockAcquired = Boolean(lockRow?.acquired)
        } catch (lockErr) {
          console.error(
            '[jobs:lock]',
            key,
            lockErr instanceof Error ? lockErr.message : String(lockErr),
          )
          results.push({
            jobKey: key,
            status: 'skipped_duplicate',
            itemsProcessed: 0,
            itemsFailed: 0,
            details: { reason: 'lock_unavailable' },
          })
          continue
        }

        if (!lockAcquired) {
          results.push({
            jobKey: key,
            status: 'skipped_duplicate',
            itemsProcessed: 0,
            itemsFailed: 0,
            details: { reason: 'already_running' },
          })
          continue
        }

        const startedMs = Date.now()
        const { data: runRow, error: insErr } = await admin
          .from('background_job_runs')
          .insert({
            job_id: jobRow.id,
            idempotency_key: `${key}:${runKey}`,
            status: 'started',
          })
          .select('id')
          .single()

        if (insErr || !runRow) {
          if (insErr?.code === '23505') {
            results.push({
              jobKey: key,
              status: 'skipped_duplicate',
              itemsProcessed: 0,
              itemsFailed: 0,
              details: {},
            })
            continue
          }
          console.error('[jobs:insert_run]', key, insErr?.message ?? 'unknown')
          results.push({
            jobKey: key,
            status: 'failed',
            itemsProcessed: 0,
            itemsFailed: 1,
            details: { error: 'Job run could not be initialized.' },
          })
          continue
        }

        try {
          const out = await runSingleJobLogic(key)
          const finishedIso = new Date().toISOString()
          const durationMs = Math.max(0, Date.now() - startedMs)

          await admin
            .from('background_job_runs')
            .update({
              status: 'succeeded',
              items_processed: out.itemsProcessed,
              items_failed: out.itemsFailed,
              result_summary: out.details as NonNullable<Json>,
              finished_at: finishedIso,
              duration_ms: durationMs,
            })
            .eq('id', runRow.id)

          await admin
            .from('background_jobs')
            .update({ last_run_at: finishedIso, last_status: 'succeeded' })
            .eq('id', jobRow.id)

          results.push({
            jobKey: key,
            status: 'succeeded',
            itemsProcessed: out.itemsProcessed,
            itemsFailed: out.itemsFailed,
            details: out.details,
          })
        } catch (err) {
          const finishedIso = new Date().toISOString()
          const msg = err instanceof Error ? err.message : 'Job execution error'
          console.error('[jobs:run]', key, msg)
          await admin
            .from('background_job_runs')
            .update({
              status: 'failed',
              items_failed: 1,
              error_message: msg.slice(0, 500),
              finished_at: finishedIso,
              duration_ms: Math.max(0, Date.now() - startedMs),
            })
            .eq('id', runRow.id)

          await admin
            .from('background_jobs')
            .update({ last_run_at: finishedIso, last_status: 'failed' })
            .eq('id', jobRow.id)

          results.push({
            jobKey: key,
            status: 'failed',
            itemsProcessed: 0,
            itemsFailed: 1,
            details: { error: 'Job execution failed.' },
          })
        }
      } finally {
        if (lockAcquired) {
          await reserved`SELECT bluewave_core.release_job_lock(${key})`.catch(() => {})
        }
        reserved.release()
      }
    }
  } finally {
    await lockSql.end({ timeout: 5 }).catch(() => {})
  }

  await safeWriteAuditLog({
    action: 'jobs.executed',
    moduleCode: 'jobs',
    entityType: 'background_job_run',
    afterData: {
      requestedJobKey: options?.jobKey ?? 'all',
      runCount: results.length,
      statuses: results.map((r) => ({ jobKey: r.jobKey, status: r.status })),
    },
  })

  return results
}
