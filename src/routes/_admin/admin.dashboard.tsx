import { createFileRoute, Link, useRouter } from '@tanstack/react-router'
import {
  Activity,
  AlertTriangle,
  Building2,
  CreditCard,
  DollarSign,
  TrendingUp,
} from 'lucide-react'
import { useState } from 'react'
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { StatCard } from '@/components/blocks/stat-card'
import { Button } from '@/components/ui/button'
import { DEFAULT_LOCALE, translate, useI18n } from '@/i18n'
import { formatCurrency, formatDate, formatNumber } from '@/lib/format'
import { getDashboardMetrics } from '@/server/functions/analytics'

export const Route = createFileRoute('/_admin/admin/dashboard')({
  loader: async ({ context }) => {
    const metrics = await getDashboardMetrics({ data: { rangeDays: 30 } })
    return { metrics, locale: context.locale }
  },
  head: ({ loaderData }) => ({
    meta: [{ title: translate(loaderData?.locale ?? DEFAULT_LOCALE, 'admin.dashboard.metaTitle') }],
  }),
  component: AdminExecutiveDashboardPage,
})

function AdminExecutiveDashboardPage() {
  const { metrics: initialData } = Route.useLoaderData()
  const router = useRouter()
  const { locale, t } = useI18n()
  const [rangeDays, setRangeDays] = useState(initialData.rangeDays)
  const [metrics, setMetrics] = useState(initialData)
  const [loading, setLoading] = useState(false)

  async function handleRangeChange(days: number) {
    setRangeDays(days)
    setLoading(true)
    try {
      const fresh = await getDashboardMetrics({ data: { rangeDays: days } })
      setMetrics(fresh)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="space-y-6 text-start">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{t('admin.dashboard.title')}</h1>
          <p className="text-sm text-muted-foreground">{t('admin.dashboard.subtitle')}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {[7, 30, 90, 365].map((days) => (
            <Button
              key={days}
              size="sm"
              variant={rangeDays === days ? 'default' : 'outline'}
              disabled={loading}
              onClick={() => handleRangeChange(days)}
            >
              {t('admin.dashboard.rangeDays', { days })}
            </Button>
          ))}
          <Button
            size="sm"
            variant="outline"
            onClick={() => router.navigate({ to: '/admin/reports' })}
          >
            {t('admin.dashboard.fullReports')}
          </Button>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          title={t('admin.dashboard.mrrTitle')}
          value={formatCurrency(metrics.mrr, 'USD', locale)}
          subtitle={t('admin.dashboard.mrrSubtitle', {
            arr: formatCurrency(metrics.arr, 'USD', locale),
          })}
          icon={<DollarSign className="size-4" aria-hidden="true" />}
        />
        <StatCard
          title={t('admin.dashboard.activeSubsTitle')}
          value={formatNumber(metrics.activeSubscriptions, locale)}
          subtitle={t('admin.dashboard.activeSubsSubtitle', {
            trialing: formatNumber(metrics.trialSubscriptions, locale),
            pastDue: formatNumber(metrics.pastDueSubscriptions, locale),
          })}
          icon={<CreditCard className="size-4" aria-hidden="true" />}
        />
        <StatCard
          title={t('admin.dashboard.totalOrgsTitle')}
          value={formatNumber(metrics.totalTenants, locale)}
          subtitle={t('admin.dashboard.totalOrgsSubtitle', {
            newCount: formatNumber(metrics.newTenantsInRange, locale),
            days: metrics.rangeDays,
            churn: metrics.churnRatePercent,
          })}
          icon={<Building2 className="size-4" aria-hidden="true" />}
        />
        <StatCard
          title={t('admin.dashboard.usageRevenueTitle')}
          value={formatCurrency(metrics.usageRevenueInRange, 'USD', locale)}
          subtitle={t('admin.dashboard.usageRevenueSubtitle', {
            collected: formatCurrency(metrics.collectedRevenueInRange, 'USD', locale),
          })}
          icon={<TrendingUp className="size-4" aria-hidden="true" />}
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard
          title={t('admin.dashboard.pendingRegsTitle')}
          value={formatNumber(metrics.pendingRegistrationsCount, locale)}
          subtitle={t('admin.dashboard.pendingRegsSubtitle')}
          icon={<Activity className="size-4" aria-hidden="true" />}
        />
        <StatCard
          title={t('admin.dashboard.outstandingInvoicesTitle')}
          value={formatCurrency(metrics.outstandingInvoicesAmount, 'USD', locale)}
          subtitle={t('admin.dashboard.outstandingInvoicesSubtitle', {
            overdue: formatNumber(metrics.overdueInvoicesCount, locale),
            failed: formatNumber(metrics.failedPaymentsCount, locale),
          })}
          icon={<AlertTriangle className="size-4" aria-hidden="true" />}
        />
        <StatCard
          title={t('admin.dashboard.openTicketsTitle')}
          value={formatNumber(metrics.openTicketsCount, locale)}
          subtitle={t('admin.dashboard.openTicketsSubtitle', {
            breached: formatNumber(metrics.slaBreachedTicketsCount, locale),
          })}
          icon={<AlertTriangle className="size-4" aria-hidden="true" />}
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-lg border border-border bg-card p-5">
          <h2 className="mb-4 text-sm font-semibold">
            {t('admin.dashboard.revenueTrendTitle', { days: rangeDays })}
          </h2>
          <div className="h-64 w-full" dir="ltr">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={metrics.revenueTrend}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip />
                <Area
                  type="monotone"
                  dataKey="revenue"
                  name={t('admin.dashboard.chartRevenue')}
                  stroke="#2563eb"
                  fill="#2563eb"
                  fillOpacity={0.18}
                />
                <Area
                  type="monotone"
                  dataKey="usageRevenue"
                  name={t('admin.dashboard.chartUsageRevenue')}
                  stroke="#0891b2"
                  fill="#0891b2"
                  fillOpacity={0.18}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-lg border border-border bg-card p-5">
          <h2 className="mb-4 text-sm font-semibold">{t('admin.dashboard.planDistTitle')}</h2>
          <div className="h-64 w-full" dir="ltr">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={metrics.planDistribution}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                <XAxis dataKey="planName" tick={{ fontSize: 11 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                <Tooltip />
                <Bar
                  dataKey="count"
                  name={t('admin.dashboard.chartTenants')}
                  fill="#2563eb"
                  radius={[4, 4, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      <div className="rounded-lg border border-border bg-card p-5">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-semibold">{t('admin.dashboard.expiringTrialsTitle')}</h2>
          <Link
            to="/admin/subscriptions"
            className="text-xs font-medium text-primary hover:underline"
          >
            {t('admin.dashboard.viewAllSubs')}
          </Link>
        </div>
        {metrics.expiringTrials.length === 0 ? (
          <p className="text-xs text-muted-foreground">{t('admin.dashboard.noExpiringTrials')}</p>
        ) : (
          <div className="divide-y divide-border text-xs">
            {metrics.expiringTrials.map((tr) => (
              <div key={tr.subscriptionId} className="flex items-center justify-between py-2">
                <div>
                  <span className="font-medium">{tr.companyName}</span> &middot; {tr.planName}
                </div>
                <span className="font-mono text-muted-foreground tabular-nums">
                  {t('admin.dashboard.endsOn', {
                    date: formatDate(tr.trialEndAt, undefined, locale),
                  })}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
