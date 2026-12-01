import { useState } from 'react'
import { createFileRoute, Link, useRouter } from '@tanstack/react-router'
import type { ColumnDef } from '@tanstack/react-table'
import { ExternalLink, FileDown, Plus, Receipt } from 'lucide-react'
import { toast } from 'sonner'
import { useStaffPermission } from '@/components/blocks/admin-shell'
import { DataTable } from '@/components/blocks/data-table'
import { StatusBadge } from '@/components/blocks/status-badge'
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
import { formatCurrency, formatDate } from '@/lib/format'
import { PERMISSIONS } from '@/lib/permissions'
import { createDraftInvoice, listInvoices } from '@/server/functions/invoices'
import type { AdminInvoiceListItem } from '@/server/functions/invoices.server'

export const Route = createFileRoute('/_admin/admin/invoices/')({
  loader: () => listInvoices(),
  head: () => ({
    meta: [{ title: 'Invoices | BlueWave Control Plane' }],
  }),
  component: AdminInvoicesPage,
})

function AdminInvoicesPage() {
  const data = Route.useLoaderData()
  const router = useRouter()
  const canCreate = useStaffPermission(PERMISSIONS.INVOICES_CREATE)

  const [open, setOpen] = useState(false)
  const [tenantId, setTenantId] = useState(data.tenants[0]?.id ?? '')
  const [currencyCode, setCurrencyCode] = useState('USD')
  const [couponCode, setCouponCode] = useState('')
  const [taxRateId, setTaxRateId] = useState(data.taxRates[0]?.id ?? '')
  const [description, setDescription] = useState('Monthly Platform Subscription')
  const [quantity, setQuantity] = useState('1')
  const [unitAmount, setUnitAmount] = useState('199')
  const [saving, setSaving] = useState(false)

  async function handleCreate() {
    if (!tenantId) {
      toast.error('Please select a tenant.')
      return
    }
    setSaving(true)
    try {
      const created = await createDraftInvoice({
        data: {
          tenantId,
          invoiceType: 'one_time',
          currencyCode,
          couponCode: couponCode.trim() || null,
          taxRateId: taxRateId || null,
          lines: [
            {
              lineType: 'one_time',
              description,
              quantity: Number(quantity) || 1,
              unitAmount: Number(unitAmount) || 0,
            },
          ],
        },
      })
      toast.success('Draft invoice created.')
      setOpen(false)
      await router.navigate({
        to: '/admin/invoices/$invoiceId',
        params: { invoiceId: created.invoiceId },
      })
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to create draft invoice.')
    } finally {
      setSaving(false)
    }
  }

  const columns: ColumnDef<AdminInvoiceListItem>[] = [
    {
      accessorKey: 'invoiceNumber',
      header: 'Invoice #',
      cell: ({ row }) => (
        <span className="font-mono text-xs font-semibold">
          {row.original.invoiceNumber ?? 'DRAFT'}
        </span>
      ),
    },
    {
      accessorKey: 'companyName',
      header: 'Tenant',
      cell: ({ row }) => (
        <div>
          <p className="text-sm font-medium">{row.original.companyName}</p>
          <p className="font-mono text-xs text-muted-foreground">{row.original.tenantCode}</p>
        </div>
      ),
    },
    {
      accessorKey: 'status',
      header: 'Status',
      cell: ({ row }) => <StatusBadge status={row.original.status} />,
    },
    {
      accessorKey: 'totalAmount',
      header: 'Total',
      cell: ({ row }) => (
        <span className="font-mono text-xs tabular-nums">
          {formatCurrency(row.original.totalAmount, row.original.currencyCode)}
        </span>
      ),
    },
    {
      accessorKey: 'amountDue',
      header: 'Balance Due',
      cell: ({ row }) => (
        <span className="font-mono text-xs tabular-nums">
          {formatCurrency(row.original.amountDue, row.original.currencyCode)}
        </span>
      ),
    },
    {
      accessorKey: 'createdAt',
      header: 'Issued / Created',
      cell: ({ row }) => (
        <span className="text-xs text-muted-foreground tabular-nums">
          {formatDate(row.original.issuedAt ?? row.original.createdAt)}
        </span>
      ),
    },
    {
      id: 'actions',
      header: 'Actions',
      cell: ({ row }) => (
        <div className="flex items-center gap-1.5">
          <a
            href={`/api/invoices/${row.original.id}/pdf`}
            target="_blank"
            rel="noreferrer"
            className="inline-flex h-7 items-center rounded-md border border-border px-2 text-xs font-medium hover:bg-muted"
          >
            <FileDown className="me-1 size-3" aria-hidden="true" />
            PDF
          </a>
          <Button asChild size="sm" variant="outline">
            <Link to="/admin/invoices/$invoiceId" params={{ invoiceId: row.original.id }}>
              Open <ExternalLink className="ms-1 size-3" aria-hidden="true" />
            </Link>
          </Button>
        </div>
      ),
    },
  ]

  return (
    <div className="space-y-6 text-start">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Invoices &amp; Credit Notes</h1>
          <p className="text-sm text-muted-foreground">
            Create draft invoices with coupons and tax, finalize immutable sequential documents, and download PDFs.
          </p>
        </div>
        {canCreate ? (
          <Button size="sm" onClick={() => setOpen(true)}>
            <Plus className="me-1.5 size-4" aria-hidden="true" />
            Create Draft Invoice
          </Button>
        ) : null}
      </div>

      <DataTable
        columns={columns}
        data={data.items}
        searchKey="companyName"
        searchPlaceholder="Search invoices by tenant..."
        emptyTitle="No invoices issued"
        emptyDescription="Create a draft invoice to compute taxes, apply coupons, and finalize sequential billing."
      />

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Receipt className="size-4 text-primary" aria-hidden="true" />
              New Draft Invoice
            </DialogTitle>
            <DialogDescription>
              Drafts remain editable until finalized with a sequential immutable invoice number.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-sm">
            <label className="block space-y-1">
              <span className="text-xs font-medium">Tenant</span>
              <select
                value={tenantId}
                onChange={(e) => setTenantId(e.target.value)}
                className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm"
              >
                {data.tenants.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.companyName} ({t.tenantCode})
                  </option>
                ))}
              </select>
            </label>

            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-xs font-medium">Currency</span>
                <select
                  value={currencyCode}
                  onChange={(e) => setCurrencyCode(e.target.value)}
                  className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm"
                >
                  <option value="USD">USD</option>
                  <option value="EGP">EGP</option>
                  <option value="SAR">SAR</option>
                  <option value="AED">AED</option>
                  <option value="EUR">EUR</option>
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-medium">Tax Rate</span>
                <select
                  value={taxRateId}
                  onChange={(e) => setTaxRateId(e.target.value)}
                  className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm"
                >
                  <option value="">No tax</option>
                  {data.taxRates.map((tr) => (
                    <option key={tr.id} value={tr.id}>
                      {tr.name} ({tr.ratePercent}%)
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <label className="block space-y-1">
              <span className="text-xs font-medium">Coupon Code (optional)</span>
              <Input
                value={couponCode}
                onChange={(e) => setCouponCode(e.target.value)}
                placeholder="WELCOME20"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-medium">Line Item Description</span>
              <Input value={description} onChange={(e) => setDescription(e.target.value)} />
            </label>

            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-xs font-medium">Quantity</span>
                <Input type="number" min="1" value={quantity} onChange={(e) => setQuantity(e.target.value)} />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium">Unit Amount</span>
                <Input
                  type="number"
                  min="0"
                  step="0.01"
                  value={unitAmount}
                  onChange={(e) => setUnitAmount(e.target.value)}
                />
              </label>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button disabled={saving} onClick={handleCreate}>
              {saving ? 'Creating...' : 'Create Draft'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
