import { createFileRoute, Link, useRouter } from '@tanstack/react-router'
import type { ColumnDef } from '@tanstack/react-table'
import { Eye } from 'lucide-react'
import { useState } from 'react'
import { DataTable } from '@/components/blocks/data-table'
import { StatusBadge } from '@/components/blocks/status-badge'
import { Button } from '@/components/ui/button'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { DEFAULT_LOCALE, translate, translateStatus, useI18n } from '@/i18n'
import { formatDateTime } from '@/lib/format'
import { listRegistrationRequests } from '@/server/functions/registrations'
import type { RegistrationRequestListItem } from '@/server/functions/registrations.server'

const STATUS_FILTERS = ['all', 'pending', 'under_review', 'approved', 'rejected'] as const

export const Route = createFileRoute('/_admin/admin/registrations/')({
  loader: async ({ context }) => {
    const res = await listRegistrationRequests({ data: { page: 1, pageSize: 100 } })
    return { ...res, locale: context.locale }
  },
  head: ({ loaderData }) => ({
    meta: [
      { title: translate(loaderData?.locale ?? DEFAULT_LOCALE, 'admin.registrations.metaTitle') },
    ],
  }),
  component: RegistrationsQueuePage,
})

function RegistrationsQueuePage() {
  const data = Route.useLoaderData()
  const router = useRouter()
  const { locale, t } = useI18n()
  const [statusFilter, setStatusFilter] = useState<(typeof STATUS_FILTERS)[number]>('all')

  const filteredItems =
    statusFilter === 'all' ? data.items : data.items.filter((item) => item.status === statusFilter)

  const columns: ColumnDef<RegistrationRequestListItem>[] = [
    {
      accessorKey: 'requestCode',
      header: t('admin.registrations.colCode'),
      cell: ({ row }) => (
        <span className="font-mono text-xs font-semibold text-foreground">
          {row.original.requestCode}
        </span>
      ),
    },
    {
      accessorKey: 'companyName',
      header: t('admin.registrations.colOrg'),
      cell: ({ row }) => (
        <div>
          <p className="text-sm font-medium text-foreground">{row.original.companyName}</p>
          <p className="text-xs text-muted-foreground">
            {row.original.contactName} &middot; {row.original.email}
          </p>
        </div>
      ),
    },
    {
      accessorKey: 'countryName',
      header: t('admin.registrations.colCountry'),
      cell: ({ row }) => (
        <span className="text-xs text-muted-foreground">{row.original.countryName ?? '—'}</span>
      ),
    },
    {
      accessorKey: 'status',
      header: t('admin.registrations.colStatus'),
      cell: ({ row }) => <StatusBadge status={row.original.status} />,
    },
    {
      accessorKey: 'createdAt',
      header: t('admin.registrations.colSubmitted'),
      cell: ({ row }) => (
        <span className="text-xs text-muted-foreground tabular-nums">
          {formatDateTime(row.original.createdAt, undefined, locale)}
        </span>
      ),
    },
    {
      id: 'actions',
      header: t('admin.registrations.colReview'),
      cell: ({ row }) => (
        <Button size="sm" variant="outline" asChild>
          <Link to="/admin/registrations/$requestId" params={{ requestId: row.original.id }}>
            <Eye className="me-1.5 size-3.5" aria-hidden="true" />
            {t('common.actions.inspect')}
          </Link>
        </Button>
      ),
    },
  ]

  return (
    <div className="space-y-6 text-start">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            {t('admin.registrations.title')}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {t('admin.registrations.subtitlePrefix')}
            <code>sys_admin</code>
            {t('admin.registrations.subtitleOr')}
            <code>app_owner</code>.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => void router.invalidate()}>
          {t('admin.registrations.refreshQueue')}
        </Button>
      </div>

      <Tabs
        value={statusFilter}
        onValueChange={(val) => setStatusFilter(val as (typeof STATUS_FILTERS)[number])}
      >
        <TabsList className="w-full overflow-x-auto sm:w-fit">
          {STATUS_FILTERS.map((st) => (
            <TabsTrigger key={st} value={st}>
              {st === 'all' ? t('common.units.all') : translateStatus(locale, st)}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      <DataTable
        columns={columns}
        data={filteredItems}
        searchPlaceholder={t('admin.registrations.searchPlaceholder')}
      />
    </div>
  )
}
