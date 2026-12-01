import { createFileRoute, Link, Outlet, useRouterState } from '@tanstack/react-router'
import { ArrowLeft } from 'lucide-react'
import { StatusBadge } from '@/components/blocks/status-badge'
import { Badge } from '@/components/ui/badge'
import { getTenantDetail } from '@/server/functions/tenants'

export const Route = createFileRoute('/_admin/admin/tenants/$tenantId')({
  loader: ({ params }) => getTenantDetail({ data: params.tenantId }),
  head: ({ loaderData }) => ({
    meta: [{ title: `${loaderData?.companyName ?? 'Tenant'} | BlueWave Control Plane` }],
  }),
  component: TenantDetailLayout,
})

function TenantDetailLayout() {
  const tenant = Route.useLoaderData()
  const pathname = useRouterState({ select: (s) => s.location.pathname })

  const base = `/admin/tenants/${tenant.id}`
  const navItems = [
    { label: 'Overview & Entitlements', to: '/admin/tenants/$tenantId' as const, active: pathname === base },
    {
      label: 'Subscription',
      to: '/admin/tenants/$tenantId/subscription' as const,
      active: pathname.startsWith(`${base}/subscription`),
    },
    {
      label: 'Billing & Invoices',
      to: '/admin/tenants/$tenantId/billing' as const,
      active: pathname.startsWith(`${base}/billing`),
    },
    {
      label: 'Usage & Quotas',
      to: '/admin/tenants/$tenantId/usage' as const,
      active: pathname.startsWith(`${base}/usage`),
    },
  ]

  return (
    <div className="space-y-6 text-start">
      <div className="space-y-2 border-b border-border pb-4">
        <Link
          to="/admin/tenants"
          className="inline-flex items-center text-xs font-medium text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="me-1 size-3.5" aria-hidden="true" />
          Back to Tenants Directory
        </Link>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-semibold tracking-tight">{tenant.companyName}</h1>
          <StatusBadge status={tenant.status} />
          <Badge variant="outline" className="font-mono text-xs">
            {tenant.tenantCode}
          </Badge>
          {tenant.deployment ? (
            <Badge variant="secondary" className="font-mono text-xs">
              {tenant.deployment.deploymentMode}
            </Badge>
          ) : null}
        </div>
        <p className="text-xs text-muted-foreground">
          {tenant.email} &middot; Default currency {tenant.defaultCurrencyCode}
        </p>

        <nav className="flex flex-wrap gap-2 pt-2" aria-label="Tenant sections">
          {navItems.map((item) => (
            <Link
              key={item.to}
              to={item.to}
              params={{ tenantId: tenant.id }}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                item.active
                  ? 'bg-primary text-primary-foreground'
                  : 'border border-border bg-card text-muted-foreground hover:text-foreground'
              }`}
            >
              {item.label}
            </Link>
          ))}
        </nav>
      </div>

      <Outlet />
    </div>
  )
}
