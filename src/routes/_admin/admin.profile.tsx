import { createFileRoute, useRouter } from '@tanstack/react-router'
import { usePlatformSession } from '@/components/blocks/admin-shell'
import {
  ChangePasswordCard,
  ProfileAccessCard,
  ProfileActivityCard,
  ProfileHeroBanner,
  ProfileIdentityCard,
} from '@/features/profile/profile-sections'
import { DEFAULT_LOCALE, translate } from '@/i18n'
import { getMyProfileActivity } from '@/server/functions/auth'

export const Route = createFileRoute('/_admin/admin/profile')({
  loader: async ({ context }) => {
    const activity = await getMyProfileActivity().catch(() => [])
    return { activity, locale: context.locale }
  },
  head: ({ loaderData }) => ({
    meta: [{ title: translate(loaderData?.locale ?? DEFAULT_LOCALE, 'admin.profile.metaTitle') }],
  }),
  component: AdminProfilePage,
})

function AdminProfilePage() {
  const session = usePlatformSession()
  const { activity } = Route.useLoaderData()
  const router = useRouter()

  const refresh = async () => {
    await router.invalidate()
  }

  return (
    <div className="space-y-6">
      <ProfileHeroBanner session={session} />
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-7">
          <ProfileIdentityCard session={session} onMutated={refresh} />
          <ChangePasswordCard onMutated={refresh} />
        </div>
        <div className="space-y-6 lg:col-span-5">
          <ProfileAccessCard session={session} />
          <ProfileActivityCard items={activity} />
        </div>
      </div>
    </div>
  )
}
