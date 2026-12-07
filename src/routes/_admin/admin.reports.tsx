import { createFileRoute } from '@tanstack/react-router'
import { AlertTriangle, BarChart3, CreditCard, DollarSign, TrendingUp } from 'lucide-react'
import { StatCard } from '@/components/blocks/stat-card'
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
      <div className="space-y-1">
        <p className="mono-eyebrow text-primary">{t('admin.shell.groups.overview')}</p>
        <h1 className="display-heading flex items-center gap-2 text-2xl font-semibold sm:text-3xl">
          <BarChart3 className="size-6 text-primary" aria-hidden="true" />
          <span>{t('admin.reports.title')}</span>
        </h1>
        <p className="text-sm text-muted-foreground">{t('admin.reports.subtitle')}</p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <StatCard
          accent="coral"
          title={t('admin.reports.arr')}
          value={formatCurrency(r.arr, 'USD', locale)}
          icon={<DollarSign className="size-4" aria-hidden="true" />}
        />
        <StatCard
          accent="violet"
          title={t('admin.reports.mrr')}
          value={formatCurrency(r.mrr, 'USD', locale)}
          icon={<TrendingUp className="size-4" aria-hidden="true" />}
        />
        <StatCard
          accent="success"
          title={t('admin.reports.collectedCash')}
          value={formatCurrency(r.collectedRevenueInRange, 'USD', locale)}
          icon={<CreditCard className="size-4" aria-hidden="true" />}
        />
        <StatCard
          accent="warning"
          title={t('admin.reports.openReceivables')}
          value={formatCurrency(r.outstandingInvoicesAmount, 'USD', locale)}
          icon={<AlertTriangle className="size-4" aria-hidden="true" />}
        />
        <StatCard
          accent="info"
          title={t('admin.reports.churnRate')}
          value={`${r.churnRatePercent}%`}
        />
        <StatCard
          accent="destructive"
          title={t('admin.reports.slaBreaches')}
          value={`${r.slaBreachedTicketsCount} / ${r.openTicketsCount}`}
        />
      </div>
    </div>
  )
}
