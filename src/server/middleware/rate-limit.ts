import { createMiddleware } from '@tanstack/react-start'
import { type BucketConfig, enforceRateLimit, type RateLimitBucket } from './rate-limit.server'
import { requestContextMiddleware } from './request-context'

export type { BucketConfig, RateLimitBucket }

export function rateLimitMiddleware(
  bucket: RateLimitBucket,
  overrideConfig?: Partial<BucketConfig>,
) {
  return createMiddleware({ type: 'function' })
    .middleware([requestContextMiddleware])
    .server(async ({ next, context }) => {
      await enforceRateLimit(bucket, context.ipAddress, overrideConfig)

      return next({
        context: {
          rateLimitAppliedBucket: bucket,
        },
      })
    })
}
