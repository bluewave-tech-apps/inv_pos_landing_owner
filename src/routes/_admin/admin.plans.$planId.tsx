import { createFileRoute, Link, useRouter } from '@tanstack/react-router'
import { ArrowLeft, GitBranchPlus, Pencil, Settings2 } from 'lucide-react'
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
import { Textarea } from '@/components/ui/textarea'
import {
  PlanVersionEditor,
  type PlanVersionDraftValue,
} from '@/features/plans/plan-version-editor'
import {
  DEFAULT_LOCALE,
  translate,
  translateInterval,
  translatePlanField,
  translateProductField,
  translateStatus,
  useI18n,
} from '@/i18n'
import { formatCurrency, formatDateTime, formatNumber } from '@/lib/format'
import { PERMISSIONS } from '@/lib/permissions'
import {
  createPlanVersion,
  getPlanDetailAdmin,
  updateDraftPlanVersion,
  updatePlanMetadata,
} from '@/server/functions/plans'
import type { AdminPlanDetail } from '@/server/functions/plans.server'
import type { PlanPricingModel } from '@/server/plans/plan-validation'
import type { PlanStatus } from '@/types/domain'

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

function buildDraftValueFromVersion(
  ver: AdminPlanDetail['versions'][number] | undefined,
): PlanVersionDraftValue {
  if (!ver) {
    return { prices: [], products: [], features: [], limits: [] }
  }
  return {
    prices: ver.prices.map((p) => ({
      billingIntervalCode:
        p.billingIntervalCode as PlanVersionDraftValue['prices'][number]['billingIntervalCode'],
      currencyCode: p.currencyCode,
      unitAmount: p.unitAmount,
    })),
    products: ver.products.map((prod) => ({
      productId: prod.productId,
      moduleIds: prod.modules.filter((m) => m.isEnabled || m.isCore).map((m) => m.moduleId),
    })),
    features: ver.features.map((f) => ({
      featureId: f.featureId,
      isEnabled: f.isEnabled,
      tierValue: f.tierValue,
      displayLabel: f.displayLabel,
    })),
    limits: ver.limits.map((l) => ({
      featureId: l.featureId,
      limitValue: l.limitValue,
      isUnlimited: l.isUnlimited,
    })),
  }
}

function AdminPlanDetailPage() {
  const { plan } = Route.useLoaderData()
  const router = useRouter()
  const { locale, t } = useI18n()
  const canUpdate = useStaffPermission(PERMISSIONS.PLANS_UPDATE)
  const idPrefix = useId()
  const latestVersion = plan.versions[0]

  // New version modal
  const [versionModalOpen, setVersionModalOpen] = useState(false)
  const [changeSummary, setChangeSummary] = useState('')
  const [applyToExisting, setApplyToExisting] = useState(false)
  const [newVersionDraft, setNewVersionDraft] = useState<PlanVersionDraftValue>(() =>
    buildDraftValueFromVersion(latestVersion),
  )

  // Edit draft v1 modal
  const [draftModalOpen, setDraftModalOpen] = useState(false)
  const [editDraftValue, setEditDraftValue] = useState<PlanVersionDraftValue>(() =>
    buildDraftValueFromVersion(latestVersion),
  )

  // Metadata modal
  const [metaModalOpen, setMetaModalOpen] = useState(false)
  const [metaName, setMetaName] = useState(plan.name)
  const [metaDesc, setMetaDesc] = useState(plan.description ?? '')
  const [metaModel, setMetaModel] = useState<PlanPricingModel>(plan.pricingModel)
  const [metaStatus, setMetaStatus] = useState<PlanStatus>(plan.status)
  const [metaTrialDays, setMetaTrialDays] = useState(String(plan.trialDays))
  const [metaDisplayOrder, setMetaDisplayOrder] = useState(String(plan.displayOrder))
  const [metaIsPublic, setMetaIsPublic] = useState(plan.isPublic)
  const [metaIsFeatured, setMetaIsFeatured] = useState(plan.isFeatured)

  const [saving, setSaving] = useState(false)

  function openVersionModal() {
    setNewVersionDraft(buildDraftValueFromVersion(latestVersion))
    setChangeSummary('')
    setApplyToExisting(false)
    setVersionModalOpen(true)
  }

  function openDraftModal() {
    setEditDraftValue(buildDraftValueFromVersion(latestVersion))
    setDraftModalOpen(true)
  }

  function openMetaModal() {
    setMetaName(plan.name)
    setMetaDesc(plan.description ?? '')
    setMetaModel(plan.pricingModel)
    setMetaStatus(plan.status)
    setMetaTrialDays(String(plan.trialDays))
    setMetaDisplayOrder(String(plan.displayOrder))
    setMetaIsPublic(plan.isPublic)
    setMetaIsFeatured(plan.isFeatured)
    setMetaModalOpen(true)
  }

  async function handleSaveMetadata() {
    setSaving(true)
    try {
      await updatePlanMetadata({
        data: {
          planId: plan.id,
          name: metaName,
          description: metaDesc.trim() || null,
          pricingModel: metaModel,
          status: metaStatus,
          trialDays: Math.max(0, Number(metaTrialDays) || 0),
          displayOrder: Math.max(0, Number(metaDisplayOrder) || 0),
          isPublic: metaIsPublic,
          isFeatured: metaIsFeatured,
        },
      })
      toast.success(t('admin.plans.toastMetadataUpdated'))
      setMetaModalOpen(false)
      await router.invalidate()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('admin.plans.toastMetadataError'))
    } finally {
      setSaving(false)
    }
  }

  async function handleSaveDraftVersion() {
    if (!latestVersion) return
    setSaving(true)
    try {
      await updateDraftPlanVersion({
        data: {
          planId: plan.id,
          planVersionId: latestVersion.id,
          prices: editDraftValue.prices,
          products: editDraftValue.products,
          features: editDraftValue.features,
          limits: editDraftValue.limits,
        },
      })
      toast.success(t('admin.plans.toastDraftUpdated'))
      setDraftModalOpen(false)
      await router.invalidate()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('admin.plans.toastDraftUpdateError'))
    } finally {
      setSaving(false)
    }
  }

  async function handleCreateVersion() {
    setSaving(true)
    try {
      const res = await createPlanVersion({
        data: {
          planId: plan.id,
          applyToExistingSubscribers: applyToExisting,
          changeSummary,
          prices: newVersionDraft.prices,
          products: newVersionDraft.products,
          features: newVersionDraft.features,
          limits: newVersionDraft.limits,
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
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-semibold tracking-tight">
              {translatePlanField(locale, plan.code, 'name', plan.name)}
            </h1>
            <StatusBadge status={plan.status} />
            <Badge variant="outline" className="font-mono text-xs">
              {plan.code}
            </Badge>
            <Badge variant="secondary" className="text-xs">
              {plan.pricingModel}
            </Badge>
            <Badge variant="outline" className="text-xs">
              {t('admin.plans.subscribersCount', { count: plan.subscriberCount })}
            </Badge>
          </div>
          {plan.description ? (
            <p className="text-sm text-muted-foreground">{plan.description}</p>
          ) : null}
        </div>
        {canUpdate ? (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={openMetaModal}>
              <Settings2 className="me-1.5 size-4" aria-hidden="true" />
              {t('admin.plans.editMetadata')}
            </Button>
            {plan.canEditDraftInPlace ? (
              <Button variant="outline" onClick={openDraftModal}>
                <Pencil className="me-1.5 size-4" aria-hidden="true" />
                {t('admin.plans.editDraftVersion')}
              </Button>
            ) : null}
            <Button onClick={openVersionModal}>
              <GitBranchPlus className="me-1.5 size-4" aria-hidden="true" />
              {t('admin.plans.publishNewVersion')}
            </Button>
          </div>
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
            <CardContent className="grid gap-6 md:grid-cols-2 lg:grid-cols-4">
              <div>
                <p className="mb-2 text-xs font-semibold text-muted-foreground uppercase">
                  {t('admin.plans.pricingMatrix')}
                </p>
                {ver.prices.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    {t('admin.plans.noPricesConfigured')}
                  </p>
                ) : (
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
                )}
              </div>

              <div>
                <p className="mb-2 text-xs font-semibold text-muted-foreground uppercase">
                  {t('admin.plans.includedProducts')}
                </p>
                {ver.products.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    {t('admin.plans.noProductsAssigned')}
                  </p>
                ) : (
                  <div className="space-y-2 text-xs">
                    {ver.products.map((prod) => (
                      <div key={prod.productId} className="rounded border p-2">
                        <p className="font-medium">
                          {translateProductField(locale, prod.productCode, 'name', prod.productName)}
                        </p>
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
                )}
              </div>

              <div>
                <p className="mb-2 text-xs font-semibold text-muted-foreground uppercase">
                  {t('admin.plans.includedFeatures')}
                </p>
                {ver.features.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    {t('admin.plans.noFeaturesAssigned')}
                  </p>
                ) : (
                  <div className="space-y-1 text-xs">
                    {ver.features.map((f) => (
                      <div key={f.featureId} className="flex justify-between gap-2">
                        <span className="font-mono">{f.featureCode}</span>
                        <span>
                          {f.isEnabled
                            ? (f.tierValue ?? f.displayLabel ?? t('common.statuses.enabled'))
                            : t('common.statuses.disabled')}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <p className="mb-2 text-xs font-semibold text-muted-foreground uppercase">
                  {t('admin.plans.numericLimits')}
                </p>
                {ver.limits.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    {t('admin.plans.noLimitsAssigned')}
                  </p>
                ) : (
                  <div className="space-y-1 text-xs">
                    {ver.limits.map((l) => (
                      <div key={l.featureId} className="flex justify-between gap-2">
                        <span className="font-mono">{l.featureCode}</span>
                        <span className="tabular-nums">
                          {l.isUnlimited
                            ? t('common.units.unlimited')
                            : formatNumber(l.limitValue ?? 0, locale)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Edit Metadata Dialog */}
      <Dialog open={metaModalOpen} onOpenChange={setMetaModalOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{t('admin.plans.metadataModalTitle')}</DialogTitle>
            <DialogDescription>{t('admin.plans.metadataModalDesc')}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2 text-start">
            <div className="space-y-1">
              <label htmlFor={`${idPrefix}-meta-name`} className="text-xs font-medium">
                {t('admin.plans.planName')}
              </label>
              <Input
                id={`${idPrefix}-meta-name`}
                value={metaName}
                onChange={(e) => setMetaName(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <label htmlFor={`${idPrefix}-meta-desc`} className="text-xs font-medium">
                {t('admin.plans.description')}
              </label>
              <Textarea
                id={`${idPrefix}-meta-desc`}
                rows={2}
                value={metaDesc}
                onChange={(e) => setMetaDesc(e.target.value)}
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label htmlFor={`${idPrefix}-meta-model`} className="text-xs font-medium">
                  {t('admin.plans.pricingModel')}
                </label>
                <select
                  id={`${idPrefix}-meta-model`}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
                  value={metaModel}
                  onChange={(e) => setMetaModel(e.target.value as PlanPricingModel)}
                >
                  <option value="fixed">fixed</option>
                  <option value="hybrid">hybrid</option>
                  <option value="usage_based">usage_based</option>
                  <option value="custom_enterprise">custom_enterprise</option>
                  <option value="trial">trial</option>
                  <option value="free">free</option>
                </select>
              </div>
              <div className="space-y-1">
                <label htmlFor={`${idPrefix}-meta-status`} className="text-xs font-medium">
                  {t('admin.plans.status')}
                </label>
                <select
                  id={`${idPrefix}-meta-status`}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
                  value={metaStatus}
                  onChange={(e) => setMetaStatus(e.target.value as PlanStatus)}
                >
                  <option value="draft">{translateStatus(locale, 'draft')}</option>
                  <option value="published">{translateStatus(locale, 'published')}</option>
                  <option value="archived">{translateStatus(locale, 'archived')}</option>
                </select>
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label htmlFor={`${idPrefix}-meta-trial`} className="text-xs font-medium">
                  {t('admin.plans.trialDays')}
                </label>
                <Input
                  id={`${idPrefix}-meta-trial`}
                  type="number"
                  min="0"
                  value={metaTrialDays}
                  onChange={(e) => setMetaTrialDays(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <label htmlFor={`${idPrefix}-meta-order`} className="text-xs font-medium">
                  {t('admin.plans.displayOrder')}
                </label>
                <Input
                  id={`${idPrefix}-meta-order`}
                  type="number"
                  min="0"
                  value={metaDisplayOrder}
                  onChange={(e) => setMetaDisplayOrder(e.target.value)}
                />
              </div>
            </div>
            <div className="flex flex-wrap gap-4 text-xs">
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={metaIsPublic}
                  onChange={(e) => setMetaIsPublic(e.target.checked)}
                />
                <span>{t('admin.plans.isPublicLabel')}</span>
              </label>
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={metaIsFeatured}
                  onChange={(e) => setMetaIsFeatured(e.target.checked)}
                />
                <span>{t('admin.plans.isFeaturedLabel')}</span>
              </label>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setMetaModalOpen(false)}>
              {t('common.actions.cancel')}
            </Button>
            <Button disabled={saving} onClick={() => void handleSaveMetadata()}>
              {saving ? t('common.actions.saving') : t('admin.plans.saveMetadata')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Edit Draft v1 Dialog */}
      <Dialog open={draftModalOpen} onOpenChange={setDraftModalOpen}>
        <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{t('admin.plans.draftModalTitle')}</DialogTitle>
            <DialogDescription>{t('admin.plans.draftModalDesc')}</DialogDescription>
          </DialogHeader>
          <div className="py-2">
            <PlanVersionEditor
              pricingModel={plan.pricingModel}
              currencies={plan.currencies}
              billingIntervals={plan.billingIntervals}
              publishedProducts={plan.publishedProducts}
              activeFeatures={plan.allFeatures}
              value={editDraftValue}
              onChange={setEditDraftValue}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDraftModalOpen(false)}>
              {t('common.actions.cancel')}
            </Button>
            <Button disabled={saving} onClick={() => void handleSaveDraftVersion()}>
              {saving ? t('common.actions.saving') : t('admin.plans.saveDraftVersion')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Publish New Version Dialog */}
      <Dialog open={versionModalOpen} onOpenChange={setVersionModalOpen}>
        <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{t('admin.plans.modalTitle')}</DialogTitle>
            <DialogDescription>{t('admin.plans.modalDesc')}</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2 text-start">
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

            <PlanVersionEditor
              pricingModel={plan.pricingModel}
              currencies={plan.currencies}
              billingIntervals={plan.billingIntervals}
              publishedProducts={plan.publishedProducts}
              activeFeatures={plan.allFeatures}
              value={newVersionDraft}
              onChange={setNewVersionDraft}
            />

            <label className="flex cursor-pointer items-center gap-2 text-xs">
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
