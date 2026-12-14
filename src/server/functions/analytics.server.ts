import { addDays, format, subDays } from 'date-fns'
import { z } from 'zod'
import { PERMISSIONS } from '@/lib/permissions'
import { round4 } from '@/server/billing/invoice-calculator'
import { AppError } from '@/server/middleware/error'
import { createSupabaseAdminClient } from '@/server/supabase'
import { requireStaffPermission } from './auth.server'
import type { StaffActionContext } from './rbac.server'

export interface DashboardMetricsDTO {
  rangeDays: number
  mrr: number
  arr: number
  activeSubscriptions: number
  trialSubscriptions: number
  pastDueSubscriptions: number
  cancelledSubscriptionsInRange: number
  churnRatePercent: number
  totalTenants: number
  newTenantsInRange: number
  pendingRegistrationsCount: number
  openTicketsCount: number
  slaBreachedTicketsCount: number
  outstandingInvoicesAmount: number
  overdueInvoicesCount: number
  collectedRevenueInRange: number
  failedPaymentsCount: number
  usageRevenueInRange: number
  expiringTrials: Array<{
    subscriptionId: string
    tenantId: string
    companyName: string
    planName: string
    trialEndAt: string
  }>
  revenueTrend: Array<{
    date: string
    revenue: number
    usageRevenue: number
    newTenants: number
  }>
  planDistribution: Array<{
    planName: string
    count: number
  }>
}

const dateRangeSchema = z
  .object({
    rangeDays: z.number().int().min(7).max(365).default(30),
  })
  .optional()

function normalizeMonthlyAmount(unitAmount: number, intervalCode: string): number {
  if (intervalCode === 'annual') return unitAmount / 12
  if (intervalCode === 'quarterly') return unitAmount / 3
  if (intervalCode === 'free' || intervalCode === 'trial') return 0
  return unitAmount
}

export async function getDashboardMetricsHandler(
  ctx: StaffActionContext,
  rawRange?: unknown,
): Promise<DashboardMetricsDTO> {
  requireStaffPermission(ctx, PERMISSIONS.DASHBOARD_VIEW)
  return computeDashboardMetrics(rawRange)
}

async function computeDashboardMetrics(rawRange?: unknown): Promise<DashboardMetricsDTO> {
  const parsed = dateRangeSchema.safeParse(rawRange)
  const rangeDays = parsed.success ? (parsed.data?.rangeDays ?? 30) : 30
  const now = new Date()
  const rangeStart = subDays(now, rangeDays)
  const next14Days = addDays(now, 14)

  const admin = createSupabaseAdminClient()

  const [subsRes, tenantsRes, regsRes, invRes, payRes, usageAggRes, ticketsRes] = await Promise.all(
    [
      admin
        .from('subscriptions')
        .select(
          'id, tenant_id, billing_interval_code, status, trial_end_at, cancelled_at, tenants(company_name), plans(name), subscription_items(unit_amount, quantity, is_active)',
        )
        .limit(5000),
      admin
        .from('tenants')
        .select('id, status, created_at, deleted_at')
        .is('deleted_at', null)
        .limit(5000),
      admin
        .from('tenant_registration_requests')
        .select('id, status')
        .in('status', ['pending', 'under_review'])
        .limit(5000),
      admin
        .from('invoices')
        .select('id, status, amount_due, total_amount, created_at')
        .neq('status', 'void')
        .limit(5000),
      admin
        .from('payments')
        .select('id, status, amount, received_at, created_at')
        .gte('created_at', rangeStart.toISOString())
        .limit(5000),
      admin
        .from('usage_aggregations')
        .select('overage_amount, period_start')
        .gte('period_start', rangeStart.toISOString())
        .limit(5000),
      admin.from('support_tickets').select('id, status, sla_breached').limit(5000),
    ],
  )

  if (subsRes.error) {
    throw new AppError(`Failed computing dashboard analytics: ${subsRes.error.message}`, {
      statusCode: 500,
      code: 'ANALYTICS_QUERY_FAILED',
    })
  }

  let mrr = 0
  let activeSubscriptions = 0
  let trialSubscriptions = 0
  let pastDueSubscriptions = 0
  let cancelledSubscriptionsInRange = 0
  const expiringTrials: DashboardMetricsDTO['expiringTrials'] = []
  const planMap = new Map<string, number>()

  for (const s of subsRes.data ?? []) {
    const planRel = Array.isArray(s.plans) ? s.plans[0] : s.plans
    const tenantRel = Array.isArray(s.tenants) ? s.tenants[0] : s.tenants
    const planName = planRel?.name ?? 'Plan'
    const items = Array.isArray(s.subscription_items) ? s.subscription_items : []

    if (s.status === 'active') activeSubscriptions += 1
    if (s.status === 'trialing') {
      trialSubscriptions += 1
      if (s.trial_end_at) {
        const tEnd = new Date(s.trial_end_at)
        if (tEnd >= now && tEnd <= next14Days) {
          expiringTrials.push({
            subscriptionId: s.id,
            tenantId: s.tenant_id,
            companyName: tenantRel?.company_name ?? '',
            planName,
            trialEndAt: s.trial_end_at,
          })
        }
      }
    }
    if (s.status === 'past_due') pastDueSubscriptions += 1
    if (s.status === 'cancelled' && s.cancelled_at && new Date(s.cancelled_at) >= rangeStart) {
      cancelledSubscriptionsInRange += 1
    }

    if (s.status === 'active' || s.status === 'trialing' || s.status === 'past_due') {
      planMap.set(planName, (planMap.get(planName) ?? 0) + 1)
    }

    if (s.status === 'active' || s.status === 'past_due') {
      const subTotal = items
        .filter((i) => i.is_active)
        .reduce((acc, i) => acc + Number(i.unit_amount) * Number(i.quantity), 0)
      mrr += normalizeMonthlyAmount(subTotal, s.billing_interval_code)
    }
  }

  mrr = round4(mrr)
  const arr = round4(mrr * 12)
  const totalDenominator =
    activeSubscriptions + pastDueSubscriptions + cancelledSubscriptionsInRange
  const churnRatePercent =
    totalDenominator > 0
      ? Number(((cancelledSubscriptionsInRange / totalDenominator) * 100).toFixed(2))
      : 0

  const tenants = tenantsRes.data ?? []
  const newTenantsInRange = tenants.filter((t) => new Date(t.created_at) >= rangeStart).length

  let outstandingInvoicesAmount = 0
  let overdueInvoicesCount = 0
  for (const inv of invRes.data ?? []) {
    if (inv.status === 'open' || inv.status === 'partially_paid' || inv.status === 'overdue') {
      outstandingInvoicesAmount += Number(inv.amount_due)
    }
    if (inv.status === 'overdue') overdueInvoicesCount += 1
  }

  let collectedRevenueInRange = 0
  let failedPaymentsCount = 0
  const bucketMap = new Map<string, { revenue: number; usageRevenue: number; newTenants: number }>()

  // Initialize daily trend buckets for the last 7 points across range
  const stepDays = rangeDays <= 14 ? 1 : Math.max(1, Math.floor(rangeDays / 10))
  for (let d = rangeDays; d >= 0; d -= stepDays) {
    const label = format(subDays(now, d), 'MMM dd')
    bucketMap.set(label, { revenue: 0, usageRevenue: 0, newTenants: 0 })
  }

  for (const pay of payRes.data ?? []) {
    if (pay.status === 'failed') failedPaymentsCount += 1
    if (pay.status === 'succeeded' || pay.status === 'partially_refunded') {
      const ts = new Date(pay.received_at ?? pay.created_at)
      if (ts >= rangeStart) {
        collectedRevenueInRange += Number(pay.amount)
        const key = format(ts, 'MMM dd')
        const existing = bucketMap.get(key)
        if (existing) existing.revenue = round4(existing.revenue + Number(pay.amount))
      }
    }
  }

  let usageRevenueInRange = 0
  for (const agg of usageAggRes.data ?? []) {
    const ts = new Date(agg.period_start)
    if (ts >= rangeStart || agg.overage_amount > 0) {
      usageRevenueInRange += Number(agg.overage_amount)
      const key = format(ts, 'MMM dd')
      const existing = bucketMap.get(key)
      if (existing)
        existing.usageRevenue = round4(existing.usageRevenue + Number(agg.overage_amount))
    }
  }

  for (const t of tenants) {
    const ts = new Date(t.created_at)
    if (ts >= rangeStart) {
      const key = format(ts, 'MMM dd')
      const existing = bucketMap.get(key)
      if (existing) existing.newTenants += 1
    }
  }

  const tickets = ticketsRes.data ?? []
  const openTicketsCount = tickets.filter(
    (tk) => tk.status !== 'resolved' && tk.status !== 'closed',
  ).length
  const slaBreachedTicketsCount = tickets.filter((tk) => tk.sla_breached).length

  return {
    rangeDays,
    mrr,
    arr,
    activeSubscriptions,
    trialSubscriptions,
    pastDueSubscriptions,
    cancelledSubscriptionsInRange,
    churnRatePercent,
    totalTenants: tenants.length,
    newTenantsInRange,
    pendingRegistrationsCount: (regsRes.data ?? []).length,
    openTicketsCount,
    slaBreachedTicketsCount,
    outstandingInvoicesAmount: round4(outstandingInvoicesAmount),
    overdueInvoicesCount,
    collectedRevenueInRange: round4(collectedRevenueInRange),
    failedPaymentsCount,
    usageRevenueInRange: round4(usageRevenueInRange),
    expiringTrials: expiringTrials.slice(0, 10),
    revenueTrend: Array.from(bucketMap.entries()).map(([date, val]) => ({
      date,
      ...val,
    })),
    planDistribution: Array.from(planMap.entries()).map(([planName, count]) => ({
      planName,
      count,
    })),
  }
}

export async function getAnalyticsReportHandler(ctx: StaffActionContext, rawRange?: unknown) {
  requireStaffPermission(ctx, PERMISSIONS.REPORTS_VIEW)
  return computeDashboardMetrics(rawRange)
}
