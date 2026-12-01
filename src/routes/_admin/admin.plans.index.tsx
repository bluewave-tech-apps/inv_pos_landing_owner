import { useState } from 'react'
import { createFileRoute, Link, useRouter } from '@tanstack/react-router'
import type { ColumnDef } from '@tanstack/react-table'
import { ExternalLink, Layers, Plus } from 'lucide-react'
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
import { createPlan, listPlansAdmin } from '@/server/functions/plans'
import type { AdminPlanListItem } from '@/server/functions/plans.server'
import type { PlanStatus } from '@/types/domain'

export const Route = createFileRoute('/_admin/admin/plans/')({
  loader: () => listPlansAdmin(),
  head: () => ({
    meta: [{ title: 'Subscription Plans | BlueWave Control Plane' }],
  }),
  component: AdminPlansListPage,
})

function AdminPlansListPage() {
  const data = Route.useLoaderData()
  const router = useRouter()
  const canCreate = useStaffPermission(PERMISSIONS.PLANS_CREATE)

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
      toast.success(`Plan ${name} created with version v1.`)
      setOpen(false)
      setCode('')
      setName('')
      setSlug('')
      await router.invalidate()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to create plan.')
    } finally {
      setSaving(false)
    }
  }

  const columns: ColumnDef<AdminPlanListItem>[] = [
    {
      accessorKey: 'name',
      header: 'Plan',
      cell: ({ row }) => (
        <div>
          <p className="text-sm font-medium">{row.original.name}</p>
          <p className="font-mono text-xs text-muted-foreground">
            {row.original.code} &middot; v{row.original.activeVersionNumber ?? 1} (
            {row.original.versionCount} versions)
          </p>
        </div>
      ),
    },
    {
      accessorKey: 'pricingModel',
      header: 'Model',
      cell: ({ row }) => <Badge variant="outline">{row.original.pricingModel}</Badge>,
    },
    {
      accessorKey: 'status',
      header: 'Status',
      cell: ({ row }) => <StatusBadge status={row.original.status} />,
    },
    {
      accessorKey: 'isPublic',
      header: 'Visibility',
      cell: ({ row }) =>
        row.original.isPublic ? (
          <Badge variant="secondary">Public</Badge>
        ) : (
          <span className="text-xs text-muted-foreground">Internal</span>
        ),
    },
    {
      id: 'actions',
      header: 'Versions & Matrix',
      cell: ({ row }) => (
        <Button size="sm" variant="outline" asChild>
          <Link to="/admin/plans/$planId" params={{ planId: row.original.id }}>
            Manage Versions
            <ExternalLink className="ms-1.5 size-3.5" aria-hidden="true" />
          </Link>
        </Button>
      ),
    },
  ]

  return (
    <div className="space-y-6 text-start">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Versioned Subscription Plans</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Create and version commercial plans without retroactively breaking grandfathered
            subscribers.
          </p>
        </div>
        {canCreate ? (
          <Button onClick={() => setOpen(true)}>
            <Plus className="me-1.5 size-4" aria-hidden="true" />
            New Plan
          </Button>
        ) : null}
      </div>

      <DataTable columns={columns} data={data.items} searchPlaceholder="Search plans..." />

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Layers className="size-4 text-primary" aria-hidden="true" />
              Create Versioned Plan
            </DialogTitle>
            <DialogDescription>
              Initializes version v1 with USD monthly and annual pricing.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2 text-start">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label className="text-xs font-medium">Code</label>
                <Input
                  placeholder="scale"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium">Slug</label>
                <Input
                  placeholder="scale"
                  value={slug}
                  onChange={(e) => setSlug(e.target.value)}
                />
              </div>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium">Plan Name</label>
              <Input
                placeholder="Scale Suite"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label className="text-xs font-medium">Pricing Model</label>
                <select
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
                <label className="text-xs font-medium">Status</label>
                <select
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
                  value={status}
                  onChange={(e) => setStatus(e.target.value as PlanStatus)}
                >
                  <option value="draft">draft</option>
                  <option value="published">published</option>
                  <option value="archived">archived</option>
                </select>
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label className="text-xs font-medium">Monthly (USD)</label>
                <Input
                  type="number"
                  value={monthlyPriceUsd}
                  onChange={(e) => setMonthlyPriceUsd(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium">Annual (USD)</label>
                <Input
                  type="number"
                  value={annualPriceUsd}
                  onChange={(e) => setAnnualPriceUsd(e.target.value)}
                />
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button disabled={saving} onClick={() => void handleCreate()}>
              {saving ? 'Creating...' : 'Create Plan'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
