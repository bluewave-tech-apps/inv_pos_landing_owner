import { createFileRoute, Link } from '@tanstack/react-router'
import { ExternalLink, FileDown } from 'lucide-react'
import { StatusBadge } from '@/components/blocks/status-badge'
import { Button } from '@/components/ui/button'
import { formatCurrency, formatDate } from '@/lib/format'
import { listInvoices } from '@/server/functions/invoices'

export const Route = createFileRoute('/_admin/admin/tenants/$tenantId/billing')({
  loader: ({ params }) => listInvoices({ data: params.tenantId }),
  component: TenantBillingPage,
})

function TenantBillingPage() {
  const data = Route.useLoaderData()

  return (
    <div className="space-y-4 text-start">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-base font-semibold">Tenant Billing &amp; Invoices</h2>
          <p className="text-xs text-muted-foreground">
            Issued invoices, balances due, and downloadable PDF statements.
          </p>
        </div>
        <Button asChild size="sm" variant="outline">
          <Link to="/admin/invoices">Open Invoices Ledger</Link>
        </Button>
      </div>

      {data.items.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
          No invoices generated for this tenant yet.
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
                    {inv.invoiceNumber ?? 'DRAFT'}
                  </span>
                  <StatusBadge status={inv.status} />
                </div>
                <p className="text-xs text-muted-foreground">
                  Issued {inv.issuedAt ? formatDate(inv.issuedAt) : 'Draft'} &middot; Total{' '}
                  {formatCurrency(inv.totalAmount, inv.currencyCode)} &middot; Due{' '}
                  {formatCurrency(inv.amountDue, inv.currencyCode)}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <a
                  href={`/api/invoices/${inv.id}/pdf`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex h-7 items-center rounded-md border border-border px-2.5 text-xs font-medium hover:bg-muted"
                >
                  <FileDown className="me-1 size-3.5" aria-hidden="true" />
                  PDF
                </a>
                <Button asChild size="sm" variant="outline">
                  <Link to="/admin/invoices/$invoiceId" params={{ invoiceId: inv.id }}>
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
