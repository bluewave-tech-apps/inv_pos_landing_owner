import { useState } from 'react'
import { createFileRoute, useRouter } from '@tanstack/react-router'
import { Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { useStaffPermission } from '@/components/blocks/admin-shell'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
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
import {
  listPlatformUsers,
  listRolesAndPermissions,
  setUserPermissionOverride,
} from '@/server/functions/rbac'

export const Route = createFileRoute('/_admin/admin/permissions')({
  loader: async () => {
    const [matrix, staff] = await Promise.all([listRolesAndPermissions(), listPlatformUsers()])
    return { matrix, staff }
  },
  head: () => ({
    meta: [{ title: 'Permissions & Overrides | BlueWave Control Plane' }],
  }),
  component: AdminPermissionsPage,
})

function AdminPermissionsPage() {
  const { matrix, staff } = Route.useLoaderData()
  const router = useRouter()
  const canOverride = useStaffPermission(PERMISSIONS.PERMISSIONS_OVERRIDE)

  const [open, setOpen] = useState(false)
  const [platformUserId, setPlatformUserId] = useState(staff.users[0]?.id ?? '')
  const [permissionId, setPermissionId] = useState(matrix.permissions[0]?.id ?? '')
  const [effect, setEffect] = useState<'allow' | 'deny'>('allow')
  const [reason, setReason] = useState('')
  const [saving, setSaving] = useState(false)

  async function handleGrant() {
    setSaving(true)
    try {
      await setUserPermissionOverride({
        data: {
          platformUserId,
          permissionId,
          effect,
          reason,
          expiresAt: null,
        },
      })
      toast.success('Permission override saved.')
      setOpen(false)
      setReason('')
      await router.invalidate()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to save permission override.')
    } finally {
      setSaving(false)
    }
  }

  async function handleRemove(userId: string, permId: string) {
    try {
      await setUserPermissionOverride({
        data: {
          platformUserId: userId,
          permissionId: permId,
          effect: 'remove',
          reason: 'Revoked via Control Plane',
        },
      })
      toast.success('Permission override removed.')
      await router.invalidate()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to remove override.')
    }
  }

  return (
    <div className="space-y-6 text-start">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            Permissions &amp; User Overrides
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Per-user explicit allow/deny overrides evaluated ahead of role baselines (deny takes
            precedence).
          </p>
        </div>
        {canOverride ? (
          <Button onClick={() => setOpen(true)}>
            <Plus className="me-1.5 size-4" aria-hidden="true" />
            Grant / Deny Override
          </Button>
        ) : null}
      </div>

      <Card className="surface-hairline">
        <CardHeader>
          <CardTitle className="text-base">Active &amp; Historical User Overrides</CardTitle>
          <CardDescription>
            Audited overrides scoped to individual staff members.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {matrix.overrides.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No per-user permission overrides are currently configured.
            </p>
          ) : (
            <div className="divide-y">
              {matrix.overrides.map((ov) => (
                <div
                  key={ov.id}
                  className="flex flex-wrap items-center justify-between gap-4 py-3 text-sm"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-foreground">{ov.userFullName}</span>
                      <span className="text-xs text-muted-foreground">({ov.userEmail})</span>
                      <Badge variant={ov.effect === 'allow' ? 'default' : 'destructive'}>
                        {ov.effect}
                      </Badge>
                      <span className="font-mono text-xs text-foreground">{ov.permissionCode}</span>
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Reason: {ov.reason} &middot; Created {formatDateTime(ov.createdAt)}
                    </p>
                  </div>
                  {canOverride ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => void handleRemove(ov.platformUserId, ov.permissionId)}
                    >
                      <Trash2 className="me-1 size-3.5 text-destructive" aria-hidden="true" />
                      Remove
                    </Button>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Set User Permission Override</DialogTitle>
            <DialogDescription>
              Grant or explicitly deny a specific capability for one staff account.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Staff Member</label>
              <select
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                value={platformUserId}
                onChange={(e) => setPlatformUserId(e.target.value)}
              >
                {staff.users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.fullName} ({u.email})
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Permission</label>
              <select
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                value={permissionId}
                onChange={(e) => setPermissionId(e.target.value)}
              >
                {matrix.permissions.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.code}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Effect</label>
              <select
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                value={effect}
                onChange={(e) => setEffect(e.target.value as 'allow' | 'deny')}
              >
                <option value="allow">allow</option>
                <option value="deny">deny</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Audit Reason</label>
              <Input
                placeholder="Temporary escalation for quarterly reconciliation"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button disabled={saving || reason.trim().length < 2} onClick={() => void handleGrant()}>
              {saving ? 'Saving...' : 'Save Override'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
