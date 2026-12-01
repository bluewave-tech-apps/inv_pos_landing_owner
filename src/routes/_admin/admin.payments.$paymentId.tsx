import { useState } from 'react'
import { createFileRoute, Link, useRouter } from '@tanstack/react-router'
import { ArrowLeft, CheckCircle2, RotateCcw } from 'lucide-react'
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
import { formatCurrency, formatDateTime } from '@/lib/format'
import { PERMISSIONS } from '@/lib/permissions'
import {
  allocatePaymentToInvoices,
  getPaymentDetail,
  refundPayment,
} from '@/server/functions/payments'

export const Route = createFileRoute('/_admin/admin/payments/$paymentId')({
  loader: ({ params }) => getPaymentDetail({ data: params.paymentId }),
  head: ({ loaderData }) => ({
    meta: [{ title: `${loaderData?.paymentNumber ?? 'Payment'} | BlueWave Control Plane` }],
  }),
  component: AdminPaymentDetailPage,
})

function AdminPaymentDetailPage() {
  const payment = Route.useLoaderData()
  const router = useRouter()
  const canReconcile = useStaffPermission(PERMISSIONS.PAYMENTS_RECONCILE)
  const canRefund = useStaffPermission(PERMISSIONS.PAYMENTS_REFUND)

  const unallocated = Math.max(0, Number((payment.amount - payment.allocatedAmount).toFixed(4)))
  const [selectedInvoiceId, setSelectedInvoiceId] = useState(payment.openInvoices[0]?.id ?? '')
  const [allocAmount, setAllocAmount] = useState(
    String(Math.min(unallocated, payment.openInvoices[0]?.amountDue ?? unallocated)),
  )

  const [refundOpen, setRefundOpen] = useState(false)
  const [refundAmount, setRefundAmount] = useState(
    String(Math.max(0, Number((payment.amount - payment.refundedAmount).toFixed(4)))),
  )
  const [refundReason, setRefundReason] = useState('Customer refund request')
  const [busy, setBusy] = useState(false)

  async function handleAllocate() {
    if (!selectedInvoiceId) {
      toast.error('Select an open invoice to allocate.')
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
      toast.success('Payment allocated to invoice.')
      await router.invalidate()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to allocate payment.')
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
      toast.success(`Refund ${res.refundNumber} processed.`)
      setRefundOpen(false)
      await router.invalidate()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to issue refund.')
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
            <ArrowLeft className="me-1 size-3.5" aria-hidden="true" />
            Back to Payments
          </Link>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="font-mono text-2xl font-semibold tracking-tight">
              {payment.paymentNumber}
            </h1>
            <StatusBadge status={payment.status} />
            <Badge variant="outline" className="font-mono text-xs">
              {payment.providerName} &middot; {payment.methodCode}
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground">
            {payment.companyName} ({payment.tenantCode}) &middot; Amount{' '}
            {formatCurrency(payment.amount, payment.currencyCode)} &middot; Allocated{' '}
            {formatCurrency(payment.allocatedAmount, payment.currencyCode)} &middot; Refunded{' '}
            {formatCurrency(payment.refundedAmount, payment.currencyCode)}
          </p>
        </div>

        {canRefund && payment.refundedAmount < payment.amount ? (
          <Button size="sm" variant="destructive" disabled={busy} onClick={() => setRefundOpen(true)}>
            <RotateCcw className="me-1.5 size-3.5" aria-hidden="true" />
            Issue Refund
          </Button>
        ) : null}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-4 rounded-lg border border-border bg-card p-5">
          <h2 className="text-sm font-semibold">Invoice Allocations</h2>
          {payment.allocations.length === 0 ? (
            <p className="text-xs text-muted-foreground">Not allocated to any invoice yet.</p>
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
                    {formatCurrency(a.amount, payment.currencyCode)}
                  </span>
                </div>
              ))}
            </div>
          )}

          {canReconcile && unallocated > 0 && payment.openInvoices.length > 0 ? (
            <div className="space-y-2 border-t border-border pt-3 text-xs">
              <p className="font-medium">
                Allocate Remaining ({formatCurrency(unallocated, payment.currencyCode)})
              </p>
              <div className="flex flex-wrap gap-2">
                <select
                  value={selectedInvoiceId}
                  onChange={(e) => setSelectedInvoiceId(e.target.value)}
                  className="h-8 flex-1 rounded-md border border-input bg-background px-2 text-xs"
                >
                  {payment.openInvoices.map((inv) => (
                    <option key={inv.id} value={inv.id}>
                      {inv.invoiceNumber ?? inv.id} (Due{' '}
                      {formatCurrency(inv.amountDue, inv.currencyCode)})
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
                  Allocate
                </Button>
              </div>
            </div>
          ) : null}
        </div>

        <div className="space-y-4">
          <div className="space-y-2 rounded-lg border border-border bg-card p-5 text-xs">
            <h2 className="text-sm font-semibold">Refunds</h2>
            {payment.refunds.length === 0 ? (
              <p className="text-muted-foreground">No refunds processed.</p>
            ) : (
              payment.refunds.map((rf) => (
                <div key={rf.id} className="space-y-0.5 py-1.5">
                  <div className="flex items-center justify-between font-mono font-medium">
                    <span>{rf.refundNumber}</span>
                    <span>{formatCurrency(rf.amount, payment.currencyCode)}</span>
                  </div>
                  <p className="text-muted-foreground">
                    {rf.reason} &middot; {rf.status}
                  </p>
                </div>
              ))
            )}
          </div>

          <div className="space-y-2 rounded-lg border border-border bg-card p-5 text-xs">
            <h2 className="text-sm font-semibold">Gateway Transactions</h2>
            {payment.transactions.map((tx) => (
              <div key={tx.id} className="flex items-center justify-between py-1">
                <span className="font-mono">
                  {tx.transactionType} ({tx.status})
                </span>
                <span className="text-muted-foreground tabular-nums">
                  {formatDateTime(tx.createdAt)}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      <Dialog open={refundOpen} onOpenChange={setRefundOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Refund Payment</DialogTitle>
            <DialogDescription>
              Process a full or partial refund through {payment.providerName}.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-sm">
            <label className="block space-y-1">
              <span className="text-xs font-medium">Refund Amount ({payment.currencyCode})</span>
              <Input
                type="number"
                min="0.01"
                step="0.01"
                value={refundAmount}
                onChange={(e) => setRefundAmount(e.target.value)}
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium">Reason</span>
              <Input value={refundReason} onChange={(e) => setRefundReason(e.target.value)} />
            </label>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRefundOpen(false)}>
              Cancel
            </Button>
            <Button variant="destructive" disabled={busy} onClick={handleRefund}>
              {busy ? 'Refunding...' : 'Confirm Refund'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
