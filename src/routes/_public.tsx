import { Outlet, createFileRoute } from '@tanstack/react-router'
import { PublicShell } from '@/components/blocks/public-shell'
import { getPublicServicesAndAbout } from '@/server/functions/public'

export const Route = createFileRoute('/_public')({
  loader: () => getPublicServicesAndAbout(),
  component: PublicLayoutComponent,
})

function PublicLayoutComponent() {
  const { siteSettings } = Route.useLoaderData()
  return (
    <PublicShell siteSettings={siteSettings}>
      <Outlet />
    </PublicShell>
  )
}
