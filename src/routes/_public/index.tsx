import { createFileRoute } from '@tanstack/react-router'
import { LandingSections } from '@/features/public/landing-sections'
import { getPublicLandingData } from '@/server/functions/public'

export const Route = createFileRoute('/_public/')({
  loader: () => getPublicLandingData(),
  head: ({ loaderData }) => {
    const title =
      loaderData?.siteSettings.seoTitle ??
      'BlueWave Tech | Modular SaaS Platform & Built-In Shipping'
    const description =
      loaderData?.siteSettings.seoDescription ??
      'Enterprise Inventory, POS, ERP, Clinic, Gym, Property, and Built-In Shipping & Delivery SaaS platform.'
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
  const data = Route.useLoaderData()
  return <LandingSections data={data} />
}
