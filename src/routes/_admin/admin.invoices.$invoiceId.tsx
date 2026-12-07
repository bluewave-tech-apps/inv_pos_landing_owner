import { createFileRoute, Link, useRouter } from '@tanstack/react-router'
import { ArrowLeft, Ban, CheckCircle2, FileDown, FileMinus2 } from 'lucide-react'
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
import { DEFAULT_LOCALE, translate, translateInterval, useI18n } from '@/i18n'
import { formatCurrency, formatDate, formatDateTime, formatNumber } from '@/lib/format'
import { PERMISSIONS } from '@/lib/permissions'
import {
  finalizeInvoice,
  getInvoiceDetail,
  issueCreditNote,
  voidInvoice,
} from '@/server/functions/invoices'

export const Route = createFileRoute('/_admin/admin/invoices/$invoiceId')({
  loader: async ({ params, context }) => {
    const inv = await getInvoiceDetail({ data: params.invoiceId })
    return { inv, locale: context.locale }
  },
  head: ({ loaderData }) => {
    const locale = loaderData?.locale ?? DEFAULT_LOCALE
    return {
      meta: [
        {
          title: translate(locale, 'admin.invoices.detailMetaTitle', {
            number:
              loaderData?.inv.invoiceNumber ??
              translate(locale, 'admin.invoices.draftInvoiceLabel'),
          }),
        },
      ],
    }
  },
  component: AdminInvoiceDetailPage,
})

function AdminInvoiceDetailPage() {
  const { inv } = Route.useLoaderData()
  const router = useRouter()
  const { locale, t } = useI18n()
  const canFinalize = useStaffPermission(PERMISSIONS.INVOICES_FINALIZE)
  const canVoid = useStaffPermission(PERMISSIONS.INVOICES_VOID)
  const canCreditNote = useStaffPermission(PERMISSIONS.CREDIT_NOTES_ISSUE)
  const idPrefix = useId()

  const [cnOpen, setCnOpen] = useState(false)
  const [cnReason, setCnReason] = useState(() => t('admin.invoices.cnDefaultReason'))
  const [cnAmount, setCnAmount] = useState(
    String(inv.amountDue > 0 ? inv.amountDue : inv.totalAmount),
  )
  const [busy, setBusy] = useState(false)

  async function handleFinalize() {
    setBusy(true)
    try {
      const res = await finalizeInvoice({ data: inv.id })
      toast.success(t('admin.invoices.toastFinalized', { number: res.invoiceNumber }))
      await router.invalidate()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('admin.invoices.toastFinalizeError'))
    } finally {
      setBusy(false)
    }
  }

  async function handleVoid() {
    setBusy(true)
    try {
      await voidInvoice({ data: inv.id })
      toast.success(t('admin.invoices.toastVoided'))
      await router.invalidate()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('admin.invoices.toastVoidError'))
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
              description: t('admin.invoices.cnCreditDesc', { reason: cnReason }),
              quantity: 1,
              unitAmount: Number(cnAmount) || 0,
              taxAmount: 0,
            },
          ],
        },
      })
      toast.success(t('admin.invoices.toastCnIssued', { number: res.creditNoteNumber }))
      setCnOpen(false)
      await router.invalidate()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('admin.invoices.toastCnError'))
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
            <ArrowLeft className="me-1 size-3.5 rtl:rotate-180" aria-hidden="true" />
            {t('admin.invoices.backToList')}
          </Link>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="font-mono text-2xl font-semibold tracking-tight">
              {inv.invoiceNumber ?? t('admin.invoices.draftHeading')}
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
            href={`/api/invoices/${inv.id}/pdf?lang=${locale}${inv.finalizedAt ? '' : '&preview=true'}`}
            target="_blank"
            rel="noreferrer"
            className="inline-flex h-8 items-center rounded-md border border-border bg-card px-3 text-xs font-medium hover:bg-muted"
          >
            <FileDown className="me-1.5 size-3.5" aria-hidden="true" />
            {t('admin.invoices.downloadPdf')}
          </a>
          {inv.status === 'draft' && canFinalize ? (
            <Button size="sm" disabled={busy} onClick={handleFinalize}>
              <CheckCircle2 className="me-1.5 size-3.5" aria-hidden="true" />
              {t('admin.invoices.finalizeInvoice')}
            </Button>
          ) : null}
          {inv.status !== 'draft' && inv.status !== 'void' && canCreditNote ? (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => setCnOpen(true)}>
              <FileMinus2 className="me-1.5 size-3.5" aria-hidden="true" />
              {t('admin.invoices.issueCreditNote')}
            </Button>
          ) : null}
          {inv.status !== 'void' && inv.status !== 'paid' && canVoid ? (
            <Button size="sm" variant="destructive" disabled={busy} onClick={handleVoid}>
              <Ban className="me-1.5 size-3.5" aria-hidden="true" />
              {t('admin.invoices.voidBtn')}
            </Button>
          ) : null}
        </div>
      </div>

      {inv.subscriptionSummary ? (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-border bg-muted/20 p-4 text-xs">
          <div className="space-y-1">
            <p className="font-semibold text-foreground">
              {t('admin.invoices.subscriptionContextTitle')}: {inv.subscriptionSummary.planName} (v
              {inv.subscriptionSummary.planVersionNumber}) &middot;{' '}
              {translateInterval(locale, inv.subscriptionSummary.billingIntervalCode)}
            </p>
            {inv.subscriptionSummary.periodStart && inv.subscriptionSummary.periodEnd ? (
              <p className="text-muted-foreground">
                {t('admin.invoices.billingPeriodLabel')}:{' '}
                {formatDate(inv.subscriptionSummary.periodStart, undefined, locale)} &ndash;{' '}
                {formatDate(inv.subscriptionSummary.periodEnd, undefined, locale)}
              </p>
            ) : null}
            {inv.subscriptionSummary.includedProducts.length > 0 ? (
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                <span className="text-muted-foreground">
                  {t('admin.invoices.includedProductsLabel')}:
                </span>
                {inv.subscriptionSummary.includedProducts.map((p) => (
                  <Badge key={p.code} variant="secondary" className="text-[10px]">
                    {p.name}
                  </Badge>
                ))}
              </div>
            ) : null}
          </div>
          <Button asChild size="sm" variant="outline">
            <Link
              to="/admin/subscriptions/$subscriptionId"
              params={{ subscriptionId: inv.subscriptionSummary.subscriptionId }}
            >
              {t('admin.invoices.subscriptionContextLink')}
            </Link>
          </Button>
        </div>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-4 rounded-lg border border-border bg-card p-5 lg:col-span-2">
          <h2 className="text-sm font-semibold">{t('admin.invoices.lineItemsTitle')}</h2>
          <div className="divide-y divide-border text-sm">
            {inv.lines.map((line) => (
              <div key={line.id} className="flex items-center justify-between py-2.5">
                <div>
                  <p className="font-medium">{line.description}</p>
                  <p className="text-xs text-muted-foreground">
                    {t('admin.invoices.lineItemMeta', {
                      type: line.lineType,
                      qty: formatNumber(line.quantity, locale),
                      unit: formatCurrency(line.unitAmount, inv.currencyCode, locale),
                    })}
                    {line.periodStart && line.periodEnd
                      ? ` · ${t('admin.invoices.linePeriodLabel', {
                          start: formatDate(line.periodStart, undefined, locale),
                          end: formatDate(line.periodEnd, undefined, locale),
                        })}`
                      : ''}
                  </p>
                </div>
                <span className="font-mono text-xs font-medium tabular-nums">
                  {formatCurrency(line.lineTotal, inv.currencyCode, locale)}
                </span>
              </div>
            ))}
          </div>

          <div className="space-y-1.5 border-t border-border pt-3 text-xs">
            <div className="flex justify-between">
              <span className="text-muted-foreground">{t('admin.invoices.subtotal')}</span>
              <span className="font-mono tabular-nums">
                {formatCurrency(inv.subtotalAmount, inv.currencyCode, locale)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">{t('admin.invoices.discounts')}</span>
              <span className="font-mono tabular-nums">
                -{formatCurrency(inv.discountAmount, inv.currencyCode, locale)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">{t('admin.invoices.tax')}</span>
              <span className="font-mono tabular-nums">
                {formatCurrency(inv.taxAmount, inv.currencyCode, locale)}
              </span>
            </div>
            <div className="flex justify-between border-t border-border pt-2 text-sm font-semibold">
              <span>{t('admin.invoices.total')}</span>
              <span className="font-mono tabular-nums">
                {formatCurrency(inv.totalAmount, inv.currencyCode, locale)}
              </span>
            </div>
            <div className="flex justify-between text-muted-foreground">
              <span>{t('admin.invoices.paid')}</span>
              <span className="font-mono tabular-nums">
                {formatCurrency(inv.amountPaid, inv.currencyCode, locale)}
              </span>
            </div>
            <div className="flex justify-between font-medium">
              <span>{t('admin.invoices.balanceDue')}</span>
              <span className="font-mono tabular-nums">
                {formatCurrency(inv.amountDue, inv.currencyCode, locale)}
              </span>
            </div>
          </div>
        </div>

        <div className="space-y-4">
          <div className="space-y-2 rounded-lg border border-border bg-card p-4 text-xs">
            <h2 className="text-sm font-semibold">{t('admin.invoices.paymentAllocationsTitle')}</h2>
            {inv.allocations.length === 0 ? (
              <p className="text-muted-foreground">{t('admin.invoices.noAllocations')}</p>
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
                    {formatCurrency(a.amount, inv.currencyCode, locale)}
                  </span>
                </div>
              ))
            )}
          </div>

          <div className="space-y-2 rounded-lg border border-border bg-card p-4 text-xs">
            <h2 className="text-sm font-semibold">{t('admin.invoices.creditNotesTitle')}</h2>
            {inv.creditNotes.length === 0 ? (
              <p className="text-muted-foreground">{t('admin.invoices.noCreditNotes')}</p>
            ) : (
              inv.creditNotes.map((cn) => (
                <div key={cn.id} className="space-y-0.5 py-1">
                  <div className="flex items-center justify-between font-mono font-medium">
                    <span>{cn.creditNoteNumber}</span>
                    <span>-{formatCurrency(cn.totalAmount, inv.currencyCode, locale)}</span>
                  </div>
                  <p className="text-muted-foreground">{cn.reason}</p>
                </div>
              ))
            )}
          </div>

          <div className="space-y-2 rounded-lg border border-border bg-card p-4 text-xs">
            <h2 className="text-sm font-semibold">{t('admin.invoices.auditEventsTitle')}</h2>
            {inv.events.map((ev) => (
              <div key={ev.id} className="flex items-center justify-between py-1">
                <span className="font-mono">{ev.eventType}</span>
                <span className="text-muted-foreground tabular-nums">
                  {formatDateTime(ev.createdAt, undefined, locale)}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      <Dialog open={cnOpen} onOpenChange={setCnOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('admin.invoices.cnModalTitle')}</DialogTitle>
            <DialogDescription>{t('admin.invoices.cnModalDesc')}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-sm">
            <label htmlFor={`${idPrefix}-cn-reason`} className="block space-y-1">
              <span className="text-xs font-medium">{t('admin.invoices.cnReason')}</span>
              <Input
                id={`${idPrefix}-cn-reason`}
                value={cnReason}
                onChange={(e) => setCnReason(e.target.value)}
              />
            </label>
            <label htmlFor={`${idPrefix}-cn-amount`} className="block space-y-1">
              <span className="text-xs font-medium">
                {t('admin.invoices.cnAmount', { currency: inv.currencyCode })}
              </span>
              <Input
                id={`${idPrefix}-cn-amount`}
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
              {t('common.actions.cancel')}
            </Button>
            <Button disabled={busy} onClick={handleCreditNote}>
              {busy ? t('admin.invoices.issuing') : t('admin.invoices.issueCreditNote')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
