import { createFileRoute, Link } from '@tanstack/react-router'
import { MailCheck } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'

export const Route = createFileRoute('/_auth/auth/verify-email')({
  head: () => ({
    meta: [{ title: 'Verify Email | BlueWave Tech Control Plane' }],
  }),
  component: VerifyEmailPage,
})

function VerifyEmailPage() {
  return (
    <Card className="surface-hairline text-start">
      <CardHeader className="space-y-2">
        <div className="flex size-10 items-center justify-center rounded-lg bg-accent text-primary">
          <MailCheck className="size-5" aria-hidden="true" />
        </div>
        <CardTitle className="text-xl">Verify your staff email</CardTitle>
        <CardDescription>
          Confirm your BlueWave Tech invitation or email verification link before signing in.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm leading-relaxed text-muted-foreground">
          Once you click the verification link in your email, your staff profile can access the
          Control Plane according to your assigned role permissions.
        </p>
        <Button className="w-full" asChild>
          <Link to="/auth/login" search={{ redirect: undefined, reason: undefined }}>
            Continue to Sign In
          </Link>
        </Button>
      </CardContent>
    </Card>
  )
}
