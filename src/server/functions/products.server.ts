import { z } from 'zod'
import { PERMISSIONS } from '@/lib/permissions'
import { safeHttpUrlSchema } from '@/lib/url-safety'
import { safeWriteAuditLog, writeAuditLog } from '@/server/audit'
import { AppError, ConflictError, NotFoundError, ValidationError } from '@/server/middleware/error'
import { createSupabaseAdminClient } from '@/server/supabase'
import type { ProductStatus, ProductType } from '@/types/domain'
import { requireStaffPermission } from './auth.server'
import type { StaffActionContext } from './rbac.server'

export interface AdminProductListItem {
  id: string
  code: string
  name: string
  slug: string
  productType: ProductType
  status: ProductStatus
  isPublicVisible: boolean
  isFeatured: boolean
  displayOrder: number
  categoryName: string | null
  moduleCount: number
  currentVersionTag: string | null
  updatedAt: string
}

export interface AdminProductDetail {
  id: string
  categoryId: string | null
  code: string
  name: string
  slug: string
  shortDescription: string
  detailedDescription: string | null
  logoUrl: string | null
  coverImageUrl: string | null
  productType: ProductType
  status: ProductStatus
  isPublicVisible: boolean
  isFeatured: boolean
  displayOrder: number
  docsUrl: string | null
  demoUrl: string | null
  categories: Array<{ id: string; code: string; name: string }>
  modules: Array<{
    id: string
    code: string
    name: string
    description: string | null
    isCore: boolean
    displayOrder: number
  }>
  features: Array<{
    id: string
    title: string
    description: string | null
    iconName: string | null
    isHighlighted: boolean
    displayOrder: number
  }>
  screenshots: Array<{
    id: string
    title: string
    caption: string | null
    imageUrl: string
    displayOrder: number
  }>
  media: Array<{
    id: string
    mediaType: string
    url: string
    altText: string | null
    displayOrder: number
  }>
  versions: Array<{
    id: string
    versionTag: string
    releaseNotes: string | null
    isCurrent: boolean
    releasedAt: string
  }>
  statusHistory: Array<{
    id: string
    fromStatus: string | null
    toStatus: string
    reason: string | null
    createdAt: string
  }>
}

export const upsertProductSchema = z.object({
  productId: z.string().uuid().optional().nullable(),
  categoryId: z.string().uuid().optional().nullable(),
  code: z.string().trim().min(2).max(64),
  name: z.string().trim().min(2).max(140),
  slug: z.string().trim().min(2).max(140),
  shortDescription: z.string().trim().min(4).max(300),
  detailedDescription: z.string().trim().max(5000).optional().nullable(),
  logoUrl: safeHttpUrlSchema.optional().nullable().or(z.literal('')),
  coverImageUrl: safeHttpUrlSchema.optional().nullable().or(z.literal('')),
  productType: z.enum(['core_app', 'integrated_suite', 'addon_service', 'shipping_platform']),
  status: z
    .enum(['draft', 'published', 'coming_soon', 'maintenance', 'discontinued'])
    .default('draft'),
  isPublicVisible: z.boolean().default(false),
  isFeatured: z.boolean().default(false),
  displayOrder: z.number().int().min(0).default(0),
  docsUrl: safeHttpUrlSchema.optional().nullable().or(z.literal('')),
  demoUrl: safeHttpUrlSchema.optional().nullable().or(z.literal('')),
})

export const upsertProductModuleSchema = z.object({
  moduleId: z.string().uuid().optional().nullable(),
  productId: z.string().uuid(),
  code: z.string().trim().min(2).max(64),
  name: z.string().trim().min(2).max(140),
  description: z.string().trim().max(500).optional().nullable(),
  isCore: z.boolean().default(false),
  displayOrder: z.number().int().min(0).default(0),
})

export const manageProductAssetSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('screenshot'),
    productId: z.string().uuid(),
    title: z.string().trim().min(2).max(140),
    caption: z.string().trim().max(300).optional().nullable(),
    imageUrl: safeHttpUrlSchema,
    displayOrder: z.number().int().min(0).default(0),
  }),
  z.object({
    kind: z.literal('media'),
    productId: z.string().uuid(),
    mediaType: z.enum(['image', 'video', 'document']),
    url: safeHttpUrlSchema,
    altText: z.string().trim().max(240).optional().nullable(),
    displayOrder: z.number().int().min(0).default(0),
  }),
  z.object({
    kind: z.literal('version'),
    productId: z.string().uuid(),
    versionTag: z.string().trim().min(1).max(40),
    releaseNotes: z.string().trim().max(2000).optional().nullable(),
    isCurrent: z.boolean().default(true),
  }),
])

export const changeProductStatusSchema = z.object({
  productId: z.string().uuid(),
  toStatus: z.enum(['draft', 'published', 'coming_soon', 'maintenance', 'discontinued']),
  isPublicVisible: z.boolean().optional(),
  reason: z.string().trim().min(2).max(500),
})

export async function listProductsAdminHandler(ctx: StaffActionContext): Promise<{
  items: AdminProductListItem[]
  categories: Array<{ id: string; code: string; name: string }>
}> {
  requireStaffPermission(ctx, PERMISSIONS.PRODUCTS_VIEW)
  const admin = createSupabaseAdminClient()

  const [prodRes, catRes] = await Promise.all([
    admin
      .from('products')
      .select(
        'id, code, name, slug, product_type, status, is_public_visible, is_featured, display_order, updated_at, product_categories(name), product_modules(id), product_versions(version_tag, is_current)',
      )
      .is('deleted_at', null)
      .order('display_order', { ascending: true }),
    admin.from('product_categories').select('id, code, name').order('display_order'),
  ])

  if (prodRes.error) {
    throw new AppError(`Failed to load products: ${prodRes.error.message}`, {
      statusCode: 500,
      code: 'PRODUCTS_LIST_FAILED',
    })
  }

  return {
    items: (prodRes.data ?? []).map((p) => {
      const cat = Array.isArray(p.product_categories)
        ? p.product_categories[0]
        : p.product_categories
      const mods = Array.isArray(p.product_modules) ? p.product_modules : []
      const vers = Array.isArray(p.product_versions) ? p.product_versions : []
      const currentVer = vers.find((v) => v.is_current) ?? vers[0]
      return {
        id: p.id,
        code: p.code,
        name: p.name,
        slug: p.slug,
        productType: p.product_type as ProductType,
        status: p.status as ProductStatus,
        isPublicVisible: p.is_public_visible,
        isFeatured: p.is_featured,
        displayOrder: p.display_order,
        categoryName: cat?.name ?? null,
        moduleCount: mods.length,
        currentVersionTag: currentVer?.version_tag ?? null,
        updatedAt: p.updated_at,
      }
    }),
    categories: catRes.data ?? [],
  }
}

export async function getProductAdminHandler(
  ctx: StaffActionContext,
  rawProductId: unknown,
): Promise<AdminProductDetail> {
  requireStaffPermission(ctx, PERMISSIONS.PRODUCTS_VIEW)

  const idParsed = z.string().uuid().safeParse(rawProductId)
  if (!idParsed.success) {
    throw new ValidationError('Invalid product ID.')
  }
  const productId = idParsed.data
  const admin = createSupabaseAdminClient()

  const { data: p, error } = await admin
    .from('products')
    .select('*')
    .eq('id', productId)
    .is('deleted_at', null)
    .maybeSingle()

  if (error) {
    throw new AppError(`Failed to load product: ${error.message}`, {
      statusCode: 500,
      code: 'PRODUCT_LOAD_FAILED',
    })
  }
  if (!p) {
    throw new NotFoundError('Product was not found.')
  }

  const [catRes, modRes, featRes, shotRes, medRes, verRes, histRes] = await Promise.all([
    admin.from('product_categories').select('id, code, name').order('display_order'),
    admin.from('product_modules').select('*').eq('product_id', productId).order('display_order'),
    admin.from('product_features').select('*').eq('product_id', productId).order('display_order'),
    admin
      .from('product_screenshots')
      .select('*')
      .eq('product_id', productId)
      .order('display_order'),
    admin.from('product_media').select('*').eq('product_id', productId).order('display_order'),
    admin
      .from('product_versions')
      .select('*')
      .eq('product_id', productId)
      .order('released_at', { ascending: false }),
    admin
      .from('product_status_history')
      .select('*')
      .eq('product_id', productId)
      .order('created_at', { ascending: false }),
  ])

  return {
    id: p.id,
    categoryId: p.category_id,
    code: p.code,
    name: p.name,
    slug: p.slug,
    shortDescription: p.short_description,
    detailedDescription: p.detailed_description,
    logoUrl: p.logo_url,
    coverImageUrl: p.cover_image_url,
    productType: p.product_type as ProductType,
    status: p.status as ProductStatus,
    isPublicVisible: p.is_public_visible,
    isFeatured: p.is_featured,
    displayOrder: p.display_order,
    docsUrl: p.docs_url,
    demoUrl: p.demo_url,
    categories: catRes.data ?? [],
    modules: (modRes.data ?? []).map((m) => ({
      id: m.id,
      code: m.code,
      name: m.name,
      description: m.description,
      isCore: m.is_core,
      displayOrder: m.display_order,
    })),
    features: (featRes.data ?? []).map((f) => ({
      id: f.id,
      title: f.title,
      description: f.description,
      iconName: f.icon_name,
      isHighlighted: f.is_highlighted,
      displayOrder: f.display_order,
    })),
    screenshots: (shotRes.data ?? []).map((s) => ({
      id: s.id,
      title: s.title,
      caption: s.caption,
      imageUrl: s.image_url,
      displayOrder: s.display_order,
    })),
    media: (medRes.data ?? []).map((md) => ({
      id: md.id,
      mediaType: md.media_type,
      url: md.url,
      altText: md.alt_text,
      displayOrder: md.display_order,
    })),
    versions: (verRes.data ?? []).map((v) => ({
      id: v.id,
      versionTag: v.version_tag,
      releaseNotes: v.release_notes,
      isCurrent: v.is_current,
      releasedAt: v.released_at,
    })),
    statusHistory: (histRes.data ?? []).map((h) => ({
      id: h.id,
      fromStatus: h.from_status,
      toStatus: h.to_status,
      reason: h.reason,
      createdAt: h.created_at,
    })),
  }
}

export async function upsertProductHandler(
  ctx: StaffActionContext,
  rawInput: unknown,
): Promise<{ productId: string }> {
  const parsed = upsertProductSchema.safeParse(rawInput)
  if (!parsed.success) {
    throw new ValidationError('Invalid product payload.', parsed.error.flatten())
  }
  const input = parsed.data
  requireStaffPermission(
    ctx,
    input.productId ? PERMISSIONS.PRODUCTS_UPDATE : PERMISSIONS.PRODUCTS_CREATE,
  )

  const admin = createSupabaseAdminClient()
  const payload = {
    category_id: input.categoryId ?? null,
    code: input.code,
    name: input.name,
    slug: input.slug,
    short_description: input.shortDescription,
    detailed_description: input.detailedDescription?.trim() || null,
    logo_url: input.logoUrl?.trim() || null,
    cover_image_url: input.coverImageUrl?.trim() || null,
    product_type: input.productType,
    status: input.status,
    is_public_visible: input.isPublicVisible,
    is_featured: input.isFeatured,
    display_order: input.displayOrder,
    docs_url: input.docsUrl?.trim() || null,
    demo_url: input.demoUrl?.trim() || null,
  }

  const res = input.productId
    ? await admin.from('products').update(payload).eq('id', input.productId).select('id').single()
    : await admin.from('products').insert(payload).select('id').single()

  if (res.error || !res.data) {
    if (res.error?.code === '23505') {
      throw new ConflictError('Product code or slug already exists.')
    }
    throw new AppError(`Failed to save product: ${res.error?.message ?? 'unknown'}`, {
      statusCode: 500,
      code: 'PRODUCT_SAVE_FAILED',
    })
  }

  if (!input.productId) {
    await admin.from('product_status_history').insert({
      product_id: res.data.id,
      from_status: null,
      to_status: input.status,
      reason: 'Initial product creation.',
      changed_by: ctx.platformUser.id,
    })
  }

  await writeAuditLog({
    actorPlatformUserId: ctx.platformUser.id,
    actorRoleCode: ctx.roles[0]?.code ?? null,
    action: input.productId ? 'product.updated' : 'product.created',
    moduleCode: 'products',
    entityType: 'product',
    entityId: res.data.id,
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
    correlationId: ctx.correlationId,
    afterData: payload,
  })

  return { productId: res.data.id }
}

export async function upsertProductModuleHandler(
  ctx: StaffActionContext,
  rawInput: unknown,
): Promise<{ moduleId: string }> {
  requireStaffPermission(ctx, PERMISSIONS.PRODUCTS_UPDATE)

  const parsed = upsertProductModuleSchema.safeParse(rawInput)
  if (!parsed.success) {
    throw new ValidationError('Invalid product module payload.', parsed.error.flatten())
  }
  const input = parsed.data
  const admin = createSupabaseAdminClient()

  const row = {
    product_id: input.productId,
    code: input.code,
    name: input.name,
    description: input.description?.trim() || null,
    is_core: input.isCore,
    display_order: input.displayOrder,
  }

  const res = input.moduleId
    ? await admin
        .from('product_modules')
        .update(row)
        .eq('id', input.moduleId)
        .eq('product_id', input.productId)
        .select('id')
        .single()
    : await admin
        .from('product_modules')
        .upsert(row, { onConflict: 'product_id,code' })
        .select('id')
        .single()

  if (res.error || !res.data) {
    throw new AppError(`Failed to save product module: ${res.error?.message ?? 'unknown'}`, {
      statusCode: 500,
      code: 'PRODUCT_MODULE_FAILED',
    })
  }

  await safeWriteAuditLog({
    actorPlatformUserId: ctx.platformUser.id,
    actorRoleCode: ctx.roles[0]?.code ?? null,
    action: input.moduleId ? 'product.module_updated' : 'product.module_upserted',
    moduleCode: 'products',
    entityType: 'product_module',
    entityId: res.data.id,
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
    correlationId: ctx.correlationId,
    afterData: { productId: input.productId, code: input.code, name: input.name },
  })

  return { moduleId: res.data.id }
}

export async function manageProductMediaAndVersionsHandler(
  ctx: StaffActionContext,
  rawInput: unknown,
): Promise<{ id: string }> {
  requireStaffPermission(ctx, PERMISSIONS.PRODUCTS_UPDATE)

  const parsed = manageProductAssetSchema.safeParse(rawInput)
  if (!parsed.success) {
    throw new ValidationError('Invalid product media/version payload.', parsed.error.flatten())
  }
  const input = parsed.data
  const admin = createSupabaseAdminClient()

  if (input.kind === 'screenshot') {
    const { data, error } = await admin
      .from('product_screenshots')
      .insert({
        product_id: input.productId,
        title: input.title,
        caption: input.caption?.trim() || null,
        image_url: input.imageUrl,
        display_order: input.displayOrder,
      })
      .select('id')
      .single()
    if (error || !data) {
      throw new AppError(`Failed to save screenshot: ${error?.message ?? 'unknown'}`, {
        statusCode: 500,
        code: 'PRODUCT_SCREENSHOT_FAILED',
      })
    }
    await safeWriteAuditLog({
      actorPlatformUserId: ctx.platformUser.id,
      actorRoleCode: ctx.roles[0]?.code ?? null,
      action: 'product.screenshot_added',
      moduleCode: 'products',
      entityType: 'product_screenshot',
      entityId: data.id,
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      correlationId: ctx.correlationId,
      afterData: { productId: input.productId, title: input.title },
    })
    return { id: data.id }
  }

  if (input.kind === 'media') {
    const { data, error } = await admin
      .from('product_media')
      .insert({
        product_id: input.productId,
        media_type: input.mediaType,
        url: input.url,
        alt_text: input.altText?.trim() || null,
        display_order: input.displayOrder,
      })
      .select('id')
      .single()
    if (error || !data) {
      throw new AppError(`Failed to save media: ${error?.message ?? 'unknown'}`, {
        statusCode: 500,
        code: 'PRODUCT_MEDIA_FAILED',
      })
    }
    await safeWriteAuditLog({
      actorPlatformUserId: ctx.platformUser.id,
      actorRoleCode: ctx.roles[0]?.code ?? null,
      action: 'product.media_added',
      moduleCode: 'products',
      entityType: 'product_media',
      entityId: data.id,
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      correlationId: ctx.correlationId,
      afterData: { productId: input.productId, mediaType: input.mediaType },
    })
    return { id: data.id }
  }

  if (input.isCurrent) {
    await admin
      .from('product_versions')
      .update({ is_current: false })
      .eq('product_id', input.productId)
  }

  const { data, error } = await admin
    .from('product_versions')
    .upsert(
      {
        product_id: input.productId,
        version_tag: input.versionTag,
        release_notes: input.releaseNotes?.trim() || null,
        is_current: input.isCurrent,
      },
      { onConflict: 'product_id,version_tag' },
    )
    .select('id')
    .single()

  if (error || !data) {
    throw new AppError(`Failed to save product version: ${error?.message ?? 'unknown'}`, {
      statusCode: 500,
      code: 'PRODUCT_VERSION_FAILED',
    })
  }
  await safeWriteAuditLog({
    actorPlatformUserId: ctx.platformUser.id,
    actorRoleCode: ctx.roles[0]?.code ?? null,
    action: 'product.version_saved',
    moduleCode: 'products',
    entityType: 'product_version',
    entityId: data.id,
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
    correlationId: ctx.correlationId,
    afterData: {
      productId: input.productId,
      versionTag: input.versionTag,
      isCurrent: input.isCurrent,
    },
  })
  return { id: data.id }
}

export async function changeProductStatusHandler(
  ctx: StaffActionContext,
  rawInput: unknown,
): Promise<{ productId: string; status: ProductStatus }> {
  requireStaffPermission(ctx, PERMISSIONS.PRODUCTS_UPDATE)

  const parsed = changeProductStatusSchema.safeParse(rawInput)
  if (!parsed.success) {
    throw new ValidationError('Invalid product status change.', parsed.error.flatten())
  }
  const { productId, toStatus, isPublicVisible, reason } = parsed.data
  const admin = createSupabaseAdminClient()

  const { data: existing } = await admin
    .from('products')
    .select('id, status, is_public_visible')
    .eq('id', productId)
    .is('deleted_at', null)
    .maybeSingle()

  if (!existing) {
    throw new NotFoundError('Product was not found.')
  }

  const nextVisible =
    isPublicVisible !== undefined
      ? isPublicVisible
      : toStatus === 'published' || toStatus === 'coming_soon'

  const { error } = await admin
    .from('products')
    .update({ status: toStatus, is_public_visible: nextVisible })
    .eq('id', productId)

  if (error) {
    throw new AppError(`Failed to update product status: ${error.message}`, {
      statusCode: 500,
      code: 'PRODUCT_STATUS_FAILED',
    })
  }

  await admin.from('product_status_history').insert({
    product_id: productId,
    from_status: existing.status,
    to_status: toStatus,
    reason,
    changed_by: ctx.platformUser.id,
  })

  await writeAuditLog({
    actorPlatformUserId: ctx.platformUser.id,
    actorRoleCode: ctx.roles[0]?.code ?? null,
    action: 'product.status_changed',
    moduleCode: 'products',
    entityType: 'product',
    entityId: productId,
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
    correlationId: ctx.correlationId,
    beforeData: { status: existing.status, isPublicVisible: existing.is_public_visible },
    afterData: { status: toStatus, isPublicVisible: nextVisible, reason },
  })

  return { productId, status: toStatus }
}
