import { createFileRoute, Link, Outlet, useRouterState } from '@tanstack/react-router'
import { ArrowLeft } from 'lucide-react'
import { StatusBadge } from '@/components/blocks/status-badge'
import { Badge } from '@/components/ui/badge'
import { DEFAULT_LOCALE, translate, useI18n } from '@/i18n'
import { getTenantDetail } from '@/server/functions/tenants'

export const Route = createFileRoute('/_admin/admin/tenants/$tenantId')({
  loader: async ({ params, context }) => {
    const tenant = await getTenantDetail({ data: params.tenantId })
    return { tenant, locale: context.locale }
  },
  head: ({ loaderData }) => ({
    meta: [
      {
        title: translate(loaderData?.locale ?? DEFAULT_LOCALE, 'admin.tenants.detail.metaTitle', {
          name: loaderData?.tenant.companyName ?? 'Tenant',
        }),
      },
    ],
  }),
  component: TenantDetailLayout,
})

function TenantDetailLayout() {
  const { tenant } = Route.useLoaderData()
  const { t } = useI18n()
  const pathname = useRouterState({ select: (s) => s.location.pathname })

  const base = `/admin/tenants/${tenant.id}`
  const navItems = [
    {
      label: t('admin.tenants.detail.tabOverview'),
      to: '/admin/tenants/$tenantId' as const,
      active: pathname === base,
    },
    {
      label: t('admin.tenants.detail.tabSubscription'),
      to: '/admin/tenants/$tenantId/subscription' as const,
      active: pathname.startsWith(`${base}/subscription`),
    },
    {
      label: t('admin.tenants.detail.tabBilling'),
      to: '/admin/tenants/$tenantId/billing' as const,
      active: pathname.startsWith(`${base}/billing`),
    },
    {
      label: t('admin.tenants.detail.tabUsage'),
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
          <ArrowLeft className="me-1 size-3.5 rtl:rotate-180" aria-hidden="true" />
          {t('admin.tenants.detail.backToDirectory')}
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
          {t('admin.tenants.detail.defaultCurrencyLabel', {
            email: tenant.email,
            currency: tenant.defaultCurrencyCode,
          })}
        </p>

        <nav
          className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pt-2 pb-1"
          aria-label={t('admin.tenants.detail.navAria')}
        >
          {navItems.map((item) => (
            <Link
              key={item.to}
              to={item.to}
              params={{ tenantId: tenant.id }}
              className={`shrink-0 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                item.active
                  ? 'bg-primary text-primary-foreground shadow-xs'
                  : 'border border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground'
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
