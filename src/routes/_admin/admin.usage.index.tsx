import { useState } from 'react'
import { createFileRoute, Link, useRouter } from '@tanstack/react-router'
import type { ColumnDef } from '@tanstack/react-table'
import { ExternalLink, Gauge, PackagePlus } from 'lucide-react'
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
import { formatCurrency, formatDate } from '@/lib/format'
import { PERMISSIONS } from '@/lib/permissions'
import { grantUsagePackage, listUsageSummary } from '@/server/functions/usage'
import type { UsageTenantSummaryRow } from '@/server/functions/usage.server'

export const Route = createFileRoute('/_admin/admin/usage/')({
  loader: () => listUsageSummary(),
  head: () => ({
    meta: [{ title: 'Shipping & Usage Metering | BlueWave Control Plane' }],
  }),
  component: AdminUsageOverviewPage,
})

function AdminUsageOverviewPage() {
  const data = Route.useLoaderData()
  const router = useRouter()
  const canAdjust = useStaffPermission(PERMISSIONS.USAGE_ADJUST)

  const [pkgOpen, setPkgOpen] = useState(false)
  const [tenantId, setTenantId] = useState(data.tenants[0]?.id ?? '')
  const [metricId, setMetricId] = useState(data.metrics[0]?.id ?? '')
  const [packageName, setPackageName] = useState('500 Shipping Credits Bundle')
  const [purchasedUnits, setPurchasedUnits] = useState('500')
  const [pricePaid, setPricePaid] = useState('150')
  const [saving, setSaving] = useState(false)

  async function handleGrantPackage() {
    if (!tenantId || !metricId) {
      toast.error('Select a tenant and metric.')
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
      toast.success('Prepaid usage package granted.')
      setPkgOpen(false)
      await router.invalidate()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to grant usage package.')
    } finally {
      setSaving(false)
    }
  }

  const columns: ColumnDef<UsageTenantSummaryRow>[] = [
    {
      accessorKey: 'companyName',
      header: 'Tenant',
      cell: ({ row }) => (
        <div>
          <p className="text-sm font-medium">{row.original.companyName}</p>
          <p className="font-mono text-xs text-muted-foreground">{row.original.tenantCode}</p>
        </div>
      ),
    },
    {
      accessorKey: 'metricName',
      header: 'Metric',
      cell: ({ row }) => (
        <div>
          <p className="text-sm font-medium">{row.original.metricName}</p>
          <p className="font-mono text-xs text-muted-foreground">{row.original.metricCode}</p>
        </div>
      ),
    },
    {
      accessorKey: 'totalQuantity',
      header: 'Consumed',
      cell: ({ row }) => (
        <span className="font-mono text-xs tabular-nums">
          {row.original.totalQuantity} / {row.original.includedQuantity} incl.
        </span>
      ),
    },
    {
      accessorKey: 'prepaidRemaining',
      header: 'Prepaid Left',
      cell: ({ row }) => (
        <span className="font-mono text-xs tabular-nums">{row.original.prepaidRemaining}</span>
      ),
    },
    {
      accessorKey: 'overageAmount',
      header: 'Accrued Overage',
      cell: ({ row }) => (
        <span className="font-mono text-xs tabular-nums">
          {row.original.overageQuantity} ({formatCurrency(row.original.overageAmount, 'USD')})
        </span>
      ),
    },
    {
      accessorKey: 'periodStart',
      header: 'Period',
      cell: ({ row }) => (
        <span className="text-xs text-muted-foreground tabular-nums">
          {formatDate(row.original.periodStart)} &ndash; {formatDate(row.original.periodEnd)}
        </span>
      ),
    },
    {
      id: 'actions',
      header: 'Inspect',
      cell: ({ row }) => (
        <Button asChild size="sm" variant="outline">
          <Link to="/admin/tenants/$tenantId/usage" params={{ tenantId: row.original.tenantId }}>
            Tenant Usage <ExternalLink className="ms-1 size-3" aria-hidden="true" />
          </Link>
        </Button>
      ),
    },
  ]

  return (
    <div className="space-y-6 text-start">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Shipping &amp; Usage Metering</h1>
          <p className="text-sm text-muted-foreground">
            Monitor shipment, order, and tracking API usage across tenants, prepaid packages, and accrued overages.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild size="sm" variant="outline">
            <Link to="/admin/usage/pricing">Pricing Rules</Link>
          </Button>
          <Button asChild size="sm" variant="outline">
            <Link to="/admin/usage/transactions">Transactions Ledger</Link>
          </Button>
          {canAdjust ? (
            <Button size="sm" onClick={() => setPkgOpen(true)}>
              <PackagePlus className="me-1.5 size-4" aria-hidden="true" />
              Grant Prepaid Package
            </Button>
          ) : null}
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        {data.metrics.map((metric) => (
          <div key={metric.id} className="rounded-lg border border-border bg-card p-4">
            <div className="flex items-center justify-between">
              <p className="text-sm font-semibold">{metric.name}</p>
              <Gauge className="size-4 text-primary" aria-hidden="true" />
            </div>
            <p className="mt-1 font-mono text-xs text-muted-foreground">
              {metric.code} &middot; Unit: {metric.unitLabel} ({metric.aggregationMethod})
            </p>
          </div>
        ))}
      </div>

      <DataTable
        columns={columns}
        data={data.aggregations}
        searchKey="companyName"
        searchPlaceholder="Search usage by tenant..."
        emptyTitle="No metered usage recorded yet"
        emptyDescription="Ingested shipping and tracking events will populate live balances and overages here."
      />

      <Dialog open={pkgOpen} onOpenChange={setPkgOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Grant Prepaid Usage Package</DialogTitle>
            <DialogDescription>
              Prepaid package credits are consumed FIFO after monthly plan allowances before incurring overages.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-sm">
            <label className="block space-y-1">
              <span className="text-xs font-medium">Tenant</span>
              <select
                value={tenantId}
                onChange={(e) => setTenantId(e.target.value)}
                className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm"
              >
                {data.tenants.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.companyName} ({t.tenantCode})
                  </option>
                ))}
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium">Metric</span>
              <select
                value={metricId}
                onChange={(e) => setMetricId(e.target.value)}
                className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm"
              >
                {data.metrics.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} ({m.code})
                  </option>
                ))}
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium">Package Name</span>
              <Input value={packageName} onChange={(e) => setPackageName(e.target.value)} />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-xs font-medium">Purchased Units</span>
                <Input
                  type="number"
                  min="1"
                  value={purchasedUnits}
                  onChange={(e) => setPurchasedUnits(e.target.value)}
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium">Price Paid (USD)</span>
                <Input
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
              Cancel
            </Button>
            <Button disabled={saving} onClick={handleGrantPackage}>
              {saving ? 'Granting...' : 'Grant Package'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
