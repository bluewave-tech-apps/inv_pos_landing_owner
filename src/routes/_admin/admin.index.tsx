import { createFileRoute, Link } from '@tanstack/react-router'
import { ArrowRight, ShieldCheck } from 'lucide-react'
import { usePlatformSession } from '@/components/blocks/admin-shell'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'

export const Route = createFileRoute('/_admin/admin/')({
  head: () => ({
    meta: [{ title: 'Control Plane | BlueWave Tech' }],
  }),
  component: AdminIndexPage,
})

function AdminIndexPage() {
  const session = usePlatformSession()

  return (
    <div className="space-y-6 text-start">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">
            Welcome, {session.platformUser.fullName}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            BlueWave Tech internal SaaS control plane. Navigation and actions reflect your active
            role permissions.
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {session.platformUser.roles.map((r) => (
            <Badge key={r.id} variant="outline">
              <ShieldCheck className="me-1 size-3.5 text-primary" aria-hidden="true" />
              {r.name}
            </Badge>
          ))}
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {session.sidebarScreens.map((screen) => (
          <Card key={screen.id} className="surface-hairline">
            <CardHeader className="pb-2">
              <p className="text-xs font-medium text-muted-foreground uppercase">
                {screen.moduleName}
              </p>
              <CardTitle className="text-base">{screen.title}</CardTitle>
              <CardDescription className="font-mono text-xs">{screen.routePath}</CardDescription>
            </CardHeader>
            <CardContent>
              <Button variant="outline" size="sm" asChild>
                <Link to={screen.routePath as never}>
                  Open
                  <ArrowRight className="ms-1.5 size-3.5" aria-hidden="true" />
                </Link>
              </Button>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  )
}
