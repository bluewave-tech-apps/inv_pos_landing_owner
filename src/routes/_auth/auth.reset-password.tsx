import { zodResolver } from '@hookform/resolvers/zod'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { KeyRound, Loader2 } from 'lucide-react'
import { useForm } from 'react-hook-form'
import { toast } from 'sonner'
import { z } from 'zod'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { completePlatformPasswordReset } from '@/server/functions/auth'

const resetSchema = z
  .object({
    password: z.string().min(8, 'Password must be at least 8 characters.'),
    confirmPassword: z.string().min(8, 'Please confirm your new password.'),
  })
  .refine((val) => val.password === val.confirmPassword, {
    message: 'Passwords do not match.',
    path: ['confirmPassword'],
  })

export const Route = createFileRoute('/_auth/auth/reset-password')({
  head: () => ({
    meta: [{ title: 'Set New Password | BlueWave Tech Control Plane' }],
  }),
  component: ResetPasswordPage,
})

function ResetPasswordPage() {
  const navigate = useNavigate()
  const form = useForm<z.infer<typeof resetSchema>>({
    resolver: zodResolver(resetSchema),
    defaultValues: { password: '', confirmPassword: '' },
  })

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      await completePlatformPasswordReset({ data: { password: values.password } })
      toast.success('Password updated. Please sign in with your new credentials.')
      await navigate({
        to: '/auth/login',
        search: { redirect: undefined, reason: undefined },
      })
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to update password.')
    }
  })

  return (
    <Card className="surface-hairline text-start">
      <CardHeader className="space-y-2">
        <div className="flex size-10 items-center justify-center rounded-lg bg-accent text-primary">
          <KeyRound className="size-5" aria-hidden="true" />
        </div>
        <CardTitle className="text-xl">Choose a new password</CardTitle>
        <CardDescription>
          Update your BlueWave Tech staff password using a strong 8+ character passphrase.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} noValidate className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="new-password" className="text-sm font-medium text-foreground">
              New Password
            </label>
            <Input id="new-password" type="password" {...form.register('password')} />
            {form.formState.errors.password ? (
              <p className="text-xs text-destructive">{form.formState.errors.password.message}</p>
            ) : null}
          </div>
          <div className="space-y-1.5">
            <label htmlFor="confirm-password" className="text-sm font-medium text-foreground">
              Confirm Password
            </label>
            <Input id="confirm-password" type="password" {...form.register('confirmPassword')} />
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
                Saving...
              </>
            ) : (
              'Update Password'
            )}
          </Button>
          <div className="text-center">
            <Link
              to="/auth/login"
              search={{ redirect: undefined, reason: undefined }}
              className="text-xs font-medium text-muted-foreground hover:text-foreground"
            >
              Back to Sign In
            </Link>
          </div>
        </form>
      </CardContent>
    </Card>
  )
}
