import { useState } from 'react'
import { createFileRoute, Link, useRouter } from '@tanstack/react-router'
import type { ColumnDef } from '@tanstack/react-table'
import { Banknote, ExternalLink, Plus } from 'lucide-react'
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
import { listPayments, recordManualPayment } from '@/server/functions/payments'
import type { AdminPaymentListItem } from '@/server/functions/payments.server'

export const Route = createFileRoute('/_admin/admin/payments/')({
  loader: () => listPayments(),
  head: () => ({
    meta: [{ title: 'Payments | BlueWave Control Plane' }],
  }),
  component: AdminPaymentsPage,
})

function AdminPaymentsPage() {
  const data = Route.useLoaderData()
  const router = useRouter()
  const canRecord = useStaffPermission(PERMISSIONS.PAYMENTS_RECORD)

  const [open, setOpen] = useState(false)
  const [tenantId, setTenantId] = useState(data.tenants[0]?.id ?? '')
  const [currencyCode, setCurrencyCode] = useState('USD')
  const [amount, setAmount] = useState('199')
  const [externalReference, setExternalReference] = useState('')
  const [saving, setSaving] = useState(false)

  async function handleRecord() {
    if (!tenantId) {
      toast.error('Please select a tenant.')
      return
    }
    setSaving(true)
    try {
      const created = await recordManualPayment({
        data: {
          tenantId,
          providerCode: 'manual_bank_transfer',
          methodCode: 'bank_transfer',
          currencyCode,
          amount: Number(amount) || 0,
          externalReference: externalReference.trim() || null,
        },
      })
      toast.success(`Payment ${created.paymentNumber} recorded.`)
      setOpen(false)
      setExternalReference('')
      await router.navigate({
        to: '/admin/payments/$paymentId',
        params: { paymentId: created.paymentId },
      })
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to record payment.')
    } finally {
      setSaving(false)
    }
  }

  const columns: ColumnDef<AdminPaymentListItem>[] = [
    {
      accessorKey: 'paymentNumber',
      header: 'Payment #',
      cell: ({ row }) => (
        <span className="font-mono text-xs font-semibold">{row.original.paymentNumber}</span>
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
      accessorKey: 'providerCode',
      header: 'Provider',
      cell: ({ row }) => (
        <span className="font-mono text-xs">
          {row.original.providerCode} &middot; {row.original.methodCode}
        </span>
      ),
    },
    {
      accessorKey: 'status',
      header: 'Status',
      cell: ({ row }) => <StatusBadge status={row.original.status} />,
    },
    {
      accessorKey: 'amount',
      header: 'Amount',
      cell: ({ row }) => (
        <span className="font-mono text-xs tabular-nums">
          {formatCurrency(row.original.amount, row.original.currencyCode)}
        </span>
      ),
    },
    {
      accessorKey: 'allocatedAmount',
      header: 'Allocated',
      cell: ({ row }) => (
        <span className="font-mono text-xs tabular-nums">
          {formatCurrency(row.original.allocatedAmount, row.original.currencyCode)}
        </span>
      ),
    },
    {
      accessorKey: 'createdAt',
      header: 'Received',
      cell: ({ row }) => (
        <span className="text-xs text-muted-foreground tabular-nums">
          {formatDate(row.original.receivedAt ?? row.original.createdAt)}
        </span>
      ),
    },
    {
      id: 'actions',
      header: 'Actions',
      cell: ({ row }) => (
        <Button asChild size="sm" variant="outline">
          <Link to="/admin/payments/$paymentId" params={{ paymentId: row.original.id }}>
            Reconcile <ExternalLink className="ms-1 size-3" aria-hidden="true" />
          </Link>
        </Button>
      ),
    },
  ]

  return (
    <div className="space-y-6 text-start">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Payments &amp; Reconciliation</h1>
          <p className="text-sm text-muted-foreground">
            Record manual bank transfers, verify Stripe webhook receipts, allocate payments to invoices, and process refunds.
          </p>
        </div>
        {canRecord ? (
          <Button size="sm" onClick={() => setOpen(true)}>
            <Plus className="me-1.5 size-4" aria-hidden="true" />
            Record Manual Payment
          </Button>
        ) : null}
      </div>

      <DataTable
        columns={columns}
        data={data.items}
        searchKey="companyName"
        searchPlaceholder="Search payments by tenant..."
        emptyTitle="No payments recorded"
        emptyDescription="Record a bank transfer or receive a gateway payment webhook to begin reconciliation."
      />

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Banknote className="size-4 text-primary" aria-hidden="true" />
              Record Bank Transfer / Manual Payment
            </DialogTitle>
            <DialogDescription>
              Settled payments can be allocated across one or more open tenant invoices.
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
                <span className="text-xs font-medium">Amount</span>
                <Input
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                />
              </label>
            </div>
            <label className="block space-y-1">
              <span className="text-xs font-medium">Bank Reference / Wire ID</span>
              <Input
                value={externalReference}
                onChange={(e) => setExternalReference(e.target.value)}
                placeholder="WIRE-2026-001"
              />
            </label>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button disabled={saving} onClick={handleRecord}>
              {saving ? 'Recording...' : 'Record Payment'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
