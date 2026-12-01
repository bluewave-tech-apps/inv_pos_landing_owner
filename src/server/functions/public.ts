import { notFound } from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'
import type {
  PublicCustomerRefDTO,
  PublicLandingData,
  PublicPlanAddonDTO,
  PublicPlanDTO,
  PublicPricingCatalogData,
  PublicProductDetailDTO,
  PublicProductSummaryDTO,
  PublicServiceDTO,
  PublicServicesAndAboutData,
  PublicShippingHighlightDTO,
  PublicSiteConfigDTO,
  PublicUsagePreviewItem,
} from '@/features/public/types'
import { AppError } from '@/server/middleware/error'
import { requestContextMiddleware } from '@/server/middleware/request-context'
import { createSupabaseAdminClient, type BluewaveSupabaseClient } from '@/server/supabase'
import type {
  Json,
  PublicCustomerViewRow,
  PublicPlanAddonJson,
  PublicPlanFeatureJson,
  PublicPlanLimitJson,
  PublicPlanPriceJson,
  PublicPlanViewRow,
  PublicProductCategoryJson,
  PublicProductFeatureJson,
  PublicProductMediaJson,
  PublicProductModuleJson,
  PublicProductScreenshotJson,
  PublicProductVersionJson,
  PublicProductViewRow,
} from '@/types/domain'

const DEFAULT_SHIPPING_HIGHLIGHT: PublicShippingHighlightDTO = {
  title: 'Built-In Shipping & Delivery Engine',
  subtitle:
    'Dispatch, carrier orchestration, live tracking, and metered shipment billing natively embedded.',
  highlights: [
    'Automated dispatch & fleet routing',
    'Real-time tracking requests',
    'Included allowances + transparent overage metering',
  ],
}

const DEFAULT_SITE_CONFIG: PublicSiteConfigDTO = {
  brandName: 'BlueWave Tech',
  heroBadge: 'Enterprise Operations & Built-In Shipping',
  heroTitle: 'Run every store, warehouse, clinic, and delivery fleet from one control plane.',
  heroSubtitle:
    'BlueWave Tech unifies Inventory, POS, ERP, and built-in shipping & logistics with real-time metering, automated billing, and multi-tenant scale.',
  heroPrimaryCtaLabel: 'Request Workspace',
  heroSecondaryCtaLabel: 'Explore Products',
  shippingHighlight: DEFAULT_SHIPPING_HIGHLIGHT,
  aboutTitle: 'Built for ambitious multi-branch operators.',
  aboutSummary:
    'BlueWave Tech powers retail, hospitality, healthcare, property, and logistics businesses across the region with modular SaaS software.',
  contactEmail: 'hello@bluewavetech.io',
  contactPhone: null,
  officeAddress: null,
  socialLinks: {},
  seoTitle: 'BlueWave Tech | Modular SaaS Platform & Built-In Shipping',
  seoDescription:
    'Enterprise Inventory, POS, ERP, Clinic, Gym, Property, and Built-In Shipping & Delivery SaaS platform.',
  showPublicCustomers: true,
}

function asArray<T>(value: Json | null | undefined): T[] {
  return Array.isArray(value) ? (value as unknown as T[]) : []
}

function asRecord(value: Json | null | undefined): Record<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>
  }
  return {}
}

function parseShippingHighlight(value: Json | null | undefined): PublicShippingHighlightDTO {
  const obj = asRecord(value)
  const title =
    typeof obj.title === 'string' && obj.title.trim().length > 0
      ? obj.title
      : DEFAULT_SHIPPING_HIGHLIGHT.title
  const subtitle =
    typeof obj.subtitle === 'string' && obj.subtitle.trim().length > 0
      ? obj.subtitle
      : DEFAULT_SHIPPING_HIGHLIGHT.subtitle
  const highlights = Array.isArray(obj.highlights)
    ? obj.highlights.filter((item): item is string => typeof item === 'string' && item.length > 0)
    : DEFAULT_SHIPPING_HIGHLIGHT.highlights

  return {
    title,
    subtitle,
    highlights: highlights.length > 0 ? highlights : DEFAULT_SHIPPING_HIGHLIGHT.highlights,
  }
}

function parseStringRecord(value: Json | null | undefined): Record<string, string> {
  const obj = asRecord(value)
  const out: Record<string, string> = {}
  for (const [key, val] of Object.entries(obj)) {
    if (typeof val === 'string' && val.trim().length > 0) {
      out[key] = val
    }
  }
  return out
}

function parseStringArray(value: Json | null | undefined): string[] {
  if (!Array.isArray(value)) return []
  return value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
}

function mapProductSummary(row: PublicProductViewRow): PublicProductSummaryDTO {
  const rawCategory =
    row.category && typeof row.category === 'object' && !Array.isArray(row.category)
      ? (row.category as unknown as PublicProductCategoryJson)
      : null
  const rawFeatures = asArray<PublicProductFeatureJson>(row.features)
  const rawCurrentVersion =
    row.current_version &&
    typeof row.current_version === 'object' &&
    !Array.isArray(row.current_version)
      ? (row.current_version as unknown as PublicProductVersionJson)
      : null

  return {
    id: row.id,
    code: row.code,
    name: row.name,
    slug: row.slug,
    shortDescription: row.short_description,
    logoUrl: row.logo_url,
    coverImageUrl: row.cover_image_url,
    productType: row.product_type,
    status: row.status === 'coming_soon' ? 'coming_soon' : 'published',
    isFeatured: row.is_featured,
    displayOrder: row.display_order,
    category: rawCategory
      ? {
          id: rawCategory.id,
          code: rawCategory.code,
          name: rawCategory.name,
          slug: rawCategory.slug,
        }
      : null,
    highlightedFeatures: rawFeatures
      .filter((f) => f.is_highlighted)
      .slice(0, 4)
      .map((f) => ({
        id: f.id,
        title: f.title,
        description: f.description ?? null,
        iconName: f.icon_name ?? null,
        isHighlighted: Boolean(f.is_highlighted),
      })),
    currentVersionTag: rawCurrentVersion?.version_tag ?? null,
  }
}

function mapProductDetail(row: PublicProductViewRow): PublicProductDetailDTO {
  const summary = mapProductSummary(row)
  const rawFeatures = asArray<PublicProductFeatureJson>(row.features)
  const rawModules = asArray<PublicProductModuleJson>(row.modules)
  const rawScreenshots = asArray<PublicProductScreenshotJson>(row.screenshots)
  const rawMedia = asArray<PublicProductMediaJson>(row.media)
  const rawVersions = asArray<PublicProductVersionJson>(row.versions)

  return {
    ...summary,
    detailedDescription: row.detailed_description,
    docsUrl: row.docs_url,
    demoUrl: row.demo_url,
    features: rawFeatures.map((f) => ({
      id: f.id,
      title: f.title,
      description: f.description ?? null,
      iconName: f.icon_name ?? null,
      isHighlighted: Boolean(f.is_highlighted),
    })),
    modules: rawModules.map((m) => ({
      id: m.id,
      code: m.code,
      name: m.name,
      description: m.description ?? null,
      isCore: Boolean(m.is_core),
    })),
    screenshots: rawScreenshots.map((s) => ({
      id: s.id,
      title: s.title,
      caption: s.caption ?? null,
      imageUrl: s.image_url,
    })),
    media: rawMedia.map((md) => ({
      id: md.id,
      mediaType: md.media_type,
      url: md.url,
      altText: md.alt_text ?? null,
    })),
    versions: rawVersions.map((v) => ({
      id: v.id,
      versionTag: v.version_tag,
      releaseNotes: v.release_notes ?? null,
      isCurrent: Boolean(v.is_current),
      releasedAt: v.released_at,
    })),
  }
}

function mapPlanRow(row: PublicPlanViewRow): {
  plan: PublicPlanDTO
  addons: PublicPlanAddonDTO[]
} {
  const rawPrices = asArray<PublicPlanPriceJson>(row.prices)
  const rawFeatures = asArray<PublicPlanFeatureJson>(row.features)
  const rawLimits = asArray<PublicPlanLimitJson>(row.limits)
  const rawAddons = asArray<PublicPlanAddonJson>(row.addons)

  const plan: PublicPlanDTO = {
    id: row.id,
    code: row.code,
    name: row.name,
    slug: row.slug,
    description: row.description,
    pricingModel: row.pricing_model,
    isFeatured: row.is_featured,
    trialDays: row.trial_days,
    displayOrder: row.display_order,
    planVersionId: row.active_version_id,
    versionNumber: row.version_number,
    prices: rawPrices.map((p) => ({
      billingIntervalCode: p.billing_interval_code,
      billingIntervalName: p.billing_interval_name,
      monthsCount: Number(p.months_count),
      currencyCode: p.currency_code,
      unitAmount: Number(p.unit_amount),
    })),
    features: rawFeatures.map((f) => ({
      featureId: f.feature_id,
      code: f.code,
      name: f.name,
      valueType: f.value_type,
      isEnabled: Boolean(f.is_enabled),
      tierValue: f.tier_value ?? null,
      displayLabel: f.display_label ?? null,
      categoryName: f.category_name ?? null,
    })),
    limits: rawLimits.map((l) => ({
      featureId: l.feature_id,
      code: l.code,
      name: l.name,
      limitValue: l.limit_value === null ? null : Number(l.limit_value),
      isUnlimited: Boolean(l.is_unlimited),
      defaultUnit: l.default_unit ?? null,
    })),
  }

  const addons: PublicPlanAddonDTO[] = rawAddons.map((a) => ({
    id: a.id,
    planId: a.plan_id ?? null,
    code: a.code,
    name: a.name,
    description: a.description ?? null,
    quantityIncrement: a.quantity_increment === null ? null : Number(a.quantity_increment),
    prices: Array.isArray(a.prices)
      ? a.prices.map((ap) => ({
          billingIntervalCode: ap.billing_interval_code,
          currencyCode: ap.currency_code,
          unitAmount: Number(ap.unit_amount),
        }))
      : [],
  }))

  return { plan, addons }
}

function mapCustomerRow(row: PublicCustomerViewRow): PublicCustomerRefDTO {
  return {
    id: row.id,
    companyName: row.company_name,
    logoUrl: row.logo_url,
    publicWebsiteUrl: row.public_website_url,
    primaryActivity: row.primary_business_activity,
  }
}

async function fetchPublicSiteConfig(): Promise<PublicSiteConfigDTO> {
  const admin = createSupabaseAdminClient()
  const { data } = await admin
    .from('public_site_settings')
    .select(
      'brand_name, hero_badge, hero_title, hero_subtitle, hero_primary_cta_label, hero_secondary_cta_label, shipping_highlight, about_title, about_summary, contact_email, contact_phone, office_address, social_links, seo_title, seo_description, show_public_customers',
    )
    .eq('setting_key', 'default')
    .maybeSingle()

  if (!data) {
    return DEFAULT_SITE_CONFIG
  }

  return {
    brandName: data.brand_name,
    heroBadge: data.hero_badge,
    heroTitle: data.hero_title,
    heroSubtitle: data.hero_subtitle,
    heroPrimaryCtaLabel: data.hero_primary_cta_label,
    heroSecondaryCtaLabel: data.hero_secondary_cta_label,
    shippingHighlight: parseShippingHighlight(data.shipping_highlight),
    aboutTitle: data.about_title,
    aboutSummary: data.about_summary,
    contactEmail: data.contact_email,
    contactPhone: data.contact_phone,
    officeAddress: data.office_address,
    socialLinks: parseStringRecord(data.social_links),
    seoTitle: data.seo_title,
    seoDescription: data.seo_description,
    showPublicCustomers: data.show_public_customers,
  }
}

async function fetchPublicServices(): Promise<PublicServiceDTO[]> {
  const admin = createSupabaseAdminClient()
  const { data } = await admin
    .from('public_services')
    .select(
      'id, code, title, slug, short_description, detailed_description, icon_name, deliverables, is_featured, display_order',
    )
    .eq('is_public_visible', true)
    .order('display_order', { ascending: true })

  return (data ?? []).map((row) => ({
    id: row.id,
    code: row.code,
    title: row.title,
    slug: row.slug,
    shortDescription: row.short_description,
    detailedDescription: row.detailed_description,
    iconName: row.icon_name,
    deliverables: parseStringArray(row.deliverables),
    isFeatured: row.is_featured,
    displayOrder: row.display_order,
  }))
}

async function fetchPublicCustomers(
  supabase: BluewaveSupabaseClient,
  showPublicCustomers: boolean,
): Promise<PublicCustomerRefDTO[]> {
  if (!showPublicCustomers) {
    return []
  }

  const { data } = await supabase
    .from('v_public_customers')
    .select('id, company_name, logo_url, public_website_url, primary_business_activity')
    .order('company_name', { ascending: true })

  return (data ?? []).map(mapCustomerRow)
}

const landingInputSchema = z
  .object({
    locale: z.string().min(2).max(10).optional(),
  })
  .optional()

export const getPublicLandingData = createServerFn({ method: 'GET' })
  .middleware([requestContextMiddleware])
  .validator(landingInputSchema)
  .handler(async ({ context }): Promise<PublicLandingData> => {
    const [siteSettings, productsRes, plansRes, services] = await Promise.all([
      fetchPublicSiteConfig(),
      context.supabase
        .from('v_public_products')
        .select('*')
        .order('display_order', { ascending: true }),
      context.supabase
        .from('v_public_plans')
        .select('*')
        .order('display_order', { ascending: true }),
      fetchPublicServices(),
    ])

    const publicCustomers = await fetchPublicCustomers(
      context.supabase,
      siteSettings.showPublicCustomers,
    )

    const allProducts = (productsRes.data ?? []).map(mapProductSummary)
    const featuredProducts = allProducts.filter((p) => p.isFeatured)
    const otherProducts = allProducts.filter((p) => !p.isFeatured)
    const shippingProduct =
      allProducts.find((p) => p.productType === 'shipping_platform') ??
      allProducts.find((p) => p.code.includes('shipping')) ??
      null
    const plans = (plansRes.data ?? []).map((row) => mapPlanRow(row).plan)

    return {
      siteSettings,
      featuredProducts,
      otherProducts,
      allProducts,
      shippingProduct,
      plans,
      services,
      publicCustomers,
      publicReferenceCount: publicCustomers.length,
    }
  })

const productSlugSchema = z.object({
  slug: z.string().trim().min(1),
})

export const getPublicProductBySlug = createServerFn({ method: 'GET' })
  .middleware([requestContextMiddleware])
  .validator(productSlugSchema)
  .handler(async ({ context, data }): Promise<PublicProductDetailDTO> => {
    const { data: row, error } = await context.supabase
      .from('v_public_products')
      .select('*')
      .eq('slug', data.slug)
      .maybeSingle()

    if (error) {
      throw new AppError('Failed to load public product.', {
        statusCode: 500,
        code: 'PUBLIC_PRODUCT_QUERY_FAILED',
        exposeMessage: false,
      })
    }

    if (!row) {
      throw notFound()
    }

    return mapProductDetail(row)
  })

const pricingCatalogSchema = z
  .object({
    currency: z.string().trim().length(3).optional(),
    interval: z.string().trim().min(1).optional(),
  })
  .optional()

export const getPublicPricingCatalog = createServerFn({ method: 'GET' })
  .middleware([requestContextMiddleware])
  .validator(pricingCatalogSchema)
  .handler(async ({ context, data }): Promise<PublicPricingCatalogData> => {
    const [siteSettings, plansRes] = await Promise.all([
      fetchPublicSiteConfig(),
      context.supabase
        .from('v_public_plans')
        .select('*')
        .order('display_order', { ascending: true }),
    ])

    const plans: PublicPlanDTO[] = []
    const addonMap = new Map<string, PublicPlanAddonDTO>()
    const intervalOrder = ['monthly', 'quarterly', 'annual', 'free', 'trial', 'custom']
    const intervalSet = new Set<string>()
    const currencySet = new Set<string>()

    for (const row of plansRes.data ?? []) {
      const mapped = mapPlanRow(row)
      plans.push(mapped.plan)
      for (const price of mapped.plan.prices) {
        intervalSet.add(price.billingIntervalCode)
        currencySet.add(price.currencyCode)
      }
      for (const addon of mapped.addons) {
        if (!addonMap.has(addon.code)) {
          addonMap.set(addon.code, addon)
        }
      }
    }

    const availableIntervals = Array.from(intervalSet).sort((a, b) => {
      const ia = intervalOrder.indexOf(a)
      const ib = intervalOrder.indexOf(b)
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib)
    })
    const availableCurrencies = Array.from(currencySet)
    if (availableCurrencies.length === 0) {
      availableCurrencies.push('USD')
    }

    const selectedInterval =
      data?.interval && availableIntervals.includes(data.interval)
        ? data.interval
        : availableIntervals.includes('monthly')
          ? 'monthly'
          : (availableIntervals[0] ?? 'monthly')

    const requestedCurrency = data?.currency?.toUpperCase()
    const selectedCurrency =
      requestedCurrency && availableCurrencies.includes(requestedCurrency)
        ? requestedCurrency
        : availableCurrencies.includes('USD')
          ? 'USD'
          : (availableCurrencies[0] ?? 'USD')

    const usagePreview: PublicUsagePreviewItem[] = [
      {
        code: 'shipment_created',
        title: 'Built-In Shipment Dispatches',
        unit: 'shipments / month',
        summary:
          siteSettings.shippingHighlight.highlights[0] ??
          'Included monthly shipment allowance per plan tier with prepaid top-up packs.',
      },
      {
        code: 'tracking_request',
        title: 'Live Tracking & Carrier Webhooks',
        unit: 'tracking events',
        summary:
          siteSettings.shippingHighlight.highlights[1] ??
          'Real-time status synchronization across fleet drivers and external carriers.',
      },
      {
        code: 'overage_metering',
        title: 'Transparent Allowance Alerts',
        unit: '80% & 100% thresholds',
        summary:
          siteSettings.shippingHighlight.highlights[2] ??
          'Automated alerts at 80% and 100% consumption with optional prepaid shipment bundles.',
      },
    ]

    return {
      siteSettings,
      plans,
      addons: Array.from(addonMap.values()),
      availableIntervals:
        availableIntervals.length > 0 ? availableIntervals : ['monthly', 'quarterly', 'annual'],
      availableCurrencies,
      selectedInterval,
      selectedCurrency,
      usagePreview,
    }
  })

const servicesAboutSchema = z
  .object({
    locale: z.string().min(2).max(10).optional(),
  })
  .optional()

export const getPublicServicesAndAbout = createServerFn({ method: 'GET' })
  .middleware([requestContextMiddleware])
  .validator(servicesAboutSchema)
  .handler(async ({ context }): Promise<PublicServicesAndAboutData> => {
    const [siteSettings, services] = await Promise.all([
      fetchPublicSiteConfig(),
      fetchPublicServices(),
    ])
    const publicCustomers = await fetchPublicCustomers(
      context.supabase,
      siteSettings.showPublicCustomers,
    )

    return {
      siteSettings,
      services,
      publicCustomers,
      publicReferenceCount: publicCustomers.length,
    }
  })
