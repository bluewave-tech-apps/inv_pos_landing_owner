import { createFileRoute, Link, useRouter } from '@tanstack/react-router'
import { ArrowLeft, CheckCircle2, Clock, Copy, KeyRound, ShieldAlert, XCircle } from 'lucide-react'
import { useState } from 'react'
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
import { Textarea } from '@/components/ui/textarea'
import {
  DEFAULT_LOCALE,
  translate,
  translateActivityField,
  translateCountryName,
  translatePlanField,
  translateProductField,
  translateStatus,
  useI18n,
} from '@/i18n'
import { formatDateTime } from '@/lib/format'
import { PERMISSIONS } from '@/lib/permissions'
import {
  approveRegistrationRequest,
  getRegistrationDetail,
  markRegistrationUnderReview,
  rejectRegistrationRequest,
} from '@/server/functions/registrations'
import type { DeploymentMode } from '@/types/domain'

export const Route = createFileRoute('/_admin/admin/registrations/$requestId')({
  loader: async ({ params, context }) => {
    const req = await getRegistrationDetail({ data: params.requestId })
    return { req, locale: context.locale }
  },
  head: ({ loaderData }) => ({
    meta: [
      {
        title: translate(
          loaderData?.locale ?? DEFAULT_LOCALE,
          'admin.registrations.detailMetaTitle',
          {
            code: loaderData?.req.requestCode ?? 'Registration',
          },
        ),
      },
    ],
  }),
  component: RegistrationDetailPage,
})

function RegistrationDetailPage() {
  const { req } = Route.useLoaderData()
  const router = useRouter()
  const { locale, t } = useI18n()
  const canApprove = useStaffPermission(PERMISSIONS.REGISTRATIONS_APPROVE)
  const canReject = useStaffPermission(PERMISSIONS.REGISTRATIONS_REJECT)

  const [approveOpen, setApproveOpen] = useState(false)
  const [rejectOpen, setRejectOpen] = useState(false)
  const [deploymentMode, setDeploymentMode] = useState<DeploymentMode>('dedicated_schema')
  const [rejectionReason, setRejectionReason] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [provisionedCredentials, setProvisionedCredentials] = useState<{
    tenantCode: string
    tenantSchemaName: string
    employeeNumber: string
    email: string
    temporaryPassword: string
  } | null>(null)

  const isActionable = req.status === 'pending' || req.status === 'under_review'

  async function handleUnderReview() {
    setSubmitting(true)
    try {
      await markRegistrationUnderReview({ data: { requestId: req.id } })
      toast.success(t('admin.registrations.toastUnderReview'))
      await router.invalidate()
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('admin.registrations.toastUnderReviewError'),
      )
    } finally {
      setSubmitting(false)
    }
  }

  async function handleApprove() {
    setSubmitting(true)
    try {
      const result = await approveRegistrationRequest({
        data: { requestId: req.id, deploymentMode },
      })
      toast.success(
        result.wasAlreadyApproved
          ? t('admin.registrations.toastAlreadyApproved', { code: result.tenantCode })
          : t('admin.registrations.toastApproved', { code: result.tenantCode }),
      )
      setApproveOpen(false)
      if (result.provisioning?.temporaryPassword) {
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
      toast.error(err instanceof Error ? err.message : t('admin.registrations.toastApproveError'))
    } finally {
      setSubmitting(false)
    }
  }

  async function handleReject() {
    setSubmitting(true)
    try {
      await rejectRegistrationRequest({
        data: { requestId: req.id, rejectionReason },
      })
      toast.success(t('admin.registrations.toastRejected'))
      setRejectOpen(false)
      setRejectionReason('')
      await router.invalidate()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('admin.registrations.toastRejectError'))
    } finally {
      setSubmitting(false)
    }
  }

  async function copyText(label: string, value: string) {
    try {
      await navigator.clipboard.writeText(value)
      toast.success(t('common.errors.copied', { label }))
    } catch {
      toast.error(t('common.errors.copyFailed', { label }))
    }
  }

  return (
    <div className="space-y-6 text-start">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <Link
            to="/admin/registrations"
            className="inline-flex items-center text-xs font-medium text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="me-1 size-3.5 rtl:rotate-180" aria-hidden="true" />
            {t('admin.registrations.backToQueue')}
          </Link>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-semibold tracking-tight">{req.companyName}</h1>
            <StatusBadge status={req.status} />
          </div>
          <p className="font-mono text-xs text-muted-foreground">{req.requestCode}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {req.approvedTenantId ? (
            <Button asChild>
              <Link to="/admin/tenants/$tenantId" params={{ tenantId: req.approvedTenantId }}>
                {t('admin.registrations.openTenant')}
              </Link>
            </Button>
          ) : null}
          {isActionable && canApprove && req.status === 'pending' ? (
            <Button
              variant="outline"
              disabled={submitting}
              onClick={() => void handleUnderReview()}
            >
              <Clock className="me-1.5 size-4" aria-hidden="true" />
              {t('admin.registrations.markUnderReview')}
            </Button>
          ) : null}
          {isActionable && canReject ? (
            <Button
              variant="outline"
              className="border-destructive/40 text-destructive hover:bg-destructive/10"
              disabled={submitting}
              onClick={() => setRejectOpen(true)}
            >
              <XCircle className="me-1.5 size-4" aria-hidden="true" />
              {t('admin.registrations.reject')}
            </Button>
          ) : null}
          {isActionable && canApprove ? (
            <Button disabled={submitting} onClick={() => setApproveOpen(true)}>
              <CheckCircle2 className="me-1.5 size-4" aria-hidden="true" />
              {t('admin.registrations.approveAndProvision')}
            </Button>
          ) : null}
        </div>
      </div>

      {isActionable && !canApprove ? (
        <div className="flex items-center gap-2 rounded-lg border border-warning/40 bg-warning/10 px-4 py-3 text-xs font-medium text-warning">
          <ShieldAlert className="size-4 shrink-0" aria-hidden="true" />
          <span>{t('admin.registrations.readOnlyWarning')}</span>
        </div>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-12">
        <Card className="surface-hairline lg:col-span-7">
          <CardHeader>
            <CardTitle className="text-base">{t('admin.registrations.applicantTitle')}</CardTitle>
            <CardDescription>
              {t('admin.registrations.submittedAt', {
                date: formatDateTime(req.createdAt, undefined, locale),
              })}
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 text-sm sm:grid-cols-2">
            <div>
              <p className="text-xs text-muted-foreground">{t('admin.registrations.firstName')}</p>
              <p className="font-medium">{req.firstName}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">{t('admin.registrations.lastName')}</p>
              <p className="font-medium">{req.lastName}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">{t('admin.registrations.email')}</p>
              <p className="font-medium" dir="ltr">
                {req.email}
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">{t('admin.registrations.phone')}</p>
              <p className="font-medium" dir="ltr">
                {req.phone}
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">{t('admin.registrations.country')}</p>
              <p className="font-medium">
                {req.country
                  ? `${translateCountryName(locale, req.country.iso2, req.country.name)} (${req.country.iso2})`
                  : '—'}
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">{t('admin.registrations.teamSize')}</p>
              <p className="font-medium">
                {req.employeeCountRange
                  ? t('common.units.employeesCount', { range: req.employeeCountRange })
                  : t('admin.registrations.notSpecified')}
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">
                {t('admin.registrations.preferredPlan')}
              </p>
              <p className="font-medium">
                {req.desiredPlan
                  ? translatePlanField(locale, req.desiredPlan.code, 'name', req.desiredPlan.name)
                  : t('admin.registrations.undecided')}
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">{t('admin.registrations.sourceIp')}</p>
              <p className="font-mono text-xs">{req.sourceIp ?? '—'}</p>
            </div>
            {req.tenantSchemaName ? (
              <div className="sm:col-span-2">
                <p className="text-xs text-muted-foreground">
                  {t('admin.registrations.tenantSchemaName')}
                </p>
                <p className="font-mono text-xs font-medium" dir="ltr">
                  {req.tenantSchemaName}
                </p>
              </div>
            ) : null}
            {req.additionalNotes ? (
              <div className="sm:col-span-2">
                <p className="text-xs text-muted-foreground">
                  {t('admin.registrations.additionalNotes')}
                </p>
                <p className="mt-1 rounded-md border bg-muted/30 p-3 text-sm">
                  {req.additionalNotes}
                </p>
              </div>
            ) : null}
            {req.rejectionReason ? (
              <div className="sm:col-span-2">
                <p className="text-xs font-medium text-destructive">
                  {t('admin.registrations.rejectionReason')}
                </p>
                <p className="mt-1 rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
                  {req.rejectionReason}
                </p>
              </div>
            ) : null}
          </CardContent>
        </Card>

        <div className="space-y-6 lg:col-span-5">
          <Card className="surface-hairline">
            <CardHeader>
              <CardTitle className="text-base">{t('admin.registrations.selectedTitle')}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div>
                <p className="mb-2 text-xs font-medium text-muted-foreground uppercase">
                  {t('admin.registrations.productsCount', { count: req.products.length })}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {req.products.map((prod) => (
                    <Badge key={prod.id} variant="secondary">
                      {translateProductField(locale, prod.code, 'name', prod.name)}
                    </Badge>
                  ))}
                </div>
              </div>
              <div>
                <p className="mb-2 text-xs font-medium text-muted-foreground uppercase">
                  {t('admin.registrations.activitiesCount', { count: req.activities.length })}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {req.activities.map((act) => (
                    <Badge key={act.id} variant="outline">
                      {translateActivityField(locale, act.code, 'name', act.name)}
                    </Badge>
                  ))}
                </div>
              </div>
            </CardContent>
          </Card>

          <Card className="surface-hairline">
            <CardHeader>
              <CardTitle className="text-base">{t('admin.registrations.timelineTitle')}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {req.history.map((h) => (
                <div key={h.id} className="border-s-2 border-primary/40 ps-3 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-foreground">
                      {translateStatus(locale, h.toStatus)}
                    </span>
                    <span className="text-muted-foreground tabular-nums">
                      {formatDateTime(h.createdAt, undefined, locale)}
                    </span>
                  </div>
                  {h.note ? <p className="mt-1 text-muted-foreground">{h.note}</p> : null}
                  {h.changedByName ? (
                    <p className="mt-0.5 text-[11px] text-muted-foreground">
                      {t('admin.registrations.actorLabel', { name: h.changedByName })}
                    </p>
                  ) : null}
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Approve Modal */}
      <Dialog open={approveOpen} onOpenChange={setApproveOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('admin.registrations.approveModalTitle')}</DialogTitle>
            <DialogDescription>
              {t('admin.registrations.approveModalDesc', { company: req.companyName })}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2 text-start">
            <label htmlFor="deploy-mode" className="text-sm font-medium text-foreground">
              {t('admin.registrations.deployModeLabel')}
            </label>
            <select
              id="deploy-mode"
              className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
              value={deploymentMode}
              onChange={(e) => setDeploymentMode(e.target.value as DeploymentMode)}
            >
              <option value="dedicated_schema">
                {t('admin.registrations.deployDedicatedSchema')}
              </option>
              <option value="manual_pending">{t('admin.registrations.deployManual')}</option>
              <option value="shared_schema">{t('admin.registrations.deployShared')}</option>
              <option value="dedicated_db">{t('admin.registrations.deployDedicated')}</option>
            </select>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setApproveOpen(false)}>
              {t('common.actions.cancel')}
            </Button>
            <Button disabled={submitting} onClick={() => void handleApprove()}>
              {submitting
                ? t('admin.registrations.provisioning')
                : t('admin.registrations.confirmApproval')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Reject Modal */}
      <Dialog open={rejectOpen} onOpenChange={setRejectOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('admin.registrations.rejectModalTitle')}</DialogTitle>
            <DialogDescription>{t('admin.registrations.rejectModalDesc')}</DialogDescription>
          </DialogHeader>
          <div className="space-y-2 py-2 text-start">
            <label htmlFor="reject-reason" className="text-sm font-medium text-foreground">
              {t('admin.registrations.rejectReasonLabel')}{' '}
              <span className="text-destructive">*</span>
            </label>
            <Textarea
              id="reject-reason"
              rows={3}
              placeholder={t('admin.registrations.rejectReasonPlaceholder')}
              value={rejectionReason}
              onChange={(e) => setRejectionReason(e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRejectOpen(false)}>
              {t('common.actions.cancel')}
            </Button>
            <Button
              variant="destructive"
              disabled={submitting || rejectionReason.trim().length < 3}
              onClick={() => void handleReject()}
            >
              {submitting
                ? t('admin.registrations.rejecting')
                : t('admin.registrations.confirmRejection')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* One-time Provisioned Credentials Modal */}
      <Dialog
        open={Boolean(provisionedCredentials)}
        onOpenChange={(open) => {
          if (!open) setProvisionedCredentials(null)
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <KeyRound className="size-5 text-primary" aria-hidden="true" />
              {t('admin.registrations.credsModalTitle')}
            </DialogTitle>
            <DialogDescription>{t('admin.registrations.credsModalDesc')}</DialogDescription>
          </DialogHeader>
          {provisionedCredentials ? (
            <div className="space-y-3 py-2 text-start text-sm">
              <div className="grid grid-cols-2 gap-3 rounded-lg border bg-muted/40 p-3">
                <div>
                  <p className="text-xs text-muted-foreground">
                    {t('admin.registrations.tenantCode')}
                  </p>
                  <p className="font-mono font-semibold">{provisionedCredentials.tenantCode}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">
                    {t('admin.registrations.employeeNumber')}
                  </p>
                  <p className="font-mono font-semibold">{provisionedCredentials.employeeNumber}</p>
                </div>
                <div className="col-span-2">
                  <p className="text-xs text-muted-foreground">
                    {t('admin.registrations.tenantSchemaName')}
                  </p>
                  <p className="font-mono text-xs font-semibold" dir="ltr">
                    {provisionedCredentials.tenantSchemaName}
                  </p>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 rounded-lg border bg-background p-3">
                <div className="min-w-0">
                  <p className="text-xs text-muted-foreground">
                    {t('admin.registrations.loginEmail')}
                  </p>
                  <p className="truncate font-mono font-medium">{provisionedCredentials.email}</p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    void copyText(t('admin.registrations.loginEmail'), provisionedCredentials.email)
                  }
                >
                  <Copy className="me-1 size-3.5" aria-hidden="true" />
                  {t('common.actions.copy')}
                </Button>
              </div>

              <div className="flex items-center justify-between gap-2 rounded-lg border border-primary/40 bg-accent/30 p-3">
                <div className="min-w-0">
                  <p className="text-xs text-muted-foreground">
                    {t('admin.registrations.tempPassword')}
                  </p>
                  <p className="truncate font-mono font-semibold text-foreground">
                    {provisionedCredentials.temporaryPassword}
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    void copyText(
                      t('admin.registrations.tempPassword'),
                      provisionedCredentials.temporaryPassword,
                    )
                  }
                >
                  <Copy className="me-1 size-3.5" aria-hidden="true" />
                  {t('common.actions.copy')}
                </Button>
              </div>
            </div>
          ) : null}
          <DialogFooter>
            {provisionedCredentials ? (
              <Button
                type="button"
                variant="outline"
                onClick={() =>
                  void copyText(
                    t('admin.registrations.credsModalTitle'),
                    t('admin.registrations.copyAllCreds', {
                      tenantCode: provisionedCredentials.tenantCode,
                      tenantSchemaName: provisionedCredentials.tenantSchemaName,
                      employeeNumber: provisionedCredentials.employeeNumber,
                      email: provisionedCredentials.email,
                      password: provisionedCredentials.temporaryPassword,
                    }),
                  )
                }
              >
                <Copy className="me-1.5 size-4" aria-hidden="true" />
                {t('common.actions.copyAll')}
              </Button>
            ) : null}
            <Button type="button" onClick={() => setProvisionedCredentials(null)}>
              {t('common.actions.done')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
