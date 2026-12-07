import { createFileRoute, Link, useRouter } from '@tanstack/react-router'
import type { ColumnDef } from '@tanstack/react-table'
import { Banknote, ExternalLink, Plus } from 'lucide-react'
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
import {
  DEFAULT_LOCALE,
  translate,
  translatePaymentMethod,
  translatePaymentProvider,
  useI18n,
} from '@/i18n'
import { formatCurrency, formatDate } from '@/lib/format'
import { PERMISSIONS } from '@/lib/permissions'
import { listPayments, recordManualPayment } from '@/server/functions/payments'
import type { AdminPaymentListItem } from '@/server/functions/payments.server'

export const Route = createFileRoute('/_admin/admin/payments/')({
  loader: async ({ context }) => {
    const res = await listPayments()
    return { ...res, locale: context.locale }
  },
  head: ({ loaderData }) => ({
    meta: [{ title: translate(loaderData?.locale ?? DEFAULT_LOCALE, 'admin.payments.metaTitle') }],
  }),
  component: AdminPaymentsPage,
})

function AdminPaymentsPage() {
  const data = Route.useLoaderData()
  const router = useRouter()
  const { locale, t } = useI18n()
  const canRecord = useStaffPermission(PERMISSIONS.PAYMENTS_RECORD)
  const idPrefix = useId()

  const [open, setOpen] = useState(false)
  const [tenantId, setTenantId] = useState(data.tenants[0]?.id ?? '')
  const [currencyCode, setCurrencyCode] = useState('USD')
  const [amount, setAmount] = useState('199')
  const [externalReference, setExternalReference] = useState('')
  const [saving, setSaving] = useState(false)

  async function handleRecord() {
    if (!tenantId) {
      toast.error(t('admin.payments.toastSelectTenant'))
      return
    }
    setSaving(true)
    try {
      const created = await recordManualPayment({
        data: {
          tenantId,
          providerCode: 'manual_bank_transfer',
          methodCode: 'bank_transfer',
          currencyCode,
          amount: Number(amount) || 0,
          externalReference: externalReference.trim() || null,
        },
      })
      toast.success(t('admin.payments.toastRecorded', { number: created.paymentNumber }))
      setOpen(false)
      setExternalReference('')
      await router.navigate({
        to: '/admin/payments/$paymentId',
        params: { paymentId: created.paymentId },
      })
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('admin.payments.toastRecordError'))
    } finally {
      setSaving(false)
    }
  }

  const columns: ColumnDef<AdminPaymentListItem>[] = [
    {
      accessorKey: 'paymentNumber',
      header: t('admin.payments.colNumber'),
      cell: ({ row }) => (
        <span className="font-mono text-xs font-semibold">{row.original.paymentNumber}</span>
      ),
    },
    {
      accessorKey: 'companyName',
      header: t('admin.payments.colTenant'),
      cell: ({ row }) => (
        <div>
          <p className="text-sm font-medium">{row.original.companyName}</p>
          <p className="font-mono text-xs text-muted-foreground">{row.original.tenantCode}</p>
        </div>
      ),
    },
    {
      accessorKey: 'providerCode',
      header: t('admin.payments.colProvider'),
      cell: ({ row }) => (
        <span className="text-xs">
          {translatePaymentProvider(locale, row.original.providerCode, row.original.providerCode)}{' '}
          &middot;{' '}
          {translatePaymentMethod(locale, row.original.methodCode, row.original.methodCode)}
        </span>
      ),
    },
    {
      accessorKey: 'status',
      header: t('admin.payments.colStatus'),
      cell: ({ row }) => <StatusBadge status={row.original.status} />,
    },
    {
      accessorKey: 'amount',
      header: t('admin.payments.colAmount'),
      cell: ({ row }) => (
        <span className="font-mono text-xs tabular-nums">
          {formatCurrency(row.original.amount, row.original.currencyCode, locale)}
        </span>
      ),
    },
    {
      accessorKey: 'allocatedAmount',
      header: t('admin.payments.colAllocated'),
      cell: ({ row }) => (
        <span className="font-mono text-xs tabular-nums">
          {formatCurrency(row.original.allocatedAmount, row.original.currencyCode, locale)}
        </span>
      ),
    },
    {
      accessorKey: 'createdAt',
      header: t('admin.payments.colReceived'),
      cell: ({ row }) => (
        <span className="text-xs text-muted-foreground tabular-nums">
          {formatDate(row.original.receivedAt ?? row.original.createdAt, undefined, locale)}
        </span>
      ),
    },
    {
      id: 'actions',
      header: t('admin.payments.colActions'),
      cell: ({ row }) => (
        <Button asChild size="sm" variant="outline">
          <Link to="/admin/payments/$paymentId" params={{ paymentId: row.original.id }}>
            {t('admin.payments.reconcile')}{' '}
            <ExternalLink className="ms-1 size-3 rtl:-scale-x-100" aria-hidden="true" />
          </Link>
        </Button>
      ),
    },
  ]

  return (
    <div className="space-y-6 text-start">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{t('admin.payments.title')}</h1>
          <p className="text-sm text-muted-foreground">{t('admin.payments.subtitle')}</p>
        </div>
        {canRecord ? (
          <Button size="sm" onClick={() => setOpen(true)}>
            <Plus className="me-1.5 size-4" aria-hidden="true" />
            {t('admin.payments.recordManualBtn')}
          </Button>
        ) : null}
      </div>

      <DataTable
        columns={columns}
        data={data.items}
        searchKey="companyName"
        searchPlaceholder={t('admin.payments.searchPlaceholder')}
        emptyTitle={t('admin.payments.emptyTitle')}
        emptyDescription={t('admin.payments.emptyDescription')}
      />

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Banknote className="size-4 text-primary" aria-hidden="true" />
              {t('admin.payments.recordModalTitle')}
            </DialogTitle>
            <DialogDescription>{t('admin.payments.recordModalDesc')}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-sm">
            <label className="block space-y-1">
              <span className="text-xs font-medium">{t('admin.payments.tenant')}</span>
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
                <span className="text-xs font-medium">{t('admin.payments.currency')}</span>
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
              <label htmlFor={`${idPrefix}-amount`} className="block space-y-1">
                <span className="text-xs font-medium">{t('admin.payments.amount')}</span>
                <Input
                  id={`${idPrefix}-amount`}
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                />
              </label>
            </div>
            <label htmlFor={`${idPrefix}-bank-ref`} className="block space-y-1">
              <span className="text-xs font-medium">{t('admin.payments.bankRef')}</span>
              <Input
                id={`${idPrefix}-bank-ref`}
                dir="ltr"
                value={externalReference}
                onChange={(e) => setExternalReference(e.target.value)}
                placeholder="WIRE-2026-001"
              />
            </label>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              {t('common.actions.cancel')}
            </Button>
            <Button disabled={saving} onClick={handleRecord}>
              {saving ? t('admin.payments.recording') : t('admin.payments.recordSubmit')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
