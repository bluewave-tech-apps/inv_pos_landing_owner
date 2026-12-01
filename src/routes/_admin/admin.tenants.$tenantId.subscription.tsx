import { createFileRoute, Link } from '@tanstack/react-router'
import { ExternalLink } from 'lucide-react'
import { StatusBadge } from '@/components/blocks/status-badge'
import { Button } from '@/components/ui/button'
import { formatCurrency, formatDate } from '@/lib/format'
import { listSubscriptions } from '@/server/functions/subscriptions'

export const Route = createFileRoute('/_admin/admin/tenants/$tenantId/subscription')({
  loader: ({ params }) => listSubscriptions({ data: params.tenantId }),
  component: TenantSubscriptionPage,
})

function TenantSubscriptionPage() {
  const data = Route.useLoaderData()

  return (
    <div className="space-y-4 text-start">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-base font-semibold">Tenant Subscriptions</h2>
          <p className="text-xs text-muted-foreground">
            Active and historical subscription contracts for this workspace.
          </p>
        </div>
        <Button asChild size="sm" variant="outline">
          <Link to="/admin/subscriptions">Manage All Subscriptions</Link>
        </Button>
      </div>

      {data.items.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
          No subscriptions attached to this tenant yet.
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
                  {sub.billingIntervalCode} &middot; {formatDate(sub.currentPeriodStart)} &ndash;{' '}
                  {formatDate(sub.currentPeriodEnd)}
                </p>
              </div>
              <div className="flex items-center gap-3">
                <span className="font-mono text-sm font-medium tabular-nums">
                  {formatCurrency(sub.unitAmount, sub.currencyCode)}
                </span>
                <Button asChild size="sm" variant="outline">
                  <Link to="/admin/subscriptions/$subscriptionId" params={{ subscriptionId: sub.id }}>
                    Inspect <ExternalLink className="ms-1 size-3" aria-hidden="true" />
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
