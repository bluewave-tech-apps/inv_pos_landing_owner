import { zodResolver } from '@hookform/resolvers/zod'
import { createFileRoute, Link, redirect, useNavigate } from '@tanstack/react-router'
import { Loader2, LockKeyhole } from 'lucide-react'
import { useMemo } from 'react'
import { useForm } from 'react-hook-form'
import { toast } from 'sonner'
import { z } from 'zod'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { DEFAULT_LOCALE, translate, useI18n } from '@/i18n'
import { sanitizeInternalRedirectPath } from '@/lib/url-safety'
import { loginPlatformUser } from '@/server/functions/auth'

type LoginFormValues = {
  email: string
  password: string
}

export const Route = createFileRoute('/_auth/auth/login')({
  validateSearch: (search: Record<string, unknown>) => ({
    redirect: typeof search.redirect === 'string' ? search.redirect : undefined,
    reason: typeof search.reason === 'string' ? search.reason : undefined,
  }),
  beforeLoad: ({ context, search }) => {
    if (context.authSession) {
      const target = sanitizeInternalRedirectPath(search.redirect, '/admin', ['/admin'])
      throw redirect({ to: target as never })
    }
  },
  loader: ({ context }) => ({ locale: context.locale }),
  head: ({ loaderData }) => ({
    meta: [{ title: translate(loaderData?.locale ?? DEFAULT_LOCALE, 'auth.login.metaTitle') }],
  }),
  component: AuthLoginPage,
})

function AuthLoginPage() {
  const navigate = useNavigate()
  const search = Route.useSearch()
  const { locale, t } = useI18n()

  const loginFormSchema = useMemo(
    () =>
      z.object({
        email: z.string().trim().email(translate(locale, 'auth.login.emailInvalid')),
        password: z.string().min(6, translate(locale, 'auth.login.passwordMin')),
      }),
    [locale],
  )

  const form = useForm<LoginFormValues>({
    resolver: zodResolver(loginFormSchema),
    defaultValues: { email: '', password: '' },
  })

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      const result = await loginPlatformUser({ data: values })
      if (result.status === 'unauthorized') {
        await navigate({ to: '/unauthorized' })
        return
      }
      toast.success(t('auth.login.toastSuccess'))
      const target = sanitizeInternalRedirectPath(search.redirect, '/admin', ['/admin'])
      window.location.assign(target)
    } catch (err) {
      const message = err instanceof Error ? err.message : t('auth.login.toastError')
      toast.error(message)
    }
  })

  return (
    <Card className="surface-hairline text-start">
      <CardHeader className="space-y-2">
        <div className="flex size-10 items-center justify-center rounded-lg bg-accent text-primary">
          <LockKeyhole className="size-5" aria-hidden="true" />
        </div>
        <CardTitle className="text-xl">{t('auth.login.title')}</CardTitle>
        <CardDescription>{t('auth.login.subtitle')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {search.reason === 'expired' ? (
          <div className="rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-xs font-medium text-warning">
            {t('auth.login.sessionExpired')}
          </div>
        ) : null}

        <form onSubmit={onSubmit} noValidate className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="login-email" className="text-sm font-medium text-foreground">
              {t('auth.login.emailLabel')}
            </label>
            <Input
              id="login-email"
              type="email"
              dir="ltr"
              autoComplete="email"
              placeholder={t('auth.login.emailPlaceholder')}
              {...form.register('email')}
              aria-invalid={Boolean(form.formState.errors.email)}
            />
            {form.formState.errors.email ? (
              <p className="text-xs text-destructive">{form.formState.errors.email.message}</p>
            ) : null}
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label htmlFor="login-password" className="text-sm font-medium text-foreground">
                {t('auth.login.passwordLabel')}
              </label>
              <Link
                to="/auth/forgot-password"
                className="text-xs font-medium text-primary hover:underline"
              >
                {t('auth.login.forgotPassword')}
              </Link>
            </div>
            <Input
              id="login-password"
              type="password"
              dir="ltr"
              autoComplete="current-password"
              {...form.register('password')}
              aria-invalid={Boolean(form.formState.errors.password)}
            />
            {form.formState.errors.password ? (
              <p className="text-xs text-destructive">{form.formState.errors.password.message}</p>
            ) : null}
          </div>

          <Button type="submit" className="w-full" disabled={form.formState.isSubmitting}>
            {form.formState.isSubmitting ? (
              <>
                <Loader2 className="me-2 size-4 animate-spin" aria-hidden="true" />
                {t('auth.login.submitting')}
              </>
            ) : (
              t('auth.login.submit')
            )}
          </Button>
        </form>
      </CardContent>
    </Card>
  )
}
