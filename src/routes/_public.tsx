import { createFileRoute, Outlet } from '@tanstack/react-router'
import { PublicShell } from '@/components/blocks/public-shell'
import { getPublicServicesAndAbout } from '@/server/functions/public'

export const Route = createFileRoute('/_public')({
  loader: ({ context }) => getPublicServicesAndAbout({ data: { locale: context.locale } }),
  component: PublicLayoutComponent,
})

function PublicLayoutComponent() {
  const { siteSettings } = Route.useLoaderData()
  const { authSession } = Route.useRouteContext()
  return (
    <PublicShell siteSettings={siteSettings} initialSession={authSession}>
      <Outlet />
    </PublicShell>
  )
}
