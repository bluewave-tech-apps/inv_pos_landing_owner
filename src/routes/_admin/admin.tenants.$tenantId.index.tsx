import { createFileRoute } from '@tanstack/react-router'
import { TenantDetailTabs } from '@/features/tenants/tenant-detail-tabs'
import { getTenantDetail } from '@/server/functions/tenants'

export const Route = createFileRoute('/_admin/admin/tenants/$tenantId/')({
  loader: ({ params }) => getTenantDetail({ data: params.tenantId }),
  component: TenantOverviewIndexPage,
})

function TenantOverviewIndexPage() {
  const tenant = Route.useLoaderData()
  return <TenantDetailTabs tenant={tenant} />
}
