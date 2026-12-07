import { createFileRoute, Link } from '@tanstack/react-router'
import type { ColumnDef } from '@tanstack/react-table'
import { ExternalLink, FileDown, Plus } from 'lucide-react'
import { useState } from 'react'
import { useStaffPermission } from '@/components/blocks/admin-shell'
import { DataTable } from '@/components/blocks/data-table'
import { StatusBadge } from '@/components/blocks/status-badge'
import { Button } from '@/components/ui/button'
import { GenerateInvoiceDialog } from '@/features/billing/generate-invoice-dialog'
import { DEFAULT_LOCALE, translate, useI18n } from '@/i18n'
import { formatCurrency, formatDate } from '@/lib/format'
import { PERMISSIONS } from '@/lib/permissions'
import { listInvoices } from '@/server/functions/invoices'
import type { AdminInvoiceListItem } from '@/server/functions/invoices.server'

export const Route = createFileRoute('/_admin/admin/invoices/')({
  loader: async ({ context }) => {
    const res = await listInvoices()
    return { ...res, locale: context.locale }
  },
  head: ({ loaderData }) => ({
    meta: [{ title: translate(loaderData?.locale ?? DEFAULT_LOCALE, 'admin.invoices.metaTitle') }],
  }),
  component: AdminInvoicesPage,
})

function AdminInvoicesPage() {
  const data = Route.useLoaderData()
  const { locale, t } = useI18n()
  const canCreate = useStaffPermission(PERMISSIONS.INVOICES_CREATE)
  const [open, setOpen] = useState(false)

  const columns: ColumnDef<AdminInvoiceListItem>[] = [
    {
      accessorKey: 'invoiceNumber',
      header: t('admin.invoices.colNumber'),
      cell: ({ row }) => (
        <span className="font-mono text-xs font-semibold">
          {row.original.invoiceNumber ?? t('common.units.draft')}
        </span>
      ),
    },
    {
      accessorKey: 'companyName',
      header: t('admin.invoices.colTenant'),
      cell: ({ row }) => (
        <div>
          <p className="text-sm font-medium">{row.original.companyName}</p>
          <p className="font-mono text-xs text-muted-foreground">{row.original.tenantCode}</p>
        </div>
      ),
    },
    {
      accessorKey: 'status',
      header: t('admin.invoices.colStatus'),
      cell: ({ row }) => <StatusBadge status={row.original.status} />,
    },
    {
      accessorKey: 'totalAmount',
      header: t('admin.invoices.colTotal'),
      cell: ({ row }) => (
        <span className="font-mono text-xs tabular-nums">
          {formatCurrency(row.original.totalAmount, row.original.currencyCode, locale)}
        </span>
      ),
    },
    {
      accessorKey: 'amountDue',
      header: t('admin.invoices.colBalanceDue'),
      cell: ({ row }) => (
        <span className="font-mono text-xs tabular-nums">
          {formatCurrency(row.original.amountDue, row.original.currencyCode, locale)}
        </span>
      ),
    },
    {
      accessorKey: 'createdAt',
      header: t('admin.invoices.colIssued'),
      cell: ({ row }) => (
        <span className="text-xs text-muted-foreground tabular-nums">
          {formatDate(row.original.issuedAt ?? row.original.createdAt, undefined, locale)}
        </span>
      ),
    },
    {
      id: 'actions',
      header: t('admin.invoices.colActions'),
      cell: ({ row }) => (
        <div className="flex items-center gap-1.5">
          <a
            href={`/api/invoices/${row.original.id}/pdf?lang=${locale}${row.original.finalizedAt ? '' : '&preview=true'}`}
            target="_blank"
            rel="noreferrer"
            className="inline-flex h-7 items-center rounded-md border border-border px-2 text-xs font-medium hover:bg-muted"
          >
            <FileDown className="me-1 size-3" aria-hidden="true" />
            {t('admin.tenants.billingView.pdf')}
          </a>
          <Button asChild size="sm" variant="outline">
            <Link to="/admin/invoices/$invoiceId" params={{ invoiceId: row.original.id }}>
              {t('common.actions.open')}{' '}
              <ExternalLink className="ms-1 size-3 rtl:-scale-x-100" aria-hidden="true" />
            </Link>
          </Button>
        </div>
      ),
    },
  ]

  return (
    <div className="space-y-6 text-start">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{t('admin.invoices.title')}</h1>
          <p className="text-sm text-muted-foreground">{t('admin.invoices.subtitle')}</p>
        </div>
        {canCreate ? (
          <Button size="sm" onClick={() => setOpen(true)}>
            <Plus className="me-1.5 size-4" aria-hidden="true" />
            {t('admin.invoices.createDraftBtn')}
          </Button>
        ) : null}
      </div>

      <DataTable
        columns={columns}
        data={data.items}
        searchKey="companyName"
        searchPlaceholder={t('admin.invoices.searchPlaceholder')}
        emptyTitle={t('admin.invoices.emptyTitle')}
        emptyDescription={t('admin.invoices.emptyDescription')}
      />

      <GenerateInvoiceDialog
        open={open}
        onOpenChange={setOpen}
        tenants={data.tenants}
        taxRates={data.taxRates}
        coupons={data.coupons}
      />
    </div>
  )
}
