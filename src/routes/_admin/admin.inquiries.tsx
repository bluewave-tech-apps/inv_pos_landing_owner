import { useState } from 'react'
import { createFileRoute, useRouter } from '@tanstack/react-router'
import type { ColumnDef } from '@tanstack/react-table'
import { toast } from 'sonner'
import { useStaffPermission } from '@/components/blocks/admin-shell'
import { DataTable } from '@/components/blocks/data-table'
import { StatusBadge } from '@/components/blocks/status-badge'
import { Badge } from '@/components/ui/badge'
import {
  DEFAULT_LOCALE,
  translate,
  translateInquiryType,
  translateStatus,
  useI18n,
} from '@/i18n'
import { formatDateTime } from '@/lib/format'
import { PERMISSIONS } from '@/lib/permissions'
import { listInquiries, updateInquiryStatus } from '@/server/functions/inquiries'
import type { PublicInquiryDTO } from '@/server/functions/inquiries.server'
import type { InquiryStatus } from '@/types/domain'

export const Route = createFileRoute('/_admin/admin/inquiries')({
  loader: async ({ context }) => {
    const res = await listInquiries()
    return { ...res, locale: context.locale }
  },
  head: ({ loaderData }) => ({
    meta: [{ title: translate(loaderData?.locale ?? DEFAULT_LOCALE, 'admin.inquiries.metaTitle') }],
  }),
  component: AdminInquiriesPage,
})

function AdminInquiriesPage() {
  const data = Route.useLoaderData()
  const router = useRouter()
  const { locale, t } = useI18n()
  const canManage = useStaffPermission(PERMISSIONS.INQUIRIES_MANAGE)
  const [updatingId, setUpdatingId] = useState<string | null>(null)

  async function handleStatusChange(inquiryId: string, status: InquiryStatus) {
    setUpdatingId(inquiryId)
    try {
      await updateInquiryStatus({
        data: { inquiryId, status },
      })
      toast.success(t('admin.inquiries.toastUpdated'))
      await router.invalidate()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('admin.inquiries.toastError'))
    } finally {
      setUpdatingId(null)
    }
  }

  const columns: ColumnDef<PublicInquiryDTO>[] = [
    {
      accessorKey: 'inquiryCode',
      header: t('admin.inquiries.colCode'),
      cell: ({ row }) => (
        <span className="font-mono text-xs font-semibold">{row.original.inquiryCode}</span>
      ),
    },
    {
      accessorKey: 'subject',
      header: t('admin.inquiries.colInquiry'),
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
      header: t('admin.inquiries.colCategory'),
      cell: ({ row }) => (
        <Badge variant="outline" className="text-xs">
          {translateInquiryType(locale, row.original.inquiryType)}
        </Badge>
      ),
    },
    {
      accessorKey: 'status',
      header: t('admin.inquiries.colStatus'),
      cell: ({ row }) => <StatusBadge status={row.original.status} />,
    },
    {
      accessorKey: 'createdAt',
      header: t('admin.inquiries.colSubmitted'),
      cell: ({ row }) => (
        <span className="text-xs text-muted-foreground tabular-nums">
          {formatDateTime(row.original.createdAt, locale)}
        </span>
      ),
    },
    {
      id: 'actions',
      header: t('admin.inquiries.colTriage'),
      cell: ({ row }) =>
        canManage ? (
          <select
            disabled={updatingId === row.original.id}
            value={row.original.status}
            onChange={(e) => handleStatusChange(row.original.id, e.target.value as InquiryStatus)}
            className="h-8 rounded-md border border-input bg-background px-2 text-xs"
          >
            <option value="new">{translateStatus(locale, 'new')}</option>
            <option value="in_review">{translateStatus(locale, 'in_review')}</option>
            <option value="responded">{translateStatus(locale, 'responded')}</option>
            <option value="qualified">{translateStatus(locale, 'qualified')}</option>
            <option value="closed">{translateStatus(locale, 'closed')}</option>
            <option value="spam">{translateStatus(locale, 'spam')}</option>
          </select>
        ) : (
          <span className="text-xs text-muted-foreground">{t('admin.inquiries.readOnly')}</span>
        ),
    },
  ]

  return (
    <div className="space-y-6 text-start">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{t('admin.inquiries.title')}</h1>
        <p className="text-sm text-muted-foreground">{t('admin.inquiries.subtitle')}</p>
      </div>

      <DataTable
        columns={columns}
        data={data.items}
        searchKey="subject"
        searchPlaceholder={t('admin.inquiries.searchPlaceholder')}
        emptyTitle={t('admin.inquiries.emptyTitle')}
        emptyDescription={t('admin.inquiries.emptyDescription')}
      />
    </div>
  )
}
