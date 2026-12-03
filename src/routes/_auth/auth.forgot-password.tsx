import { useMemo, useState } from 'react'
import { zodResolver } from '@hookform/resolvers/zod'
import { createFileRoute, Link } from '@tanstack/react-router'
import { CheckCircle2, Loader2, Mail } from 'lucide-react'
import { useForm } from 'react-hook-form'
import { toast } from 'sonner'
import { z } from 'zod'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { DEFAULT_LOCALE, translate, useI18n } from '@/i18n'
import { requestPlatformPasswordReset } from '@/server/functions/auth'

export const Route = createFileRoute('/_auth/auth/forgot-password')({
  loader: ({ context }) => ({ locale: context.locale }),
  head: ({ loaderData }) => ({
    meta: [
      { title: translate(loaderData?.locale ?? DEFAULT_LOCALE, 'auth.forgotPassword.metaTitle') },
    ],
  }),
  component: ForgotPasswordPage,
})

function ForgotPasswordPage() {
  const { locale, t } = useI18n()
  const [sent, setSent] = useState(false)

  const forgotSchema = useMemo(
    () =>
      z.object({
        email: z.string().trim().email(translate(locale, 'auth.forgotPassword.emailInvalid')),
      }),
    [locale],
  )

  const form = useForm<{ email: string }>({
    resolver: zodResolver(forgotSchema),
    defaultValues: { email: '' },
  })

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      await requestPlatformPasswordReset({ data: values })
      setSent(true)
      toast.success(t('auth.forgotPassword.toastSent'))
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('auth.forgotPassword.toastError'))
    }
  })

  return (
    <Card className="surface-hairline text-start">
      <CardHeader className="space-y-2">
        <div className="flex size-10 items-center justify-center rounded-lg bg-accent text-primary">
          <Mail className="size-5" aria-hidden="true" />
        </div>
        <CardTitle className="text-xl">{t('auth.forgotPassword.title')}</CardTitle>
        <CardDescription>{t('auth.forgotPassword.subtitle')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {sent ? (
          <div className="space-y-4">
            <div className="flex items-start gap-2.5 rounded-lg border bg-muted/40 p-3 text-sm text-foreground">
              <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" aria-hidden="true" />
              <span>{t('auth.forgotPassword.sentNotice')}</span>
            </div>
            <Button variant="outline" className="w-full" asChild>
              <Link to="/auth/login" search={{ redirect: undefined, reason: undefined }}>
                {t('auth.forgotPassword.backToSignIn')}
              </Link>
            </Button>
          </div>
        ) : (
          <form onSubmit={onSubmit} noValidate className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="forgot-email" className="text-sm font-medium text-foreground">
                {t('auth.forgotPassword.emailLabel')}
              </label>
              <Input
                id="forgot-email"
                type="email"
                dir="ltr"
                placeholder={t('auth.forgotPassword.emailPlaceholder')}
                {...form.register('email')}
              />
              {form.formState.errors.email ? (
                <p className="text-xs text-destructive">{form.formState.errors.email.message}</p>
              ) : null}
            </div>
            <Button type="submit" className="w-full" disabled={form.formState.isSubmitting}>
              {form.formState.isSubmitting ? (
                <>
                  <Loader2 className="me-2 size-4 animate-spin" aria-hidden="true" />
                  {t('auth.forgotPassword.submitting')}
                </>
              ) : (
                t('auth.forgotPassword.submit')
              )}
            </Button>
            <div className="text-center">
              <Link
                to="/auth/login"
                search={{ redirect: undefined, reason: undefined }}
                className="text-xs font-medium text-muted-foreground hover:text-foreground"
              >
                {t('auth.forgotPassword.returnToSignIn')}
              </Link>
            </div>
          </form>
        )}
      </CardContent>
    </Card>
  )
}
