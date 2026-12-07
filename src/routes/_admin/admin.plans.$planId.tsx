import { createFileRoute, Link, useRouter } from '@tanstack/react-router'
import { ArrowLeft, GitBranchPlus } from 'lucide-react'
import { useId, useState } from 'react'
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
import { DEFAULT_LOCALE, translate, translateInterval, translatePlanField, useI18n } from '@/i18n'
import { formatCurrency, formatDateTime, formatNumber } from '@/lib/format'
import { PERMISSIONS } from '@/lib/permissions'
import { createPlanVersion, getPlanDetailAdmin } from '@/server/functions/plans'

export const Route = createFileRoute('/_admin/admin/plans/$planId')({
  loader: async ({ params, context }) => {
    const plan = await getPlanDetailAdmin({ data: params.planId })
    return { plan, locale: context.locale }
  },
  head: ({ loaderData }) => ({
    meta: [
      {
        title: translate(loaderData?.locale ?? DEFAULT_LOCALE, 'admin.plans.detailMetaTitle', {
          name: loaderData?.plan.name ?? 'Plan',
        }),
      },
    ],
  }),
  component: AdminPlanDetailPage,
})

function AdminPlanDetailPage() {
  const { plan } = Route.useLoaderData()
  const router = useRouter()
  const { locale, t } = useI18n()
  const canUpdate = useStaffPermission(PERMISSIONS.PLANS_UPDATE)
  const idPrefix = useId()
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
      toast.success(t('admin.plans.toastVersionPublished', { version: res.versionNumber }))
      setVersionModalOpen(false)
      setChangeSummary('')
      await router.invalidate()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('admin.plans.toastVersionError'))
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
            <ArrowLeft className="me-1 size-3.5 rtl:rotate-180" aria-hidden="true" />
            {t('admin.plans.backToPlans')}
          </Link>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-semibold tracking-tight">
              {translatePlanField(locale, plan.code, 'name', plan.name)}
            </h1>
            <StatusBadge status={plan.status} />
            <Badge variant="outline" className="font-mono text-xs">
              {plan.code}
            </Badge>
          </div>
        </div>
        {canUpdate ? (
          <Button onClick={() => setVersionModalOpen(true)}>
            <GitBranchPlus className="me-1.5 size-4" aria-hidden="true" />
            {t('admin.plans.publishNewVersion')}
          </Button>
        ) : null}
      </div>

      <div className="space-y-4">
        {plan.versions.map((ver) => (
          <Card key={ver.id} className="surface-hairline">
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <CardTitle className="text-base">
                    {t('admin.plans.versionTitle', { version: ver.versionNumber })}
                  </CardTitle>
                  {ver.isActive ? (
                    <Badge variant="secondary">{t('admin.plans.activeForNew')}</Badge>
                  ) : (
                    <Badge variant="outline">{t('admin.plans.grandfathered')}</Badge>
                  )}
                </div>
                <CardDescription>
                  {t('admin.plans.effectiveFrom', {
                    from: formatDateTime(ver.effectiveFrom, undefined, locale),
                  })}
                  {ver.effectiveTo
                    ? t('admin.plans.effectiveUntil', {
                        to: formatDateTime(ver.effectiveTo, undefined, locale),
                      })
                    : ''}
                </CardDescription>
              </div>
            </CardHeader>
            <CardContent className="grid gap-6 md:grid-cols-3">
              <div>
                <p className="mb-2 text-xs font-semibold text-muted-foreground uppercase">
                  {t('admin.plans.pricingMatrix')}
                </p>
                <div className="space-y-1.5 text-sm">
                  {ver.prices.map((pr) => (
                    <div key={pr.id} className="flex justify-between rounded border px-2.5 py-1.5">
                      <span className="text-xs">
                        {translateInterval(locale, pr.billingIntervalCode)}
                      </span>
                      <span className="font-medium tabular-nums">
                        {formatCurrency(pr.unitAmount, pr.currencyCode, locale)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <p className="mb-2 text-xs font-semibold text-muted-foreground uppercase">
                  {t('admin.plans.includedFeatures')}
                </p>
                <div className="space-y-1 text-xs">
                  {ver.features.map((f) => (
                    <div key={f.featureId} className="flex justify-between">
                      <span className="font-mono">{f.featureCode}</span>
                      <span>
                        {f.isEnabled
                          ? (f.tierValue ?? t('common.statuses.enabled'))
                          : t('common.statuses.disabled')}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <p className="mb-2 text-xs font-semibold text-muted-foreground uppercase">
                  {t('admin.plans.numericLimits')}
                </p>
                <div className="space-y-1 text-xs">
                  {ver.limits.map((l) => (
                    <div key={l.featureId} className="flex justify-between">
                      <span className="font-mono">{l.featureCode}</span>
                      <span className="tabular-nums">
                        {l.isUnlimited
                          ? t('common.units.unlimited')
                          : formatNumber(l.limitValue ?? 0, locale)}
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
            <DialogTitle>{t('admin.plans.modalTitle')}</DialogTitle>
            <DialogDescription>{t('admin.plans.modalDesc')}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2 text-start">
            <div className="space-y-1">
              <label htmlFor={`${idPrefix}-change-summary`} className="text-xs font-medium">
                {t('admin.plans.changeSummary')}
              </label>
              <Input
                id={`${idPrefix}-change-summary`}
                placeholder={t('admin.plans.changeSummaryPlaceholder')}
                value={changeSummary}
                onChange={(e) => setChangeSummary(e.target.value)}
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label htmlFor={`${idPrefix}-monthly-price`} className="text-xs font-medium">
                  {t('admin.plans.monthlyPriceUsd')}
                </label>
                <Input
                  id={`${idPrefix}-monthly-price`}
                  type="number"
                  value={monthlyPrice}
                  onChange={(e) => setMonthlyPrice(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <label htmlFor={`${idPrefix}-annual-price`} className="text-xs font-medium">
                  {t('admin.plans.annualPriceUsd')}
                </label>
                <Input
                  id={`${idPrefix}-annual-price`}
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
              <span>{t('admin.plans.applyToExisting')}</span>
            </label>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setVersionModalOpen(false)}>
              {t('common.actions.cancel')}
            </Button>
            <Button
              disabled={saving || changeSummary.trim().length < 2}
              onClick={() => void handleCreateVersion()}
            >
              {saving ? t('admin.plans.publishing') : t('admin.plans.publishVersion')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
