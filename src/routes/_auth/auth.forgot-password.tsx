import { useState } from 'react'
import { zodResolver } from '@hookform/resolvers/zod'
import { createFileRoute, Link } from '@tanstack/react-router'
import { CheckCircle2, Loader2, Mail } from 'lucide-react'
import { useForm } from 'react-hook-form'
import { toast } from 'sonner'
import { z } from 'zod'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { requestPlatformPasswordReset } from '@/server/functions/auth'

const forgotSchema = z.object({
  email: z.string().trim().email('Please enter your staff email address.'),
})

export const Route = createFileRoute('/_auth/auth/forgot-password')({
  head: () => ({
    meta: [{ title: 'Forgot Password | BlueWave Tech Control Plane' }],
  }),
  component: ForgotPasswordPage,
})

function ForgotPasswordPage() {
  const [sent, setSent] = useState(false)
  const form = useForm<z.infer<typeof forgotSchema>>({
    resolver: zodResolver(forgotSchema),
    defaultValues: { email: '' },
  })

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      await requestPlatformPasswordReset({ data: values })
      setSent(true)
      toast.success('If an account exists, a password reset link has been sent.')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to request password reset.')
    }
  })

  return (
    <Card className="surface-hairline text-start">
      <CardHeader className="space-y-2">
        <div className="flex size-10 items-center justify-center rounded-lg bg-accent text-primary">
          <Mail className="size-5" aria-hidden="true" />
        </div>
        <CardTitle className="text-xl">Reset staff password</CardTitle>
        <CardDescription>
          Enter your BlueWave Tech staff email to receive a password reset link.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {sent ? (
          <div className="space-y-4">
            <div className="flex items-start gap-2.5 rounded-lg border bg-muted/40 p-3 text-sm text-foreground">
              <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" aria-hidden="true" />
              <span>Check your inbox for the reset link to choose a new password.</span>
            </div>
            <Button variant="outline" className="w-full" asChild>
              <Link to="/auth/login" search={{ redirect: undefined, reason: undefined }}>
                Back to Sign In
              </Link>
            </Button>
          </div>
        ) : (
          <form onSubmit={onSubmit} noValidate className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="forgot-email" className="text-sm font-medium text-foreground">
                Staff Email
              </label>
              <Input
                id="forgot-email"
                type="email"
                placeholder="admin@bluewavetech.io"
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
                  Sending link...
                </>
              ) : (
                'Send Reset Link'
              )}
            </Button>
            <div className="text-center">
              <Link
                to="/auth/login"
                search={{ redirect: undefined, reason: undefined }}
                className="text-xs font-medium text-muted-foreground hover:text-foreground"
              >
                Return to Sign In
              </Link>
            </div>
          </form>
        )}
      </CardContent>
    </Card>
  )
}
