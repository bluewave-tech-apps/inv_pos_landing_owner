import { createFileRoute, Link } from '@tanstack/react-router'
import { ExternalLink } from 'lucide-react'
import { StatusBadge } from '@/components/blocks/status-badge'
import { Button } from '@/components/ui/button'
import { translateInterval, useI18n } from '@/i18n'
import { formatCurrency, formatDate } from '@/lib/format'
import { listSubscriptions } from '@/server/functions/subscriptions'

export const Route = createFileRoute('/_admin/admin/tenants/$tenantId/subscription')({
  loader: ({ params }) => listSubscriptions({ data: params.tenantId }),
  component: TenantSubscriptionPage,
})

function TenantSubscriptionPage() {
  const data = Route.useLoaderData()
  const { locale, t } = useI18n()

  return (
    <div className="space-y-4 text-start">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-base font-semibold">{t('admin.tenants.subView.title')}</h2>
          <p className="text-xs text-muted-foreground">{t('admin.tenants.subView.subtitle')}</p>
        </div>
        <Button asChild size="sm" variant="outline">
          <Link to="/admin/subscriptions">{t('admin.tenants.subView.manageAll')}</Link>
        </Button>
      </div>

      {data.items.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
          {t('admin.tenants.subView.empty')}
        </div>
      ) : (
        <div className="space-y-3">
          {data.items.map((sub) => (
            <div
              key={sub.id}
              className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-border bg-card p-4"
            >
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <p className="text-sm font-semibold">
                    {sub.planName} (v{sub.planVersionNumber})
                  </p>
                  <StatusBadge status={sub.status} />
                </div>
                <p className="text-xs text-muted-foreground">
                  {translateInterval(locale, sub.billingIntervalCode)} &middot;{' '}
                  {formatDate(sub.currentPeriodStart, undefined, locale)} &ndash;{' '}
                  {formatDate(sub.currentPeriodEnd, undefined, locale)}
                </p>
              </div>
              <div className="flex items-center gap-3">
                <span className="font-mono text-sm font-medium tabular-nums">
                  {formatCurrency(sub.unitAmount, sub.currencyCode, locale)}
                </span>
                <Button asChild size="sm" variant="outline">
                  <Link
                    to="/admin/subscriptions/$subscriptionId"
                    params={{ subscriptionId: sub.id }}
                  >
                    {t('common.actions.inspect')}{' '}
                    <ExternalLink className="ms-1 size-3 rtl:-scale-x-100" aria-hidden="true" />
                  </Link>
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
