import { createMiddleware } from '@tanstack/react-start'
import type { PermissionCode } from '@/lib/permissions'
import { authMiddleware } from './auth'
import { AuthorizationError } from './error'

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
