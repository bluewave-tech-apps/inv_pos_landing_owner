import { useState } from 'react'
import { createFileRoute } from '@tanstack/react-router'
import { ArrowRight, Check, Minus, Sparkles, Truck } from 'lucide-react'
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import type { PublicPlanDTO } from '@/features/public/types'
import { DEFAULT_LOCALE, translate, translateInterval, useI18n } from '@/i18n'
import { formatCurrency, formatNumber } from '@/lib/format'
import { getPublicPricingCatalog } from '@/server/functions/public'

export const Route = createFileRoute('/_public/pricing')({
  loader: async ({ context }) => {
    const catalog = await getPublicPricingCatalog({ data: { locale: context.locale } })
    return { ...catalog, locale: context.locale }
  },
  head: ({ loaderData }) => {
    const locale = loaderData?.locale ?? DEFAULT_LOCALE
    return {
      meta: [
        { title: translate(locale, 'public.seo.pricingTitle') },
        {
          name: 'description',
          content: translate(locale, 'public.seo.pricingDescription'),
        },
        { property: 'og:title', content: translate(locale, 'public.seo.pricingTitle') },
        {
          property: 'og:description',
          content: translate(locale, 'public.seo.pricingOgDescription'),
        },
        { property: 'og:type', content: 'website' },
      ],
    }
  },
  component: PricingPage,
})

function findPlanPrice(plan: PublicPlanDTO, intervalCode: string, currencyCode: string) {
  return (
    plan.prices.find(
      (p) => p.billingIntervalCode === intervalCode && p.currencyCode === currencyCode,
    ) ??
    plan.prices.find((p) => p.billingIntervalCode === intervalCode) ??
    plan.prices[0] ??
    null
  )
}

function PricingPage() {
  const data = Route.useLoaderData()
  const { locale, t } = useI18n()
  const [selectedInterval, setSelectedInterval] = useState<string>(data.selectedInterval)

  // Collect all unique feature codes and limit codes across published plans
  const featureRowsMap = new Map<
    string,
    { code: string; name: string; categoryName: string | null }
  >()
  const limitRowsMap = new Map<string, { code: string; name: string; defaultUnit: string | null }>()

  for (const plan of data.plans) {
    for (const f of plan.features) {
      if (!featureRowsMap.has(f.code)) {
        featureRowsMap.set(f.code, {
          code: f.code,
          name: f.name,
          categoryName: f.categoryName,
        })
      }
    }
    for (const l of plan.limits) {
      if (!limitRowsMap.has(l.code)) {
        limitRowsMap.set(l.code, {
          code: l.code,
          name: l.name,
          defaultUnit: l.defaultUnit,
        })
      }
    }
  }

  const featureRows = Array.from(featureRowsMap.values())
  const limitRows = Array.from(limitRowsMap.values())
  const hasAnnual = data.availableIntervals.includes('annual')
  const hasMonthly = data.availableIntervals.includes('monthly')

  return (
    <div className="mx-auto max-w-7xl px-4 py-14 sm:px-6 sm:py-20 lg:px-8">
      {/* Header + Billing Cadence Toggle */}
      <div className="flex flex-col items-start justify-between gap-6 lg:flex-row lg:items-end">
        <div className="max-w-2xl space-y-3 text-start">
          <Badge variant="outline" className="border-primary/30 bg-accent text-accent-foreground">
            <Sparkles className="me-1.5 size-3.5" aria-hidden="true" />
            {t('public.pricing.badge')}
          </Badge>
          <h1 className="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
            {t('public.pricing.title')}
          </h1>
          <p className="text-base text-muted-foreground">
            {t('public.pricing.subtitle', { currency: data.selectedCurrency })}
          </p>
        </div>

        <div className="flex flex-col items-start gap-2 sm:items-end">
          <div
            role="group"
            aria-label={t('public.pricing.intervalGroupAria')}
            className="inline-flex rounded-lg border bg-muted p-1"
          >
            {data.availableIntervals.map((interval) => (
              <button
                key={interval}
                type="button"
                onClick={() => setSelectedInterval(interval)}
                className={`rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors ${
                  selectedInterval === interval
                    ? 'bg-background text-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {translateInterval(locale, interval)}
              </button>
            ))}
          </div>
          {hasMonthly && hasAnnual ? (
            <p className="text-xs font-medium text-success">{t('public.pricing.annualSavings')}</p>
          ) : null}
        </div>
      </div>

      {/* Plan Cards */}
      <div className="mt-10 grid gap-6 lg:grid-cols-3">
        {data.plans.map((plan) => {
          const price = findPlanPrice(plan, selectedInterval, data.selectedCurrency)
          return (
            <Card
              key={plan.id}
              className={`surface-hairline flex flex-col justify-between ${
                plan.isFeatured ? 'border-primary ring-1 ring-primary/25' : ''
              }`}
            >
              <CardHeader className="space-y-3 text-start">
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="text-xl">{plan.name}</CardTitle>
                  <div className="flex items-center gap-2">
                    <Badge variant="outline" className="font-mono text-[11px] tabular-nums">
                      v{plan.versionNumber}
                    </Badge>
                    {plan.isFeatured ? <Badge>{t('public.pricing.recommended')}</Badge> : null}
                  </div>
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
                      {t('public.pricing.contactForQuote')}
                    </p>
                  )}
                  {plan.trialDays > 0 ? (
                    <p className="mt-1 text-xs font-medium text-primary tabular-nums">
                      {t('public.pricing.trialIncluded', { days: plan.trialDays })}
                    </p>
                  ) : null}
                </div>
              </CardHeader>

              <CardContent className="space-y-4 text-start">
                <div className="space-y-2 border-t pt-4">
                  {plan.limits.map((limit) => (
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
                  {plan.features.map((feat) => (
                    <div
                      key={feat.featureId}
                      className="flex items-center justify-between gap-2 text-xs"
                    >
                      <span className="flex items-center gap-2">
                        {feat.isEnabled ? (
                          <Check className="size-3.5 shrink-0 text-success" aria-hidden="true" />
                        ) : (
                          <Minus
                            className="size-3.5 shrink-0 text-muted-foreground/50"
                            aria-hidden="true"
                          />
                        )}
                        <span
                          className={
                            feat.isEnabled ? 'text-foreground' : 'text-muted-foreground/70'
                          }
                        >
                          {feat.name}
                        </span>
                      </span>
                      {feat.displayLabel ? (
                        <span className="text-[11px] text-muted-foreground">
                          {feat.displayLabel}
                        </span>
                      ) : null}
                    </div>
                  ))}
                </div>
              </CardContent>

              <CardFooter className="border-t pt-4">
                <Button
                  variant={plan.isFeatured ? 'default' : 'outline'}
                  className="w-full"
                  asChild
                >
                  <a href={`/request-workspace?plan=${encodeURIComponent(plan.slug)}`}>
                    {t('public.pricing.choosePlan', { name: plan.name })}
                    <ArrowRight className="ms-2 size-4 rtl:rotate-180" aria-hidden="true" />
                  </a>
                </Button>
              </CardFooter>
            </Card>
          )
        })}
      </div>

      {/* Full Feature & Quantitative Limit Comparison Table */}
      {data.plans.length > 0 && (limitRows.length > 0 || featureRows.length > 0) ? (
        <section className="mt-16 text-start">
          <h2 className="text-2xl font-semibold tracking-tight text-foreground">
            {t('public.pricing.matrixTitle')}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">{t('public.pricing.matrixSubtitle')}</p>

          <div className="surface-hairline mt-6 overflow-hidden rounded-xl bg-card">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-[36%] text-start">
                    {t('public.pricing.capabilityHeader')}
                  </TableHead>
                  {data.plans.map((plan) => (
                    <TableHead key={plan.id} className="text-start font-semibold text-foreground">
                      {plan.name}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {limitRows.map((limitRow) => (
                  <TableRow key={limitRow.code}>
                    <TableCell className="font-medium text-foreground">{limitRow.name}</TableCell>
                    {data.plans.map((plan) => {
                      const match = plan.limits.find((l) => l.code === limitRow.code)
                      return (
                        <TableCell key={plan.id} className="tabular-nums">
                          {!match ? (
                            <span className="text-muted-foreground">&mdash;</span>
                          ) : match.isUnlimited ? (
                            <Badge variant="success">{t('common.units.unlimited')}</Badge>
                          ) : (
                            <span className="font-medium text-foreground">
                              {formatNumber(match.limitValue ?? 0, locale)}{' '}
                              {match.defaultUnit ?? limitRow.defaultUnit ?? ''}
                            </span>
                          )}
                        </TableCell>
                      )
                    })}
                  </TableRow>
                ))}
                {featureRows.map((featRow) => (
                  <TableRow key={featRow.code}>
                    <TableCell className="font-medium text-foreground">{featRow.name}</TableCell>
                    {data.plans.map((plan) => {
                      const match = plan.features.find((f) => f.code === featRow.code)
                      return (
                        <TableCell key={plan.id}>
                          {match?.isEnabled ? (
                            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-success">
                              <Check className="size-4" aria-hidden="true" />
                              <span>
                                {match.displayLabel ??
                                  match.tierValue ??
                                  t('public.pricing.included')}
                              </span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                              <Minus className="size-4" aria-hidden="true" />
                              <span>{match?.displayLabel ?? t('public.pricing.notIncluded')}</span>
                            </span>
                          )}
                        </TableCell>
                      )
                    })}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </section>
      ) : null}

      {/* Optional Add-ons */}
      {data.addons.length > 0 ? (
        <section className="mt-16 text-start">
          <h2 className="text-2xl font-semibold tracking-tight text-foreground">
            {t('public.pricing.addonsTitle')}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">{t('public.pricing.addonsSubtitle')}</p>

          <div className="mt-6 grid gap-5 md:grid-cols-3">
            {data.addons.map((addon) => {
              const addonPrice =
                addon.prices.find(
                  (p) =>
                    p.billingIntervalCode === selectedInterval &&
                    p.currencyCode === data.selectedCurrency,
                ) ??
                addon.prices.find((p) => p.billingIntervalCode === selectedInterval) ??
                addon.prices[0] ??
                null

              return (
                <Card key={addon.id} className="surface-hairline">
                  <CardHeader>
                    <CardTitle className="text-base">{addon.name}</CardTitle>
                    {addon.description ? (
                      <CardDescription>{addon.description}</CardDescription>
                    ) : null}
                  </CardHeader>
                  <CardContent className="flex items-baseline justify-between border-t pt-4">
                    {addonPrice ? (
                      <span className="text-xl font-semibold text-foreground tabular-nums">
                        {formatCurrency(addonPrice.unitAmount, addonPrice.currencyCode, locale)}
                        <span className="ms-1 text-xs font-normal text-muted-foreground">
                          / {translateInterval(locale, addonPrice.billingIntervalCode)}
                        </span>
                      </span>
                    ) : (
                      <span className="text-sm font-medium text-muted-foreground">
                        {t('public.pricing.customLabel')}
                      </span>
                    )}
                    {addon.quantityIncrement !== null ? (
                      <Badge variant="secondary" className="tabular-nums">
                        {t('common.units.unitsCount', {
                          count: formatNumber(addon.quantityIncrement, locale),
                        })}
                      </Badge>
                    ) : null}
                  </CardContent>
                </Card>
              )
            })}
          </div>
        </section>
      ) : null}

      {/* Built-In Shipping & Usage Metering Preview */}
      <section className="mt-16 rounded-2xl border bg-muted/50 p-8 text-start">
        <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-semibold tracking-wider text-primary uppercase">
              <Truck className="size-4" aria-hidden="true" />
              <span>{t('public.pricing.shippingEyebrow')}</span>
            </div>
            <h2 className="text-xl font-semibold text-foreground">
              {data.siteSettings.shippingHighlight.title}
            </h2>
            <p className="text-sm text-muted-foreground">
              {data.siteSettings.shippingHighlight.subtitle}
            </p>
          </div>
          <Button asChild>
            <a href="/request-workspace">{t('public.pricing.requestCustomQuote')}</a>
          </Button>
        </div>

        <div className="mt-6 grid gap-4 md:grid-cols-3">
          {data.usagePreview.map((item) => (
            <div key={item.code} className="surface-hairline rounded-xl bg-card p-5">
              <p className="text-xs font-semibold text-primary">{item.unit}</p>
              <h3 className="mt-1 text-sm font-semibold text-foreground">{item.title}</h3>
              <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">{item.summary}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}
