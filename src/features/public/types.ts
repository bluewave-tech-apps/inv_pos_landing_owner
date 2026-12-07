import {
  BarChart3,
  Building2,
  CheckCircle2,
  Dumbbell,
  Home,
  Layers,
  type LucideIcon,
  Package,
  ShieldCheck,
  ShoppingCart,
  Sparkles,
  Stethoscope,
  Truck,
  Workflow,
} from 'lucide-react'

export interface PublicShippingHighlightDTO {
  title: string
  subtitle: string
  highlights: string[]
}

export interface PublicSiteConfigDTO {
  brandName: string
  heroBadge: string
  heroTitle: string
  heroSubtitle: string
  heroPrimaryCtaLabel: string
  heroSecondaryCtaLabel: string
  shippingHighlight: PublicShippingHighlightDTO
  aboutTitle: string
  aboutSummary: string
  contactEmail: string
  contactPhone: string | null
  officeAddress: string | null
  socialLinks: Record<string, string>
  seoTitle: string
  seoDescription: string
  showPublicCustomers: boolean
}

export interface PublicProductCategoryDTO {
  id: string
  code: string
  name: string
  slug: string
}

export interface PublicProductFeatureItemDTO {
  id: string
  title: string
  description: string | null
  iconName: string | null
  isHighlighted: boolean
}

export interface PublicProductModuleItemDTO {
  id: string
  code: string
  name: string
  description: string | null
  isCore: boolean
}

export interface PublicProductScreenshotItemDTO {
  id: string
  title: string
  caption: string | null
  imageUrl: string
}

export interface PublicProductMediaItemDTO {
  id: string
  mediaType: 'image' | 'video' | 'document'
  url: string
  altText: string | null
}

export interface PublicProductVersionItemDTO {
  id: string
  versionTag: string
  releaseNotes: string | null
  isCurrent: boolean
  releasedAt: string
}

export interface PublicProductSummaryDTO {
  id: string
  code: string
  name: string
  slug: string
  shortDescription: string
  logoUrl: string | null
  coverImageUrl: string | null
  productType: string
  status: 'published' | 'coming_soon'
  isFeatured: boolean
  displayOrder: number
  category: PublicProductCategoryDTO | null
  highlightedFeatures: PublicProductFeatureItemDTO[]
  currentVersionTag: string | null
}

export interface PublicProductDetailDTO extends PublicProductSummaryDTO {
  detailedDescription: string | null
  docsUrl: string | null
  demoUrl: string | null
  modules: PublicProductModuleItemDTO[]
  features: PublicProductFeatureItemDTO[]
  screenshots: PublicProductScreenshotItemDTO[]
  media: PublicProductMediaItemDTO[]
  versions: PublicProductVersionItemDTO[]
}

export interface PublicPlanPriceDTO {
  billingIntervalCode: string
  billingIntervalName: string
  monthsCount: number
  currencyCode: string
  unitAmount: number
}

export interface PublicPlanFeatureDTO {
  featureId: string
  code: string
  name: string
  valueType: string
  isEnabled: boolean
  tierValue: string | null
  displayLabel: string | null
  categoryName: string | null
}

export interface PublicPlanLimitDTO {
  featureId: string
  code: string
  name: string
  limitValue: number | null
  isUnlimited: boolean
  defaultUnit: string | null
}

export interface PublicPlanProductDTO {
  productId: string
  code: string
  name: string
  slug: string
  productType: string
  modules: Array<{
    id: string
    code: string
    name: string
    isCore: boolean
  }>
}

export interface PublicPlanDTO {
  id: string
  code: string
  name: string
  slug: string
  description: string | null
  pricingModel: string
  isFeatured: boolean
  trialDays: number
  displayOrder: number
  planVersionId: string
  versionNumber: number
  prices: PublicPlanPriceDTO[]
  features: PublicPlanFeatureDTO[]
  limits: PublicPlanLimitDTO[]
  products: PublicPlanProductDTO[]
}

export interface PublicPlanAddonDTO {
  id: string
  planId: string | null
  code: string
  name: string
  description: string | null
  quantityIncrement: number | null
  prices: Array<{
    billingIntervalCode: string
    currencyCode: string
    unitAmount: number
  }>
}

export interface PublicCustomerRefDTO {
  id: string
  companyName: string
  logoUrl: string | null
  publicWebsiteUrl: string | null
  primaryActivity: string | null
}

export interface PublicServiceDTO {
  id: string
  code: string
  title: string
  slug: string
  shortDescription: string
  detailedDescription: string | null
  iconName: string
  deliverables: string[]
  isFeatured: boolean
  displayOrder: number
}

export interface PublicUsagePreviewItem {
  code: string
  title: string
  unit: string
  summary: string
}

export interface PublicLandingData {
  siteSettings: PublicSiteConfigDTO
  featuredProducts: PublicProductSummaryDTO[]
  otherProducts: PublicProductSummaryDTO[]
  allProducts: PublicProductSummaryDTO[]
  shippingProduct: PublicProductSummaryDTO | null
  plans: PublicPlanDTO[]
  services: PublicServiceDTO[]
  publicCustomers: PublicCustomerRefDTO[]
  publicReferenceCount: number
}

export interface PublicPricingCatalogData {
  siteSettings: PublicSiteConfigDTO
  plans: PublicPlanDTO[]
  addons: PublicPlanAddonDTO[]
  availableIntervals: string[]
  availableCurrencies: string[]
  selectedInterval: string
  selectedCurrency: string
  usagePreview: PublicUsagePreviewItem[]
}

export interface PublicServicesAndAboutData {
  siteSettings: PublicSiteConfigDTO
  services: PublicServiceDTO[]
  publicCustomers: PublicCustomerRefDTO[]
  publicReferenceCount: number
}

const PUBLIC_ICON_MAP: Record<string, LucideIcon> = {
  Truck,
  Package,
  Layers,
  ShieldCheck,
  Sparkles,
  Workflow,
  Building2,
  Stethoscope,
  Dumbbell,
  Home,
  ShoppingCart,
  BarChart3,
  CheckCircle2,
}

export function resolvePublicIcon(iconName: string | null | undefined): LucideIcon {
  if (!iconName) return Layers
  return PUBLIC_ICON_MAP[iconName] ?? Layers
}
