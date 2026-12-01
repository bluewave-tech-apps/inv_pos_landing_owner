import { useState } from 'react'
import { zodResolver } from '@hookform/resolvers/zod'
import { AlertCircle, CheckCircle2, Loader2, Send } from 'lucide-react'
import { useForm } from 'react-hook-form'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import {
  INQUIRY_TYPES,
  INQUIRY_TYPE_LABELS,
  publicInquirySchema,
  type InquiryType,
  type PublicInquiryInput,
} from '@/features/public/schemas'
import { submitPublicInquiry } from '@/server/functions/public-forms'

export interface PublicInquiryFormProps {
  defaultType?: InquiryType
  defaultCategory?: InquiryType
  defaultSubject?: string
  compact?: boolean
}

export function PublicInquiryForm({
  defaultType,
  defaultCategory = 'general',
  defaultSubject = '',
  compact = false,
}: PublicInquiryFormProps) {
  const initialType = defaultType ?? defaultCategory
  const [formStartedAt, setFormStartedAt] = useState<number>(() => Date.now())
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [submittedResult, setSubmittedResult] = useState<{
    inquiryId: string
    inquiryCode: string
  } | null>(null)

  const form = useForm<PublicInquiryInput>({
    resolver: zodResolver(publicInquirySchema),
    defaultValues: {
      inquiryType: initialType,
      fullName: '',
      email: '',
      phone: '',
      companyName: '',
      subject: defaultSubject,
      message: '',
      honeypot: '',
      formStartedAt,
    },
  })

  const onSubmit = form.handleSubmit(async (values) => {
    setSubmitError(null)
    try {
      const result = await submitPublicInquiry({
        data: {
          ...values,
          formStartedAt,
        },
      })
      setSubmittedResult({
        inquiryId: result.inquiryId,
        inquiryCode: result.inquiryCode,
      })
      toast.success(`Inquiry ${result.inquiryCode} received.`)
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to send your inquiry right now.'
      setSubmitError(message)
      toast.error(message)
    }
  })

  if (submittedResult) {
    return (
      <Card className="surface-hairline text-start">
        <CardHeader>
          <div className="flex items-center gap-2.5 text-success">
            <CheckCircle2 className="size-5" aria-hidden="true" />
            <CardTitle className="text-lg text-foreground">Inquiry Received</CardTitle>
          </div>
          <CardDescription>
            Our solutions &amp; sales team has logged your inquiry for prompt triage.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="rounded-lg border bg-muted/40 p-4">
            <p className="text-xs font-medium text-muted-foreground uppercase">Reference Code</p>
            <p className="mt-1 font-mono text-base font-semibold text-foreground tabular-nums">
              {submittedResult.inquiryCode}
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              const nextStartedAt = Date.now()
              setFormStartedAt(nextStartedAt)
              setSubmitError(null)
              setSubmittedResult(null)
              form.reset({
                inquiryType: initialType,
                fullName: '',
                email: '',
                phone: '',
                companyName: '',
                subject: '',
                message: '',
                honeypot: '',
                formStartedAt: nextStartedAt,
              })
            }}
          >
            Send another inquiry
          </Button>
        </CardContent>
      </Card>
    )
  }

  return (
    <Card className="surface-hairline text-start">
      {!compact ? (
        <CardHeader>
          <CardTitle className="text-xl">Send a categorized inquiry</CardTitle>
          <CardDescription>
            Route your question directly to our sales, product, pricing, demo, partnership, or
            technical specialists.
          </CardDescription>
        </CardHeader>
      ) : null}
      <CardContent className={compact ? 'pt-6' : undefined}>
        <form onSubmit={onSubmit} noValidate className="space-y-4">
          {submitError ? (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive"
            >
              <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <span>{submitError}</span>
            </div>
          ) : null}

          {/* Honeypot anti-spam field */}
          <div className="sr-only" aria-hidden="true">
            <label htmlFor="inq-website-hp">Leave this field empty</label>
            <input
              id="inq-website-hp"
              type="text"
              tabIndex={-1}
              autoComplete="off"
              {...form.register('honeypot')}
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label htmlFor="inquiryType" className="text-sm font-medium text-foreground">
                Inquiry Category <span className="text-destructive">*</span>
              </label>
              <select
                id="inquiryType"
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                {...form.register('inquiryType')}
              >
                {INQUIRY_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {INQUIRY_TYPE_LABELS[type]}
                  </option>
                ))}
              </select>
              {form.formState.errors.inquiryType ? (
                <p className="text-xs text-destructive">
                  {form.formState.errors.inquiryType.message}
                </p>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <label htmlFor="fullName" className="text-sm font-medium text-foreground">
                Full Name <span className="text-destructive">*</span>
              </label>
              <Input
                id="fullName"
                placeholder="Alex Rivera"
                {...form.register('fullName')}
                aria-invalid={Boolean(form.formState.errors.fullName)}
              />
              {form.formState.errors.fullName ? (
                <p className="text-xs text-destructive">{form.formState.errors.fullName.message}</p>
              ) : null}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label htmlFor="inq-email" className="text-sm font-medium text-foreground">
                Work Email <span className="text-destructive">*</span>
              </label>
              <Input
                id="inq-email"
                type="email"
                placeholder="alex@company.com"
                {...form.register('email')}
                aria-invalid={Boolean(form.formState.errors.email)}
              />
              {form.formState.errors.email ? (
                <p className="text-xs text-destructive">{form.formState.errors.email.message}</p>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <label htmlFor="inq-phone" className="text-sm font-medium text-foreground">
                Phone Number
              </label>
              <Input
                id="inq-phone"
                type="tel"
                placeholder="+1 555 010 2030"
                {...form.register('phone')}
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label htmlFor="inq-company" className="text-sm font-medium text-foreground">
                Company / Organization
              </label>
              <Input
                id="inq-company"
                placeholder="Northstar Retail Group"
                {...form.register('companyName')}
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="inq-subject" className="text-sm font-medium text-foreground">
                Subject <span className="text-destructive">*</span>
              </label>
              <Input
                id="inq-subject"
                placeholder="Multi-branch POS & built-in shipping demo"
                {...form.register('subject')}
                aria-invalid={Boolean(form.formState.errors.subject)}
              />
              {form.formState.errors.subject ? (
                <p className="text-xs text-destructive">{form.formState.errors.subject.message}</p>
              ) : null}
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="inq-message" className="text-sm font-medium text-foreground">
              Message <span className="text-destructive">*</span>
            </label>
            <Textarea
              id="inq-message"
              rows={compact ? 3 : 4}
              placeholder="Tell us about your branches, shipping volume, or technical questions..."
              {...form.register('message')}
              aria-invalid={Boolean(form.formState.errors.message)}
            />
            {form.formState.errors.message ? (
              <p className="text-xs text-destructive">{form.formState.errors.message.message}</p>
            ) : null}
          </div>

          <div className="flex items-center justify-end pt-2">
            <Button type="submit" disabled={form.formState.isSubmitting}>
              {form.formState.isSubmitting ? (
                <>
                  <Loader2 className="me-2 size-4 animate-spin" aria-hidden="true" />
                  Sending...
                </>
              ) : (
                <>
                  <Send className="me-2 size-4" aria-hidden="true" />
                  Submit Inquiry
                </>
              )}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  )
}

export const InquiryForm = PublicInquiryForm
