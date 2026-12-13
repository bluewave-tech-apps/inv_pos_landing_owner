import type { PermissionCode } from '@/lib/permissions'
import type { Database, Json, Tables, TablesInsert, TablesUpdate } from './database.types'

export type { Database, Json, Tables, TablesInsert, TablesUpdate }

export type PlatformUserStatus = 'invited' | 'active' | 'suspended' | 'deactivated'
export type PermissionOverrideEffect = 'allow' | 'deny'
export type CancellationPolicy = 'end_of_period' | 'immediate' | 'configurable'
export type UsageOveragePolicy = 'bill_overage' | 'block' | 'notify_only'
export type JobRunStatus = 'started' | 'succeeded' | 'failed'

export type TenantStatus =
  | 'pending'
  | 'onboarding'
  | 'trial'
  | 'active'
  | 'past_due'
  | 'suspended'
  | 'cancelled'
  | 'archived'

export type RegistrationStatus = 'pending' | 'under_review' | 'approved' | 'rejected' | 'cancelled'
export type PublicInquiryType =
  | 'general'
  | 'sales'
  | 'product'
  | 'pricing'
  | 'demo'
  | 'partnership'
  | 'technical'
  | 'custom_development'
export type PublicInquiryStatus =
  | 'new'
  | 'in_review'
  | 'responded'
  | 'qualified'
  | 'closed'
  | 'spam'
export type DeploymentMode =
  | 'manual_pending'
  | 'shared_schema'
  | 'dedicated_schema'
  | 'dedicated_db'
export type ProductType = 'core_app' | 'integrated_suite' | 'addon_service' | 'shipping_platform'
export type ProductStatus = 'draft' | 'published' | 'coming_soon' | 'maintenance' | 'discontinued'
export type PlanStatus = 'draft' | 'published' | 'archived'
export type SubscriptionStatus =
  | 'incomplete'
  | 'trialing'
  | 'active'
  | 'past_due'
  | 'paused'
  | 'unpaid'
  | 'cancelled'
  | 'expired'
export type InvoiceStatus =
  | 'draft'
  | 'open'
  | 'partially_paid'
  | 'paid'
  | 'overdue'
  | 'void'
  | 'uncollectible'
export type InvoiceType = 'subscription' | 'renewal' | 'addon' | 'usage' | 'one_time' | 'adjustment'
export type PaymentStatus =
  | 'pending'
  | 'processing'
  | 'succeeded'
  | 'failed'
  | 'partially_refunded'
  | 'refunded'
  | 'cancelled'
export type SupportTicketStatus =
  | 'open'
  | 'assigned'
  | 'in_progress'
  | 'waiting_for_customer'
  | 'resolved'
  | 'closed'

export type InquiryStatus = 'new' | 'in_review' | 'responded' | 'qualified' | 'closed' | 'spam'

export type PlatformRoleCode =
  | 'sys_admin'
  | 'app_owner'
  | 'billing_manager'
  | 'support_agent'
  | 'sales_manager'
  | 'auditor'

export interface PlatformRoleSummary {
  id: string
  code: string
  name: string
}

export interface PlatformScreenNavItem {
  id: string
  moduleCode: string
  moduleName: string
  code: string
  routePath: string
  title: string
  requiredPermissionCode: string | null
  displayOrder: number
  isSidebarVisible: boolean
}

export interface PlatformUserWithRoles {
  id: string
  authUserId: string
  email: string
  fullName: string
  avatarUrl: string | null
  status: PlatformUserStatus
  isActive: boolean
  lastLoginAt: string | null
  createdAt?: string | null
  roles: PlatformRoleSummary[]
}

export interface ProfileActivityItem {
  id: string
  action: string
  moduleCode: string
  entityType: string
  ipAddress: string | null
  userAgent: string | null
  createdAt: string
}

export interface PlatformSession {
  authUser: {
    id: string
    email: string | null
  }
  platformUser: PlatformUserWithRoles
  permissions: PermissionCode[]
  sidebarScreens: PlatformScreenNavItem[]
}

export type PlatformSettingsDTO = Tables<'platform_settings'>
export type PublicSiteSettingsDTO = Tables<'public_site_settings'>
export type PublicServiceRow = Tables<'public_services'>
export type BusinessActivityRow = Tables<'business_activities'>
export type TenantRow = Tables<'tenants'>
export type ProductRow = Tables<'products'>
export type PlanRow = Tables<'plans'>
export type PublicProductViewRow = Tables<'v_public_products'>
export type PublicPlanViewRow = Tables<'v_public_plans'>
export type PublicCustomerViewRow = Tables<'v_public_customers'>
export type CountryDTO = Tables<'countries'>
export type CurrencyDTO = Tables<'currencies'>
export type RegistrationRequestRow = Tables<'tenant_registration_requests'>
export type RegistrationRequestHistoryRow = Tables<'tenant_registration_request_history'>
export type PublicInquiryRow = Tables<'public_inquiries'>
export type InquiryHistoryRow = Tables<'inquiry_history'>

export interface PublicProductCategoryJson {
  id: string
  code: string
  name: string
  slug: string
}

export interface PublicProductFeatureJson {
  id: string
  title: string
  description: string | null
  icon_name: string | null
  is_highlighted: boolean
  display_order: number
}

export interface PublicProductModuleJson {
  id: string
  code: string
  name: string
  description: string | null
  is_core: boolean
  display_order: number
}

export interface PublicProductScreenshotJson {
  id: string
  title: string
  caption: string | null
  image_url: string
  display_order: number
}

export interface PublicProductMediaJson {
  id: string
  media_type: 'image' | 'video' | 'document'
  url: string
  alt_text: string | null
  display_order: number
}

export interface PublicProductVersionJson {
  id: string
  version_tag: string
  release_notes: string | null
  is_current?: boolean
  released_at: string
}

export interface PublicPlanPriceJson {
  id: string
  billing_interval_code: string
  billing_interval_name: string
  months_count: number
  currency_code: string
  unit_amount: number
}

export interface PublicPlanFeatureJson {
  feature_id: string
  code: string
  name: string
  value_type: string
  is_enabled: boolean
  tier_value: string | null
  display_label: string | null
  category_name: string | null
}

export interface PublicPlanLimitJson {
  feature_id: string
  code: string
  name: string
  limit_value: number | null
  is_unlimited: boolean
  default_unit: string | null
}

export interface PublicPlanAddonPriceJson {
  billing_interval_code: string
  currency_code: string
  unit_amount: number
}

export interface PublicPlanAddonJson {
  id: string
  plan_id: string | null
  code: string
  name: string
  description: string | null
  quantity_increment: number | null
  prices: PublicPlanAddonPriceJson[]
}

export interface PublicPlanProductModuleJson {
  id: string
  code: string
  name: string
  is_core: boolean
}

export interface PublicPlanProductJson {
  product_id: string
  code: string
  name: string
  slug: string
  product_type: string
  modules: PublicPlanProductModuleJson[]
}

export interface AuditLogInput {
  actorPlatformUserId?: string | null
  actorRoleCode?: string | null
  action: string
  moduleCode: string
  entityType: string
  entityId?: string | null
  ipAddress?: string | null
  userAgent?: string | null
  correlationId?: string | null
  beforeData?: Record<string, unknown> | null
  afterData?: Record<string, unknown> | null
  metadata?: Record<string, unknown>
}

export interface ActionResult<T> {
  ok: true
  data: T
}

export interface PaginatedResult<T> {
  items: T[]
  total: number
  page: number
  pageSize: number
}
