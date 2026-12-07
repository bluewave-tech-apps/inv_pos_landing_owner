import { createFileRoute } from '@tanstack/react-router'
import { LandingSections } from '@/features/public/landing-sections'
import { DEFAULT_LOCALE, translate } from '@/i18n'
import { getPublicLandingData } from '@/server/functions/public'

export const Route = createFileRoute('/_public/')({
  loader: async ({ context }) => {
    const data = await getPublicLandingData({ data: { locale: context.locale } })
    return { data, locale: context.locale }
  },
  head: ({ loaderData }) => {
    const locale = loaderData?.locale ?? DEFAULT_LOCALE
    const title =
      loaderData?.data.siteSettings.seoTitle ?? translate(locale, 'public.seo.homeTitle')
    const description =
      loaderData?.data.siteSettings.seoDescription ??
      translate(locale, 'public.seo.homeDescription')
    return {
      meta: [
        { title },
        { name: 'description', content: description },
        { property: 'og:title', content: title },
        { property: 'og:description', content: description },
        { property: 'og:type', content: 'website' },
      ],
    }
  },
  component: PublicHomePage,
})

function PublicHomePage() {
  const { data } = Route.useLoaderData()
  return <LandingSections data={data} />
}
