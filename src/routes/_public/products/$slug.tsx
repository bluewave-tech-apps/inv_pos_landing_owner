import { createFileRoute, Link } from '@tanstack/react-router'
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ExternalLink,
  Layers,
  PackageCheck,
} from 'lucide-react'
import { EmptyState } from '@/components/blocks/empty-state'
import { StatusBadge } from '@/components/blocks/status-badge'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { PublicIcon } from '@/features/public/public-icon'
import { resolvePublicIcon } from '@/features/public/types'
import { DEFAULT_LOCALE, translate, useI18n } from '@/i18n'
import { formatDate } from '@/lib/format'
import { toSafeHttpUrl } from '@/lib/url-safety'
import { getPublicProductBySlug } from '@/server/functions/public'

export const Route = createFileRoute('/_public/products/$slug')({
  loader: async ({ params, context }) => {
    const product = await getPublicProductBySlug({
      data: { slug: params.slug, locale: context.locale },
    })
    return { product, locale: context.locale }
  },
  head: ({ loaderData }) => {
    const locale = loaderData?.locale ?? DEFAULT_LOCALE
    const product = loaderData?.product
    const title = product
      ? `${product.name} | ${translate(locale, 'common.brand.name')}`
      : translate(locale, 'public.seo.productFallbackTitle')
    const description =
      product?.shortDescription ?? translate(locale, 'public.seo.productFallbackDescription')
    const ogImage =
      toSafeHttpUrl(product?.coverImageUrl) ?? toSafeHttpUrl(product?.logoUrl) ?? undefined

    const meta: Array<Record<string, string>> = [
      { title },
      { name: 'description', content: description },
      { property: 'og:title', content: title },
      { property: 'og:description', content: description },
      { property: 'og:type', content: 'product' },
    ]
    if (ogImage) {
      meta.push({ property: 'og:image', content: ogImage })
    }
    return { meta }
  },
  notFoundComponent: ProductNotFound,
  component: ProductDetailPage,
})

function ProductNotFound() {
  const { t } = useI18n()
  return (
    <div className="mx-auto max-w-3xl px-4 py-20 sm:px-6 lg:px-8">
      <EmptyState
        title={t('public.products.notFoundTitle')}
        description={t('public.products.notFoundDescription')}
        action={
          <Button size="sm" asChild>
            <Link to="/products" search={{ category: undefined }}>
              {t('public.products.browseAll')}
            </Link>
          </Button>
        }
      />
    </div>
  )
}

function ProductDetailPage() {
  const { product } = Route.useLoaderData()
  const { locale, t } = useI18n()
  const firstFeature = product.highlightedFeatures[0]
  const heroIconName =
    firstFeature?.iconName ?? (product.productType === 'shipping_platform' ? 'Truck' : 'Layers')

  return (
    <div>
      {/* Obsidian Product Hero Band */}
      <section className="surface-editorial-dark border-b border-editorial-border">
        <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 sm:py-14 lg:px-8">
          <div className="mb-6">
            <Button
              variant="ghost"
              size="sm"
              className="text-editorial-muted hover:bg-editorial-surface hover:text-editorial-foreground"
              asChild
            >
              <Link to="/products" search={{ category: undefined }}>
                <ArrowLeft className="me-1.5 size-4 rtl:rotate-180" aria-hidden="true" />
                {t('public.products.backToAll')}
              </Link>
            </Button>
          </div>

          <div className="text-start">
            <div className="flex flex-wrap items-center gap-3">
              <span className="flex size-11 items-center justify-center rounded-xl bg-primary text-white">
                <PublicIcon name={heroIconName} className="size-5" aria-hidden="true" />
              </span>
              {product.category ? (
                <Badge
                  variant="outline"
                  className="border-editorial-border bg-editorial-surface text-editorial-foreground"
                >
                  {product.category.name}
                </Badge>
              ) : null}
              <StatusBadge status={product.status} />
              {product.currentVersionTag ? (
                <Badge
                  variant="mono"
                  className="border-editorial-border bg-editorial-surface text-editorial-muted"
                >
                  {product.currentVersionTag}
                </Badge>
              ) : null}
            </div>

            <h1 className="display-heading mt-5 text-3xl font-semibold text-editorial-foreground sm:text-4xl lg:text-5xl">
              {product.name}
            </h1>
            <p className="mt-3 max-w-3xl text-base leading-relaxed text-editorial-muted sm:text-lg">
              {product.detailedDescription ?? product.shortDescription}
            </p>

            <div className="mt-7 flex flex-wrap items-center gap-3">
              <Button size="lg" pill asChild>
                <a href={`/request-workspace?product=${encodeURIComponent(product.slug)}`}>
                  {t('public.products.requestWithProduct', { name: product.name })}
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
                <Link to="/pricing">{t('public.products.viewPricingAllowances')}</Link>
              </Button>
              {toSafeHttpUrl(product.docsUrl) ? (
                <Button
                  size="lg"
                  pill
                  variant="ghost"
                  className="text-editorial-muted hover:bg-editorial-surface hover:text-editorial-foreground"
                  asChild
                >
                  <a
                    href={toSafeHttpUrl(product.docsUrl) ?? '#'}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {t('public.products.documentation')}
                    <ExternalLink className="ms-1.5 size-4 rtl:-scale-x-100" aria-hidden="true" />
                  </a>
                </Button>
              ) : null}
            </div>
          </div>
        </div>
      </section>

      <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 sm:py-16 lg:px-8">
        {/* Modules */}
        {product.modules.length > 0 ? (
          <section className="mt-14 text-start">
            <div className="flex items-center gap-2">
              <PackageCheck className="size-5 text-primary" aria-hidden="true" />
              <h2 className="text-2xl font-semibold tracking-tight text-foreground">
                {t('public.products.modulesHeading')}
              </h2>
            </div>
            <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {product.modules.map((mod) => (
                <Card key={mod.id} className="surface-hairline">
                  <CardHeader className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <CardTitle className="text-base">{mod.name}</CardTitle>
                      <Badge variant={mod.isCore ? 'success' : 'secondary'}>
                        {mod.isCore
                          ? t('public.products.coreBadge')
                          : t('public.products.optionalBadge')}
                      </Badge>
                    </div>
                    {mod.description ? <CardDescription>{mod.description}</CardDescription> : null}
                  </CardHeader>
                </Card>
              ))}
            </div>
          </section>
        ) : null}

        {/* Features */}
        {product.features.length > 0 ? (
          <section className="mt-14 text-start">
            <div className="flex items-center gap-2">
              <Layers className="size-5 text-primary" aria-hidden="true" />
              <h2 className="text-2xl font-semibold tracking-tight text-foreground">
                {t('public.products.capabilitiesHeading')}
              </h2>
            </div>
            <div className="mt-6 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
              {product.features.map((feat) => {
                const Icon = resolvePublicIcon(feat.iconName)
                return (
                  <div key={feat.id} className="surface-hairline rounded-xl bg-card p-5">
                    <div className="flex items-center gap-3">
                      <span className="flex size-9 items-center justify-center rounded-lg bg-accent text-primary">
                        <Icon className="size-4" aria-hidden="true" />
                      </span>
                      <h3 className="text-sm font-semibold text-foreground">{feat.title}</h3>
                    </div>
                    {feat.description ? (
                      <p className="mt-2.5 text-xs leading-relaxed text-muted-foreground">
                        {feat.description}
                      </p>
                    ) : null}
                  </div>
                )
              })}
            </div>
          </section>
        ) : null}

        {/* Screenshots Gallery */}
        {product.screenshots.length > 0 ? (
          <section className="mt-14 text-start">
            <h2 className="text-2xl font-semibold tracking-tight text-foreground">
              {t('public.products.galleryHeading')}
            </h2>
            <div className="mt-6 grid gap-6 md:grid-cols-2">
              {product.screenshots.map((shot) => {
                const safeShotUrl = toSafeHttpUrl(shot.imageUrl)
                return (
                <Card key={shot.id} className="surface-hairline overflow-hidden">
                  <div className="aspect-video w-full bg-muted">
                    {safeShotUrl ? (
                      <img
                        src={safeShotUrl}
                        alt={shot.title}
                        className="size-full object-cover"
                        loading="lazy"
                      />
                    ) : null}
                  </div>
                  <CardHeader>
                    <CardTitle className="text-base">{shot.title}</CardTitle>
                    {shot.caption ? <CardDescription>{shot.caption}</CardDescription> : null}
                  </CardHeader>
                </Card>
                )
              })}
            </div>
          </section>
        ) : null}

        {/* Version Release Notes */}
        {product.versions.length > 0 ? (
          <section className="mt-14 text-start">
            <h2 className="text-2xl font-semibold tracking-tight text-foreground">
              {t('public.products.releaseHistoryHeading')}
            </h2>
            <div className="mt-6 space-y-3">
              {product.versions.map((ver) => (
                <div
                  key={ver.id}
                  className="surface-hairline flex flex-col justify-between gap-2 rounded-xl bg-card p-5 sm:flex-row sm:items-center"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-sm font-semibold text-foreground">
                        {ver.versionTag}
                      </span>
                      {ver.isCurrent ? (
                        <Badge variant="success">{t('public.products.currentBadge')}</Badge>
                      ) : null}
                    </div>
                    {ver.releaseNotes ? (
                      <p className="text-xs text-muted-foreground">{ver.releaseNotes}</p>
                    ) : null}
                  </div>
                  <span className="flex items-center gap-1.5 text-xs text-muted-foreground tabular-nums">
                    <CheckCircle2 className="size-3.5 text-primary" aria-hidden="true" />
                    {t('public.products.releasedOn', {
                      date: formatDate(ver.releasedAt, undefined, locale),
                    })}
                  </span>
                </div>
              ))}
            </div>
          </section>
        ) : null}
      </div>
    </div>
  )
}
