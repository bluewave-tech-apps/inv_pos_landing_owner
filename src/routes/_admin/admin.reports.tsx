import { createFileRoute } from '@tanstack/react-router'
import { BarChart3 } from 'lucide-react'
import { formatCurrency } from '@/lib/format'
import { getAnalyticsReport } from '@/server/functions/analytics'

export const Route = createFileRoute('/_admin/admin/reports')({
  loader: () => getAnalyticsReport({ data: { rangeDays: 90 } }),
  head: () => ({
    meta: [{ title: 'SaaS Financial & Operations Reports | BlueWave Control Plane' }],
  }),
  component: AdminReportsPage,
})

function AdminReportsPage() {
  const r = Route.useLoaderData()

  return (
    <div className="space-y-6 text-start">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight">
          <BarChart3 className="size-5 text-primary" aria-hidden="true" />
          Executive Financial &amp; Operations Report (90-Day Window)
        </h1>
        <p className="text-sm text-muted-foreground">
          Consolidated subscription, collections, usage revenue, and support SLA performance snapshot.
        </p>
      </div>

      <div className="grid gap-4 rounded-lg border border-border bg-card p-6 sm:grid-cols-2 lg:grid-cols-3 text-sm">
        <div>
          <p className="text-xs text-muted-foreground">Annualized Run Rate (ARR)</p>
          <p className="mt-1 font-mono text-xl font-semibold tabular-nums">
            {formatCurrency(r.arr, 'USD')}
          </p>
        </div>
        <div>
          <p className="text-xs text-muted-foreground">Monthly Recurring Revenue (MRR)</p>
          <p className="mt-1 font-mono text-xl font-semibold tabular-nums">
            {formatCurrency(r.mrr, 'USD')}
          </p>
        </div>
        <div>
          <p className="text-xs text-muted-foreground">90-Day Collected Cash</p>
          <p className="mt-1 font-mono text-xl font-semibold tabular-nums">
            {formatCurrency(r.collectedRevenueInRange, 'USD')}
          </p>
        </div>
        <div>
          <p className="text-xs text-muted-foreground">Open Receivables</p>
          <p className="mt-1 font-mono text-xl font-semibold tabular-nums">
            {formatCurrency(r.outstandingInvoicesAmount, 'USD')}
          </p>
        </div>
        <div>
          <p className="text-xs text-muted-foreground">Subscription Churn Rate</p>
          <p className="mt-1 font-mono text-xl font-semibold tabular-nums">{r.churnRatePercent}%</p>
        </div>
        <div>
          <p className="text-xs text-muted-foreground">SLA Breaches / Open Tickets</p>
          <p className="mt-1 font-mono text-xl font-semibold tabular-nums">
            {r.slaBreachedTicketsCount} / {r.openTicketsCount}
          </p>
        </div>
      </div>
    </div>
  )
}
