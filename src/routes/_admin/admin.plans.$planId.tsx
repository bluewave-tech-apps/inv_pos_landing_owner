import { useState } from 'react'
import { createFileRoute, Link, useRouter } from '@tanstack/react-router'
import { ArrowLeft, GitBranchPlus } from 'lucide-react'
import { toast } from 'sonner'
import { useStaffPermission } from '@/components/blocks/admin-shell'
import { StatusBadge } from '@/components/blocks/status-badge'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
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
import { createPlanVersion, getPlanDetailAdmin } from '@/server/functions/plans'

export const Route = createFileRoute('/_admin/admin/plans/$planId')({
  loader: ({ params }) => getPlanDetailAdmin({ data: params.planId }),
  head: ({ loaderData }) => ({
    meta: [{ title: `${loaderData?.name ?? 'Plan'} | BlueWave Control Plane` }],
  }),
  component: AdminPlanDetailPage,
})

function AdminPlanDetailPage() {
  const plan = Route.useLoaderData()
  const router = useRouter()
  const canUpdate = useStaffPermission(PERMISSIONS.PLANS_UPDATE)
  const latestVersion = plan.versions[0]

  const [versionModalOpen, setVersionModalOpen] = useState(false)
  const [changeSummary, setChangeSummary] = useState('')
  const [monthlyPrice, setMonthlyPrice] = useState(
    String(
      latestVersion?.prices.find(
        (p) => p.billingIntervalCode === 'monthly' && p.currencyCode === 'USD',
      )?.unitAmount ?? 99,
    ),
  )
  const [annualPrice, setAnnualPrice] = useState(
    String(
      latestVersion?.prices.find(
        (p) => p.billingIntervalCode === 'annual' && p.currencyCode === 'USD',
      )?.unitAmount ?? 990,
    ),
  )
  const [applyToExisting, setApplyToExisting] = useState(false)
  const [saving, setSaving] = useState(false)

  async function handleCreateVersion() {
    setSaving(true)
    try {
      const res = await createPlanVersion({
        data: {
          planId: plan.id,
          applyToExistingSubscribers: applyToExisting,
          changeSummary,
          prices: [
            {
              billingIntervalCode: 'monthly',
              currencyCode: 'USD',
              unitAmount: Number(monthlyPrice),
            },
            {
              billingIntervalCode: 'annual',
              currencyCode: 'USD',
              unitAmount: Number(annualPrice),
            },
          ],
          features:
            latestVersion?.features.map((f) => ({
              featureId: f.featureId,
              isEnabled: f.isEnabled,
              tierValue: f.tierValue,
              displayLabel: f.displayLabel,
            })) ?? [],
          limits:
            latestVersion?.limits.map((l) => ({
              featureId: l.featureId,
              limitValue: l.limitValue,
              isUnlimited: l.isUnlimited,
            })) ?? [],
        },
      })
      toast.success(`Published non-retroactive version v${res.versionNumber}.`)
      setVersionModalOpen(false)
      setChangeSummary('')
      await router.invalidate()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to create plan version.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-6 text-start">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <Link
            to="/admin/plans"
            className="inline-flex items-center text-xs font-medium text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="me-1 size-3.5" aria-hidden="true" />
            Back to Plans
          </Link>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-semibold tracking-tight">{plan.name}</h1>
            <StatusBadge status={plan.status} />
            <Badge variant="outline" className="font-mono text-xs">
              {plan.code}
            </Badge>
          </div>
        </div>
        {canUpdate ? (
          <Button onClick={() => setVersionModalOpen(true)}>
            <GitBranchPlus className="me-1.5 size-4" aria-hidden="true" />
            Publish New Version
          </Button>
        ) : null}
      </div>

      <div className="space-y-4">
        {plan.versions.map((ver) => (
          <Card key={ver.id} className="surface-hairline">
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <CardTitle className="text-base">Version v{ver.versionNumber}</CardTitle>
                  {ver.isActive ? (
                    <Badge variant="secondary">Active for new signups</Badge>
                  ) : (
                    <Badge variant="outline">Grandfathered</Badge>
                  )}
                </div>
                <CardDescription>
                  Effective from {formatDateTime(ver.effectiveFrom)}
                  {ver.effectiveTo ? ` until ${formatDateTime(ver.effectiveTo)}` : ''}
                </CardDescription>
              </div>
            </CardHeader>
            <CardContent className="grid gap-6 md:grid-cols-3">
              <div>
                <p className="mb-2 text-xs font-semibold text-muted-foreground uppercase">
                  Pricing Matrix
                </p>
                <div className="space-y-1.5 text-sm">
                  {ver.prices.map((pr) => (
                    <div key={pr.id} className="flex justify-between rounded border px-2.5 py-1.5">
                      <span className="text-xs capitalize">{pr.billingIntervalCode}</span>
                      <span className="font-medium tabular-nums">
                        {formatCurrency(pr.unitAmount, pr.currencyCode)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <p className="mb-2 text-xs font-semibold text-muted-foreground uppercase">
                  Included Features
                </p>
                <div className="space-y-1 text-xs">
                  {ver.features.map((f) => (
                    <div key={f.featureId} className="flex justify-between">
                      <span className="font-mono">{f.featureCode}</span>
                      <span>{f.isEnabled ? f.tierValue ?? 'Enabled' : 'Disabled'}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <p className="mb-2 text-xs font-semibold text-muted-foreground uppercase">
                  Numeric Limits
                </p>
                <div className="space-y-1 text-xs">
                  {ver.limits.map((l) => (
                    <div key={l.featureId} className="flex justify-between">
                      <span className="font-mono">{l.featureCode}</span>
                      <span className="tabular-nums">
                        {l.isUnlimited ? 'Unlimited' : (l.limitValue ?? 0)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <Dialog open={versionModalOpen} onOpenChange={setVersionModalOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Publish Non-Retroactive Plan Version</DialogTitle>
            <DialogDescription>
              Preserves all previous versions for existing subscribers unless explicitly toggled.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2 text-start">
            <div className="space-y-1">
              <label className="text-xs font-medium">Change Summary</label>
              <Input
                placeholder="Updated annual tier pricing for Q1"
                value={changeSummary}
                onChange={(e) => setChangeSummary(e.target.value)}
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label className="text-xs font-medium">Monthly Price (USD)</label>
                <Input
                  type="number"
                  value={monthlyPrice}
                  onChange={(e) => setMonthlyPrice(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium">Annual Price (USD)</label>
                <Input
                  type="number"
                  value={annualPrice}
                  onChange={(e) => setAnnualPrice(e.target.value)}
                />
              </div>
            </div>
            <label className="flex items-center gap-2 text-xs">
              <input
                type="checkbox"
                checked={applyToExisting}
                onChange={(e) => setApplyToExisting(e.target.checked)}
              />
              <span>Apply to existing subscribers (default: false — grandfather prior versions)</span>
            </label>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setVersionModalOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={saving || changeSummary.trim().length < 2}
              onClick={() => void handleCreateVersion()}
            >
              {saving ? 'Publishing...' : 'Publish Version'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
