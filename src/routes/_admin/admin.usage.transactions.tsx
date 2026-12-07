import { createFileRoute, Link } from '@tanstack/react-router'
import type { ColumnDef } from '@tanstack/react-table'
import { ArrowLeft } from 'lucide-react'
import { DataTable } from '@/components/blocks/data-table'
import { Badge } from '@/components/ui/badge'
import { DEFAULT_LOCALE, translate, useI18n } from '@/i18n'
import { formatDateTime } from '@/lib/format'
import { listUsageTransactions } from '@/server/functions/usage'
import type { UsageTransactionDTO } from '@/server/functions/usage.server'

export const Route = createFileRoute('/_admin/admin/usage/transactions')({
  loader: async ({ context }) => {
    const res = await listUsageTransactions()
    return { ...res, locale: context.locale }
  },
  head: ({ loaderData }) => ({
    meta: [
      {
        title: translate(
          loaderData?.locale ?? DEFAULT_LOCALE,
          'admin.usage.transactions.metaTitle',
        ),
      },
    ],
  }),
  component: AdminUsageTransactionsPage,
})

function AdminUsageTransactionsPage() {
  const data = Route.useLoaderData()
  const { locale, t } = useI18n()

  const columns: ColumnDef<UsageTransactionDTO>[] = [
    {
      accessorKey: 'companyName',
      header: t('admin.usage.transactions.colTenant'),
      cell: ({ row }) => (
        <div>
          <p className="text-sm font-medium">{row.original.companyName}</p>
          <p className="font-mono text-xs text-muted-foreground">{row.original.tenantCode}</p>
        </div>
      ),
    },
    {
      accessorKey: 'metricName',
      header: t('admin.usage.transactions.colMetric'),
      cell: ({ row }) => <span className="font-mono text-xs">{row.original.metricCode}</span>,
    },
    {
      accessorKey: 'transactionType',
      header: t('admin.usage.transactions.colType'),
      cell: ({ row }) => (
        <Badge variant="outline" className="font-mono text-xs">
          {row.original.transactionType}
        </Badge>
      ),
    },
    {
      accessorKey: 'unitsDelta',
      header: t('admin.usage.transactions.colUnitsDelta'),
      cell: ({ row }) => (
        <span dir="ltr" className="font-mono text-xs font-medium tabular-nums">
          {row.original.unitsDelta > 0 ? `+${row.original.unitsDelta}` : row.original.unitsDelta}
        </span>
      ),
    },
    {
      accessorKey: 'createdAt',
      header: t('admin.usage.transactions.colTimestamp'),
      cell: ({ row }) => (
        <span className="text-xs text-muted-foreground tabular-nums">
          {formatDateTime(row.original.createdAt, locale)}
        </span>
      ),
    },
  ]

  return (
    <div className="space-y-6 text-start">
      <div className="space-y-1">
        <Link
          to="/admin/usage"
          className="inline-flex items-center text-xs font-medium text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="me-1 size-3.5 rtl:rotate-180" aria-hidden="true" />
          {t('admin.usage.transactions.backToOverview')}
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">
          {t('admin.usage.transactions.title')}
        </h1>
        <p className="text-sm text-muted-foreground">{t('admin.usage.transactions.subtitle')}</p>
      </div>

      <DataTable
        columns={columns}
        data={data.items}
        searchKey="companyName"
        searchPlaceholder={t('admin.usage.transactions.searchPlaceholder')}
        emptyTitle={t('admin.usage.transactions.emptyTitle')}
        emptyDescription={t('admin.usage.transactions.emptyDescription')}
      />
    </div>
  )
}
