import { createFileRoute, Link } from '@tanstack/react-router'
import { ExternalLink, FileDown } from 'lucide-react'
import { StatusBadge } from '@/components/blocks/status-badge'
import { Button } from '@/components/ui/button'
import { useI18n } from '@/i18n'
import { formatCurrency, formatDate } from '@/lib/format'
import { listInvoices } from '@/server/functions/invoices'

export const Route = createFileRoute('/_admin/admin/tenants/$tenantId/billing')({
  loader: ({ params }) => listInvoices({ data: params.tenantId }),
  component: TenantBillingPage,
})

function TenantBillingPage() {
  const data = Route.useLoaderData()
  const { locale, t } = useI18n()

  return (
    <div className="space-y-4 text-start">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-base font-semibold">{t('admin.tenants.billingView.title')}</h2>
          <p className="text-xs text-muted-foreground">
            {t('admin.tenants.billingView.subtitle')}
          </p>
        </div>
        <Button asChild size="sm" variant="outline">
          <Link to="/admin/invoices">{t('admin.tenants.billingView.openLedger')}</Link>
        </Button>
      </div>

      {data.items.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
          {t('admin.tenants.billingView.empty')}
        </div>
      ) : (
        <div className="space-y-3">
          {data.items.map((inv) => (
            <div
              key={inv.id}
              className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-border bg-card p-4"
            >
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-sm font-semibold">
                    {inv.invoiceNumber ?? t('common.units.draft')}
                  </span>
                  <StatusBadge status={inv.status} />
                </div>
                <p className="text-xs text-muted-foreground">
                  {t('admin.tenants.billingView.summaryLine', {
                    issued: inv.issuedAt
                      ? formatDate(inv.issuedAt, undefined, locale)
                      : t('common.statuses.draft'),
                    total: formatCurrency(inv.totalAmount, inv.currencyCode, locale),
                    due: formatCurrency(inv.amountDue, inv.currencyCode, locale),
                  })}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <a
                  href={`/api/invoices/${inv.id}/pdf?lang=${locale}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex h-7 items-center rounded-md border border-border px-2.5 text-xs font-medium hover:bg-muted"
                >
                  <FileDown className="me-1 size-3.5" aria-hidden="true" />
                  {t('admin.tenants.billingView.pdf')}
                </a>
                <Button asChild size="sm" variant="outline">
                  <Link to="/admin/invoices/$invoiceId" params={{ invoiceId: inv.id }}>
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
