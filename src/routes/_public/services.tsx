import { createFileRoute } from '@tanstack/react-router'
import { ArrowRight, CheckCircle2, Layers } from 'lucide-react'
import { EmptyState } from '@/components/blocks/empty-state'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { resolvePublicIcon } from '@/features/public/types'
import { DEFAULT_LOCALE, translate, useI18n } from '@/i18n'
import { getPublicServicesAndAbout } from '@/server/functions/public'

export const Route = createFileRoute('/_public/services')({
  loader: async ({ context }) => {
    const data = await getPublicServicesAndAbout({ data: { locale: context.locale } })
    return { ...data, locale: context.locale }
  },
  head: ({ loaderData }) => {
    const locale = loaderData?.locale ?? DEFAULT_LOCALE
    return {
      meta: [
        { title: translate(locale, 'public.seo.servicesTitle') },
        {
          name: 'description',
          content: translate(locale, 'public.seo.servicesDescription'),
        },
        { property: 'og:title', content: translate(locale, 'public.seo.servicesTitle') },
        {
          property: 'og:description',
          content: translate(locale, 'public.seo.servicesOgDescription'),
        },
        { property: 'og:type', content: 'website' },
      ],
    }
  },
  component: ServicesPage,
})

function ServicesPage() {
  const { services } = Route.useLoaderData()
  const { t } = useI18n()

  return (
    <div className="mx-auto max-w-7xl px-4 py-14 sm:px-6 sm:py-20 lg:px-8">
      <div className="max-w-3xl space-y-3 text-start">
        <Badge variant="outline" className="border-primary/30 bg-accent text-accent-foreground">
          <Layers className="me-1.5 size-3.5" aria-hidden="true" />
          {t('public.services.badge')}
        </Badge>
        <h1 className="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
          {t('public.services.title')}
        </h1>
        <p className="text-base leading-relaxed text-muted-foreground">
          {t('public.services.subtitle')}
        </p>
      </div>

      {services.length === 0 ? (
        <div className="mt-10">
          <EmptyState
            title={t('public.services.emptyTitle')}
            description={t('public.services.emptyDescription')}
          />
        </div>
      ) : (
        <div className="mt-10 grid gap-6 md:grid-cols-2">
          {services.map((service) => {
            const Icon = resolvePublicIcon(service.iconName)
            return (
              <Card
                key={service.id}
                className="surface-hairline flex flex-col justify-between text-start"
              >
                <CardHeader className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex size-10 items-center justify-center rounded-lg bg-accent text-primary">
                      <Icon className="size-5" aria-hidden="true" />
                    </span>
                    {service.isFeatured ? (
                      <Badge variant="info">{t('public.services.featuredBadge')}</Badge>
                    ) : null}
                  </div>
                  <CardTitle className="text-xl">{service.title}</CardTitle>
                  <CardDescription className="leading-relaxed">
                    {service.detailedDescription ?? service.shortDescription}
                  </CardDescription>
                </CardHeader>

                {service.deliverables.length > 0 ? (
                  <CardContent className="space-y-2.5 border-t pt-5">
                    <p className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                      {t('public.services.deliverablesHeading')}
                    </p>
                    <ul className="space-y-2">
                      {service.deliverables.map((item) => (
                        <li key={item} className="flex items-start gap-2.5 text-sm text-foreground">
                          <CheckCircle2
                            className="mt-0.5 size-4 shrink-0 text-success"
                            aria-hidden="true"
                          />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </CardContent>
                ) : null}
              </Card>
            )
          })}
        </div>
      )}

      <div className="surface-hairline mt-14 flex flex-col items-start justify-between gap-6 rounded-2xl bg-muted/50 p-8 text-start sm:flex-row sm:items-center">
        <div className="max-w-xl space-y-2">
          <h2 className="text-xl font-semibold text-foreground">
            {t('public.services.ctaTitle')}
          </h2>
          <p className="text-sm text-muted-foreground">{t('public.services.ctaSubtitle')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button asChild>
            <a href="/contact?type=demo">
              {t('public.services.bookConsultation')}
              <ArrowRight className="ms-2 size-4 rtl:rotate-180" aria-hidden="true" />
            </a>
          </Button>
          <Button variant="outline" asChild>
            <a href="/request-workspace">{t('public.services.requestWorkspace')}</a>
          </Button>
        </div>
      </div>
    </div>
  )
}
