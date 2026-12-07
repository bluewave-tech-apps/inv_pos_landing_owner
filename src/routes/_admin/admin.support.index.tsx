import { createFileRoute, Link, useRouter } from '@tanstack/react-router'
import type { ColumnDef } from '@tanstack/react-table'
import { ExternalLink, LifeBuoy, Plus } from 'lucide-react'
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
import { Textarea } from '@/components/ui/textarea'
import {
  DEFAULT_LOCALE,
  translate,
  translateSupportCategory,
  translateSupportPriority,
  useI18n,
} from '@/i18n'
import { formatDateTime } from '@/lib/format'
import { PERMISSIONS } from '@/lib/permissions'
import { createTicket, listTickets } from '@/server/functions/support'
import type { SupportTicketListItem } from '@/server/functions/support.server'

export const Route = createFileRoute('/_admin/admin/support/')({
  loader: async ({ context }) => {
    const res = await listTickets()
    return { ...res, locale: context.locale }
  },
  head: ({ loaderData }) => ({
    meta: [{ title: translate(loaderData?.locale ?? DEFAULT_LOCALE, 'admin.support.metaTitle') }],
  }),
  component: AdminSupportQueuePage,
})

function AdminSupportQueuePage() {
  const data = Route.useLoaderData()
  const router = useRouter()
  const { locale, t } = useI18n()
  const canManage = useStaffPermission(PERMISSIONS.SUPPORT_MANAGE)
  const idPrefix = useId()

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
      toast.success(t('admin.support.toastCreated', { number: created.ticketNumber }))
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
      toast.error(err instanceof Error ? err.message : t('admin.support.toastCreateError'))
    } finally {
      setSaving(false)
    }
  }

  const columns: ColumnDef<SupportTicketListItem>[] = [
    {
      accessorKey: 'ticketNumber',
      header: t('admin.support.colNumber'),
      cell: ({ row }) => (
        <span className="font-mono text-xs font-semibold">{row.original.ticketNumber}</span>
      ),
    },
    {
      accessorKey: 'subject',
      header: t('admin.support.colSubject'),
      cell: ({ row }) => (
        <div>
          <p className="text-sm font-medium">{row.original.subject}</p>
          <p className="text-xs text-muted-foreground">
            {row.original.requesterName} &middot;{' '}
            {translateSupportCategory(locale, row.original.categoryName, row.original.categoryName)}
          </p>
        </div>
      ),
    },
    {
      accessorKey: 'priorityName',
      header: t('admin.support.colPriority'),
      cell: ({ row }) => (
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge variant="outline" className="text-xs">
            {translateSupportPriority(locale, row.original.priorityCode, row.original.priorityName)}
          </Badge>
          {row.original.slaBreached ? (
            <Badge variant="destructive" className="text-[10px]">
              {t('admin.support.slaBreached')}
            </Badge>
          ) : null}
        </div>
      ),
    },
    {
      accessorKey: 'status',
      header: t('admin.support.colStatus'),
      cell: ({ row }) => <StatusBadge status={row.original.status} />,
    },
    {
      accessorKey: 'assignedToName',
      header: t('admin.support.colAssignee'),
      cell: ({ row }) => (
        <span className="text-xs text-muted-foreground">
          {row.original.assignedToName ?? t('admin.support.unassigned')}
        </span>
      ),
    },
    {
      accessorKey: 'resolutionDueAt',
      header: t('admin.support.colResolutionDue'),
      cell: ({ row }) => (
        <span className="text-xs text-muted-foreground tabular-nums">
          {row.original.resolutionDueAt
            ? formatDateTime(row.original.resolutionDueAt, locale)
            : '—'}
        </span>
      ),
    },
    {
      id: 'actions',
      header: t('admin.support.colOpen'),
      cell: ({ row }) => (
        <Button asChild size="sm" variant="outline">
          <Link to="/admin/support/$ticketId" params={{ ticketId: row.original.id }}>
            {t('admin.support.threadBtn')}{' '}
            <ExternalLink className="ms-1 size-3 rtl:-scale-x-100" aria-hidden="true" />
          </Link>
        </Button>
      ),
    },
  ]

  return (
    <div className="space-y-6 text-start">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{t('admin.support.title')}</h1>
          <p className="text-sm text-muted-foreground">{t('admin.support.subtitle')}</p>
        </div>
        {canManage ? (
          <Button size="sm" onClick={() => setOpen(true)}>
            <Plus className="me-1.5 size-4" aria-hidden="true" />
            {t('admin.support.newTicketBtn')}
          </Button>
        ) : null}
      </div>

      <DataTable
        columns={columns}
        data={data.items}
        searchKey="subject"
        searchPlaceholder={t('admin.support.searchPlaceholder')}
        emptyTitle={t('admin.support.emptyTitle')}
        emptyDescription={t('admin.support.emptyDescription')}
      />

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <LifeBuoy className="size-4 text-primary" aria-hidden="true" />
              {t('admin.support.modalTitle')}
            </DialogTitle>
            <DialogDescription>{t('admin.support.modalDesc')}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-sm">
            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-xs font-medium">{t('admin.support.category')}</span>
                <select
                  value={categoryId}
                  onChange={(e) => setCategoryId(e.target.value)}
                  className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm"
                >
                  {data.categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {translateSupportCategory(locale, c.code, c.name)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium">{t('admin.support.priority')}</span>
                <select
                  value={priorityId}
                  onChange={(e) => setPriorityId(e.target.value)}
                  className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm"
                >
                  {data.priorities.map((p) => (
                    <option key={p.id} value={p.id}>
                      {translateSupportPriority(locale, p.code, p.name)}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label className="block space-y-1">
              <span className="text-xs font-medium">{t('admin.support.tenantOptional')}</span>
              <select
                value={tenantId}
                onChange={(e) => setTenantId(e.target.value)}
                className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm"
              >
                <option value="">{t('admin.support.generalUnlinked')}</option>
                {data.tenants.map((tenant) => (
                  <option key={tenant.id} value={tenant.id}>
                    {tenant.companyName} ({tenant.tenantCode})
                  </option>
                ))}
              </select>
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label htmlFor={`${idPrefix}-requester-name`} className="block space-y-1">
                <span className="text-xs font-medium">{t('admin.support.requesterName')}</span>
                <Input
                  id={`${idPrefix}-requester-name`}
                  value={requesterName}
                  onChange={(e) => setRequesterName(e.target.value)}
                />
              </label>
              <label htmlFor={`${idPrefix}-requester-email`} className="block space-y-1">
                <span className="text-xs font-medium">{t('admin.support.requesterEmail')}</span>
                <Input
                  id={`${idPrefix}-requester-email`}
                  type="email"
                  dir="ltr"
                  value={requesterEmail}
                  onChange={(e) => setRequesterEmail(e.target.value)}
                />
              </label>
            </div>
            <label htmlFor={`${idPrefix}-subject`} className="block space-y-1">
              <span className="text-xs font-medium">{t('admin.support.subject')}</span>
              <Input
                id={`${idPrefix}-subject`}
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
              />
            </label>
            <label htmlFor={`${idPrefix}-initial-message`} className="block space-y-1">
              <span className="text-xs font-medium">{t('admin.support.initialMessage')}</span>
              <Textarea
                id={`${idPrefix}-initial-message`}
                rows={3}
                value={initialMessage}
                onChange={(e) => setInitialMessage(e.target.value)}
              />
            </label>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              {t('common.actions.cancel')}
            </Button>
            <Button disabled={saving} onClick={handleCreate}>
              {saving ? t('common.actions.creating') : t('admin.support.createTicketBtn')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
