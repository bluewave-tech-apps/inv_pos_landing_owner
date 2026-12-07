import { createFileRoute, useRouter } from '@tanstack/react-router'
import { Receipt } from 'lucide-react'
import { useId, useState } from 'react'
import { toast } from 'sonner'
import { useStaffPermission } from '@/components/blocks/admin-shell'
import { StatusBadge } from '@/components/blocks/status-badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { translateUsageMetricField, useI18n } from '@/i18n'
import { formatCurrency, formatDate, formatDateTime, formatNumber } from '@/lib/format'
import { PERMISSIONS } from '@/lib/permissions'
import {
  generateOverageInvoice,
  getTenantUsageSummary,
  upsertTenantUsageLimit,
} from '@/server/functions/usage'

export const Route = createFileRoute('/_admin/admin/tenants/$tenantId/usage')({
  loader: ({ params }) => getTenantUsageSummary({ data: params.tenantId }),
  component: TenantUsagePage,
})

function TenantUsagePage() {
  const usage = Route.useLoaderData()
  const router = useRouter()
  const { locale, t } = useI18n()
  const canManage = useStaffPermission(PERMISSIONS.USAGE_MANAGE)
  const canInvoice = useStaffPermission(PERMISSIONS.INVOICES_CREATE)
  const idPrefix = useId()

  const [metricId, setMetricId] = useState(usage.metrics[0]?.id ?? '')
  const [hardLimit, setHardLimit] = useState('')
  const [enforcementMode, setEnforcementMode] = useState<'bill_overage' | 'block' | 'notify_only'>(
    'bill_overage',
  )
  const [busy, setBusy] = useState(false)

  async function handleSaveLimit() {
    if (!metricId) return
    setBusy(true)
    try {
      await upsertTenantUsageLimit({
        data: {
          tenantId: usage.tenantId,
          metricId,
          hardLimit: hardLimit ? Number(hardLimit) : null,
          softAlertThresholds: [80, 100],
          enforcementMode,
        },
      })
      toast.success(t('admin.tenants.usageView.toastLimitSaved'))
      await router.invalidate()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('admin.tenants.usageView.toastLimitError'))
    } finally {
      setBusy(false)
    }
  }

  async function handleGenerateOverageInvoice() {
    setBusy(true)
    try {
      const res = await generateOverageInvoice({ data: usage.tenantId })
      if (!res.invoiceId) {
        toast.info(t('admin.tenants.usageView.toastNoOverages'))
      } else {
        toast.success(
          t('admin.tenants.usageView.toastOverageGenerated', {
            amount: formatCurrency(res.totalAmount, usage.defaultCurrencyCode, locale),
          }),
        )
        await router.navigate({
          to: '/admin/invoices/$invoiceId',
          params: { invoiceId: res.invoiceId },
        })
      }
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('admin.tenants.usageView.toastOverageError'),
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-6 text-start">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold">{t('admin.tenants.usageView.title')}</h2>
          <p className="text-xs text-muted-foreground">{t('admin.tenants.usageView.subtitle')}</p>
        </div>
        {canInvoice ? (
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={handleGenerateOverageInvoice}
          >
            <Receipt className="me-1.5 size-3.5" aria-hidden="true" />
            {t('admin.tenants.usageView.billOverages')}
          </Button>
        ) : null}
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        {usage.balances.length === 0 ? (
          <div className="rounded-lg border border-dashed border-border p-6 text-xs text-muted-foreground md:col-span-2">
            {t('admin.tenants.usageView.emptyBalances')}
          </div>
        ) : (
          usage.balances.map((b) => (
            <div
              key={`${b.metricId}:${b.periodStart}`}
              className="space-y-2 rounded-lg border border-border bg-card p-4 text-xs"
            >
              <div className="flex items-center justify-between">
                <p className="text-sm font-semibold">
                  {translateUsageMetricField(locale, b.metricCode, 'name', b.metricName)}
                </p>
                <span className="font-mono text-muted-foreground">{b.metricCode}</span>
              </div>
              <p className="text-muted-foreground">
                {t('admin.tenants.usageView.periodRange', {
                  start: formatDate(b.periodStart, undefined, locale),
                  end: formatDate(b.periodEnd, undefined, locale),
                })}
              </p>
              <div className="grid grid-cols-2 gap-2 pt-1">
                <div>
                  <span className="text-muted-foreground">
                    {t('admin.tenants.usageView.totalConsumed')}
                  </span>{' '}
                  <span className="font-mono font-semibold tabular-nums">
                    {formatNumber(b.totalQuantity, locale)}
                  </span>
                </div>
                <div>
                  <span className="text-muted-foreground">
                    {t('admin.tenants.usageView.includedRemaining')}
                  </span>{' '}
                  <span className="font-mono font-semibold tabular-nums">
                    {formatNumber(b.includedRemaining, locale)}
                  </span>
                </div>
                <div>
                  <span className="text-muted-foreground">
                    {t('admin.tenants.usageView.prepaidRemaining')}
                  </span>{' '}
                  <span className="font-mono font-semibold tabular-nums">
                    {formatNumber(b.prepaidRemaining, locale)}
                  </span>
                </div>
                <div>
                  <span className="text-muted-foreground">
                    {t('admin.tenants.usageView.overageAccrued')}
                  </span>{' '}
                  <span className="font-mono font-semibold tabular-nums">
                    {formatNumber(b.overageQuantity, locale)} (
                    {formatCurrency(b.overageAmount, usage.defaultCurrencyCode, locale)})
                  </span>
                </div>
              </div>
            </div>
          ))
        )}
      </div>

      {canManage ? (
        <div className="space-y-3 rounded-lg border border-border bg-card p-5 text-sm">
          <h3 className="text-sm font-semibold">{t('admin.tenants.usageView.hardLimitTitle')}</h3>
          <div className="flex flex-wrap items-end gap-3">
            <label className="space-y-1">
              <span className="text-xs font-medium">
                {t('admin.tenants.usageView.metricLabel')}
              </span>
              <select
                value={metricId}
                onChange={(e) => setMetricId(e.target.value)}
                className="h-9 rounded-md border border-input bg-background px-2.5 text-sm"
              >
                {usage.metrics.map((m) => (
                  <option key={m.id} value={m.id}>
                    {translateUsageMetricField(locale, m.code, 'name', m.name)}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-xs font-medium">
                {t('admin.tenants.usageView.enforcementModeLabel')}
              </span>
              <select
                value={enforcementMode}
                onChange={(e) =>
                  setEnforcementMode(e.target.value as 'bill_overage' | 'block' | 'notify_only')
                }
                className="h-9 rounded-md border border-input bg-background px-2.5 text-sm"
              >
                <option value="bill_overage">{t('admin.tenants.usageView.modeBillOverage')}</option>
                <option value="block">{t('admin.tenants.usageView.modeBlock')}</option>
                <option value="notify_only">{t('admin.tenants.usageView.modeNotifyOnly')}</option>
              </select>
            </label>
            <label htmlFor={`${idPrefix}-hard-limit`} className="space-y-1">
              <span className="text-xs font-medium">
                {t('admin.tenants.usageView.hardLimitLabel')}
              </span>
              <Input
                id={`${idPrefix}-hard-limit`}
                type="number"
                min="0"
                value={hardLimit}
                onChange={(e) => setHardLimit(e.target.value)}
                placeholder={t('admin.tenants.usageView.hardLimitPlaceholder')}
                className="w-40"
              />
            </label>
            <Button size="sm" disabled={busy} onClick={handleSaveLimit}>
              {t('admin.tenants.usageView.saveLimitBtn')}
            </Button>
          </div>
        </div>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-2 rounded-lg border border-border bg-card p-4 text-xs">
          <h3 className="text-sm font-semibold">
            {t('admin.tenants.usageView.prepaidPackagesTitle')}
          </h3>
          {usage.packages.length === 0 ? (
            <p className="text-muted-foreground">{t('admin.tenants.usageView.noPackages')}</p>
          ) : (
            usage.packages.map((p) => (
              <div key={p.id} className="flex items-center justify-between py-1.5">
                <div>
                  <p className="font-medium">{p.packageName}</p>
                  <p className="text-muted-foreground">
                    {t('admin.tenants.usageView.remainingOf', {
                      remaining: formatNumber(p.remainingUnits, locale),
                      purchased: formatNumber(p.purchasedUnits, locale),
                    })}
                  </p>
                </div>
                <StatusBadge status={p.status} />
              </div>
            ))
          )}
        </div>

        <div className="space-y-2 rounded-lg border border-border bg-card p-4 text-xs">
          <h3 className="text-sm font-semibold">{t('admin.tenants.usageView.alertsTitle')}</h3>
          {usage.alerts.length === 0 ? (
            <p className="text-muted-foreground">{t('admin.tenants.usageView.noAlerts')}</p>
          ) : (
            usage.alerts.map((al) => (
              <div key={al.id} className="flex items-center justify-between py-1.5">
                <span className="font-mono">
                  {t('admin.tenants.usageView.alertReached', {
                    code: al.metricCode,
                    percent: al.thresholdPercent,
                  })}
                </span>
                <span className="text-muted-foreground tabular-nums">
                  {formatDateTime(al.triggeredAt, undefined, locale)}
                </span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  )
}
