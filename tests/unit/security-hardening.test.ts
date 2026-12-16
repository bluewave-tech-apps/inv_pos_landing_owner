import crypto from 'node:crypto'
import { isCsrfRequestAllowed } from '@tanstack/react-start'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  safeHttpUrlSchema,
  sanitizeFilename,
  sanitizeInternalRedirectPath,
  sanitizePostgrestSearchTerm,
  toSafeHttpUrl,
} from '@/lib/url-safety'
import { isAuthorizedUsageIngestRequest } from '@/routes/api/usage.events'
import { sanitizeAuditValue } from '@/server/audit'
import { EnvValidationError, resetEnvCacheForTest, validateEnv } from '@/server/env'
import { updatePlatformSettingsSchema } from '@/server/functions/rbac.server'
import { extractClientIp } from '@/server/middleware/request-context.server'
import { AppError, formatSanitizedServerError } from '@/server/middleware/error'
import {
  buildContentSecurityPolicy,
  buildSecurityHeaders,
  isAllowedCsrfOrigin,
  shouldDisableHttpCache,
  validateCsrfOrigin,
} from '@/server/middleware/security-headers.server'
import { StripePaymentAdapter } from '@/server/payments/stripe'
import { csrfMiddleware, serverFnCsrfOptions, startInstance } from '@/start'

const serverMocks = vi.hoisted(() => ({
  headers: new Map<string, string | undefined>(),
  requestIp: undefined as string | undefined,
}))

vi.mock('@tanstack/react-start/server', () => ({
  getRequestHeader: (name: string) => serverMocks.headers.get(name.toLowerCase()),
  getRequestIP: () => serverMocks.requestIp,
  getRequest: () => ({}),
}))

const BASE_ENV = {
  VITE_SUPABASE_URL: 'https://project.supabase.co',
  VITE_SUPABASE_KEY: 'sb_publishable_test_key',
  SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_test_key',
  DATABASE_URL: 'postgresql://postgres:password@localhost:5433/inventory',
  NODE_ENV: 'test',
  APP_URL: 'https://app.bluewave.example.com',
} as const

describe('Security hardening unit regressions', () => {
  beforeEach(() => {
    serverMocks.headers.clear()
    serverMocks.requestIp = undefined
    resetEnvCacheForTest()
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    resetEnvCacheForTest()
  })

  it('builds strict production CSP with per-request nonce and no unsafe-inline/unsafe-eval', () => {
    const csp = buildContentSecurityPolicy('https://tenant.supabase.co', {
      nonce: 'abc123nonce',
      allowDevUnsafeInline: false,
    })

    expect(csp).toContain("default-src 'self'")
    expect(csp).toContain("script-src 'self' 'nonce-abc123nonce'")
    expect(csp).not.toContain("'unsafe-eval'")
    expect(csp).toContain('https://tenant.supabase.co')
    expect(csp).toContain('wss://tenant.supabase.co')
    expect(csp).toContain("object-src 'none'")
    expect(csp).toContain("frame-ancestors 'self'")
  })

  it('sets hardened security headers and disables caching for admin, auth, api, and cookie requests', () => {
    const adminReq = new Request('https://app.bluewave.example.com/admin/tenants')
    const adminHeaders = buildSecurityHeaders(adminReq, { isProd: true, nonce: 'n1' })

    expect(adminHeaders['X-Content-Type-Options']).toBe('nosniff')
    expect(adminHeaders['X-Frame-Options']).toBe('SAMEORIGIN')
    expect(adminHeaders['Referrer-Policy']).toBe('strict-origin-when-cross-origin')
    expect(adminHeaders['Strict-Transport-Security']).toContain('max-age=63072000')
    expect(adminHeaders['Cache-Control']).toBe('private, no-store')
    expect(adminHeaders.Vary).toBe('Cookie')
    expect(adminHeaders['Content-Security-Policy']).toContain("'nonce-n1'")

    const publicReq = new Request('https://app.bluewave.example.com/pricing')
    expect(shouldDisableHttpCache(publicReq)).toBe(false)

    const authedPublicReq = new Request('https://app.bluewave.example.com/pricing', {
      headers: { cookie: 'sb-local-auth-token=secret' },
    })
    expect(shouldDisableHttpCache(authedPublicReq)).toBe(true)
  })

  it('enforces CSRF Origin and Sec-Fetch-Site validation on mutating routes', () => {
    const getReq = new Request('https://app.bluewave.example.com/admin/tenants', {
      method: 'GET',
      headers: { origin: 'https://evil.example' },
    })
    expect(() => validateCsrfOrigin(getReq)).not.toThrow()

    const sameOriginPost = new Request('https://app.bluewave.example.com/_serverFn/test', {
      method: 'POST',
      headers: { origin: 'https://app.bluewave.example.com' },
    })
    expect(() => validateCsrfOrigin(sameOriginPost)).not.toThrow()

    const crossOriginPost = new Request('https://app.bluewave.example.com/_serverFn/test', {
      method: 'POST',
      headers: { origin: 'https://attacker.example' },
    })
    expect(() => validateCsrfOrigin(crossOriginPost)).toThrow(/Cross-origin/)

    const crossSiteFetch = new Request('https://app.bluewave.example.com/_serverFn/test', {
      method: 'POST',
      headers: { 'sec-fetch-site': 'cross-site' },
    })
    expect(() => validateCsrfOrigin(crossSiteFetch)).toThrow(/Cross-site/)

    const webhookPost = new Request(
      'https://app.bluewave.example.com/api/webhooks/payments/stripe',
      {
        method: 'POST',
        headers: { origin: 'https://stripe.com' },
      },
    )
    expect(() => validateCsrfOrigin(webhookPost)).not.toThrow()
  })

  it('validates allowed CSRF origins including reverse-proxy APP_URL and rejects opaque null origins', () => {
    const proxiedReq = new Request('http://127.0.0.1:4000/_serverFn/test')

    expect(
      isAllowedCsrfOrigin('http://127.0.0.1:4000', proxiedReq, {
        appUrl: 'https://app.bluewave.example.com',
      }),
    ).toBe(true)
    expect(
      isAllowedCsrfOrigin('https://app.bluewave.example.com', proxiedReq, {
        appUrl: 'https://app.bluewave.example.com',
      }),
    ).toBe(true)
    expect(
      isAllowedCsrfOrigin('https://attacker.example', proxiedReq, {
        appUrl: 'https://app.bluewave.example.com',
      }),
    ).toBe(false)
    expect(
      isAllowedCsrfOrigin('null', proxiedReq, {
        appUrl: 'https://app.bluewave.example.com',
      }),
    ).toBe(false)
    expect(
      isAllowedCsrfOrigin('data:text/html,hi', proxiedReq, {
        appUrl: 'https://app.bluewave.example.com',
      }),
    ).toBe(false)
    expect(
      isAllowedCsrfOrigin('not-a-url', proxiedReq, {
        appUrl: 'https://app.bluewave.example.com',
      }),
    ).toBe(false)
  })

  it('registers TanStack Start CSRF middleware in startInstance and protects GET and POST server functions fail-closed', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', BASE_ENV.VITE_SUPABASE_URL)
    vi.stubEnv('VITE_SUPABASE_KEY', BASE_ENV.VITE_SUPABASE_KEY)
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', BASE_ENV.SUPABASE_SERVICE_ROLE_KEY)
    vi.stubEnv('DATABASE_URL', BASE_ENV.DATABASE_URL)
    vi.stubEnv('APP_URL', BASE_ENV.APP_URL)
    resetEnvCacheForTest()

    const startOptions = await startInstance.getOptions()
    const requestMiddlewares = startOptions.requestMiddleware ?? []
    expect(requestMiddlewares).toHaveLength(2)
    expect(requestMiddlewares[1]).toBe(csrfMiddleware)
    expect(Symbol.for('tanstack-start:csrf-middleware') in csrfMiddleware).toBe(true)

    expect(serverFnCsrfOptions.filter({ handlerType: 'serverFn' } as never)).toBe(true)
    expect(serverFnCsrfOptions.filter({ handlerType: 'router' } as never)).toBe(false)
    expect(serverFnCsrfOptions.filter({ handlerType: 'route' } as never)).toBe(false)

    const makeCtx = (request: Request) => ({ request, handlerType: 'serverFn' }) as never

    for (const method of ['GET', 'POST'] as const) {
      expect(
        await isCsrfRequestAllowed(
          serverFnCsrfOptions,
          makeCtx(
            new Request('https://app.bluewave.example.com/_serverFn/test', {
              method,
              headers: { 'sec-fetch-site': 'same-origin' },
            }),
          ),
        ),
      ).toBe(true)

      expect(
        await isCsrfRequestAllowed(
          serverFnCsrfOptions,
          makeCtx(
            new Request('http://127.0.0.1:4000/_serverFn/test', {
              method,
              headers: { origin: 'https://app.bluewave.example.com' },
            }),
          ),
        ),
      ).toBe(true)

      expect(
        await isCsrfRequestAllowed(
          serverFnCsrfOptions,
          makeCtx(
            new Request('http://127.0.0.1:4000/_serverFn/test', {
              method,
              headers: { referer: 'https://app.bluewave.example.com/admin/tenants' },
            }),
          ),
        ),
      ).toBe(true)

      expect(
        await isCsrfRequestAllowed(
          serverFnCsrfOptions,
          makeCtx(
            new Request('https://app.bluewave.example.com/_serverFn/test', {
              method,
              headers: { 'sec-fetch-site': 'cross-site' },
            }),
          ),
        ),
      ).toBe(false)

      expect(
        await isCsrfRequestAllowed(
          serverFnCsrfOptions,
          makeCtx(
            new Request('https://app.bluewave.example.com/_serverFn/test', {
              method,
              headers: { 'sec-fetch-site': 'none' },
            }),
          ),
        ),
      ).toBe(false)

      expect(
        await isCsrfRequestAllowed(
          serverFnCsrfOptions,
          makeCtx(
            new Request('https://app.bluewave.example.com/_serverFn/test', {
              method,
              headers: { origin: 'https://attacker.example' },
            }),
          ),
        ),
      ).toBe(false)

      expect(
        await isCsrfRequestAllowed(
          serverFnCsrfOptions,
          makeCtx(
            new Request('https://app.bluewave.example.com/_serverFn/test', {
              method,
              headers: { referer: 'https://attacker.example/exploit' },
            }),
          ),
        ),
      ).toBe(false)

      expect(
        await isCsrfRequestAllowed(
          serverFnCsrfOptions,
          makeCtx(new Request('https://app.bluewave.example.com/_serverFn/test', { method })),
        ),
      ).toBe(false)
    }

    const failureRes = serverFnCsrfOptions.failureResponse()
    expect(failureRes.status).toBe(403)
    const failureBody = (await failureRes.json()) as { error: { code: string } }
    expect(failureBody.error.code).toBe('CSRF_ORIGIN_MISMATCH')
  })

  it('ignores X-Forwarded-For unless TRUSTED_PROXY_HOPS > 0', () => {
    serverMocks.requestIp = '198.51.100.10'
    serverMocks.headers.set('x-forwarded-for', '1.2.3.4, 203.0.113.99')

    vi.stubEnv('TRUSTED_PROXY_HOPS', '0')
    expect(extractClientIp()).toBe('198.51.100.10')

    vi.stubEnv('TRUSTED_PROXY_HOPS', '1')
    expect(extractClientIp()).toBe('203.0.113.99')

    vi.stubEnv('TRUSTED_PROXY_HOPS', '2')
    expect(extractClientIp()).toBe('1.2.3.4')
  })

  it('blocks client-exposed VITE_* secret variable names via FORBIDDEN_CLIENT_SECRET_PATTERN', () => {
    expect(() =>
      validateEnv({
        ...BASE_ENV,
        VITE_RESEND_API_KEY: 're_exposed_secret',
      }),
    ).toThrow(EnvValidationError)

    expect(() =>
      validateEnv({
        ...BASE_ENV,
        VITE_STRIPE_WEBHOOK_SECRET: 'whsec_exposed',
      }),
    ).toThrow(EnvValidationError)

    expect(() =>
      validateEnv({
        ...BASE_ENV,
        VITE_PUBLIC_CONSOLE_URL: 'https://console.example.com',
      }),
    ).not.toThrow()
  })

  it('validates internal redirect paths, HTTP URLs, PostgREST filters, filenames, and invoice prefix', () => {
    expect(sanitizeInternalRedirectPath('https://evil.com/phish')).toBe('/admin')
    expect(sanitizeInternalRedirectPath('//evil.com')).toBe('/admin')
    expect(sanitizeInternalRedirectPath('/admin/tenants?tab=billing')).toBe(
      '/admin/tenants?tab=billing',
    )
    expect(sanitizeInternalRedirectPath('/auth/reset-password')).toBe('/auth/reset-password')
    expect(sanitizeInternalRedirectPath('/unknown-path')).toBe('/admin')

    expect(toSafeHttpUrl('javascript:alert(1)')).toBeNull()
    expect(toSafeHttpUrl('data:text/html,<script>alert(1)</script>')).toBeNull()
    expect(toSafeHttpUrl('https://bluewave.example.com/logo.png')).toBe(
      'https://bluewave.example.com/logo.png',
    )
    expect(safeHttpUrlSchema.safeParse('javascript:alert(1)').success).toBe(false)
    expect(safeHttpUrlSchema.safeParse('https://bluewave.example.com').success).toBe(true)

    expect(sanitizePostgrestSearchTerm('acme,status.eq.active()')).toBe('acme status eq active')
    expect(sanitizePostgrestSearchTerm('100%_off')).toBe('100\\%\\_off')

    expect(sanitizeFilename('../../etc/passwd')).toBe('.._.._etc_passwd')
    expect(sanitizeFilename('..')).toBe('document.pdf')

    expect(
      updatePlatformSettingsSchema.shape.invoiceNumberPrefix.safeParse('INV-BW_2026').success,
    ).toBe(true)
    expect(
      updatePlatformSettingsSchema.shape.invoiceNumberPrefix.safeParse('bad prefix!').success,
    ).toBe(false)
  })

  it('fails closed in production Stripe operations when secret is missing and scales ISO-4217 currencies', async () => {
    vi.stubEnv('NODE_ENV', 'production')
    vi.stubEnv('STRIPE_SECRET_KEY', '')

    const adapter = new StripePaymentAdapter()

    await expect(
      adapter.createCheckoutOrIntent({
        tenantId: crypto.randomUUID(),
        invoiceId: crypto.randomUUID(),
        amount: '25.00',
        currencyCode: 'USD',
        billingEmail: 'billing@example.com',
        idempotencyKey: 'idem-1',
      }),
    ).rejects.toMatchObject({
      statusCode: 503,
      code: 'PAYMENT_PROVIDER_UNCONFIGURED',
    })

    await expect(
      adapter.refundPayment({
        paymentId: crypto.randomUUID(),
        externalReference: 'pi_sim_test',
        amount: '10.00',
        currencyCode: 'USD',
        reason: 'duplicate',
        idempotencyKey: 'ref-1',
      }),
    ).rejects.toMatchObject({
      statusCode: 503,
      code: 'STRIPE_REFUND_UNAVAILABLE',
    })

    const jpyEvt = await adapter.parseWebhookEvent(
      JSON.stringify({
        id: 'evt_jpy',
        type: 'payment_intent.succeeded',
        data: { object: { id: 'pi_jpy', amount: 1500, currency: 'jpy' } },
      }),
    )
    expect(jpyEvt.amount).toBe('1500.0000')

    const kwdEvt = await adapter.parseWebhookEvent(
      JSON.stringify({
        id: 'evt_kwd',
        type: 'payment_intent.succeeded',
        data: { object: { id: 'pi_kwd', amount: 1500, currency: 'kwd' } },
      }),
    )
    expect(kwdEvt.amount).toBe('1.5000')

    const partialRefundEvt = await adapter.parseWebhookEvent(
      JSON.stringify({
        id: 'evt_refund',
        type: 'charge.refunded',
        data: {
          object: {
            id: 'ch_1',
            payment_intent: 'pi_1',
            amount: 2000,
            amount_refunded: 500,
            currency: 'usd',
          },
        },
      }),
    )
    expect(partialRefundEvt.status).toBe('partially_refunded')
    expect(partialRefundEvt.amount).toBe('5.0000')
  })

  it('requires dedicated USAGE_INGEST_SECRET without falling back to JOB_RUNNER_SECRET', () => {
    vi.stubEnv('JOB_RUNNER_SECRET', 'shared-job-runner-secret-value-12345')
    vi.stubEnv('USAGE_INGEST_SECRET', '')

    const reqWithJobToken = new Request('https://app.bluewave.example.com/api/usage/events', {
      method: 'POST',
      headers: {
        authorization: 'Bearer shared-job-runner-secret-value-12345',
      },
    })
    expect(isAuthorizedUsageIngestRequest(reqWithJobToken)).toBe(false)

    vi.stubEnv('USAGE_INGEST_SECRET', 'dedicated-usage-secret-value-12345')
    resetEnvCacheForTest()

    const reqWithUsageToken = new Request('https://app.bluewave.example.com/api/usage/events', {
      method: 'POST',
      headers: {
        authorization: 'Bearer dedicated-usage-secret-value-12345',
      },
    })
    expect(isAuthorizedUsageIngestRequest(reqWithUsageToken)).toBe(true)
    expect(isAuthorizedUsageIngestRequest(reqWithJobToken)).toBe(false)
  })

  it('handles circular references, deep nesting, sensitive keys, and embedded tokens in audit redaction', () => {
    const circular: Record<string, unknown> = {
      name: 'staff',
      password: 'plaintext-password',
      apiKey: 'plain-api-key',
      tokenValue: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxIn0.signature',
      nestedSecret: 'sb_secret_abcdef123456',
    }
    circular.self = circular

    const sanitized = sanitizeAuditValue(circular) as Record<string, unknown>
    expect(sanitized.name).toBe('staff')
    expect(sanitized.password).toBe('[REDACTED]')
    expect(sanitized.apiKey).toBe('[REDACTED]')
    expect(sanitized.tokenValue).toBe('[REDACTED]')
    expect(sanitized.nestedSecret).toBe('[REDACTED]')
    expect(sanitized.self).toBe('[CIRCULAR]')
  })

  it('masks 500 AppError and unhandled errors with safe Code and Ref without leaking details', () => {
    const appErr = new AppError(
      'Operational super_admin role is missing in tenant_secret_schema.',
      { statusCode: 500, code: 'PUBLIC_SUPER_ADMIN_ROLE_MISSING' },
    )
    const maskedAppErr = formatSanitizedServerError(appErr, 'ref12345')
    expect(maskedAppErr.logTag).toBe('[serverFn:error]')
    expect(maskedAppErr.logPayload).toEqual({
      ref: 'ref12345',
      code: 'PUBLIC_SUPER_ADMIN_ROLE_MISSING',
      statusCode: 500,
      message: 'Operational super_admin role is missing in tenant_secret_schema.',
    })
    expect(maskedAppErr.appError.message).toBe(
      'An unexpected server error occurred. (Code: PUBLIC_SUPER_ADMIN_ROLE_MISSING, Ref: ref12345)',
    )
    expect(maskedAppErr.appError.message).not.toContain('tenant_secret_schema')
    expect(maskedAppErr.appError.code).toBe('PUBLIC_SUPER_ADMIN_ROLE_MISSING')
    expect(maskedAppErr.appError.exposeMessage).toBe(true)

    const unhandled = new Error('password authentication failed for postgres://user:pass@db')
    const maskedUnhandled = formatSanitizedServerError(unhandled, 'ref67890')
    expect(maskedUnhandled.logTag).toBe('[serverFn:unhandled]')
    expect(maskedUnhandled.logPayload).toEqual({
      ref: 'ref67890',
      message: 'password authentication failed for postgres://user:pass@db',
    })
    expect(maskedUnhandled.appError.message).toBe(
      'An unexpected server error occurred. (Code: INTERNAL_ERROR, Ref: ref67890)',
    )
    expect(maskedUnhandled.appError.message).not.toContain('postgres://')
    expect(maskedUnhandled.appError.code).toBe('INTERNAL_ERROR')
    expect(maskedUnhandled.appError.statusCode).toBe(500)

    const unsafeCodeErr = new AppError('boom', {
      statusCode: 500,
      code: 'bad code; DROP TABLE',
    })
    const maskedUnsafe = formatSanitizedServerError(unsafeCodeErr, 'ref99999')
    expect(maskedUnsafe.appError.code).toBe('INTERNAL_ERROR')
    expect(maskedUnsafe.appError.message).toBe(
      'An unexpected server error occurred. (Code: INTERNAL_ERROR, Ref: ref99999)',
    )
  })
})
