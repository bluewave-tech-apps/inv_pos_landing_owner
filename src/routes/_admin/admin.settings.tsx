import { createFileRoute, useRouter } from '@tanstack/react-router'
import { Save } from 'lucide-react'
import { useId, useState } from 'react'
import { toast } from 'sonner'
import { useStaffPermission } from '@/components/blocks/admin-shell'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { DEFAULT_LOCALE, SUPPORTED_LOCALES, translate, translateStatus, useI18n } from '@/i18n'
import { PERMISSIONS } from '@/lib/permissions'
import { getPlatformSettings, updatePlatformSettings } from '@/server/functions/rbac'

export const Route = createFileRoute('/_admin/admin/settings')({
  loader: async ({ context }) => {
    const settings = await getPlatformSettings()
    return { settings, locale: context.locale }
  },
  head: ({ loaderData }) => ({
    meta: [{ title: translate(loaderData?.locale ?? DEFAULT_LOCALE, 'admin.settings.metaTitle') }],
  }),
  component: AdminSettingsPage,
})

function AdminSettingsPage() {
  const { settings: initial } = Route.useLoaderData()
  const router = useRouter()
  const { locale, t } = useI18n()
  const canUpdate = useStaffPermission(PERMISSIONS.SETTINGS_UPDATE)
  const idPrefix = useId()

  const [platformName, setPlatformName] = useState(initial.platform_name)
  const [defaultCurrencyCode, setDefaultCurrencyCode] = useState(initial.default_currency_code)
  const [defaultTimezone, setDefaultTimezone] = useState(initial.default_timezone)
  const [defaultLocale, setDefaultLocale] = useState(initial.default_locale)
  const [supportedLocales, setSupportedLocales] = useState<string[]>(
    initial.supported_locales?.length ? initial.supported_locales : ['en', 'ar'],
  )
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

  function toggleSupportedLocale(code: string) {
    setSupportedLocales((prev) => {
      if (prev.includes(code)) {
        return prev.length > 1 ? prev.filter((item) => item !== code) : prev
      }
      return [...prev, code]
    })
  }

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
          supportedLocales,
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
      toast.success(t('admin.settings.toastSaved'))
      await router.invalidate()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('admin.settings.toastError'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={(e) => void handleSubmit(e)} className="space-y-6 text-start">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{t('admin.settings.title')}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{t('admin.settings.subtitle')}</p>
        </div>
        {canUpdate ? (
          <Button type="submit" disabled={saving}>
            <Save className="me-1.5 size-4" aria-hidden="true" />
            {saving ? t('common.actions.saving') : t('admin.settings.saveBtn')}
          </Button>
        ) : null}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="surface-hairline">
          <CardHeader>
            <CardTitle className="text-base">{t('admin.settings.brandCardTitle')}</CardTitle>
            <CardDescription>{t('admin.settings.brandCardDesc')}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor={`${idPrefix}-platform-name`} className="text-sm font-medium">
                {t('admin.settings.platformName')}
              </label>
              <Input
                id={`${idPrefix}-platform-name`}
                disabled={!canUpdate}
                value={platformName}
                onChange={(e) => setPlatformName(e.target.value)}
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="space-y-1.5">
                <label htmlFor={`${idPrefix}-default-currency`} className="text-sm font-medium">
                  {t('admin.settings.defaultCurrency')}
                </label>
                <Input
                  id={`${idPrefix}-default-currency`}
                  dir="ltr"
                  disabled={!canUpdate}
                  maxLength={3}
                  value={defaultCurrencyCode}
                  onChange={(e) => setDefaultCurrencyCode(e.target.value.toUpperCase())}
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor={`${idPrefix}-default-locale`} className="text-sm font-medium">
                  {t('admin.settings.defaultLocale')}
                </label>
                <select
                  id={`${idPrefix}-default-locale`}
                  disabled={!canUpdate}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                  value={defaultLocale}
                  onChange={(e) => setDefaultLocale(e.target.value)}
                >
                  {SUPPORTED_LOCALES.map((code) => (
                    <option key={code} value={code}>
                      {code === 'ar'
                        ? `${t('common.language.switchToAr')} (${code})`
                        : `${t('common.language.switchToEn')} (${code})`}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <label htmlFor={`${idPrefix}-timezone`} className="text-sm font-medium">
                  {t('admin.settings.timezone')}
                </label>
                <Input
                  id={`${idPrefix}-timezone`}
                  dir="ltr"
                  disabled={!canUpdate}
                  value={defaultTimezone}
                  onChange={(e) => setDefaultTimezone(e.target.value)}
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <span className="text-sm font-medium">{t('admin.settings.supportedLocales')}</span>
              <div className="flex flex-wrap gap-3">
                {SUPPORTED_LOCALES.map((code) => (
                  <label
                    key={code}
                    className="flex items-center gap-2 rounded-md border border-input px-3 py-1.5 text-sm"
                  >
                    <input
                      type="checkbox"
                      disabled={!canUpdate}
                      checked={supportedLocales.includes(code)}
                      onChange={() => toggleSupportedLocale(code)}
                    />
                    <span>
                      {code === 'ar'
                        ? t('common.language.switchToAr')
                        : t('common.language.switchToEn')}
                    </span>
                    <span dir="ltr" className="font-mono text-xs text-muted-foreground">
                      ({code})
                    </span>
                  </label>
                ))}
              </div>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label htmlFor={`${idPrefix}-support-email`} className="text-sm font-medium">
                  {t('admin.settings.supportEmail')}
                </label>
                <Input
                  id={`${idPrefix}-support-email`}
                  dir="ltr"
                  disabled={!canUpdate}
                  value={supportEmail}
                  onChange={(e) => setSupportEmail(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor={`${idPrefix}-support-phone`} className="text-sm font-medium">
                  {t('admin.settings.supportPhone')}
                </label>
                <Input
                  id={`${idPrefix}-support-phone`}
                  dir="ltr"
                  disabled={!canUpdate}
                  value={supportPhone}
                  onChange={(e) => setSupportPhone(e.target.value)}
                />
              </div>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label htmlFor={`${idPrefix}-email-from-name`} className="text-sm font-medium">
                  {t('admin.settings.emailFromName')}
                </label>
                <Input
                  id={`${idPrefix}-email-from-name`}
                  disabled={!canUpdate}
                  value={emailFromName}
                  onChange={(e) => setEmailFromName(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor={`${idPrefix}-email-from-address`} className="text-sm font-medium">
                  {t('admin.settings.emailFromAddress')}
                </label>
                <Input
                  id={`${idPrefix}-email-from-address`}
                  dir="ltr"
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
            <CardTitle className="text-base">{t('admin.settings.billingCardTitle')}</CardTitle>
            <CardDescription>{t('admin.settings.billingCardDesc')}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label htmlFor={`${idPrefix}-default-trial-days`} className="text-sm font-medium">
                  {t('admin.settings.defaultTrialDays')}
                </label>
                <Input
                  id={`${idPrefix}-default-trial-days`}
                  type="number"
                  disabled={!canUpdate}
                  value={defaultTrialDays}
                  onChange={(e) => setDefaultTrialDays(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor={`${idPrefix}-grace-period-days`} className="text-sm font-medium">
                  {t('admin.settings.gracePeriodDays')}
                </label>
                <Input
                  id={`${idPrefix}-grace-period-days`}
                  type="number"
                  disabled={!canUpdate}
                  value={gracePeriodDays}
                  onChange={(e) => setGracePeriodDays(e.target.value)}
                />
              </div>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label htmlFor={`${idPrefix}-retry-max-attempts`} className="text-sm font-medium">
                  {t('admin.settings.retryMaxAttempts')}
                </label>
                <Input
                  id={`${idPrefix}-retry-max-attempts`}
                  type="number"
                  disabled={!canUpdate}
                  value={paymentRetryMaxAttempts}
                  onChange={(e) => setPaymentRetryMaxAttempts(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor={`${idPrefix}-retry-interval-hours`} className="text-sm font-medium">
                  {t('admin.settings.retryIntervalHours')}
                </label>
                <Input
                  id={`${idPrefix}-retry-interval-hours`}
                  type="number"
                  disabled={!canUpdate}
                  value={paymentRetryIntervalHours}
                  onChange={(e) => setPaymentRetryIntervalHours(e.target.value)}
                />
              </div>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label
                  htmlFor={`${idPrefix}-default-invoice-due-days`}
                  className="text-sm font-medium"
                >
                  {t('admin.settings.defaultInvoiceDueDays')}
                </label>
                <Input
                  id={`${idPrefix}-default-invoice-due-days`}
                  type="number"
                  disabled={!canUpdate}
                  value={defaultInvoiceDueDays}
                  onChange={(e) => setDefaultInvoiceDueDays(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor={`${idPrefix}-invoice-prefix`} className="text-sm font-medium">
                  {t('admin.settings.invoicePrefix')}
                </label>
                <Input
                  id={`${idPrefix}-invoice-prefix`}
                  dir="ltr"
                  disabled={!canUpdate}
                  value={invoiceNumberPrefix}
                  onChange={(e) => setInvoiceNumberPrefix(e.target.value)}
                />
              </div>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label htmlFor={`${idPrefix}-cancellation-policy`} className="text-sm font-medium">
                  {t('admin.settings.cancellationPolicy')}
                </label>
                <select
                  id={`${idPrefix}-cancellation-policy`}
                  disabled={!canUpdate}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                  value={cancellationPolicy}
                  onChange={(e) => setCancellationPolicy(e.target.value)}
                >
                  <option value="end_of_period">{translateStatus(locale, 'end_of_period')}</option>
                  <option value="immediate">{translateStatus(locale, 'immediate')}</option>
                  <option value="configurable">{translateStatus(locale, 'configurable')}</option>
                </select>
              </div>
              <div className="space-y-1.5">
                <label htmlFor={`${idPrefix}-usage-overage-policy`} className="text-sm font-medium">
                  {t('admin.settings.usageOveragePolicy')}
                </label>
                <select
                  id={`${idPrefix}-usage-overage-policy`}
                  disabled={!canUpdate}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                  value={usageOveragePolicy}
                  onChange={(e) => setUsageOveragePolicy(e.target.value)}
                >
                  <option value="bill_overage">{translateStatus(locale, 'bill_overage')}</option>
                  <option value="block">{translateStatus(locale, 'block')}</option>
                  <option value="notify_only">{translateStatus(locale, 'notify_only')}</option>
                </select>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    </form>
  )
}
