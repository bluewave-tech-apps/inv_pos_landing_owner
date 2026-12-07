import { createFileRoute, useRouter } from '@tanstack/react-router'
import type { ColumnDef } from '@tanstack/react-table'
import { Plus } from 'lucide-react'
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
import {
  DEFAULT_LOCALE,
  translate,
  translateAddonField,
  translateFeatureField,
  translateInterval,
  useI18n,
} from '@/i18n'
import { formatCurrency } from '@/lib/format'
import { PERMISSIONS } from '@/lib/permissions'
import { listPlanAddonsAdmin, upsertPlanAddon } from '@/server/functions/plans'
import type { AdminPlanAddonItem } from '@/server/functions/plans.server'

export const Route = createFileRoute('/_admin/admin/addons')({
  loader: async ({ context }) => {
    const res = await listPlanAddonsAdmin()
    return { ...res, locale: context.locale }
  },
  head: ({ loaderData }) => ({
    meta: [{ title: translate(loaderData?.locale ?? DEFAULT_LOCALE, 'admin.addons.metaTitle') }],
  }),
  component: AdminAddonsPage,
})

function AdminAddonsPage() {
  const data = Route.useLoaderData()
  const router = useRouter()
  const { locale, t } = useI18n()
  const canUpdate = useStaffPermission(PERMISSIONS.PLANS_UPDATE)
  const idPrefix = useId()

  const [open, setOpen] = useState(false)
  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [featureId, setFeatureId] = useState('')
  const [quantityIncrement, setQuantityIncrement] = useState('5')
  const [monthlyPriceUsd, setMonthlyPriceUsd] = useState('29')
  const [saving, setSaving] = useState(false)

  async function handleSave() {
    setSaving(true)
    try {
      await upsertPlanAddon({
        data: {
          code,
          name,
          featureId: featureId || null,
          quantityIncrement: quantityIncrement ? Number(quantityIncrement) : null,
          isPublic: true,
          isActive: true,
          prices: [
            {
              billingIntervalCode: 'monthly',
              currencyCode: 'USD',
              unitAmount: Number(monthlyPriceUsd),
            },
          ],
        },
      })
      toast.success(t('admin.addons.toastSaved', { name }))
      setOpen(false)
      setCode('')
      setName('')
      await router.invalidate()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('admin.addons.toastError'))
    } finally {
      setSaving(false)
    }
  }

  const columns: ColumnDef<AdminPlanAddonItem>[] = [
    {
      accessorKey: 'code',
      header: t('admin.addons.colCode'),
      cell: ({ row }) => (
        <span className="font-mono text-xs font-semibold">{row.original.code}</span>
      ),
    },
    {
      accessorKey: 'name',
      header: t('admin.addons.colName'),
      cell: ({ row }) => (
        <span>{translateAddonField(locale, row.original.code, 'name', row.original.name)}</span>
      ),
    },
    {
      accessorKey: 'featureCode',
      header: t('admin.addons.colExpands'),
      cell: ({ row }) =>
        row.original.featureCode ? (
          <Badge variant="outline" className="font-mono text-xs">
            {row.original.featureCode} (+{row.original.quantityIncrement ?? 1})
          </Badge>
        ) : (
          <span className="text-xs text-muted-foreground">—</span>
        ),
    },
    {
      id: 'price',
      header: t('admin.addons.colPricing'),
      cell: ({ row }) => {
        const usd = row.original.prices.find((p) => p.currencyCode === 'USD')
        return (
          <span className="text-xs font-medium tabular-nums">
            {usd
              ? `${formatCurrency(usd.unitAmount, 'USD', locale)} / ${translateInterval(locale, usd.billingIntervalCode)}`
              : '—'}
          </span>
        )
      },
    },
    {
      accessorKey: 'isActive',
      header: t('admin.addons.colStatus'),
      cell: ({ row }) => <StatusBadge status={row.original.isActive ? 'active' : 'inactive'} />,
    },
  ]

  return (
    <div className="space-y-6 text-start">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{t('admin.addons.title')}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{t('admin.addons.subtitle')}</p>
        </div>
        {canUpdate ? (
          <Button onClick={() => setOpen(true)}>
            <Plus className="me-1.5 size-4" aria-hidden="true" />
            {t('admin.addons.newAddon')}
          </Button>
        ) : null}
      </div>

      <DataTable
        columns={columns}
        data={data.items}
        searchPlaceholder={t('admin.addons.searchPlaceholder')}
      />

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('admin.addons.createTitle')}</DialogTitle>
            <DialogDescription>{t('admin.addons.createDesc')}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2 text-start">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label htmlFor={`${idPrefix}-code`} className="text-xs font-medium">
                  {t('admin.addons.code')}
                </label>
                <Input
                  id={`${idPrefix}-code`}
                  dir="ltr"
                  placeholder="extra_5_users"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <label htmlFor={`${idPrefix}-name`} className="text-xs font-medium">
                  {t('admin.addons.displayName')}
                </label>
                <Input
                  id={`${idPrefix}-name`}
                  placeholder="Extra 5 Staff Seats"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>
            </div>
            <div className="space-y-1">
              <label htmlFor={`${idPrefix}-feature`} className="text-xs font-medium">
                {t('admin.addons.expandedFeature')}
              </label>
              <select
                id={`${idPrefix}-feature`}
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
                value={featureId}
                onChange={(e) => setFeatureId(e.target.value)}
              >
                <option value="">{t('admin.addons.selectFeature')}</option>
                {data.features.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.code} — {translateFeatureField(locale, f.code, 'name', f.name)}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label htmlFor={`${idPrefix}-increment`} className="text-xs font-medium">
                  {t('admin.addons.quantityIncrement')}
                </label>
                <Input
                  id={`${idPrefix}-increment`}
                  type="number"
                  value={quantityIncrement}
                  onChange={(e) => setQuantityIncrement(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <label htmlFor={`${idPrefix}-price`} className="text-xs font-medium">
                  {t('admin.addons.monthlyPriceUsd')}
                </label>
                <Input
                  id={`${idPrefix}-price`}
                  type="number"
                  value={monthlyPriceUsd}
                  onChange={(e) => setMonthlyPriceUsd(e.target.value)}
                />
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              {t('common.actions.cancel')}
            </Button>
            <Button disabled={saving} onClick={() => void handleSave()}>
              {saving ? t('common.actions.saving') : t('admin.addons.createBtn')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
