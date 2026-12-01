import { useState } from 'react'
import { createFileRoute, Link, useRouter } from '@tanstack/react-router'
import { ArrowLeft, Ban, CheckCircle2, FileDown, FileMinus2 } from 'lucide-react'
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
  finalizeInvoice,
  getInvoiceDetail,
  issueCreditNote,
  voidInvoice,
} from '@/server/functions/invoices'

export const Route = createFileRoute('/_admin/admin/invoices/$invoiceId')({
  loader: ({ params }) => getInvoiceDetail({ data: params.invoiceId }),
  head: ({ loaderData }) => ({
    meta: [
      {
        title: `${loaderData?.invoiceNumber ?? 'Draft Invoice'} | BlueWave Control Plane`,
      },
    ],
  }),
  component: AdminInvoiceDetailPage,
})

function AdminInvoiceDetailPage() {
  const inv = Route.useLoaderData()
  const router = useRouter()
  const canFinalize = useStaffPermission(PERMISSIONS.INVOICES_FINALIZE)
  const canVoid = useStaffPermission(PERMISSIONS.INVOICES_VOID)
  const canCreditNote = useStaffPermission(PERMISSIONS.CREDIT_NOTES_ISSUE)

  const [cnOpen, setCnOpen] = useState(false)
  const [cnReason, setCnReason] = useState('Billing adjustment')
  const [cnAmount, setCnAmount] = useState(String(inv.amountDue > 0 ? inv.amountDue : inv.totalAmount))
  const [busy, setBusy] = useState(false)

  async function handleFinalize() {
    setBusy(true)
    try {
      const res = await finalizeInvoice({ data: inv.id })
      toast.success(`Invoice finalized as ${res.invoiceNumber}.`)
      await router.invalidate()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to finalize invoice.')
    } finally {
      setBusy(false)
    }
  }

  async function handleVoid() {
    setBusy(true)
    try {
      await voidInvoice({ data: inv.id })
      toast.success('Invoice voided.')
      await router.invalidate()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to void invoice.')
    } finally {
      setBusy(false)
    }
  }

  async function handleCreditNote() {
    setBusy(true)
    try {
      const res = await issueCreditNote({
        data: {
          invoiceId: inv.id,
          reason: cnReason,
          lines: [
            {
              description: `Credit adjustment (${cnReason})`,
              quantity: 1,
              unitAmount: Number(cnAmount) || 0,
              taxAmount: 0,
            },
          ],
        },
      })
      toast.success(`Credit note ${res.creditNoteNumber} issued.`)
      setCnOpen(false)
      await router.invalidate()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to issue credit note.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-6 text-start">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <Link
            to="/admin/invoices"
            className="inline-flex items-center text-xs font-medium text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="me-1 size-3.5" aria-hidden="true" />
            Back to Invoices
          </Link>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="font-mono text-2xl font-semibold tracking-tight">
              {inv.invoiceNumber ?? 'DRAFT INVOICE'}
            </h1>
            <StatusBadge status={inv.status} />
            <Badge variant="outline" className="font-mono text-xs">
              {inv.currencyCode}
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground">
            {inv.companyName} ({inv.tenantCode}) &middot; {inv.billingEmail}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <a
            href={`/api/invoices/${inv.id}/pdf`}
            target="_blank"
            rel="noreferrer"
            className="inline-flex h-8 items-center rounded-md border border-border bg-card px-3 text-xs font-medium hover:bg-muted"
          >
            <FileDown className="me-1.5 size-3.5" aria-hidden="true" />
            Download PDF
          </a>
          {inv.status === 'draft' && canFinalize ? (
            <Button size="sm" disabled={busy} onClick={handleFinalize}>
              <CheckCircle2 className="me-1.5 size-3.5" aria-hidden="true" />
              Finalize Invoice
            </Button>
          ) : null}
          {inv.status !== 'draft' && inv.status !== 'void' && canCreditNote ? (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => setCnOpen(true)}>
              <FileMinus2 className="me-1.5 size-3.5" aria-hidden="true" />
              Issue Credit Note
            </Button>
          ) : null}
          {inv.status !== 'void' && inv.status !== 'paid' && canVoid ? (
            <Button size="sm" variant="destructive" disabled={busy} onClick={handleVoid}>
              <Ban className="me-1.5 size-3.5" aria-hidden="true" />
              Void
            </Button>
          ) : null}
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-4 rounded-lg border border-border bg-card p-5 lg:col-span-2">
          <h2 className="text-sm font-semibold">Line Items</h2>
          <div className="divide-y divide-border text-sm">
            {inv.lines.map((line) => (
              <div key={line.id} className="flex items-center justify-between py-2.5">
                <div>
                  <p className="font-medium">{line.description}</p>
                  <p className="text-xs text-muted-foreground">
                    {line.lineType} &middot; Qty {line.quantity} &times;{' '}
                    {formatCurrency(line.unitAmount, inv.currencyCode)}
                  </p>
                </div>
                <span className="font-mono text-xs font-medium tabular-nums">
                  {formatCurrency(line.lineTotal, inv.currencyCode)}
                </span>
              </div>
            ))}
          </div>

          <div className="space-y-1.5 border-t border-border pt-3 text-xs">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Subtotal</span>
              <span className="font-mono tabular-nums">
                {formatCurrency(inv.subtotalAmount, inv.currencyCode)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Discounts</span>
              <span className="font-mono tabular-nums">
                -{formatCurrency(inv.discountAmount, inv.currencyCode)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Tax</span>
              <span className="font-mono tabular-nums">
                {formatCurrency(inv.taxAmount, inv.currencyCode)}
              </span>
            </div>
            <div className="flex justify-between border-t border-border pt-2 text-sm font-semibold">
              <span>Total</span>
              <span className="font-mono tabular-nums">
                {formatCurrency(inv.totalAmount, inv.currencyCode)}
              </span>
            </div>
            <div className="flex justify-between text-muted-foreground">
              <span>Paid</span>
              <span className="font-mono tabular-nums">
                {formatCurrency(inv.amountPaid, inv.currencyCode)}
              </span>
            </div>
            <div className="flex justify-between font-medium">
              <span>Balance Due</span>
              <span className="font-mono tabular-nums">
                {formatCurrency(inv.amountDue, inv.currencyCode)}
              </span>
            </div>
          </div>
        </div>

        <div className="space-y-4">
          <div className="space-y-2 rounded-lg border border-border bg-card p-4 text-xs">
            <h2 className="text-sm font-semibold">Payment Allocations</h2>
            {inv.allocations.length === 0 ? (
              <p className="text-muted-foreground">No payments allocated yet.</p>
            ) : (
              inv.allocations.map((a) => (
                <div key={a.id} className="flex items-center justify-between py-1">
                  <Link
                    to="/admin/payments/$paymentId"
                    params={{ paymentId: a.paymentId }}
                    className="font-mono underline"
                  >
                    {a.paymentNumber}
                  </Link>
                  <span className="font-mono tabular-nums">
                    {formatCurrency(a.amount, inv.currencyCode)}
                  </span>
                </div>
              ))
            )}
          </div>

          <div className="space-y-2 rounded-lg border border-border bg-card p-4 text-xs">
            <h2 className="text-sm font-semibold">Credit Notes</h2>
            {inv.creditNotes.length === 0 ? (
              <p className="text-muted-foreground">No credit notes issued.</p>
            ) : (
              inv.creditNotes.map((cn) => (
                <div key={cn.id} className="space-y-0.5 py-1">
                  <div className="flex items-center justify-between font-mono font-medium">
                    <span>{cn.creditNoteNumber}</span>
                    <span>-{formatCurrency(cn.totalAmount, inv.currencyCode)}</span>
                  </div>
                  <p className="text-muted-foreground">{cn.reason}</p>
                </div>
              ))
            )}
          </div>

          <div className="space-y-2 rounded-lg border border-border bg-card p-4 text-xs">
            <h2 className="text-sm font-semibold">Invoice Audit Events</h2>
            {inv.events.map((ev) => (
              <div key={ev.id} className="flex items-center justify-between py-1">
                <span className="font-mono">{ev.eventType}</span>
                <span className="text-muted-foreground tabular-nums">{formatDateTime(ev.createdAt)}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      <Dialog open={cnOpen} onOpenChange={setCnOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Issue Credit Note</DialogTitle>
            <DialogDescription>
              Credit notes are immutable once issued and reduce the remaining balance due.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-sm">
            <label className="block space-y-1">
              <span className="text-xs font-medium">Reason</span>
              <Input value={cnReason} onChange={(e) => setCnReason(e.target.value)} />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium">Credit Amount ({inv.currencyCode})</span>
              <Input
                type="number"
                min="0.01"
                step="0.01"
                value={cnAmount}
                onChange={(e) => setCnAmount(e.target.value)}
              />
            </label>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCnOpen(false)}>
              Cancel
            </Button>
            <Button disabled={busy} onClick={handleCreditNote}>
              {busy ? 'Issuing...' : 'Issue Credit Note'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
