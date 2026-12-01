import { createMiddleware } from '@tanstack/react-start'
import type { PermissionCode } from '@/lib/permissions'
import { AuthorizationError } from './error'
import { authMiddleware } from './auth'

export function requirePermission(required: PermissionCode | readonly PermissionCode[]) {
  const requiredList = Array.isArray(required) ? required : [required]

  return createMiddleware({ type: 'function' })
    .middleware([authMiddleware])
    .server(async ({ next, context }) => {
      for (const perm of requiredList) {
        if (!context.permissions.has(perm)) {
          throw new AuthorizationError(
            `Permission '${perm}' is required for this operation.`,
            'PERMISSION_DENIED',
          )
        }
      }

      return next()
    })
}
