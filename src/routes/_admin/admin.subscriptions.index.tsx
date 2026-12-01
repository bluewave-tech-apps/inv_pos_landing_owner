import { useState } from 'react'
import { createFileRoute, Link, useRouter } from '@tanstack/react-router'
import type { ColumnDef } from '@tanstack/react-table'
import { CreditCard, ExternalLink, Plus } from 'lucide-react'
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
import { formatCurrency, formatDate } from '@/lib/format'
import { PERMISSIONS } from '@/lib/permissions'
import { createSubscription, listSubscriptions } from '@/server/functions/subscriptions'
import type { SubscriptionListItem } from '@/server/functions/subscriptions.server'

export const Route = createFileRoute('/_admin/admin/subscriptions/')({
  loader: () => listSubscriptions(),
  head: () => ({
    meta: [{ title: 'Subscriptions | BlueWave Control Plane' }],
  }),
  component: AdminSubscriptionsPage,
})

function AdminSubscriptionsPage() {
  const data = Route.useLoaderData()
  const router = useRouter()
  const canManage = useStaffPermission(PERMISSIONS.SUBSCRIPTIONS_MANAGE)

  const [open, setOpen] = useState(false)
  const [tenantId, setTenantId] = useState(data.tenants[0]?.id ?? '')
  const [planId, setPlanId] = useState(data.plans[0]?.id ?? '')
  const [billingIntervalCode, setBillingIntervalCode] = useState<
    'free' | 'trial' | 'monthly' | 'quarterly' | 'annual' | 'custom'
  >('monthly')
  const [currencyCode, setCurrencyCode] = useState('USD')
  const [startAsTrial, setStartAsTrial] = useState(false)
  const [saving, setSaving] = useState(false)

  async function handleCreate() {
    if (!tenantId || !planId) {
      toast.error('Please select both a tenant and a plan.')
      return
    }
    setSaving(true)
    try {
      const selectedPlan = data.plans.find((p) => p.id === planId)
      await createSubscription({
        data: {
          tenantId,
          planId,
          planVersionId: selectedPlan?.activeVersionId ?? undefined,
          billingIntervalCode,
          currencyCode,
          startAsTrial,
        },
      })
      toast.success('Subscription created.')
      setOpen(false)
      await router.invalidate()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to create subscription.')
    } finally {
      setSaving(false)
    }
  }

  const columns: ColumnDef<SubscriptionListItem>[] = [
    {
      accessorKey: 'companyName',
      header: 'Tenant',
      cell: ({ row }) => (
        <div>
          <p className="text-sm font-medium text-foreground">{row.original.companyName}</p>
          <p className="font-mono text-xs text-muted-foreground">{row.original.tenantCode}</p>
        </div>
      ),
    },
    {
      accessorKey: 'planName',
      header: 'Plan',
      cell: ({ row }) => (
        <div>
          <p className="text-sm font-medium">{row.original.planName}</p>
          <p className="font-mono text-xs text-muted-foreground">
            v{row.original.planVersionNumber} &middot; {row.original.billingIntervalCode}
          </p>
        </div>
      ),
    },
    {
      accessorKey: 'status',
      header: 'Status',
      cell: ({ row }) => (
        <div className="flex flex-wrap items-center gap-1.5">
          <StatusBadge status={row.original.status} />
          {row.original.cancelAtPeriodEnd ? (
            <Badge variant="outline" className="text-[11px]">
              Cancels at period end
            </Badge>
          ) : null}
        </div>
      ),
    },
    {
      accessorKey: 'unitAmount',
      header: 'Amount',
      cell: ({ row }) => (
        <span className="font-mono text-xs tabular-nums">
          {formatCurrency(row.original.unitAmount, row.original.currencyCode)}
        </span>
      ),
    },
    {
      accessorKey: 'currentPeriodEnd',
      header: 'Period End',
      cell: ({ row }) => (
        <span className="text-xs text-muted-foreground tabular-nums">
          {formatDate(row.original.currentPeriodEnd)}
        </span>
      ),
    },
    {
      id: 'actions',
      header: 'Actions',
      cell: ({ row }) => (
        <Button asChild size="sm" variant="outline">
          <Link to="/admin/subscriptions/$subscriptionId" params={{ subscriptionId: row.original.id }}>
            Inspect <ExternalLink className="ms-1 size-3" aria-hidden="true" />
          </Link>
        </Button>
      ),
    },
  ]

  return (
    <div className="space-y-6 text-start">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Subscriptions</h1>
          <p className="text-sm text-muted-foreground">
            Manage tenant plan assignments, trials, proration upgrades, pauses, and cancellations.
          </p>
        </div>
        {canManage ? (
          <Button size="sm" onClick={() => setOpen(true)}>
            <Plus className="me-1.5 size-4" aria-hidden="true" />
            New Subscription
          </Button>
        ) : null}
      </div>

      <DataTable
        columns={columns}
        data={data.items}
        searchKey="companyName"
        searchPlaceholder="Search subscriptions by tenant..."
        emptyTitle="No subscriptions yet"
        emptyDescription="Create a tenant subscription or approve a workspace registration to provision one."
      />

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <CreditCard className="size-4 text-primary" aria-hidden="true" />
              Create Tenant Subscription
            </DialogTitle>
            <DialogDescription>
              Assign an active plan version and billing cadence to a tenant organization.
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
              <span className="text-xs font-medium">Plan</span>
              <select
                value={planId}
                onChange={(e) => setPlanId(e.target.value)}
                className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm"
              >
                {data.plans.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>

            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-xs font-medium">Billing Interval</span>
                <select
                  value={billingIntervalCode}
                  onChange={(e) =>
                    setBillingIntervalCode(
                      e.target.value as 'free' | 'trial' | 'monthly' | 'quarterly' | 'annual' | 'custom',
                    )
                  }
                  className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm"
                >
                  <option value="monthly">Monthly</option>
                  <option value="quarterly">Quarterly</option>
                  <option value="annual">Annual</option>
                  <option value="trial">Trial</option>
                  <option value="free">Free</option>
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-medium">Currency</span>
                <select
                  value={currencyCode}
                  onChange={(e) => setCurrencyCode(e.target.value)}
                  className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm"
                >
                  <option value="USD">USD</option>
                  <option value="EGP">EGP</option>
                  <option value="SAR">SAR</option>
                  <option value="AED">AED</option>
                  <option value="EUR">EUR</option>
                </select>
              </label>
            </div>

            <label className="flex items-center gap-2 text-xs">
              <input
                type="checkbox"
                checked={startAsTrial}
                onChange={(e) => setStartAsTrial(e.target.checked)}
              />
              Start immediately in trial period
            </label>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button disabled={saving} onClick={handleCreate}>
              {saving ? 'Provisioning...' : 'Create Subscription'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
