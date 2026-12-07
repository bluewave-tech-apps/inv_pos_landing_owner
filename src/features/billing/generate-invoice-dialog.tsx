import { Link, useRouter } from '@tanstack/react-router'
import { AlertTriangle, Plus, Receipt, Trash2 } from 'lucide-react'
import { useEffect, useId, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { useStaffPermission } from '@/components/blocks/admin-shell'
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
import { translateInterval, useI18n } from '@/i18n'
import { formatCurrency, formatDate } from '@/lib/format'
import { PERMISSIONS } from '@/lib/permissions'
import { calculateInvoiceAmounts } from '@/server/billing/invoice-calculator'
import {
  createDraftInvoice,
  finalizeInvoice,
  generateSubscriptionInvoice,
  getTenantBillingPreview,
} from '@/server/functions/invoices'
import type { TenantBillingPreviewDTO } from '@/server/functions/invoices.server'

interface GenerateInvoiceDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  tenants: Array<{ id: string; tenantCode: string; companyName: string }>
  taxRates: Array<{ id: string; code: string; name: string; ratePercent: number }>
  coupons: Array<{
    id: string
    code: string
    name: string
    discountType: string
    discountValue: number
  }>
  lockedTenantId?: string
  lockedSubscriptionId?: string
  onCreated?: (invoiceId: string) => void | Promise<void>
}

interface ExtraLineDraft {
  description: string
  quantity: number
  unitAmount: number
}

export function GenerateInvoiceDialog({
  open,
  onOpenChange,
  tenants,
  taxRates,
  coupons,
  lockedTenantId,
  lockedSubscriptionId,
  onCreated,
}: GenerateInvoiceDialogProps) {
  const router = useRouter()
  const { locale, t } = useI18n()
  const canFinalize = useStaffPermission(PERMISSIONS.INVOICES_FINALIZE)
  const idPrefix = useId()

  const [mode, setMode] = useState<'subscription' | 'manual'>('subscription')
  const [tenantId, setTenantId] = useState(lockedTenantId ?? tenants[0]?.id ?? '')
  const [preview, setPreview] = useState<TenantBillingPreviewDTO | null>(null)
  const [loadingPreview, setLoadingPreview] = useState(false)

  // Subscription mode fields
  const [includeAddons, setIncludeAddons] = useState(true)
  const [includeUnbilledUsage, setIncludeUnbilledUsage] = useState(false)
  const [extraLines, setExtraLines] = useState<ExtraLineDraft[]>([])
  const [allowDuplicatePeriod, setAllowDuplicatePeriod] = useState(false)
  const [finalizeImmediately, setFinalizeImmediately] = useState(false)

  // Shared tax / coupon fields
  const [taxRateId, setTaxRateId] = useState(taxRates[0]?.id ?? '')
  const [couponCode, setCouponCode] = useState('')

  // Manual mode fields
  const [manualCurrencyCode, setManualCurrencyCode] = useState('USD')
  const [manualDescription, setManualDescription] = useState(() =>
    t('admin.invoices.defaultLineDesc'),
  )
  const [manualQuantity, setManualQuantity] = useState('1')
  const [manualUnitAmount, setManualUnitAmount] = useState('199')

  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (lockedTenantId) {
      setTenantId(lockedTenantId)
    } else if (!tenantId && tenants[0]?.id) {
      setTenantId(tenants[0].id)
    }
  }, [lockedTenantId, tenants, tenantId])

  useEffect(() => {
    if (!open || !tenantId) return
    let cancelled = false
    setLoadingPreview(true)
    setAllowDuplicatePeriod(false)
    getTenantBillingPreview({ data: tenantId })
      .then((res) => {
        if (!cancelled) {
          setPreview(res)
          setManualCurrencyCode(res.tenant.defaultCurrencyCode || 'USD')
        }
      })
      .catch(() => {
        if (!cancelled) setPreview(null)
      })
      .finally(() => {
        if (!cancelled) setLoadingPreview(false)
      })
    return () => {
      cancelled = true
    }
  }, [open, tenantId])

  const activeSub = preview?.activeSubscription ?? null
  const effectiveCurrency =
    mode === 'subscription' && activeSub ? activeSub.currencyCode : manualCurrencyCode

  const subscriptionLinesPreview = useMemo(() => {
    if (!activeSub) return []
    const lines: Array<{
      lineType: 'subscription' | 'addon' | 'usage' | 'one_time'
      description: string
      quantity: number
      unitAmount: number
    }> = [
      {
        lineType: 'subscription',
        description: `${activeSub.planName} (v${activeSub.planVersionNumber}) — ${translateInterval(locale, activeSub.billingIntervalCode)}`,
        quantity: 1,
        unitAmount: activeSub.baseUnitAmount,
      },
    ]

    if (includeAddons && preview?.addons) {
      for (const addon of preview.addons) {
        lines.push({
          lineType: 'addon',
          description: addon.addonName,
          quantity: addon.quantity,
          unitAmount: addon.unitAmount,
        })
      }
    }

    if (includeUnbilledUsage && preview?.unbilledOverages) {
      for (const ov of preview.unbilledOverages) {
        lines.push({
          lineType: 'usage',
          description: `${ov.metricName}`,
          quantity: ov.overageQuantity,
          unitAmount: ov.unitPrice,
        })
      }
    }

    for (const extra of extraLines) {
      if (extra.description.trim().length >= 2) {
        lines.push({
          lineType: 'one_time',
          description: extra.description.trim(),
          quantity: Math.max(1, extra.quantity),
          unitAmount: Math.max(0, extra.unitAmount),
        })
      }
    }

    return lines
  }, [activeSub, includeAddons, includeUnbilledUsage, preview, extraLines, locale])

  const liveTotals = useMemo(() => {
    const selectedTax = taxRates.find((tr) => tr.id === taxRateId)
    const matchedCoupon = coupons.find(
      (cp) => cp.code.toUpperCase() === couponCode.trim().toUpperCase(),
    )

    const lines =
      mode === 'subscription'
        ? subscriptionLinesPreview
        : [
            {
              lineType: 'one_time' as const,
              description: manualDescription || 'Service',
              quantity: Math.max(1, Number(manualQuantity) || 1),
              unitAmount: Math.max(0, Number(manualUnitAmount) || 0),
            },
          ]

    return calculateInvoiceAmounts({
      lines,
      coupon: matchedCoupon
        ? {
            discountType: matchedCoupon.discountType as 'percent' | 'fixed_amount',
            discountValue: matchedCoupon.discountValue,
          }
        : null,
      taxRate: selectedTax
        ? {
            taxRateId: selectedTax.id,
            taxName: selectedTax.name,
            ratePercent: selectedTax.ratePercent,
          }
        : null,
      taxExempt: preview?.tenant.taxExempt ?? false,
    })
  }, [
    mode,
    subscriptionLinesPreview,
    manualDescription,
    manualQuantity,
    manualUnitAmount,
    taxRates,
    taxRateId,
    coupons,
    couponCode,
    preview,
  ])

  async function handleSubmit() {
    if (!tenantId) {
      toast.error(t('admin.invoices.toastSelectTenant'))
      return
    }
    setSaving(true)
    try {
      let createdInvoiceId = ''
      if (mode === 'subscription') {
        const res = await generateSubscriptionInvoice({
          data: {
            tenantId,
            subscriptionId: lockedSubscriptionId ?? activeSub?.id ?? null,
            invoiceType: 'subscription',
            includeAddons,
            includeUnbilledUsage,
            extraLines: extraLines
              .filter((e) => e.description.trim().length >= 2)
              .map((e) => ({
                lineType: 'one_time' as const,
                description: e.description.trim(),
                quantity: Math.max(1, e.quantity),
                unitAmount: Math.max(0, e.unitAmount),
              })),
            couponCode: couponCode.trim() || null,
            taxRateId: taxRateId || null,
            finalizeImmediately: canFinalize && finalizeImmediately,
            allowDuplicatePeriod,
          },
        })
        createdInvoiceId = res.invoiceId
      } else {
        const created = await createDraftInvoice({
          data: {
            tenantId,
            invoiceType: 'one_time',
            currencyCode: manualCurrencyCode,
            couponCode: couponCode.trim() || null,
            taxRateId: taxRateId || null,
            lines: [
              {
                lineType: 'one_time',
                description: manualDescription,
                quantity: Number(manualQuantity) || 1,
                unitAmount: Number(manualUnitAmount) || 0,
              },
            ],
          },
        })
        createdInvoiceId = created.invoiceId
        if (canFinalize && finalizeImmediately) {
          await finalizeInvoice({ data: createdInvoiceId })
        }
      }

      toast.success(t('admin.invoices.toastCreated'))
      onOpenChange(false)
      if (onCreated) {
        await onCreated(createdInvoiceId)
      } else {
        await router.navigate({
          to: '/admin/invoices/$invoiceId',
          params: { invoiceId: createdInvoiceId },
        })
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('admin.invoices.toastCreateError'))
    } finally {
      setSaving(false)
    }
  }

  const blockedByDuplicate =
    mode === 'subscription' && Boolean(preview?.existingPeriodInvoice) && !allowDuplicatePeriod
  const submitDisabled =
    saving ||
    !tenantId ||
    (mode === 'subscription' && (!activeSub || blockedByDuplicate)) ||
    (mode === 'manual' && manualDescription.trim().length < 2)

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Receipt className="size-4 text-primary" aria-hidden="true" />
            {t('admin.invoices.newModalTitle')}
          </DialogTitle>
          <DialogDescription>{t('admin.invoices.newModalDesc')}</DialogDescription>
        </DialogHeader>

        <div className="space-y-4 text-sm">
          {/* Mode Tabs */}
          <div className="grid grid-cols-2 gap-1 rounded-lg border border-border bg-muted/40 p-1">
            <button
              type="button"
              onClick={() => setMode('subscription')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                mode === 'subscription'
                  ? 'bg-background text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {t('admin.invoices.tabFromSubscription')}
            </button>
            <button
              type="button"
              onClick={() => setMode('manual')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                mode === 'manual'
                  ? 'bg-background text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {t('admin.invoices.tabManualOneTime')}
            </button>
          </div>

          {/* Tenant Selector */}
          <label className="block space-y-1">
            <span className="text-xs font-medium">{t('admin.invoices.tenant')}</span>
            <select
              value={tenantId}
              disabled={Boolean(lockedTenantId)}
              onChange={(e) => setTenantId(e.target.value)}
              className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm disabled:opacity-70"
            >
              {tenants.map((ten) => (
                <option key={ten.id} value={ten.id}>
                  {ten.companyName} ({ten.tenantCode})
                </option>
              ))}
            </select>
          </label>

          {mode === 'subscription' ? (
            loadingPreview ? (
              <div className="rounded-lg border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
                {t('admin.invoices.loadingPreview')}
              </div>
            ) : !activeSub ? (
              <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3.5 text-xs text-amber-800 dark:text-amber-200">
                {t('admin.invoices.noActiveSubscriptionAlert')}
              </div>
            ) : (
              <div className="space-y-3">
                {/* Subscription Context Card */}
                <div className="space-y-2 rounded-lg border border-border bg-muted/20 p-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="text-muted-foreground">
                        {t('admin.invoices.subscribedPlanLabel')}:{' '}
                      </span>
                      <span className="font-semibold">
                        {activeSub.planName} (v{activeSub.planVersionNumber})
                      </span>{' '}
                      <Badge variant="outline" className="ms-1 text-[10px]">
                        {translateInterval(locale, activeSub.billingIntervalCode)} ·{' '}
                        {activeSub.currencyCode}
                      </Badge>
                    </div>
                    {preview?.tenant.taxExempt ? (
                      <Badge variant="secondary" className="text-[10px]">
                        {t('admin.invoices.taxExemptBadge')}
                      </Badge>
                    ) : null}
                  </div>
                  <p className="text-muted-foreground">
                    {t('admin.invoices.billingPeriodLabel')}:{' '}
                    <span className="font-medium text-foreground">
                      {formatDate(activeSub.currentPeriodStart, undefined, locale)} –{' '}
                      {formatDate(activeSub.currentPeriodEnd, undefined, locale)}
                    </span>
                  </p>
                  {activeSub.includedProducts.length > 0 ? (
                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      <span className="text-muted-foreground">
                        {t('admin.invoices.includedProductsLabel')}:
                      </span>
                      {activeSub.includedProducts.map((p) => (
                        <Badge key={p.id} variant="secondary" className="text-[10px]">
                          {p.name}
                        </Badge>
                      ))}
                    </div>
                  ) : null}
                </div>

                {/* Duplicate period warning */}
                {preview?.existingPeriodInvoice ? (
                  <div className="space-y-2 rounded-lg border border-amber-500/50 bg-amber-500/10 p-3 text-xs">
                    <div className="flex items-start gap-2">
                      <AlertTriangle
                        className="mt-0.5 size-4 shrink-0 text-amber-600"
                        aria-hidden="true"
                      />
                      <div className="flex-1 space-y-1">
                        <p className="font-medium text-amber-900 dark:text-amber-200">
                          {t('admin.invoices.duplicatePeriodWarning', {
                            number:
                              preview.existingPeriodInvoice.invoiceNumber ??
                              t('common.units.draft'),
                            status: preview.existingPeriodInvoice.status,
                          })}
                        </p>
                        <Link
                          to="/admin/invoices/$invoiceId"
                          params={{ invoiceId: preview.existingPeriodInvoice.id }}
                          className="inline-block underline"
                          onClick={() => onOpenChange(false)}
                        >
                          {t('common.actions.open')}
                        </Link>
                      </div>
                    </div>
                    <label className="flex cursor-pointer items-center gap-2 font-medium">
                      <input
                        type="checkbox"
                        checked={allowDuplicatePeriod}
                        onChange={(e) => setAllowDuplicatePeriod(e.target.checked)}
                      />
                      <span>{t('admin.invoices.allowDuplicatePeriodLabel')}</span>
                    </label>
                  </div>
                ) : null}

                {/* Add-ons & Usage Toggles */}
                {(preview?.addons.length ?? 0) > 0 || (preview?.unbilledOverages.length ?? 0) > 0 ? (
                  <div className="flex flex-wrap gap-4 text-xs">
                    {(preview?.addons.length ?? 0) > 0 ? (
                      <label className="flex cursor-pointer items-center gap-2">
                        <input
                          type="checkbox"
                          checked={includeAddons}
                          onChange={(e) => setIncludeAddons(e.target.checked)}
                        />
                        <span>
                          {t('admin.invoices.includeAddonsLabel', {
                            count: preview?.addons.length ?? 0,
                          })}
                        </span>
                      </label>
                    ) : null}
                    {(preview?.unbilledOverages.length ?? 0) > 0 ? (
                      <label className="flex cursor-pointer items-center gap-2">
                        <input
                          type="checkbox"
                          checked={includeUnbilledUsage}
                          onChange={(e) => setIncludeUnbilledUsage(e.target.checked)}
                        />
                        <span>
                          {t('admin.invoices.includeUnbilledUsageLabel', {
                            count: preview?.unbilledOverages.length ?? 0,
                          })}
                        </span>
                      </label>
                    ) : null}
                  </div>
                ) : null}

                {/* Extra Line Items */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium">{t('admin.invoices.extraLinesLabel')}</span>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        setExtraLines((prev) => [
                          ...prev,
                          { description: '', quantity: 1, unitAmount: 0 },
                        ])
                      }
                    >
                      <Plus className="me-1 size-3.5" aria-hidden="true" />
                      {t('admin.invoices.addExtraLine')}
                    </Button>
                  </div>
                  {extraLines.map((extra, idx) => (
                    <div
                      key={idx}
                      className="grid items-center gap-2 sm:grid-cols-[2fr_1fr_1fr_auto]"
                    >
                      <Input
                        className="h-8 text-xs"
                        placeholder={t('admin.invoices.lineItemDesc')}
                        value={extra.description}
                        onChange={(e) => {
                          const next = [...extraLines]
                          next[idx] = { ...extra, description: e.target.value }
                          setExtraLines(next)
                        }}
                      />
                      <Input
                        className="h-8 text-xs"
                        type="number"
                        min="1"
                        value={String(extra.quantity)}
                        onChange={(e) => {
                          const next = [...extraLines]
                          next[idx] = { ...extra, quantity: Number(e.target.value) || 1 }
                          setExtraLines(next)
                        }}
                      />
                      <Input
                        className="h-8 text-xs"
                        type="number"
                        min="0"
                        step="0.01"
                        value={String(extra.unitAmount)}
                        onChange={(e) => {
                          const next = [...extraLines]
                          next[idx] = { ...extra, unitAmount: Number(e.target.value) || 0 }
                          setExtraLines(next)
                        }}
                      />
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="size-8 text-muted-foreground hover:text-destructive"
                        onClick={() =>
                          setExtraLines((prev) => prev.filter((_, i) => i !== idx))
                        }
                      >
                        <Trash2 className="size-3.5" aria-hidden="true" />
                      </Button>
                    </div>
                  ))}
                </div>

                {/* Preview Lines */}
                <div className="space-y-1.5 rounded-lg border border-border p-3 text-xs">
                  <p className="font-semibold">{t('admin.invoices.previewLinesTitle')}</p>
                  {subscriptionLinesPreview.map((line, i) => (
                    <div key={i} className="flex items-center justify-between gap-2 py-1">
                      <span className="truncate text-muted-foreground">
                        {line.description} ({line.quantity} ×{' '}
                        {formatCurrency(line.unitAmount, effectiveCurrency, locale)})
                      </span>
                      <span className="font-mono font-medium tabular-nums">
                        {formatCurrency(
                          line.quantity * line.unitAmount,
                          effectiveCurrency,
                          locale,
                        )}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )
          ) : (
            /* Manual / One-Time Mode */
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="text-xs font-medium">{t('admin.invoices.currency')}</span>
                  <select
                    value={manualCurrencyCode}
                    onChange={(e) => setManualCurrencyCode(e.target.value)}
                    className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm"
                  >
                    <option value="USD">USD</option>
                    <option value="EGP">EGP</option>
                    <option value="SAR">SAR</option>
                    <option value="AED">AED</option>
                    <option value="EUR">EUR</option>
                  </select>
                </label>
                <label htmlFor={`${idPrefix}-quantity`} className="block space-y-1">
                  <span className="text-xs font-medium">{t('admin.invoices.quantity')}</span>
                  <Input
                    id={`${idPrefix}-quantity`}
                    type="number"
                    min="1"
                    value={manualQuantity}
                    onChange={(e) => setManualQuantity(e.target.value)}
                  />
                </label>
              </div>
              <label htmlFor={`${idPrefix}-line-desc`} className="block space-y-1">
                <span className="text-xs font-medium">{t('admin.invoices.lineItemDesc')}</span>
                <Input
                  id={`${idPrefix}-line-desc`}
                  value={manualDescription}
                  onChange={(e) => setManualDescription(e.target.value)}
                />
              </label>
              <label htmlFor={`${idPrefix}-unit-amount`} className="block space-y-1">
                <span className="text-xs font-medium">{t('admin.invoices.unitAmount')}</span>
                <Input
                  id={`${idPrefix}-unit-amount`}
                  type="number"
                  min="0"
                  step="0.01"
                  value={manualUnitAmount}
                  onChange={(e) => setManualUnitAmount(e.target.value)}
                />
              </label>
            </div>
          )}

          {/* Shared Tax & Coupon Controls */}
          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="text-xs font-medium">{t('admin.invoices.taxRate')}</span>
              <select
                value={taxRateId}
                onChange={(e) => setTaxRateId(e.target.value)}
                className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm"
              >
                <option value="">{t('admin.invoices.noTax')}</option>
                {taxRates.map((tr) => (
                  <option key={tr.id} value={tr.id}>
                    {tr.name} ({tr.ratePercent}%)
                  </option>
                ))}
              </select>
            </label>

            <label htmlFor={`${idPrefix}-coupon-code`} className="block space-y-1">
              <span className="text-xs font-medium">{t('admin.invoices.couponCodeOptional')}</span>
              <Input
                id={`${idPrefix}-coupon-code`}
                dir="ltr"
                list={`${idPrefix}-coupon-list`}
                value={couponCode}
                onChange={(e) => setCouponCode(e.target.value)}
                placeholder="WELCOME20"
              />
              <datalist id={`${idPrefix}-coupon-list`}>
                {coupons.map((cp) => (
                  <option key={cp.id} value={cp.code}>
                    {cp.name}
                  </option>
                ))}
              </datalist>
            </label>
          </div>

          {/* Live Calculated Summary */}
          <div className="space-y-1 rounded-lg border border-border bg-muted/30 p-3 text-xs">
            <p className="font-semibold">{t('admin.invoices.liveSummaryTitle')}</p>
            <div className="flex justify-between">
              <span className="text-muted-foreground">{t('admin.invoices.subtotal')}</span>
              <span className="font-mono tabular-nums">
                {formatCurrency(liveTotals.subtotalAmount, effectiveCurrency, locale)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">{t('admin.invoices.discounts')}</span>
              <span className="font-mono tabular-nums">
                -{formatCurrency(liveTotals.discountAmount, effectiveCurrency, locale)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">{t('admin.invoices.tax')}</span>
              <span className="font-mono tabular-nums">
                {formatCurrency(liveTotals.taxAmount, effectiveCurrency, locale)}
              </span>
            </div>
            <div className="flex justify-between border-t border-border pt-1.5 text-sm font-semibold">
              <span>{t('admin.invoices.total')}</span>
              <span className="font-mono tabular-nums">
                {formatCurrency(liveTotals.totalAmount, effectiveCurrency, locale)}
              </span>
            </div>
          </div>

          {canFinalize ? (
            <label className="flex cursor-pointer items-center gap-2 text-xs">
              <input
                type="checkbox"
                checked={finalizeImmediately}
                onChange={(e) => setFinalizeImmediately(e.target.checked)}
              />
              <span>{t('admin.invoices.finalizeImmediatelyLabel')}</span>
            </label>
          ) : null}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t('common.actions.cancel')}
          </Button>
          <Button disabled={submitDisabled} onClick={() => void handleSubmit()}>
            {saving
              ? t('common.actions.creating')
              : mode === 'subscription'
                ? finalizeImmediately && canFinalize
                  ? t('admin.invoices.generateAndFinalizeSubmit')
                  : t('admin.invoices.generateSubscriptionSubmit')
                : t('admin.invoices.createDraftSubmit')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
