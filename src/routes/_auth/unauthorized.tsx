import { createFileRoute, Link } from '@tanstack/react-router'
import { ShieldAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { logoutPlatformUser } from '@/server/functions/auth'

export const Route = createFileRoute('/_auth/unauthorized')({
  head: () => ({
    meta: [{ title: 'Unauthorized | BlueWave Tech Control Plane' }],
  }),
  component: UnauthorizedPage,
})

function UnauthorizedPage() {
  async function handleSignOut() {
    await logoutPlatformUser().catch(() => {})
    window.location.assign('/')
  }

  return (
    <Card className="surface-hairline text-start">
      <CardHeader className="space-y-2">
        <div className="flex size-10 items-center justify-center rounded-lg bg-destructive/10 text-destructive">
          <ShieldAlert className="size-5" aria-hidden="true" />
        </div>
        <CardTitle className="text-xl">Control Plane Access Denied</CardTitle>
        <CardDescription>
          Your account is not an active member of BlueWave Tech internal platform staff.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm leading-relaxed text-muted-foreground">
          External tenant workspace users and deactivated staff profiles are strictly isolated from
          internal SaaS control-plane routes. If you believe this is an error, contact a BlueWave
          System Administrator.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" asChild>
            <Link to="/">Return to Website</Link>
          </Button>
          <Button type="button" onClick={() => void handleSignOut()}>
            Sign Out
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}
