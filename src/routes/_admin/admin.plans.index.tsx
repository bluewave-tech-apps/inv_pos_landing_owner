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
import { DEFAULT_LOCALE, translate, translatePlanField, translateStatus, useI18n } from '@/i18n'
import { PERMISSIONS } from '@/lib/permissions'
import { createPlan, listPlansAdmin } from '@/server/functions/plans'
import type { AdminPlanListItem } from '@/server/functions/plans.server'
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
  const [pricingModel, setPricingModel] = useState<
    'free' | 'trial' | 'fixed' | 'custom_enterprise' | 'usage_based' | 'hybrid'
  >('fixed')
  const [status, setStatus] = useState<PlanStatus>('draft')
  const [monthlyPriceUsd, setMonthlyPriceUsd] = useState('99')
  const [annualPriceUsd, setAnnualPriceUsd] = useState('990')
  const [saving, setSaving] = useState(false)

  async function handleCreate() {
    setSaving(true)
    try {
      await createPlan({
        data: {
          code,
          name,
          slug: slug || name.toLowerCase().replaceAll(/[^a-z0-9]+/g, '-'),
          pricingModel,
          status,
          isPublic: status === 'published',
          trialDays: 14,
          prices: [
            {
              billingIntervalCode: 'monthly',
              currencyCode: 'USD',
              unitAmount: Number(monthlyPriceUsd),
            },
            {
              billingIntervalCode: 'annual',
              currencyCode: 'USD',
              unitAmount: Number(annualPriceUsd),
            },
          ],
        },
      })
      toast.success(t('admin.plans.toastCreated', { name }))
      setOpen(false)
      setCode('')
      setName('')
      setSlug('')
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
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Layers className="size-4 text-primary" aria-hidden="true" />
              {t('admin.plans.createTitle')}
            </DialogTitle>
            <DialogDescription>{t('admin.plans.createDesc')}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2 text-start">
            <div className="grid gap-3 sm:grid-cols-2">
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
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label htmlFor={`${idPrefix}-pricing-model`} className="text-xs font-medium">
                  {t('admin.plans.pricingModel')}
                </label>
                <select
                  id={`${idPrefix}-pricing-model`}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
                  value={pricingModel}
                  onChange={(e) =>
                    setPricingModel(
                      e.target.value as
                        | 'free'
                        | 'trial'
                        | 'fixed'
                        | 'custom_enterprise'
                        | 'usage_based'
                        | 'hybrid',
                    )
                  }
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
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label htmlFor={`${idPrefix}-monthly-usd`} className="text-xs font-medium">
                  {t('admin.plans.monthlyUsd')}
                </label>
                <Input
                  id={`${idPrefix}-monthly-usd`}
                  type="number"
                  value={monthlyPriceUsd}
                  onChange={(e) => setMonthlyPriceUsd(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <label htmlFor={`${idPrefix}-annual-usd`} className="text-xs font-medium">
                  {t('admin.plans.annualUsd')}
                </label>
                <Input
                  id={`${idPrefix}-annual-usd`}
                  type="number"
                  value={annualPriceUsd}
                  onChange={(e) => setAnnualPriceUsd(e.target.value)}
                />
              </div>
            </div>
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
