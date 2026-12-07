import { createFileRoute, Link, useRouter } from '@tanstack/react-router'
import type { ColumnDef } from '@tanstack/react-table'
import { ExternalLink, Layers, Plus } from 'lucide-react'
import { useId, useState } from 'react'
import { toast } from 'sonner'
import { useStaffPermission } from '@/components/blocks/admin-shell'
import { DataTable } from '@/components/blocks/data-table'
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
  translateStatus,
  useI18n,
} from '@/i18n'
import { formatCurrency } from '@/lib/format'
import { PERMISSIONS } from '@/lib/permissions'
import { createPlan, listPlansAdmin } from '@/server/functions/plans'
import type { AdminPlanListItem } from '@/server/functions/plans.server'
import type { PlanPricingModel } from '@/server/plans/plan-validation'
import type { PlanStatus } from '@/types/domain'

export const Route = createFileRoute('/_admin/admin/plans/')({
  loader: async ({ context }) => {
    const res = await listPlansAdmin()
    return { ...res, locale: context.locale }
  },
  head: ({ loaderData }) => ({
    meta: [{ title: translate(loaderData?.locale ?? DEFAULT_LOCALE, 'admin.plans.metaTitle') }],
  }),
  component: AdminPlansListPage,
})

function buildDefaultDraftValue(
  currencies: Array<{ code: string }>,
): PlanVersionDraftValue {
  const defaultCur = currencies.find((c) => c.code === 'USD')?.code ?? currencies[0]?.code ?? 'USD'
  return {
    prices: [
      { billingIntervalCode: 'monthly', currencyCode: defaultCur, unitAmount: 99 },
      { billingIntervalCode: 'annual', currencyCode: defaultCur, unitAmount: 990 },
    ],
    products: [],
    features: [],
    limits: [],
  }
}

function AdminPlansListPage() {
  const data = Route.useLoaderData()
  const router = useRouter()
  const { locale, t } = useI18n()
  const canCreate = useStaffPermission(PERMISSIONS.PLANS_CREATE)
  const idPrefix = useId()

  const [open, setOpen] = useState(false)
  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [slug, setSlug] = useState('')
  const [description, setDescription] = useState('')
  const [pricingModel, setPricingModel] = useState<PlanPricingModel>('fixed')
  const [status, setStatus] = useState<PlanStatus>('draft')
  const [trialDays, setTrialDays] = useState('14')
  const [displayOrder, setDisplayOrder] = useState('0')
  const [isPublic, setIsPublic] = useState(true)
  const [isFeatured, setIsFeatured] = useState(false)
  const [draftValue, setDraftValue] = useState<PlanVersionDraftValue>(() =>
    buildDefaultDraftValue(data.currencies),
  )
  const [saving, setSaving] = useState(false)

  function resetForm() {
    setCode('')
    setName('')
    setSlug('')
    setDescription('')
    setPricingModel('fixed')
    setStatus('draft')
    setTrialDays('14')
    setDisplayOrder('0')
    setIsPublic(true)
    setIsFeatured(false)
    setDraftValue(buildDefaultDraftValue(data.currencies))
  }

  async function handleCreate() {
    setSaving(true)
    try {
      await createPlan({
        data: {
          code,
          name,
          slug: slug || name.toLowerCase().replaceAll(/[^a-z0-9]+/g, '-'),
          description: description.trim() || null,
          pricingModel,
          status,
          isPublic,
          isFeatured,
          trialDays: Math.max(0, Number(trialDays) || 0),
          displayOrder: Math.max(0, Number(displayOrder) || 0),
          prices: draftValue.prices,
          products: draftValue.products,
          features: draftValue.features,
          limits: draftValue.limits,
        },
      })
      toast.success(t('admin.plans.toastCreated', { name }))
      setOpen(false)
      resetForm()
      await router.invalidate()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('admin.plans.toastCreateError'))
    } finally {
      setSaving(false)
    }
  }

  const columns: ColumnDef<AdminPlanListItem>[] = [
    {
      accessorKey: 'name',
      header: t('admin.plans.colPlan'),
      cell: ({ row }) => (
        <div>
          <p className="text-sm font-medium">
            {translatePlanField(locale, row.original.code, 'name', row.original.name)}
          </p>
          <p className="font-mono text-xs text-muted-foreground">
            {row.original.code} &middot;{' '}
            {t('admin.plans.versionsCount', {
              version: row.original.activeVersionNumber ?? 1,
              count: row.original.versionCount,
            })}
          </p>
        </div>
      ),
    },
    {
      accessorKey: 'pricingModel',
      header: t('admin.plans.colModel'),
      cell: ({ row }) => <Badge variant="outline">{row.original.pricingModel}</Badge>,
    },
    {
      id: 'pricing',
      header: t('admin.plans.colPricing'),
      cell: ({ row }) =>
        row.original.priceSummary.length === 0 ? (
          <span className="text-xs text-muted-foreground">—</span>
        ) : (
          <div className="flex flex-wrap gap-1">
            {row.original.priceSummary.slice(0, 3).map((pr, idx) => (
              <Badge key={idx} variant="secondary" className="font-mono text-[10px] tabular-nums">
                {formatCurrency(pr.unitAmount, pr.currencyCode, locale)} /{' '}
                {translateInterval(locale, pr.billingIntervalCode)}
              </Badge>
            ))}
          </div>
        ),
    },
    {
      id: 'scope',
      header: t('admin.plans.colScope'),
      cell: ({ row }) => (
        <div className="space-y-0.5 text-xs">
          <p>
            {t('admin.plans.scopeSummary', {
              products: row.original.productCount,
              features: row.original.featureCount,
              limits: row.original.limitCount,
            })}
          </p>
          <p className="text-[11px] text-muted-foreground">
            {t('admin.plans.subscribersCount', { count: row.original.subscriberCount })}
          </p>
        </div>
      ),
    },
    {
      accessorKey: 'status',
      header: t('admin.plans.colStatus'),
      cell: ({ row }) => <StatusBadge status={row.original.status} />,
    },
    {
      accessorKey: 'isPublic',
      header: t('admin.plans.colVisibility'),
      cell: ({ row }) =>
        row.original.isPublic ? (
          <Badge variant="secondary">{t('common.units.public')}</Badge>
        ) : (
          <span className="text-xs text-muted-foreground">{t('common.units.internal')}</span>
        ),
    },
    {
      id: 'actions',
      header: t('admin.plans.colActions'),
      cell: ({ row }) => (
        <Button size="sm" variant="outline" asChild>
          <Link to="/admin/plans/$planId" params={{ planId: row.original.id }}>
            {t('admin.plans.manageVersions')}
            <ExternalLink className="ms-1.5 size-3.5 rtl:-scale-x-100" aria-hidden="true" />
          </Link>
        </Button>
      ),
    },
  ]

  return (
    <div className="space-y-6 text-start">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{t('admin.plans.title')}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{t('admin.plans.subtitle')}</p>
        </div>
        {canCreate ? (
          <Button onClick={() => setOpen(true)}>
            <Plus className="me-1.5 size-4" aria-hidden="true" />
            {t('admin.plans.newPlan')}
          </Button>
        ) : null}
      </div>

      <DataTable
        columns={columns}
        data={data.items}
        searchPlaceholder={t('admin.plans.searchPlaceholder')}
      />

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Layers className="size-4 text-primary" aria-hidden="true" />
              {t('admin.plans.createTitle')}
            </DialogTitle>
            <DialogDescription>{t('admin.plans.createDesc')}</DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2 text-start">
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1">
                <label htmlFor={`${idPrefix}-code`} className="text-xs font-medium">
                  {t('admin.plans.code')}
                </label>
                <Input
                  id={`${idPrefix}-code`}
                  dir="ltr"
                  placeholder="scale"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <label htmlFor={`${idPrefix}-name`} className="text-xs font-medium">
                  {t('admin.plans.planName')}
                </label>
                <Input
                  id={`${idPrefix}-name`}
                  placeholder="Scale Suite"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <label htmlFor={`${idPrefix}-slug`} className="text-xs font-medium">
                  {t('admin.plans.slug')}
                </label>
                <Input
                  id={`${idPrefix}-slug`}
                  dir="ltr"
                  placeholder="scale"
                  value={slug}
                  onChange={(e) => setSlug(e.target.value)}
                />
              </div>
            </div>

            <div className="space-y-1">
              <label htmlFor={`${idPrefix}-desc`} className="text-xs font-medium">
                {t('admin.plans.description')}
              </label>
              <Textarea
                id={`${idPrefix}-desc`}
                rows={2}
                placeholder={t('admin.plans.descriptionPlaceholder')}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-4">
              <div className="space-y-1">
                <label htmlFor={`${idPrefix}-pricing-model`} className="text-xs font-medium">
                  {t('admin.plans.pricingModel')}
                </label>
                <select
                  id={`${idPrefix}-pricing-model`}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
                  value={pricingModel}
                  onChange={(e) => setPricingModel(e.target.value as PlanPricingModel)}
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
                <label htmlFor={`${idPrefix}-status`} className="text-xs font-medium">
                  {t('admin.plans.status')}
                </label>
                <select
                  id={`${idPrefix}-status`}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
                  value={status}
                  onChange={(e) => setStatus(e.target.value as PlanStatus)}
                >
                  <option value="draft">{translateStatus(locale, 'draft')}</option>
                  <option value="published">{translateStatus(locale, 'published')}</option>
                  <option value="archived">{translateStatus(locale, 'archived')}</option>
                </select>
              </div>
              <div className="space-y-1">
                <label htmlFor={`${idPrefix}-trial`} className="text-xs font-medium">
                  {t('admin.plans.trialDays')}
                </label>
                <Input
                  id={`${idPrefix}-trial`}
                  type="number"
                  min="0"
                  value={trialDays}
                  onChange={(e) => setTrialDays(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <label htmlFor={`${idPrefix}-order`} className="text-xs font-medium">
                  {t('admin.plans.displayOrder')}
                </label>
                <Input
                  id={`${idPrefix}-order`}
                  type="number"
                  min="0"
                  value={displayOrder}
                  onChange={(e) => setDisplayOrder(e.target.value)}
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-5 text-xs">
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={isPublic}
                  onChange={(e) => setIsPublic(e.target.checked)}
                />
                <span>{t('admin.plans.isPublicLabel')}</span>
              </label>
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={isFeatured}
                  onChange={(e) => setIsFeatured(e.target.checked)}
                />
                <span>{t('admin.plans.isFeaturedLabel')}</span>
              </label>
            </div>

            <PlanVersionEditor
              pricingModel={pricingModel}
              currencies={data.currencies}
              billingIntervals={data.billingIntervals}
              publishedProducts={data.publishedProducts}
              activeFeatures={data.activeFeatures}
              value={draftValue}
              onChange={setDraftValue}
            />
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              {t('common.actions.cancel')}
            </Button>
            <Button disabled={saving} onClick={() => void handleCreate()}>
              {saving ? t('common.actions.creating') : t('admin.plans.createPlan')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
