import { useState } from 'react'
import { createFileRoute, useRouter } from '@tanstack/react-router'
import { Save, Shield } from 'lucide-react'
import { toast } from 'sonner'
import { useStaffPermission } from '@/components/blocks/admin-shell'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
  DEFAULT_LOCALE,
  translate,
  translateModuleName,
  translateRoleDescription,
  translateRoleName,
  useI18n,
} from '@/i18n'
import { PERMISSIONS } from '@/lib/permissions'
import { listRolesAndPermissions, updateRolePermissions } from '@/server/functions/rbac'

export const Route = createFileRoute('/_admin/admin/roles')({
  loader: async ({ context }) => {
    const res = await listRolesAndPermissions()
    return { ...res, locale: context.locale }
  },
  head: ({ loaderData }) => ({
    meta: [{ title: translate(loaderData?.locale ?? DEFAULT_LOCALE, 'admin.roles.metaTitle') }],
  }),
  component: AdminRolesPage,
})

function AdminRolesPage() {
  const { roles, permissions } = Route.useLoaderData()
  const router = useRouter()
  const { locale, t } = useI18n()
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
      toast.success(
        t('admin.roles.toastSaved', {
          role: translateRoleName(locale, activeRole.code, activeRole.name),
        }),
      )
      await router.invalidate()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('admin.roles.toastError'))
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
          <h1 className="text-2xl font-semibold tracking-tight">{t('admin.roles.title')}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{t('admin.roles.subtitle')}</p>
        </div>
        {canManage && activeRole ? (
          <Button disabled={saving} onClick={() => void handleSaveMatrix()}>
            <Save className="me-1.5 size-4" aria-hidden="true" />
            {saving ? t('common.actions.saving') : t('admin.roles.saveBtn')}
          </Button>
        ) : null}
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="space-y-2 lg:col-span-4">
          {roles.map((role) => {
            const desc = translateRoleDescription(locale, role.code, role.description)
            return (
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
                    <span className="font-semibold text-foreground">
                      {translateRoleName(locale, role.code, role.name)}
                    </span>
                  </div>
                  <Badge variant="secondary" className="tabular-nums">
                    {t('admin.roles.permsCount', { count: role.permissionIds.length })}
                  </Badge>
                </div>
                <p className="mt-1 font-mono text-xs text-muted-foreground">{role.code}</p>
                {desc ? <p className="mt-1.5 text-xs text-muted-foreground">{desc}</p> : null}
              </button>
            )
          })}
        </div>

        <div className="space-y-4 lg:col-span-8">
          {Array.from(permsByModule.entries()).map(([moduleName, perms]) => (
            <Card key={moduleName} className="surface-hairline">
              <CardHeader className="pb-3">
                <CardTitle className="text-base">
                  {translateModuleName(locale, moduleName, moduleName)}
                </CardTitle>
                <CardDescription className="text-xs">
                  {t('admin.roles.moduleCapabilitiesCount', { count: perms.length })}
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
