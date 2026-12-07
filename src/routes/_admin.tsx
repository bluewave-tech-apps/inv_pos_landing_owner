import { createFileRoute, Outlet, redirect } from '@tanstack/react-router'
import { AdminShell } from '@/components/blocks/admin-shell'
import { getCurrentPlatformSession } from '@/server/functions/auth'

export const Route = createFileRoute('/_admin')({
  beforeLoad: async ({ location }) => {
    const result = await getCurrentPlatformSession()
    if (!result.authenticated) {
      if (result.reason === 'NOT_PLATFORM_STAFF') {
        throw redirect({ to: '/unauthorized' })
      }
      throw redirect({
        to: '/auth/login',
        search: {
          redirect: location.pathname,
          reason: undefined,
        },
      })
    }
    return { session: result.session }
  },
  component: AdminLayoutComponent,
})

function AdminLayoutComponent() {
  const { session } = Route.useRouteContext()
  return (
    <AdminShell session={session}>
      <Outlet />
    </AdminShell>
  )
}
