import { createMiddleware } from '@tanstack/react-start'
import { requestContextMiddleware } from './request-context'
import { enforceRateLimit, type BucketConfig, type RateLimitBucket } from './rate-limit.server'

export type { BucketConfig, RateLimitBucket }

export function rateLimitMiddleware(
  bucket: RateLimitBucket,
  overrideConfig?: Partial<BucketConfig>,
) {
  return createMiddleware({ type: 'function' })
    .middleware([requestContextMiddleware])
    .server(async ({ next, context }) => {
      enforceRateLimit(bucket, context.ipAddress, overrideConfig)

      return next({
        context: {
          rateLimitAppliedBucket: bucket,
        },
      })
    })
}
