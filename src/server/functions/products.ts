import { createServerFn } from '@tanstack/react-start'
import { PERMISSIONS } from '@/lib/permissions'
import { authMiddleware } from '@/server/middleware/auth'
import { requirePermission } from '@/server/middleware/rbac'
import {
  changeProductStatusHandler,
  getProductAdminHandler,
  listProductsAdminHandler,
  manageProductMediaAndVersionsHandler,
  upsertProductHandler,
  upsertProductModuleHandler,
} from './products.server'

export const listProductsAdmin = createServerFn({ method: 'GET' })
  .middleware([requirePermission(PERMISSIONS.PRODUCTS_VIEW)])
  .handler(async ({ context }) => listProductsAdminHandler(context))

export const getProductAdmin = createServerFn({ method: 'GET' })
  .middleware([requirePermission(PERMISSIONS.PRODUCTS_VIEW)])
  .validator((data: unknown) => data)
  .handler(async ({ data, context }) => getProductAdminHandler(context, data))

export const upsertProduct = createServerFn({ method: 'POST' })
  .middleware([authMiddleware])
  .validator((data: unknown) => data)
  .handler(async ({ data, context }) => upsertProductHandler(context, data))

export const upsertProductModule = createServerFn({ method: 'POST' })
  .middleware([requirePermission(PERMISSIONS.PRODUCTS_UPDATE)])
  .validator((data: unknown) => data)
  .handler(async ({ data, context }) => upsertProductModuleHandler(context, data))

export const manageProductMediaAndVersions = createServerFn({ method: 'POST' })
  .middleware([requirePermission(PERMISSIONS.PRODUCTS_UPDATE)])
  .validator((data: unknown) => data)
  .handler(async ({ data, context }) => manageProductMediaAndVersionsHandler(context, data))

export const changeProductStatus = createServerFn({ method: 'POST' })
  .middleware([requirePermission(PERMISSIONS.PRODUCTS_UPDATE)])
  .validator((data: unknown) => data)
  .handler(async ({ data, context }) => changeProductStatusHandler(context, data))
