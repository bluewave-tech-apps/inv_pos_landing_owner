import { createFileRoute, useRouter } from '@tanstack/react-router'
import { Plus, Trash2 } from 'lucide-react'
import { useId, useState } from 'react'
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
import { DEFAULT_LOCALE, translate, useI18n } from '@/i18n'
import { formatDateTime } from '@/lib/format'
import { PERMISSIONS } from '@/lib/permissions'
import {
  listPlatformUsers,
  listRolesAndPermissions,
  setUserPermissionOverride,
} from '@/server/functions/rbac'

export const Route = createFileRoute('/_admin/admin/permissions')({
  loader: async ({ context }) => {
    const [matrix, staff] = await Promise.all([listRolesAndPermissions(), listPlatformUsers()])
    return { matrix, staff, locale: context.locale }
  },
  head: ({ loaderData }) => ({
    meta: [
      { title: translate(loaderData?.locale ?? DEFAULT_LOCALE, 'admin.permissions.metaTitle') },
    ],
  }),
  component: AdminPermissionsPage,
})

function AdminPermissionsPage() {
  const { matrix, staff } = Route.useLoaderData()
  const router = useRouter()
  const { locale, t } = useI18n()
  const canOverride = useStaffPermission(PERMISSIONS.PERMISSIONS_OVERRIDE)
  const idPrefix = useId()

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
      toast.success(t('admin.permissions.toastSaved'))
      setOpen(false)
      setReason('')
      await router.invalidate()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('admin.permissions.toastSaveError'))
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
      toast.success(t('admin.permissions.toastRemoved'))
      await router.invalidate()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('admin.permissions.toastRemoveError'))
    }
  }

  return (
    <div className="space-y-6 text-start">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{t('admin.permissions.title')}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{t('admin.permissions.subtitle')}</p>
        </div>
        {canOverride ? (
          <Button onClick={() => setOpen(true)}>
            <Plus className="me-1.5 size-4" aria-hidden="true" />
            {t('admin.permissions.addBtn')}
          </Button>
        ) : null}
      </div>

      <Card className="surface-hairline">
        <CardHeader>
          <CardTitle className="text-base">{t('admin.permissions.cardTitle')}</CardTitle>
          <CardDescription>{t('admin.permissions.cardDesc')}</CardDescription>
        </CardHeader>
        <CardContent>
          {matrix.overrides.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('admin.permissions.empty')}</p>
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
                      <span dir="ltr" className="text-xs text-muted-foreground">
                        ({ov.userEmail})
                      </span>
                      <Badge variant={ov.effect === 'allow' ? 'default' : 'destructive'}>
                        {ov.effect === 'allow'
                          ? t('admin.permissions.effectAllow')
                          : t('admin.permissions.effectDeny')}
                      </Badge>
                      <span className="font-mono text-xs text-foreground">{ov.permissionCode}</span>
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {t('admin.permissions.reasonLine', {
                        reason: ov.reason,
                        date: formatDateTime(ov.createdAt, locale),
                      })}
                    </p>
                  </div>
                  {canOverride ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => void handleRemove(ov.platformUserId, ov.permissionId)}
                    >
                      <Trash2 className="me-1 size-3.5 text-destructive" aria-hidden="true" />
                      {t('common.actions.remove')}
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
            <DialogTitle>{t('admin.permissions.modalTitle')}</DialogTitle>
            <DialogDescription>{t('admin.permissions.modalDesc')}</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor={`${idPrefix}-staff-member`} className="text-sm font-medium">
                {t('admin.permissions.staffMember')}
              </label>
              <select
                id={`${idPrefix}-staff-member`}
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
              <label htmlFor={`${idPrefix}-permission`} className="text-sm font-medium">
                {t('admin.permissions.permission')}
              </label>
              <select
                id={`${idPrefix}-permission`}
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
              <label htmlFor={`${idPrefix}-effect`} className="text-sm font-medium">
                {t('admin.permissions.effect')}
              </label>
              <select
                id={`${idPrefix}-effect`}
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                value={effect}
                onChange={(e) => setEffect(e.target.value as 'allow' | 'deny')}
              >
                <option value="allow">{t('admin.permissions.effectAllow')}</option>
                <option value="deny">{t('admin.permissions.effectDeny')}</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <label htmlFor={`${idPrefix}-reason`} className="text-sm font-medium">
                {t('admin.permissions.auditReason')}
              </label>
              <Input
                id={`${idPrefix}-reason`}
                placeholder={t('admin.permissions.reasonPlaceholder')}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              {t('common.actions.cancel')}
            </Button>
            <Button
              disabled={saving || reason.trim().length < 2}
              onClick={() => void handleGrant()}
            >
              {saving ? t('common.actions.saving') : t('admin.permissions.saveBtn')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
