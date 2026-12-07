import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ShieldCheck, Sliders, XCircle } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { useStaffPermission } from '@/components/blocks/admin-shell'
import { StatusBadge } from '@/components/blocks/status-badge'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { translateFeatureField, useI18n } from '@/i18n'
import { formatDateTime, formatNumber } from '@/lib/format'
import { PERMISSIONS } from '@/lib/permissions'
import {
  getTenantEntitlements,
  grantEntitlementOverride,
  revokeEntitlementOverride,
} from '@/server/functions/entitlements'

export function TenantEntitlementsPanel({ tenantId }: { tenantId: string }) {
  const { locale, t } = useI18n()
  const canOverride = useStaffPermission(PERMISSIONS.FEATURES_OVERRIDE)
  const queryClient = useQueryClient()

  const { data, isLoading, refetch } = useQuery({
    queryKey: ['tenant-entitlements', tenantId],
    queryFn: () => getTenantEntitlements({ data: tenantId }),
  })

  const [selectedFeatureId, setSelectedFeatureId] = useState('')
  const [overrideEnabled, setOverrideEnabled] = useState<'inherit' | 'true' | 'false'>('true')
  const [overrideLimit, setOverrideLimit] = useState('')
  const [expiresAt, setExpiresAt] = useState('')
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)

  const featureId = selectedFeatureId || data?.availableFeatures[0]?.id || ''

  async function handleGrantOverride() {
    if (!featureId) return
    setBusy(true)
    try {
      await grantEntitlementOverride({
        data: {
          tenantId,
          featureId,
          overrideIsEnabled: overrideEnabled === 'inherit' ? null : overrideEnabled === 'true',
          overrideLimitValue: overrideLimit.trim() ? Number(overrideLimit) : null,
          expiresAt: expiresAt.trim() ? new Date(expiresAt).toISOString() : null,
          reason,
        },
      })
      toast.success(t('admin.tenants.entitlements.toastGranted'))
      setReason('')
      setOverrideLimit('')
      await queryClient.invalidateQueries({ queryKey: ['tenant-entitlements', tenantId] })
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('admin.tenants.entitlements.toastGrantFailed'),
      )
    } finally {
      setBusy(false)
    }
  }

  async function handleRevoke(overrideId: string) {
    setBusy(true)
    try {
      await revokeEntitlementOverride({ data: { tenantId, overrideId } })
      toast.success(t('admin.tenants.entitlements.toastRevoked'))
      await queryClient.invalidateQueries({ queryKey: ['tenant-entitlements', tenantId] })
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('admin.tenants.entitlements.toastRevokeFailed'),
      )
    } finally {
      setBusy(false)
    }
  }

  if (isLoading && !data) {
    return (
      <Card className="surface-hairline">
        <CardContent className="py-8 text-sm text-muted-foreground">
          {t('admin.tenants.entitlements.loading')}
        </CardContent>
      </Card>
    )
  }

  if (!data) return null

  const featuresList = Object.values(data.resolved.features)
  const resolvedAtMs = new Date(data.resolved.resolvedAt).getTime()

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      <Card className="surface-hairline lg:col-span-7">
        <CardHeader>
          <div className="flex items-center justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <ShieldCheck className="size-4 text-primary" aria-hidden="true" />
                {t('admin.tenants.entitlements.resolvedTitle', { count: featuresList.length })}
              </CardTitle>
              <CardDescription>
                {t('admin.tenants.entitlements.resolvedDesc', {
                  date: formatDateTime(data.resolved.resolvedAt, undefined, locale),
                })}
              </CardDescription>
            </div>
            <Button size="sm" variant="outline" onClick={() => void refetch()}>
              {t('common.actions.refresh')}
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-2">
          {featuresList.map((feat) => (
            <div
              key={feat.featureId}
              className="flex items-center justify-between gap-3 rounded-md border px-3 py-2 text-xs"
            >
              <div>
                <p className="font-mono font-semibold text-foreground">{feat.featureCode}</p>
                <p className="text-muted-foreground">
                  {t('admin.tenants.entitlements.source', { source: feat.source })}
                  {feat.overrideExpiresAt
                    ? t('admin.tenants.entitlements.expires', {
                        date: formatDateTime(feat.overrideExpiresAt, undefined, locale),
                      })
                    : ''}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {feat.valueType === 'numeric_limit' ? (
                  <span className="font-mono tabular-nums">
                    {feat.isUnlimited
                      ? t('common.units.unlimited')
                      : formatNumber(feat.limitValue ?? 0, locale)}
                  </span>
                ) : null}
                <StatusBadge status={feat.isEnabled ? 'enabled' : 'disabled'} />
              </div>
            </div>
          ))}
        </CardContent>
      </Card>

      <div className="space-y-6 lg:col-span-5">
        {canOverride ? (
          <Card className="surface-hairline">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Sliders className="size-4 text-primary" aria-hidden="true" />
                {t('admin.tenants.entitlements.grantTitle')}
              </CardTitle>
              <CardDescription>{t('admin.tenants.entitlements.grantDesc')}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <select
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
                value={featureId}
                onChange={(e) => setSelectedFeatureId(e.target.value)}
              >
                {data.availableFeatures.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.code} — {translateFeatureField(locale, f.code, 'name', f.name)}
                  </option>
                ))}
              </select>
              <div className="grid gap-2 sm:grid-cols-2">
                <select
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
                  value={overrideEnabled}
                  onChange={(e) =>
                    setOverrideEnabled(e.target.value as 'inherit' | 'true' | 'false')
                  }
                >
                  <option value="true">{t('admin.tenants.entitlements.enableFeature')}</option>
                  <option value="false">{t('admin.tenants.entitlements.disableFeature')}</option>
                  <option value="inherit">{t('admin.tenants.entitlements.inheritEnabled')}</option>
                </select>
                <Input
                  type="number"
                  placeholder={t('admin.tenants.entitlements.limitOverridePlaceholder')}
                  value={overrideLimit}
                  onChange={(e) => setOverrideLimit(e.target.value)}
                />
              </div>
              <Input
                type="datetime-local"
                value={expiresAt}
                onChange={(e) => setExpiresAt(e.target.value)}
              />
              <Input
                placeholder={t('admin.tenants.entitlements.reasonPlaceholder')}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
              <Button
                size="sm"
                disabled={busy || reason.trim().length < 3}
                onClick={() => void handleGrantOverride()}
              >
                {t('admin.tenants.entitlements.grantBtn')}
              </Button>
            </CardContent>
          </Card>
        ) : null}

        <Card className="surface-hairline">
          <CardHeader>
            <CardTitle className="text-base">
              {t('admin.tenants.entitlements.ledgerTitle', { count: data.overrides.length })}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {data.overrides.map((ov) => {
              const isRevoked = Boolean(ov.revokedAt)
              const isExpired = Boolean(
                ov.expiresAt && new Date(ov.expiresAt).getTime() <= resolvedAtMs,
              )
              return (
                <div key={ov.id} className="rounded-md border p-3 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-semibold">{ov.featureCode}</span>
                    {isRevoked ? (
                      <Badge variant="outline">{t('common.statuses.revoked')}</Badge>
                    ) : isExpired ? (
                      <Badge variant="outline">{t('common.statuses.expired')}</Badge>
                    ) : (
                      <Badge variant="secondary">{t('common.statuses.active')}</Badge>
                    )}
                  </div>
                  <p className="mt-1 text-muted-foreground">{ov.reason}</p>
                  {canOverride && !isRevoked && !isExpired ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="mt-1 h-7 px-2 text-destructive"
                      disabled={busy}
                      onClick={() => void handleRevoke(ov.id)}
                    >
                      <XCircle className="me-1 size-3.5" aria-hidden="true" />
                      {t('common.actions.revoke')}
                    </Button>
                  ) : null}
                </div>
              )
            })}
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
