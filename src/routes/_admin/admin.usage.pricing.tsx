import { useState } from 'react'
import { createFileRoute, Link, useRouter } from '@tanstack/react-router'
import type { ColumnDef } from '@tanstack/react-table'
import { ArrowLeft, Plus, SlidersHorizontal } from 'lucide-react'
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
import { formatCurrency } from '@/lib/format'
import { PERMISSIONS } from '@/lib/permissions'
import { listUsageSummary, upsertUsagePricingRule } from '@/server/functions/usage'
import type { UsagePricingRuleDTO } from '@/server/functions/usage.server'

export const Route = createFileRoute('/_admin/admin/usage/pricing')({
  loader: () => listUsageSummary(),
  head: () => ({
    meta: [{ title: 'Usage Pricing Rules | BlueWave Control Plane' }],
  }),
  component: AdminUsagePricingPage,
})

function AdminUsagePricingPage() {
  const data = Route.useLoaderData()
  const router = useRouter()
  const canManage = useStaffPermission(PERMISSIONS.USAGE_MANAGE)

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
      toast.error('Please select a usage metric.')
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
      toast.success('Usage pricing rule saved.')
      setOpen(false)
      await router.invalidate()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to save pricing rule.')
    } finally {
      setSaving(false)
    }
  }

  const columns: ColumnDef<UsagePricingRuleDTO>[] = [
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
      accessorKey: 'planLabel',
      header: 'Scope',
      cell: ({ row }) => <span className="text-xs font-medium">{row.original.planLabel}</span>,
    },
    {
      accessorKey: 'includedQuantity',
      header: 'Included Units',
      cell: ({ row }) => (
        <span className="font-mono text-xs tabular-nums">{row.original.includedQuantity}</span>
      ),
    },
    {
      accessorKey: 'overageUnitPrice',
      header: 'Overage Unit Price',
      cell: ({ row }) => (
        <span className="font-mono text-xs tabular-nums">
          {formatCurrency(row.original.overageUnitPrice, row.original.currencyCode)} /{' '}
          {row.original.overageBlockSize}
        </span>
      ),
    },
    {
      accessorKey: 'enforcementMode',
      header: 'Policy',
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
            <ArrowLeft className="me-1 size-3.5" aria-hidden="true" />
            Back to Usage Overview
          </Link>
          <h1 className="text-2xl font-semibold tracking-tight">Shipping &amp; Usage Pricing Rules</h1>
        </div>
        {canManage ? (
          <Button size="sm" onClick={() => setOpen(true)}>
            <Plus className="me-1.5 size-4" aria-hidden="true" />
            Configure Pricing Rule
          </Button>
        ) : null}
      </div>

      <DataTable
        columns={columns}
        data={data.rules}
        searchKey="metricName"
        searchPlaceholder="Filter pricing rules..."
        emptyTitle="No pricing rules defined"
        emptyDescription="Add a metric pricing rule to define included allowances and overage unit rates."
      />

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <SlidersHorizontal className="size-4 text-primary" aria-hidden="true" />
              Upsert Usage Pricing Rule
            </DialogTitle>
            <DialogDescription>
              Updates the default rate card used when rating metered events and postpaid overages.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-sm">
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
            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-xs font-medium">Currency</span>
                <Input value={currencyCode} onChange={(e) => setCurrencyCode(e.target.value)} />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium">Enforcement Mode</span>
                <select
                  value={enforcementMode}
                  onChange={(e) =>
                    setEnforcementMode(e.target.value as 'bill_overage' | 'block' | 'notify_only')
                  }
                  className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm"
                >
                  <option value="bill_overage">Bill Overage</option>
                  <option value="block">Block When Depleted</option>
                  <option value="notify_only">Notify Only</option>
                </select>
              </label>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <label className="block space-y-1">
                <span className="text-xs font-medium">Included</span>
                <Input
                  type="number"
                  min="0"
                  value={includedQuantity}
                  onChange={(e) => setIncludedQuantity(e.target.value)}
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium">Unit Price</span>
                <Input
                  type="number"
                  min="0"
                  step="0.0001"
                  value={overageUnitPrice}
                  onChange={(e) => setOverageUnitPrice(e.target.value)}
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium">Block Size</span>
                <Input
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
              Cancel
            </Button>
            <Button disabled={saving} onClick={handleSave}>
              {saving ? 'Saving...' : 'Save Rule'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
