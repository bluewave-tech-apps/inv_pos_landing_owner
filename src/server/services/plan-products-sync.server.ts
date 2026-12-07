import { AppError } from '@/server/middleware/error'
import { createSupabaseAdminClient } from '@/server/supabase'

export interface SyncTenantProductsResult {
  syncedProducts: number
  disabledProducts: number
  skipped: boolean
}

export async function syncTenantProductsForPlanVersion(
  tenantId: string,
  planVersionId: string,
): Promise<SyncTenantProductsResult> {
  const admin = createSupabaseAdminClient()

  const { data: pvpRows, error: pvpErr } = await admin
    .from('plan_version_products')
    .select(
      'id, product_id, products(id, status, deleted_at), plan_version_product_modules(product_module_id, is_enabled)',
    )
    .eq('plan_version_id', planVersionId)

  if (pvpErr) {
    throw new AppError(`Failed to load plan version products: ${pvpErr.message}`, {
      statusCode: 500,
      code: 'PLAN_PRODUCTS_LOAD_FAILED',
    })
  }

  const configuredRows = pvpRows ?? []
  // Legacy seeded plans have 0 configured rows in plan_version_products: preserve existing tenant_products untouched.
  if (configuredRows.length === 0) {
    return { syncedProducts: 0, disabledProducts: 0, skipped: true }
  }

  const publishedEntries: Array<{
    productId: string
    enabledModuleIds: Set<string>
  }> = []

  for (const row of configuredRows) {
    const prod = Array.isArray(row.products) ? row.products[0] : row.products
    if (!prod || prod.status !== 'published' || prod.deleted_at !== null) {
      continue
    }
    const mods = Array.isArray(row.plan_version_product_modules)
      ? row.plan_version_product_modules
      : []
    const enabledModuleIds = new Set(
      mods.filter((m) => m.is_enabled).map((m) => m.product_module_id),
    )
    publishedEntries.push({ productId: row.product_id, enabledModuleIds })
  }

  if (publishedEntries.length === 0) {
    return { syncedProducts: 0, disabledProducts: 0, skipped: true }
  }

  const includedProductIds = new Set(publishedEntries.map((e) => e.productId))
  const nowIso = new Date().toISOString()

  const { data: allModules } = await admin
    .from('product_modules')
    .select('id, product_id, is_core')
    .in('product_id', Array.from(includedProductIds))

  const modulesByProduct = new Map<string, Array<{ id: string; isCore: boolean }>>()
  for (const mod of allModules ?? []) {
    const list = modulesByProduct.get(mod.product_id) ?? []
    list.push({ id: mod.id, isCore: mod.is_core })
    modulesByProduct.set(mod.product_id, list)
  }

  let syncedProducts = 0
  for (const entry of publishedEntries) {
    const { data: upsertedTp, error: tpErr } = await admin
      .from('tenant_products')
      .upsert(
        {
          tenant_id: tenantId,
          product_id: entry.productId,
          status: 'enabled',
          enabled_at: nowIso,
        },
        { onConflict: 'tenant_id,product_id' },
      )
      .select('id')
      .single()

    if (tpErr || !upsertedTp) {
      throw new AppError(`Failed to sync tenant product: ${tpErr?.message ?? 'unknown'}`, {
        statusCode: 500,
        code: 'TENANT_PRODUCT_SYNC_FAILED',
      })
    }

    const productModules = modulesByProduct.get(entry.productId) ?? []
    if (productModules.length > 0) {
      const moduleRows = productModules.map((mod) => ({
        tenant_product_id: upsertedTp.id,
        product_module_id: mod.id,
        is_enabled: mod.isCore || entry.enabledModuleIds.has(mod.id),
      }))
      const { error: tpmErr } = await admin
        .from('tenant_product_modules')
        .upsert(moduleRows, { onConflict: 'tenant_product_id,product_module_id' })

      if (tpmErr) {
        throw new AppError(`Failed to sync tenant product modules: ${tpmErr.message}`, {
          statusCode: 500,
          code: 'TENANT_PRODUCT_MODULE_SYNC_FAILED',
        })
      }
    }

    syncedProducts += 1
  }

  // Disable previously enabled products that are no longer in the subscribed plan version
  const { data: existingEnabled } = await admin
    .from('tenant_products')
    .select('id, product_id')
    .eq('tenant_id', tenantId)
    .eq('status', 'enabled')

  let disabledProducts = 0
  const toDisableIds = (existingEnabled ?? [])
    .filter((tp) => !includedProductIds.has(tp.product_id))
    .map((tp) => tp.id)

  if (toDisableIds.length > 0) {
    await admin.from('tenant_products').update({ status: 'disabled' }).in('id', toDisableIds)
    await admin
      .from('tenant_product_modules')
      .update({ is_enabled: false })
      .in('tenant_product_id', toDisableIds)
    disabledProducts = toDisableIds.length
  }

  return { syncedProducts, disabledProducts, skipped: false }
}
