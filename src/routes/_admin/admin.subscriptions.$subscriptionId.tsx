import { createFileRoute, Link, useRouter } from '@tanstack/react-router'
import { ArrowLeft, Pause, Play, Receipt, RefreshCw, XCircle } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { useStaffPermission } from '@/components/blocks/admin-shell'
import { StatusBadge } from '@/components/blocks/status-badge'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { GenerateInvoiceDialog } from '@/features/billing/generate-invoice-dialog'
import { DEFAULT_LOCALE, translate, translateInterval, translateStatus, useI18n } from '@/i18n'
import { formatCurrency, formatDate, formatDateTime, formatNumber } from '@/lib/format'
import { PERMISSIONS } from '@/lib/permissions'
import { listInvoices } from '@/server/functions/invoices'
import {
  cancelSubscription,
  changeSubscriptionPlan,
  getSubscriptionDetail,
  pauseOrResumeSubscription,
} from '@/server/functions/subscriptions'

export const Route = createFileRoute('/_admin/admin/subscriptions/$subscriptionId')({
  loader: async ({ params, context }) => {
    const [sub, billingCatalog] = await Promise.all([
      getSubscriptionDetail({ data: params.subscriptionId }),
      listInvoices().catch(() => null),
    ])
    return { sub, billingCatalog, locale: context.locale }
  },
  head: ({ loaderData }) => ({
    meta: [
      {
        title: translate(
          loaderData?.locale ?? DEFAULT_LOCALE,
          'admin.subscriptions.detailMetaTitle',
          {
            company: loaderData?.sub.companyName ?? 'Subscription',
          },
        ),
      },
    ],
  }),
  component: AdminSubscriptionDetailPage,
})

function AdminSubscriptionDetailPage() {
  const { sub, billingCatalog } = Route.useLoaderData()
  const router = useRouter()
  const { locale, t } = useI18n()
  const canManage = useStaffPermission(PERMISSIONS.SUBSCRIPTIONS_MANAGE)
  const canCreateInvoice = useStaffPermission(PERMISSIONS.INVOICES_CREATE)

  const [targetPlanId, setTargetPlanId] = useState(
    sub.availablePlans.find((p) => p.planId !== sub.planId)?.planId ?? sub.planId,
  )
  const [targetInterval, setTargetInterval] = useState<
    'free' | 'trial' | 'monthly' | 'quarterly' | 'annual' | 'custom'
  >(
    (sub.billingIntervalCode as 'free' | 'trial' | 'monthly' | 'quarterly' | 'annual' | 'custom') ||
      'monthly',
  )
  const [timing, setTiming] = useState<'immediate' | 'period_end'>('immediate')
  const [generateProrationInvoice, setGenerateProrationInvoice] = useState(false)
  const [invoiceModalOpen, setInvoiceModalOpen] = useState(false)
  const [busy, setBusy] = useState(false)

  async function handlePlanChange() {
    const selectedPlan = sub.availablePlans.find((p) => p.planId === targetPlanId)
    setBusy(true)
    try {
      const result = await changeSubscriptionPlan({
        data: {
          subscriptionId: sub.id,
          targetPlanId,
          targetPlanVersionId: selectedPlan?.planVersionId,
          targetBillingIntervalCode: targetInterval,
          timing,
          prorationBehavior: 'create_prorations',
          generateProrationInvoice: timing === 'immediate' && generateProrationInvoice,
        },
      })
      toast.success(
        timing === 'immediate'
          ? t('admin.subscriptions.toastPlanUpdatedImmediate', {
              amount: formatCurrency(result.prorationAmount, sub.currencyCode, locale),
            })
          : t('admin.subscriptions.toastPlanScheduled'),
      )
      await router.invalidate()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('admin.subscriptions.toastPlanError'))
    } finally {
      setBusy(false)
    }
  }

  async function handlePauseResume(action: 'pause' | 'resume') {
    setBusy(true)
    try {
      await pauseOrResumeSubscription({
        data: {
          subscriptionId: sub.id,
          action,
          reason: action === 'pause' ? 'Paused from control plane' : 'Resumed from control plane',
        },
      })
      toast.success(
        action === 'pause'
          ? t('admin.subscriptions.toastPaused')
          : t('admin.subscriptions.toastResumed'),
      )
      await router.invalidate()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('admin.subscriptions.toastPauseError'))
    } finally {
      setBusy(false)
    }
  }

  async function handleCancel(cancelMode: 'immediate' | 'period_end') {
    setBusy(true)
    try {
      await cancelSubscription({
        data: {
          subscriptionId: sub.id,
          cancelMode,
          reasonCode: 'admin_action',
          reasonNote: `Cancelled (${cancelMode}) from control plane`,
        },
      })
      toast.success(
        cancelMode === 'immediate'
          ? t('admin.subscriptions.toastCancelledNow')
          : t('admin.subscriptions.toastCancelledPeriodEnd'),
      )
      await router.invalidate()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('admin.subscriptions.toastCancelError'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-6 text-start">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <Link
            to="/admin/subscriptions"
            className="inline-flex items-center text-xs font-medium text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="me-1 size-3.5 rtl:rotate-180" aria-hidden="true" />
            {t('admin.subscriptions.backToList')}
          </Link>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-semibold tracking-tight">{sub.companyName}</h1>
            <StatusBadge status={sub.status} />
            <Badge variant="outline" className="font-mono text-xs">
              {sub.planName} &middot; v{sub.planVersionNumber}
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground">
            {t('admin.subscriptions.tenantMetaPrefix')}
            <Link
              to="/admin/tenants/$tenantId"
              params={{ tenantId: sub.tenantId }}
              className="underline"
            >
              {sub.tenantCode}
            </Link>
            {t('admin.subscriptions.tenantMetaPeriod', {
              interval: translateInterval(locale, sub.billingIntervalCode),
              currency: sub.currencyCode,
              start: formatDate(sub.currentPeriodStart, undefined, locale),
              end: formatDate(sub.currentPeriodEnd, undefined, locale),
            })}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {canCreateInvoice && billingCatalog ? (
            <Button size="sm" onClick={() => setInvoiceModalOpen(true)}>
              <Receipt className="me-1.5 size-3.5" aria-hidden="true" />
              {t('admin.subscriptions.generateInvoiceBtn')}
            </Button>
          ) : null}
          {canManage && sub.status !== 'cancelled' && sub.status !== 'expired' ? (
            <>
              {sub.status === 'paused' ? (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => handlePauseResume('resume')}
                >
                  <Play className="me-1.5 size-3.5" aria-hidden="true" />
                  {t('admin.subscriptions.resume')}
                </Button>
              ) : (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => handlePauseResume('pause')}
                >
                  <Pause className="me-1.5 size-3.5" aria-hidden="true" />
                  {t('admin.subscriptions.pause')}
                </Button>
              )}
              <Button
                size="sm"
                variant="outline"
                disabled={busy || sub.cancelAtPeriodEnd}
                onClick={() => handleCancel('period_end')}
              >
                {t('admin.subscriptions.cancelAtPeriodEnd')}
              </Button>
              <Button
                size="sm"
                variant="destructive"
                disabled={busy}
                onClick={() => handleCancel('immediate')}
              >
                <XCircle className="me-1.5 size-3.5" aria-hidden="true" />
                {t('admin.subscriptions.cancelNow')}
              </Button>
            </>
          ) : null}
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-4 rounded-lg border border-border bg-card p-5">
          <h2 className="text-sm font-semibold">{t('admin.subscriptions.lineItemsTitle')}</h2>
          <div className="divide-y divide-border text-sm">
            {sub.items.map((item) => (
              <div key={item.id} className="flex items-center justify-between py-2.5">
                <div>
                  <p className="font-medium capitalize">{item.itemType.replaceAll('_', ' ')}</p>
                  <p className="text-xs text-muted-foreground">
                    {t('admin.subscriptions.qtyLabel', {
                      qty: formatNumber(item.quantity, locale),
                      state: item.isActive
                        ? t('common.statuses.active')
                        : t('common.statuses.inactive'),
                    })}
                  </p>
                </div>
                <span className="font-mono text-xs font-medium tabular-nums">
                  {formatCurrency(item.unitAmount, sub.currencyCode, locale)}
                </span>
              </div>
            ))}
          </div>

          {sub.includedProducts.length > 0 ? (
            <div className="space-y-2 border-t border-border pt-4">
              <p className="text-xs font-semibold text-muted-foreground uppercase">
                {t('admin.subscriptions.includedProductsTitle')}
              </p>
              <div className="space-y-2">
                {sub.includedProducts.map((prod) => (
                  <div key={prod.productId} className="rounded-md border border-border p-2.5 text-xs">
                    <p className="font-medium">{prod.productName}</p>
                    {prod.modules.length > 0 ? (
                      <div className="mt-1 flex flex-wrap gap-1">
                        {prod.modules
                          .filter((m) => m.isEnabled || m.isCore)
                          .map((m) => (
                            <Badge key={m.moduleId} variant="secondary" className="text-[10px]">
                              {m.moduleName}
                            </Badge>
                          ))}
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </div>

        {canManage ? (
          <div className="space-y-4 rounded-lg border border-border bg-card p-5">
            <h2 className="text-sm font-semibold">{t('admin.subscriptions.upgradeTitle')}</h2>
            <div className="grid gap-3 text-sm sm:grid-cols-3">
              <label className="space-y-1 sm:col-span-2">
                <span className="text-xs font-medium">{t('admin.subscriptions.targetPlan')}</span>
                <select
                  value={targetPlanId}
                  onChange={(e) => setTargetPlanId(e.target.value)}
                  className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm"
                >
                  {sub.availablePlans.map((p) => (
                    <option key={p.planId} value={p.planId}>
                      {p.planName} (v{p.versionNumber})
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-xs font-medium">{t('admin.subscriptions.interval')}</span>
                <select
                  value={targetInterval}
                  onChange={(e) =>
                    setTargetInterval(
                      e.target.value as
                        | 'free'
                        | 'trial'
                        | 'monthly'
                        | 'quarterly'
                        | 'annual'
                        | 'custom',
                    )
                  }
                  className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm"
                >
                  <option value="monthly">{translateInterval(locale, 'monthly')}</option>
                  <option value="quarterly">{translateInterval(locale, 'quarterly')}</option>
                  <option value="annual">{translateInterval(locale, 'annual')}</option>
                </select>
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <select
                value={timing}
                onChange={(e) => setTiming(e.target.value as 'immediate' | 'period_end')}
                className="h-9 rounded-md border border-input bg-background px-2.5 text-sm"
              >
                <option value="immediate">{t('admin.subscriptions.immediateProration')}</option>
                <option value="period_end">{t('admin.subscriptions.schedulePeriodEnd')}</option>
              </select>
              <Button size="sm" disabled={busy} onClick={handlePlanChange}>
                <RefreshCw className="me-1.5 size-3.5" aria-hidden="true" />
                {t('admin.subscriptions.applyPlanChange')}
              </Button>
            </div>

            {timing === 'immediate' ? (
              <label className="flex cursor-pointer items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={generateProrationInvoice}
                  onChange={(e) => setGenerateProrationInvoice(e.target.checked)}
                />
                <span>{t('admin.subscriptions.generateProrationInvoiceLabel')}</span>
              </label>
            ) : null}

            {sub.schedules.length > 0 ? (
              <div className="rounded-md border border-border bg-muted/30 p-3 text-xs">
                <p className="font-medium">{t('admin.subscriptions.scheduledChanges')}</p>
                {sub.schedules.map((sch) => (
                  <p key={sch.id} className="mt-1 text-muted-foreground">
                    {t('admin.subscriptions.scheduledItem', {
                      date: formatDate(sch.scheduledEffectiveAt, undefined, locale),
                      interval: translateInterval(locale, sch.targetBillingIntervalCode),
                      status: translateStatus(locale, sch.status),
                    })}
                  </p>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      {/* Linked Invoices */}
      <div className="space-y-3 rounded-lg border border-border bg-card p-5">
        <h2 className="text-sm font-semibold">{t('admin.subscriptions.linkedInvoicesTitle')}</h2>
        {sub.invoices.length === 0 ? (
          <p className="text-xs text-muted-foreground">{t('admin.subscriptions.noInvoicesYet')}</p>
        ) : (
          <div className="divide-y divide-border text-xs">
            {sub.invoices.map((inv) => (
              <div key={inv.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <div className="flex items-center gap-2">
                  <span className="font-mono font-semibold">
                    {inv.invoiceNumber ?? t('common.units.draft')}
                  </span>
                  <StatusBadge status={inv.status} />
                  <span className="text-muted-foreground">
                    {formatDate(inv.issuedAt ?? inv.createdAt, undefined, locale)}
                  </span>
                </div>
                <div className="flex items-center gap-3">
                  <span className="font-mono tabular-nums">
                    {formatCurrency(inv.totalAmount, inv.currencyCode, locale)}
                  </span>
                  <Button asChild size="sm" variant="outline">
                    <Link to="/admin/invoices/$invoiceId" params={{ invoiceId: inv.id }}>
                      {t('common.actions.open')}
                    </Link>
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-3 rounded-lg border border-border bg-card p-5">
          <h2 className="text-sm font-semibold">{t('admin.subscriptions.prorationLogTitle')}</h2>
          {sub.changes.length === 0 ? (
            <p className="text-xs text-muted-foreground">{t('admin.subscriptions.noChangesYet')}</p>
          ) : (
            <div className="divide-y divide-border text-xs">
              {sub.changes.map((c) => (
                <div key={c.id} className="flex items-center justify-between py-2">
                  <div>
                    <span className="font-medium capitalize">{c.changeType}</span>
                    <p className="text-muted-foreground">
                      {formatDateTime(c.effectiveAt, undefined, locale)}
                    </p>
                  </div>
                  <span className="font-mono tabular-nums">
                    {formatCurrency(c.prorationAmount, sub.currencyCode, locale)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="space-y-3 rounded-lg border border-border bg-card p-5">
          <h2 className="text-sm font-semibold">{t('admin.subscriptions.lifecycleTitle')}</h2>
          <div className="divide-y divide-border text-xs">
            {sub.history.map((h) => (
              <div key={h.id} className="py-2">
                <div className="flex items-center justify-between">
                  <span className="font-mono">
                    {h.fromStatus ? translateStatus(locale, h.fromStatus) : t('common.units.none')}{' '}
                    &rarr; {translateStatus(locale, h.toStatus)}
                  </span>
                  <span className="text-muted-foreground tabular-nums">
                    {formatDateTime(h.createdAt, undefined, locale)}
                  </span>
                </div>
                {h.note ? <p className="mt-0.5 text-muted-foreground">{h.note}</p> : null}
              </div>
            ))}
          </div>
        </div>
      </div>

      {billingCatalog ? (
        <GenerateInvoiceDialog
          open={invoiceModalOpen}
          onOpenChange={setInvoiceModalOpen}
          tenants={billingCatalog.tenants}
          taxRates={billingCatalog.taxRates}
          coupons={billingCatalog.coupons}
          lockedTenantId={sub.tenantId}
          lockedSubscriptionId={sub.id}
          onCreated={async () => {
            await router.invalidate()
          }}
        />
      ) : null}
    </div>
  )
}
