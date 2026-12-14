import { createFileRoute, Outlet, redirect } from '@tanstack/react-router'
import { AdminShell } from '@/components/blocks/admin-shell'
import { getRequiredPermissionsForAdminPath, hasAnyPermission } from '@/lib/permissions'

export const Route = createFileRoute('/_admin')({
  beforeLoad: async ({ context, location }) => {
    if (!context.authSession) {
      if (context.authReason === 'NOT_PLATFORM_STAFF') {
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

    const requiredPerms = getRequiredPermissionsForAdminPath(location.pathname)
    if (requiredPerms && !hasAnyPermission(context.authSession.permissions, requiredPerms)) {
      throw redirect({ to: '/unauthorized' })
    }

    return { session: context.authSession }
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
