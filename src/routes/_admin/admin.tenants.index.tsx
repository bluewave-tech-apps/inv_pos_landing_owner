import { createFileRoute, Link, useRouter } from '@tanstack/react-router'
import type { ColumnDef } from '@tanstack/react-table'
import { Building2, ExternalLink, Plus } from 'lucide-react'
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
import {
  type ProvisionedCredentialsData,
  ProvisionedCredentialsDialog,
} from '@/features/tenants/provisioned-credentials-dialog'
import { DEFAULT_LOCALE, translate, useI18n } from '@/i18n'
import { formatDate } from '@/lib/format'
import { PERMISSIONS } from '@/lib/permissions'
import { createTenant, listTenants } from '@/server/functions/tenants'
import type { TenantListItem } from '@/server/functions/tenants.server'
import type { DeploymentMode } from '@/types/domain'

export const Route = createFileRoute('/_admin/admin/tenants/')({
  loader: async ({ context }) => {
    const res = await listTenants({ data: { page: 1, pageSize: 100 } })
    return { ...res, locale: context.locale }
  },
  head: ({ loaderData }) => ({
    meta: [{ title: translate(loaderData?.locale ?? DEFAULT_LOCALE, 'admin.tenants.metaTitle') }],
  }),
  component: TenantsDirectoryPage,
})

function TenantsDirectoryPage() {
  const data = Route.useLoaderData()
  const router = useRouter()
  const { locale, t } = useI18n()
  const canCreate = useStaffPermission(PERMISSIONS.TENANTS_CREATE)
  const idPrefix = useId()

  const [createOpen, setCreateOpen] = useState(false)
  const [companyName, setCompanyName] = useState('')
  const [email, setEmail] = useState('')
  const [ownerName, setOwnerName] = useState('')
  const [ownerEmail, setOwnerEmail] = useState('')
  const [deploymentMode, setDeploymentMode] = useState<DeploymentMode>('dedicated_schema')
  const [saving, setSaving] = useState(false)
  const [provisionedCredentials, setProvisionedCredentials] =
    useState<ProvisionedCredentialsData | null>(null)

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
      toast.success(
        created.tenantSchemaName
          ? t('admin.tenants.toastCreatedProvisioned', {
              code: created.tenantCode,
              schema: created.tenantSchemaName,
            })
          : t('admin.tenants.toastCreated', { code: created.tenantCode }),
      )
      setCreateOpen(false)
      setCompanyName('')
      setEmail('')
      setOwnerName('')
      setOwnerEmail('')
      setDeploymentMode('dedicated_schema')
      if (created.provisioning?.temporaryPassword && created.tenantSchemaName) {
        setProvisionedCredentials({
          tenantCode: created.tenantCode,
          tenantSchemaName: created.tenantSchemaName,
          employeeNumber: created.provisioning.employeeNumber,
          email: created.provisioning.email,
          temporaryPassword: created.provisioning.temporaryPassword,
        })
      }
      await router.invalidate()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('admin.tenants.toastCreateError'))
      await router.invalidate().catch(() => {})
    } finally {
      setSaving(false)
    }
  }

  const columns: ColumnDef<TenantListItem>[] = [
    {
      accessorKey: 'tenantCode',
      header: t('admin.tenants.colCode'),
      cell: ({ row }) => (
        <span className="font-mono text-xs font-semibold text-foreground">
          {row.original.tenantCode}
        </span>
      ),
    },
    {
      accessorKey: 'companyName',
      header: t('admin.tenants.colOrg'),
      cell: ({ row }) => (
        <div>
          <p className="text-sm font-medium text-foreground">{row.original.companyName}</p>
          <p className="text-xs text-muted-foreground">{row.original.email}</p>
        </div>
      ),
    },
    {
      accessorKey: 'status',
      header: t('admin.tenants.colStatus'),
      cell: ({ row }) => <StatusBadge status={row.original.status} />,
    },
    {
      accessorKey: 'deploymentMode',
      header: t('admin.tenants.colDeployment'),
      cell: ({ row }) => (
        <Badge variant="outline" className="font-mono text-xs">
          {row.original.deploymentMode ?? 'manual_pending'}
        </Badge>
      ),
    },
    {
      accessorKey: 'isPublicReference',
      header: t('admin.tenants.colShowcase'),
      cell: ({ row }) =>
        row.original.publicReferenceOptedOut ? (
          <Badge variant="outline">{t('admin.tenants.showcaseOptedOut')}</Badge>
        ) : row.original.isPublicReference ? (
          <Badge variant="secondary">{t('admin.tenants.showcaseApproved')}</Badge>
        ) : (
          <span className="text-xs text-muted-foreground">
            {t('admin.tenants.showcasePrivate')}
          </span>
        ),
    },
    {
      accessorKey: 'registeredAt',
      header: t('admin.tenants.colRegistered'),
      cell: ({ row }) => (
        <span className="text-xs text-muted-foreground tabular-nums">
          {formatDate(row.original.registeredAt, undefined, locale)}
        </span>
      ),
    },
    {
      id: 'actions',
      header: t('admin.tenants.colWorkspace'),
      cell: ({ row }) => (
        <Button size="sm" variant="outline" asChild>
          <Link to="/admin/tenants/$tenantId" params={{ tenantId: row.original.id }}>
            {t('common.actions.manage')}
            <ExternalLink className="ms-1.5 size-3.5 rtl:-scale-x-100" aria-hidden="true" />
          </Link>
        </Button>
      ),
    },
  ]

  return (
    <div className="space-y-6 text-start">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{t('admin.tenants.title')}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{t('admin.tenants.subtitle')}</p>
        </div>
        {canCreate ? (
          <Button onClick={() => setCreateOpen(true)}>
            <Plus className="me-1.5 size-4" aria-hidden="true" />
            {t('admin.tenants.newTenant')}
          </Button>
        ) : null}
      </div>

      <DataTable
        columns={columns}
        data={data.items}
        searchPlaceholder={t('admin.tenants.searchPlaceholder')}
      />

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Building2 className="size-4 text-primary" aria-hidden="true" />
              {t('admin.tenants.createDialogTitle')}
            </DialogTitle>
            <DialogDescription>{t('admin.tenants.createDialogDesc')}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2 text-start">
            <div className="space-y-1">
              <label htmlFor={`${idPrefix}-company-name`} className="text-xs font-medium">
                {t('admin.tenants.companyName')}
              </label>
              <Input
                id={`${idPrefix}-company-name`}
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <label htmlFor={`${idPrefix}-org-email`} className="text-xs font-medium">
                {t('admin.tenants.orgEmail')}
              </label>
              <Input
                id={`${idPrefix}-org-email`}
                type="email"
                dir="ltr"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label htmlFor={`${idPrefix}-owner-name`} className="text-xs font-medium">
                  {t('admin.tenants.ownerName')}
                </label>
                <Input
                  id={`${idPrefix}-owner-name`}
                  value={ownerName}
                  onChange={(e) => setOwnerName(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <label htmlFor={`${idPrefix}-owner-email`} className="text-xs font-medium">
                  {t('admin.tenants.ownerEmail')}
                </label>
                <Input
                  id={`${idPrefix}-owner-email`}
                  type="email"
                  dir="ltr"
                  value={ownerEmail}
                  placeholder={email}
                  onChange={(e) => setOwnerEmail(e.target.value)}
                />
              </div>
            </div>
            <div className="space-y-1">
              <label htmlFor={`${idPrefix}-deployment-mode`} className="text-xs font-medium">
                {t('admin.tenants.deploymentMode')}
              </label>
              <select
                id={`${idPrefix}-deployment-mode`}
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
                value={deploymentMode}
                onChange={(e) => setDeploymentMode(e.target.value as DeploymentMode)}
              >
                <option value="dedicated_schema">dedicated_schema</option>
                <option value="manual_pending">manual_pending</option>
                <option value="shared_schema">shared_schema</option>
                <option value="dedicated_db">dedicated_db</option>
              </select>
              {deploymentMode === 'dedicated_schema' ? (
                <p className="rounded-md border border-primary/20 bg-primary/5 px-2.5 py-2 text-xs text-muted-foreground">
                  {t('admin.tenants.dedicatedSchemaHint')}
                </p>
              ) : null}
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>
              {t('common.actions.cancel')}
            </Button>
            <Button disabled={saving} onClick={() => void handleCreateTenant()}>
              {saving
                ? deploymentMode === 'dedicated_schema'
                  ? t('admin.registrations.provisioning')
                  : t('common.actions.creating')
                : t('admin.tenants.createBtn')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ProvisionedCredentialsDialog
        credentials={provisionedCredentials}
        onClose={() => setProvisionedCredentials(null)}
      />
    </div>
  )
}
