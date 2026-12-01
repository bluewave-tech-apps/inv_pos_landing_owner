import { useState } from 'react'
import { createFileRoute, useRouter } from '@tanstack/react-router'
import type { ColumnDef } from '@tanstack/react-table'
import { Plus } from 'lucide-react'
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
import { formatCurrency } from '@/lib/format'
import { PERMISSIONS } from '@/lib/permissions'
import { listPlanAddonsAdmin, upsertPlanAddon } from '@/server/functions/plans'
import type { AdminPlanAddonItem } from '@/server/functions/plans.server'

export const Route = createFileRoute('/_admin/admin/addons')({
  loader: () => listPlanAddonsAdmin(),
  head: () => ({
    meta: [{ title: 'Plan Add-ons | BlueWave Control Plane' }],
  }),
  component: AdminAddonsPage,
})

function AdminAddonsPage() {
  const data = Route.useLoaderData()
  const router = useRouter()
  const canUpdate = useStaffPermission(PERMISSIONS.PLANS_UPDATE)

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
      toast.success(`Add-on ${name} saved.`)
      setOpen(false)
      setCode('')
      setName('')
      await router.invalidate()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to save add-on.')
    } finally {
      setSaving(false)
    }
  }

  const columns: ColumnDef<AdminPlanAddonItem>[] = [
    {
      accessorKey: 'code',
      header: 'Code',
      cell: ({ row }) => (
        <span className="font-mono text-xs font-semibold">{row.original.code}</span>
      ),
    },
    {
      accessorKey: 'name',
      header: 'Add-on',
    },
    {
      accessorKey: 'featureCode',
      header: 'Expands Feature',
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
      header: 'USD Pricing',
      cell: ({ row }) => {
        const usd = row.original.prices.find((p) => p.currencyCode === 'USD')
        return (
          <span className="text-xs font-medium tabular-nums">
            {usd ? `${formatCurrency(usd.unitAmount, 'USD')} / ${usd.billingIntervalCode}` : '—'}
          </span>
        )
      },
    },
    {
      accessorKey: 'isActive',
      header: 'Status',
      cell: ({ row }) => <StatusBadge status={row.original.isActive ? 'active' : 'inactive'} />,
    },
  ]

  return (
    <div className="space-y-6 text-start">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Commercial Plan Add-ons</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Additive capacity packs and optional feature expansions merged into{' '}
            <code>resolveTenantEntitlements</code>.
          </p>
        </div>
        {canUpdate ? (
          <Button onClick={() => setOpen(true)}>
            <Plus className="me-1.5 size-4" aria-hidden="true" />
            New Add-on
          </Button>
        ) : null}
      </div>

      <DataTable columns={columns} data={data.items} searchPlaceholder="Search add-ons..." />

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create Plan Add-on</DialogTitle>
            <DialogDescription>
              Add-ons expand numeric limits or enable optional features for subscribing tenants.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2 text-start">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label className="text-xs font-medium">Code</label>
                <Input
                  placeholder="extra_5_users"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium">Display Name</label>
                <Input
                  placeholder="Extra 5 Staff Seats"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium">Expanded Feature</label>
              <select
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
                value={featureId}
                onChange={(e) => setFeatureId(e.target.value)}
              >
                <option value="">Select feature...</option>
                {data.features.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.code} — {f.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label className="text-xs font-medium">Quantity Increment</label>
                <Input
                  type="number"
                  value={quantityIncrement}
                  onChange={(e) => setQuantityIncrement(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium">Monthly Price (USD)</label>
                <Input
                  type="number"
                  value={monthlyPriceUsd}
                  onChange={(e) => setMonthlyPriceUsd(e.target.value)}
                />
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button disabled={saving} onClick={() => void handleSave()}>
              {saving ? 'Saving...' : 'Create Add-on'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
