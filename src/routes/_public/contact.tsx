import { createFileRoute, Link } from '@tanstack/react-router'
import { Mail, MapPin, MessageSquare, Phone } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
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
    <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6 sm:py-20 lg:px-8">
      <div className="grid gap-10 lg:grid-cols-12">
        <div className="space-y-6 text-start lg:col-span-4">
          <Badge variant="outline" className="border-primary/30 bg-accent text-accent-foreground">
            <MessageSquare className="me-1.5 size-3.5" aria-hidden="true" />
            {t('public.contact.badge')}
          </Badge>
          <h1 className="text-3xl font-semibold tracking-tight text-foreground">
            {t('public.contact.title')}
          </h1>
          <p className="text-sm leading-relaxed text-muted-foreground">
            {t('public.contact.subtitle')}
          </p>

          <div className="surface-hairline space-y-4 rounded-xl bg-card p-5 text-sm">
            <div className="flex items-start gap-3">
              <Mail className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
              <div>
                <p className="text-xs font-medium text-muted-foreground uppercase">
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
                  <p className="text-xs font-medium text-muted-foreground uppercase">
                    {t('public.contact.phoneLabel')}
                  </p>
                  <p className="font-medium text-foreground" dir="ltr">
                    {siteSettings.contactPhone}
                  </p>
                </div>
              </div>
            ) : null}
            {siteSettings.officeAddress ? (
              <div className="flex items-start gap-3 border-t pt-3">
                <MapPin className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
                <div>
                  <p className="text-xs font-medium text-muted-foreground uppercase">
                    {t('public.contact.officeLabel')}
                  </p>
                  <p className="font-medium text-foreground">{siteSettings.officeAddress}</p>
                </div>
              </div>
            ) : null}
          </div>

          <div className="rounded-xl border bg-muted/40 p-5">
            <p className="text-sm font-semibold text-foreground">
              {t('public.contact.readyTitle')}
            </p>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              {t('public.contact.readyBody')}
            </p>
            <Button size="sm" variant="outline" className="mt-3" asChild>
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
  )
}
