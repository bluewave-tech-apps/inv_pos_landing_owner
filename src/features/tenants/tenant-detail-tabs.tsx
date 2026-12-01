import { useState } from 'react'
import { useRouter } from '@tanstack/react-router'
import { CheckCircle2, Globe, Plus, Save, ShieldCheck } from 'lucide-react'
import { toast } from 'sonner'
import { useStaffPermission } from '@/components/blocks/admin-shell'
import { StatusBadge } from '@/components/blocks/status-badge'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import { TenantEntitlementsPanel } from '@/features/entitlements/tenant-entitlements-panel'
import { formatDateTime } from '@/lib/format'
import { PERMISSIONS } from '@/lib/permissions'
import {
  changeTenantStatus,
  manageBusinessActivities,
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
  const router = useRouter()
  const canUpdate = useStaffPermission(PERMISSIONS.TENANTS_UPDATE)
  const canSuspend = useStaffPermission(PERMISSIONS.TENANTS_SUSPEND)
  const canExport = useStaffPermission(PERMISSIONS.TENANTS_EXPORT)
  const canDelete = useStaffPermission(PERMISSIONS.TENANTS_DELETE)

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
    tenant.deployment?.deploymentMode ?? 'manual_pending',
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
      toast.success('Tenant profile updated.')
      await router.invalidate()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to save profile.')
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
      toast.success(`Tenant status changed to ${nextStatus}.`)
      setStatusReason('')
      await router.invalidate()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Status update failed.')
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
      toast.success('Business activities saved.')
      await router.invalidate()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to save activities.')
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
      toast.success('Domain added.')
      setNewDomain('')
      await router.invalidate()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to add domain.')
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
      toast.success('Contact added.')
      setContactName('')
      setContactEmail('')
      setContactRole('')
      await router.invalidate()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to add contact.')
    } finally {
      setBusy(false)
    }
  }

  async function handleStepChange(stepId: string, status: 'pending' | 'in_progress' | 'completed' | 'skipped') {
    setBusy(true)
    try {
      await updateOnboardingStep({ data: { tenantId: tenant.id, stepId, status } })
      toast.success('Onboarding checklist updated.')
      await router.invalidate()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to update onboarding step.')
    } finally {
      setBusy(false)
    }
  }

  async function handleSaveDeployment() {
    setBusy(true)
    try {
      await updateTenantDeployment({
        data: {
          tenantId: tenant.id,
          deploymentMode,
          provisionStatus: provisionStatus as 'pending' | 'provisioning' | 'active' | 'failed' | 'suspended',
          externalCompanyId: externalCompanyId.trim() ? Number(externalCompanyId) : null,
        },
      })
      toast.success('Deployment mapping saved.')
      await router.invalidate()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to save deployment.')
    } finally {
      setBusy(false)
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
      toast.success('Public reference showcase privacy updated.')
      await router.invalidate()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to update showcase preference.')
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
      toast.success(kind === 'export' ? 'Data export queued.' : 'Deletion request logged.')
      if (kind === 'deletion') setDeletionReason('')
      await router.invalidate()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to submit compliance request.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Tabs defaultValue="profile" className="space-y-4">
      <TabsList className="flex flex-wrap">
        <TabsTrigger value="profile">Profile &amp; Lifecycle</TabsTrigger>
        <TabsTrigger value="activities">Activities &amp; Products</TabsTrigger>
        <TabsTrigger value="contacts">Domains &amp; Contacts</TabsTrigger>
        <TabsTrigger value="onboarding">Onboarding &amp; Deployment</TabsTrigger>
        <TabsTrigger value="entitlements">Entitlements</TabsTrigger>
        <TabsTrigger value="privacy">Showcase &amp; Compliance</TabsTrigger>
      </TabsList>

      <TabsContent value="entitlements">
        <TenantEntitlementsPanel tenantId={tenant.id} />
      </TabsContent>

      <TabsContent value="profile" className="grid gap-6 lg:grid-cols-12">
        <Card className="surface-hairline lg:col-span-7">
          <CardHeader>
            <CardTitle className="text-base">Organization Profile</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={(e) => void saveProfile(e)} className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <label className="text-xs font-medium">Company Name</label>
                  <Input
                    value={companyName}
                    onChange={(e) => setCompanyName(e.target.value)}
                    disabled={!canUpdate}
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium">Legal Name</label>
                  <Input
                    value={legalName}
                    onChange={(e) => setLegalName(e.target.value)}
                    disabled={!canUpdate}
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium">Primary Email</label>
                  <Input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    disabled={!canUpdate}
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium">Invoice Email</label>
                  <Input
                    type="email"
                    value={invoiceEmail}
                    onChange={(e) => setInvoiceEmail(e.target.value)}
                    disabled={!canUpdate}
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium">Phone</label>
                  <Input
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    disabled={!canUpdate}
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium">Public Website URL</label>
                  <Input
                    value={publicWebsiteUrl}
                    onChange={(e) => setPublicWebsiteUrl(e.target.value)}
                    disabled={!canUpdate}
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium">Country</label>
                  <select
                    className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
                    value={countryId}
                    onChange={(e) => setCountryId(e.target.value)}
                    disabled={!canUpdate}
                  >
                    <option value="">Unspecified</option>
                    {tenant.availableCountries.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.iso2})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium">Default Currency</label>
                  <select
                    className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
                    value={currencyCode}
                    onChange={(e) => setCurrencyCode(e.target.value)}
                    disabled={!canUpdate}
                  >
                    {tenant.availableCurrencies.map((cur) => (
                      <option key={cur.code} value={cur.code}>
                        {cur.code} — {cur.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium">Timezone</label>
                  <Input
                    value={timezone}
                    onChange={(e) => setTimezone(e.target.value)}
                    disabled={!canUpdate}
                  />
                </div>
              </div>
              {canUpdate ? (
                <Button type="submit" disabled={busy}>
                  <Save className="me-1.5 size-4" aria-hidden="true" />
                  Save Profile
                </Button>
              ) : null}
            </form>
          </CardContent>
        </Card>

        <Card className="surface-hairline lg:col-span-5">
          <CardHeader>
            <CardTitle className="text-base">Lifecycle Status &amp; History</CardTitle>
            <CardDescription>Every transition appends an immutable history event.</CardDescription>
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
                      {st}
                    </option>
                  ))}
                </select>
                <Input
                  placeholder="Reason for status transition..."
                  value={statusReason}
                  onChange={(e) => setStatusReason(e.target.value)}
                />
                {(canUpdate || canSuspend) ? (
                  <Button
                    size="sm"
                    disabled={busy || statusReason.trim().length < 2}
                    onClick={() => void handleStatusChange()}
                  >
                    Apply Status Change
                  </Button>
                ) : null}
              </div>
            </div>

            <div className="space-y-2">
              {tenant.statusHistory.map((h) => (
                <div key={h.id} className="border-s-2 border-primary/40 ps-3 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold uppercase">
                      {h.fromStatus ? `${h.fromStatus} → ` : ''}
                      {h.toStatus}
                    </span>
                    <span className="text-muted-foreground tabular-nums">
                      {formatDateTime(h.createdAt)}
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
            <CardTitle className="text-base">Business Activities</CardTitle>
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
                    <span>{act.name}</span>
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
                Save Activities
              </Button>
            ) : null}
          </CardContent>
        </Card>

        <Card className="surface-hairline">
          <CardHeader>
            <CardTitle className="text-base">Provisioned Products</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {tenant.products.length === 0 ? (
              <p className="text-sm text-muted-foreground">No products linked yet.</p>
            ) : (
              tenant.products.map((p) => (
                <div key={p.id} className="flex items-center justify-between rounded-md border p-3">
                  <div>
                    <p className="text-sm font-medium">{p.name}</p>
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
              Workspace Domains
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {canUpdate ? (
              <div className="flex gap-2">
                <Input
                  placeholder="tenant.bluewavetech.io"
                  value={newDomain}
                  onChange={(e) => setNewDomain(e.target.value)}
                />
                <Button size="sm" disabled={busy} onClick={() => void handleAddDomain()}>
                  <Plus className="me-1 size-3.5" aria-hidden="true" />
                  Add
                </Button>
              </div>
            ) : null}
            <div className="space-y-2">
              {tenant.domains.map((d) => (
                <div key={d.id} className="flex items-center justify-between rounded-md border p-3">
                  <div>
                    <p className="font-mono text-xs font-medium">{d.domain}</p>
                    {d.isPrimary ? <Badge variant="secondary">Primary</Badge> : null}
                  </div>
                  <StatusBadge status={d.verificationStatus} />
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        <Card className="surface-hairline">
          <CardHeader>
            <CardTitle className="text-base">Tenant Contacts</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {canUpdate ? (
              <div className="grid gap-2 rounded-lg border bg-muted/30 p-3 sm:grid-cols-3">
                <Input
                  placeholder="Full name"
                  value={contactName}
                  onChange={(e) => setContactName(e.target.value)}
                />
                <Input
                  placeholder="Email"
                  value={contactEmail}
                  onChange={(e) => setContactEmail(e.target.value)}
                />
                <div className="flex gap-2">
                  <Input
                    placeholder="Role"
                    value={contactRole}
                    onChange={(e) => setContactRole(e.target.value)}
                  />
                  <Button size="sm" disabled={busy} onClick={() => void handleAddContact()}>
                    Add
                  </Button>
                </div>
              </div>
            ) : null}
            <div className="space-y-2">
              {tenant.contacts.map((c) => (
                <div key={c.id} className="rounded-md border p-3 text-sm">
                  <div className="flex items-center justify-between">
                    <span className="font-medium">{c.fullName}</span>
                    {c.isPrimaryOwner ? <Badge variant="secondary">Primary Owner</Badge> : null}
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
            <CardTitle className="text-base">Onboarding Checklist</CardTitle>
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
                  <option value="pending">pending</option>
                  <option value="in_progress">in_progress</option>
                  <option value="completed">completed</option>
                  <option value="skipped">skipped</option>
                </select>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card className="surface-hairline">
          <CardHeader>
            <CardTitle className="text-base">Deployment Topology</CardTitle>
            <CardDescription>
              Default onboarding is <code>manual_pending</code> with optional <code>shared_schema</code> linking.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="space-y-1">
              <label className="text-xs font-medium">Deployment Mode</label>
              <select
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
                value={deploymentMode}
                disabled={!canUpdate}
                onChange={(e) => setDeploymentMode(e.target.value as DeploymentMode)}
              >
                <option value="manual_pending">manual_pending</option>
                <option value="shared_schema">shared_schema</option>
                <option value="dedicated_db">dedicated_db</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium">Provision Status</label>
              <select
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
                value={provisionStatus}
                disabled={!canUpdate}
                onChange={(e) => setProvisionStatus(e.target.value)}
              >
                <option value="pending">pending</option>
                <option value="provisioning">provisioning</option>
                <option value="active">active</option>
                <option value="failed">failed</option>
                <option value="suspended">suspended</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium">External Operational Company ID</label>
              <Input
                value={externalCompanyId}
                placeholder="Optional bigint ID in shared_schema"
                disabled={!canUpdate}
                onChange={(e) => setExternalCompanyId(e.target.value)}
              />
            </div>
            {canUpdate ? (
              <Button size="sm" disabled={busy} onClick={() => void handleSaveDeployment()}>
                Save Deployment Config
              </Button>
            ) : null}
          </CardContent>
        </Card>
      </TabsContent>

      <TabsContent value="privacy" className="grid gap-6 lg:grid-cols-2">
        <Card className="surface-hairline">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <ShieldCheck className="size-4 text-primary" aria-hidden="true" />
              Public Customer Reference Privacy
            </CardTitle>
            <CardDescription>
              Only active/trial tenants with explicit approval and <code>opted_out = false</code>{' '}
              appear in <code>v_public_customers</code>.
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
              <span>Approve as public customer reference</span>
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
              <span>Tenant explicitly opted out of public showcase</span>
            </label>
            {canUpdate ? (
              <Button size="sm" disabled={busy} onClick={() => void handleSavePublicReference()}>
                <CheckCircle2 className="me-1.5 size-4" aria-hidden="true" />
                Save Showcase Privacy
              </Button>
            ) : null}
          </CardContent>
        </Card>

        <Card className="surface-hairline">
          <CardHeader>
            <CardTitle className="text-base">Compliance Exports &amp; Deletion Requests</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {canExport ? (
              <Button
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() => void handleComplianceRequest('export')}
              >
                Queue Tenant Data Export ({tenant.dataExports.length})
              </Button>
            ) : null}
            {canDelete ? (
              <div className="space-y-2 border-t pt-3">
                <Textarea
                  rows={2}
                  placeholder="Reason for tenant deletion request..."
                  value={deletionReason}
                  onChange={(e) => setDeletionReason(e.target.value)}
                />
                <Button
                  variant="destructive"
                  size="sm"
                  disabled={busy || deletionReason.trim().length < 3}
                  onClick={() => void handleComplianceRequest('deletion')}
                >
                  Submit Deletion Request ({tenant.deletionRequests.length})
                </Button>
              </div>
            ) : null}
          </CardContent>
        </Card>
      </TabsContent>
    </Tabs>
  )
}
