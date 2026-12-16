import { useRouter } from '@tanstack/react-router'
import { CheckCircle2, Database, Globe, Plus, Save, ShieldCheck } from 'lucide-react'
import { useEffect, useId, useState } from 'react'
import { toast } from 'sonner'
import { useStaffPermission } from '@/components/blocks/admin-shell'
import { StatusBadge } from '@/components/blocks/status-badge'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import { TenantEntitlementsPanel } from '@/features/entitlements/tenant-entitlements-panel'
import {
  translateActivityField,
  translateCountryName,
  translateCurrencyName,
  translateProductField,
  translateStatus,
  useI18n,
} from '@/i18n'
import { formatDateTime } from '@/lib/format'
import { PERMISSIONS } from '@/lib/permissions'
import {
  changeTenantStatus,
  manageBusinessActivities,
  provisionTenantWorkspace,
  requestTenantDeletionOrExport,
  togglePublicReference,
  updateOnboardingStep,
  updateTenantDeployment,
  updateTenantProfile,
  upsertTenantContact,
  upsertTenantDomain,
} from '@/server/functions/tenants'
import type { TenantDetailDTO } from '@/server/functions/tenants.server'
import type { DeploymentMode, TenantStatus } from '@/types/domain'
import {
  type ProvisionedCredentialsData,
  ProvisionedCredentialsDialog,
} from './provisioned-credentials-dialog'

const TENANT_STATUS_OPTIONS: readonly TenantStatus[] = [
  'pending',
  'onboarding',
  'trial',
  'active',
  'past_due',
  'suspended',
  'cancelled',
  'archived',
]

export function TenantDetailTabs({ tenant }: { tenant: TenantDetailDTO }) {
  const { locale, t } = useI18n()
  const router = useRouter()
  const canUpdate = useStaffPermission(PERMISSIONS.TENANTS_UPDATE)
  const canSuspend = useStaffPermission(PERMISSIONS.TENANTS_SUSPEND)
  const canExport = useStaffPermission(PERMISSIONS.TENANTS_EXPORT)
  const canDelete = useStaffPermission(PERMISSIONS.TENANTS_DELETE)
  const idPrefix = useId()

  const [companyName, setCompanyName] = useState(tenant.companyName)
  const [legalName, setLegalName] = useState(tenant.legalName)
  const [email, setEmail] = useState(tenant.email)
  const [phone, setPhone] = useState(tenant.phone ?? '')
  const [countryId, setCountryId] = useState(tenant.countryId ?? '')
  const [timezone, setTimezone] = useState(tenant.timezone)
  const [currencyCode, setCurrencyCode] = useState(tenant.defaultCurrencyCode)
  const [publicWebsiteUrl, setPublicWebsiteUrl] = useState(tenant.publicWebsiteUrl ?? '')
  const [invoiceEmail, setInvoiceEmail] = useState(tenant.settings?.invoiceEmail ?? '')

  const [nextStatus, setNextStatus] = useState<TenantStatus>(tenant.status)
  const [statusReason, setStatusReason] = useState('')

  const [selectedActivityIds, setSelectedActivityIds] = useState<string[]>(
    tenant.businessActivities.map((a) => a.id),
  )

  const [newDomain, setNewDomain] = useState('')
  const [contactName, setContactName] = useState('')
  const [contactEmail, setContactEmail] = useState('')
  const [contactRole, setContactRole] = useState('')

  const [deploymentMode, setDeploymentMode] = useState<DeploymentMode>(
    tenant.deployment?.deploymentMode ?? 'dedicated_schema',
  )
  const [provisionStatus, setProvisionStatus] = useState(
    tenant.deployment?.provisionStatus ?? 'pending',
  )
  const [externalCompanyId, setExternalCompanyId] = useState(
    tenant.deployment?.externalCompanyId ? String(tenant.deployment.externalCompanyId) : '',
  )

  const [isPublicRef, setIsPublicRef] = useState(tenant.isPublicReference)
  const [publicRefOptedOut, setPublicRefOptedOut] = useState(tenant.publicReferenceOptedOut)
  const [deletionReason, setDeletionReason] = useState('')
  const [busy, setBusy] = useState(false)

  const [provisionOpen, setProvisionOpen] = useState(false)
  const [provisionOwnerName, setProvisionOwnerName] = useState(
    tenant.ownerName ?? tenant.companyName,
  )
  const [provisionOwnerEmail, setProvisionOwnerEmail] = useState(tenant.ownerEmail ?? tenant.email)
  const [provisioningBusy, setProvisioningBusy] = useState(false)
  const [provisionedCredentials, setProvisionedCredentials] =
    useState<ProvisionedCredentialsData | null>(null)

  useEffect(() => {
    setDeploymentMode(tenant.deployment?.deploymentMode ?? 'dedicated_schema')
    setProvisionStatus(tenant.deployment?.provisionStatus ?? 'pending')
    setExternalCompanyId(
      tenant.deployment?.externalCompanyId ? String(tenant.deployment.externalCompanyId) : '',
    )
    setProvisionOwnerName(tenant.ownerName ?? tenant.companyName)
    setProvisionOwnerEmail(tenant.ownerEmail ?? tenant.email)
  }, [
    tenant.deployment?.deploymentMode,
    tenant.deployment?.provisionStatus,
    tenant.deployment?.externalCompanyId,
    tenant.ownerName,
    tenant.ownerEmail,
    tenant.companyName,
    tenant.email,
  ])

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    try {
      await updateTenantProfile({
        data: {
          tenantId: tenant.id,
          companyName,
          legalName,
          email,
          phone: phone || null,
          countryId: countryId || null,
          timezone,
          defaultCurrencyCode: currencyCode,
          publicWebsiteUrl: publicWebsiteUrl || null,
          invoiceEmail: invoiceEmail || null,
        },
      })
      toast.success(t('admin.tenants.tabs.toastProfileSaved'))
      await router.invalidate()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('admin.tenants.tabs.toastProfileError'))
    } finally {
      setBusy(false)
    }
  }

  async function handleStatusChange() {
    setBusy(true)
    try {
      await changeTenantStatus({
        data: { tenantId: tenant.id, toStatus: nextStatus, reason: statusReason },
      })
      toast.success(
        t('admin.tenants.tabs.toastStatusChanged', {
          status: translateStatus(locale, nextStatus),
        }),
      )
      setStatusReason('')
      await router.invalidate()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('admin.tenants.tabs.toastStatusError'))
    } finally {
      setBusy(false)
    }
  }

  async function handleSaveActivities() {
    setBusy(true)
    try {
      await manageBusinessActivities({
        data: {
          tenantId: tenant.id,
          activityIds: selectedActivityIds,
          primaryActivityId: selectedActivityIds[0] ?? null,
        },
      })
      toast.success(t('admin.tenants.tabs.toastActivitiesSaved'))
      await router.invalidate()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('admin.tenants.tabs.toastActivitiesError'))
    } finally {
      setBusy(false)
    }
  }

  async function handleAddDomain() {
    if (!newDomain.trim()) return
    setBusy(true)
    try {
      await upsertTenantDomain({
        data: {
          tenantId: tenant.id,
          domain: newDomain,
          isPrimary: tenant.domains.length === 0,
          verificationStatus: 'pending',
        },
      })
      toast.success(t('admin.tenants.tabs.toastDomainAdded'))
      setNewDomain('')
      await router.invalidate()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('admin.tenants.tabs.toastDomainError'))
    } finally {
      setBusy(false)
    }
  }

  async function handleAddContact() {
    if (!contactName.trim() || !contactEmail.trim()) return
    setBusy(true)
    try {
      await upsertTenantContact({
        data: {
          tenantId: tenant.id,
          fullName: contactName,
          email: contactEmail,
          roleTitle: contactRole || null,
        },
      })
      toast.success(t('admin.tenants.tabs.toastContactAdded'))
      setContactName('')
      setContactEmail('')
      setContactRole('')
      await router.invalidate()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('admin.tenants.tabs.toastContactError'))
    } finally {
      setBusy(false)
    }
  }

  async function handleStepChange(
    stepId: string,
    status: 'pending' | 'in_progress' | 'completed' | 'skipped',
  ) {
    setBusy(true)
    try {
      await updateOnboardingStep({ data: { tenantId: tenant.id, stepId, status } })
      toast.success(t('admin.tenants.tabs.toastStepUpdated'))
      await router.invalidate()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('admin.tenants.tabs.toastStepError'))
    } finally {
      setBusy(false)
    }
  }

  async function handleSaveDeployment() {
    const trimmedExternalId = externalCompanyId.trim()
    if (
      trimmedExternalId.length > 0 &&
      (!/^\d+$/.test(trimmedExternalId) || Number(trimmedExternalId) <= 0)
    ) {
      toast.error(t('admin.tenants.tabs.invalidExternalCompanyId'))
      return
    }

    setBusy(true)
    try {
      await updateTenantDeployment({
        data: {
          tenantId: tenant.id,
          deploymentMode,
          provisionStatus: provisionStatus as
            | 'pending'
            | 'provisioning'
            | 'active'
            | 'failed'
            | 'suspended',
          externalCompanyId: trimmedExternalId ? Number(trimmedExternalId) : null,
        },
      })
      toast.success(t('admin.tenants.tabs.toastDeploymentSaved'))
      await router.invalidate()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('admin.tenants.tabs.toastDeploymentError'))
    } finally {
      setBusy(false)
    }
  }

  async function handleProvisionWorkspace() {
    setProvisioningBusy(true)
    try {
      const result = await provisionTenantWorkspace({
        data: {
          tenantId: tenant.id,
          ownerName: provisionOwnerName.trim() || undefined,
          ownerEmail: provisionOwnerEmail.trim() || undefined,
        },
      })
      setProvisionOpen(false)
      toast.success(
        result.schemaAlreadyExisted && result.provisioning.alreadyProvisioned
          ? t('admin.tenants.tabs.toastAlreadyProvisioned', { schema: result.tenantSchemaName })
          : t('admin.tenants.tabs.toastProvisioned', { schema: result.tenantSchemaName }),
      )
      if (result.provisioning.temporaryPassword) {
        setProvisionedCredentials({
          tenantCode: result.tenantCode,
          tenantSchemaName: result.tenantSchemaName,
          employeeNumber: result.provisioning.employeeNumber,
          email: result.provisioning.email,
          temporaryPassword: result.provisioning.temporaryPassword,
        })
      }
      await router.invalidate()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('admin.tenants.tabs.toastProvisionError'))
    } finally {
      setProvisioningBusy(false)
    }
  }

  async function handleSavePublicReference() {
    setBusy(true)
    try {
      await togglePublicReference({
        data: {
          tenantId: tenant.id,
          isPublicReference: isPublicRef,
          publicReferenceOptedOut: publicRefOptedOut,
        },
      })
      toast.success(t('admin.tenants.tabs.toastShowcaseSaved'))
      await router.invalidate()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('admin.tenants.tabs.toastShowcaseError'))
    } finally {
      setBusy(false)
    }
  }

  async function handleComplianceRequest(kind: 'deletion' | 'export') {
    setBusy(true)
    try {
      await requestTenantDeletionOrExport({
        data: {
          tenantId: tenant.id,
          kind,
          ...(kind === 'deletion' ? { reason: deletionReason } : {}),
        },
      })
      toast.success(
        kind === 'export'
          ? t('admin.tenants.tabs.toastExportQueued')
          : t('admin.tenants.tabs.toastDeletionLogged'),
      )
      if (kind === 'deletion') setDeletionReason('')
      await router.invalidate()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('admin.tenants.tabs.toastComplianceError'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Tabs defaultValue="profile" className="space-y-4">
      <TabsList className="w-full overflow-x-auto sm:w-fit">
        <TabsTrigger value="profile">{t('admin.tenants.tabs.profile')}</TabsTrigger>
        <TabsTrigger value="activities">{t('admin.tenants.tabs.activities')}</TabsTrigger>
        <TabsTrigger value="contacts">{t('admin.tenants.tabs.contacts')}</TabsTrigger>
        <TabsTrigger value="onboarding">{t('admin.tenants.tabs.onboarding')}</TabsTrigger>
        <TabsTrigger value="entitlements">{t('admin.tenants.tabs.entitlements')}</TabsTrigger>
        <TabsTrigger value="privacy">{t('admin.tenants.tabs.privacy')}</TabsTrigger>
      </TabsList>

      <TabsContent value="entitlements">
        <TenantEntitlementsPanel tenantId={tenant.id} />
      </TabsContent>

      <TabsContent value="profile" className="grid gap-6 lg:grid-cols-12">
        <Card className="surface-hairline lg:col-span-7">
          <CardHeader>
            <CardTitle className="text-base">{t('admin.tenants.tabs.orgProfileTitle')}</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={(e) => void saveProfile(e)} className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <label htmlFor={`${idPrefix}-company-name`} className="text-xs font-medium">
                    {t('admin.tenants.companyName')}
                  </label>
                  <Input
                    id={`${idPrefix}-company-name`}
                    value={companyName}
                    onChange={(e) => setCompanyName(e.target.value)}
                    disabled={!canUpdate}
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor={`${idPrefix}-legal-name`} className="text-xs font-medium">
                    {t('admin.tenants.tabs.legalName')}
                  </label>
                  <Input
                    id={`${idPrefix}-legal-name`}
                    value={legalName}
                    onChange={(e) => setLegalName(e.target.value)}
                    disabled={!canUpdate}
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor={`${idPrefix}-primary-email`} className="text-xs font-medium">
                    {t('admin.tenants.tabs.primaryEmail')}
                  </label>
                  <Input
                    id={`${idPrefix}-primary-email`}
                    type="email"
                    dir="ltr"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    disabled={!canUpdate}
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor={`${idPrefix}-invoice-email`} className="text-xs font-medium">
                    {t('admin.tenants.tabs.invoiceEmail')}
                  </label>
                  <Input
                    id={`${idPrefix}-invoice-email`}
                    type="email"
                    dir="ltr"
                    value={invoiceEmail}
                    onChange={(e) => setInvoiceEmail(e.target.value)}
                    disabled={!canUpdate}
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor={`${idPrefix}-phone`} className="text-xs font-medium">
                    {t('admin.tenants.tabs.phone')}
                  </label>
                  <Input
                    id={`${idPrefix}-phone`}
                    dir="ltr"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    disabled={!canUpdate}
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor={`${idPrefix}-public-website`} className="text-xs font-medium">
                    {t('admin.tenants.tabs.publicWebsiteUrl')}
                  </label>
                  <Input
                    id={`${idPrefix}-public-website`}
                    dir="ltr"
                    value={publicWebsiteUrl}
                    onChange={(e) => setPublicWebsiteUrl(e.target.value)}
                    disabled={!canUpdate}
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor={`${idPrefix}-country`} className="text-xs font-medium">
                    {t('admin.tenants.tabs.country')}
                  </label>
                  <select
                    id={`${idPrefix}-country`}
                    className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
                    value={countryId}
                    onChange={(e) => setCountryId(e.target.value)}
                    disabled={!canUpdate}
                  >
                    <option value="">{t('admin.tenants.tabs.unspecified')}</option>
                    {tenant.availableCountries.map((c) => (
                      <option key={c.id} value={c.id}>
                        {translateCountryName(locale, c.iso2, c.name)} ({c.iso2})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label htmlFor={`${idPrefix}-currency`} className="text-xs font-medium">
                    {t('admin.tenants.tabs.defaultCurrency')}
                  </label>
                  <select
                    id={`${idPrefix}-currency`}
                    className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
                    value={currencyCode}
                    onChange={(e) => setCurrencyCode(e.target.value)}
                    disabled={!canUpdate}
                  >
                    {tenant.availableCurrencies.map((cur) => (
                      <option key={cur.code} value={cur.code}>
                        {cur.code} — {translateCurrencyName(locale, cur.code, cur.name)}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label htmlFor={`${idPrefix}-timezone`} className="text-xs font-medium">
                    {t('admin.tenants.tabs.timezone')}
                  </label>
                  <Input
                    id={`${idPrefix}-timezone`}
                    dir="ltr"
                    value={timezone}
                    onChange={(e) => setTimezone(e.target.value)}
                    disabled={!canUpdate}
                  />
                </div>
              </div>
              {canUpdate ? (
                <Button type="submit" disabled={busy}>
                  <Save className="me-1.5 size-4" aria-hidden="true" />
                  {t('admin.tenants.tabs.saveProfile')}
                </Button>
              ) : null}
            </form>
          </CardContent>
        </Card>

        <Card className="surface-hairline lg:col-span-5">
          <CardHeader>
            <CardTitle className="text-base">{t('admin.tenants.tabs.lifecycleTitle')}</CardTitle>
            <CardDescription>{t('admin.tenants.tabs.lifecycleDesc')}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2 rounded-lg border bg-muted/30 p-3">
              <div className="grid gap-2">
                <select
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
                  value={nextStatus}
                  onChange={(e) => setNextStatus(e.target.value as TenantStatus)}
                >
                  {TENANT_STATUS_OPTIONS.map((st) => (
                    <option key={st} value={st}>
                      {translateStatus(locale, st)}
                    </option>
                  ))}
                </select>
                <Input
                  placeholder={t('admin.tenants.tabs.statusReasonPlaceholder')}
                  value={statusReason}
                  onChange={(e) => setStatusReason(e.target.value)}
                />
                {canUpdate || canSuspend ? (
                  <Button
                    size="sm"
                    disabled={busy || statusReason.trim().length < 2}
                    onClick={() => void handleStatusChange()}
                  >
                    {t('admin.tenants.tabs.applyStatusChange')}
                  </Button>
                ) : null}
              </div>
            </div>

            <div className="space-y-2">
              {tenant.statusHistory.map((h) => (
                <div key={h.id} className="border-s-2 border-primary/40 ps-3 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold">
                      {h.fromStatus ? `${translateStatus(locale, h.fromStatus)} → ` : ''}
                      {translateStatus(locale, h.toStatus)}
                    </span>
                    <span className="text-muted-foreground tabular-nums">
                      {formatDateTime(h.createdAt, undefined, locale)}
                    </span>
                  </div>
                  {h.reason ? <p className="text-muted-foreground">{h.reason}</p> : null}
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      </TabsContent>

      <TabsContent value="activities" className="grid gap-6 lg:grid-cols-2">
        <Card className="surface-hairline">
          <CardHeader>
            <CardTitle className="text-base">{t('admin.tenants.tabs.activitiesTitle')}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              {tenant.availableActivities.map((act) => {
                const checked = selectedActivityIds.includes(act.id)
                return (
                  <label
                    key={act.id}
                    className="flex cursor-pointer items-center gap-2.5 rounded-md border p-2.5 text-sm"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={!canUpdate}
                      onChange={() =>
                        setSelectedActivityIds((prev) =>
                          prev.includes(act.id)
                            ? prev.filter((id) => id !== act.id)
                            : [...prev, act.id],
                        )
                      }
                    />
                    <span>{translateActivityField(locale, act.code, 'name', act.name)}</span>
                  </label>
                )
              })}
            </div>
            {canUpdate ? (
              <Button
                size="sm"
                disabled={busy || selectedActivityIds.length === 0}
                onClick={() => void handleSaveActivities()}
              >
                {t('admin.tenants.tabs.saveActivities')}
              </Button>
            ) : null}
          </CardContent>
        </Card>

        <Card className="surface-hairline">
          <CardHeader>
            <CardTitle className="text-base">
              {t('admin.tenants.tabs.provisionedProductsTitle')}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {tenant.products.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                {t('admin.tenants.tabs.noProductsLinked')}
              </p>
            ) : (
              tenant.products.map((p) => (
                <div key={p.id} className="flex items-center justify-between rounded-md border p-3">
                  <div>
                    <p className="text-sm font-medium">
                      {translateProductField(locale, p.code, 'name', p.name)}
                    </p>
                    <p className="font-mono text-xs text-muted-foreground">{p.code}</p>
                  </div>
                  <StatusBadge status={p.status} />
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </TabsContent>

      <TabsContent value="contacts" className="grid gap-6 lg:grid-cols-2">
        <Card className="surface-hairline">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Globe className="size-4 text-primary" aria-hidden="true" />
              {t('admin.tenants.tabs.domainsTitle')}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {canUpdate ? (
              <div className="flex gap-2">
                <Input
                  dir="ltr"
                  placeholder={t('admin.tenants.tabs.domainPlaceholder')}
                  value={newDomain}
                  onChange={(e) => setNewDomain(e.target.value)}
                />
                <Button size="sm" disabled={busy} onClick={() => void handleAddDomain()}>
                  <Plus className="me-1 size-3.5" aria-hidden="true" />
                  {t('common.actions.add')}
                </Button>
              </div>
            ) : null}
            <div className="space-y-2">
              {tenant.domains.map((d) => (
                <div key={d.id} className="flex items-center justify-between rounded-md border p-3">
                  <div>
                    <p className="font-mono text-xs font-medium">{d.domain}</p>
                    {d.isPrimary ? (
                      <Badge variant="secondary">{t('admin.tenants.tabs.primaryBadge')}</Badge>
                    ) : null}
                  </div>
                  <StatusBadge status={d.verificationStatus} />
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        <Card className="surface-hairline">
          <CardHeader>
            <CardTitle className="text-base">{t('admin.tenants.tabs.contactsTitle')}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {canUpdate ? (
              <div className="grid gap-2 rounded-lg border bg-muted/30 p-3 sm:grid-cols-3">
                <Input
                  placeholder={t('admin.tenants.tabs.contactNamePlaceholder')}
                  value={contactName}
                  onChange={(e) => setContactName(e.target.value)}
                />
                <Input
                  dir="ltr"
                  placeholder={t('admin.tenants.tabs.contactEmailPlaceholder')}
                  value={contactEmail}
                  onChange={(e) => setContactEmail(e.target.value)}
                />
                <div className="flex gap-2">
                  <Input
                    placeholder={t('admin.tenants.tabs.contactRolePlaceholder')}
                    value={contactRole}
                    onChange={(e) => setContactRole(e.target.value)}
                  />
                  <Button size="sm" disabled={busy} onClick={() => void handleAddContact()}>
                    {t('common.actions.add')}
                  </Button>
                </div>
              </div>
            ) : null}
            <div className="space-y-2">
              {tenant.contacts.map((c) => (
                <div key={c.id} className="rounded-md border p-3 text-sm">
                  <div className="flex items-center justify-between">
                    <span className="font-medium">{c.fullName}</span>
                    {c.isPrimaryOwner ? (
                      <Badge variant="secondary">{t('admin.tenants.tabs.primaryOwnerBadge')}</Badge>
                    ) : null}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {c.email}
                    {c.roleTitle ? ` · ${c.roleTitle}` : ''}
                  </p>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      </TabsContent>

      <TabsContent value="onboarding" className="grid gap-6 lg:grid-cols-2">
        <Card className="surface-hairline">
          <CardHeader>
            <CardTitle className="text-base">{t('admin.tenants.tabs.onboardingTitle')}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {tenant.onboardingSteps.map((step) => (
              <div
                key={step.id}
                className="flex items-center justify-between gap-3 rounded-md border p-3"
              >
                <div>
                  <p className="text-sm font-medium">{step.title}</p>
                  <p className="font-mono text-[11px] text-muted-foreground">{step.stepCode}</p>
                </div>
                <select
                  className="h-8 rounded-md border border-input bg-background px-2 text-xs"
                  value={step.status}
                  disabled={!canUpdate || busy}
                  onChange={(e) =>
                    void handleStepChange(
                      step.id,
                      e.target.value as 'pending' | 'in_progress' | 'completed' | 'skipped',
                    )
                  }
                >
                  <option value="pending">{translateStatus(locale, 'pending')}</option>
                  <option value="in_progress">{translateStatus(locale, 'in_progress')}</option>
                  <option value="completed">{translateStatus(locale, 'completed')}</option>
                  <option value="skipped">{translateStatus(locale, 'skipped')}</option>
                </select>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card className="surface-hairline">
          <CardHeader>
            <CardTitle className="text-base">{t('admin.tenants.tabs.deploymentTitle')}</CardTitle>
            <CardDescription>
              {t('admin.tenants.tabs.deploymentDescPrefix')}
              <code>manual_pending</code>
              {t('admin.tenants.tabs.deploymentDescMid')}
              <code>shared_schema</code>
              {t('admin.tenants.tabs.deploymentDescSuffix')}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="space-y-1">
              <p className="text-xs font-medium">{t('admin.tenants.tabs.tenantSchemaName')}</p>
              <div className="flex h-9 w-full items-center rounded-md border border-input bg-muted/40 px-3 font-mono text-xs">
                {tenant.tenantSchemaName ?? t('admin.tenants.tabs.tenantSchemaUnassigned')}
              </div>
            </div>
            <div className="space-y-1">
              <label htmlFor={`${idPrefix}-deployment-mode`} className="text-xs font-medium">
                {t('admin.tenants.deploymentMode')}
              </label>
              <select
                id={`${idPrefix}-deployment-mode`}
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
                value={deploymentMode}
                disabled={!canUpdate}
                onChange={(e) => setDeploymentMode(e.target.value as DeploymentMode)}
              >
                <option value="dedicated_schema">dedicated_schema</option>
                <option value="manual_pending">manual_pending</option>
                <option value="shared_schema">shared_schema</option>
                <option value="dedicated_db">dedicated_db</option>
              </select>
            </div>
            <div className="space-y-1">
              <label htmlFor={`${idPrefix}-provision-status`} className="text-xs font-medium">
                {t('admin.tenants.tabs.provisionStatus')}
              </label>
              <select
                id={`${idPrefix}-provision-status`}
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
                value={provisionStatus}
                disabled={!canUpdate}
                onChange={(e) => setProvisionStatus(e.target.value)}
              >
                <option value="pending">{translateStatus(locale, 'pending')}</option>
                <option value="provisioning">{translateStatus(locale, 'provisioning')}</option>
                <option value="active">{translateStatus(locale, 'active')}</option>
                <option value="failed">{translateStatus(locale, 'failed')}</option>
                <option value="suspended">{translateStatus(locale, 'suspended')}</option>
              </select>
            </div>
            <div className="space-y-1">
              <label htmlFor={`${idPrefix}-external-company-id`} className="text-xs font-medium">
                {t('admin.tenants.tabs.externalCompanyId')}
              </label>
              <Input
                id={`${idPrefix}-external-company-id`}
                dir="ltr"
                inputMode="numeric"
                value={externalCompanyId}
                placeholder={t('admin.tenants.tabs.externalCompanyPlaceholder')}
                disabled={!canUpdate}
                onChange={(e) => setExternalCompanyId(e.target.value)}
              />
            </div>
            {tenant.deployment?.lastError ? (
              <div className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                <p className="font-semibold">{t('admin.tenants.tabs.deploymentLastError')}</p>
                <p className="mt-0.5 break-words">{tenant.deployment.lastError}</p>
              </div>
            ) : null}
            {canUpdate ? (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <Button
                  size="sm"
                  disabled={busy || provisioningBusy}
                  onClick={() => void handleSaveDeployment()}
                >
                  {t('admin.tenants.tabs.saveDeployment')}
                </Button>
                {!tenant.tenantSchemaName || !tenant.hasProvisionedOwner ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={busy || provisioningBusy}
                    onClick={() => setProvisionOpen(true)}
                  >
                    <Database className="me-1.5 size-4" aria-hidden="true" />
                    {tenant.tenantSchemaName
                      ? t('admin.tenants.tabs.completeProvisioningBtn')
                      : t('admin.tenants.tabs.provisionWorkspaceBtn')}
                  </Button>
                ) : null}
              </div>
            ) : null}
          </CardContent>
        </Card>
      </TabsContent>

      <TabsContent value="privacy" className="grid gap-6 lg:grid-cols-2">
        <Card className="surface-hairline">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <ShieldCheck className="size-4 text-primary" aria-hidden="true" />
              {t('admin.tenants.tabs.showcaseTitle')}
            </CardTitle>
            <CardDescription>
              {t('admin.tenants.tabs.showcaseDescPrefix')}
              <code>opted_out = false</code>
              {t('admin.tenants.tabs.showcaseDescMid')}
              <code>v_public_customers</code>.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <label className="flex items-center gap-2.5 text-sm">
              <input
                type="checkbox"
                checked={isPublicRef}
                disabled={!canUpdate || publicRefOptedOut}
                onChange={(e) => setIsPublicRef(e.target.checked)}
              />
              <span>{t('admin.tenants.tabs.approvePublicRef')}</span>
            </label>
            <label className="flex items-center gap-2.5 text-sm">
              <input
                type="checkbox"
                checked={publicRefOptedOut}
                disabled={!canUpdate}
                onChange={(e) => {
                  setPublicRefOptedOut(e.target.checked)
                  if (e.target.checked) setIsPublicRef(false)
                }}
              />
              <span>{t('admin.tenants.tabs.optedOutPublicRef')}</span>
            </label>
            {canUpdate ? (
              <Button size="sm" disabled={busy} onClick={() => void handleSavePublicReference()}>
                <CheckCircle2 className="me-1.5 size-4" aria-hidden="true" />
                {t('admin.tenants.tabs.saveShowcasePrivacy')}
              </Button>
            ) : null}
          </CardContent>
        </Card>

        <Card className="surface-hairline">
          <CardHeader>
            <CardTitle className="text-base">{t('admin.tenants.tabs.complianceTitle')}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {canExport ? (
              <Button
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() => void handleComplianceRequest('export')}
              >
                {t('admin.tenants.tabs.queueExport', { count: tenant.dataExports.length })}
              </Button>
            ) : null}
            {canDelete ? (
              <div className="space-y-2 border-t pt-3">
                <Textarea
                  rows={2}
                  placeholder={t('admin.tenants.tabs.deletionReasonPlaceholder')}
                  value={deletionReason}
                  onChange={(e) => setDeletionReason(e.target.value)}
                />
                <Button
                  variant="destructive"
                  size="sm"
                  disabled={busy || deletionReason.trim().length < 3}
                  onClick={() => void handleComplianceRequest('deletion')}
                >
                  {t('admin.tenants.tabs.submitDeletion', {
                    count: tenant.deletionRequests.length,
                  })}
                </Button>
              </div>
            ) : null}
          </CardContent>
        </Card>
      </TabsContent>

      <Dialog open={provisionOpen} onOpenChange={setProvisionOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Database className="size-4 text-primary" aria-hidden="true" />
              {t('admin.tenants.tabs.provisionModalTitle')}
            </DialogTitle>
            <DialogDescription>
              {t('admin.tenants.tabs.provisionModalDesc', { company: tenant.companyName })}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2 text-start">
            <div className="space-y-1">
              <label htmlFor={`${idPrefix}-prov-owner-name`} className="text-xs font-medium">
                {t('admin.tenants.tabs.provisionOwnerName')}
              </label>
              <Input
                id={`${idPrefix}-prov-owner-name`}
                value={provisionOwnerName}
                disabled={provisioningBusy || tenant.hasProvisionedOwner}
                onChange={(e) => setProvisionOwnerName(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <label htmlFor={`${idPrefix}-prov-owner-email`} className="text-xs font-medium">
                {t('admin.tenants.tabs.provisionOwnerEmail')}
              </label>
              <Input
                id={`${idPrefix}-prov-owner-email`}
                type="email"
                dir="ltr"
                value={provisionOwnerEmail}
                disabled={provisioningBusy || tenant.hasProvisionedOwner}
                onChange={(e) => setProvisionOwnerEmail(e.target.value)}
              />
              <p className="text-xs text-muted-foreground">
                {t('admin.tenants.tabs.provisionOwnerEmailHint')}
              </p>
            </div>
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={provisioningBusy}
              onClick={() => setProvisionOpen(false)}
            >
              {t('common.actions.cancel')}
            </Button>
            <Button
              type="button"
              disabled={
                provisioningBusy ||
                provisionOwnerName.trim().length < 2 ||
                !provisionOwnerEmail.trim().includes('@')
              }
              onClick={() => void handleProvisionWorkspace()}
            >
              {provisioningBusy
                ? t('admin.tenants.tabs.provisioningWorkspace')
                : t('admin.tenants.tabs.confirmProvision')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ProvisionedCredentialsDialog
        credentials={provisionedCredentials}
        onClose={() => setProvisionedCredentials(null)}
      />
    </Tabs>
  )
}
