import { createFileRoute, Link, useRouter } from '@tanstack/react-router'
import type { ColumnDef } from '@tanstack/react-table'
import { ExternalLink, Gauge, PackagePlus } from 'lucide-react'
import { useId, useState } from 'react'
import { toast } from 'sonner'
import { useStaffPermission } from '@/components/blocks/admin-shell'
import { DataTable } from '@/components/blocks/data-table'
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
import { DEFAULT_LOCALE, translate, translateUsageMetricField, useI18n } from '@/i18n'
import { formatCurrency, formatDate } from '@/lib/format'
import { PERMISSIONS } from '@/lib/permissions'
import { grantUsagePackage, listUsageSummary } from '@/server/functions/usage'
import type { UsageTenantSummaryRow } from '@/server/functions/usage.server'

export const Route = createFileRoute('/_admin/admin/usage/')({
  loader: async ({ context }) => {
    const res = await listUsageSummary()
    return { ...res, locale: context.locale }
  },
  head: ({ loaderData }) => ({
    meta: [{ title: translate(loaderData?.locale ?? DEFAULT_LOCALE, 'admin.usage.metaTitle') }],
  }),
  component: AdminUsageOverviewPage,
})

function AdminUsageOverviewPage() {
  const data = Route.useLoaderData()
  const router = useRouter()
  const { locale, t } = useI18n()
  const canAdjust = useStaffPermission(PERMISSIONS.USAGE_ADJUST)
  const idPrefix = useId()

  const [pkgOpen, setPkgOpen] = useState(false)
  const [tenantId, setTenantId] = useState(data.tenants[0]?.id ?? '')
  const [metricId, setMetricId] = useState(data.metrics[0]?.id ?? '')
  const [packageName, setPackageName] = useState(() => t('admin.usage.defaultPackageName'))
  const [purchasedUnits, setPurchasedUnits] = useState('500')
  const [pricePaid, setPricePaid] = useState('150')
  const [saving, setSaving] = useState(false)

  async function handleGrantPackage() {
    if (!tenantId || !metricId) {
      toast.error(t('admin.usage.toastSelectTenantMetric'))
      return
    }
    setSaving(true)
    try {
      await grantUsagePackage({
        data: {
          tenantId,
          metricId,
          packageName,
          purchasedUnits: Number(purchasedUnits) || 100,
          pricePaid: Number(pricePaid) || 0,
          currencyCode: 'USD',
        },
      })
      toast.success(t('admin.usage.toastGranted'))
      setPkgOpen(false)
      await router.invalidate()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('admin.usage.toastGrantError'))
    } finally {
      setSaving(false)
    }
  }

  const columns: ColumnDef<UsageTenantSummaryRow>[] = [
    {
      accessorKey: 'companyName',
      header: t('admin.usage.colTenant'),
      cell: ({ row }) => (
        <div>
          <p className="text-sm font-medium">{row.original.companyName}</p>
          <p className="font-mono text-xs text-muted-foreground">{row.original.tenantCode}</p>
        </div>
      ),
    },
    {
      accessorKey: 'metricName',
      header: t('admin.usage.colMetric'),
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
      accessorKey: 'totalQuantity',
      header: t('admin.usage.colConsumed'),
      cell: ({ row }) => (
        <span className="font-mono text-xs tabular-nums">
          {t('admin.usage.consumedOf', {
            consumed: row.original.totalQuantity,
            included: row.original.includedQuantity,
          })}
        </span>
      ),
    },
    {
      accessorKey: 'prepaidRemaining',
      header: t('admin.usage.colPrepaidLeft'),
      cell: ({ row }) => (
        <span className="font-mono text-xs tabular-nums">{row.original.prepaidRemaining}</span>
      ),
    },
    {
      accessorKey: 'overageAmount',
      header: t('admin.usage.colOverage'),
      cell: ({ row }) => (
        <span className="font-mono text-xs tabular-nums">
          {row.original.overageQuantity} (
          {formatCurrency(row.original.overageAmount, 'USD', locale)})
        </span>
      ),
    },
    {
      accessorKey: 'periodStart',
      header: t('admin.usage.colPeriod'),
      cell: ({ row }) => (
        <span className="text-xs text-muted-foreground tabular-nums">
          {formatDate(row.original.periodStart, locale)} &ndash;{' '}
          {formatDate(row.original.periodEnd, locale)}
        </span>
      ),
    },
    {
      id: 'actions',
      header: t('admin.usage.colInspect'),
      cell: ({ row }) => (
        <Button asChild size="sm" variant="outline">
          <Link to="/admin/tenants/$tenantId/usage" params={{ tenantId: row.original.tenantId }}>
            {t('admin.usage.tenantUsageBtn')}{' '}
            <ExternalLink className="ms-1 size-3 rtl:-scale-x-100" aria-hidden="true" />
          </Link>
        </Button>
      ),
    },
  ]

  return (
    <div className="space-y-6 text-start">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{t('admin.usage.title')}</h1>
          <p className="text-sm text-muted-foreground">{t('admin.usage.subtitle')}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild size="sm" variant="outline">
            <Link to="/admin/usage/pricing">{t('admin.usage.pricingRules')}</Link>
          </Button>
          <Button asChild size="sm" variant="outline">
            <Link to="/admin/usage/transactions">{t('admin.usage.transactionsLedger')}</Link>
          </Button>
          {canAdjust ? (
            <Button size="sm" onClick={() => setPkgOpen(true)}>
              <PackagePlus className="me-1.5 size-4" aria-hidden="true" />
              {t('admin.usage.grantPrepaidBtn')}
            </Button>
          ) : null}
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        {data.metrics.map((metric) => (
          <div key={metric.id} className="rounded-lg border border-border bg-card p-4">
            <div className="flex items-center justify-between">
              <p className="text-sm font-semibold">
                {translateUsageMetricField(locale, metric.code, 'name', metric.name)}
              </p>
              <Gauge className="size-4 text-primary" aria-hidden="true" />
            </div>
            <p className="mt-1 font-mono text-xs text-muted-foreground">
              {t('admin.usage.metricMeta', {
                code: metric.code,
                unit: translateUsageMetricField(locale, metric.code, 'unit', metric.unitLabel),
                method: metric.aggregationMethod,
              })}
            </p>
          </div>
        ))}
      </div>

      <DataTable
        columns={columns}
        data={data.aggregations}
        searchKey="companyName"
        searchPlaceholder={t('admin.usage.searchPlaceholder')}
        emptyTitle={t('admin.usage.emptyTitle')}
        emptyDescription={t('admin.usage.emptyDescription')}
      />

      <Dialog open={pkgOpen} onOpenChange={setPkgOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('admin.usage.grantModalTitle')}</DialogTitle>
            <DialogDescription>{t('admin.usage.grantModalDesc')}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-sm">
            <label className="block space-y-1">
              <span className="text-xs font-medium">{t('admin.usage.tenant')}</span>
              <select
                value={tenantId}
                onChange={(e) => setTenantId(e.target.value)}
                className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm"
              >
                {data.tenants.map((tenant) => (
                  <option key={tenant.id} value={tenant.id}>
                    {tenant.companyName} ({tenant.tenantCode})
                  </option>
                ))}
              </select>
            </label>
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
            <label htmlFor={`${idPrefix}-package-name`} className="block space-y-1">
              <span className="text-xs font-medium">{t('admin.usage.packageName')}</span>
              <Input
                id={`${idPrefix}-package-name`}
                value={packageName}
                onChange={(e) => setPackageName(e.target.value)}
              />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label htmlFor={`${idPrefix}-purchased-units`} className="block space-y-1">
                <span className="text-xs font-medium">{t('admin.usage.purchasedUnits')}</span>
                <Input
                  id={`${idPrefix}-purchased-units`}
                  type="number"
                  min="1"
                  value={purchasedUnits}
                  onChange={(e) => setPurchasedUnits(e.target.value)}
                />
              </label>
              <label htmlFor={`${idPrefix}-price-paid`} className="block space-y-1">
                <span className="text-xs font-medium">{t('admin.usage.pricePaidUsd')}</span>
                <Input
                  id={`${idPrefix}-price-paid`}
                  type="number"
                  min="0"
                  step="0.01"
                  value={pricePaid}
                  onChange={(e) => setPricePaid(e.target.value)}
                />
              </label>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPkgOpen(false)}>
              {t('common.actions.cancel')}
            </Button>
            <Button disabled={saving} onClick={handleGrantPackage}>
              {saving ? t('admin.usage.granting') : t('admin.usage.grantSubmit')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
