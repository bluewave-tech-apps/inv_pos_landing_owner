import { useState } from 'react'
import { createFileRoute, Link, useRouter } from '@tanstack/react-router'
import { ArrowLeft, CheckCircle2, Clock, Copy, KeyRound, ShieldAlert, XCircle } from 'lucide-react'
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
  loader: ({ params }) => getRegistrationDetail({ data: params.requestId }),
  head: ({ loaderData }) => ({
    meta: [
      {
        title: `${loaderData?.requestCode ?? 'Registration'} | BlueWave Control Plane`,
      },
    ],
  }),
  component: RegistrationDetailPage,
})

function RegistrationDetailPage() {
  const req = Route.useLoaderData()
  const router = useRouter()
  const canApprove = useStaffPermission(PERMISSIONS.REGISTRATIONS_APPROVE)
  const canReject = useStaffPermission(PERMISSIONS.REGISTRATIONS_REJECT)

  const [approveOpen, setApproveOpen] = useState(false)
  const [rejectOpen, setRejectOpen] = useState(false)
  const [deploymentMode, setDeploymentMode] = useState<DeploymentMode>('manual_pending')
  const [rejectionReason, setRejectionReason] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [provisionedCredentials, setProvisionedCredentials] = useState<{
    tenantCode: string
    employeeNumber: string
    email: string
    temporaryPassword: string
  } | null>(null)

  const isActionable = req.status === 'pending' || req.status === 'under_review'

  async function handleUnderReview() {
    setSubmitting(true)
    try {
      await markRegistrationUnderReview({ data: { requestId: req.id } })
      toast.success('Marked registration request under review.')
      await router.invalidate()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to mark under review.')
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
          ? `Already approved — tenant ${result.tenantCode}.`
          : `Approved and provisioned tenant ${result.tenantCode}.`,
      )
      setApproveOpen(false)
      if (result.provisioning?.temporaryPassword) {
        setProvisionedCredentials({
          tenantCode: result.tenantCode,
          employeeNumber: result.provisioning.employeeNumber,
          email: result.provisioning.email,
          temporaryPassword: result.provisioning.temporaryPassword,
        })
      }
      await router.invalidate()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Approval failed.')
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
      toast.success('Registration request rejected.')
      setRejectOpen(false)
      setRejectionReason('')
      await router.invalidate()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Rejection failed.')
    } finally {
      setSubmitting(false)
    }
  }

  async function copyText(label: string, value: string) {
    try {
      await navigator.clipboard.writeText(value)
      toast.success(`${label} copied to clipboard.`)
    } catch {
      toast.error(`Unable to copy ${label.toLowerCase()}.`)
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
            <ArrowLeft className="me-1 size-3.5" aria-hidden="true" />
            Back to Registration Queue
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
                Open Provisioned Tenant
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
              Mark Under Review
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
              Reject
            </Button>
          ) : null}
          {isActionable && canApprove ? (
            <Button disabled={submitting} onClick={() => setApproveOpen(true)}>
              <CheckCircle2 className="me-1.5 size-4" aria-hidden="true" />
              Approve &amp; Provision Tenant
            </Button>
          ) : null}
        </div>
      </div>

      {isActionable && !canApprove ? (
        <div className="flex items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-800 dark:text-amber-300">
          <ShieldAlert className="size-4 shrink-0" aria-hidden="true" />
          <span>
            Read-only view: approving or rejecting tenant registration requests is restricted to{' '}
            <code>sys_admin</code> or <code>app_owner</code>.
          </span>
        </div>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-12">
        <Card className="surface-hairline lg:col-span-7">
          <CardHeader>
            <CardTitle className="text-base">Applicant &amp; Workspace Details</CardTitle>
            <CardDescription>Submitted {formatDateTime(req.createdAt)}</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 text-sm sm:grid-cols-2">
            <div>
              <p className="text-xs text-muted-foreground">First Name</p>
              <p className="font-medium">{req.firstName}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Last Name</p>
              <p className="font-medium">{req.lastName}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Email</p>
              <p className="font-medium">{req.email}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Phone</p>
              <p className="font-medium">{req.phone}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Country</p>
              <p className="font-medium">
                {req.country ? `${req.country.name} (${req.country.iso2})` : '—'}
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Team Size</p>
              <p className="font-medium">{req.employeeCountRange ?? 'Not specified'}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Preferred Plan</p>
              <p className="font-medium">
                {req.desiredPlan ? req.desiredPlan.name : 'Undecided / Recommend'}
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Source IP</p>
              <p className="font-mono text-xs">{req.sourceIp ?? '—'}</p>
            </div>
            {req.additionalNotes ? (
              <div className="sm:col-span-2">
                <p className="text-xs text-muted-foreground">Additional Notes</p>
                <p className="mt-1 rounded-md border bg-muted/30 p-3 text-sm">
                  {req.additionalNotes}
                </p>
              </div>
            ) : null}
            {req.rejectionReason ? (
              <div className="sm:col-span-2">
                <p className="text-xs font-medium text-destructive">Rejection Reason</p>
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
              <CardTitle className="text-base">Selected Products &amp; Activities</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div>
                <p className="mb-2 text-xs font-medium text-muted-foreground uppercase">
                  Products ({req.products.length})
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {req.products.map((prod) => (
                    <Badge key={prod.id} variant="secondary">
                      {prod.name}
                    </Badge>
                  ))}
                </div>
              </div>
              <div>
                <p className="mb-2 text-xs font-medium text-muted-foreground uppercase">
                  Business Activities ({req.activities.length})
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {req.activities.map((act) => (
                    <Badge key={act.id} variant="outline">
                      {act.name}
                    </Badge>
                  ))}
                </div>
              </div>
            </CardContent>
          </Card>

          <Card className="surface-hairline">
            <CardHeader>
              <CardTitle className="text-base">Review Timeline</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {req.history.map((h) => (
                <div key={h.id} className="border-s-2 border-primary/40 ps-3 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-foreground uppercase">{h.toStatus}</span>
                    <span className="text-muted-foreground tabular-nums">
                      {formatDateTime(h.createdAt)}
                    </span>
                  </div>
                  {h.note ? <p className="mt-1 text-muted-foreground">{h.note}</p> : null}
                  {h.changedByName ? (
                    <p className="mt-0.5 text-[11px] text-muted-foreground">
                      Actor: {h.changedByName}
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
            <DialogTitle>Approve &amp; Provision Tenant</DialogTitle>
            <DialogDescription>
              Transactional approval provisions the control-plane tenant, Supabase Auth owner
              account, operational company &amp; HQ branch, employee profile, and{' '}
              <code>super_admin</code> role assignment for {req.companyName}.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2 text-start">
            <label htmlFor="deploy-mode" className="text-sm font-medium text-foreground">
              Deployment Mode
            </label>
            <select
              id="deploy-mode"
              className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
              value={deploymentMode}
              onChange={(e) => setDeploymentMode(e.target.value as DeploymentMode)}
            >
              <option value="manual_pending">manual_pending (Async / Guided Onboarding)</option>
              <option value="shared_schema">shared_schema (Shared Operational Environment)</option>
              <option value="dedicated_db">dedicated_db (Dedicated Tenant Database)</option>
            </select>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setApproveOpen(false)}>
              Cancel
            </Button>
            <Button disabled={submitting} onClick={() => void handleApprove()}>
              {submitting ? 'Provisioning...' : 'Confirm Approval'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Reject Modal */}
      <Dialog open={rejectOpen} onOpenChange={setRejectOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reject Registration Request</DialogTitle>
            <DialogDescription>
              A clear rejection reason is mandatory and recorded in the immutable audit trail.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2 py-2 text-start">
            <label htmlFor="reject-reason" className="text-sm font-medium text-foreground">
              Rejection Reason <span className="text-destructive">*</span>
            </label>
            <Textarea
              id="reject-reason"
              rows={3}
              placeholder="Explain why this workspace application cannot be approved..."
              value={rejectionReason}
              onChange={(e) => setRejectionReason(e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRejectOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={submitting || rejectionReason.trim().length < 3}
              onClick={() => void handleReject()}
            >
              {submitting ? 'Rejecting...' : 'Confirm Rejection'}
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
              Workspace Owner Credentials Provisioned
            </DialogTitle>
            <DialogDescription>
              Share these one-time credentials securely with the tenant owner. The temporary
              password is not stored in plaintext and cannot be retrieved again after closing this
              dialog.
            </DialogDescription>
          </DialogHeader>
          {provisionedCredentials ? (
            <div className="space-y-3 py-2 text-start text-sm">
              <div className="grid grid-cols-2 gap-3 rounded-lg border bg-muted/40 p-3">
                <div>
                  <p className="text-xs text-muted-foreground">Tenant Code</p>
                  <p className="font-mono font-semibold">{provisionedCredentials.tenantCode}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Employee Number</p>
                  <p className="font-mono font-semibold">{provisionedCredentials.employeeNumber}</p>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 rounded-lg border bg-background p-3">
                <div className="min-w-0">
                  <p className="text-xs text-muted-foreground">Login Email</p>
                  <p className="truncate font-mono font-medium">{provisionedCredentials.email}</p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => void copyText('Email', provisionedCredentials.email)}
                >
                  <Copy className="me-1 size-3.5" aria-hidden="true" />
                  Copy
                </Button>
              </div>

              <div className="flex items-center justify-between gap-2 rounded-lg border border-primary/40 bg-accent/30 p-3">
                <div className="min-w-0">
                  <p className="text-xs text-muted-foreground">One-Time Temporary Password</p>
                  <p className="truncate font-mono font-semibold text-foreground">
                    {provisionedCredentials.temporaryPassword}
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    void copyText('Temporary password', provisionedCredentials.temporaryPassword)
                  }
                >
                  <Copy className="me-1 size-3.5" aria-hidden="true" />
                  Copy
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
                    'Credentials',
                    `Tenant: ${provisionedCredentials.tenantCode}\nEmployee: ${provisionedCredentials.employeeNumber}\nEmail: ${provisionedCredentials.email}\nTemporary Password: ${provisionedCredentials.temporaryPassword}`,
                  )
                }
              >
                <Copy className="me-1.5 size-4" aria-hidden="true" />
                Copy All
              </Button>
            ) : null}
            <Button type="button" onClick={() => setProvisionedCredentials(null)}>
              Done
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
