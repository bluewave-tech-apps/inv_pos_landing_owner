import { createFileRoute, useRouter } from '@tanstack/react-router'
import type { ColumnDef } from '@tanstack/react-table'
import { Plus, UserCog } from 'lucide-react'
import { useId, useState } from 'react'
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
import { DEFAULT_LOCALE, translate, translateRoleName, translateStatus, useI18n } from '@/i18n'
import { formatDateTime } from '@/lib/format'
import { PERMISSIONS } from '@/lib/permissions'
import { inviteOrUpdatePlatformUser, listPlatformUsers } from '@/server/functions/rbac'
import type { PlatformUserListItem } from '@/server/functions/rbac.server'

export const Route = createFileRoute('/_admin/admin/platform-users')({
  loader: async ({ context }) => {
    const res = await listPlatformUsers()
    return { ...res, locale: context.locale }
  },
  head: ({ loaderData }) => ({
    meta: [
      { title: translate(loaderData?.locale ?? DEFAULT_LOCALE, 'admin.platformUsers.metaTitle') },
    ],
  }),
  component: PlatformUsersPage,
})

function PlatformUsersPage() {
  const { users, availableRoles } = Route.useLoaderData()
  const router = useRouter()
  const { locale, t } = useI18n()
  const canManage = useStaffPermission(PERMISSIONS.PLATFORM_USERS_MANAGE)
  const idPrefix = useId()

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
    setStatus('invited')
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

  function handleTempPasswordChange(value: string) {
    setTempPassword(value)
    if (!editing) {
      if (value.trim().length > 0 && status === 'invited') {
        setStatus('active')
      } else if (value.trim().length === 0 && status === 'active') {
        setStatus('invited')
      }
    }
  }

  async function handleSave() {
    setSaving(true)
    try {
      const trimmedTempPassword = tempPassword.trim()
      await inviteOrUpdatePlatformUser({
        data: {
          platformUserId: editing?.id ?? null,
          email,
          fullName,
          status,
          isActive,
          roleIds,
          ...(trimmedTempPassword.length > 0 ? { temporaryPassword: trimmedTempPassword } : {}),
        },
      })
      toast.success(
        editing ? t('admin.platformUsers.toastUpdated') : t('admin.platformUsers.toastProvisioned'),
      )
      setDialogOpen(false)
      await router.invalidate()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('admin.platformUsers.toastError'))
    } finally {
      setSaving(false)
    }
  }

  const columns: ColumnDef<PlatformUserListItem>[] = [
    {
      accessorKey: 'fullName',
      header: t('admin.platformUsers.colStaff'),
      cell: ({ row }) => (
        <div className="text-start">
          <p className="font-medium text-foreground">{row.original.fullName}</p>
          <p dir="ltr" className="text-xs text-muted-foreground">
            {row.original.email}
          </p>
        </div>
      ),
    },
    {
      id: 'roles',
      header: t('admin.platformUsers.colRoles'),
      cell: ({ row }) => (
        <div className="flex flex-wrap gap-1">
          {row.original.roles.map((r) => (
            <Badge key={r.id} variant="secondary" className="text-xs">
              {translateRoleName(locale, r.code, r.name)}
            </Badge>
          ))}
        </div>
      ),
    },
    {
      accessorKey: 'status',
      header: t('admin.platformUsers.colStatus'),
      cell: ({ row }) => <StatusBadge status={row.original.status} />,
    },
    {
      accessorKey: 'lastLoginAt',
      header: t('admin.platformUsers.colLastLogin'),
      cell: ({ row }) => (
        <span className="text-xs text-muted-foreground tabular-nums">
          {row.original.lastLoginAt
            ? formatDateTime(row.original.lastLoginAt, locale)
            : t('common.units.never')}
        </span>
      ),
    },
    {
      id: 'actions',
      header: t('admin.platformUsers.colActions'),
      cell: ({ row }) =>
        canManage ? (
          <Button variant="outline" size="sm" onClick={() => openEdit(row.original)}>
            <UserCog className="me-1.5 size-3.5" aria-hidden="true" />
            {t('common.actions.manage')}
          </Button>
        ) : null,
    },
  ]

  return (
    <div className="space-y-6 text-start">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            {t('admin.platformUsers.title')}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {t('admin.platformUsers.subtitlePrefix')}
            <code dir="ltr">bluewave_core.platform_users</code>.
          </p>
        </div>
        {canManage ? (
          <Button onClick={openCreate}>
            <Plus className="me-1.5 size-4" aria-hidden="true" />
            {t('admin.platformUsers.addStaffBtn')}
          </Button>
        ) : null}
      </div>

      <DataTable
        columns={columns}
        data={users}
        searchKey="fullName"
        searchPlaceholder={t('admin.platformUsers.searchPlaceholder')}
      />

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {editing ? t('admin.platformUsers.editTitle') : t('admin.platformUsers.addTitle')}
            </DialogTitle>
            <DialogDescription>{t('admin.platformUsers.dialogDesc')}</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor={`${idPrefix}-full-name`} className="text-sm font-medium">
                {t('admin.platformUsers.fullName')}
              </label>
              <Input
                id={`${idPrefix}-full-name`}
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor={`${idPrefix}-staff-email`} className="text-sm font-medium">
                {t('admin.platformUsers.staffEmail')}
              </label>
              <Input
                id={`${idPrefix}-staff-email`}
                type="email"
                dir="ltr"
                disabled={Boolean(editing)}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
            {!editing ? (
              <div className="space-y-1.5">
                <label htmlFor={`${idPrefix}-temp-password`} className="text-sm font-medium">
                  {t('admin.platformUsers.initialPassword')}
                </label>
                <Input
                  id={`${idPrefix}-temp-password`}
                  type="password"
                  dir="ltr"
                  value={tempPassword}
                  onChange={(e) => handleTempPasswordChange(e.target.value)}
                />
                {tempPassword.trim().length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    {t('admin.platformUsers.inviteHint')}
                  </p>
                ) : null}
              </div>
            ) : null}
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label htmlFor={`${idPrefix}-status`} className="text-sm font-medium">
                  {t('admin.platformUsers.status')}
                </label>
                <select
                  id={`${idPrefix}-status`}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                  value={status}
                  onChange={(e) => setStatus(e.target.value as typeof status)}
                >
                  <option value="active">{translateStatus(locale, 'active')}</option>
                  <option value="invited">{translateStatus(locale, 'invited')}</option>
                  <option value="suspended">{translateStatus(locale, 'suspended')}</option>
                  <option value="deactivated">{translateStatus(locale, 'deactivated')}</option>
                </select>
              </div>
              <label className="flex items-center gap-2 pt-6 text-sm font-medium">
                <input
                  type="checkbox"
                  checked={isActive}
                  onChange={(e) => setIsActive(e.target.checked)}
                />
                {t('admin.platformUsers.accountActive')}
              </label>
            </div>
            <div className="space-y-2">
              <p className="text-sm font-medium">{t('admin.platformUsers.assignedRoles')}</p>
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
                    <span>{translateRoleName(locale, role.code, role.name)}</span>
                  </label>
                ))}
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)}>
              {t('common.actions.cancel')}
            </Button>
            <Button disabled={saving} onClick={() => void handleSave()}>
              {saving ? t('common.actions.saving') : t('admin.platformUsers.saveBtn')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
