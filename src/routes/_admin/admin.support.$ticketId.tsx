import { useState } from 'react'
import { createFileRoute, Link, useRouter } from '@tanstack/react-router'
import { ArrowLeft, Lock, Send, UserCheck } from 'lucide-react'
import { toast } from 'sonner'
import { useStaffPermission } from '@/components/blocks/admin-shell'
import { StatusBadge } from '@/components/blocks/status-badge'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import {
  DEFAULT_LOCALE,
  translate,
  translateStatus,
  translateSupportCategory,
  translateSupportPriority,
  useI18n,
} from '@/i18n'
import { formatDateTime } from '@/lib/format'
import { PERMISSIONS } from '@/lib/permissions'
import { assignTicket, getTicketDetail, replyToTicket } from '@/server/functions/support'

export const Route = createFileRoute('/_admin/admin/support/$ticketId')({
  loader: async ({ context, params }) => {
    const res = await getTicketDetail({ data: params.ticketId })
    return { ...res, locale: context.locale }
  },
  head: ({ loaderData }) => ({
    meta: [
      {
        title: translate(loaderData?.locale ?? DEFAULT_LOCALE, 'admin.support.detailMetaTitle', {
          number:
            loaderData?.ticketNumber ??
            translate(loaderData?.locale ?? DEFAULT_LOCALE, 'admin.support.colNumber'),
        }),
      },
    ],
  }),
  component: AdminSupportTicketDetailPage,
})

function AdminSupportTicketDetailPage() {
  const ticket = Route.useLoaderData()
  const router = useRouter()
  const { locale, t } = useI18n()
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
      toast.success(t('admin.support.toastAssigned'))
      await router.invalidate()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('admin.support.toastAssignError'))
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
      toast.success(
        isInternalNote ? t('admin.support.toastInternalSaved') : t('admin.support.toastReplySent'),
      )
      setReplyBody('')
      await router.invalidate()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('admin.support.toastReplyError'))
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
            <ArrowLeft className="me-1 size-3.5 rtl:rotate-180" aria-hidden="true" />
            {t('admin.support.backToQueue')}
          </Link>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="font-mono text-xl font-semibold">{ticket.ticketNumber}</h1>
            <StatusBadge status={ticket.status} />
            <Badge variant="outline" className="text-xs">
              {translateSupportPriority(locale, ticket.priorityCode, ticket.priorityName)} &middot;{' '}
              {translateSupportCategory(locale, ticket.categoryName, ticket.categoryName)}
            </Badge>
            {ticket.slaBreached ? (
              <Badge variant="destructive">{t('admin.support.slaBreached')}</Badge>
            ) : null}
          </div>
          <p className="text-sm font-medium">{ticket.subject}</p>
          <p className="text-xs text-muted-foreground">
            {t('admin.support.requesterLine', {
              name: ticket.requesterName,
              email: ticket.requesterEmail,
              due: ticket.resolutionDueAt
                ? formatDateTime(ticket.resolutionDueAt, locale)
                : t('common.units.na'),
            })}
          </p>
        </div>

        {canManage ? (
          <div className="flex items-center gap-2">
            <select
              value={assigneeId}
              onChange={(e) => setAssigneeId(e.target.value)}
              className="h-8 rounded-md border border-input bg-background px-2 text-xs"
            >
              <option value="">{t('admin.support.unassigned')}</option>
              {ticket.staffMembers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.fullName}
                </option>
              ))}
            </select>
            <Button size="sm" variant="outline" disabled={busy} onClick={handleAssign}>
              <UserCheck className="me-1 size-3.5" aria-hidden="true" />
              {t('common.actions.assign')}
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
                    {t('admin.support.internalNoteBadge')}
                  </Badge>
                ) : (
                  <Badge variant="secondary" className="text-[11px] capitalize">
                    {translateStatus(locale, m.authorType)}
                  </Badge>
                )}
              </div>
              <span className="text-muted-foreground tabular-nums">
                {formatDateTime(m.createdAt, locale)}
              </span>
            </div>
            <p className="whitespace-pre-wrap text-sm">{m.body}</p>
          </div>
        ))}
      </div>

      {canManage ? (
        <div className="space-y-3 rounded-lg border border-border bg-card p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-sm font-semibold">{t('admin.support.postReplyTitle')}</h2>
            <div className="flex items-center gap-3 text-xs">
              {canInternalNote ? (
                <label className="flex items-center gap-1.5 font-medium">
                  <input
                    type="checkbox"
                    checked={isInternalNote}
                    onChange={(e) => setIsInternalNote(e.target.checked)}
                  />
                  {t('admin.support.internalNoteToggle')}
                </label>
              ) : null}
              <select
                value={nextStatus}
                onChange={(e) => setNextStatus(e.target.value as typeof nextStatus)}
                className="h-8 rounded-md border border-input bg-background px-2 text-xs"
              >
                <option value="open">{translateStatus(locale, 'open')}</option>
                <option value="assigned">{translateStatus(locale, 'assigned')}</option>
                <option value="in_progress">{translateStatus(locale, 'in_progress')}</option>
                <option value="waiting_for_customer">
                  {translateStatus(locale, 'waiting_for_customer')}
                </option>
                <option value="resolved">{translateStatus(locale, 'resolved')}</option>
                <option value="closed">{translateStatus(locale, 'closed')}</option>
              </select>
            </div>
          </div>

          <Textarea
            rows={4}
            value={replyBody}
            onChange={(e) => setReplyBody(e.target.value)}
            placeholder={
              isInternalNote
                ? t('admin.support.internalPlaceholder')
                : t('admin.support.publicPlaceholder')
            }
          />
          <div className="flex justify-end">
            <Button size="sm" disabled={busy || !replyBody.trim()} onClick={handleReply}>
              <Send className="me-1.5 size-3.5 rtl:-scale-x-100" aria-hidden="true" />
              {isInternalNote ? t('admin.support.saveInternalNote') : t('admin.support.sendReply')}
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  )
}
