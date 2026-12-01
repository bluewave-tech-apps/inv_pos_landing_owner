import { useState } from 'react'
import { createFileRoute, useRouter } from '@tanstack/react-router'
import { Save, Shield } from 'lucide-react'
import { toast } from 'sonner'
import { useStaffPermission } from '@/components/blocks/admin-shell'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { PERMISSIONS } from '@/lib/permissions'
import { listRolesAndPermissions, updateRolePermissions } from '@/server/functions/rbac'

export const Route = createFileRoute('/_admin/admin/roles')({
  loader: () => listRolesAndPermissions(),
  head: () => ({
    meta: [{ title: 'Roles & Matrix | BlueWave Control Plane' }],
  }),
  component: AdminRolesPage,
})

function AdminRolesPage() {
  const { roles, permissions } = Route.useLoaderData()
  const router = useRouter()
  const canManage = useStaffPermission(PERMISSIONS.ROLES_MANAGE)

  const [selectedRoleId, setSelectedRoleId] = useState<string>(roles[0]?.id ?? '')
  const activeRole = roles.find((r) => r.id === selectedRoleId) ?? roles[0]
  const [selectedPermIds, setSelectedPermIds] = useState<string[]>(
    activeRole?.permissionIds ?? [],
  )
  const [saving, setSaving] = useState(false)

  function handleSelectRole(roleId: string) {
    setSelectedRoleId(roleId)
    const found = roles.find((r) => r.id === roleId)
    setSelectedPermIds(found?.permissionIds ?? [])
  }

  function togglePerm(permId: string) {
    if (!canManage) return
    setSelectedPermIds((prev) =>
      prev.includes(permId) ? prev.filter((id) => id !== permId) : [...prev, permId],
    )
  }

  async function handleSaveMatrix() {
    if (!activeRole) return
    setSaving(true)
    try {
      await updateRolePermissions({
        data: { roleId: activeRole.id, permissionIds: selectedPermIds },
      })
      toast.success(`Updated permissions for ${activeRole.name}.`)
      await router.invalidate()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to save role permissions.')
    } finally {
      setSaving(false)
    }
  }

  const permsByModule = new Map<string, typeof permissions>()
  for (const perm of permissions) {
    const list = permsByModule.get(perm.moduleName) ?? []
    list.push(perm)
    permsByModule.set(perm.moduleName, list)
  }

  return (
    <div className="space-y-6 text-start">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Roles &amp; Permission Matrix</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Inspect and govern role-to-permission assignments enforced by server middleware and
            PostgreSQL RLS.
          </p>
        </div>
        {canManage && activeRole ? (
          <Button disabled={saving} onClick={() => void handleSaveMatrix()}>
            <Save className="me-1.5 size-4" aria-hidden="true" />
            {saving ? 'Saving...' : 'Save Role Permissions'}
          </Button>
        ) : null}
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="space-y-2 lg:col-span-4">
          {roles.map((role) => (
            <button
              key={role.id}
              type="button"
              onClick={() => handleSelectRole(role.id)}
              className={`surface-hairline w-full rounded-xl p-4 text-start transition-colors ${
                activeRole?.id === role.id
                  ? 'border-primary bg-accent/60'
                  : 'bg-card hover:bg-muted/40'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Shield className="size-4 text-primary" aria-hidden="true" />
                  <span className="font-semibold text-foreground">{role.name}</span>
                </div>
                <Badge variant="secondary" className="tabular-nums">
                  {role.permissionIds.length} perms
                </Badge>
              </div>
              <p className="mt-1 font-mono text-xs text-muted-foreground">{role.code}</p>
              {role.description ? (
                <p className="mt-1.5 text-xs text-muted-foreground">{role.description}</p>
              ) : null}
            </button>
          ))}
        </div>

        <div className="space-y-4 lg:col-span-8">
          {Array.from(permsByModule.entries()).map(([moduleName, perms]) => (
            <Card key={moduleName} className="surface-hairline">
              <CardHeader className="pb-3">
                <CardTitle className="text-base">{moduleName}</CardTitle>
                <CardDescription className="text-xs">
                  {perms.length} granular capability flags
                </CardDescription>
              </CardHeader>
              <CardContent className="grid gap-2 sm:grid-cols-2">
                {perms.map((perm) => {
                  const checked = selectedPermIds.includes(perm.id)
                  return (
                    <label
                      key={perm.id}
                      className={`flex cursor-pointer items-start gap-2.5 rounded-lg border p-2.5 text-sm ${
                        checked ? 'border-primary/50 bg-accent/40' : 'border-border'
                      }`}
                    >
                      <input
                        type="checkbox"
                        disabled={!canManage}
                        checked={checked}
                        onChange={() => togglePerm(perm.id)}
                        className="mt-0.5 size-4 accent-primary"
                      />
                      <div>
                        <p className="font-mono text-xs font-medium text-foreground">{perm.code}</p>
                        {perm.description ? (
                          <p className="text-xs text-muted-foreground">{perm.description}</p>
                        ) : null}
                      </div>
                    </label>
                  )
                })}
              </CardContent>
            </Card>
          ))}
        </div>
      </div>
    </div>
  )
}
