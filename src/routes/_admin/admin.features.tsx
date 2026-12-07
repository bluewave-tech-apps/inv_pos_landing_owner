import { createFileRoute, useRouter } from '@tanstack/react-router'
import type { ColumnDef } from '@tanstack/react-table'
import { Plus, Sliders } from 'lucide-react'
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
  translateFeatureField,
  translateProductField,
  useI18n,
} from '@/i18n'
import { PERMISSIONS } from '@/lib/permissions'
import { listFeatures, upsertFeature } from '@/server/functions/plans'
import type { AdminFeatureItem } from '@/server/functions/plans.server'

export const Route = createFileRoute('/_admin/admin/features')({
  loader: async ({ context }) => {
    const res = await listFeatures()
    return { ...res, locale: context.locale }
  },
  head: ({ loaderData }) => ({
    meta: [{ title: translate(loaderData?.locale ?? DEFAULT_LOCALE, 'admin.features.metaTitle') }],
  }),
  component: AdminFeaturesPage,
})

function AdminFeaturesPage() {
  const data = Route.useLoaderData()
  const router = useRouter()
  const { locale, t } = useI18n()
  const canManage = useStaffPermission(PERMISSIONS.FEATURES_MANAGE)
  const idPrefix = useId()

  const [open, setOpen] = useState(false)
  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [valueType, setValueType] = useState<'boolean' | 'numeric_limit' | 'tier' | 'metered'>(
    'boolean',
  )
  const [defaultUnit, setDefaultUnit] = useState('')
  const [productId, setProductId] = useState('')
  const [saving, setSaving] = useState(false)

  async function handleSave() {
    setSaving(true)
    try {
      await upsertFeature({
        data: {
          code,
          name,
          valueType,
          defaultUnit: defaultUnit || null,
          productId: productId || null,
          isActive: true,
        },
      })
      toast.success(t('admin.features.toastSaved', { code }))
      setOpen(false)
      setCode('')
      setName('')
      setDefaultUnit('')
      await router.invalidate()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('admin.features.toastError'))
    } finally {
      setSaving(false)
    }
  }

  const columns: ColumnDef<AdminFeatureItem>[] = [
    {
      accessorKey: 'code',
      header: t('admin.features.colCode'),
      cell: ({ row }) => (
        <span className="font-mono text-xs font-semibold">{row.original.code}</span>
      ),
    },
    {
      accessorKey: 'name',
      header: t('admin.features.colName'),
      cell: ({ row }) => (
        <span>{translateFeatureField(locale, row.original.code, 'name', row.original.name)}</span>
      ),
    },
    {
      accessorKey: 'valueType',
      header: t('admin.features.colType'),
      cell: ({ row }) => <Badge variant="outline">{row.original.valueType}</Badge>,
    },
    {
      accessorKey: 'defaultUnit',
      header: t('admin.features.colUnit'),
      cell: ({ row }) => (
        <span className="text-xs text-muted-foreground">
          {row.original.defaultUnit
            ? translateFeatureField(locale, row.original.code, 'unit', row.original.defaultUnit)
            : '—'}
        </span>
      ),
    },
    {
      accessorKey: 'productName',
      header: t('admin.features.colProduct'),
      cell: ({ row }) => (
        <span className="text-xs text-muted-foreground">
          {row.original.productName ?? t('common.units.global')}
        </span>
      ),
    },
    {
      accessorKey: 'isActive',
      header: t('admin.features.colState'),
      cell: ({ row }) => <StatusBadge status={row.original.isActive ? 'active' : 'inactive'} />,
    },
  ]

  return (
    <div className="space-y-6 text-start">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{t('admin.features.title')}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{t('admin.features.subtitle')}</p>
        </div>
        {canManage ? (
          <Button onClick={() => setOpen(true)}>
            <Plus className="me-1.5 size-4" aria-hidden="true" />
            {t('admin.features.newFeature')}
          </Button>
        ) : null}
      </div>

      <DataTable
        columns={columns}
        data={data.items}
        searchPlaceholder={t('admin.features.searchPlaceholder')}
      />

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Sliders className="size-4 text-primary" aria-hidden="true" />
              {t('admin.features.createTitle')}
            </DialogTitle>
            <DialogDescription>{t('admin.features.createDesc')}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2 text-start">
            <div className="space-y-1">
              <label htmlFor={`${idPrefix}-code`} className="text-xs font-medium">
                {t('admin.features.featureCode')}
              </label>
              <Input
                id={`${idPrefix}-code`}
                dir="ltr"
                placeholder="max_warehouses"
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <label htmlFor={`${idPrefix}-name`} className="text-xs font-medium">
                {t('admin.features.displayName')}
              </label>
              <Input
                id={`${idPrefix}-name`}
                placeholder="Maximum Warehouses"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label htmlFor={`${idPrefix}-value-type`} className="text-xs font-medium">
                  {t('admin.features.valueType')}
                </label>
                <select
                  id={`${idPrefix}-value-type`}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
                  value={valueType}
                  onChange={(e) =>
                    setValueType(e.target.value as 'boolean' | 'numeric_limit' | 'tier' | 'metered')
                  }
                >
                  <option value="boolean">boolean</option>
                  <option value="numeric_limit">numeric_limit</option>
                  <option value="tier">tier</option>
                  <option value="metered">metered</option>
                </select>
              </div>
              <div className="space-y-1">
                <label htmlFor={`${idPrefix}-default-unit`} className="text-xs font-medium">
                  {t('admin.features.defaultUnit')}
                </label>
                <Input
                  id={`${idPrefix}-default-unit`}
                  placeholder="warehouses"
                  value={defaultUnit}
                  onChange={(e) => setDefaultUnit(e.target.value)}
                />
              </div>
            </div>
            <div className="space-y-1">
              <label htmlFor={`${idPrefix}-product`} className="text-xs font-medium">
                {t('admin.features.linkedProductOptional')}
              </label>
              <select
                id={`${idPrefix}-product`}
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
                value={productId}
                onChange={(e) => setProductId(e.target.value)}
              >
                <option value="">{t('common.units.platformWide')}</option>
                {data.products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {translateProductField(locale, p.code, 'name', p.name)}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              {t('common.actions.cancel')}
            </Button>
            <Button disabled={saving} onClick={() => void handleSave()}>
              {saving ? t('common.actions.saving') : t('admin.features.createBtn')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
