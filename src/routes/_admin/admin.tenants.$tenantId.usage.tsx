import { useState } from 'react'
import { createFileRoute, useRouter } from '@tanstack/react-router'
import { Receipt } from 'lucide-react'
import { toast } from 'sonner'
import { useStaffPermission } from '@/components/blocks/admin-shell'
import { StatusBadge } from '@/components/blocks/status-badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { formatCurrency, formatDate, formatDateTime } from '@/lib/format'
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
  const canManage = useStaffPermission(PERMISSIONS.USAGE_MANAGE)
  const canInvoice = useStaffPermission(PERMISSIONS.INVOICES_CREATE)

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
      toast.success('Tenant usage limit updated.')
      await router.invalidate()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to save usage limit.')
    } finally {
      setBusy(false)
    }
  }

  async function handleGenerateOverageInvoice() {
    setBusy(true)
    try {
      const res = await generateOverageInvoice({ data: usage.tenantId })
      if (!res.invoiceId) {
        toast.info('No unbilled overages found for this tenant.')
      } else {
        toast.success(
          `Draft overage invoice generated (${formatCurrency(res.totalAmount, usage.defaultCurrencyCode)}).`,
        )
        await router.navigate({
          to: '/admin/invoices/$invoiceId',
          params: { invoiceId: res.invoiceId },
        })
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to generate overage invoice.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-6 text-start">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold">Tenant Metered Usage &amp; Quotas</h2>
          <p className="text-xs text-muted-foreground">
            Current period consumption, prepaid packages, threshold alerts, and overage billing controls.
          </p>
        </div>
        {canInvoice ? (
          <Button size="sm" variant="outline" disabled={busy} onClick={handleGenerateOverageInvoice}>
            <Receipt className="me-1.5 size-3.5" aria-hidden="true" />
            Bill Unbilled Overages
          </Button>
        ) : null}
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        {usage.balances.length === 0 ? (
          <div className="rounded-lg border border-dashed border-border p-6 text-xs text-muted-foreground md:col-span-2">
            No metered usage events recorded for this tenant yet.
          </div>
        ) : (
          usage.balances.map((b) => (
            <div
              key={`${b.metricId}:${b.periodStart}`}
              className="space-y-2 rounded-lg border border-border bg-card p-4 text-xs"
            >
              <div className="flex items-center justify-between">
                <p className="text-sm font-semibold">{b.metricName}</p>
                <span className="font-mono text-muted-foreground">{b.metricCode}</span>
              </div>
              <p className="text-muted-foreground">
                Period {formatDate(b.periodStart)} &ndash; {formatDate(b.periodEnd)}
              </p>
              <div className="grid grid-cols-2 gap-2 pt-1">
                <div>
                  <span className="text-muted-foreground">Total Consumed:</span>{' '}
                  <span className="font-mono font-semibold tabular-nums">{b.totalQuantity}</span>
                </div>
                <div>
                  <span className="text-muted-foreground">Included Remaining:</span>{' '}
                  <span className="font-mono font-semibold tabular-nums">{b.includedRemaining}</span>
                </div>
                <div>
                  <span className="text-muted-foreground">Prepaid Remaining:</span>{' '}
                  <span className="font-mono font-semibold tabular-nums">{b.prepaidRemaining}</span>
                </div>
                <div>
                  <span className="text-muted-foreground">Overage Accrued:</span>{' '}
                  <span className="font-mono font-semibold tabular-nums">
                    {b.overageQuantity} ({formatCurrency(b.overageAmount, usage.defaultCurrencyCode)})
                  </span>
                </div>
              </div>
            </div>
          ))
        )}
      </div>

      {canManage ? (
        <div className="space-y-3 rounded-lg border border-border bg-card p-5 text-sm">
          <h3 className="text-sm font-semibold">Enforcement &amp; Hard Limit Override</h3>
          <div className="flex flex-wrap items-end gap-3">
            <label className="space-y-1">
              <span className="text-xs font-medium">Metric</span>
              <select
                value={metricId}
                onChange={(e) => setMetricId(e.target.value)}
                className="h-9 rounded-md border border-input bg-background px-2.5 text-sm"
              >
                {usage.metrics.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-xs font-medium">Enforcement Mode</span>
              <select
                value={enforcementMode}
                onChange={(e) =>
                  setEnforcementMode(e.target.value as 'bill_overage' | 'block' | 'notify_only')
                }
                className="h-9 rounded-md border border-input bg-background px-2.5 text-sm"
              >
                <option value="bill_overage">Bill Overage</option>
                <option value="block">Block When Depleted</option>
                <option value="notify_only">Notify Only</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-xs font-medium">Hard Limit (optional)</span>
              <Input
                type="number"
                min="0"
                value={hardLimit}
                onChange={(e) => setHardLimit(e.target.value)}
                placeholder="No hard cap"
                className="w-40"
              />
            </label>
            <Button size="sm" disabled={busy} onClick={handleSaveLimit}>
              Save Limit Policy
            </Button>
          </div>
        </div>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-2 rounded-lg border border-border bg-card p-4 text-xs">
          <h3 className="text-sm font-semibold">Prepaid Packages</h3>
          {usage.packages.length === 0 ? (
            <p className="text-muted-foreground">No prepaid usage packages attached.</p>
          ) : (
            usage.packages.map((p) => (
              <div key={p.id} className="flex items-center justify-between py-1.5">
                <div>
                  <p className="font-medium">{p.packageName}</p>
                  <p className="text-muted-foreground">
                    {p.remainingUnits} / {p.purchasedUnits} remaining
                  </p>
                </div>
                <StatusBadge status={p.status} />
              </div>
            ))
          )}
        </div>

        <div className="space-y-2 rounded-lg border border-border bg-card p-4 text-xs">
          <h3 className="text-sm font-semibold">Triggered Quota Alerts</h3>
          {usage.alerts.length === 0 ? (
            <p className="text-muted-foreground">No threshold alerts triggered.</p>
          ) : (
            usage.alerts.map((al) => (
              <div key={al.id} className="flex items-center justify-between py-1.5">
                <span className="font-mono">
                  {al.metricCode} reached {al.thresholdPercent}%
                </span>
                <span className="text-muted-foreground tabular-nums">
                  {formatDateTime(al.triggeredAt)}
                </span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  )
}
