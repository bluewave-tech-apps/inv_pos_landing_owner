import { zodResolver } from '@hookform/resolvers/zod'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { Loader2, LockKeyhole } from 'lucide-react'
import { useForm } from 'react-hook-form'
import { toast } from 'sonner'
import { z } from 'zod'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { loginPlatformUser } from '@/server/functions/auth'

const loginFormSchema = z.object({
  email: z.string().trim().email('Enter a valid staff email address.'),
  password: z.string().min(6, 'Password must be at least 6 characters.'),
})

type LoginFormValues = z.infer<typeof loginFormSchema>

export const Route = createFileRoute('/_auth/auth/login')({
  validateSearch: (search: Record<string, unknown>) => ({
    redirect: typeof search.redirect === 'string' ? search.redirect : undefined,
    reason: typeof search.reason === 'string' ? search.reason : undefined,
  }),
  head: () => ({
    meta: [{ title: 'Staff Sign In | BlueWave Tech Control Plane' }],
  }),
  component: AuthLoginPage,
})

function AuthLoginPage() {
  const navigate = useNavigate()
  const search = Route.useSearch()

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
      toast.success('Signed in to BlueWave Control Plane.')
      const target =
        search.redirect && search.redirect.startsWith('/admin') ? search.redirect : '/admin'
      window.location.assign(target)
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Invalid credentials.'
      toast.error(message)
    }
  })

  return (
    <Card className="surface-hairline text-start">
      <CardHeader className="space-y-2">
        <div className="flex size-10 items-center justify-center rounded-lg bg-accent text-primary">
          <LockKeyhole className="size-5" aria-hidden="true" />
        </div>
        <CardTitle className="text-xl">Sign in to Control Plane</CardTitle>
        <CardDescription>
          Enter your BlueWave Tech staff credentials to access platform administration.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {search.reason === 'expired' ? (
          <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
            Your staff session expired. Please sign in again to continue.
          </div>
        ) : null}

        <form onSubmit={onSubmit} noValidate className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="login-email" className="text-sm font-medium text-foreground">
              Staff Email
            </label>
            <Input
              id="login-email"
              type="email"
              autoComplete="email"
              placeholder="admin@bluewavetech.io"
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
                Password
              </label>
              <Link
                to="/auth/forgot-password"
                className="text-xs font-medium text-primary hover:underline"
              >
                Forgot password?
              </Link>
            </div>
            <Input
              id="login-password"
              type="password"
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
                Signing in...
              </>
            ) : (
              'Sign In'
            )}
          </Button>
        </form>
      </CardContent>
    </Card>
  )
}
