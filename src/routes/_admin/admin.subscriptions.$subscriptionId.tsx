import { useState } from 'react'
import { createFileRoute, Link, useRouter } from '@tanstack/react-router'
import { ArrowLeft, Pause, Play, RefreshCw, XCircle } from 'lucide-react'
import { toast } from 'sonner'
import { useStaffPermission } from '@/components/blocks/admin-shell'
import { StatusBadge } from '@/components/blocks/status-badge'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { formatCurrency, formatDate, formatDateTime } from '@/lib/format'
import { PERMISSIONS } from '@/lib/permissions'
import {
  cancelSubscription,
  changeSubscriptionPlan,
  getSubscriptionDetail,
  pauseOrResumeSubscription,
} from '@/server/functions/subscriptions'

export const Route = createFileRoute('/_admin/admin/subscriptions/$subscriptionId')({
  loader: ({ params }) => getSubscriptionDetail({ data: params.subscriptionId }),
  head: ({ loaderData }) => ({
    meta: [
      {
        title: `${loaderData?.companyName ?? 'Subscription'} | BlueWave Control Plane`,
      },
    ],
  }),
  component: AdminSubscriptionDetailPage,
})

function AdminSubscriptionDetailPage() {
  const sub = Route.useLoaderData()
  const router = useRouter()
  const canManage = useStaffPermission(PERMISSIONS.SUBSCRIPTIONS_MANAGE)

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
        },
      })
      toast.success(
        timing === 'immediate'
          ? `Plan updated (proration ${formatCurrency(result.prorationAmount, sub.currencyCode)}).`
          : 'Plan change scheduled for period end.',
      )
      await router.invalidate()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to change plan.')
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
      toast.success(action === 'pause' ? 'Subscription paused.' : 'Subscription resumed.')
      await router.invalidate()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to update subscription state.')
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
          ? 'Subscription cancelled immediately.'
          : 'Subscription scheduled to cancel at period end.',
      )
      await router.invalidate()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to cancel subscription.')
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
            <ArrowLeft className="me-1 size-3.5" aria-hidden="true" />
            Back to Subscriptions
          </Link>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-semibold tracking-tight">{sub.companyName}</h1>
            <StatusBadge status={sub.status} />
            <Badge variant="outline" className="font-mono text-xs">
              {sub.planName} &middot; v{sub.planVersionNumber}
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground">
            Tenant{' '}
            <Link to="/admin/tenants/$tenantId" params={{ tenantId: sub.tenantId }} className="underline">
              {sub.tenantCode}
            </Link>{' '}
            &middot; {sub.billingIntervalCode} ({sub.currencyCode}) &middot; Period{' '}
            {formatDate(sub.currentPeriodStart)} &ndash; {formatDate(sub.currentPeriodEnd)}
          </p>
        </div>

        {canManage && sub.status !== 'cancelled' && sub.status !== 'expired' ? (
          <div className="flex flex-wrap gap-2">
            {sub.status === 'paused' ? (
              <Button size="sm" variant="outline" disabled={busy} onClick={() => handlePauseResume('resume')}>
                <Play className="me-1.5 size-3.5" aria-hidden="true" />
                Resume
              </Button>
            ) : (
              <Button size="sm" variant="outline" disabled={busy} onClick={() => handlePauseResume('pause')}>
                <Pause className="me-1.5 size-3.5" aria-hidden="true" />
                Pause
              </Button>
            )}
            <Button
              size="sm"
              variant="outline"
              disabled={busy || sub.cancelAtPeriodEnd}
              onClick={() => handleCancel('period_end')}
            >
              Cancel at Period End
            </Button>
            <Button size="sm" variant="destructive" disabled={busy} onClick={() => handleCancel('immediate')}>
              <XCircle className="me-1.5 size-3.5" aria-hidden="true" />
              Cancel Now
            </Button>
          </div>
        ) : null}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-4 rounded-lg border border-border bg-card p-5">
          <h2 className="text-sm font-semibold">Subscription Line Items</h2>
          <div className="divide-y divide-border text-sm">
            {sub.items.map((item) => (
              <div key={item.id} className="flex items-center justify-between py-2.5">
                <div>
                  <p className="font-medium capitalize">{item.itemType.replaceAll('_', ' ')}</p>
                  <p className="text-xs text-muted-foreground">
                    Qty {item.quantity} &middot; {item.isActive ? 'Active' : 'Inactive'}
                  </p>
                </div>
                <span className="font-mono text-xs font-medium tabular-nums">
                  {formatCurrency(item.unitAmount, sub.currencyCode)}
                </span>
              </div>
            ))}
          </div>
        </div>

        {canManage ? (
          <div className="space-y-4 rounded-lg border border-border bg-card p-5">
            <h2 className="text-sm font-semibold">Upgrade / Downgrade Plan</h2>
            <div className="grid gap-3 text-sm sm:grid-cols-3">
              <label className="space-y-1 sm:col-span-2">
                <span className="text-xs font-medium">Target Plan</span>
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
                <span className="text-xs font-medium">Interval</span>
                <select
                  value={targetInterval}
                  onChange={(e) =>
                    setTargetInterval(
                      e.target.value as 'free' | 'trial' | 'monthly' | 'quarterly' | 'annual' | 'custom',
                    )
                  }
                  className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm"
                >
                  <option value="monthly">Monthly</option>
                  <option value="quarterly">Quarterly</option>
                  <option value="annual">Annual</option>
                </select>
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <select
                value={timing}
                onChange={(e) => setTiming(e.target.value as 'immediate' | 'period_end')}
                className="h-9 rounded-md border border-input bg-background px-2.5 text-sm"
              >
                <option value="immediate">Immediate with Proration</option>
                <option value="period_end">Schedule at Period End</option>
              </select>
              <Button size="sm" disabled={busy} onClick={handlePlanChange}>
                <RefreshCw className="me-1.5 size-3.5" aria-hidden="true" />
                Apply Plan Change
              </Button>
            </div>

            {sub.schedules.length > 0 ? (
              <div className="rounded-md border border-border bg-muted/30 p-3 text-xs">
                <p className="font-medium">Scheduled Changes</p>
                {sub.schedules.map((sch) => (
                  <p key={sch.id} className="mt-1 text-muted-foreground">
                    Effective {formatDate(sch.scheduledEffectiveAt)} &middot; {sch.targetBillingIntervalCode} &middot;{' '}
                    {sch.status}
                  </p>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-3 rounded-lg border border-border bg-card p-5">
          <h2 className="text-sm font-semibold">Plan Change &amp; Proration Log</h2>
          {sub.changes.length === 0 ? (
            <p className="text-xs text-muted-foreground">No plan changes recorded yet.</p>
          ) : (
            <div className="divide-y divide-border text-xs">
              {sub.changes.map((c) => (
                <div key={c.id} className="flex items-center justify-between py-2">
                  <div>
                    <span className="font-medium capitalize">{c.changeType}</span>
                    <p className="text-muted-foreground">{formatDateTime(c.effectiveAt)}</p>
                  </div>
                  <span className="font-mono tabular-nums">
                    {formatCurrency(c.prorationAmount, sub.currencyCode)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="space-y-3 rounded-lg border border-border bg-card p-5">
          <h2 className="text-sm font-semibold">Lifecycle History</h2>
          <div className="divide-y divide-border text-xs">
            {sub.history.map((h) => (
              <div key={h.id} className="py-2">
                <div className="flex items-center justify-between">
                  <span className="font-mono">
                    {h.fromStatus ?? 'none'} &rarr; {h.toStatus}
                  </span>
                  <span className="text-muted-foreground tabular-nums">{formatDateTime(h.createdAt)}</span>
                </div>
                {h.note ? <p className="mt-0.5 text-muted-foreground">{h.note}</p> : null}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
