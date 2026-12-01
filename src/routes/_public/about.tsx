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
import { formatNumber } from '@/lib/format'
import { getPublicServicesAndAbout } from '@/server/functions/public'

export const Route = createFileRoute('/_public/about')({
  loader: () => getPublicServicesAndAbout(),
  head: ({ loaderData }) => ({
    meta: [
      { title: `About ${loaderData?.siteSettings.brandName ?? 'BlueWave Tech'}` },
      {
        name: 'description',
        content:
          loaderData?.siteSettings.aboutSummary ??
          'Learn how BlueWave Tech unifies Inventory, POS, ERP, vertical apps, and built-in shipping.',
      },
      {
        property: 'og:title',
        content: `About ${loaderData?.siteSettings.brandName ?? 'BlueWave Tech'}`,
      },
      {
        property: 'og:description',
        content:
          loaderData?.siteSettings.aboutSummary ??
          'Enterprise multi-tenant SaaS architecture built for ambitious operators.',
      },
      { property: 'og:type', content: 'website' },
    ],
  }),
  component: AboutPage,
})

function AboutPage() {
  const { siteSettings, publicCustomers, publicReferenceCount } = Route.useLoaderData()

  return (
    <div className="mx-auto max-w-7xl px-4 py-14 sm:px-6 sm:py-20 lg:px-8">
      {/* Header */}
      <div className="max-w-3xl space-y-4 text-start">
        <Badge variant="outline" className="border-primary/30 bg-accent text-accent-foreground">
          <Building2 className="me-1.5 size-3.5" aria-hidden="true" />
          About {siteSettings.brandName}
        </Badge>
        <h1 className="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
          {siteSettings.aboutTitle}
        </h1>
        <p className="text-base leading-relaxed text-muted-foreground sm:text-lg">
          {siteSettings.aboutSummary}
        </p>
      </div>

      {/* Architecture Pillars */}
      <div className="mt-12 grid gap-6 md:grid-cols-3">
        <Card className="surface-hairline text-start">
          <CardHeader className="space-y-3">
            <span className="flex size-10 items-center justify-center rounded-lg bg-accent text-primary">
              <Building2 className="size-5" aria-hidden="true" />
            </span>
            <CardTitle className="text-lg">Unified Multi-App Suite</CardTitle>
            <CardDescription className="leading-relaxed">
              Inventory, POS, Enterprise ERP, and specialized Clinic, Gym, Property, and Real Estate
              applications share one governed commercial model.
            </CardDescription>
          </CardHeader>
        </Card>

        <Card className="surface-hairline text-start">
          <CardHeader className="space-y-3">
            <span className="flex size-10 items-center justify-center rounded-lg bg-accent text-primary">
              <Truck className="size-5" aria-hidden="true" />
            </span>
            <CardTitle className="text-lg">Built-In Shipping &amp; Metering</CardTitle>
            <CardDescription className="leading-relaxed">
              Last-mile fleet dispatch, carrier webhooks, and real-time shipment metering operate
              natively inside every workspace.
            </CardDescription>
          </CardHeader>
        </Card>

        <Card className="surface-hairline text-start">
          <CardHeader className="space-y-3">
            <span className="flex size-10 items-center justify-center rounded-lg bg-accent text-primary">
              <ShieldCheck className="size-5" aria-hidden="true" />
            </span>
            <CardTitle className="text-lg">Strict Tenant Governance</CardTitle>
            <CardDescription className="leading-relaxed">
              Role-governed provisioning, immutable billing ledgers, and explicit customer showcase
              privacy controls protect every tenant organization.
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
                Approved Customer References
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Organizations that have approved public showcase visibility.
              </p>
            </div>
            <Badge variant="outline" className="tabular-nums">
              {formatNumber(publicReferenceCount)} public references
            </Badge>
          </div>

          <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {publicCustomers.map((customer) => (
              <div
                key={customer.id}
                className="surface-hairline flex items-center justify-between gap-4 rounded-xl bg-card p-5"
              >
                <div className="flex items-center gap-3">
                  {customer.logoUrl ? (
                    <img
                      src={customer.logoUrl}
                      alt={customer.companyName}
                      className="size-10 rounded-lg border object-contain p-1"
                    />
                  ) : (
                    <span className="flex size-10 items-center justify-center rounded-lg bg-accent text-sm font-semibold text-primary">
                      {customer.companyName.slice(0, 2).toUpperCase()}
                    </span>
                  )}
                  <div>
                    <p className="text-sm font-semibold text-foreground">{customer.companyName}</p>
                    {customer.primaryActivity ? (
                      <p className="text-xs text-muted-foreground">{customer.primaryActivity}</p>
                    ) : null}
                  </div>
                </div>
                {customer.publicWebsiteUrl ? (
                  <a
                    href={customer.publicWebsiteUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`Visit ${customer.companyName}`}
                    className="text-muted-foreground hover:text-primary"
                  >
                    <ExternalLink className="size-4" aria-hidden="true" />
                  </a>
                ) : null}
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {/* Public Contact Details */}
      <section className="surface-hairline mt-16 grid gap-8 rounded-2xl bg-muted/50 p-8 text-start lg:grid-cols-12 lg:items-center">
        <div className="space-y-3 lg:col-span-7">
          <h2 className="text-2xl font-semibold text-foreground">Connect with BlueWave Tech</h2>
          <p className="text-sm leading-relaxed text-muted-foreground">
            Reach out for enterprise architecture reviews, multi-branch onboarding, or partnership
            inquiries.
          </p>
          <div className="flex flex-wrap gap-3 pt-2">
            <Button asChild>
              <a href="/request-workspace">
                Request Workspace
                <ArrowRight className="ms-2 size-4" aria-hidden="true" />
              </a>
            </Button>
            <Button variant="outline" asChild>
              <a href="/contact">Send Inquiry</a>
            </Button>
          </div>
        </div>

        <div className="space-y-3 text-sm text-muted-foreground lg:col-span-5">
          <div className="flex items-center gap-2.5">
            <Mail className="size-4 text-primary" aria-hidden="true" />
            <a
              href={`mailto:${siteSettings.contactEmail}`}
              className="text-foreground hover:underline"
            >
              {siteSettings.contactEmail}
            </a>
          </div>
          {siteSettings.contactPhone ? (
            <div className="flex items-center gap-2.5">
              <Phone className="size-4 text-primary" aria-hidden="true" />
              <span>{siteSettings.contactPhone}</span>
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
  )
}
