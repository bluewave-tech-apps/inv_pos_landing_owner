import { createFileRoute, Link, useRouter } from '@tanstack/react-router'
import { ArrowLeft, CheckCircle2, RotateCcw } from 'lucide-react'
import { useId, useState } from 'react'
import { toast } from 'sonner'
import { useStaffPermission } from '@/components/blocks/admin-shell'
import { StatusBadge } from '@/components/blocks/status-badge'
import { Badge } from '@/components/ui/badge'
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
  translateStatus,
  useI18n,
} from '@/i18n'
import { formatCurrency, formatDateTime } from '@/lib/format'
import { PERMISSIONS } from '@/lib/permissions'
import {
  allocatePaymentToInvoices,
  getPaymentDetail,
  refundPayment,
} from '@/server/functions/payments'

export const Route = createFileRoute('/_admin/admin/payments/$paymentId')({
  loader: async ({ context, params }) => {
    const res = await getPaymentDetail({ data: params.paymentId })
    return { ...res, locale: context.locale }
  },
  head: ({ loaderData }) => ({
    meta: [
      {
        title: translate(loaderData?.locale ?? DEFAULT_LOCALE, 'admin.payments.detailMetaTitle', {
          number:
            loaderData?.paymentNumber ??
            translate(loaderData?.locale ?? DEFAULT_LOCALE, 'admin.payments.colNumber'),
        }),
      },
    ],
  }),
  component: AdminPaymentDetailPage,
})

function AdminPaymentDetailPage() {
  const payment = Route.useLoaderData()
  const router = useRouter()
  const { locale, t } = useI18n()
  const canReconcile = useStaffPermission(PERMISSIONS.PAYMENTS_RECONCILE)
  const canRefund = useStaffPermission(PERMISSIONS.PAYMENTS_REFUND)
  const idPrefix = useId()

  const unallocated = Math.max(0, Number((payment.amount - payment.allocatedAmount).toFixed(4)))
  const [selectedInvoiceId, setSelectedInvoiceId] = useState(payment.openInvoices[0]?.id ?? '')
  const [allocAmount, setAllocAmount] = useState(
    String(Math.min(unallocated, payment.openInvoices[0]?.amountDue ?? unallocated)),
  )

  const [refundOpen, setRefundOpen] = useState(false)
  const [refundAmount, setRefundAmount] = useState(
    String(Math.max(0, Number((payment.amount - payment.refundedAmount).toFixed(4)))),
  )
  const [refundReason, setRefundReason] = useState(() => t('admin.payments.defaultRefundReason'))
  const [busy, setBusy] = useState(false)

  async function handleAllocate() {
    if (!selectedInvoiceId) {
      toast.error(t('admin.payments.toastSelectInvoice'))
      return
    }
    setBusy(true)
    try {
      await allocatePaymentToInvoices({
        data: {
          paymentId: payment.id,
          allocations: [{ invoiceId: selectedInvoiceId, amount: Number(allocAmount) || 0 }],
        },
      })
      toast.success(t('admin.payments.toastAllocated'))
      await router.invalidate()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('admin.payments.toastAllocateError'))
    } finally {
      setBusy(false)
    }
  }

  async function handleRefund() {
    setBusy(true)
    try {
      const res = await refundPayment({
        data: {
          paymentId: payment.id,
          amount: Number(refundAmount) || 0,
          reason: refundReason,
        },
      })
      toast.success(t('admin.payments.toastRefunded', { number: res.refundNumber }))
      setRefundOpen(false)
      await router.invalidate()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('admin.payments.toastRefundError'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-6 text-start">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <Link
            to="/admin/payments"
            className="inline-flex items-center text-xs font-medium text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="me-1 size-3.5 rtl:rotate-180" aria-hidden="true" />
            {t('admin.payments.backToList')}
          </Link>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="font-mono text-2xl font-semibold tracking-tight">
              {payment.paymentNumber}
            </h1>
            <StatusBadge status={payment.status} />
            <Badge variant="outline" className="font-mono text-xs">
              {translatePaymentProvider(locale, payment.providerCode, payment.providerName)}{' '}
              &middot; {translatePaymentMethod(locale, payment.methodCode)}
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground">
            {t('admin.payments.summaryLine', {
              company: payment.companyName,
              code: payment.tenantCode,
              amount: formatCurrency(payment.amount, payment.currencyCode, locale),
              allocated: formatCurrency(payment.allocatedAmount, payment.currencyCode, locale),
              refunded: formatCurrency(payment.refundedAmount, payment.currencyCode, locale),
            })}
          </p>
        </div>

        {canRefund && payment.refundedAmount < payment.amount ? (
          <Button
            size="sm"
            variant="destructive"
            disabled={busy}
            onClick={() => setRefundOpen(true)}
          >
            <RotateCcw className="me-1.5 size-3.5" aria-hidden="true" />
            {t('admin.payments.issueRefund')}
          </Button>
        ) : null}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-4 rounded-lg border border-border bg-card p-5">
          <h2 className="text-sm font-semibold">{t('admin.payments.allocationsTitle')}</h2>
          {payment.allocations.length === 0 ? (
            <p className="text-xs text-muted-foreground">{t('admin.payments.noAllocations')}</p>
          ) : (
            <div className="divide-y divide-border text-xs">
              {payment.allocations.map((a) => (
                <div key={a.id} className="flex items-center justify-between py-2">
                  <Link
                    to="/admin/invoices/$invoiceId"
                    params={{ invoiceId: a.invoiceId }}
                    className="font-mono underline"
                  >
                    {a.invoiceNumber ?? a.invoiceId}
                  </Link>
                  <span className="font-mono tabular-nums">
                    {formatCurrency(a.amount, payment.currencyCode, locale)}
                  </span>
                </div>
              ))}
            </div>
          )}

          {canReconcile && unallocated > 0 && payment.openInvoices.length > 0 ? (
            <div className="space-y-2 border-t border-border pt-3 text-xs">
              <p className="font-medium">
                {t('admin.payments.allocateRemaining', {
                  amount: formatCurrency(unallocated, payment.currencyCode, locale),
                })}
              </p>
              <div className="flex flex-wrap gap-2">
                <select
                  value={selectedInvoiceId}
                  onChange={(e) => setSelectedInvoiceId(e.target.value)}
                  className="h-8 flex-1 rounded-md border border-input bg-background px-2 text-xs"
                >
                  {payment.openInvoices.map((inv) => (
                    <option key={inv.id} value={inv.id}>
                      {t('admin.payments.invoiceOptionDue', {
                        number: inv.invoiceNumber ?? inv.id,
                        amount: formatCurrency(inv.amountDue, inv.currencyCode, locale),
                      })}
                    </option>
                  ))}
                </select>
                <Input
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={allocAmount}
                  onChange={(e) => setAllocAmount(e.target.value)}
                  className="h-8 w-28"
                />
                <Button size="sm" disabled={busy} onClick={handleAllocate}>
                  <CheckCircle2 className="me-1 size-3.5" aria-hidden="true" />
                  {t('admin.payments.allocateBtn')}
                </Button>
              </div>
            </div>
          ) : null}
        </div>

        <div className="space-y-4">
          <div className="space-y-2 rounded-lg border border-border bg-card p-5 text-xs">
            <h2 className="text-sm font-semibold">{t('admin.payments.refundsTitle')}</h2>
            {payment.refunds.length === 0 ? (
              <p className="text-muted-foreground">{t('admin.payments.noRefunds')}</p>
            ) : (
              payment.refunds.map((rf) => (
                <div key={rf.id} className="space-y-0.5 py-1.5">
                  <div className="flex items-center justify-between font-mono font-medium">
                    <span>{rf.refundNumber}</span>
                    <span>{formatCurrency(rf.amount, payment.currencyCode, locale)}</span>
                  </div>
                  <p className="text-muted-foreground">
                    {rf.reason} &middot; {translateStatus(locale, rf.status)}
                  </p>
                </div>
              ))
            )}
          </div>

          <div className="space-y-2 rounded-lg border border-border bg-card p-5 text-xs">
            <h2 className="text-sm font-semibold">{t('admin.payments.gatewayTxTitle')}</h2>
            {payment.transactions.map((tx) => (
              <div key={tx.id} className="flex items-center justify-between py-1">
                <span className="font-mono">
                  {tx.transactionType} ({translateStatus(locale, tx.status)})
                </span>
                <span className="text-muted-foreground tabular-nums">
                  {formatDateTime(tx.createdAt, locale)}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      <Dialog open={refundOpen} onOpenChange={setRefundOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('admin.payments.refundModalTitle')}</DialogTitle>
            <DialogDescription>
              {t('admin.payments.refundModalDesc', {
                provider: translatePaymentProvider(
                  locale,
                  payment.providerCode,
                  payment.providerName,
                ),
              })}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-sm">
            <label htmlFor={`${idPrefix}-refund-amount`} className="block space-y-1">
              <span className="text-xs font-medium">
                {t('admin.payments.refundAmountLabel', { currency: payment.currencyCode })}
              </span>
              <Input
                id={`${idPrefix}-refund-amount`}
                type="number"
                min="0.01"
                step="0.01"
                value={refundAmount}
                onChange={(e) => setRefundAmount(e.target.value)}
              />
            </label>
            <label htmlFor={`${idPrefix}-refund-reason`} className="block space-y-1">
              <span className="text-xs font-medium">{t('admin.payments.reason')}</span>
              <Input
                id={`${idPrefix}-refund-reason`}
                value={refundReason}
                onChange={(e) => setRefundReason(e.target.value)}
              />
            </label>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRefundOpen(false)}>
              {t('common.actions.cancel')}
            </Button>
            <Button variant="destructive" disabled={busy} onClick={handleRefund}>
              {busy ? t('admin.payments.refunding') : t('admin.payments.confirmRefund')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
