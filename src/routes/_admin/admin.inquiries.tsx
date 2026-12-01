import { useState } from 'react'
import { createFileRoute, useRouter } from '@tanstack/react-router'
import type { ColumnDef } from '@tanstack/react-table'
import { toast } from 'sonner'
import { useStaffPermission } from '@/components/blocks/admin-shell'
import { DataTable } from '@/components/blocks/data-table'
import { StatusBadge } from '@/components/blocks/status-badge'
import { Badge } from '@/components/ui/badge'
import { formatDateTime } from '@/lib/format'
import { PERMISSIONS } from '@/lib/permissions'
import { listInquiries, updateInquiryStatus } from '@/server/functions/inquiries'
import type { PublicInquiryDTO } from '@/server/functions/inquiries.server'
import type { InquiryStatus } from '@/types/domain'

export const Route = createFileRoute('/_admin/admin/inquiries')({
  loader: () => listInquiries(),
  head: () => ({
    meta: [{ title: 'Public Inquiries | BlueWave Control Plane' }],
  }),
  component: AdminInquiriesPage,
})

function AdminInquiriesPage() {
  const data = Route.useLoaderData()
  const router = useRouter()
  const canManage = useStaffPermission(PERMISSIONS.INQUIRIES_MANAGE)
  const [updatingId, setUpdatingId] = useState<string | null>(null)

  async function handleStatusChange(inquiryId: string, status: InquiryStatus) {
    setUpdatingId(inquiryId)
    try {
      await updateInquiryStatus({
        data: { inquiryId, status },
      })
      toast.success('Inquiry status updated.')
      await router.invalidate()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to update inquiry.')
    } finally {
      setUpdatingId(null)
    }
  }

  const columns: ColumnDef<PublicInquiryDTO>[] = [
    {
      accessorKey: 'inquiryCode',
      header: 'Code',
      cell: ({ row }) => (
        <span className="font-mono text-xs font-semibold">{row.original.inquiryCode}</span>
      ),
    },
    {
      accessorKey: 'subject',
      header: 'Inquiry',
      cell: ({ row }) => (
        <div>
          <p className="text-sm font-medium">{row.original.subject}</p>
          <p className="text-xs text-muted-foreground">
            {row.original.fullName} &middot; {row.original.email}
            {row.original.companyName ? ` (${row.original.companyName})` : ''}
          </p>
        </div>
      ),
    },
    {
      accessorKey: 'inquiryType',
      header: 'Category',
      cell: ({ row }) => (
        <Badge variant="outline" className="text-xs capitalize">
          {row.original.inquiryType.replaceAll('_', ' ')}
        </Badge>
      ),
    },
    {
      accessorKey: 'status',
      header: 'Status',
      cell: ({ row }) => <StatusBadge status={row.original.status} />,
    },
    {
      accessorKey: 'createdAt',
      header: 'Submitted',
      cell: ({ row }) => (
        <span className="text-xs text-muted-foreground tabular-nums">
          {formatDateTime(row.original.createdAt)}
        </span>
      ),
    },
    {
      id: 'actions',
      header: 'Triage',
      cell: ({ row }) =>
        canManage ? (
          <select
            disabled={updatingId === row.original.id}
            value={row.original.status}
            onChange={(e) => handleStatusChange(row.original.id, e.target.value as InquiryStatus)}
            className="h-8 rounded-md border border-input bg-background px-2 text-xs"
          >
            <option value="new">New</option>
            <option value="in_review">In Review</option>
            <option value="responded">Responded</option>
            <option value="qualified">Qualified</option>
            <option value="closed">Closed</option>
            <option value="spam">Spam</option>
          </select>
        ) : (
          <span className="text-xs text-muted-foreground">Read-only</span>
        ),
    },
  ]

  return (
    <div className="space-y-6 text-start">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Public Inquiries Triage</h1>
        <p className="text-sm text-muted-foreground">
          Review inbound sales, product, demo, partnership, and technical contact form submissions.
        </p>
      </div>

      <DataTable
        columns={columns}
        data={data.items}
        searchKey="subject"
        searchPlaceholder="Search inquiries by subject..."
        emptyTitle="No inbound inquiries"
        emptyDescription="Website contact submissions appear here for commercial and technical triage."
      />
    </div>
  )
}
