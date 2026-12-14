import crypto from 'node:crypto'
import { createSupabaseAdminClient } from '@/server/supabase'
import { RateLimitError } from './error'

export type RateLimitBucket = 'registration' | 'inquiry' | 'auth'

export interface BucketConfig {
  windowMs: number
  maxRequests: number
}

interface SlidingWindowEntry {
  timestamps: number[]
  expiresAt: number
}

export const DEFAULT_BUCKET_CONFIGS: Record<RateLimitBucket, BucketConfig> = {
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

async function consumeDistributedRateLimit(
  bucket: RateLimitBucket,
  identifier: string,
  config: BucketConfig,
): Promise<{ allowed: boolean; remaining: number; retryAfterSeconds: number }> {
  // Always enforce the local sliding window first (also provides deterministic behavior in unit tests)
  const localVerdict = checkSlidingWindowRateLimit(bucket, identifier, config)
  if (!localVerdict.allowed) {
    return localVerdict
  }

  if (process.env.NODE_ENV === 'test' && process.env.BLUEWAVE_USE_DB_RATE_LIMIT !== 'true') {
    return localVerdict
  }

  try {
    const admin = createSupabaseAdminClient()
    const bucketKey = `${bucket}:${hashRateLimitKey(identifier)}`
    const { data, error } = await admin.rpc('consume_rate_limit', {
      p_bucket_key: bucketKey,
      p_window_ms: config.windowMs,
      p_limit: config.maxRequests,
    })

    if (!error && Array.isArray(data) && data[0]) {
      const row = data[0] as {
        allowed: boolean
        remaining: number
        retry_after_seconds: number
      }
      return {
        allowed: Boolean(row.allowed),
        remaining: Number(row.remaining ?? 0),
        retryAfterSeconds: Number(row.retry_after_seconds ?? 1),
      }
    }
  } catch {
    // Fall back to in-memory verdict if DB is unreachable or mocked out in unit tests
  }

  return localVerdict
}

export async function enforceRateLimit(
  bucket: RateLimitBucket,
  ipAddress: string | null,
  overrideConfig?: Partial<BucketConfig>,
): Promise<void> {
  const config: BucketConfig = {
    ...DEFAULT_BUCKET_CONFIGS[bucket],
    ...overrideConfig,
  }
  const identifier = ipAddress ?? UNKNOWN_CLIENT_FALLBACK
  const verdict = await consumeDistributedRateLimit(bucket, identifier, config)

  if (!verdict.allowed) {
    throw new RateLimitError(verdict.retryAfterSeconds)
  }
}

export async function enforceAccountRateLimit(
  bucket: RateLimitBucket,
  normalizedEmail: string,
  ipAddress: string | null,
  overrideConfig?: Partial<BucketConfig>,
): Promise<void> {
  const config: BucketConfig = {
    windowMs: overrideConfig?.windowMs ?? DEFAULT_BUCKET_CONFIGS[bucket].windowMs,
    maxRequests: overrideConfig?.maxRequests ?? 10,
  }
  const emailKey = `acct:${normalizedEmail.trim().toLowerCase()}`
  const emailVerdict = await consumeDistributedRateLimit(bucket, emailKey, config)
  if (!emailVerdict.allowed) {
    throw new RateLimitError(emailVerdict.retryAfterSeconds)
  }

  if (ipAddress) {
    const comboKey = `acct-ip:${normalizedEmail.trim().toLowerCase()}:${ipAddress}`
    const comboVerdict = await consumeDistributedRateLimit(bucket, comboKey, config)
    if (!comboVerdict.allowed) {
      throw new RateLimitError(comboVerdict.retryAfterSeconds)
    }
  }
}
