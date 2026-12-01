import { useState } from 'react'
import { createFileRoute, useRouter } from '@tanstack/react-router'
import type { ColumnDef } from '@tanstack/react-table'
import { Plus, Sliders } from 'lucide-react'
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
import { PERMISSIONS } from '@/lib/permissions'
import { listFeatures, upsertFeature } from '@/server/functions/plans'
import type { AdminFeatureItem } from '@/server/functions/plans.server'

export const Route = createFileRoute('/_admin/admin/features')({
  loader: () => listFeatures(),
  head: () => ({
    meta: [{ title: 'Feature Catalog | BlueWave Control Plane' }],
  }),
  component: AdminFeaturesPage,
})

function AdminFeaturesPage() {
  const data = Route.useLoaderData()
  const router = useRouter()
  const canManage = useStaffPermission(PERMISSIONS.FEATURES_MANAGE)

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
      toast.success(`Feature ${code} created.`)
      setOpen(false)
      setCode('')
      setName('')
      setDefaultUnit('')
      await router.invalidate()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to save feature.')
    } finally {
      setSaving(false)
    }
  }

  const columns: ColumnDef<AdminFeatureItem>[] = [
    {
      accessorKey: 'code',
      header: 'Code',
      cell: ({ row }) => (
        <span className="font-mono text-xs font-semibold">{row.original.code}</span>
      ),
    },
    {
      accessorKey: 'name',
      header: 'Feature Name',
    },
    {
      accessorKey: 'valueType',
      header: 'Type',
      cell: ({ row }) => <Badge variant="outline">{row.original.valueType}</Badge>,
    },
    {
      accessorKey: 'defaultUnit',
      header: 'Unit',
      cell: ({ row }) => (
        <span className="text-xs text-muted-foreground">{row.original.defaultUnit ?? '—'}</span>
      ),
    },
    {
      accessorKey: 'productName',
      header: 'Linked Product',
      cell: ({ row }) => (
        <span className="text-xs text-muted-foreground">{row.original.productName ?? 'Global'}</span>
      ),
    },
    {
      accessorKey: 'isActive',
      header: 'State',
      cell: ({ row }) => <StatusBadge status={row.original.isActive ? 'active' : 'inactive'} />,
    },
  ]

  return (
    <div className="space-y-6 text-start">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Dynamic Feature Catalog</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Define boolean, numeric limit, tier, and metered capabilities evaluated by{' '}
            <code>resolveTenantEntitlements</code>.
          </p>
        </div>
        {canManage ? (
          <Button onClick={() => setOpen(true)}>
            <Plus className="me-1.5 size-4" aria-hidden="true" />
            New Feature
          </Button>
        ) : null}
      </div>

      <DataTable
        columns={columns}
        data={data.items}
        searchPlaceholder="Search feature code or name..."
      />

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Sliders className="size-4 text-primary" aria-hidden="true" />
              Add Dynamic Feature
            </DialogTitle>
            <DialogDescription>
              Features can be assigned to plan versions, add-ons, and tenant overrides.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2 text-start">
            <div className="space-y-1">
              <label className="text-xs font-medium">Feature Code</label>
              <Input
                placeholder="max_warehouses"
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium">Display Name</label>
              <Input
                placeholder="Maximum Warehouses"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label className="text-xs font-medium">Value Type</label>
                <select
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
                  value={valueType}
                  onChange={(e) =>
                    setValueType(
                      e.target.value as 'boolean' | 'numeric_limit' | 'tier' | 'metered',
                    )
                  }
                >
                  <option value="boolean">boolean</option>
                  <option value="numeric_limit">numeric_limit</option>
                  <option value="tier">tier</option>
                  <option value="metered">metered</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium">Default Unit</label>
                <Input
                  placeholder="warehouses"
                  value={defaultUnit}
                  onChange={(e) => setDefaultUnit(e.target.value)}
                />
              </div>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium">Linked Product (Optional)</label>
              <select
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
                value={productId}
                onChange={(e) => setProductId(e.target.value)}
              >
                <option value="">Platform-wide</option>
                {data.products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button disabled={saving} onClick={() => void handleSave()}>
              {saving ? 'Saving...' : 'Create Feature'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
