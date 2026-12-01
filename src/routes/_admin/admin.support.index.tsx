import { useState } from 'react'
import { createFileRoute, Link, useRouter } from '@tanstack/react-router'
import type { ColumnDef } from '@tanstack/react-table'
import { ExternalLink, LifeBuoy, Plus } from 'lucide-react'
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
import { Textarea } from '@/components/ui/textarea'
import { formatDateTime } from '@/lib/format'
import { PERMISSIONS } from '@/lib/permissions'
import { createTicket, listTickets } from '@/server/functions/support'
import type { SupportTicketListItem } from '@/server/functions/support.server'

export const Route = createFileRoute('/_admin/admin/support/')({
  loader: () => listTickets(),
  head: () => ({
    meta: [{ title: 'Support Queue | BlueWave Control Plane' }],
  }),
  component: AdminSupportQueuePage,
})

function AdminSupportQueuePage() {
  const data = Route.useLoaderData()
  const router = useRouter()
  const canManage = useStaffPermission(PERMISSIONS.SUPPORT_MANAGE)

  const [open, setOpen] = useState(false)
  const [tenantId, setTenantId] = useState('')
  const [categoryId, setCategoryId] = useState(data.categories[0]?.id ?? '')
  const [priorityId, setPriorityId] = useState(data.priorities[0]?.id ?? '')
  const [subject, setSubject] = useState('')
  const [requesterName, setRequesterName] = useState('')
  const [requesterEmail, setRequesterEmail] = useState('')
  const [initialMessage, setInitialMessage] = useState('')
  const [saving, setSaving] = useState(false)

  async function handleCreate() {
    setSaving(true)
    try {
      const created = await createTicket({
        data: {
          tenantId: tenantId || null,
          categoryId,
          priorityId,
          subject,
          requesterName,
          requesterEmail,
          initialMessage,
        },
      })
      toast.success(`Ticket ${created.ticketNumber} created.`)
      setOpen(false)
      setSubject('')
      setRequesterName('')
      setRequesterEmail('')
      setInitialMessage('')
      await router.navigate({
        to: '/admin/support/$ticketId',
        params: { ticketId: created.ticketId },
      })
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to create ticket.')
    } finally {
      setSaving(false)
    }
  }

  const columns: ColumnDef<SupportTicketListItem>[] = [
    {
      accessorKey: 'ticketNumber',
      header: 'Ticket #',
      cell: ({ row }) => (
        <span className="font-mono text-xs font-semibold">{row.original.ticketNumber}</span>
      ),
    },
    {
      accessorKey: 'subject',
      header: 'Subject',
      cell: ({ row }) => (
        <div>
          <p className="text-sm font-medium">{row.original.subject}</p>
          <p className="text-xs text-muted-foreground">
            {row.original.requesterName} &middot; {row.original.categoryName}
          </p>
        </div>
      ),
    },
    {
      accessorKey: 'priorityName',
      header: 'Priority / SLA',
      cell: ({ row }) => (
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge variant="outline" className="text-xs">
            {row.original.priorityName}
          </Badge>
          {row.original.slaBreached ? (
            <Badge variant="destructive" className="text-[10px]">
              SLA Breached
            </Badge>
          ) : null}
        </div>
      ),
    },
    {
      accessorKey: 'status',
      header: 'Status',
      cell: ({ row }) => <StatusBadge status={row.original.status} />,
    },
    {
      accessorKey: 'assignedToName',
      header: 'Assignee',
      cell: ({ row }) => (
        <span className="text-xs text-muted-foreground">
          {row.original.assignedToName ?? 'Unassigned'}
        </span>
      ),
    },
    {
      accessorKey: 'resolutionDueAt',
      header: 'Resolution Due',
      cell: ({ row }) => (
        <span className="text-xs text-muted-foreground tabular-nums">
          {row.original.resolutionDueAt ? formatDateTime(row.original.resolutionDueAt) : '—'}
        </span>
      ),
    },
    {
      id: 'actions',
      header: 'Open',
      cell: ({ row }) => (
        <Button asChild size="sm" variant="outline">
          <Link to="/admin/support/$ticketId" params={{ ticketId: row.original.id }}>
            Thread <ExternalLink className="ms-1 size-3" aria-hidden="true" />
          </Link>
        </Button>
      ),
    },
  ]

  return (
    <div className="space-y-6 text-start">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Support Operations Queue</h1>
          <p className="text-sm text-muted-foreground">
            Track tenant tickets, SLA response/resolution deadlines, staff assignments, and confidential internal notes.
          </p>
        </div>
        {canManage ? (
          <Button size="sm" onClick={() => setOpen(true)}>
            <Plus className="me-1.5 size-4" aria-hidden="true" />
            New Support Ticket
          </Button>
        ) : null}
      </div>

      <DataTable
        columns={columns}
        data={data.items}
        searchKey="subject"
        searchPlaceholder="Search support tickets..."
        emptyTitle="Support queue is empty"
        emptyDescription="Create a new support ticket or wait for customer inquiries to escalate."
      />

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <LifeBuoy className="size-4 text-primary" aria-hidden="true" />
              Open Support Ticket
            </DialogTitle>
            <DialogDescription>
              Priority automatically computes SLA first-response and resolution target deadlines.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-sm">
            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-xs font-medium">Category</span>
                <select
                  value={categoryId}
                  onChange={(e) => setCategoryId(e.target.value)}
                  className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm"
                >
                  {data.categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium">Priority</span>
                <select
                  value={priorityId}
                  onChange={(e) => setPriorityId(e.target.value)}
                  className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm"
                >
                  {data.priorities.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label className="block space-y-1">
              <span className="text-xs font-medium">Tenant (optional)</span>
              <select
                value={tenantId}
                onChange={(e) => setTenantId(e.target.value)}
                className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm"
              >
                <option value="">General / Unlinked</option>
                {data.tenants.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.companyName} ({t.tenantCode})
                  </option>
                ))}
              </select>
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-xs font-medium">Requester Name</span>
                <Input value={requesterName} onChange={(e) => setRequesterName(e.target.value)} />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium">Requester Email</span>
                <Input
                  type="email"
                  value={requesterEmail}
                  onChange={(e) => setRequesterEmail(e.target.value)}
                />
              </label>
            </div>
            <label className="block space-y-1">
              <span className="text-xs font-medium">Subject</span>
              <Input value={subject} onChange={(e) => setSubject(e.target.value)} />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium">Initial Message</span>
              <Textarea
                rows={3}
                value={initialMessage}
                onChange={(e) => setInitialMessage(e.target.value)}
              />
            </label>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button disabled={saving} onClick={handleCreate}>
              {saving ? 'Creating...' : 'Create Ticket'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
