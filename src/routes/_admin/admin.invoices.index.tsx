import { createFileRoute, Link, useRouter } from '@tanstack/react-router'
import type { ColumnDef } from '@tanstack/react-table'
import { ExternalLink, FileDown, Plus, Receipt } from 'lucide-react'
import { useId, useState } from 'react'
import { toast } from 'sonner'
import { useStaffPermission } from '@/components/blocks/admin-shell'
import { DataTable } from '@/components/blocks/data-table'
import { StatusBadge } from '@/components/blocks/status-badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { DEFAULT_LOCALE, translate, useI18n } from '@/i18n'
import { formatCurrency, formatDate } from '@/lib/format'
import { PERMISSIONS } from '@/lib/permissions'
import { createDraftInvoice, listInvoices } from '@/server/functions/invoices'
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
  const router = useRouter()
  const { locale, t } = useI18n()
  const canCreate = useStaffPermission(PERMISSIONS.INVOICES_CREATE)
  const idPrefix = useId()

  const [open, setOpen] = useState(false)
  const [tenantId, setTenantId] = useState(data.tenants[0]?.id ?? '')
  const [currencyCode, setCurrencyCode] = useState('USD')
  const [couponCode, setCouponCode] = useState('')
  const [taxRateId, setTaxRateId] = useState(data.taxRates[0]?.id ?? '')
  const [description, setDescription] = useState(() => t('admin.invoices.defaultLineDesc'))
  const [quantity, setQuantity] = useState('1')
  const [unitAmount, setUnitAmount] = useState('199')
  const [saving, setSaving] = useState(false)

  async function handleCreate() {
    if (!tenantId) {
      toast.error(t('admin.invoices.toastSelectTenant'))
      return
    }
    setSaving(true)
    try {
      const created = await createDraftInvoice({
        data: {
          tenantId,
          invoiceType: 'one_time',
          currencyCode,
          couponCode: couponCode.trim() || null,
          taxRateId: taxRateId || null,
          lines: [
            {
              lineType: 'one_time',
              description,
              quantity: Number(quantity) || 1,
              unitAmount: Number(unitAmount) || 0,
            },
          ],
        },
      })
      toast.success(t('admin.invoices.toastCreated'))
      setOpen(false)
      await router.navigate({
        to: '/admin/invoices/$invoiceId',
        params: { invoiceId: created.invoiceId },
      })
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('admin.invoices.toastCreateError'))
    } finally {
      setSaving(false)
    }
  }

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
            href={`/api/invoices/${row.original.id}/pdf?lang=${locale}`}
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

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Receipt className="size-4 text-primary" aria-hidden="true" />
              {t('admin.invoices.newModalTitle')}
            </DialogTitle>
            <DialogDescription>{t('admin.invoices.newModalDesc')}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-sm">
            <label className="block space-y-1">
              <span className="text-xs font-medium">{t('admin.invoices.tenant')}</span>
              <select
                value={tenantId}
                onChange={(e) => setTenantId(e.target.value)}
                className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm"
              >
                {data.tenants.map((ten) => (
                  <option key={ten.id} value={ten.id}>
                    {ten.companyName} ({ten.tenantCode})
                  </option>
                ))}
              </select>
            </label>

            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-xs font-medium">{t('admin.invoices.currency')}</span>
                <select
                  value={currencyCode}
                  onChange={(e) => setCurrencyCode(e.target.value)}
                  className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm"
                >
                  <option value="USD">USD</option>
                  <option value="EGP">EGP</option>
                  <option value="SAR">SAR</option>
                  <option value="AED">AED</option>
                  <option value="EUR">EUR</option>
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-medium">{t('admin.invoices.taxRate')}</span>
                <select
                  value={taxRateId}
                  onChange={(e) => setTaxRateId(e.target.value)}
                  className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm"
                >
                  <option value="">{t('admin.invoices.noTax')}</option>
                  {data.taxRates.map((tr) => (
                    <option key={tr.id} value={tr.id}>
                      {tr.name} ({tr.ratePercent}%)
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <label htmlFor={`${idPrefix}-coupon-code`} className="block space-y-1">
              <span className="text-xs font-medium">{t('admin.invoices.couponCodeOptional')}</span>
              <Input
                id={`${idPrefix}-coupon-code`}
                dir="ltr"
                value={couponCode}
                onChange={(e) => setCouponCode(e.target.value)}
                placeholder="WELCOME20"
              />
            </label>

            <label htmlFor={`${idPrefix}-line-desc`} className="block space-y-1">
              <span className="text-xs font-medium">{t('admin.invoices.lineItemDesc')}</span>
              <Input
                id={`${idPrefix}-line-desc`}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </label>

            <div className="grid grid-cols-2 gap-3">
              <label htmlFor={`${idPrefix}-quantity`} className="block space-y-1">
                <span className="text-xs font-medium">{t('admin.invoices.quantity')}</span>
                <Input
                  id={`${idPrefix}-quantity`}
                  type="number"
                  min="1"
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value)}
                />
              </label>
              <label htmlFor={`${idPrefix}-unit-amount`} className="block space-y-1">
                <span className="text-xs font-medium">{t('admin.invoices.unitAmount')}</span>
                <Input
                  id={`${idPrefix}-unit-amount`}
                  type="number"
                  min="0"
                  step="0.01"
                  value={unitAmount}
                  onChange={(e) => setUnitAmount(e.target.value)}
                />
              </label>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              {t('common.actions.cancel')}
            </Button>
            <Button disabled={saving} onClick={handleCreate}>
              {saving ? t('common.actions.creating') : t('admin.invoices.createDraftSubmit')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
