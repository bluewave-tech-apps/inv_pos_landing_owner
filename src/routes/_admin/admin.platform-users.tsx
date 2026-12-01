import { useState } from 'react'
import { createFileRoute, useRouter } from '@tanstack/react-router'
import type { ColumnDef } from '@tanstack/react-table'
import { Plus, UserCog } from 'lucide-react'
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
import { formatDateTime } from '@/lib/format'
import { PERMISSIONS } from '@/lib/permissions'
import { inviteOrUpdatePlatformUser, listPlatformUsers } from '@/server/functions/rbac'
import type { PlatformUserListItem } from '@/server/functions/rbac.server'

export const Route = createFileRoute('/_admin/admin/platform-users')({
  loader: () => listPlatformUsers(),
  head: () => ({
    meta: [{ title: 'Platform Staff | BlueWave Control Plane' }],
  }),
  component: PlatformUsersPage,
})

function PlatformUsersPage() {
  const { users, availableRoles } = Route.useLoaderData()
  const router = useRouter()
  const canManage = useStaffPermission(PERMISSIONS.PLATFORM_USERS_MANAGE)

  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<PlatformUserListItem | null>(null)
  const [email, setEmail] = useState('')
  const [fullName, setFullName] = useState('')
  const [status, setStatus] = useState<'invited' | 'active' | 'suspended' | 'deactivated'>('active')
  const [isActive, setIsActive] = useState(true)
  const [roleIds, setRoleIds] = useState<string[]>([])
  const [tempPassword, setTempPassword] = useState('')
  const [saving, setSaving] = useState(false)

  function openCreate() {
    setEditing(null)
    setEmail('')
    setFullName('')
    setStatus('active')
    setIsActive(true)
    setRoleIds(availableRoles[0] ? [availableRoles[0].id] : [])
    setTempPassword('')
    setDialogOpen(true)
  }

  function openEdit(user: PlatformUserListItem) {
    setEditing(user)
    setEmail(user.email)
    setFullName(user.fullName)
    setStatus(user.status)
    setIsActive(user.isActive)
    setRoleIds(user.roles.map((r) => r.id))
    setTempPassword('')
    setDialogOpen(true)
  }

  function toggleRole(id: string) {
    setRoleIds((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]))
  }

  async function handleSave() {
    setSaving(true)
    try {
      await inviteOrUpdatePlatformUser({
        data: {
          platformUserId: editing?.id ?? null,
          email,
          fullName,
          status,
          isActive,
          roleIds,
          ...(tempPassword.trim().length >= 8 ? { temporaryPassword: tempPassword.trim() } : {}),
        },
      })
      toast.success(editing ? 'Staff profile updated.' : 'Staff member provisioned.')
      setDialogOpen(false)
      await router.invalidate()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to save staff user.')
    } finally {
      setSaving(false)
    }
  }

  const columns: ColumnDef<PlatformUserListItem>[] = [
    {
      accessorKey: 'fullName',
      header: 'Staff Member',
      cell: ({ row }) => (
        <div className="text-start">
          <p className="font-medium text-foreground">{row.original.fullName}</p>
          <p className="text-xs text-muted-foreground">{row.original.email}</p>
        </div>
      ),
    },
    {
      id: 'roles',
      header: 'Roles',
      cell: ({ row }) => (
        <div className="flex flex-wrap gap-1">
          {row.original.roles.map((r) => (
            <Badge key={r.id} variant="secondary" className="text-xs">
              {r.name}
            </Badge>
          ))}
        </div>
      ),
    },
    {
      accessorKey: 'status',
      header: 'Status',
      cell: ({ row }) => <StatusBadge status={row.original.status} />,
    },
    {
      accessorKey: 'lastLoginAt',
      header: 'Last Login',
      cell: ({ row }) => (
        <span className="text-xs text-muted-foreground tabular-nums">
          {row.original.lastLoginAt ? formatDateTime(row.original.lastLoginAt) : 'Never'}
        </span>
      ),
    },
    {
      id: 'actions',
      header: 'Actions',
      cell: ({ row }) =>
        canManage ? (
          <Button variant="outline" size="sm" onClick={() => openEdit(row.original)}>
            <UserCog className="me-1.5 size-3.5" aria-hidden="true" />
            Manage
          </Button>
        ) : null,
    },
  ]

  return (
    <div className="space-y-6 text-start">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Platform Staff Directory</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Internal BlueWave operators authorized in <code>bluewave_core.platform_users</code>.
          </p>
        </div>
        {canManage ? (
          <Button onClick={openCreate}>
            <Plus className="me-1.5 size-4" aria-hidden="true" />
            Add Platform Staff
          </Button>
        ) : null}
      </div>

      <DataTable
        columns={columns}
        data={users}
        searchKey="fullName"
        searchPlaceholder="Search staff by name..."
      />

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{editing ? 'Edit Platform Staff' : 'Add Platform Staff'}</DialogTitle>
            <DialogDescription>
              Assign internal platform roles and control account activation status.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Full Name</label>
              <Input value={fullName} onChange={(e) => setFullName(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Staff Email</label>
              <Input
                type="email"
                disabled={Boolean(editing)}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
            {!editing ? (
              <div className="space-y-1.5">
                <label className="text-sm font-medium">
                  Initial Password (optional; leave blank to email invite)
                </label>
                <Input
                  type="password"
                  value={tempPassword}
                  onChange={(e) => setTempPassword(e.target.value)}
                />
              </div>
            ) : null}
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Status</label>
                <select
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                  value={status}
                  onChange={(e) => setStatus(e.target.value as typeof status)}
                >
                  <option value="active">active</option>
                  <option value="invited">invited</option>
                  <option value="suspended">suspended</option>
                  <option value="deactivated">deactivated</option>
                </select>
              </div>
              <label className="flex items-center gap-2 pt-6 text-sm font-medium">
                <input
                  type="checkbox"
                  checked={isActive}
                  onChange={(e) => setIsActive(e.target.checked)}
                />
                Account Active
              </label>
            </div>
            <div className="space-y-2">
              <p className="text-sm font-medium">Assigned Roles</p>
              <div className="grid gap-2 sm:grid-cols-2">
                {availableRoles.map((role) => (
                  <label
                    key={role.id}
                    className="flex cursor-pointer items-center gap-2 rounded-md border p-2 text-sm"
                  >
                    <input
                      type="checkbox"
                      checked={roleIds.includes(role.id)}
                      onChange={() => toggleRole(role.id)}
                    />
                    <span>{role.name}</span>
                  </label>
                ))}
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)}>
              Cancel
            </Button>
            <Button disabled={saving} onClick={() => void handleSave()}>
              {saving ? 'Saving...' : 'Save Staff Member'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
