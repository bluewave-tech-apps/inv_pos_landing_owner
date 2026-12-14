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
import { toSafeHttpUrl } from '@/lib/url-safety'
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
      {/* 1. Obsidian Editorial Hero (Sanity dark stage + Semrush telemetry card) */}
      <section className="surface-editorial-dark relative overflow-hidden border-b border-editorial-border">
        <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 sm:py-24 lg:px-8 lg:py-28">
          <div className="grid items-center gap-12 lg:grid-cols-12">
            <motion.div
              initial={false}
              animate={{ opacity: 1, y: 0 }}
              className="space-y-6 text-start lg:col-span-7"
            >
              <div className="inline-flex items-center gap-2 rounded-full border border-editorial-border bg-editorial-surface/90 px-3.5 py-1.5">
                <span className="size-2 rounded-full bg-primary" aria-hidden="true" />
                <Sparkles className="size-3.5 text-primary" aria-hidden="true" />
                <span className="mono-eyebrow text-editorial-foreground">
                  {siteSettings.heroBadge}
                </span>
              </div>

              <h1 className="display-heading text-4xl font-semibold text-editorial-foreground sm:text-5xl lg:text-6xl">
                {siteSettings.heroTitle}
              </h1>

              <p className="max-w-2xl text-base leading-relaxed text-editorial-muted sm:text-lg">
                {siteSettings.heroSubtitle}
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-2">
                <Button size="lg" pill asChild>
                  <a href="/request-workspace">
                    {siteSettings.heroPrimaryCtaLabel}
                    <ArrowRight className="ms-2 size-4 rtl:rotate-180" aria-hidden="true" />
                  </a>
                </Button>
                <Button
                  size="lg"
                  pill
                  variant="outline"
                  className="border-editorial-border bg-editorial-surface/70 text-editorial-foreground hover:bg-editorial-card hover:text-editorial-foreground"
                  asChild
                >
                  <Link to="/products" search={{ category: undefined }}>
                    {siteSettings.heroSecondaryCtaLabel}
                  </Link>
                </Button>
              </div>

              <div className="flex flex-wrap items-center gap-x-6 gap-y-2 pt-4 text-xs font-medium text-editorial-muted">
                <span className="flex items-center gap-1.5">
                  <CheckCircle2 className="size-4 text-success" aria-hidden="true" />
                  {t('public.landing.trustTrial')}
                </span>
                <span className="flex items-center gap-1.5">
                  <ShieldCheck className="size-4 text-primary" aria-hidden="true" />
                  {t('public.landing.trustIsolation')}
                </span>
                <span className="flex items-center gap-1.5">
                  <Truck className="size-4 text-brand-violet" aria-hidden="true" />
                  {t('public.landing.trustShipping')}
                </span>
              </div>
            </motion.div>

            {/* Studio-style dark telemetry card */}
            <div className="lg:col-span-5">
              <div className="overflow-hidden rounded-xl border border-editorial-border bg-editorial-surface shadow-2xl">
                <div className="flex items-center justify-between border-b border-editorial-border bg-editorial-card/70 px-5 py-3.5">
                  <div className="flex items-center gap-2">
                    <span className="size-2.5 rounded-full bg-primary" aria-hidden="true" />
                    <span className="mono-eyebrow text-editorial-muted">
                      {t('public.landing.stackEyebrow')}
                    </span>
                  </div>
                  <Badge className="border-success/30 bg-success/15 font-mono text-[10px] text-success uppercase">
                    {t('public.landing.stackLiveBadge')}
                  </Badge>
                </div>

                <div className="p-5 sm:p-6">
                  <p className="text-base font-semibold text-editorial-foreground">
                    {t('public.landing.stackTitle', { brandName: siteSettings.brandName })}
                  </p>

                  <dl className="mt-5 grid grid-cols-2 gap-3.5">
                    <div className="rounded-md border border-editorial-border bg-editorial-canvas/80 p-3.5">
                      <dt className="mono-eyebrow text-[10px] text-editorial-muted">
                        {t('public.landing.statProducts')}
                      </dt>
                      <dd className="mt-1.5 text-2xl font-semibold text-editorial-foreground tabular-nums">
                        {formatNumber(data.allProducts.length, locale)}
                      </dd>
                    </div>
                    <div className="rounded-md border border-editorial-border bg-editorial-canvas/80 p-3.5">
                      <dt className="mono-eyebrow text-[10px] text-editorial-muted">
                        {t('public.landing.statPlans')}
                      </dt>
                      <dd className="mt-1.5 text-2xl font-semibold text-editorial-foreground tabular-nums">
                        {formatNumber(plans.length, locale)}
                      </dd>
                    </div>
                    <div className="rounded-md border border-editorial-border bg-editorial-canvas/80 p-3.5">
                      <dt className="mono-eyebrow text-[10px] text-editorial-muted">
                        {t('public.landing.statShipping')}
                      </dt>
                      <dd className="mt-1.5 text-sm font-semibold text-primary">
                        {t('public.landing.statShippingValue')}
                      </dd>
                    </div>
                    <div className="rounded-md border border-editorial-border bg-editorial-canvas/80 p-3.5">
                      <dt className="mono-eyebrow text-[10px] text-editorial-muted">
                        {t('public.landing.statCurrency')}
                      </dt>
                      <dd className="mt-1.5 text-sm font-semibold text-editorial-foreground">
                        {t('public.landing.statCurrencyValue')}
                      </dd>
                    </div>
                  </dl>

                  <div className="mt-4 rounded-md border border-primary/30 bg-primary/10 p-4 text-start">
                    <p className="text-xs font-semibold text-primary">
                      {t('public.landing.stackCalloutTitle')}
                    </p>
                    <p className="mt-1 text-xs leading-relaxed text-editorial-muted">
                      {t('public.landing.stackCalloutBody')}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 2. Featured Products Section (Crisp light editorial band) */}
      <motion.section
        initial={{ opacity: 0, y: 16 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={SECTION_VIEWPORT}
        transition={{ duration: 0.35 }}
        className="mx-auto max-w-7xl px-4 py-16 sm:px-6 sm:py-24 lg:px-8"
      >
        <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-end">
          <div className="max-w-2xl space-y-2 text-start">
            <p className="mono-eyebrow text-primary">{t('public.landing.coreAppsEyebrow')}</p>
            <h2 className="display-heading text-3xl font-semibold text-foreground sm:text-4xl">
              {t('public.landing.coreAppsTitle')}
            </h2>
            <p className="text-base text-muted-foreground">
              {t('public.landing.coreAppsSubtitle')}
            </p>
          </div>
          <Button variant="outline" pill asChild>
            <Link to="/products" search={{ category: undefined }}>
              {t('public.landing.viewAllProducts')}
              <ArrowRight className="ms-2 size-4 rtl:rotate-180" aria-hidden="true" />
            </Link>
          </Button>
        </div>

        <div className="mt-10 grid gap-5 md:grid-cols-2 lg:grid-cols-4">
          {featuredProducts.map((product) => {
            const firstFeature = product.highlightedFeatures[0]
            const Icon = resolvePublicIcon(
              firstFeature?.iconName ??
                (product.productType === 'shipping_platform' ? 'Truck' : 'Layers'),
            )

            return (
              <Card
                key={product.id}
                className="group flex flex-col justify-between rounded-xl transition-all hover:border-primary/40 hover:shadow-md"
              >
                <CardHeader className="space-y-3 text-start">
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex size-10 items-center justify-center rounded-lg bg-accent text-primary transition-colors group-hover:bg-primary group-hover:text-primary-foreground">
                      <Icon className="size-5" aria-hidden="true" />
                    </span>
                    <StatusBadge status={product.status} />
                  </div>
                  <div>
                    {product.category ? (
                      <p className="mono-eyebrow text-[10px] text-muted-foreground">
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
                      <ArrowRight
                        className="size-4 shrink-0 text-primary rtl:rotate-180"
                        aria-hidden="true"
                      />
                    </Link>
                  </Button>
                </CardFooter>
              </Card>
            )
          })}
        </div>
      </motion.section>

      {/* 3. Built-In Shipping & Delivery Pipeline (Obsidian Dark Band) */}
      <motion.section
        initial={{ opacity: 0, y: 16 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={SECTION_VIEWPORT}
        transition={{ duration: 0.35 }}
        className="surface-editorial-dark border-y border-editorial-border"
      >
        <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 sm:py-24 lg:px-8">
          <div className="grid items-center gap-12 lg:grid-cols-12">
            <div className="space-y-6 text-start lg:col-span-7">
              <Badge className="rounded-full bg-primary text-white">
                <Truck className="me-1.5 size-3.5" aria-hidden="true" />
                {t('public.landing.shippingBadge')}
              </Badge>
              <h2 className="display-heading text-3xl font-semibold text-editorial-foreground sm:text-4xl">
                {siteSettings.shippingHighlight.title}
              </h2>
              <p className="max-w-2xl text-base leading-relaxed text-editorial-muted">
                {siteSettings.shippingHighlight.subtitle}
              </p>

              <ul className="space-y-3 pt-2">
                {siteSettings.shippingHighlight.highlights.map((item) => (
                  <li
                    key={item}
                    className="flex items-start gap-3 text-sm text-editorial-foreground/90"
                  >
                    <CheckCircle2
                      className="mt-0.5 size-4 shrink-0 text-primary"
                      aria-hidden="true"
                    />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>

              <div className="flex flex-wrap items-center gap-3 pt-3">
                {shippingProduct ? (
                  <Button variant="editorial" pill asChild>
                    <Link to="/products/$slug" params={{ slug: shippingProduct.slug }}>
                      {t('public.landing.exploreShipping')}
                      <ArrowRight className="ms-2 size-4 rtl:rotate-180" aria-hidden="true" />
                    </Link>
                  </Button>
                ) : null}
                <Button
                  variant="outline"
                  pill
                  className="border-editorial-border bg-editorial-surface text-editorial-foreground hover:bg-editorial-card hover:text-editorial-foreground"
                  asChild
                >
                  <Link to="/pricing">{t('public.landing.viewShipmentAllowances')}</Link>
                </Button>
              </div>
            </div>

            <div className="lg:col-span-5">
              <div className="rounded-xl border border-editorial-border bg-editorial-surface p-6">
                <p className="mono-eyebrow text-primary">{t('public.landing.pipelineEyebrow')}</p>
                <div className="mt-5 space-y-3.5">
                  <div className="rounded-lg border border-editorial-border bg-editorial-canvas/80 p-4">
                    <div className="flex items-center justify-between gap-2 text-sm font-medium">
                      <span className="flex items-center gap-2 text-editorial-foreground">
                        <span className="font-mono text-xs text-primary">01</span>
                        <span>{t('public.landing.pipeline1Title')}</span>
                      </span>
                      <span className="rounded bg-primary/15 px-2 py-0.5 font-mono text-[11px] text-primary tabular-nums">
                        {t('public.landing.pipeline1Badge')}
                      </span>
                    </div>
                    <p className="mt-1.5 text-xs text-editorial-muted">
                      {t('public.landing.pipeline1Body')}
                    </p>
                  </div>

                  <div className="rounded-lg border border-editorial-border bg-editorial-canvas/80 p-4">
                    <div className="flex items-center justify-between gap-2 text-sm font-medium">
                      <span className="flex items-center gap-2 text-editorial-foreground">
                        <span className="font-mono text-xs text-brand-violet">02</span>
                        <span>{t('public.landing.pipeline2Title')}</span>
                      </span>
                      <span
                        className="rounded bg-brand-violet/20 px-2 py-0.5 font-mono text-[11px] text-purple-300 tabular-nums"
                        dir="ltr"
                      >
                        {t('public.landing.pipeline2Badge')}
                      </span>
                    </div>
                    <p className="mt-1.5 text-xs text-editorial-muted">
                      {t('public.landing.pipeline2Body')}
                    </p>
                  </div>

                  <div className="rounded-lg border border-editorial-border bg-editorial-canvas/80 p-4">
                    <div className="flex items-center justify-between gap-2 text-sm font-medium">
                      <span className="flex items-center gap-2 text-editorial-foreground">
                        <span className="font-mono text-xs text-success">03</span>
                        <span>{t('public.landing.pipeline3Title')}</span>
                      </span>
                      <span
                        className="rounded bg-success/15 px-2 py-0.5 font-mono text-[11px] text-success tabular-nums"
                        dir="ltr"
                      >
                        {t('public.landing.pipeline3Badge')}
                      </span>
                    </div>
                    <p className="mt-1.5 text-xs text-editorial-muted">
                      {t('public.landing.pipeline3Body')}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </motion.section>

      {/* 4. Pricing Comparison Section (Sanity inverted featured card) */}
      <motion.section
        initial={{ opacity: 0, y: 16 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={SECTION_VIEWPORT}
        transition={{ duration: 0.35 }}
        className="mx-auto max-w-7xl px-4 py-16 sm:px-6 sm:py-24 lg:px-8"
      >
        <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-end">
          <div className="max-w-2xl space-y-2 text-start">
            <p className="mono-eyebrow text-primary">{t('public.landing.pricingEyebrow')}</p>
            <h2 className="display-heading text-3xl font-semibold text-foreground sm:text-4xl">
              {t('public.landing.pricingTitle')}
            </h2>
            <p className="text-base text-muted-foreground">{t('public.landing.pricingSubtitle')}</p>
          </div>

          <fieldset
            aria-label={t('public.landing.cadenceAriaLabel')}
            className="inline-flex rounded-full border bg-muted p-1"
          >
            <button
              type="button"
              onClick={() => setBillingInterval('monthly')}
              className={`rounded-full px-4 py-1.5 text-xs font-medium transition-colors ${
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
              className={`rounded-full px-4 py-1.5 text-xs font-medium transition-colors ${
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
            const inverted = plan.isFeatured
            return (
              <Card
                key={plan.id}
                className={`flex flex-col justify-between rounded-xl ${
                  inverted
                    ? 'border-editorial-border bg-editorial-canvas text-editorial-foreground shadow-xl dark:border-primary/50 dark:bg-editorial-surface'
                    : ''
                }`}
              >
                <CardHeader className="space-y-3 text-start">
                  <div className="flex items-center justify-between gap-2">
                    <CardTitle className={`text-xl ${inverted ? 'text-editorial-foreground' : ''}`}>
                      {plan.name}
                    </CardTitle>
                    {inverted ? (
                      <Badge className="rounded-full bg-primary text-white">
                        {t('public.landing.mostPopular')}
                      </Badge>
                    ) : null}
                  </div>
                  <CardDescription className={inverted ? 'text-editorial-muted' : undefined}>
                    {plan.description}
                  </CardDescription>
                  <div className="pt-2">
                    {price ? (
                      <div className="flex items-baseline gap-1.5">
                        <span
                          className={`text-3xl font-semibold tabular-nums ${
                            inverted ? 'text-editorial-foreground' : 'text-foreground'
                          }`}
                        >
                          {formatCurrency(price.unitAmount, price.currencyCode, locale)}
                        </span>
                        <span
                          className={`text-xs ${
                            inverted ? 'text-editorial-muted' : 'text-muted-foreground'
                          }`}
                        >
                          / {price.billingIntervalName}
                        </span>
                      </div>
                    ) : (
                      <p
                        className={`text-lg font-semibold ${
                          inverted ? 'text-editorial-foreground' : 'text-foreground'
                        }`}
                      >
                        {t('public.landing.customPricing')}
                      </p>
                    )}
                    {plan.trialDays > 0 ? (
                      <p className="mt-1 font-mono text-xs font-medium text-primary tabular-nums">
                        {t('public.landing.trialIncluded', { days: plan.trialDays })}
                      </p>
                    ) : null}
                  </div>
                </CardHeader>

                <CardContent className="space-y-3 text-start">
                  <div
                    className={`space-y-2 border-t pt-4 ${
                      inverted ? 'border-editorial-border' : ''
                    }`}
                  >
                    {plan.limits.slice(0, 4).map((limit) => (
                      <div
                        key={limit.featureId}
                        className="flex items-center justify-between text-xs"
                      >
                        <span
                          className={inverted ? 'text-editorial-muted' : 'text-muted-foreground'}
                        >
                          {limit.name}
                        </span>
                        <span
                          className={`font-mono font-semibold tabular-nums ${
                            inverted ? 'text-editorial-foreground' : 'text-foreground'
                          }`}
                        >
                          {limit.isUnlimited
                            ? t('common.units.unlimited')
                            : `${formatNumber(limit.limitValue ?? 0, locale)} ${limit.defaultUnit ?? ''}`.trim()}
                        </span>
                      </div>
                    ))}
                  </div>
                  <div
                    className={`space-y-2 border-t pt-4 ${
                      inverted ? 'border-editorial-border' : ''
                    }`}
                  >
                    {plan.features
                      .filter((f) => f.isEnabled)
                      .slice(0, 4)
                      .map((feat) => (
                        <div key={feat.featureId} className="flex items-center gap-2 text-xs">
                          <Check className="size-3.5 shrink-0 text-success" aria-hidden="true" />
                          <span
                            className={
                              inverted ? 'text-editorial-foreground/90' : 'text-foreground'
                            }
                          >
                            {feat.name}
                          </span>
                        </div>
                      ))}
                  </div>
                </CardContent>

                <CardFooter
                  className={`flex gap-2 border-t pt-4 ${
                    inverted ? 'border-editorial-border' : ''
                  }`}
                >
                  <Button
                    variant={inverted ? 'default' : 'outline'}
                    pill
                    className={
                      inverted
                        ? 'w-full'
                        : 'w-full hover:border-primary/40 hover:bg-accent hover:text-accent-foreground'
                    }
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

      {/* 5. Approved Public Customers Section */}
      {siteSettings.showPublicCustomers && publicCustomers.length > 0 ? (
        <motion.section
          initial={{ opacity: 0, y: 16 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={SECTION_VIEWPORT}
          transition={{ duration: 0.35 }}
          className="border-y bg-muted/50"
        >
          <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 sm:py-20 lg:px-8">
            <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-end">
              <div className="space-y-2 text-start">
                <p className="mono-eyebrow text-primary">{t('public.landing.customersEyebrow')}</p>
                <h2 className="display-heading text-2xl font-semibold text-foreground sm:text-3xl">
                  {t('public.landing.customersTitle')}
                </h2>
              </div>
              <Badge variant="mono" className="tabular-nums">
                {t('public.landing.customersBadge', {
                  count: formatNumber(publicReferenceCount, locale),
                })}
              </Badge>
            </div>

            <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {publicCustomers.map((customer) => {
                const safeLogoUrl = toSafeHttpUrl(customer.logoUrl)
                const safeWebsiteUrl = toSafeHttpUrl(customer.publicWebsiteUrl)
                return (
                <div
                  key={customer.id}
                  className="surface-hairline flex items-center justify-between gap-4 rounded-xl bg-card p-5 text-start"
                >
                  <div className="flex items-center gap-3.5">
                    {safeLogoUrl ? (
                      <img
                        src={safeLogoUrl}
                        alt={customer.companyName}
                        className="size-10 rounded-lg border object-contain p-1"
                      />
                    ) : (
                      <span className="flex size-10 items-center justify-center rounded-lg bg-brand-violet-soft font-mono text-xs font-semibold text-brand-violet">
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
                      className="text-muted-foreground transition-colors hover:text-primary"
                    >
                      <ExternalLink className="size-4 rtl:-scale-x-100" aria-hidden="true" />
                    </a>
                  ) : null}
                </div>
                )
              })}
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
              <p className="mono-eyebrow text-primary">{t('public.landing.servicesEyebrow')}</p>
              <h2 className="display-heading text-3xl font-semibold text-foreground">
                {t('public.landing.servicesTitle')}
              </h2>
            </div>
            <Button variant="outline" pill asChild>
              <Link to="/services">{t('public.landing.allServices')}</Link>
            </Button>
          </div>

          <div className="mt-10 grid gap-6 md:grid-cols-3">
            {displayServices.map((service) => {
              const Icon = resolvePublicIcon(service.iconName)
              return (
                <Card key={service.id} className="rounded-xl text-start">
                  <CardHeader>
                    <span className="mb-2 flex size-10 items-center justify-center rounded-lg bg-brand-violet-soft text-brand-violet">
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
          className="border-t bg-muted/40"
        >
          <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 sm:py-20 lg:px-8">
            <div className="max-w-2xl space-y-2 text-start">
              <p className="mono-eyebrow text-primary">{t('public.landing.verticalsEyebrow')}</p>
              <h2 className="display-heading text-2xl font-semibold text-foreground sm:text-3xl">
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
                    className="surface-hairline group flex flex-col justify-between rounded-xl bg-card p-5 text-start transition-all hover:border-primary/40 hover:shadow-md"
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
          <div className="surface-editorial-dark flex flex-col justify-between gap-6 rounded-2xl border border-editorial-border p-8 sm:p-10 lg:col-span-5">
            <div className="space-y-3 text-start">
              <div className="inline-flex items-center gap-2 text-primary">
                <Building2 className="size-4" aria-hidden="true" />
                <span className="mono-eyebrow">{t('public.landing.ctaEyebrow')}</span>
              </div>
              <h2 className="display-heading text-2xl font-semibold text-editorial-foreground sm:text-3xl">
                {t('public.landing.ctaTitle')}
              </h2>
              <p className="text-sm leading-relaxed text-editorial-muted">
                {t('public.landing.ctaBody')}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <Button size="lg" pill asChild>
                <a href="/request-workspace">
                  {siteSettings.heroPrimaryCtaLabel}
                  <ArrowRight className="ms-2 size-4 rtl:rotate-180" aria-hidden="true" />
                </a>
              </Button>
              <Button
                size="lg"
                pill
                variant="outline"
                className="border-editorial-border bg-editorial-surface text-editorial-foreground hover:bg-editorial-card hover:text-editorial-foreground"
                asChild
              >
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
