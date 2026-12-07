import { zodResolver } from '@hookform/resolvers/zod'
import { AlertCircle, CheckCircle2, Loader2, Send } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useForm } from 'react-hook-form'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import {
  createPublicInquirySchema,
  INQUIRY_TYPES,
  type InquiryType,
  type PublicInquiryInput,
} from '@/features/public/schemas'
import { translateInquiryType, useI18n } from '@/i18n'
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
  const { locale, t } = useI18n()
  const initialType = defaultType ?? defaultCategory
  const [formStartedAt, setFormStartedAt] = useState<number>(() => Date.now())
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [submittedResult, setSubmittedResult] = useState<{
    inquiryId: string
    inquiryCode: string
  } | null>(null)

  const schema = useMemo(() => createPublicInquirySchema(locale), [locale])

  const form = useForm<PublicInquiryInput>({
    resolver: zodResolver(schema),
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
      toast.success(t('public.inquiryForm.toastReceived', { code: result.inquiryCode }))
    } catch (err) {
      const message = err instanceof Error ? err.message : t('public.inquiryForm.toastFailed')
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
            <CardTitle className="text-lg text-foreground">
              {t('public.inquiryForm.receivedTitle')}
            </CardTitle>
          </div>
          <CardDescription>{t('public.inquiryForm.receivedSubtitle')}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="rounded-lg border bg-muted/40 p-4">
            <p className="text-xs font-medium text-muted-foreground uppercase">
              {t('public.inquiryForm.referenceCodeLabel')}
            </p>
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
            {t('public.inquiryForm.sendAnother')}
          </Button>
        </CardContent>
      </Card>
    )
  }

  return (
    <Card className="surface-hairline text-start">
      {!compact ? (
        <CardHeader>
          <CardTitle className="text-xl">{t('public.inquiryForm.cardTitle')}</CardTitle>
          <CardDescription>{t('public.inquiryForm.cardSubtitle')}</CardDescription>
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
            <label htmlFor="inq-website-hp">{t('public.inquiryForm.honeypotLabel')}</label>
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
                {t('public.inquiryForm.categoryLabel')} <span className="text-destructive">*</span>
              </label>
              <select
                id="inquiryType"
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                {...form.register('inquiryType')}
              >
                {INQUIRY_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {translateInquiryType(locale, type)}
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
                {t('public.inquiryForm.fullNameLabel')} <span className="text-destructive">*</span>
              </label>
              <Input
                id="fullName"
                placeholder={t('public.inquiryForm.fullNamePlaceholder')}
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
                {t('public.inquiryForm.workEmailLabel')} <span className="text-destructive">*</span>
              </label>
              <Input
                id="inq-email"
                type="email"
                dir="ltr"
                placeholder={t('public.inquiryForm.workEmailPlaceholder')}
                {...form.register('email')}
                aria-invalid={Boolean(form.formState.errors.email)}
              />
              {form.formState.errors.email ? (
                <p className="text-xs text-destructive">{form.formState.errors.email.message}</p>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <label htmlFor="inq-phone" className="text-sm font-medium text-foreground">
                {t('public.inquiryForm.phoneLabel')}
              </label>
              <Input
                id="inq-phone"
                type="tel"
                dir="ltr"
                placeholder={t('public.inquiryForm.phonePlaceholder')}
                {...form.register('phone')}
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label htmlFor="inq-company" className="text-sm font-medium text-foreground">
                {t('public.inquiryForm.companyLabel')}
              </label>
              <Input
                id="inq-company"
                placeholder={t('public.inquiryForm.companyPlaceholder')}
                {...form.register('companyName')}
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="inq-subject" className="text-sm font-medium text-foreground">
                {t('public.inquiryForm.subjectLabel')} <span className="text-destructive">*</span>
              </label>
              <Input
                id="inq-subject"
                placeholder={t('public.inquiryForm.subjectPlaceholder')}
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
              {t('public.inquiryForm.messageLabel')} <span className="text-destructive">*</span>
            </label>
            <Textarea
              id="inq-message"
              rows={compact ? 3 : 4}
              placeholder={t('public.inquiryForm.messagePlaceholder')}
              {...form.register('message')}
              aria-invalid={Boolean(form.formState.errors.message)}
            />
            {form.formState.errors.message ? (
              <p className="text-xs text-destructive">{form.formState.errors.message.message}</p>
            ) : null}
          </div>

          <div className="flex items-center justify-end pt-2">
            <Button type="submit" pill disabled={form.formState.isSubmitting}>
              {form.formState.isSubmitting ? (
                <>
                  <Loader2 className="me-2 size-4 animate-spin" aria-hidden="true" />
                  {t('public.inquiryForm.sending')}
                </>
              ) : (
                <>
                  <Send className="me-2 size-4 rtl:-scale-x-100" aria-hidden="true" />
                  {t('public.inquiryForm.submit')}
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
