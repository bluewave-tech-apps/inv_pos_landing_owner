import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ShieldCheck, Sliders, XCircle } from 'lucide-react'
import { toast } from 'sonner'
import { useStaffPermission } from '@/components/blocks/admin-shell'
import { StatusBadge } from '@/components/blocks/status-badge'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { formatDateTime } from '@/lib/format'
import { PERMISSIONS } from '@/lib/permissions'
import {
  getTenantEntitlements,
  grantEntitlementOverride,
  revokeEntitlementOverride,
} from '@/server/functions/entitlements'

export function TenantEntitlementsPanel({ tenantId }: { tenantId: string }) {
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
      toast.success('Entitlement override granted and snapshot re-resolved.')
      setReason('')
      setOverrideLimit('')
      await queryClient.invalidateQueries({ queryKey: ['tenant-entitlements', tenantId] })
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to grant override.')
    } finally {
      setBusy(false)
    }
  }

  async function handleRevoke(overrideId: string) {
    setBusy(true)
    try {
      await revokeEntitlementOverride({ data: { tenantId, overrideId } })
      toast.success('Override revoked and entitlements re-resolved.')
      await queryClient.invalidateQueries({ queryKey: ['tenant-entitlements', tenantId] })
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to revoke override.')
    } finally {
      setBusy(false)
    }
  }

  if (isLoading && !data) {
    return (
      <Card className="surface-hairline">
        <CardContent className="py-8 text-sm text-muted-foreground">
          Resolving centralized tenant entitlements...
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
                Resolved Entitlements ({featuresList.length})
              </CardTitle>
              <CardDescription>
                Single source of truth via <code>resolveTenantEntitlements</code> (last resolved{' '}
                {formatDateTime(data.resolved.resolvedAt)}).
              </CardDescription>
            </div>
            <Button size="sm" variant="outline" onClick={() => void refetch()}>
              Refresh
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
                  Source: <span className="font-medium">{feat.source}</span>
                  {feat.overrideExpiresAt
                    ? ` · expires ${formatDateTime(feat.overrideExpiresAt)}`
                    : ''}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {feat.valueType === 'numeric_limit' ? (
                  <span className="font-mono tabular-nums">
                    {feat.isUnlimited ? 'Unlimited' : (feat.limitValue ?? 0)}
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
                Grant Temporary Override
              </CardTitle>
              <CardDescription>
                Overrides automatically expire at <code>expiresAt</code>.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <select
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
                value={featureId}
                onChange={(e) => setSelectedFeatureId(e.target.value)}
              >
                {data.availableFeatures.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.code} — {f.name}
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
                  <option value="true">Enable feature</option>
                  <option value="false">Disable feature</option>
                  <option value="inherit">Inherit enabled</option>
                </select>
                <Input
                  type="number"
                  placeholder="Limit override (optional)"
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
                placeholder="Audit reason (mandatory)..."
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
              <Button
                size="sm"
                disabled={busy || reason.trim().length < 3}
                onClick={() => void handleGrantOverride()}
              >
                Grant Override
              </Button>
            </CardContent>
          </Card>
        ) : null}

        <Card className="surface-hairline">
          <CardHeader>
            <CardTitle className="text-base">
              Override Ledger ({data.overrides.length})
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
                      <Badge variant="outline">Revoked</Badge>
                    ) : isExpired ? (
                      <Badge variant="outline">Expired</Badge>
                    ) : (
                      <Badge variant="secondary">Active</Badge>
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
                      Revoke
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
