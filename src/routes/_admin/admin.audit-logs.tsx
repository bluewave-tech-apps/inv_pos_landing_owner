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
import { formatDateTime } from '@/lib/format'
import { listAuditLogs } from '@/server/functions/rbac'
import type { AuditLogListItem } from '@/server/functions/rbac.server'

export const Route = createFileRoute('/_admin/admin/audit-logs')({
  loader: () => listAuditLogs({ data: { page: 1, pageSize: 50 } }),
  head: () => ({
    meta: [{ title: 'Audit Logs | BlueWave Control Plane' }],
  }),
  component: AdminAuditLogsPage,
})

function AdminAuditLogsPage() {
  const data = Route.useLoaderData()
  const [selected, setSelected] = useState<AuditLogListItem | null>(null)

  const columns: ColumnDef<AuditLogListItem>[] = [
    {
      accessorKey: 'createdAt',
      header: 'Timestamp',
      cell: ({ row }) => (
        <span className="text-xs text-muted-foreground tabular-nums">
          {formatDateTime(row.original.createdAt)}
        </span>
      ),
    },
    {
      accessorKey: 'moduleCode',
      header: 'Module',
      cell: ({ row }) => (
        <Badge variant="outline" className="font-mono text-xs">
          {row.original.moduleCode}
        </Badge>
      ),
    },
    {
      accessorKey: 'action',
      header: 'Action',
      cell: ({ row }) => (
        <span className="font-mono text-xs font-medium text-foreground">
          {row.original.action}
        </span>
      ),
    },
    {
      accessorKey: 'entityType',
      header: 'Entity',
      cell: ({ row }) => (
        <span className="text-xs text-muted-foreground">
          {row.original.entityType}
          {row.original.entityId ? ` (${row.original.entityId.slice(0, 8)})` : ''}
        </span>
      ),
    },
    {
      accessorKey: 'actorRoleCode',
      header: 'Actor Role',
      cell: ({ row }) => (
        <span className="text-xs text-muted-foreground">
          {row.original.actorRoleCode ?? 'public/system'}
        </span>
      ),
    },
    {
      id: 'inspect',
      header: 'Payload',
      cell: ({ row }) => (
        <Button variant="ghost" size="sm" onClick={() => setSelected(row.original)}>
          <Eye className="me-1 size-3.5" aria-hidden="true" />
          Inspect
        </Button>
      ),
    },
  ]

  return (
    <div className="space-y-6 text-start">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Immutable Audit Log Explorer</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Append-only governance records (<code>bluewave_core.platform_audit_logs</code>). Showing{' '}
          {data.items.length} of {data.total} entries.
        </p>
      </div>

      <DataTable
        columns={columns}
        data={data.items}
        searchKey="action"
        searchPlaceholder="Filter by action (e.g. settings.updated)..."
        pageSize={20}
      />

      <Dialog open={Boolean(selected)} onOpenChange={(open) => !open && setSelected(null)}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="font-mono text-base">{selected?.action}</DialogTitle>
            <DialogDescription>
              {selected ? `${selected.moduleCode} · ${formatDateTime(selected.createdAt)}` : ''}
            </DialogDescription>
          </DialogHeader>
          {selected ? (
            <div className="max-h-[60vh] space-y-3 overflow-y-auto text-xs">
              <div className="grid gap-2 rounded-lg border bg-muted/40 p-3 sm:grid-cols-2">
                <div>
                  <p className="text-muted-foreground">Correlation ID</p>
                  <p className="font-mono">{selected.correlationId ?? 'n/a'}</p>
                </div>
                <div>
                  <p className="text-muted-foreground">IP Address</p>
                  <p className="font-mono">{selected.ipAddress ?? 'n/a'}</p>
                </div>
              </div>
              <div>
                <p className="mb-1 font-semibold">Before Data</p>
                <pre className="overflow-x-auto rounded-lg border bg-muted/30 p-3">
                  {JSON.stringify(selected.beforeData, null, 2)}
                </pre>
              </div>
              <div>
                <p className="mb-1 font-semibold">After Data</p>
                <pre className="overflow-x-auto rounded-lg border bg-muted/30 p-3">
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
