import { createFileRoute, Link } from '@tanstack/react-router'
import { ArrowRight, Check, Layers } from 'lucide-react'
import { EmptyState } from '@/components/blocks/empty-state'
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
import { resolvePublicIcon } from '@/features/public/types'
import { getPublicLandingData } from '@/server/functions/public'

export const Route = createFileRoute('/_public/products/')({
  validateSearch: (search: Record<string, unknown>) => ({
    category:
      typeof search.category === 'string' && search.category.trim()
        ? search.category.trim()
        : undefined,
  }),
  loader: () => getPublicLandingData(),
  head: () => ({
    meta: [
      { title: 'Products | BlueWave Tech' },
      {
        name: 'description',
        content:
          'Explore BlueWave Tech modular SaaS applications: Inventory, POS, Enterprise ERP, Built-In Shipping & Delivery, Clinic, Gym, Property, and Real Estate.',
      },
      { property: 'og:title', content: 'Products | BlueWave Tech' },
      {
        property: 'og:description',
        content:
          'Modular business software and built-in shipping & logistics orchestrated from one control plane.',
      },
      { property: 'og:type', content: 'website' },
    ],
  }),
  component: ProductsCatalogPage,
})

function ProductsCatalogPage() {
  const { allProducts } = Route.useLoaderData()
  const { category } = Route.useSearch()

  const categoryMap = new Map<string, { slug: string; name: string }>()
  for (const p of allProducts) {
    if (p.category && !categoryMap.has(p.category.slug)) {
      categoryMap.set(p.category.slug, { slug: p.category.slug, name: p.category.name })
    }
  }
  const categories = Array.from(categoryMap.values())

  const filteredProducts = category
    ? allProducts.filter((p) => p.category?.slug === category)
    : allProducts

  return (
    <div className="mx-auto max-w-7xl px-4 py-14 sm:px-6 sm:py-20 lg:px-8">
      <div className="max-w-3xl space-y-3 text-start">
        <Badge variant="outline" className="border-primary/30 bg-accent text-accent-foreground">
          <Layers className="me-1.5 size-3.5" aria-hidden="true" />
          Product Catalog
        </Badge>
        <h1 className="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
          Modular SaaS applications for every operation
        </h1>
        <p className="text-base leading-relaxed text-muted-foreground">
          Deploy individual products or combine Inventory, POS, ERP, and Built-In Shipping &amp;
          Delivery under unified governance and metered billing.
        </p>
      </div>

      <div className="mt-8 flex flex-wrap items-center gap-2">
        <Button size="sm" variant={!category ? 'default' : 'outline'} asChild>
          <Link to="/products" search={{ category: undefined }}>
            All Products ({allProducts.length})
          </Link>
        </Button>
        {categories.map((cat) => (
          <Button
            key={cat.slug}
            size="sm"
            variant={category === cat.slug ? 'default' : 'outline'}
            asChild
          >
            <Link to="/products" search={{ category: cat.slug }}>
              {cat.name}
            </Link>
          </Button>
        ))}
      </div>

      {filteredProducts.length === 0 ? (
        <div className="mt-10">
          <EmptyState
            title="No matching products found"
            description="No publicly available products match the selected category filter."
            action={
              <Button size="sm" variant="outline" asChild>
                <Link to="/products" search={{ category: undefined }}>
                  Show all products
                </Link>
              </Button>
            }
          />
        </div>
      ) : (
        <div className="mt-10 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          {filteredProducts.map((product) => {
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
                    <div className="flex items-center gap-2">
                      {product.currentVersionTag ? (
                        <Badge variant="outline" className="font-mono text-[11px]">
                          {product.currentVersionTag}
                        </Badge>
                      ) : null}
                      <StatusBadge status={product.status} />
                    </div>
                  </div>
                  <div>
                    {product.category ? (
                      <p className="text-xs font-medium text-muted-foreground">
                        {product.category.name}
                      </p>
                    ) : null}
                    <CardTitle className="mt-1 text-xl">{product.name}</CardTitle>
                  </div>
                  <CardDescription className="leading-relaxed">
                    {product.shortDescription}
                  </CardDescription>
                </CardHeader>

                <CardContent className="space-y-2 text-start">
                  {product.highlightedFeatures.slice(0, 3).map((feat) => (
                    <div
                      key={feat.id}
                      className="flex items-start gap-2 text-xs text-muted-foreground"
                    >
                      <Check className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden="true" />
                      <span>{feat.title}</span>
                    </div>
                  ))}
                </CardContent>

                <CardFooter className="flex items-center justify-between gap-2 border-t pt-4">
                  <Button variant="ghost" size="sm" className="w-full justify-between" asChild>
                    <Link to="/products/$slug" params={{ slug: product.slug }}>
                      <span>View product specifications</span>
                      <ArrowRight className="size-4" aria-hidden="true" />
                    </Link>
                  </Button>
                </CardFooter>
              </Card>
            )
          })}
        </div>
      )}
    </div>
  )
}
