import { createFileRoute, Link, useRouter } from '@tanstack/react-router'
import type { ColumnDef } from '@tanstack/react-table'
import { ArrowLeft, Plus, SlidersHorizontal } from 'lucide-react'
import { useId, useState } from 'react'
import { toast } from 'sonner'
import { useStaffPermission } from '@/components/blocks/admin-shell'
import { DataTable } from '@/components/blocks/data-table'
import { StatusBadge } from '@/components/blocks/status-badge'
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
  translateStatus,
  translateUsageMetricField,
  useI18n,
} from '@/i18n'
import { formatCurrency } from '@/lib/format'
import { PERMISSIONS } from '@/lib/permissions'
import { listUsageSummary, upsertUsagePricingRule } from '@/server/functions/usage'
import type { UsagePricingRuleDTO } from '@/server/functions/usage.server'

export const Route = createFileRoute('/_admin/admin/usage/pricing')({
  loader: async ({ context }) => {
    const res = await listUsageSummary()
    return { ...res, locale: context.locale }
  },
  head: ({ loaderData }) => ({
    meta: [
      { title: translate(loaderData?.locale ?? DEFAULT_LOCALE, 'admin.usage.pricing.metaTitle') },
    ],
  }),
  component: AdminUsagePricingPage,
})

function AdminUsagePricingPage() {
  const data = Route.useLoaderData()
  const router = useRouter()
  const { locale, t } = useI18n()
  const canManage = useStaffPermission(PERMISSIONS.USAGE_MANAGE)
  const idPrefix = useId()

  const [open, setOpen] = useState(false)
  const [metricId, setMetricId] = useState(data.metrics[0]?.id ?? '')
  const [currencyCode, setCurrencyCode] = useState('USD')
  const [includedQuantity, setIncludedQuantity] = useState('100')
  const [overageUnitPrice, setOverageUnitPrice] = useState('0.45')
  const [overageBlockSize, setOverageBlockSize] = useState('1')
  const [enforcementMode, setEnforcementMode] = useState<'bill_overage' | 'block' | 'notify_only'>(
    'bill_overage',
  )
  const [saving, setSaving] = useState(false)

  async function handleSave() {
    if (!metricId) {
      toast.error(t('admin.usage.pricing.toastSelectMetric'))
      return
    }
    setSaving(true)
    try {
      await upsertUsagePricingRule({
        data: {
          metricId,
          planVersionId: null,
          currencyCode,
          includedQuantity: Number(includedQuantity) || 0,
          overageUnitPrice: Number(overageUnitPrice) || 0,
          overageBlockSize: Number(overageBlockSize) || 1,
          enforcementMode,
          isActive: true,
        },
      })
      toast.success(t('admin.usage.pricing.toastSaved'))
      setOpen(false)
      await router.invalidate()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('admin.usage.pricing.toastError'))
    } finally {
      setSaving(false)
    }
  }

  const columns: ColumnDef<UsagePricingRuleDTO>[] = [
    {
      accessorKey: 'metricName',
      header: t('admin.usage.pricing.colMetric'),
      cell: ({ row }) => (
        <div>
          <p className="text-sm font-medium">
            {translateUsageMetricField(
              locale,
              row.original.metricCode,
              'name',
              row.original.metricName,
            )}
          </p>
          <p className="font-mono text-xs text-muted-foreground">{row.original.metricCode}</p>
        </div>
      ),
    },
    {
      accessorKey: 'planLabel',
      header: t('admin.usage.pricing.colScope'),
      cell: ({ row }) => <span className="text-xs font-medium">{row.original.planLabel}</span>,
    },
    {
      accessorKey: 'includedQuantity',
      header: t('admin.usage.pricing.colIncluded'),
      cell: ({ row }) => (
        <span className="font-mono text-xs tabular-nums">{row.original.includedQuantity}</span>
      ),
    },
    {
      accessorKey: 'overageUnitPrice',
      header: t('admin.usage.pricing.colUnitPrice'),
      cell: ({ row }) => (
        <span className="font-mono text-xs tabular-nums">
          {formatCurrency(row.original.overageUnitPrice, row.original.currencyCode, locale)} /{' '}
          {row.original.overageBlockSize}
        </span>
      ),
    },
    {
      accessorKey: 'enforcementMode',
      header: t('admin.usage.pricing.colPolicy'),
      cell: ({ row }) => <StatusBadge status={row.original.enforcementMode} />,
    },
  ]

  return (
    <div className="space-y-6 text-start">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <Link
            to="/admin/usage"
            className="inline-flex items-center text-xs font-medium text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="me-1 size-3.5 rtl:rotate-180" aria-hidden="true" />
            {t('admin.usage.pricing.backToOverview')}
          </Link>
          <h1 className="text-2xl font-semibold tracking-tight">
            {t('admin.usage.pricing.title')}
          </h1>
        </div>
        {canManage ? (
          <Button size="sm" onClick={() => setOpen(true)}>
            <Plus className="me-1.5 size-4" aria-hidden="true" />
            {t('admin.usage.pricing.configureBtn')}
          </Button>
        ) : null}
      </div>

      <DataTable
        columns={columns}
        data={data.rules}
        searchKey="metricName"
        searchPlaceholder={t('admin.usage.pricing.searchPlaceholder')}
        emptyTitle={t('admin.usage.pricing.emptyTitle')}
        emptyDescription={t('admin.usage.pricing.emptyDescription')}
      />

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <SlidersHorizontal className="size-4 text-primary" aria-hidden="true" />
              {t('admin.usage.pricing.modalTitle')}
            </DialogTitle>
            <DialogDescription>{t('admin.usage.pricing.modalDesc')}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-sm">
            <label className="block space-y-1">
              <span className="text-xs font-medium">{t('admin.usage.metric')}</span>
              <select
                value={metricId}
                onChange={(e) => setMetricId(e.target.value)}
                className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm"
              >
                {data.metrics.map((m) => (
                  <option key={m.id} value={m.id}>
                    {translateUsageMetricField(locale, m.code, 'name', m.name)} ({m.code})
                  </option>
                ))}
              </select>
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label htmlFor={`${idPrefix}-currency`} className="block space-y-1">
                <span className="text-xs font-medium">{t('admin.usage.pricing.currency')}</span>
                <Input
                  id={`${idPrefix}-currency`}
                  dir="ltr"
                  value={currencyCode}
                  onChange={(e) => setCurrencyCode(e.target.value)}
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium">
                  {t('admin.usage.pricing.enforcementMode')}
                </span>
                <select
                  value={enforcementMode}
                  onChange={(e) =>
                    setEnforcementMode(e.target.value as 'bill_overage' | 'block' | 'notify_only')
                  }
                  className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm"
                >
                  <option value="bill_overage">{translateStatus(locale, 'bill_overage')}</option>
                  <option value="block">{translateStatus(locale, 'block')}</option>
                  <option value="notify_only">{translateStatus(locale, 'notify_only')}</option>
                </select>
              </label>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <label htmlFor={`${idPrefix}-included`} className="block space-y-1">
                <span className="text-xs font-medium">{t('admin.usage.pricing.included')}</span>
                <Input
                  id={`${idPrefix}-included`}
                  type="number"
                  min="0"
                  value={includedQuantity}
                  onChange={(e) => setIncludedQuantity(e.target.value)}
                />
              </label>
              <label htmlFor={`${idPrefix}-unit-price`} className="block space-y-1">
                <span className="text-xs font-medium">{t('admin.usage.pricing.unitPrice')}</span>
                <Input
                  id={`${idPrefix}-unit-price`}
                  type="number"
                  min="0"
                  step="0.0001"
                  value={overageUnitPrice}
                  onChange={(e) => setOverageUnitPrice(e.target.value)}
                />
              </label>
              <label htmlFor={`${idPrefix}-block-size`} className="block space-y-1">
                <span className="text-xs font-medium">{t('admin.usage.pricing.blockSize')}</span>
                <Input
                  id={`${idPrefix}-block-size`}
                  type="number"
                  min="1"
                  value={overageBlockSize}
                  onChange={(e) => setOverageBlockSize(e.target.value)}
                />
              </label>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              {t('common.actions.cancel')}
            </Button>
            <Button disabled={saving} onClick={handleSave}>
              {saving ? t('common.actions.saving') : t('admin.usage.pricing.saveRule')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
