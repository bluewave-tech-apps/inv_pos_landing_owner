import crypto from 'node:crypto'
import { createMiddleware } from '@tanstack/react-start'
import { RateLimitError } from './error'
import { requestContextMiddleware } from './request-context'

export type RateLimitBucket = 'registration' | 'inquiry' | 'auth'

interface BucketConfig {
  windowMs: number
  maxRequests: number
}

interface SlidingWindowEntry {
  timestamps: number[]
  expiresAt: number
}

const DEFAULT_BUCKET_CONFIGS: Record<RateLimitBucket, BucketConfig> = {
  registration: { windowMs: 15 * 60 * 1000, maxRequests: 5 },
  inquiry: { windowMs: 15 * 60 * 1000, maxRequests: 10 },
  auth: { windowMs: 5 * 60 * 1000, maxRequests: 20 },
}

export const MAX_SLIDING_WINDOW_ENTRIES = 10_000
const DEFAULT_PRUNE_INTERVAL_MS = 60_000
const UNKNOWN_CLIENT_FALLBACK = 'unknown-client'

const slidingWindows = new Map<string, SlidingWindowEntry>()
let lastPrunedAt: number | null = null

export function resetRateLimitsForTest(): void {
  slidingWindows.clear()
  lastPrunedAt = null
}

export function getRateLimitStoreSize(): number {
  return slidingWindows.size
}

export function pruneExpiredRateLimits(nowMs: number = Date.now()): number {
  let removed = 0
  for (const [key, entry] of slidingWindows.entries()) {
    if (entry.expiresAt <= nowMs || entry.timestamps.length === 0) {
      slidingWindows.delete(key)
      removed += 1
    }
  }
  lastPrunedAt = nowMs
  return removed
}

function evictOldestIfOverCapacity(): void {
  while (slidingWindows.size >= MAX_SLIDING_WINDOW_ENTRIES) {
    const oldestKey = slidingWindows.keys().next().value
    if (oldestKey === undefined) break
    slidingWindows.delete(oldestKey)
  }
}

export function hashRateLimitKey(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex').slice(0, 24)
}

export function checkSlidingWindowRateLimit(
  bucket: RateLimitBucket,
  identifier: string,
  config: BucketConfig = DEFAULT_BUCKET_CONFIGS[bucket],
  nowMs: number = Date.now(),
): { allowed: boolean; remaining: number; retryAfterSeconds: number } {
  const pruneIntervalMs = Math.min(DEFAULT_PRUNE_INTERVAL_MS, Math.max(1, config.windowMs))
  if (
    lastPrunedAt === null ||
    Math.abs(nowMs - lastPrunedAt) >= pruneIntervalMs ||
    slidingWindows.size >= MAX_SLIDING_WINDOW_ENTRIES
  ) {
    pruneExpiredRateLimits(nowMs)
  }

  const key = `${bucket}:${hashRateLimitKey(identifier)}`
  const cutoff = nowMs - config.windowMs
  const currentEntry = slidingWindows.get(key)
  const existing = (currentEntry?.timestamps ?? []).filter((ts) => ts > cutoff)

  if (existing.length >= config.maxRequests) {
    const oldest = existing[0] ?? nowMs
    const retryAfterSeconds = Math.max(1, Math.ceil((oldest + config.windowMs - nowMs) / 1000))
    const newest = existing[existing.length - 1] ?? nowMs
    slidingWindows.delete(key)
    slidingWindows.set(key, {
      timestamps: existing,
      expiresAt: newest + config.windowMs,
    })
    return { allowed: false, remaining: 0, retryAfterSeconds }
  }

  existing.push(nowMs)
  if (!slidingWindows.has(key)) {
    evictOldestIfOverCapacity()
  } else {
    slidingWindows.delete(key)
  }
  slidingWindows.set(key, {
    timestamps: existing,
    expiresAt: nowMs + config.windowMs,
  })
  return {
    allowed: true,
    remaining: Math.max(0, config.maxRequests - existing.length),
    retryAfterSeconds: 0,
  }
}

export function rateLimitMiddleware(
  bucket: RateLimitBucket,
  overrideConfig?: Partial<BucketConfig>,
) {
  const config: BucketConfig = {
    ...DEFAULT_BUCKET_CONFIGS[bucket],
    ...overrideConfig,
  }

  return createMiddleware({ type: 'function' })
    .middleware([requestContextMiddleware])
    .server(async ({ next, context }) => {
      const identifier = context.ipAddress ?? UNKNOWN_CLIENT_FALLBACK
      const verdict = checkSlidingWindowRateLimit(bucket, identifier, config)

      if (!verdict.allowed) {
        throw new RateLimitError(verdict.retryAfterSeconds)
      }

      return next({
        context: {
          rateLimitAppliedBucket: bucket,
        },
      })
    })
}
