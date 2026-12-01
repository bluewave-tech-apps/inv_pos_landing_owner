import { createFileRoute, Link } from '@tanstack/react-router'
import type { ColumnDef } from '@tanstack/react-table'
import { ArrowLeft } from 'lucide-react'
import { DataTable } from '@/components/blocks/data-table'
import { Badge } from '@/components/ui/badge'
import { formatDateTime } from '@/lib/format'
import { listUsageTransactions } from '@/server/functions/usage'
import type { UsageTransactionDTO } from '@/server/functions/usage.server'

export const Route = createFileRoute('/_admin/admin/usage/transactions')({
  loader: () => listUsageTransactions(),
  head: () => ({
    meta: [{ title: 'Usage Transactions Ledger | BlueWave Control Plane' }],
  }),
  component: AdminUsageTransactionsPage,
})

function AdminUsageTransactionsPage() {
  const data = Route.useLoaderData()

  const columns: ColumnDef<UsageTransactionDTO>[] = [
    {
      accessorKey: 'companyName',
      header: 'Tenant',
      cell: ({ row }) => (
        <div>
          <p className="text-sm font-medium">{row.original.companyName}</p>
          <p className="font-mono text-xs text-muted-foreground">{row.original.tenantCode}</p>
        </div>
      ),
    },
    {
      accessorKey: 'metricName',
      header: 'Metric',
      cell: ({ row }) => <span className="font-mono text-xs">{row.original.metricCode}</span>,
    },
    {
      accessorKey: 'transactionType',
      header: 'Type',
      cell: ({ row }) => (
        <Badge variant="outline" className="font-mono text-xs">
          {row.original.transactionType}
        </Badge>
      ),
    },
    {
      accessorKey: 'unitsDelta',
      header: 'Units Delta',
      cell: ({ row }) => (
        <span className="font-mono text-xs font-medium tabular-nums">
          {row.original.unitsDelta > 0 ? `+${row.original.unitsDelta}` : row.original.unitsDelta}
        </span>
      ),
    },
    {
      accessorKey: 'createdAt',
      header: 'Timestamp',
      cell: ({ row }) => (
        <span className="text-xs text-muted-foreground tabular-nums">
          {formatDateTime(row.original.createdAt)}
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
          <ArrowLeft className="me-1 size-3.5" aria-hidden="true" />
          Back to Usage Overview
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">Usage Transactions Ledger</h1>
        <p className="text-sm text-muted-foreground">
          Append-only ledger of included grants, prepaid package grants, metered consumption, and overages.
        </p>
      </div>

      <DataTable
        columns={columns}
        data={data.items}
        searchKey="companyName"
        searchPlaceholder="Search transactions by tenant..."
        emptyTitle="No usage transactions yet"
        emptyDescription="Transactions appear automatically when usage events or package grants occur."
      />
    </div>
  )
}
