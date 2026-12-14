import crypto from 'node:crypto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { RateLimitError } from '@/server/middleware/error'
import { rateLimitMiddleware } from '@/server/middleware/rate-limit'
import {
  checkSlidingWindowRateLimit,
  getRateLimitStoreSize,
  MAX_SLIDING_WINDOW_ENTRIES,
  pruneExpiredRateLimits,
  resetRateLimitsForTest,
} from '@/server/middleware/rate-limit.server'
import { requestContextMiddleware } from '@/server/middleware/request-context'
import {
  normalizeIpAddress,
  type RequestContextData,
  resolveCorrelationId,
} from '@/server/middleware/request-context.server'

const serverMocks = vi.hoisted(() => ({
  headers: new Map<string, string | undefined>(),
  requestIp: undefined as string | undefined,
  requestObj: undefined as Record<string, unknown> | undefined,
  throwOnSocketInspect: false,
}))

vi.mock('@tanstack/react-start/server', () => ({
  getRequestHeader: (name: string) => serverMocks.headers.get(name.toLowerCase()),
  getCookies: () => ({}),
  setCookie: () => {},
  getRequestIP: () => {
    if (serverMocks.throwOnSocketInspect) {
      throw new Error('No StartEvent')
    }
    return serverMocks.requestIp
  },
  getRequest: () => {
    if (serverMocks.throwOnSocketInspect) {
      throw new Error('No StartEvent')
    }
    return serverMocks.requestObj ?? {}
  },
}))

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

async function runMiddlewareChain(
  mw: ReturnType<typeof rateLimitMiddleware>,
): Promise<RequestContextData> {
  type MiddlewareServerFn = (args: {
    context: Record<string, unknown>
    next: (opts?: { context?: Record<string, unknown> }) => Promise<unknown>
  }) => Promise<unknown>

  type MiddlewareWithOptions = {
    options: {
      middleware?: MiddlewareWithOptions[]
      server?: MiddlewareServerFn
    }
  }

  const stack: MiddlewareWithOptions[] = []
  const collect = (node: MiddlewareWithOptions) => {
    for (const dep of node.options.middleware ?? []) {
      collect(dep)
    }
    stack.push(node)
  }
  collect(mw as unknown as MiddlewareWithOptions)

  let ctx: Record<string, unknown> = {}
  const dispatch = async (idx: number): Promise<unknown> => {
    const current = stack[idx]
    if (!current?.options.server) {
      return ctx
    }
    return current.options.server({
      context: ctx,
      next: async (opts) => {
        if (opts?.context) {
          ctx = { ...ctx, ...opts.context }
        }
        return dispatch(idx + 1)
      },
    })
  }

  await dispatch(0)
  return ctx as unknown as RequestContextData
}

describe('requestContextMiddleware & rateLimitMiddleware', () => {
  beforeEach(() => {
    resetRateLimitsForTest()
    serverMocks.headers.clear()
    serverMocks.requestIp = undefined
    serverMocks.requestObj = undefined
    serverMocks.throwOnSocketInspect = false
    delete process.env.TRUSTED_PROXY_HOPS
    delete process.env.TRUSTED_PROXY_HEADER
  })

  it('enforces rate limit when proxy IP headers are absent and x-correlation-id rotates', async () => {
    const limited = rateLimitMiddleware('registration', { maxRequests: 2, windowMs: 60_000 })

    // Requests 1 and 2 succeed even with distinct x-correlation-id headers and no IP headers
    serverMocks.headers.set('x-correlation-id', crypto.randomUUID())
    const ctx1 = await runMiddlewareChain(limited)
    expect(ctx1.ipAddress).toBeNull()

    serverMocks.headers.set('x-correlation-id', crypto.randomUUID())
    const ctx2 = await runMiddlewareChain(limited)
    expect(ctx2.correlationId).not.toBe(ctx1.correlationId)

    // Requests 3+ must fail with RateLimitError (429)
    for (let attempt = 3; attempt <= 5; attempt += 1) {
      serverMocks.headers.set('x-correlation-id', crypto.randomUUID())
      let caught: unknown
      try {
        await runMiddlewareChain(limited)
      } catch (err) {
        caught = err
      }
      expect(caught).toBeInstanceOf(RateLimitError)
      const rateErr = caught as RateLimitError
      expect(rateErr.statusCode).toBe(429)
      expect(rateErr.code).toBe('RATE_LIMITED')
      expect(rateErr.retryAfterSeconds).toBeGreaterThanOrEqual(1)
    }
  })

  it('enforces rate limit when neither IP headers nor correlation header are sent', async () => {
    const limited = rateLimitMiddleware('registration', { maxRequests: 2, windowMs: 60_000 })

    await expect(runMiddlewareChain(limited)).resolves.toBeDefined()
    await expect(runMiddlewareChain(limited)).resolves.toBeDefined()
    await expect(runMiddlewareChain(limited)).rejects.toBeInstanceOf(RateLimitError)
  })

  it('ignores spoofed proxy headers when TRUSTED_PROXY_HOPS is 0 and honors trusted proxy hops when configured', async () => {
    const limited = rateLimitMiddleware('registration', { maxRequests: 2, windowMs: 60_000 })

    // Default TRUSTED_PROXY_HOPS=0: forged x-real-ip and x-forwarded-for are ignored; uses socket IP
    serverMocks.requestIp = '203.0.113.50'
    serverMocks.headers.set('x-real-ip', '198.51.100.1')
    serverMocks.headers.set('x-forwarded-for', '198.51.100.2')
    const ctx1 = await runMiddlewareChain(limited)
    expect(ctx1.ipAddress).toBe('203.0.113.50')

    serverMocks.headers.set('x-real-ip', '198.51.100.99')
    serverMocks.headers.set('x-forwarded-for', '198.51.100.88')
    await expect(runMiddlewareChain(limited)).resolves.toBeDefined()

    // 3rd request from same socket IP is rate-limited despite rotating spoofed headers
    serverMocks.headers.set('x-real-ip', '198.51.100.101')
    await expect(runMiddlewareChain(limited)).rejects.toBeInstanceOf(RateLimitError)

    // With TRUSTED_PROXY_HOPS=1 and TRUSTED_PROXY_HEADER=x-real-ip, trusted proxy IP isolates budgets
    process.env.TRUSTED_PROXY_HOPS = '1'
    process.env.TRUSTED_PROXY_HEADER = 'x-real-ip'
    serverMocks.headers.set('x-real-ip', '203.0.113.51')
    serverMocks.headers.delete('x-forwarded-for')
    const trustedCtx = await runMiddlewareChain(limited)
    expect(trustedCtx.ipAddress).toBe('203.0.113.51')
  })

  it('extracts socket remoteAddress when proxy headers are absent and tolerates missing StartEvent', async () => {
    const limited = rateLimitMiddleware('registration', { maxRequests: 1, windowMs: 60_000 })

    serverMocks.requestIp = '198.51.100.77:54321'
    const ctx = await runMiddlewareChain(limited)
    expect(ctx.ipAddress).toBe('198.51.100.77')

    await expect(runMiddlewareChain(limited)).rejects.toBeInstanceOf(RateLimitError)

    // When socket inspection throws outside a request event, falls back to null / unknown-client
    serverMocks.requestIp = undefined
    serverMocks.throwOnSocketInspect = true
    const ctxFallback = await runMiddlewareChain(limited)
    expect(ctxFallback.ipAddress).toBeNull()
    await expect(runMiddlewareChain(limited)).rejects.toBeInstanceOf(RateLimitError)
  })

  it('prunes expired keys from slidingWindows and bounds active map size', () => {
    const baseNow = 1_700_000_000_000
    const cfg = { maxRequests: 2, windowMs: 60_000 }

    for (let i = 0; i < 25; i += 1) {
      expect(checkSlidingWindowRateLimit('inquiry', `192.0.2.${i}`, cfg, baseNow).allowed).toBe(
        true,
      )
    }
    expect(getRateLimitStoreSize()).toBe(25)

    // Advance beyond windowMs + prune interval so automatic sweep clears expired keys
    const afterExpiry = baseNow + 65_000
    expect(checkSlidingWindowRateLimit('inquiry', '198.51.100.1', cfg, afterExpiry).allowed).toBe(
      true,
    )
    expect(getRateLimitStoreSize()).toBe(1)

    // Explicit prune removes entries once expired
    expect(pruneExpiredRateLimits(afterExpiry + 65_000)).toBe(1)
    expect(getRateLimitStoreSize()).toBe(0)

    // Bounded capacity eviction under active high-cardinality flood
    for (let i = 0; i < MAX_SLIDING_WINDOW_ENTRIES + 50; i += 1) {
      checkSlidingWindowRateLimit('auth', `flood-client-${i}`, cfg, afterExpiry + 100_000)
    }
    expect(getRateLimitStoreSize()).toBeLessThanOrEqual(MAX_SLIDING_WINDOW_ENTRIES)
  })

  it('validates x-correlation-id as UUID and falls back to generated UUID when malformed', async () => {
    const validUuid = '550e8400-e29b-41d4-a716-446655440000'
    expect(resolveCorrelationId(`  ${validUuid}  `)).toBe(validUuid)

    for (const invalid of [
      undefined,
      null,
      '',
      '   ',
      'trace-123',
      'not-a-uuid',
      '550e8400-e29b-41d4-a716-44665544000z',
    ]) {
      const resolved = resolveCorrelationId(invalid)
      expect(resolved).toMatch(UUID_REGEX)
      expect(resolved).not.toBe(invalid)
    }

    // Verify via middleware execution
    const runCtx = async () => {
      let captured: RequestContextData | undefined
      await (
        requestContextMiddleware as unknown as {
          options: {
            server: (args: {
              next: (opts: { context: RequestContextData }) => Promise<void>
            }) => Promise<void>
          }
        }
      ).options.server({
        next: async ({ context }) => {
          captured = context
        },
      })
      return captured!
    }

    serverMocks.headers.set('x-correlation-id', 'trace-123')
    const invalidCtx = await runCtx()
    expect(invalidCtx.correlationId).toMatch(UUID_REGEX)
    expect(invalidCtx.correlationId).not.toBe('trace-123')

    serverMocks.headers.set('x-correlation-id', validUuid)
    const validCtx = await runCtx()
    expect(validCtx.correlationId).toBe(validUuid)
  })

  it('normalizes ip:port / [ipv6]:port headers and rejects invalid IPs to null', async () => {
    expect(normalizeIpAddress('203.0.113.5')).toBe('203.0.113.5')
    expect(normalizeIpAddress('203.0.113.5:41234')).toBe('203.0.113.5')
    expect(normalizeIpAddress('2001:db8::1')).toBe('2001:db8::1')
    expect(normalizeIpAddress('[2001:db8::1]:443')).toBe('2001:db8::1')
    expect(normalizeIpAddress('[::1]')).toBe('::1')

    for (const bad of [
      '',
      null,
      undefined,
      'not-an-ip',
      '999.999.999.999',
      '203.0.113.5:abc',
      '203.0.113.5:99999',
      '203.0.113.5:0',
      'fe80::1%eth0',
      '[2001:db8::1]:99999',
    ]) {
      expect(normalizeIpAddress(bad)).toBeNull()
    }

    process.env.TRUSTED_PROXY_HOPS = '1'
    const limited = rateLimitMiddleware('inquiry', { maxRequests: 5, windowMs: 60_000 })

    serverMocks.headers.set('x-forwarded-for', '203.0.113.5:41234, 10.0.0.1')
    const ipv4Ctx = await runMiddlewareChain(limited)
    expect(ipv4Ctx.ipAddress).toBe('10.0.0.1')

    process.env.TRUSTED_PROXY_HOPS = '2'
    const ipv4Hop2Ctx = await runMiddlewareChain(limited)
    expect(ipv4Hop2Ctx.ipAddress).toBe('203.0.113.5')

    serverMocks.headers.set('x-forwarded-for', '[2001:db8::42]:8443')
    const ipv6Ctx = await runMiddlewareChain(limited)
    expect(ipv6Ctx.ipAddress).toBe('2001:db8::42')

    serverMocks.headers.set('x-forwarded-for', 'malformed-header-value')
    const badCtx = await runMiddlewareChain(limited)
    expect(badCtx.ipAddress).toBeNull()
  })
})
