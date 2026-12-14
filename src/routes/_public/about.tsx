import { createFileRoute } from '@tanstack/react-router'
import {
  ArrowRight,
  Building2,
  ExternalLink,
  Mail,
  MapPin,
  Phone,
  ShieldCheck,
  Truck,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { DEFAULT_LOCALE, translate, useI18n } from '@/i18n'
import { formatNumber } from '@/lib/format'
import { toSafeHttpUrl } from '@/lib/url-safety'
import { getPublicServicesAndAbout } from '@/server/functions/public'

export const Route = createFileRoute('/_public/about')({
  loader: async ({ context }) => {
    const data = await getPublicServicesAndAbout({ data: { locale: context.locale } })
    return { ...data, locale: context.locale }
  },
  head: ({ loaderData }) => {
    const locale = loaderData?.locale ?? DEFAULT_LOCALE
    const brandName = loaderData?.siteSettings.brandName ?? translate(locale, 'common.brand.name')
    return {
      meta: [
        { title: translate(locale, 'public.seo.aboutTitle', { brandName }) },
        {
          name: 'description',
          content:
            loaderData?.siteSettings.aboutSummary ??
            translate(locale, 'public.seo.aboutFallbackDescription'),
        },
        {
          property: 'og:title',
          content: translate(locale, 'public.seo.aboutTitle', { brandName }),
        },
        {
          property: 'og:description',
          content:
            loaderData?.siteSettings.aboutSummary ??
            translate(locale, 'public.seo.aboutOgFallbackDescription'),
        },
        { property: 'og:type', content: 'website' },
      ],
    }
  },
  component: AboutPage,
})

function AboutPage() {
  const { siteSettings, publicCustomers, publicReferenceCount } = Route.useLoaderData()
  const { locale, t } = useI18n()

  return (
    <div>
      <section className="surface-editorial-dark border-b border-editorial-border">
        <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 sm:py-16 lg:px-8">
          <div className="max-w-3xl space-y-4 text-start">
            <div className="inline-flex items-center gap-2 rounded-full border border-editorial-border bg-editorial-surface px-3 py-1">
              <Building2 className="size-3.5 text-primary" aria-hidden="true" />
              <span className="mono-eyebrow text-editorial-foreground">
                {t('public.about.badge', { brandName: siteSettings.brandName })}
              </span>
            </div>
            <h1 className="display-heading text-3xl font-semibold text-editorial-foreground sm:text-4xl lg:text-5xl">
              {siteSettings.aboutTitle}
            </h1>
            <p className="text-base leading-relaxed text-editorial-muted sm:text-lg">
              {siteSettings.aboutSummary}
            </p>
          </div>
        </div>
      </section>

      <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 sm:py-16 lg:px-8">
        {/* Architecture Pillars */}
        <div className="grid gap-6 md:grid-cols-3">
          <Card className="surface-hairline text-start">
            <CardHeader className="space-y-3">
              <span className="flex size-10 items-center justify-center rounded-lg bg-accent text-primary">
                <Building2 className="size-5" aria-hidden="true" />
              </span>
              <CardTitle className="text-lg">{t('public.about.pillar1Title')}</CardTitle>
              <CardDescription className="leading-relaxed">
                {t('public.about.pillar1Body')}
              </CardDescription>
            </CardHeader>
          </Card>

          <Card className="surface-hairline text-start">
            <CardHeader className="space-y-3">
              <span className="flex size-10 items-center justify-center rounded-lg bg-accent text-primary">
                <Truck className="size-5" aria-hidden="true" />
              </span>
              <CardTitle className="text-lg">{t('public.about.pillar2Title')}</CardTitle>
              <CardDescription className="leading-relaxed">
                {t('public.about.pillar2Body')}
              </CardDescription>
            </CardHeader>
          </Card>

          <Card className="surface-hairline text-start">
            <CardHeader className="space-y-3">
              <span className="flex size-10 items-center justify-center rounded-lg bg-accent text-primary">
                <ShieldCheck className="size-5" aria-hidden="true" />
              </span>
              <CardTitle className="text-lg">{t('public.about.pillar3Title')}</CardTitle>
              <CardDescription className="leading-relaxed">
                {t('public.about.pillar3Body')}
              </CardDescription>
            </CardHeader>
          </Card>
        </div>

        {/* Approved Public Customers (strictly gated) */}
        {siteSettings.showPublicCustomers && publicCustomers.length > 0 ? (
          <section className="mt-16 text-start">
            <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-end">
              <div>
                <h2 className="text-2xl font-semibold tracking-tight text-foreground">
                  {t('public.about.customersTitle')}
                </h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  {t('public.about.customersSubtitle')}
                </p>
              </div>
              <Badge variant="outline" className="tabular-nums">
                {t('public.about.referencesBadge', {
                  count: formatNumber(publicReferenceCount, locale),
                })}
              </Badge>
            </div>

            <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {publicCustomers.map((customer) => {
                const safeLogoUrl = toSafeHttpUrl(customer.logoUrl)
                const safeWebsiteUrl = toSafeHttpUrl(customer.publicWebsiteUrl)
                return (
                <div
                  key={customer.id}
                  className="surface-hairline flex items-center justify-between gap-4 rounded-xl bg-card p-5"
                >
                  <div className="flex items-center gap-3">
                    {safeLogoUrl ? (
                      <img
                        src={safeLogoUrl}
                        alt={customer.companyName}
                        className="size-10 rounded-lg border object-contain p-1"
                      />
                    ) : (
                      <span className="flex size-10 items-center justify-center rounded-lg bg-accent text-sm font-semibold text-primary">
                        {customer.companyName.slice(0, 2).toUpperCase()}
                      </span>
                    )}
                    <div>
                      <p className="text-sm font-semibold text-foreground">
                        {customer.companyName}
                      </p>
                      {customer.primaryActivity ? (
                        <p className="text-xs text-muted-foreground">{customer.primaryActivity}</p>
                      ) : null}
                    </div>
                  </div>
                  {safeWebsiteUrl ? (
                    <a
                      href={safeWebsiteUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={t('public.landing.visitWebsiteAria', {
                        name: customer.companyName,
                      })}
                      className="text-muted-foreground hover:text-primary"
                    >
                      <ExternalLink className="size-4 rtl:-scale-x-100" aria-hidden="true" />
                    </a>
                  ) : null}
                </div>
                )
              })}
            </div>
          </section>
        ) : null}

        {/* Public Contact Details */}
        <section className="surface-editorial-dark mt-16 grid gap-8 rounded-2xl border border-editorial-border p-8 text-start lg:grid-cols-12 lg:items-center">
          <div className="space-y-3 lg:col-span-7">
            <h2 className="display-heading text-2xl font-semibold text-editorial-foreground">
              {t('public.about.connectTitle')}
            </h2>
            <p className="text-sm leading-relaxed text-editorial-muted">
              {t('public.about.connectBody')}
            </p>
            <div className="flex flex-wrap gap-3 pt-2">
              <Button pill asChild>
                <a href="/request-workspace">
                  {t('public.about.requestWorkspace')}
                  <ArrowRight className="ms-2 size-4 rtl:rotate-180" aria-hidden="true" />
                </a>
              </Button>
              <Button
                variant="outline"
                pill
                className="border-editorial-border bg-editorial-surface text-editorial-foreground hover:bg-editorial-card hover:text-editorial-foreground"
                asChild
              >
                <a href="/contact">{t('public.about.sendInquiry')}</a>
              </Button>
            </div>
          </div>

          <div className="space-y-3 text-sm text-editorial-muted lg:col-span-5">
            <div className="flex items-center gap-2.5">
              <Mail className="size-4 text-primary" aria-hidden="true" />
              <a
                href={`mailto:${siteSettings.contactEmail}`}
                className="text-editorial-foreground hover:underline"
              >
                {siteSettings.contactEmail}
              </a>
            </div>
            {siteSettings.contactPhone ? (
              <div className="flex items-center gap-2.5">
                <Phone className="size-4 text-primary" aria-hidden="true" />
                <span dir="ltr" className="font-mono text-xs text-editorial-foreground">
                  {siteSettings.contactPhone}
                </span>
              </div>
            ) : null}
            {siteSettings.officeAddress ? (
              <div className="flex items-center gap-2.5">
                <MapPin className="size-4 text-primary" aria-hidden="true" />
                <span>{siteSettings.officeAddress}</span>
              </div>
            ) : null}
          </div>
        </section>
      </div>
    </div>
  )
}
