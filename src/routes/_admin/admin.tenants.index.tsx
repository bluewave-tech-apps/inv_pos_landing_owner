import { useState } from 'react'
import { createFileRoute, Link, useRouter } from '@tanstack/react-router'
import type { ColumnDef } from '@tanstack/react-table'
import { Building2, ExternalLink, Plus } from 'lucide-react'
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
import { formatDate } from '@/lib/format'
import { PERMISSIONS } from '@/lib/permissions'
import { createTenant, listTenants } from '@/server/functions/tenants'
import type { TenantListItem } from '@/server/functions/tenants.server'
import type { DeploymentMode } from '@/types/domain'

export const Route = createFileRoute('/_admin/admin/tenants/')({
  loader: () => listTenants({ data: { page: 1, pageSize: 100 } }),
  head: () => ({
    meta: [{ title: 'Tenants Directory | BlueWave Control Plane' }],
  }),
  component: TenantsDirectoryPage,
})

function TenantsDirectoryPage() {
  const data = Route.useLoaderData()
  const router = useRouter()
  const canCreate = useStaffPermission(PERMISSIONS.TENANTS_CREATE)

  const [createOpen, setCreateOpen] = useState(false)
  const [companyName, setCompanyName] = useState('')
  const [email, setEmail] = useState('')
  const [ownerName, setOwnerName] = useState('')
  const [ownerEmail, setOwnerEmail] = useState('')
  const [deploymentMode, setDeploymentMode] = useState<DeploymentMode>('manual_pending')
  const [saving, setSaving] = useState(false)

  async function handleCreateTenant() {
    setSaving(true)
    try {
      const created = await createTenant({
        data: {
          companyName,
          email,
          ownerName,
          ownerEmail: ownerEmail || email,
          deploymentMode,
        },
      })
      toast.success(`Tenant ${created.tenantCode} created.`)
      setCreateOpen(false)
      setCompanyName('')
      setEmail('')
      setOwnerName('')
      setOwnerEmail('')
      await router.invalidate()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to create tenant.')
    } finally {
      setSaving(false)
    }
  }

  const columns: ColumnDef<TenantListItem>[] = [
    {
      accessorKey: 'tenantCode',
      header: 'Tenant Code',
      cell: ({ row }) => (
        <span className="font-mono text-xs font-semibold text-foreground">
          {row.original.tenantCode}
        </span>
      ),
    },
    {
      accessorKey: 'companyName',
      header: 'Organization',
      cell: ({ row }) => (
        <div>
          <p className="text-sm font-medium text-foreground">{row.original.companyName}</p>
          <p className="text-xs text-muted-foreground">{row.original.email}</p>
        </div>
      ),
    },
    {
      accessorKey: 'status',
      header: 'Status',
      cell: ({ row }) => <StatusBadge status={row.original.status} />,
    },
    {
      accessorKey: 'deploymentMode',
      header: 'Deployment',
      cell: ({ row }) => (
        <Badge variant="outline" className="font-mono text-xs">
          {row.original.deploymentMode ?? 'manual_pending'}
        </Badge>
      ),
    },
    {
      accessorKey: 'isPublicReference',
      header: 'Public Showcase',
      cell: ({ row }) =>
        row.original.publicReferenceOptedOut ? (
          <Badge variant="outline">Opted Out</Badge>
        ) : row.original.isPublicReference ? (
          <Badge variant="secondary">Approved Ref</Badge>
        ) : (
          <span className="text-xs text-muted-foreground">Private</span>
        ),
    },
    {
      accessorKey: 'registeredAt',
      header: 'Registered',
      cell: ({ row }) => (
        <span className="text-xs text-muted-foreground tabular-nums">
          {formatDate(row.original.registeredAt)}
        </span>
      ),
    },
    {
      id: 'actions',
      header: 'Workspace',
      cell: ({ row }) => (
        <Button size="sm" variant="outline" asChild>
          <Link to="/admin/tenants/$tenantId" params={{ tenantId: row.original.id }}>
            Manage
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
          <h1 className="text-2xl font-semibold tracking-tight">Tenants Directory</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Manage tenant profiles, lifecycle states, deployment modes, onboarding checklists, and
            public showcase privacy controls.
          </p>
        </div>
        {canCreate ? (
          <Button onClick={() => setCreateOpen(true)}>
            <Plus className="me-1.5 size-4" aria-hidden="true" />
            New Tenant
          </Button>
        ) : null}
      </div>

      <DataTable
        columns={columns}
        data={data.items}
        searchPlaceholder="Search tenant code, company name, or email..."
      />

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Building2 className="size-4 text-primary" aria-hidden="true" />
              Provision New Tenant
            </DialogTitle>
            <DialogDescription>
              Create a control-plane tenant record with default onboarding steps and deployment
              tracking.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2 text-start">
            <div className="space-y-1">
              <label className="text-xs font-medium">Company Name</label>
              <Input value={companyName} onChange={(e) => setCompanyName(e.target.value)} />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium">Organization Email</label>
              <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label className="text-xs font-medium">Primary Owner Name</label>
                <Input value={ownerName} onChange={(e) => setOwnerName(e.target.value)} />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium">Primary Owner Email</label>
                <Input
                  type="email"
                  value={ownerEmail}
                  placeholder={email}
                  onChange={(e) => setOwnerEmail(e.target.value)}
                />
              </div>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium">Deployment Mode</label>
              <select
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
                value={deploymentMode}
                onChange={(e) => setDeploymentMode(e.target.value as DeploymentMode)}
              >
                <option value="manual_pending">manual_pending</option>
                <option value="shared_schema">shared_schema</option>
                <option value="dedicated_db">dedicated_db</option>
              </select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button disabled={saving} onClick={() => void handleCreateTenant()}>
              {saving ? 'Creating...' : 'Create Tenant'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
