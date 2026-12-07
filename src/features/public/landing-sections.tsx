import { Link } from '@tanstack/react-router'
import { MotionConfig, motion } from 'framer-motion'
import {
  ArrowRight,
  Building2,
  Check,
  CheckCircle2,
  ExternalLink,
  ShieldCheck,
  Sparkles,
  Truck,
} from 'lucide-react'
import { useState } from 'react'
import { StatusBadge } from '@/components/blocks/status-badge'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { PublicInquiryForm } from '@/features/public/inquiry-form'
import {
  type PublicLandingData,
  type PublicPlanDTO,
  resolvePublicIcon,
} from '@/features/public/types'
import { useI18n } from '@/i18n'
import { formatCurrency, formatNumber } from '@/lib/format'

const SECTION_VIEWPORT = { once: true, amount: 0.15 } as const

function pickPlanPrice(plan: PublicPlanDTO, intervalCode: string) {
  return (
    plan.prices.find((p) => p.billingIntervalCode === intervalCode && p.currencyCode === 'USD') ??
    plan.prices.find((p) => p.billingIntervalCode === intervalCode) ??
    plan.prices[0] ??
    null
  )
}

export function LandingSections({ data }: { data: PublicLandingData }) {
  const { locale, t } = useI18n()
  const [billingInterval, setBillingInterval] = useState<'monthly' | 'annual'>('monthly')
  const {
    siteSettings,
    featuredProducts,
    otherProducts,
    shippingProduct,
    plans,
    services,
    publicCustomers,
    publicReferenceCount,
  } = data

  const featuredServices = services.filter((s) => s.isFeatured).slice(0, 3)
  const displayServices = featuredServices.length > 0 ? featuredServices : services.slice(0, 3)

  return (
    <MotionConfig reducedMotion="user">
      {/* 1. Hero Section (immediately visible on SSR paint, initial={false}) */}
      <section className="relative overflow-hidden border-b bg-gradient-to-b from-accent/60 via-background to-background">
        <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 sm:py-24 lg:px-8">
          <div className="grid items-center gap-12 lg:grid-cols-12">
            <motion.div
              initial={false}
              animate={{ opacity: 1, y: 0 }}
              className="space-y-6 text-start lg:col-span-7"
            >
              <Badge
                variant="outline"
                className="border-primary/30 bg-accent text-accent-foreground"
              >
                <Sparkles className="me-1.5 size-3.5" aria-hidden="true" />
                {siteSettings.heroBadge}
              </Badge>
              <h1 className="text-4xl font-semibold tracking-tight text-foreground sm:text-5xl lg:text-6xl">
                {siteSettings.heroTitle}
              </h1>
              <p className="max-w-2xl text-base leading-relaxed text-muted-foreground sm:text-lg">
                {siteSettings.heroSubtitle}
              </p>
              <div className="flex flex-wrap items-center gap-3 pt-2">
                <Button size="lg" asChild>
                  <a href="/request-workspace">
                    {siteSettings.heroPrimaryCtaLabel}
                    <ArrowRight className="ms-2 size-4 rtl:rotate-180" aria-hidden="true" />
                  </a>
                </Button>
                <Button size="lg" variant="outline" asChild>
                  <Link to="/products" search={{ category: undefined }}>
                    {siteSettings.heroSecondaryCtaLabel}
                  </Link>
                </Button>
              </div>
              <div className="flex flex-wrap items-center gap-x-6 gap-y-2 pt-4 text-xs font-medium text-muted-foreground">
                <span className="flex items-center gap-1.5">
                  <CheckCircle2 className="size-4 text-success" aria-hidden="true" />
                  {t('public.landing.trustTrial')}
                </span>
                <span className="flex items-center gap-1.5">
                  <ShieldCheck className="size-4 text-primary" aria-hidden="true" />
                  {t('public.landing.trustIsolation')}
                </span>
                <span className="flex items-center gap-1.5">
                  <Truck className="size-4 text-primary" aria-hidden="true" />
                  {t('public.landing.trustShipping')}
                </span>
              </div>
            </motion.div>

            <div className="lg:col-span-5">
              <div className="surface-hairline rounded-2xl bg-card p-6 sm:p-8">
                <div className="flex items-center justify-between border-b pb-4">
                  <div>
                    <p className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                      {t('public.landing.stackEyebrow')}
                    </p>
                    <p className="mt-1 text-lg font-semibold text-foreground">
                      {t('public.landing.stackTitle', { brandName: siteSettings.brandName })}
                    </p>
                  </div>
                  <Badge variant="info">{t('public.landing.stackLiveBadge')}</Badge>
                </div>

                <dl className="mt-6 grid grid-cols-2 gap-4">
                  <div className="rounded-lg border bg-muted/50 p-4">
                    <dt className="text-xs text-muted-foreground">
                      {t('public.landing.statProducts')}
                    </dt>
                    <dd className="mt-1 text-2xl font-semibold text-foreground tabular-nums">
                      {formatNumber(data.allProducts.length, locale)}
                    </dd>
                  </div>
                  <div className="rounded-lg border bg-muted/50 p-4">
                    <dt className="text-xs text-muted-foreground">
                      {t('public.landing.statPlans')}
                    </dt>
                    <dd className="mt-1 text-2xl font-semibold text-foreground tabular-nums">
                      {formatNumber(plans.length, locale)}
                    </dd>
                  </div>
                  <div className="rounded-lg border bg-muted/50 p-4">
                    <dt className="text-xs text-muted-foreground">
                      {t('public.landing.statShipping')}
                    </dt>
                    <dd className="mt-1 text-sm font-semibold text-primary">
                      {t('public.landing.statShippingValue')}
                    </dd>
                  </div>
                  <div className="rounded-lg border bg-muted/50 p-4">
                    <dt className="text-xs text-muted-foreground">
                      {t('public.landing.statCurrency')}
                    </dt>
                    <dd className="mt-1 text-sm font-semibold text-foreground">
                      {t('public.landing.statCurrencyValue')}
                    </dd>
                  </div>
                </dl>

                <div className="mt-6 rounded-xl border bg-accent/50 p-4 text-start">
                  <p className="text-xs font-semibold text-accent-foreground">
                    {t('public.landing.stackCalloutTitle')}
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                    {t('public.landing.stackCalloutBody')}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 2. Featured Products Section */}
      <motion.section
        initial={{ opacity: 0, y: 16 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={SECTION_VIEWPORT}
        transition={{ duration: 0.35 }}
        className="mx-auto max-w-7xl px-4 py-16 sm:px-6 sm:py-24 lg:px-8"
      >
        <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-end">
          <div className="max-w-2xl space-y-2 text-start">
            <p className="text-xs font-semibold tracking-wider text-primary uppercase">
              {t('public.landing.coreAppsEyebrow')}
            </p>
            <h2 className="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
              {t('public.landing.coreAppsTitle')}
            </h2>
            <p className="text-base text-muted-foreground">
              {t('public.landing.coreAppsSubtitle')}
            </p>
          </div>
          <Button variant="outline" asChild>
            <Link to="/products" search={{ category: undefined }}>
              {t('public.landing.viewAllProducts')}
              <ArrowRight className="ms-2 size-4 rtl:rotate-180" aria-hidden="true" />
            </Link>
          </Button>
        </div>

        <div className="mt-10 grid gap-6 md:grid-cols-2 lg:grid-cols-4">
          {featuredProducts.map((product) => {
            const firstFeature = product.highlightedFeatures[0]
            const Icon = resolvePublicIcon(
              firstFeature?.iconName ??
                (product.productType === 'shipping_platform' ? 'Truck' : 'Layers'),
            )

            return (
              <Card
                key={product.id}
                className="surface-hairline flex flex-col justify-between transition-shadow hover:shadow-md"
              >
                <CardHeader className="space-y-3 text-start">
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex size-10 items-center justify-center rounded-lg bg-accent text-primary">
                      <Icon className="size-5" aria-hidden="true" />
                    </span>
                    <StatusBadge status={product.status} />
                  </div>
                  <div>
                    {product.category ? (
                      <p className="text-xs font-medium text-muted-foreground">
                        {product.category.name}
                      </p>
                    ) : null}
                    <CardTitle className="mt-1 text-lg">{product.name}</CardTitle>
                  </div>
                  <CardDescription className="leading-relaxed">
                    {product.shortDescription}
                  </CardDescription>
                </CardHeader>

                <CardContent className="space-y-2 text-start">
                  {product.highlightedFeatures.slice(0, 2).map((feat) => (
                    <div
                      key={feat.id}
                      className="flex items-start gap-2 text-xs text-muted-foreground"
                    >
                      <Check className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden="true" />
                      <span>{feat.title}</span>
                    </div>
                  ))}
                </CardContent>

                <CardFooter className="border-t pt-4">
                  <Button variant="ghost" size="sm" className="w-full justify-between" asChild>
                    <Link to="/products/$slug" params={{ slug: product.slug }}>
                      <span className="truncate">
                        {t('public.landing.exploreProduct', { name: product.name })}
                      </span>
                      <ArrowRight className="size-4 shrink-0 rtl:rotate-180" aria-hidden="true" />
                    </Link>
                  </Button>
                </CardFooter>
              </Card>
            )
          })}
        </div>
      </motion.section>

      {/* 3. Prominent Built-In Shipping & Delivery Highlight Section */}
      <motion.section
        initial={{ opacity: 0, y: 16 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={SECTION_VIEWPORT}
        transition={{ duration: 0.35 }}
        className="bg-foreground text-background"
      >
        <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 sm:py-24 lg:px-8">
          <div className="grid items-center gap-12 lg:grid-cols-12">
            <div className="space-y-6 text-start lg:col-span-7">
              <Badge className="bg-primary text-primary-foreground">
                <Truck className="me-1.5 size-3.5" aria-hidden="true" />
                {t('public.landing.shippingBadge')}
              </Badge>
              <h2 className="text-3xl font-semibold tracking-tight sm:text-4xl">
                {siteSettings.shippingHighlight.title}
              </h2>
              <p className="max-w-2xl text-base leading-relaxed text-background/80">
                {siteSettings.shippingHighlight.subtitle}
              </p>

              <ul className="space-y-3 pt-2">
                {siteSettings.shippingHighlight.highlights.map((item) => (
                  <li key={item} className="flex items-start gap-3 text-sm text-background/90">
                    <CheckCircle2
                      className="mt-0.5 size-4 shrink-0 text-sky-400"
                      aria-hidden="true"
                    />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>

              <div className="flex flex-wrap items-center gap-3 pt-3">
                {shippingProduct ? (
                  <Button variant="secondary" asChild>
                    <Link to="/products/$slug" params={{ slug: shippingProduct.slug }}>
                      {t('public.landing.exploreShipping')}
                      <ArrowRight className="ms-2 size-4 rtl:rotate-180" aria-hidden="true" />
                    </Link>
                  </Button>
                ) : null}
                <Button
                  variant="outline"
                  className="border-background/30 bg-transparent text-background hover:bg-background/10 hover:text-background"
                  asChild
                >
                  <Link to="/pricing">{t('public.landing.viewShipmentAllowances')}</Link>
                </Button>
              </div>
            </div>

            <div className="lg:col-span-5">
              <div className="rounded-2xl border border-background/15 bg-background/5 p-6 backdrop-blur-xs">
                <p className="text-xs font-semibold tracking-wider text-sky-300 uppercase">
                  {t('public.landing.pipelineEyebrow')}
                </p>
                <div className="mt-5 space-y-4">
                  <div className="rounded-xl border border-background/15 bg-background/5 p-4">
                    <div className="flex items-center justify-between text-sm font-medium">
                      <span>{t('public.landing.pipeline1Title')}</span>
                      <span className="text-xs text-sky-300 tabular-nums">
                        {t('public.landing.pipeline1Badge')}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-background/70">
                      {t('public.landing.pipeline1Body')}
                    </p>
                  </div>
                  <div className="rounded-xl border border-background/15 bg-background/5 p-4">
                    <div className="flex items-center justify-between text-sm font-medium">
                      <span>{t('public.landing.pipeline2Title')}</span>
                      <span className="text-xs text-sky-300 tabular-nums" dir="ltr">
                        {t('public.landing.pipeline2Badge')}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-background/70">
                      {t('public.landing.pipeline2Body')}
                    </p>
                  </div>
                  <div className="rounded-xl border border-background/15 bg-background/5 p-4">
                    <div className="flex items-center justify-between text-sm font-medium">
                      <span>{t('public.landing.pipeline3Title')}</span>
                      <span className="text-xs text-sky-300 tabular-nums" dir="ltr">
                        {t('public.landing.pipeline3Badge')}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-background/70">
                      {t('public.landing.pipeline3Body')}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </motion.section>

      {/* 4. Pricing Comparison Section */}
      <motion.section
        initial={{ opacity: 0, y: 16 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={SECTION_VIEWPORT}
        transition={{ duration: 0.35 }}
        className="mx-auto max-w-7xl px-4 py-16 sm:px-6 sm:py-24 lg:px-8"
      >
        <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-end">
          <div className="max-w-2xl space-y-2 text-start">
            <p className="text-xs font-semibold tracking-wider text-primary uppercase">
              {t('public.landing.pricingEyebrow')}
            </p>
            <h2 className="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
              {t('public.landing.pricingTitle')}
            </h2>
            <p className="text-base text-muted-foreground">{t('public.landing.pricingSubtitle')}</p>
          </div>

          <fieldset
            aria-label={t('public.landing.cadenceAriaLabel')}
            className="inline-flex rounded-lg border bg-muted p-1"
          >
            <button
              type="button"
              onClick={() => setBillingInterval('monthly')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                billingInterval === 'monthly'
                  ? 'bg-background text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {t('common.intervals.monthly')}
            </button>
            <button
              type="button"
              onClick={() => setBillingInterval('annual')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                billingInterval === 'annual'
                  ? 'bg-background text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {t('common.intervals.annual')}
            </button>
          </fieldset>
        </div>

        <div className="mt-10 grid gap-6 lg:grid-cols-3">
          {plans.map((plan) => {
            const price = pickPlanPrice(plan, billingInterval)
            return (
              <Card
                key={plan.id}
                className={`surface-hairline flex flex-col justify-between ${
                  plan.isFeatured ? 'border-primary ring-1 ring-primary/20' : ''
                }`}
              >
                <CardHeader className="space-y-3 text-start">
                  <div className="flex items-center justify-between gap-2">
                    <CardTitle className="text-xl">{plan.name}</CardTitle>
                    {plan.isFeatured ? <Badge>{t('public.landing.mostPopular')}</Badge> : null}
                  </div>
                  <CardDescription>{plan.description}</CardDescription>
                  <div className="pt-2">
                    {price ? (
                      <div className="flex items-baseline gap-1.5">
                        <span className="text-3xl font-semibold text-foreground tabular-nums">
                          {formatCurrency(price.unitAmount, price.currencyCode, locale)}
                        </span>
                        <span className="text-xs text-muted-foreground">
                          / {price.billingIntervalName}
                        </span>
                      </div>
                    ) : (
                      <p className="text-lg font-semibold text-foreground">
                        {t('public.landing.customPricing')}
                      </p>
                    )}
                    {plan.trialDays > 0 ? (
                      <p className="mt-1 text-xs font-medium text-primary tabular-nums">
                        {t('public.landing.trialIncluded', { days: plan.trialDays })}
                      </p>
                    ) : null}
                  </div>
                </CardHeader>

                <CardContent className="space-y-3 text-start">
                  <div className="space-y-2 border-t pt-4">
                    {plan.limits.slice(0, 4).map((limit) => (
                      <div
                        key={limit.featureId}
                        className="flex items-center justify-between text-xs"
                      >
                        <span className="text-muted-foreground">{limit.name}</span>
                        <span className="font-semibold text-foreground tabular-nums">
                          {limit.isUnlimited
                            ? t('common.units.unlimited')
                            : `${formatNumber(limit.limitValue ?? 0, locale)} ${limit.defaultUnit ?? ''}`.trim()}
                        </span>
                      </div>
                    ))}
                  </div>
                  <div className="space-y-2 border-t pt-4">
                    {plan.features
                      .filter((f) => f.isEnabled)
                      .slice(0, 4)
                      .map((feat) => (
                        <div key={feat.featureId} className="flex items-center gap-2 text-xs">
                          <Check className="size-3.5 shrink-0 text-success" aria-hidden="true" />
                          <span className="text-foreground">{feat.name}</span>
                        </div>
                      ))}
                  </div>
                </CardContent>

                <CardFooter className="flex gap-2 border-t pt-4">
                  <Button
                    variant={plan.isFeatured ? 'default' : 'outline'}
                    className="w-full"
                    asChild
                  >
                    <a href={`/request-workspace?plan=${encodeURIComponent(plan.slug)}`}>
                      {t('public.landing.startWithPlan', { name: plan.name })}
                    </a>
                  </Button>
                </CardFooter>
              </Card>
            )
          })}
        </div>

        <div className="mt-8 text-center">
          <Button variant="link" asChild>
            <Link to="/pricing">
              {t('public.landing.compareAllPlans')}
              <ArrowRight className="ms-1.5 size-4 rtl:rotate-180" aria-hidden="true" />
            </Link>
          </Button>
        </div>
      </motion.section>

      {/* 5. Approved Public Customers Section (strictly gated) */}
      {siteSettings.showPublicCustomers && publicCustomers.length > 0 ? (
        <motion.section
          initial={{ opacity: 0, y: 16 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={SECTION_VIEWPORT}
          transition={{ duration: 0.35 }}
          className="border-y bg-muted/40"
        >
          <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 sm:py-20 lg:px-8">
            <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-end">
              <div className="space-y-2 text-start">
                <p className="text-xs font-semibold tracking-wider text-primary uppercase">
                  {t('public.landing.customersEyebrow')}
                </p>
                <h2 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
                  {t('public.landing.customersTitle')}
                </h2>
              </div>
              <Badge variant="outline" className="tabular-nums">
                {t('public.landing.customersBadge', {
                  count: formatNumber(publicReferenceCount, locale),
                })}
              </Badge>
            </div>

            <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {publicCustomers.map((customer) => (
                <div
                  key={customer.id}
                  className="surface-hairline flex items-center justify-between gap-4 rounded-xl bg-card p-5 text-start"
                >
                  <div className="flex items-center gap-3.5">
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
                      <p className="text-sm font-semibold text-foreground">
                        {customer.companyName}
                      </p>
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
                      aria-label={t('public.landing.visitWebsiteAria', {
                        name: customer.companyName,
                      })}
                      className="text-muted-foreground transition-colors hover:text-primary"
                    >
                      <ExternalLink className="size-4 rtl:-scale-x-100" aria-hidden="true" />
                    </a>
                  ) : null}
                </div>
              ))}
            </div>
          </div>
        </motion.section>
      ) : null}

      {/* 6. Services Section */}
      {displayServices.length > 0 ? (
        <motion.section
          initial={{ opacity: 0, y: 16 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={SECTION_VIEWPORT}
          transition={{ duration: 0.35 }}
          className="mx-auto max-w-7xl px-4 py-16 sm:px-6 sm:py-24 lg:px-8"
        >
          <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-end">
            <div className="max-w-2xl space-y-2 text-start">
              <p className="text-xs font-semibold tracking-wider text-primary uppercase">
                {t('public.landing.servicesEyebrow')}
              </p>
              <h2 className="text-3xl font-semibold tracking-tight text-foreground">
                {t('public.landing.servicesTitle')}
              </h2>
            </div>
            <Button variant="outline" asChild>
              <Link to="/services">{t('public.landing.allServices')}</Link>
            </Button>
          </div>

          <div className="mt-10 grid gap-6 md:grid-cols-3">
            {displayServices.map((service) => {
              const Icon = resolvePublicIcon(service.iconName)
              return (
                <Card key={service.id} className="surface-hairline text-start">
                  <CardHeader>
                    <span className="mb-2 flex size-10 items-center justify-center rounded-lg bg-accent text-primary">
                      <Icon className="size-5" aria-hidden="true" />
                    </span>
                    <CardTitle className="text-lg">{service.title}</CardTitle>
                    <CardDescription>{service.shortDescription}</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-2">
                    {service.deliverables.slice(0, 3).map((item) => (
                      <div
                        key={item}
                        className="flex items-start gap-2 text-xs text-muted-foreground"
                      >
                        <CheckCircle2
                          className="mt-0.5 size-3.5 shrink-0 text-primary"
                          aria-hidden="true"
                        />
                        <span>{item}</span>
                      </div>
                    ))}
                  </CardContent>
                </Card>
              )
            })}
          </div>
        </motion.section>
      ) : null}

      {/* 7. Other Vertical Products Section */}
      {otherProducts.length > 0 ? (
        <motion.section
          initial={{ opacity: 0, y: 16 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={SECTION_VIEWPORT}
          transition={{ duration: 0.35 }}
          className="border-t bg-muted/30"
        >
          <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 sm:py-20 lg:px-8">
            <div className="max-w-2xl space-y-2 text-start">
              <p className="text-xs font-semibold tracking-wider text-primary uppercase">
                {t('public.landing.verticalsEyebrow')}
              </p>
              <h2 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
                {t('public.landing.verticalsTitle')}
              </h2>
              <p className="text-sm text-muted-foreground">
                {t('public.landing.verticalsSubtitle')}
              </p>
            </div>

            <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {otherProducts.map((product) => {
                const firstFeature = product.highlightedFeatures[0]
                const Icon = resolvePublicIcon(firstFeature?.iconName ?? 'Building2')
                return (
                  <Link
                    key={product.id}
                    to="/products/$slug"
                    params={{ slug: product.slug }}
                    className="surface-hairline group flex flex-col justify-between rounded-xl bg-card p-5 text-start transition-shadow hover:shadow-md"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex size-9 items-center justify-center rounded-lg bg-accent text-primary">
                          <Icon className="size-4" aria-hidden="true" />
                        </span>
                        <StatusBadge status={product.status} />
                      </div>
                      <h3 className="mt-4 text-base font-semibold text-foreground group-hover:text-primary">
                        {product.name}
                      </h3>
                      <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                        {product.shortDescription}
                      </p>
                    </div>
                    <span className="mt-4 inline-flex items-center text-xs font-medium text-primary">
                      {t('public.landing.viewProductDetails')}
                      <ArrowRight className="ms-1 size-3.5 rtl:rotate-180" aria-hidden="true" />
                    </span>
                  </Link>
                )
              })}
            </div>
          </div>
        </motion.section>
      ) : null}

      {/* 8. Bottom Inquiry & Workspace Request CTA Section */}
      <section className="mx-auto max-w-7xl px-4 py-16 sm:px-6 sm:py-20 lg:px-8">
        <div className="grid gap-8 lg:grid-cols-12 lg:items-start">
          <div className="surface-hairline flex flex-col justify-between gap-6 rounded-2xl bg-gradient-to-br from-accent/80 via-card to-muted p-8 sm:p-10 lg:col-span-5">
            <div className="space-y-3 text-start">
              <div className="inline-flex items-center gap-2 text-xs font-semibold tracking-wider text-primary uppercase">
                <Building2 className="size-4" aria-hidden="true" />
                <span>{t('public.landing.ctaEyebrow')}</span>
              </div>
              <h2 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
                {t('public.landing.ctaTitle')}
              </h2>
              <p className="text-sm leading-relaxed text-muted-foreground">
                {t('public.landing.ctaBody')}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <Button size="lg" asChild>
                <a href="/request-workspace">
                  {siteSettings.heroPrimaryCtaLabel}
                  <ArrowRight className="ms-2 size-4 rtl:rotate-180" aria-hidden="true" />
                </a>
              </Button>
              <Button size="lg" variant="outline" asChild>
                <a href="/contact">{t('public.landing.fullContactPage')}</a>
              </Button>
            </div>
          </div>

          <div className="lg:col-span-7">
            <PublicInquiryForm defaultType="demo" compact />
          </div>
        </div>
      </section>
    </MotionConfig>
  )
}
