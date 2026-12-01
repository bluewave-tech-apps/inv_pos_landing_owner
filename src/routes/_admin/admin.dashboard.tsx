import { useState } from 'react'
import { createFileRoute, Link, useRouter } from '@tanstack/react-router'
import { Activity, AlertTriangle, Building2, CreditCard, DollarSign, TrendingUp } from 'lucide-react'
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
import { formatCurrency, formatDate } from '@/lib/format'
import { getDashboardMetrics } from '@/server/functions/analytics'

export const Route = createFileRoute('/_admin/admin/dashboard')({
  loader: () => getDashboardMetrics({ data: { rangeDays: 30 } }),
  head: () => ({
    meta: [{ title: 'Executive Dashboard | BlueWave Control Plane' }],
  }),
  component: AdminExecutiveDashboardPage,
})

function AdminExecutiveDashboardPage() {
  const initialData = Route.useLoaderData()
  const router = useRouter()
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
          <h1 className="text-2xl font-semibold tracking-tight">Executive Control Tower</h1>
          <p className="text-sm text-muted-foreground">
            Real-time SaaS recurring revenue, tenant growth, usage overages, and operational SLA telemetry.
          </p>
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
              {days}d
            </Button>
          ))}
          <Button size="sm" variant="outline" onClick={() => router.navigate({ to: '/admin/reports' })}>
            Full Reports
          </Button>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          title="Monthly Recurring Revenue"
          value={formatCurrency(metrics.mrr, 'USD')}
          subtitle={`ARR ${formatCurrency(metrics.arr, 'USD')}`}
          icon={<DollarSign className="size-4" aria-hidden="true" />}
        />
        <StatCard
          title="Active Subscriptions"
          value={metrics.activeSubscriptions}
          subtitle={`${metrics.trialSubscriptions} trialing · ${metrics.pastDueSubscriptions} past due`}
          icon={<CreditCard className="size-4" aria-hidden="true" />}
        />
        <StatCard
          title="Total Organizations"
          value={metrics.totalTenants}
          subtitle={`+${metrics.newTenantsInRange} in last ${metrics.rangeDays}d · Churn ${metrics.churnRatePercent}%`}
          icon={<Building2 className="size-4" aria-hidden="true" />}
        />
        <StatCard
          title="Usage Overage Revenue"
          value={formatCurrency(metrics.usageRevenueInRange, 'USD')}
          subtitle={`Collected ${formatCurrency(metrics.collectedRevenueInRange, 'USD')}`}
          icon={<TrendingUp className="size-4" aria-hidden="true" />}
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard
          title="Pending Registrations"
          value={metrics.pendingRegistrationsCount}
          subtitle="Awaiting sys_admin approval"
          icon={<Activity className="size-4" aria-hidden="true" />}
        />
        <StatCard
          title="Outstanding Invoices"
          value={formatCurrency(metrics.outstandingInvoicesAmount, 'USD')}
          subtitle={`${metrics.overdueInvoicesCount} overdue · ${metrics.failedPaymentsCount} failed payments`}
          icon={<AlertTriangle className="size-4" aria-hidden="true" />}
        />
        <StatCard
          title="Open Support Tickets"
          value={metrics.openTicketsCount}
          subtitle={`${metrics.slaBreachedTicketsCount} SLA breached`}
          icon={<AlertTriangle className="size-4" aria-hidden="true" />}
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-lg border border-border bg-card p-5">
          <h2 className="mb-4 text-sm font-semibold">Revenue &amp; Usage Trend ({rangeDays}d)</h2>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={metrics.revenueTrend}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip />
                <Area type="monotone" dataKey="revenue" stroke="#2563eb" fill="#2563eb" fillOpacity={0.18} />
                <Area type="monotone" dataKey="usageRevenue" stroke="#0891b2" fill="#0891b2" fillOpacity={0.18} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-lg border border-border bg-card p-5">
          <h2 className="mb-4 text-sm font-semibold">Active Plan Distribution</h2>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={metrics.planDistribution}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                <XAxis dataKey="planName" tick={{ fontSize: 11 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                <Tooltip />
                <Bar dataKey="count" fill="#2563eb" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      <div className="rounded-lg border border-border bg-card p-5">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-semibold">Trials Expiring Within 14 Days</h2>
          <Link to="/admin/subscriptions" className="text-xs font-medium text-primary hover:underline">
            View all subscriptions
          </Link>
        </div>
        {metrics.expiringTrials.length === 0 ? (
          <p className="text-xs text-muted-foreground">No active trials expiring in the next 14 days.</p>
        ) : (
          <div className="divide-y divide-border text-xs">
            {metrics.expiringTrials.map((tr) => (
              <div key={tr.subscriptionId} className="flex items-center justify-between py-2">
                <div>
                  <span className="font-medium">{tr.companyName}</span> &middot; {tr.planName}
                </div>
                <span className="font-mono text-muted-foreground tabular-nums">
                  Ends {formatDate(tr.trialEndAt)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
