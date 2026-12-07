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
import {
  getCatalogMessages,
  normalizeLocale,
  resolveLocalizedStringArray,
  resolveLocalizedText,
  translateAddonField,
  translateCategoryName,
  translateFeatureField,
  translateInterval,
  translatePlanField,
  translateProductField,
  translateProductModuleField,
} from '@/i18n'
import { resolveServerLocale } from '@/i18n/locale.server'
import { AppError } from '@/server/middleware/error'
import { requestContextMiddleware } from '@/server/middleware/request-context'
import { type BluewaveSupabaseClient, createSupabaseAdminClient } from '@/server/supabase'
import type { UiLocale } from '@/stores/ui-store'
import type {
  Json,
  PublicCustomerViewRow,
  PublicPlanAddonJson,
  PublicPlanFeatureJson,
  PublicPlanLimitJson,
  PublicPlanPriceJson,
  PublicPlanProductJson,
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

const DEFAULT_SHIPPING_HIGHLIGHT_AR: PublicShippingHighlightDTO = {
  title: 'محرك الشحن والتوصيل المدمج',
  subtitle: 'توزيع أوردرات، ربط مع شركات الشحن، تتبع لايف، ومحاسبة شحنات واضحة مدمجة جوا نظامك.',
  highlights: [
    'توزيع أوتوماتيك للمناديب وتوجيه خطوط السير',
    'متابعة لحظية لطلبات التتبع وحالة التوصيل',
    'رصيد شحنات مشمول في باقتك + حساب شفاف لأي زيادة',
  ],
}

const DEFAULT_SITE_CONFIG_AR: PublicSiteConfigDTO = {
  brandName: 'BlueWave Tech',
  heroBadge: 'تشغيل متكامل للمؤسسات وشحن مدمج',
  heroTitle: 'شغّل كل فروعك، مخازنك، عياداتك، وأسطول التوصيل من مكان واحد.',
  heroSubtitle:
    'BlueWave Tech بتجمعلك إدارة المخزون والكاشير POS والـ ERP والشحن والتوصيل المدمج مع حساب لحظي للاستهلاك وفوترة أوتوماتيك على قد حجم شغلك.',
  heroPrimaryCtaLabel: 'اطلب مساحتك دلوقتي',
  heroSecondaryCtaLabel: 'استكشف المنتجات',
  shippingHighlight: DEFAULT_SHIPPING_HIGHLIGHT_AR,
  aboutTitle: 'مبنية مخصوص لأصحاب البيزنس متعدد الفروع.',
  aboutSummary:
    'BlueWave Tech بتشغّل شركات التجزئة والمطاعم والعيادات والأندية والعقارات واللوجستيات في المنطقة ببرامج SaaS مرنة ومترابطة.',
  contactEmail: 'hello@bluewavetech.io',
  contactPhone: null,
  officeAddress: null,
  socialLinks: {},
  seoTitle: 'BlueWave Tech | منصة SaaS متكاملة للمخزون والبيع والشحن المدمج',
  seoDescription:
    'منصة متكاملة لإدارة المخزون ونقاط البيع POS والـ ERP والعيادات والجيم والعقارات مع نظام شحن وتوصيل مدمج.',
  showPublicCustomers: true,
}

function getDefaultSiteConfig(locale: UiLocale): PublicSiteConfigDTO {
  return locale === 'ar' ? DEFAULT_SITE_CONFIG_AR : DEFAULT_SITE_CONFIG
}

const SERVICE_AR_FALLBACKS: Record<
  string,
  {
    title: string
    shortDescription: string
    detailedDescription: string
    deliverables: string[]
  }
> = {
  implementation_onboarding: {
    title: 'تأسيس مساحة العمل وترحيل البيانات',
    shortDescription: 'نقل منظم للأصناف، أرصدة أول المدة، شجرة الحسابات، وإعدادات الفروع.',
    detailedDescription:
      'مهندسين التنفيذ عندنا بيراجعوا شيتات الإكسيل وملفات الأنظمة القديمة، وينضفوا أكواد الأصناف، ويرفعوا أرصدة المخازن والمحاسبة بدقة قبل التشغيل الفعلي.',
    deliverables: [
      'استيراد الأصناف والعملاء من الأنظمة القديمة',
      'مطابقة أرصدة المخزون الافتتاحية',
      'إعداد ضرائب الفروع وشكل الفواتير',
      'قائمة مراجعة ومتابعة لحظية يوم الانطلاق',
    ],
  },
  managed_logistics_setup: {
    title: 'تجهيز الشحن المدمج وأسطول المناديب',
    shortDescription:
      'ربط شركات الشحن، جداول تسعير المناطق، تشغيل تطبيق السواقين، وتنبيهات التتبع.',
    detailedDescription:
      'اضبط مناطق التوصيل، قواعد التوزيع والتسليم، طباعة البوالص أوتوماتيك، وإشعارات التتبع اللحظية على مقاس شبكة التوزيع بتاعتك.',
    deliverables: [
      'تخطيط مناطق التوصيل ومراكز التوزيع',
      'اختبار الربط مع API شركات الشحن',
      'تجهيز دورة عمل المناديب',
      'ضبط حصص الشحنات وتنبيهات الاستهلاك',
    ],
  },
  custom_erp_integrations: {
    title: 'ربط مخصص مع الـ ERP والمحاسبة',
    shortDescription: 'وصّل بوابات الدفع والمتاجر الإلكترونية وهيئة الضرائب عبر APIs محكومة.',
    detailedDescription:
      'وسّع منظومة BlueWave Tech واربُطها بالأنظمة اللي بتستخدمها حالياً عن طريق webhooks آمنة ومزامنة دورية للمخزون والقيود.',
    deliverables: [
      'مزامنة المخزون لحظياً مع المتجر الإلكتروني',
      'مطابقة بوابات الدفع والحسابات البنكية',
      'استقبال أحداث Webhooks موقّعة ومؤمنة',
      'بيئة اختبار API مخصصة قبل الإطلاق',
    ],
  },
  dedicated_training: {
    title: 'تدريب وتأهيل فرق الفروع',
    shortDescription: 'ورش عمل عملية للكاشير وأمناء المخازن ومنسقي الشحن ومديري الحسابات.',
    detailedDescription:
      'سرّع اعتماد الفريق للنظام في كل الفروع والمحافظات بجلسات تدريب لايف أو في مقر شركتك مع أدلة تشغيل واضحة.',
    deliverables: [
      'تدريب الكاشير وتقفيل الورديات',
      'تدريب استلام وجرد المخازن بالباركود',
      'شرح تفصيلي لمديري المالية والضرائب',
      'مكتبة فيديوهات وأدلة تشغيل للفريق',
    ],
  },
}

const PRODUCT_FEATURE_AR_FALLBACKS: Record<string, { title: string; description: string }> = {
  '10000000-0000-4000-8000-000000000101': {
    title: 'مزامنة لحظية للمخازن',
    description: 'تحديث فوري للأرصدة بين المحلات والمخازن والمتاجر الإلكترونية.',
  },
  '10000000-0000-4000-8000-000000000102': {
    title: 'تنبيهات إعادة الطلب التلقائية',
    description: 'إشعارات ذكية لنقص المخزون وإنشاء مسودات أوامر شراء أوتوماتيك.',
  },
  '10000000-0000-4000-8000-000000000201': {
    title: 'بيع فائق السرعة بالباركود',
    description: 'شاشة كاشير سريعة بتدعم الكيبورد وتقسيم الدفع وطباعة الفواتير.',
  },
  '10000000-0000-4000-8000-000000000202': {
    title: 'استمرارية الشغل أوفلاين',
    description: 'كمّل بيع عادي وقت انقطاع النت والنظام هيزامن الفواتير أوتوماتيك.',
  },
  '10000000-0000-4000-8000-000000000301': {
    title: 'توحيد مالي متعدد العملات',
    description: 'تقييم فوري لفروق العملة وقوائم مالية موحدة على مستوى كل شركة.',
  },
  '10000000-0000-4000-8000-000000000302': {
    title: 'موافقات محكومة بالصلاحيات',
    description: 'حدود صرف مرنة ودورات اعتماد متعددة المراحل للمشتريات.',
  },
  '10000000-0000-4000-8000-000000000401': {
    title: 'تحويل مباشر من الأوردر للشحنة',
    description: 'حوّل أي أمر بيع مؤكد لشحنة قابلة للتتبع بضغطة واحدة.',
  },
  '10000000-0000-4000-8000-000000000402': {
    title: 'تتبع لايف للمناديب وشركات الشحن',
    description: 'تحديثات لحظية للعميل وتوثيق الاستلام عند التسليم.',
  },
  '10000000-0000-4000-8000-000000000403': {
    title: 'رصيد مشمول وباقات مسبقة الدفع',
    description: 'حصص شحن شهرية واضحة مع تنبيهات استهلاك عند 80% و100%.',
  },
  '10000000-0000-4000-8000-000000000501': {
    title: 'حجوزات وملف طبي EMR موحد',
    description: 'جداول الأطباء مربوطة مباشرة بملاحظات الكشف ومخزون الصيدلية.',
  },
  '10000000-0000-4000-8000-000000000601': {
    title: 'تجديد تلقائي لعضويات الجيم',
    description: 'تحصيل الاشتراكات المتكرر، قواعد التجميد، وبوابات الدخول.',
  },
  '10000000-0000-4000-8000-000000000701': {
    title: 'أتمتة العقود وأوامر الصيانة',
    description: 'بوابات للمستأجرين، صيانة وقائية، وإصدار فواتير الإيجار دورياً.',
  },
  '10000000-0000-4000-8000-000000000801': {
    title: 'متابعة الوساطة وجداول الأقساط',
    description: 'مخزون الوحدات، حجوزات الشراء، وتسوية عمولات السماسرة.',
  },
}

const PLAN_DISPLAY_LABEL_AR: Record<string, string> = {
  Included: 'مشمولة',
  'Add-on / Growth+': 'إضافة / Growth+',
  'Built-in Dispatch': 'توزيع شحن مدمج',
  'Growth+': 'Growth+',
  Enterprise: 'Enterprise',
  'Fleet + Carrier Sync': 'أسطول + شركات الشحن',
  'REST & Webhooks': 'REST و Webhooks',
  'Dedicated Orchestration': 'إدارة شحن متكاملة',
  'Dedicated Rate Limits': 'حدود طلبات مخصصة',
  'Multi-Domain SSL': 'دومينات متعددة SSL',
  'Live FX Consolidation': 'تحويل عملات لحظي',
  'Dedicated CSM + SLA': 'مدير حساب مخصص + SLA',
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

function mapProductSummary(
  row: PublicProductViewRow,
  locale: UiLocale = 'en',
): PublicProductSummaryDTO {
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

  const fallbackName = translateProductField(locale, row.code, 'name', row.name)
  const fallbackShortDesc = translateProductField(
    locale,
    row.code,
    'shortDescription',
    row.short_description,
  )
  const name =
    locale === 'ar'
      ? resolveLocalizedText(locale, fallbackName, row.translations, 'name')
      : row.name
  const shortDescription =
    locale === 'ar'
      ? resolveLocalizedText(locale, fallbackShortDesc, row.translations, 'short_description')
      : row.short_description

  return {
    id: row.id,
    code: row.code,
    name,
    slug: row.slug,
    shortDescription,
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
          name: translateCategoryName(locale, rawCategory.code, rawCategory.name),
          slug: rawCategory.slug,
        }
      : null,
    highlightedFeatures: rawFeatures
      .filter((f) => f.is_highlighted)
      .slice(0, 4)
      .map((f) => {
        const arFeat = locale === 'ar' ? PRODUCT_FEATURE_AR_FALLBACKS[f.id] : undefined
        return {
          id: f.id,
          title: arFeat?.title ?? f.title,
          description: arFeat?.description ?? f.description ?? null,
          iconName: f.icon_name ?? null,
          isHighlighted: Boolean(f.is_highlighted),
        }
      }),
    currentVersionTag: rawCurrentVersion?.version_tag ?? null,
  }
}

function mapProductDetail(
  row: PublicProductViewRow,
  locale: UiLocale = 'en',
): PublicProductDetailDTO {
  const summary = mapProductSummary(row, locale)
  const rawFeatures = asArray<PublicProductFeatureJson>(row.features)
  const rawModules = asArray<PublicProductModuleJson>(row.modules)
  const rawScreenshots = asArray<PublicProductScreenshotJson>(row.screenshots)
  const rawMedia = asArray<PublicProductMediaJson>(row.media)
  const rawVersions = asArray<PublicProductVersionJson>(row.versions)

  const baseDetailed = row.detailed_description ?? ''
  const fallbackDetailed = translateProductField(
    locale,
    row.code,
    'detailedDescription',
    baseDetailed,
  )
  const detailedDescription =
    locale === 'ar'
      ? resolveLocalizedText(locale, fallbackDetailed, row.translations, 'detailed_description') ||
        null
      : row.detailed_description

  return {
    ...summary,
    detailedDescription,
    docsUrl: row.docs_url,
    demoUrl: row.demo_url,
    features: rawFeatures.map((f) => {
      const arFeat = locale === 'ar' ? PRODUCT_FEATURE_AR_FALLBACKS[f.id] : undefined
      return {
        id: f.id,
        title: arFeat?.title ?? f.title,
        description: arFeat?.description ?? f.description ?? null,
        iconName: f.icon_name ?? null,
        isHighlighted: Boolean(f.is_highlighted),
      }
    }),
    modules: rawModules.map((m) => ({
      id: m.id,
      code: m.code,
      name: translateProductModuleField(locale, m.code, 'name', m.name),
      description:
        m.description !== null && m.description !== undefined
          ? translateProductModuleField(locale, m.code, 'description', m.description)
          : null,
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
      releaseNotes:
        v.is_current && v.release_notes
          ? translateProductField(locale, row.code, 'versionNotes', v.release_notes)
          : (v.release_notes ?? null),
      isCurrent: Boolean(v.is_current),
      releasedAt: v.released_at,
    })),
  }
}

function mapPlanRow(
  row: PublicPlanViewRow,
  locale: UiLocale = 'en',
): {
  plan: PublicPlanDTO
  addons: PublicPlanAddonDTO[]
} {
  const rawPrices = asArray<PublicPlanPriceJson>(row.prices)
  const rawFeatures = asArray<PublicPlanFeatureJson>(row.features)
  const rawLimits = asArray<PublicPlanLimitJson>(row.limits)
  const rawAddons = asArray<PublicPlanAddonJson>(row.addons)
  const rawProducts = asArray<PublicPlanProductJson>(row.products)

  const fallbackPlanName = translatePlanField(locale, row.code, 'name', row.name)
  const fallbackPlanDesc = translatePlanField(
    locale,
    row.code,
    'description',
    row.description ?? '',
  )
  const planName =
    locale === 'ar'
      ? resolveLocalizedText(locale, fallbackPlanName, row.translations, 'name')
      : row.name
  const planDescription =
    locale === 'ar'
      ? resolveLocalizedText(locale, fallbackPlanDesc, row.translations, 'description') || null
      : row.description

  const plan: PublicPlanDTO = {
    id: row.id,
    code: row.code,
    name: planName,
    slug: row.slug,
    description: planDescription,
    pricingModel: row.pricing_model,
    isFeatured: row.is_featured,
    trialDays: row.trial_days,
    displayOrder: row.display_order,
    planVersionId: row.active_version_id,
    versionNumber: row.version_number,
    prices: rawPrices.map((p) => ({
      billingIntervalCode: p.billing_interval_code,
      billingIntervalName: translateInterval(
        locale,
        p.billing_interval_code,
        p.billing_interval_name,
      ),
      monthsCount: Number(p.months_count),
      currencyCode: p.currency_code,
      unitAmount: Number(p.unit_amount),
    })),
    features: rawFeatures.map((f) => ({
      featureId: f.feature_id,
      code: f.code,
      name: translateFeatureField(locale, f.code, 'name', f.name),
      valueType: f.value_type,
      isEnabled: Boolean(f.is_enabled),
      tierValue: f.tier_value ?? null,
      displayLabel:
        locale === 'ar' && f.display_label
          ? (PLAN_DISPLAY_LABEL_AR[f.display_label] ?? f.display_label)
          : (f.display_label ?? null),
      categoryName: f.category_name ?? null,
    })),
    limits: rawLimits.map((l) => ({
      featureId: l.feature_id,
      code: l.code,
      name: translateFeatureField(locale, l.code, 'name', l.name),
      limitValue: l.limit_value === null ? null : Number(l.limit_value),
      isUnlimited: Boolean(l.is_unlimited),
      defaultUnit: l.default_unit
        ? translateFeatureField(locale, l.code, 'unit', l.default_unit)
        : null,
    })),
    products: rawProducts.map((prod) => ({
      productId: prod.product_id,
      code: prod.code,
      name: translateProductField(locale, prod.code, 'name', prod.name),
      slug: prod.slug,
      productType: prod.product_type,
      modules: (Array.isArray(prod.modules) ? prod.modules : []).map((m) => ({
        id: m.id,
        code: m.code,
        name: translateProductModuleField(locale, m.code, 'name', m.name),
        isCore: Boolean(m.is_core),
      })),
    })),
  }

  const addons: PublicPlanAddonDTO[] = rawAddons.map((a) => ({
    id: a.id,
    planId: a.plan_id ?? null,
    code: a.code,
    name: translateAddonField(locale, a.code, 'name', a.name),
    description:
      a.description !== null && a.description !== undefined
        ? translateAddonField(locale, a.code, 'description', a.description)
        : null,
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

async function fetchPublicSiteConfig(locale: UiLocale = 'en'): Promise<PublicSiteConfigDTO> {
  const admin = createSupabaseAdminClient()
  const { data } = await admin
    .from('public_site_settings')
    .select(
      'brand_name, hero_badge, hero_title, hero_subtitle, hero_primary_cta_label, hero_secondary_cta_label, shipping_highlight, about_title, about_summary, contact_email, contact_phone, office_address, social_links, seo_title, seo_description, show_public_customers, translations',
    )
    .eq('setting_key', 'default')
    .maybeSingle()

  const fallback = getDefaultSiteConfig(locale)
  if (!data) {
    return fallback
  }

  const arTranslations =
    locale === 'ar' &&
    data.translations &&
    typeof data.translations === 'object' &&
    !Array.isArray(data.translations)
      ? (data.translations as Record<string, unknown>).ar
      : null
  const shippingRaw =
    locale === 'ar' &&
    arTranslations &&
    typeof arTranslations === 'object' &&
    !Array.isArray(arTranslations) &&
    'shipping_highlight' in arTranslations
      ? ((arTranslations as Record<string, unknown>).shipping_highlight as Json)
      : data.shipping_highlight

  const baseShipping = parseShippingHighlight(shippingRaw)
  const localizedShipping =
    locale === 'ar' && shippingRaw === data.shipping_highlight
      ? DEFAULT_SHIPPING_HIGHLIGHT_AR
      : baseShipping

  return {
    brandName:
      locale === 'ar'
        ? resolveLocalizedText(locale, fallback.brandName, data.translations, 'brand_name')
        : data.brand_name,
    heroBadge:
      locale === 'ar'
        ? resolveLocalizedText(locale, fallback.heroBadge, data.translations, 'hero_badge')
        : data.hero_badge,
    heroTitle:
      locale === 'ar'
        ? resolveLocalizedText(locale, fallback.heroTitle, data.translations, 'hero_title')
        : data.hero_title,
    heroSubtitle:
      locale === 'ar'
        ? resolveLocalizedText(locale, fallback.heroSubtitle, data.translations, 'hero_subtitle')
        : data.hero_subtitle,
    heroPrimaryCtaLabel:
      locale === 'ar'
        ? resolveLocalizedText(
            locale,
            fallback.heroPrimaryCtaLabel,
            data.translations,
            'hero_primary_cta_label',
          )
        : data.hero_primary_cta_label,
    heroSecondaryCtaLabel:
      locale === 'ar'
        ? resolveLocalizedText(
            locale,
            fallback.heroSecondaryCtaLabel,
            data.translations,
            'hero_secondary_cta_label',
          )
        : data.hero_secondary_cta_label,
    shippingHighlight: localizedShipping,
    aboutTitle:
      locale === 'ar'
        ? resolveLocalizedText(locale, fallback.aboutTitle, data.translations, 'about_title')
        : data.about_title,
    aboutSummary:
      locale === 'ar'
        ? resolveLocalizedText(locale, fallback.aboutSummary, data.translations, 'about_summary')
        : data.about_summary,
    contactEmail: data.contact_email,
    contactPhone: data.contact_phone,
    officeAddress: data.office_address,
    socialLinks: parseStringRecord(data.social_links),
    seoTitle:
      locale === 'ar'
        ? resolveLocalizedText(locale, fallback.seoTitle, data.translations, 'seo_title')
        : data.seo_title,
    seoDescription:
      locale === 'ar'
        ? resolveLocalizedText(
            locale,
            fallback.seoDescription,
            data.translations,
            'seo_description',
          )
        : data.seo_description,
    showPublicCustomers: data.show_public_customers,
  }
}

async function fetchPublicServices(locale: UiLocale = 'en'): Promise<PublicServiceDTO[]> {
  const admin = createSupabaseAdminClient()
  const { data } = await admin
    .from('public_services')
    .select(
      'id, code, title, slug, short_description, detailed_description, icon_name, deliverables, is_featured, display_order, translations',
    )
    .eq('is_public_visible', true)
    .order('display_order', { ascending: true })

  return (data ?? []).map((row) => {
    const arFallback = locale === 'ar' ? SERVICE_AR_FALLBACKS[row.code] : undefined
    const baseDeliverables = parseStringArray(row.deliverables)
    const deliverables =
      locale === 'ar'
        ? resolveLocalizedStringArray(
            locale,
            arFallback?.deliverables ?? baseDeliverables,
            row.translations,
            'deliverables',
          )
        : baseDeliverables

    return {
      id: row.id,
      code: row.code,
      title:
        locale === 'ar'
          ? resolveLocalizedText(locale, arFallback?.title ?? row.title, row.translations, 'title')
          : row.title,
      slug: row.slug,
      shortDescription:
        locale === 'ar'
          ? resolveLocalizedText(
              locale,
              arFallback?.shortDescription ?? row.short_description,
              row.translations,
              'short_description',
            )
          : row.short_description,
      detailedDescription:
        locale === 'ar'
          ? resolveLocalizedText(
              locale,
              arFallback?.detailedDescription ?? row.detailed_description ?? '',
              row.translations,
              'detailed_description',
            ) || null
          : row.detailed_description,
      iconName: row.icon_name,
      deliverables,
      isFeatured: row.is_featured,
      displayOrder: row.display_order,
    }
  })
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
  .handler(async ({ context, data }): Promise<PublicLandingData> => {
    const locale = data?.locale ? normalizeLocale(data.locale) : await resolveServerLocale()
    const [siteSettings, productsRes, plansRes, services] = await Promise.all([
      fetchPublicSiteConfig(locale),
      context.supabase
        .from('v_public_products')
        .select('*')
        .order('display_order', { ascending: true }),
      context.supabase
        .from('v_public_plans')
        .select('*')
        .order('display_order', { ascending: true }),
      fetchPublicServices(locale),
    ])

    const publicCustomers = await fetchPublicCustomers(
      context.supabase,
      siteSettings.showPublicCustomers,
    )

    const allProducts = (productsRes.data ?? []).map((row) => mapProductSummary(row, locale))
    const featuredProducts = allProducts.filter((p) => p.isFeatured)
    const otherProducts = allProducts.filter((p) => !p.isFeatured)
    const shippingProduct =
      allProducts.find((p) => p.productType === 'shipping_platform') ??
      allProducts.find((p) => p.code.includes('shipping')) ??
      null
    const plans = (plansRes.data ?? []).map((row) => mapPlanRow(row, locale).plan)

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
  locale: z.string().min(2).max(10).optional(),
})

export const getPublicProductBySlug = createServerFn({ method: 'GET' })
  .middleware([requestContextMiddleware])
  .validator(productSlugSchema)
  .handler(async ({ context, data }): Promise<PublicProductDetailDTO> => {
    const locale = data.locale ? normalizeLocale(data.locale) : await resolveServerLocale()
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

    return mapProductDetail(row, locale)
  })

const pricingCatalogSchema = z
  .object({
    currency: z.string().trim().length(3).optional(),
    interval: z.string().trim().min(1).optional(),
    locale: z.string().min(2).max(10).optional(),
  })
  .optional()

export const getPublicPricingCatalog = createServerFn({ method: 'GET' })
  .middleware([requestContextMiddleware])
  .validator(pricingCatalogSchema)
  .handler(async ({ context, data }): Promise<PublicPricingCatalogData> => {
    const locale = data?.locale ? normalizeLocale(data.locale) : await resolveServerLocale()
    const [siteSettings, plansRes] = await Promise.all([
      fetchPublicSiteConfig(locale),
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
      const mapped = mapPlanRow(row, locale)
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

    const catalogMessages = getCatalogMessages(locale)
    const usagePreview: PublicUsagePreviewItem[] = [
      {
        code: 'shipment_created',
        title: catalogMessages.usagePreview.shipment_created.title,
        unit: catalogMessages.usagePreview.shipment_created.unit,
        summary:
          siteSettings.shippingHighlight.highlights[0] ??
          catalogMessages.usagePreview.shipment_created.summary,
      },
      {
        code: 'tracking_request',
        title: catalogMessages.usagePreview.tracking_request.title,
        unit: catalogMessages.usagePreview.tracking_request.unit,
        summary:
          siteSettings.shippingHighlight.highlights[1] ??
          catalogMessages.usagePreview.tracking_request.summary,
      },
      {
        code: 'overage_metering',
        title: catalogMessages.usagePreview.overage_metering.title,
        unit: catalogMessages.usagePreview.overage_metering.unit,
        summary:
          siteSettings.shippingHighlight.highlights[2] ??
          catalogMessages.usagePreview.overage_metering.summary,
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
  .handler(async ({ context, data }): Promise<PublicServicesAndAboutData> => {
    const locale = data?.locale ? normalizeLocale(data.locale) : await resolveServerLocale()
    const [siteSettings, services] = await Promise.all([
      fetchPublicSiteConfig(locale),
      fetchPublicServices(locale),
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
