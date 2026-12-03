import { useState } from 'react'
import { createFileRoute } from '@tanstack/react-router'
import type { ColumnDef } from '@tanstack/react-table'
import { Eye } from 'lucide-react'
import { DataTable } from '@/components/blocks/data-table'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { DEFAULT_LOCALE, translate, translateModuleName, useI18n } from '@/i18n'
import { formatDateTime } from '@/lib/format'
import { listAuditLogs } from '@/server/functions/rbac'
import type { AuditLogListItem } from '@/server/functions/rbac.server'

export const Route = createFileRoute('/_admin/admin/audit-logs')({
  loader: async ({ context }) => {
    const res = await listAuditLogs({ data: { page: 1, pageSize: 50 } })
    return { ...res, locale: context.locale }
  },
  head: ({ loaderData }) => ({
    meta: [{ title: translate(loaderData?.locale ?? DEFAULT_LOCALE, 'admin.auditLogs.metaTitle') }],
  }),
  component: AdminAuditLogsPage,
})

function AdminAuditLogsPage() {
  const data = Route.useLoaderData()
  const { locale, t } = useI18n()
  const [selected, setSelected] = useState<AuditLogListItem | null>(null)

  const columns: ColumnDef<AuditLogListItem>[] = [
    {
      accessorKey: 'createdAt',
      header: t('admin.auditLogs.colTimestamp'),
      cell: ({ row }) => (
        <span className="text-xs text-muted-foreground tabular-nums">
          {formatDateTime(row.original.createdAt, locale)}
        </span>
      ),
    },
    {
      accessorKey: 'moduleCode',
      header: t('admin.auditLogs.colModule'),
      cell: ({ row }) => (
        <Badge variant="outline" className="font-mono text-xs">
          {translateModuleName(locale, row.original.moduleCode, row.original.moduleCode)}
        </Badge>
      ),
    },
    {
      accessorKey: 'action',
      header: t('admin.auditLogs.colAction'),
      cell: ({ row }) => (
        <span className="font-mono text-xs font-medium text-foreground">
          {row.original.action}
        </span>
      ),
    },
    {
      accessorKey: 'entityType',
      header: t('admin.auditLogs.colEntity'),
      cell: ({ row }) => (
        <span className="text-xs text-muted-foreground">
          {row.original.entityType}
          {row.original.entityId ? ` (${row.original.entityId.slice(0, 8)})` : ''}
        </span>
      ),
    },
    {
      accessorKey: 'actorRoleCode',
      header: t('admin.auditLogs.colActorRole'),
      cell: ({ row }) => (
        <span className="text-xs text-muted-foreground">
          {row.original.actorRoleCode ?? t('admin.auditLogs.publicSystem')}
        </span>
      ),
    },
    {
      id: 'inspect',
      header: t('admin.auditLogs.colPayload'),
      cell: ({ row }) => (
        <Button variant="ghost" size="sm" onClick={() => setSelected(row.original)}>
          <Eye className="me-1 size-3.5" aria-hidden="true" />
          {t('common.actions.inspect')}
        </Button>
      ),
    },
  ]

  return (
    <div className="space-y-6 text-start">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{t('admin.auditLogs.title')}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {t('admin.auditLogs.subtitlePrefix')}
          <code dir="ltr">bluewave_core.platform_audit_logs</code>
          {t('admin.auditLogs.subtitleSuffix', {
            shown: data.items.length,
            total: data.total,
          })}
        </p>
      </div>

      <DataTable
        columns={columns}
        data={data.items}
        searchKey="action"
        searchPlaceholder={t('admin.auditLogs.searchPlaceholder')}
        pageSize={20}
      />

      <Dialog open={Boolean(selected)} onOpenChange={(open) => !open && setSelected(null)}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="font-mono text-base">{selected?.action}</DialogTitle>
            <DialogDescription>
              {selected
                ? `${translateModuleName(locale, selected.moduleCode, selected.moduleCode)} · ${formatDateTime(selected.createdAt, locale)}`
                : ''}
            </DialogDescription>
          </DialogHeader>
          {selected ? (
            <div className="max-h-[60vh] space-y-3 overflow-y-auto text-xs">
              <div className="grid gap-2 rounded-lg border bg-muted/40 p-3 sm:grid-cols-2">
                <div>
                  <p className="text-muted-foreground">{t('admin.auditLogs.correlationId')}</p>
                  <p dir="ltr" className="font-mono">
                    {selected.correlationId ?? t('common.units.na')}
                  </p>
                </div>
                <div>
                  <p className="text-muted-foreground">{t('admin.auditLogs.ipAddress')}</p>
                  <p dir="ltr" className="font-mono">
                    {selected.ipAddress ?? t('common.units.na')}
                  </p>
                </div>
              </div>
              <div>
                <p className="mb-1 font-semibold">{t('admin.auditLogs.beforeData')}</p>
                <pre dir="ltr" className="overflow-x-auto rounded-lg border bg-muted/30 p-3">
                  {JSON.stringify(selected.beforeData, null, 2)}
                </pre>
              </div>
              <div>
                <p className="mb-1 font-semibold">{t('admin.auditLogs.afterData')}</p>
                <pre dir="ltr" className="overflow-x-auto rounded-lg border bg-muted/30 p-3">
                  {JSON.stringify(selected.afterData, null, 2)}
                </pre>
              </div>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  )
}
