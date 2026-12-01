import { useState } from 'react'
import { zodResolver } from '@hookform/resolvers/zod'
import { createFileRoute, Link } from '@tanstack/react-router'
import { AlertCircle, Building2, CheckCircle2, Loader2, ShieldCheck, Sparkles } from 'lucide-react'
import { useForm } from 'react-hook-form'
import { toast } from 'sonner'
import { StatusBadge } from '@/components/blocks/status-badge'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import {
  EMPLOYEE_COUNT_RANGES,
  workspaceRegistrationSchema,
  type WorkspaceRegistrationInput,
} from '@/features/public/schemas'
import {
  getPublicRegistrationFormData,
  submitWorkspaceRegistration,
} from '@/server/functions/public-forms'

export const Route = createFileRoute('/_public/request-workspace')({
  validateSearch: (search: Record<string, unknown>) => ({
    product: typeof search.product === 'string' ? search.product : undefined,
    plan: typeof search.plan === 'string' ? search.plan : undefined,
  }),
  loader: () => getPublicRegistrationFormData(),
  head: () => ({
    meta: [
      { title: 'Request Workspace | BlueWave Tech' },
      {
        name: 'description',
        content:
          'Apply for a governed BlueWave Tech multi-product SaaS workspace with built-in shipping & delivery.',
      },
    ],
  }),
  component: RequestWorkspacePage,
})

function RequestWorkspacePage() {
  const catalog = Route.useLoaderData()
  const search = Route.useSearch()
  const [formStartedAt] = useState<number>(() => Date.now())
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [submitted, setSubmitted] = useState<{
    requestId: string
    requestCode: string
    status: string
  } | null>(null)

  const preselectedProduct = search.product
    ? catalog.products.find((p) => p.slug === search.product || p.code === search.product)
    : undefined

  const preselectedPlan = search.plan
    ? catalog.plans.find((pl) => pl.slug === search.plan || pl.code === search.plan)
    : undefined

  const form = useForm<WorkspaceRegistrationInput>({
    resolver: zodResolver(workspaceRegistrationSchema),
    defaultValues: {
      companyName: '',
      contactName: '',
      email: '',
      phone: '',
      countryId: catalog.countries[0]?.id ?? '',
      activityIds: [],
      productIds: preselectedProduct ? [preselectedProduct.id] : [],
      desiredPlanId: preselectedPlan?.id ?? '',
      employeeCountRange: '11-50',
      additionalNotes: search.plan && !preselectedPlan ? `Interested in plan: ${search.plan}` : '',
      honeypot: '',
      formStartedAt,
    },
  })

  const selectedActivities = form.watch('activityIds')
  const selectedProducts = form.watch('productIds')

  function toggleSelection(field: 'activityIds' | 'productIds', id: string) {
    const current = form.getValues(field)
    const exists = current.includes(id)
    const next = exists ? current.filter((item) => item !== id) : [...current, id]
    form.setValue(field, next, { shouldValidate: true, shouldDirty: true })
  }

  const onSubmit = form.handleSubmit(async (values) => {
    setSubmitError(null)
    try {
      const result = await submitWorkspaceRegistration({
        data: {
          ...values,
          desiredPlanId: values.desiredPlanId || null,
          employeeCountRange: values.employeeCountRange || null,
          formStartedAt,
        },
      })
      setSubmitted(result)
      toast.success(`Workspace request ${result.requestCode} submitted.`)
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Unable to submit workspace registration.'
      setSubmitError(message)
      toast.error(message)
    }
  })

  if (submitted) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16 sm:px-6 lg:px-8">
        <Card className="surface-hairline text-start">
          <CardHeader>
            <div className="flex items-center gap-3 text-success">
              <CheckCircle2 className="size-6" aria-hidden="true" />
              <div>
                <CardTitle className="text-2xl text-foreground">
                  Workspace Request Submitted
                </CardTitle>
                <CardDescription>
                  Your application is now queued for system administrator review.
                </CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="grid gap-4 rounded-xl border bg-muted/40 p-5 sm:grid-cols-2">
              <div>
                <p className="text-xs font-medium text-muted-foreground uppercase">Request Code</p>
                <p className="mt-1 font-mono text-lg font-semibold text-foreground tabular-nums">
                  {submitted.requestCode}
                </p>
              </div>
              <div>
                <p className="text-xs font-medium text-muted-foreground uppercase">Review Status</p>
                <div className="mt-1.5">
                  <StatusBadge status={submitted.status} />
                </div>
              </div>
            </div>
            <p className="text-sm leading-relaxed text-muted-foreground">
              Once a BlueWave Tech system administrator approves your request, your control-plane
              tenant workspace, primary owner profile, and onboarding steps are provisioned
              automatically.
            </p>
            <div className="flex flex-wrap gap-3">
              <Button asChild>
                <Link to="/">Return to Home</Link>
              </Button>
              <Button variant="outline" asChild>
                <Link to="/products" search={{ category: undefined }}>
                  Explore Products
                </Link>
              </Button>
              <Button variant="ghost" asChild>
                <Link to="/pricing">Compare Plans</Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6 sm:py-20 lg:px-8">
      <div className="grid gap-10 lg:grid-cols-12">
        <div className="space-y-6 text-start lg:col-span-4">
          <Badge variant="outline" className="border-primary/30 bg-accent text-accent-foreground">
            <Sparkles className="me-1.5 size-3.5" aria-hidden="true" />
            Guided Workspace Onboarding
          </Badge>
          <h1 className="text-3xl font-semibold tracking-tight text-foreground">
            Request your BlueWave Tech workspace
          </h1>
          <p className="text-sm leading-relaxed text-muted-foreground">
            Choose the vertical applications and business activities that fit your organization.
            Every approved workspace can leverage native Built-In Shipping &amp; Delivery metering.
          </p>

          <div className="surface-hairline space-y-4 rounded-xl bg-card p-5">
            <div className="flex items-start gap-3">
              <ShieldCheck className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden="true" />
              <div>
                <p className="text-sm font-semibold text-foreground">Governed Approval Workflow</p>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                  Applications enter our control-plane queue for verification by a BlueWave system
                  administrator prior to workspace provisioning.
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3 border-t pt-4">
              <Building2 className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden="true" />
              <div>
                <p className="text-sm font-semibold text-foreground">Multi-Product Ready</p>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                  Combine Inventory, POS, ERP, Clinic, Gym, Property, and Shipping under one
                  centralized account.
                </p>
              </div>
            </div>
          </div>
        </div>

        <div className="lg:col-span-8">
          <Card className="surface-hairline text-start">
            <CardHeader>
              <CardTitle className="text-xl">Organization &amp; Application Details</CardTitle>
              <CardDescription>
                Fields marked with <span className="text-destructive">*</span> are required.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={onSubmit} noValidate className="space-y-6">
                {submitError ? (
                  <div
                    role="alert"
                    className="flex items-start gap-2.5 rounded-lg border border-destructive/40 bg-destructive/10 p-3.5 text-sm text-destructive"
                  >
                    <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                    <span>{submitError}</span>
                  </div>
                ) : null}

                {/* Honeypot anti-spam field */}
                <div className="sr-only" aria-hidden="true">
                  <label htmlFor="reg-website-hp">Leave this field empty</label>
                  <input
                    id="reg-website-hp"
                    type="text"
                    tabIndex={-1}
                    autoComplete="off"
                    {...form.register('honeypot')}
                  />
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <label htmlFor="companyName" className="text-sm font-medium text-foreground">
                      Company / Organization Name <span className="text-destructive">*</span>
                    </label>
                    <Input
                      id="companyName"
                      placeholder="Apex Retail & Logistics LLC"
                      {...form.register('companyName')}
                      aria-invalid={Boolean(form.formState.errors.companyName)}
                    />
                    {form.formState.errors.companyName ? (
                      <p className="text-xs text-destructive">
                        {form.formState.errors.companyName.message}
                      </p>
                    ) : null}
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor="contactName" className="text-sm font-medium text-foreground">
                      Primary Contact Name <span className="text-destructive">*</span>
                    </label>
                    <Input
                      id="contactName"
                      placeholder="Sarah Connor"
                      {...form.register('contactName')}
                      aria-invalid={Boolean(form.formState.errors.contactName)}
                    />
                    {form.formState.errors.contactName ? (
                      <p className="text-xs text-destructive">
                        {form.formState.errors.contactName.message}
                      </p>
                    ) : null}
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <label htmlFor="reg-email" className="text-sm font-medium text-foreground">
                      Business Email <span className="text-destructive">*</span>
                    </label>
                    <Input
                      id="reg-email"
                      type="email"
                      placeholder="ops@apexlogistics.com"
                      {...form.register('email')}
                      aria-invalid={Boolean(form.formState.errors.email)}
                    />
                    {form.formState.errors.email ? (
                      <p className="text-xs text-destructive">
                        {form.formState.errors.email.message}
                      </p>
                    ) : null}
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor="reg-phone" className="text-sm font-medium text-foreground">
                      Phone Number <span className="text-destructive">*</span>
                    </label>
                    <Input
                      id="reg-phone"
                      type="tel"
                      placeholder="+1 555 234 5678"
                      {...form.register('phone')}
                      aria-invalid={Boolean(form.formState.errors.phone)}
                    />
                    {form.formState.errors.phone ? (
                      <p className="text-xs text-destructive">
                        {form.formState.errors.phone.message}
                      </p>
                    ) : null}
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-3">
                  <div className="space-y-1.5">
                    <label htmlFor="countryId" className="text-sm font-medium text-foreground">
                      Country <span className="text-destructive">*</span>
                    </label>
                    <select
                      id="countryId"
                      className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                      {...form.register('countryId')}
                    >
                      {catalog.countries.map((country) => (
                        <option key={country.id} value={country.id}>
                          {country.name} ({country.iso2})
                        </option>
                      ))}
                    </select>
                    {form.formState.errors.countryId ? (
                      <p className="text-xs text-destructive">
                        {form.formState.errors.countryId.message}
                      </p>
                    ) : null}
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="employeeCountRange"
                      className="text-sm font-medium text-foreground"
                    >
                      Team Size
                    </label>
                    <select
                      id="employeeCountRange"
                      className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                      {...form.register('employeeCountRange')}
                    >
                      {EMPLOYEE_COUNT_RANGES.map((range) => (
                        <option key={range} value={range}>
                          {range} employees
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor="desiredPlanId" className="text-sm font-medium text-foreground">
                      Preferred Plan
                    </label>
                    <select
                      id="desiredPlanId"
                      className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                      {...form.register('desiredPlanId')}
                    >
                      <option value="">Undecided / Recommend for me</option>
                      {catalog.plans.map((plan) => (
                        <option key={plan.id} value={plan.id}>
                          {plan.name}
                          {plan.trialDays > 0 ? ` (${plan.trialDays}-day trial)` : ''}
                        </option>
                      ))}
                    </select>
                    {form.formState.errors.desiredPlanId ? (
                      <p className="text-xs text-destructive">
                        {form.formState.errors.desiredPlanId.message}
                      </p>
                    ) : null}
                  </div>
                </div>

                {/* Multi-select Business Activities */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-medium text-foreground">
                      Business Activities <span className="text-destructive">*</span>
                    </span>
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {selectedActivities.length} selected
                    </span>
                  </div>
                  <div className="grid gap-2.5 sm:grid-cols-2">
                    {catalog.businessActivities.map((activity) => {
                      const checked = selectedActivities.includes(activity.id)
                      return (
                        <label
                          key={activity.id}
                          className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition-colors ${
                            checked
                              ? 'border-primary bg-accent/50'
                              : 'border-border hover:bg-muted/40'
                          }`}
                        >
                          <input
                            type="checkbox"
                            className="mt-1 size-4 accent-primary"
                            checked={checked}
                            onChange={() => toggleSelection('activityIds', activity.id)}
                          />
                          <div className="text-start">
                            <p className="text-sm font-medium text-foreground">{activity.name}</p>
                            {activity.description ? (
                              <p className="text-xs text-muted-foreground">
                                {activity.description}
                              </p>
                            ) : null}
                          </div>
                        </label>
                      )
                    })}
                  </div>
                  {form.formState.errors.activityIds ? (
                    <p className="text-xs text-destructive">
                      {form.formState.errors.activityIds.message}
                    </p>
                  ) : null}
                </div>

                {/* Multi-select BlueWave Products */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-medium text-foreground">
                      Requested Products <span className="text-destructive">*</span>
                    </span>
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {selectedProducts.length} selected
                    </span>
                  </div>
                  <div className="grid gap-2.5 sm:grid-cols-2">
                    {catalog.products.map((product) => {
                      const checked = selectedProducts.includes(product.id)
                      return (
                        <label
                          key={product.id}
                          className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition-colors ${
                            checked
                              ? 'border-primary bg-accent/50'
                              : 'border-border hover:bg-muted/40'
                          }`}
                        >
                          <input
                            type="checkbox"
                            className="mt-1 size-4 accent-primary"
                            checked={checked}
                            onChange={() => toggleSelection('productIds', product.id)}
                          />
                          <div className="flex-1 text-start">
                            <div className="flex items-center justify-between gap-2">
                              <p className="text-sm font-medium text-foreground">{product.name}</p>
                              <StatusBadge status={product.status} />
                            </div>
                            <p className="mt-0.5 text-xs text-muted-foreground">
                              {product.shortDescription}
                            </p>
                          </div>
                        </label>
                      )
                    })}
                  </div>
                  {form.formState.errors.productIds ? (
                    <p className="text-xs text-destructive">
                      {form.formState.errors.productIds.message}
                    </p>
                  ) : null}
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="additionalNotes" className="text-sm font-medium text-foreground">
                    Rollout &amp; Integration Notes
                  </label>
                  <Textarea
                    id="additionalNotes"
                    rows={3}
                    placeholder="Share branch count, preferred plan, carrier integrations, or migration timeline..."
                    {...form.register('additionalNotes')}
                  />
                </div>

                <div className="flex items-center justify-between gap-4 border-t pt-4">
                  <p className="text-xs text-muted-foreground">
                    Prefer to speak with sales first?{' '}
                    <Link
                      to="/contact"
                      search={{
                        type: 'sales',
                        topic: undefined,
                        category: undefined,
                        subject: undefined,
                      }}
                      className="font-medium text-primary hover:underline"
                    >
                      Contact our team
                    </Link>
                    .
                  </p>
                  <Button type="submit" size="lg" disabled={form.formState.isSubmitting}>
                    {form.formState.isSubmitting ? (
                      <>
                        <Loader2 className="me-2 size-4 animate-spin" aria-hidden="true" />
                        Submitting...
                      </>
                    ) : (
                      'Submit Workspace Request'
                    )}
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  )
}
