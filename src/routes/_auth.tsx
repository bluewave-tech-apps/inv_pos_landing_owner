import { Outlet, createFileRoute, Link } from '@tanstack/react-router'
import { Layers, ShieldCheck } from 'lucide-react'

export const Route = createFileRoute('/_auth')({
  component: AuthLayoutComponent,
})

function AuthLayoutComponent() {
  return (
    <div className="flex min-h-screen flex-col justify-between bg-muted/30 px-4 py-8 sm:px-6">
      <div className="mx-auto flex w-full max-w-md items-center justify-between">
        <Link
          to="/"
          className="flex items-center gap-2 text-sm font-semibold tracking-tight text-foreground"
        >
          <span className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-xs">
            <Layers className="size-4" aria-hidden="true" />
          </span>
          <span>BlueWave Tech</span>
        </Link>
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
          <ShieldCheck className="size-3.5 text-primary" aria-hidden="true" />
          Internal Control Plane
        </span>
      </div>

      <main className="mx-auto my-8 w-full max-w-md">
        <Outlet />
      </main>

      <footer className="mx-auto w-full max-w-md text-center text-xs text-muted-foreground">
        Restricted to authorized BlueWave Tech staff accounts. Tenant workspace users are
        excluded from internal administration routes.
      </footer>
    </div>
  )
}
