import { createFileRoute, Link } from '@tanstack/react-router'
import { Mail, MapPin, MessageSquare, Phone } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { PublicInquiryForm } from '@/features/public/inquiry-form'
import { INQUIRY_TYPES, type InquiryType } from '@/features/public/schemas'
import { DEFAULT_LOCALE, translate, useI18n } from '@/i18n'
import { getPublicServicesAndAbout } from '@/server/functions/public'

function parseInquiryType(value: unknown): InquiryType | undefined {
  if (typeof value !== 'string') return undefined
  const normalized = value.trim().toLowerCase()
  if ((INQUIRY_TYPES as readonly string[]).includes(normalized)) {
    return normalized as InquiryType
  }
  return undefined
}

export const Route = createFileRoute('/_public/contact')({
  validateSearch: (search: Record<string, unknown>) => {
    const resolvedType =
      parseInquiryType(search.type) ??
      parseInquiryType(search.topic) ??
      parseInquiryType(search.category) ??
      'general'
    return {
      type: resolvedType,
      topic: typeof search.topic === 'string' ? search.topic : undefined,
      category: typeof search.category === 'string' ? search.category : undefined,
      subject: typeof search.subject === 'string' ? search.subject : undefined,
    }
  },
  loader: async ({ context }) => {
    const data = await getPublicServicesAndAbout({ data: { locale: context.locale } })
    return { ...data, locale: context.locale }
  },
  head: ({ loaderData }) => {
    const locale = loaderData?.locale ?? DEFAULT_LOCALE
    const brandName = loaderData?.siteSettings.brandName ?? translate(locale, 'common.brand.name')
    return {
      meta: [
        { title: translate(locale, 'public.seo.contactTitle', { brandName }) },
        {
          name: 'description',
          content: translate(locale, 'public.seo.contactDescription'),
        },
      ],
    }
  },
  component: ContactPage,
})

function ContactPage() {
  const { siteSettings } = Route.useLoaderData()
  const search = Route.useSearch()
  const { t } = useI18n()

  return (
    <div>
      <section className="surface-editorial-dark border-b border-editorial-border">
        <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6 sm:py-16 lg:px-8">
          <div className="max-w-2xl space-y-3 text-start">
            <div className="inline-flex items-center gap-2 rounded-full border border-editorial-border bg-editorial-surface px-3 py-1">
              <MessageSquare className="size-3.5 text-primary" aria-hidden="true" />
              <span className="mono-eyebrow text-editorial-foreground">
                {t('public.contact.badge')}
              </span>
            </div>
            <h1 className="display-heading text-3xl font-semibold text-editorial-foreground sm:text-4xl">
              {t('public.contact.title')}
            </h1>
            <p className="text-sm leading-relaxed text-editorial-muted sm:text-base">
              {t('public.contact.subtitle')}
            </p>
          </div>
        </div>
      </section>

      <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6 sm:py-16 lg:px-8">
        <div className="grid gap-10 lg:grid-cols-12">
          <div className="space-y-6 text-start lg:col-span-4">
            <div className="surface-hairline space-y-4 rounded-xl bg-card p-5 text-sm">
              <div className="flex items-start gap-3">
                <Mail className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
                <div>
                  <p className="mono-eyebrow text-[10px] text-muted-foreground">
                    {t('public.contact.emailLabel')}
                  </p>
                  <a
                    href={`mailto:${siteSettings.contactEmail}`}
                    className="font-medium text-foreground hover:text-primary"
                  >
                    {siteSettings.contactEmail}
                  </a>
                </div>
              </div>
              {siteSettings.contactPhone ? (
                <div className="flex items-start gap-3 border-t pt-3">
                  <Phone className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
                  <div>
                    <p className="mono-eyebrow text-[10px] text-muted-foreground">
                      {t('public.contact.phoneLabel')}
                    </p>
                    <p className="font-mono text-xs font-medium text-foreground" dir="ltr">
                      {siteSettings.contactPhone}
                    </p>
                  </div>
                </div>
              ) : null}
              {siteSettings.officeAddress ? (
                <div className="flex items-start gap-3 border-t pt-3">
                  <MapPin className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
                  <div>
                    <p className="mono-eyebrow text-[10px] text-muted-foreground">
                      {t('public.contact.officeLabel')}
                    </p>
                    <p className="font-medium text-foreground">{siteSettings.officeAddress}</p>
                  </div>
                </div>
              ) : null}
            </div>

            <div className="rounded-xl border bg-muted/50 p-5">
              <p className="text-sm font-semibold text-foreground">
                {t('public.contact.readyTitle')}
              </p>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                {t('public.contact.readyBody')}
              </p>
              <Button size="sm" pill variant="outline" className="mt-3" asChild>
                <Link to="/request-workspace" search={{ product: undefined, plan: undefined }}>
                  {t('public.contact.requestWorkspace')}
                </Link>
              </Button>
            </div>
          </div>

          <div className="lg:col-span-8">
            <PublicInquiryForm defaultType={search.type} defaultSubject={search.subject ?? ''} />
          </div>
        </div>
      </div>
    </div>
  )
}
