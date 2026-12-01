import { useState } from 'react'
import { createFileRoute, Link, useRouter } from '@tanstack/react-router'
import { ArrowLeft, Lock, Send, UserCheck } from 'lucide-react'
import { toast } from 'sonner'
import { useStaffPermission } from '@/components/blocks/admin-shell'
import { StatusBadge } from '@/components/blocks/status-badge'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { formatDateTime } from '@/lib/format'
import { PERMISSIONS } from '@/lib/permissions'
import { assignTicket, getTicketDetail, replyToTicket } from '@/server/functions/support'

export const Route = createFileRoute('/_admin/admin/support/$ticketId')({
  loader: ({ params }) => getTicketDetail({ data: params.ticketId }),
  head: ({ loaderData }) => ({
    meta: [{ title: `${loaderData?.ticketNumber ?? 'Ticket'} | BlueWave Support` }],
  }),
  component: AdminSupportTicketDetailPage,
})

function AdminSupportTicketDetailPage() {
  const ticket = Route.useLoaderData()
  const router = useRouter()
  const canManage = useStaffPermission(PERMISSIONS.SUPPORT_MANAGE)
  const canInternalNote = useStaffPermission(PERMISSIONS.SUPPORT_INTERNAL_NOTES)

  const [assigneeId, setAssigneeId] = useState(ticket.assignedToId ?? '')
  const [replyBody, setReplyBody] = useState('')
  const [isInternalNote, setIsInternalNote] = useState(false)
  const [nextStatus, setNextStatus] = useState(ticket.status)
  const [busy, setBusy] = useState(false)

  async function handleAssign() {
    setBusy(true)
    try {
      await assignTicket({
        data: {
          ticketId: ticket.id,
          assignedTo: assigneeId || null,
        },
      })
      toast.success('Ticket assignment updated.')
      await router.invalidate()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to assign ticket.')
    } finally {
      setBusy(false)
    }
  }

  async function handleReply() {
    if (!replyBody.trim()) return
    setBusy(true)
    try {
      await replyToTicket({
        data: {
          ticketId: ticket.id,
          body: replyBody,
          isInternalNote,
          nextStatus,
        },
      })
      toast.success(isInternalNote ? 'Internal note saved.' : 'Reply sent to requester.')
      setReplyBody('')
      await router.invalidate()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to send reply.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-6 text-start">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <Link
            to="/admin/support"
            className="inline-flex items-center text-xs font-medium text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="me-1 size-3.5" aria-hidden="true" />
            Back to Support Queue
          </Link>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="font-mono text-xl font-semibold">{ticket.ticketNumber}</h1>
            <StatusBadge status={ticket.status} />
            <Badge variant="outline" className="text-xs">
              {ticket.priorityName} &middot; {ticket.categoryName}
            </Badge>
            {ticket.slaBreached ? <Badge variant="destructive">SLA Breached</Badge> : null}
          </div>
          <p className="text-sm font-medium">{ticket.subject}</p>
          <p className="text-xs text-muted-foreground">
            Requester: {ticket.requesterName} ({ticket.requesterEmail}) &middot; Resolution due{' '}
            {ticket.resolutionDueAt ? formatDateTime(ticket.resolutionDueAt) : 'N/A'}
          </p>
        </div>

        {canManage ? (
          <div className="flex items-center gap-2">
            <select
              value={assigneeId}
              onChange={(e) => setAssigneeId(e.target.value)}
              className="h-8 rounded-md border border-input bg-background px-2 text-xs"
            >
              <option value="">Unassigned</option>
              {ticket.staffMembers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.fullName}
                </option>
              ))}
            </select>
            <Button size="sm" variant="outline" disabled={busy} onClick={handleAssign}>
              <UserCheck className="me-1 size-3.5" aria-hidden="true" />
              Assign
            </Button>
          </div>
        ) : null}
      </div>

      <div className="space-y-3">
        {ticket.messages.map((m) => (
          <div
            key={m.id}
            className={`rounded-lg border p-4 text-sm ${
              m.isInternalNote
                ? 'border-amber-500/40 bg-amber-500/5'
                : 'border-border bg-card'
            }`}
          >
            <div className="mb-1.5 flex items-center justify-between text-xs">
              <div className="flex items-center gap-2 font-medium">
                <span>{m.authorName}</span>
                {m.isInternalNote ? (
                  <Badge variant="outline" className="border-amber-500/50 text-amber-600">
                    <Lock className="me-1 size-3" aria-hidden="true" />
                    Internal Staff Note Only
                  </Badge>
                ) : (
                  <Badge variant="secondary" className="text-[11px] capitalize">
                    {m.authorType}
                  </Badge>
                )}
              </div>
              <span className="text-muted-foreground tabular-nums">{formatDateTime(m.createdAt)}</span>
            </div>
            <p className="whitespace-pre-wrap text-sm">{m.body}</p>
          </div>
        ))}
      </div>

      {canManage ? (
        <div className="space-y-3 rounded-lg border border-border bg-card p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-sm font-semibold">Post Reply or Internal Note</h2>
            <div className="flex items-center gap-3 text-xs">
              {canInternalNote ? (
                <label className="flex items-center gap-1.5 font-medium">
                  <input
                    type="checkbox"
                    checked={isInternalNote}
                    onChange={(e) => setIsInternalNote(e.target.checked)}
                  />
                  Internal note (hidden from customers)
                </label>
              ) : null}
              <select
                value={nextStatus}
                onChange={(e) => setNextStatus(e.target.value as typeof nextStatus)}
                className="h-8 rounded-md border border-input bg-background px-2 text-xs"
              >
                <option value="open">Open</option>
                <option value="assigned">Assigned</option>
                <option value="in_progress">In Progress</option>
                <option value="waiting_for_customer">Waiting for Customer</option>
                <option value="resolved">Resolved</option>
                <option value="closed">Closed</option>
              </select>
            </div>
          </div>

          <Textarea
            rows={4}
            value={replyBody}
            onChange={(e) => setReplyBody(e.target.value)}
            placeholder={
              isInternalNote
                ? 'Write an internal staff-only note...'
                : 'Write a customer-visible response...'
            }
          />
          <div className="flex justify-end">
            <Button size="sm" disabled={busy || !replyBody.trim()} onClick={handleReply}>
              <Send className="me-1.5 size-3.5" aria-hidden="true" />
              {isInternalNote ? 'Save Internal Note' : 'Send Reply'}
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  )
}
