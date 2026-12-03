import { createFileRoute } from '@tanstack/react-router'
import { BarChart3 } from 'lucide-react'
import { DEFAULT_LOCALE, translate, useI18n } from '@/i18n'
import { formatCurrency } from '@/lib/format'
import { getAnalyticsReport } from '@/server/functions/analytics'

export const Route = createFileRoute('/_admin/admin/reports')({
  loader: async ({ context }) => {
    const res = await getAnalyticsReport({ data: { rangeDays: 90 } })
    return { ...res, locale: context.locale }
  },
  head: ({ loaderData }) => ({
    meta: [{ title: translate(loaderData?.locale ?? DEFAULT_LOCALE, 'admin.reports.metaTitle') }],
  }),
  component: AdminReportsPage,
})

function AdminReportsPage() {
  const r = Route.useLoaderData()
  const { locale, t } = useI18n()

  return (
    <div className="space-y-6 text-start">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight">
          <BarChart3 className="size-5 text-primary" aria-hidden="true" />
          {t('admin.reports.title')}
        </h1>
        <p className="text-sm text-muted-foreground">{t('admin.reports.subtitle')}</p>
      </div>

      <div className="grid gap-4 rounded-lg border border-border bg-card p-6 text-sm sm:grid-cols-2 lg:grid-cols-3">
        <div>
          <p className="text-xs text-muted-foreground">{t('admin.reports.arr')}</p>
          <p className="mt-1 font-mono text-xl font-semibold tabular-nums">
            {formatCurrency(r.arr, 'USD', locale)}
          </p>
        </div>
        <div>
          <p className="text-xs text-muted-foreground">{t('admin.reports.mrr')}</p>
          <p className="mt-1 font-mono text-xl font-semibold tabular-nums">
            {formatCurrency(r.mrr, 'USD', locale)}
          </p>
        </div>
        <div>
          <p className="text-xs text-muted-foreground">{t('admin.reports.collectedCash')}</p>
          <p className="mt-1 font-mono text-xl font-semibold tabular-nums">
            {formatCurrency(r.collectedRevenueInRange, 'USD', locale)}
          </p>
        </div>
        <div>
          <p className="text-xs text-muted-foreground">{t('admin.reports.openReceivables')}</p>
          <p className="mt-1 font-mono text-xl font-semibold tabular-nums">
            {formatCurrency(r.outstandingInvoicesAmount, 'USD', locale)}
          </p>
        </div>
        <div>
          <p className="text-xs text-muted-foreground">{t('admin.reports.churnRate')}</p>
          <p className="mt-1 font-mono text-xl font-semibold tabular-nums">{r.churnRatePercent}%</p>
        </div>
        <div>
          <p className="text-xs text-muted-foreground">{t('admin.reports.slaBreaches')}</p>
          <p className="mt-1 font-mono text-xl font-semibold tabular-nums">
            {r.slaBreachedTicketsCount} / {r.openTicketsCount}
          </p>
        </div>
      </div>
    </div>
  )
}
