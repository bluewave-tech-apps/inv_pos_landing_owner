import { createFileRoute, Link } from '@tanstack/react-router'
import { Mail, MapPin, MessageSquare, Phone } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { PublicInquiryForm } from '@/features/public/inquiry-form'
import { INQUIRY_TYPES, type InquiryType } from '@/features/public/schemas'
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
  loader: () => getPublicServicesAndAbout(),
  head: ({ loaderData }) => ({
    meta: [
      { title: `Contact ${loaderData?.siteSettings.brandName ?? 'BlueWave Tech'}` },
      {
        name: 'description',
        content:
          'Submit sales, pricing, product demo, partnership, technical, or custom development inquiries to BlueWave Tech.',
      },
    ],
  }),
  component: ContactPage,
})

function ContactPage() {
  const { siteSettings } = Route.useLoaderData()
  const search = Route.useSearch()

  return (
    <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6 sm:py-20 lg:px-8">
      <div className="grid gap-10 lg:grid-cols-12">
        <div className="space-y-6 text-start lg:col-span-4">
          <Badge variant="outline" className="border-primary/30 bg-accent text-accent-foreground">
            <MessageSquare className="me-1.5 size-3.5" aria-hidden="true" />
            Talk with BlueWave Tech
          </Badge>
          <h1 className="text-3xl font-semibold tracking-tight text-foreground">
            Sales, demo &amp; technical inquiries
          </h1>
          <p className="text-sm leading-relaxed text-muted-foreground">
            Tell us what your team is building. Every inquiry is categorized and logged directly in
            our control plane for timely specialist follow-up.
          </p>

          <div className="surface-hairline space-y-4 rounded-xl bg-card p-5 text-sm">
            <div className="flex items-start gap-3">
              <Mail className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
              <div>
                <p className="text-xs font-medium text-muted-foreground uppercase">Email</p>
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
                  <p className="text-xs font-medium text-muted-foreground uppercase">Phone</p>
                  <p className="font-medium text-foreground">{siteSettings.contactPhone}</p>
                </div>
              </div>
            ) : null}
            {siteSettings.officeAddress ? (
              <div className="flex items-start gap-3 border-t pt-3">
                <MapPin className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
                <div>
                  <p className="text-xs font-medium text-muted-foreground uppercase">Office</p>
                  <p className="font-medium text-foreground">{siteSettings.officeAddress}</p>
                </div>
              </div>
            ) : null}
          </div>

          <div className="rounded-xl border bg-muted/40 p-5">
            <p className="text-sm font-semibold text-foreground">Ready for a tenant workspace?</p>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              Submit a formal workspace registration request with your selected products and
              business activities.
            </p>
            <Button size="sm" variant="outline" className="mt-3" asChild>
              <Link to="/request-workspace" search={{ product: undefined, plan: undefined }}>
                Request Workspace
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
