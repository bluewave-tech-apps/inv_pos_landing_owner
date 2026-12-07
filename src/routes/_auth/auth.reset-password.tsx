import { zodResolver } from '@hookform/resolvers/zod'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { KeyRound, Loader2 } from 'lucide-react'
import { useMemo } from 'react'
import { useForm } from 'react-hook-form'
import { toast } from 'sonner'
import { z } from 'zod'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { DEFAULT_LOCALE, translate, useI18n } from '@/i18n'
import { completePlatformPasswordReset } from '@/server/functions/auth'

export const Route = createFileRoute('/_auth/auth/reset-password')({
  loader: ({ context }) => ({ locale: context.locale }),
  head: ({ loaderData }) => ({
    meta: [
      { title: translate(loaderData?.locale ?? DEFAULT_LOCALE, 'auth.resetPassword.metaTitle') },
    ],
  }),
  component: ResetPasswordPage,
})

function ResetPasswordPage() {
  const navigate = useNavigate()
  const { locale, t } = useI18n()

  const resetSchema = useMemo(
    () =>
      z
        .object({
          password: z.string().min(8, translate(locale, 'auth.resetPassword.passwordMin')),
          confirmPassword: z
            .string()
            .min(8, translate(locale, 'auth.resetPassword.confirmRequired')),
        })
        .refine((val) => val.password === val.confirmPassword, {
          message: translate(locale, 'auth.resetPassword.mismatch'),
          path: ['confirmPassword'],
        }),
    [locale],
  )

  const form = useForm<{ password: string; confirmPassword: string }>({
    resolver: zodResolver(resetSchema),
    defaultValues: { password: '', confirmPassword: '' },
  })

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      const result = await completePlatformPasswordReset({ data: { password: values.password } })
      toast.success(
        result.activated
          ? t('auth.resetPassword.toastActivated')
          : t('auth.resetPassword.toastSuccess'),
      )
      await navigate({
        to: '/auth/login',
        search: { redirect: undefined, reason: undefined },
      })
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('auth.resetPassword.toastError'))
    }
  })

  return (
    <Card className="surface-hairline text-start">
      <CardHeader className="space-y-2">
        <div className="flex size-10 items-center justify-center rounded-lg bg-accent text-primary">
          <KeyRound className="size-5" aria-hidden="true" />
        </div>
        <CardTitle className="text-xl">{t('auth.resetPassword.title')}</CardTitle>
        <CardDescription>{t('auth.resetPassword.subtitle')}</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} noValidate className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="new-password" className="text-sm font-medium text-foreground">
              {t('auth.resetPassword.newPasswordLabel')}
            </label>
            <Input id="new-password" type="password" dir="ltr" {...form.register('password')} />
            {form.formState.errors.password ? (
              <p className="text-xs text-destructive">{form.formState.errors.password.message}</p>
            ) : null}
          </div>
          <div className="space-y-1.5">
            <label htmlFor="confirm-password" className="text-sm font-medium text-foreground">
              {t('auth.resetPassword.confirmPasswordLabel')}
            </label>
            <Input
              id="confirm-password"
              type="password"
              dir="ltr"
              {...form.register('confirmPassword')}
            />
            {form.formState.errors.confirmPassword ? (
              <p className="text-xs text-destructive">
                {form.formState.errors.confirmPassword.message}
              </p>
            ) : null}
          </div>
          <Button type="submit" className="w-full" disabled={form.formState.isSubmitting}>
            {form.formState.isSubmitting ? (
              <>
                <Loader2 className="me-2 size-4 animate-spin" aria-hidden="true" />
                {t('auth.resetPassword.submitting')}
              </>
            ) : (
              t('auth.resetPassword.submit')
            )}
          </Button>
          <div className="text-center">
            <Link
              to="/auth/login"
              search={{ redirect: undefined, reason: undefined }}
              className="text-xs font-medium text-muted-foreground hover:text-foreground"
            >
              {t('auth.resetPassword.backToSignIn')}
            </Link>
          </div>
        </form>
      </CardContent>
    </Card>
  )
}
