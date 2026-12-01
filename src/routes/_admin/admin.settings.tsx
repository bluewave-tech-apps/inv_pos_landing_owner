import { useState } from 'react'
import { createFileRoute, useRouter } from '@tanstack/react-router'
import { Save } from 'lucide-react'
import { toast } from 'sonner'
import { useStaffPermission } from '@/components/blocks/admin-shell'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { PERMISSIONS } from '@/lib/permissions'
import { getPlatformSettings, updatePlatformSettings } from '@/server/functions/rbac'

export const Route = createFileRoute('/_admin/admin/settings')({
  loader: () => getPlatformSettings(),
  head: () => ({
    meta: [{ title: 'Platform Settings | BlueWave Control Plane' }],
  }),
  component: AdminSettingsPage,
})

function AdminSettingsPage() {
  const initial = Route.useLoaderData()
  const router = useRouter()
  const canUpdate = useStaffPermission(PERMISSIONS.SETTINGS_UPDATE)

  const [platformName, setPlatformName] = useState(initial.platform_name)
  const [defaultCurrencyCode, setDefaultCurrencyCode] = useState(initial.default_currency_code)
  const [defaultTimezone, setDefaultTimezone] = useState(initial.default_timezone)
  const [defaultLocale, setDefaultLocale] = useState(initial.default_locale)
  const [defaultTrialDays, setDefaultTrialDays] = useState(String(initial.default_trial_days))
  const [gracePeriodDays, setGracePeriodDays] = useState(String(initial.grace_period_days))
  const [paymentRetryMaxAttempts, setPaymentRetryMaxAttempts] = useState(
    String(initial.payment_retry_max_attempts),
  )
  const [paymentRetryIntervalHours, setPaymentRetryIntervalHours] = useState(
    String(initial.payment_retry_interval_hours),
  )
  const [cancellationPolicy, setCancellationPolicy] = useState(initial.cancellation_policy)
  const [defaultInvoiceDueDays, setDefaultInvoiceDueDays] = useState(
    String(initial.default_invoice_due_days),
  )
  const [invoiceNumberPrefix, setInvoiceNumberPrefix] = useState(initial.invoice_number_prefix)
  const [supportEmail, setSupportEmail] = useState(initial.support_email)
  const [supportPhone, setSupportPhone] = useState(initial.support_phone ?? '')
  const [emailFromName, setEmailFromName] = useState(initial.email_from_name)
  const [emailFromAddress, setEmailFromAddress] = useState(initial.email_from_address)
  const [usageOveragePolicy, setUsageOveragePolicy] = useState(initial.usage_overage_policy)
  const [saving, setSaving] = useState(false)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    try {
      await updatePlatformSettings({
        data: {
          platformName,
          defaultCurrencyCode,
          defaultTimezone,
          defaultLocale,
          supportedLocales: initial.supported_locales,
          defaultTrialDays: Number(defaultTrialDays),
          gracePeriodDays: Number(gracePeriodDays),
          paymentRetryMaxAttempts: Number(paymentRetryMaxAttempts),
          paymentRetryIntervalHours: Number(paymentRetryIntervalHours),
          cancellationPolicy,
          defaultInvoiceDueDays: Number(defaultInvoiceDueDays),
          invoiceNumberPrefix,
          supportEmail,
          supportPhone: supportPhone.trim() || null,
          emailFromName,
          emailFromAddress,
          usageOveragePolicy,
        },
      })
      toast.success('Platform settings saved and audited.')
      await router.invalidate()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to save settings.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={(e) => void handleSubmit(e)} className="space-y-6 text-start">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Platform Settings</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Typed global defaults governing currency, locale, trials, grace periods, retries,
            invoicing, and shipping overage policies.
          </p>
        </div>
        {canUpdate ? (
          <Button type="submit" disabled={saving}>
            <Save className="me-1.5 size-4" aria-hidden="true" />
            {saving ? 'Saving...' : 'Save Settings'}
          </Button>
        ) : null}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="surface-hairline">
          <CardHeader>
            <CardTitle className="text-base">Brand, Locale &amp; Support</CardTitle>
            <CardDescription>Default commercial and support routing settings.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Platform Name</label>
              <Input
                disabled={!canUpdate}
                value={platformName}
                onChange={(e) => setPlatformName(e.target.value)}
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Default Currency</label>
                <Input
                  disabled={!canUpdate}
                  maxLength={3}
                  value={defaultCurrencyCode}
                  onChange={(e) => setDefaultCurrencyCode(e.target.value.toUpperCase())}
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Default Locale</label>
                <Input
                  disabled={!canUpdate}
                  value={defaultLocale}
                  onChange={(e) => setDefaultLocale(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Timezone</label>
                <Input
                  disabled={!canUpdate}
                  value={defaultTimezone}
                  onChange={(e) => setDefaultTimezone(e.target.value)}
                />
              </div>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Support Email</label>
                <Input
                  disabled={!canUpdate}
                  value={supportEmail}
                  onChange={(e) => setSupportEmail(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Support Phone</label>
                <Input
                  disabled={!canUpdate}
                  value={supportPhone}
                  onChange={(e) => setSupportPhone(e.target.value)}
                />
              </div>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Email From Name</label>
                <Input
                  disabled={!canUpdate}
                  value={emailFromName}
                  onChange={(e) => setEmailFromName(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Email From Address</label>
                <Input
                  disabled={!canUpdate}
                  value={emailFromAddress}
                  onChange={(e) => setEmailFromAddress(e.target.value)}
                />
              </div>
            </div>
          </CardContent>
        </Card>

        <Card className="surface-hairline">
          <CardHeader>
            <CardTitle className="text-base">Subscriptions, Billing &amp; Usage Policies</CardTitle>
            <CardDescription>Lifecycle timers and invoicing defaults.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Default Trial Days</label>
                <Input
                  type="number"
                  disabled={!canUpdate}
                  value={defaultTrialDays}
                  onChange={(e) => setDefaultTrialDays(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Grace Period Days</label>
                <Input
                  type="number"
                  disabled={!canUpdate}
                  value={gracePeriodDays}
                  onChange={(e) => setGracePeriodDays(e.target.value)}
                />
              </div>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Payment Retry Max Attempts</label>
                <Input
                  type="number"
                  disabled={!canUpdate}
                  value={paymentRetryMaxAttempts}
                  onChange={(e) => setPaymentRetryMaxAttempts(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Retry Interval (hours)</label>
                <Input
                  type="number"
                  disabled={!canUpdate}
                  value={paymentRetryIntervalHours}
                  onChange={(e) => setPaymentRetryIntervalHours(e.target.value)}
                />
              </div>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Default Invoice Due Days</label>
                <Input
                  type="number"
                  disabled={!canUpdate}
                  value={defaultInvoiceDueDays}
                  onChange={(e) => setDefaultInvoiceDueDays(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Invoice Number Prefix</label>
                <Input
                  disabled={!canUpdate}
                  value={invoiceNumberPrefix}
                  onChange={(e) => setInvoiceNumberPrefix(e.target.value)}
                />
              </div>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Cancellation Policy</label>
                <select
                  disabled={!canUpdate}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                  value={cancellationPolicy}
                  onChange={(e) => setCancellationPolicy(e.target.value)}
                >
                  <option value="end_of_period">end_of_period</option>
                  <option value="immediate">immediate</option>
                  <option value="configurable">configurable</option>
                </select>
              </div>
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Usage Overage Policy</label>
                <select
                  disabled={!canUpdate}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                  value={usageOveragePolicy}
                  onChange={(e) => setUsageOveragePolicy(e.target.value)}
                >
                  <option value="bill_overage">bill_overage</option>
                  <option value="block">block</option>
                  <option value="notify_only">notify_only</option>
                </select>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    </form>
  )
}
