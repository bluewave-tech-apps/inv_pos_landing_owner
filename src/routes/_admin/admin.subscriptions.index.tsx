import { createFileRoute, Link, useRouter } from '@tanstack/react-router'
import type { ColumnDef } from '@tanstack/react-table'
import { CreditCard, ExternalLink, Plus } from 'lucide-react'
import { useMemo, useState } from 'react'
import { toast } from 'sonner'
import { useStaffPermission } from '@/components/blocks/admin-shell'
import { DataTable } from '@/components/blocks/data-table'
import { StatusBadge } from '@/components/blocks/status-badge'
import { Badge } from '@/components/ui/badge'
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
import { DEFAULT_LOCALE, translate, translateInterval, useI18n } from '@/i18n'
import { formatCurrency, formatDate } from '@/lib/format'
import { PERMISSIONS } from '@/lib/permissions'
import { createSubscription, listSubscriptions } from '@/server/functions/subscriptions'
import type { SubscriptionListItem } from '@/server/functions/subscriptions.server'

export const Route = createFileRoute('/_admin/admin/subscriptions/')({
  loader: async ({ context }) => {
    const res = await listSubscriptions()
    return { ...res, locale: context.locale }
  },
  head: ({ loaderData }) => ({
    meta: [
      { title: translate(loaderData?.locale ?? DEFAULT_LOCALE, 'admin.subscriptions.metaTitle') },
    ],
  }),
  component: AdminSubscriptionsPage,
})

function AdminSubscriptionsPage() {
  const data = Route.useLoaderData()
  const router = useRouter()
  const { locale, t } = useI18n()
  const canManage = useStaffPermission(PERMISSIONS.SUBSCRIPTIONS_MANAGE)

  const [open, setOpen] = useState(false)
  const [tenantId, setTenantId] = useState(data.tenants[0]?.id ?? '')
  const [planId, setPlanId] = useState(data.plans[0]?.id ?? '')
  const [billingIntervalCode, setBillingIntervalCode] = useState<
    'free' | 'trial' | 'monthly' | 'quarterly' | 'annual' | 'custom'
  >('monthly')
  const [currencyCode, setCurrencyCode] = useState('USD')
  const [startAsTrial, setStartAsTrial] = useState(false)
  const [customUnitAmount, setCustomUnitAmount] = useState('0')
  const [generateDraftInvoice, setGenerateDraftInvoice] = useState(true)
  const [saving, setSaving] = useState(false)

  const selectedPlan = useMemo(
    () => data.plans.find((p) => p.id === planId) ?? null,
    [data.plans, planId],
  )

  const matchedPrice = useMemo(
    () =>
      selectedPlan?.prices.find(
        (pr) =>
          pr.billingIntervalCode === billingIntervalCode && pr.currencyCode === currencyCode,
      ) ?? null,
    [selectedPlan, billingIntervalCode, currencyCode],
  )

  const requiresConfiguredPrice =
    selectedPlan?.pricingModel === 'fixed' || selectedPlan?.pricingModel === 'hybrid'
  const missingRequiredPrice =
    Boolean(selectedPlan) && requiresConfiguredPrice && !startAsTrial && !matchedPrice

  async function handleCreate() {
    if (!tenantId || !planId) {
      toast.error(t('admin.subscriptions.toastSelectBoth'))
      return
    }
    setSaving(true)
    try {
      await createSubscription({
        data: {
          tenantId,
          planId,
          planVersionId: selectedPlan?.activeVersionId ?? undefined,
          billingIntervalCode,
          currencyCode,
          startAsTrial,
          customUnitAmount:
            selectedPlan?.pricingModel === 'custom_enterprise'
              ? Number(customUnitAmount) || 0
              : undefined,
          generateDraftInvoice: !startAsTrial && generateDraftInvoice,
        },
      })
      toast.success(t('admin.subscriptions.toastCreated'))
      setOpen(false)
      await router.invalidate()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('admin.subscriptions.toastCreateError'))
    } finally {
      setSaving(false)
    }
  }

  const columns: ColumnDef<SubscriptionListItem>[] = [
    {
      accessorKey: 'companyName',
      header: t('admin.subscriptions.colTenant'),
      cell: ({ row }) => (
        <div>
          <p className="text-sm font-medium text-foreground">{row.original.companyName}</p>
          <p className="font-mono text-xs text-muted-foreground">{row.original.tenantCode}</p>
        </div>
      ),
    },
    {
      accessorKey: 'planName',
      header: t('admin.subscriptions.colPlan'),
      cell: ({ row }) => (
        <div>
          <p className="text-sm font-medium">{row.original.planName}</p>
          <p className="font-mono text-xs text-muted-foreground">
            v{row.original.planVersionNumber} &middot;{' '}
            {translateInterval(locale, row.original.billingIntervalCode)}
          </p>
        </div>
      ),
    },
    {
      accessorKey: 'status',
      header: t('admin.subscriptions.colStatus'),
      cell: ({ row }) => (
        <div className="flex flex-wrap items-center gap-1.5">
          <StatusBadge status={row.original.status} />
          {row.original.cancelAtPeriodEnd ? (
            <Badge variant="outline" className="text-[11px]">
              {t('admin.subscriptions.cancelsAtPeriodEnd')}
            </Badge>
          ) : null}
        </div>
      ),
    },
    {
      accessorKey: 'unitAmount',
      header: t('admin.subscriptions.colAmount'),
      cell: ({ row }) => (
        <span className="font-mono text-xs tabular-nums">
          {formatCurrency(row.original.unitAmount, row.original.currencyCode, locale)}
        </span>
      ),
    },
    {
      accessorKey: 'currentPeriodEnd',
      header: t('admin.subscriptions.colPeriodEnd'),
      cell: ({ row }) => (
        <span className="text-xs text-muted-foreground tabular-nums">
          {formatDate(row.original.currentPeriodEnd, undefined, locale)}
        </span>
      ),
    },
    {
      id: 'actions',
      header: t('admin.subscriptions.colActions'),
      cell: ({ row }) => (
        <Button asChild size="sm" variant="outline">
          <Link
            to="/admin/subscriptions/$subscriptionId"
            params={{ subscriptionId: row.original.id }}
          >
            {t('common.actions.inspect')}{' '}
            <ExternalLink className="ms-1 size-3 rtl:-scale-x-100" aria-hidden="true" />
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
            {t('admin.subscriptions.title')}
          </h1>
          <p className="text-sm text-muted-foreground">{t('admin.subscriptions.subtitle')}</p>
        </div>
        {canManage ? (
          <Button size="sm" onClick={() => setOpen(true)}>
            <Plus className="me-1.5 size-4" aria-hidden="true" />
            {t('admin.subscriptions.newSubscription')}
          </Button>
        ) : null}
      </div>

      <DataTable
        columns={columns}
        data={data.items}
        searchKey="companyName"
        searchPlaceholder={t('admin.subscriptions.searchPlaceholder')}
        emptyTitle={t('admin.subscriptions.emptyTitle')}
        emptyDescription={t('admin.subscriptions.emptyDescription')}
      />

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <CreditCard className="size-4 text-primary" aria-hidden="true" />
              {t('admin.subscriptions.createTitle')}
            </DialogTitle>
            <DialogDescription>{t('admin.subscriptions.createDesc')}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-sm">
            <label className="block space-y-1">
              <span className="text-xs font-medium">{t('admin.subscriptions.tenant')}</span>
              <select
                value={tenantId}
                onChange={(e) => setTenantId(e.target.value)}
                className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm"
              >
                {data.tenants.map((ten) => (
                  <option key={ten.id} value={ten.id}>
                    {ten.companyName} ({ten.tenantCode})
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-medium">{t('admin.subscriptions.plan')}</span>
              <select
                value={planId}
                onChange={(e) => {
                  const nextId = e.target.value
                  setPlanId(nextId)
                  const nextPlan = data.plans.find((p) => p.id === nextId)
                  const firstPrice = nextPlan?.prices[0]
                  if (firstPrice) {
                    setBillingIntervalCode(
                      firstPrice.billingIntervalCode as typeof billingIntervalCode,
                    )
                    setCurrencyCode(firstPrice.currencyCode)
                  }
                }}
                className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm"
              >
                {data.plans.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.pricingModel})
                  </option>
                ))}
              </select>
            </label>

            {selectedPlan && selectedPlan.includedProducts.length > 0 ? (
              <div className="flex flex-wrap gap-1">
                {selectedPlan.includedProducts.map((prod) => (
                  <Badge key={prod.id} variant="secondary" className="text-[10px]">
                    {prod.name}
                  </Badge>
                ))}
              </div>
            ) : null}

            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-xs font-medium">
                  {t('admin.subscriptions.billingInterval')}
                </span>
                <select
                  value={billingIntervalCode}
                  onChange={(e) =>
                    setBillingIntervalCode(
                      e.target.value as
                        | 'free'
                        | 'trial'
                        | 'monthly'
                        | 'quarterly'
                        | 'annual'
                        | 'custom',
                    )
                  }
                  className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm"
                >
                  <option value="monthly">{translateInterval(locale, 'monthly')}</option>
                  <option value="quarterly">{translateInterval(locale, 'quarterly')}</option>
                  <option value="annual">{translateInterval(locale, 'annual')}</option>
                  <option value="trial">{translateInterval(locale, 'trial')}</option>
                  <option value="free">{translateInterval(locale, 'free')}</option>
                  <option value="custom">{translateInterval(locale, 'custom')}</option>
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-medium">{t('admin.subscriptions.currency')}</span>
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
            </div>

            {matchedPrice ? (
              <p className="rounded-md border border-border bg-muted/30 px-3 py-2 text-xs font-medium">
                {t('admin.subscriptions.configuredPriceLabel', {
                  amount: formatCurrency(matchedPrice.unitAmount, matchedPrice.currencyCode, locale),
                })}
              </p>
            ) : missingRequiredPrice ? (
              <p className="rounded-md border border-destructive/50 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                {t('admin.subscriptions.missingPriceWarning', {
                  interval: translateInterval(locale, billingIntervalCode),
                  currency: currencyCode,
                })}
              </p>
            ) : null}

            {selectedPlan?.pricingModel === 'custom_enterprise' && !matchedPrice ? (
              <label className="block space-y-1">
                <span className="text-xs font-medium">
                  {t('admin.subscriptions.customUnitAmountLabel')} ({currencyCode})
                </span>
                <Input
                  type="number"
                  min="0"
                  step="0.01"
                  value={customUnitAmount}
                  onChange={(e) => setCustomUnitAmount(e.target.value)}
                />
              </label>
            ) : null}

            <label className="flex cursor-pointer items-center gap-2 text-xs">
              <input
                type="checkbox"
                checked={startAsTrial}
                onChange={(e) => setStartAsTrial(e.target.checked)}
              />
              {t('admin.subscriptions.startAsTrial')}
            </label>

            {!startAsTrial ? (
              <label className="flex cursor-pointer items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={generateDraftInvoice}
                  onChange={(e) => setGenerateDraftInvoice(e.target.checked)}
                />
                {t('admin.subscriptions.generateDraftInvoiceLabel')}
              </label>
            ) : null}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              {t('common.actions.cancel')}
            </Button>
            <Button disabled={saving || missingRequiredPrice} onClick={handleCreate}>
              {saving ? t('admin.registrations.provisioning') : t('admin.subscriptions.createBtn')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
