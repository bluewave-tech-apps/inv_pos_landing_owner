import { AsyncLocalStorage } from 'node:async_hooks'
import crypto from 'node:crypto'
import { getServerEnv } from '@/server/env'
import { AuthorizationError } from './error'

const cspNonceStorage = new AsyncLocalStorage<string>()

export function generateCspNonce(): string {
  return crypto.randomBytes(16).toString('base64')
}

export function runWithRequestCspNonce<T>(nonce: string, fn: () => T): T {
  return cspNonceStorage.run(nonce, fn)
}

export function getCurrentRequestCspNonce(): string | undefined {
  return cspNonceStorage.getStore()
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])
const MACHINE_TOKEN_EXEMPT_PREFIXES = ['/api/webhooks/', '/api/jobs/run', '/api/usage/events']

function toOriginAndWs(
  urlString: string | undefined,
): { httpOrigin: string; wsOrigin: string } | null {
  if (!urlString) return null
  try {
    const parsed = new URL(urlString)
    const wsProtocol = parsed.protocol === 'https:' ? 'wss:' : 'ws:'
    return {
      httpOrigin: parsed.origin,
      wsOrigin: `${wsProtocol}//${parsed.host}`,
    }
  } catch {
    return null
  }
}

export function buildContentSecurityPolicy(
  supabaseUrl?: string,
  options: { nonce?: string; allowDevUnsafeInline?: boolean } = {},
): string {
  const supa = toOriginAndWs(supabaseUrl)
  const connectSources = ["'self'"]
  const imgSources = ["'self'", 'data:', 'https:']
  if (supa) {
    connectSources.push(supa.httpOrigin, supa.wsOrigin)
    if (!imgSources.includes(supa.httpOrigin)) {
      imgSources.push(supa.httpOrigin)
    }
  }

  let scriptSrc = "script-src 'self'"
  if (options.allowDevUnsafeInline) {
    scriptSrc = "script-src 'self' 'unsafe-inline' 'unsafe-eval'"
  } else if (options.nonce) {
    scriptSrc = `script-src 'self' 'nonce-${options.nonce}'`
  }

  return [
    "default-src 'self'",
    scriptSrc,
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com",
    `img-src ${imgSources.join(' ')}`,
    `connect-src ${connectSources.join(' ')}`,
    "frame-src 'self'",
    "frame-ancestors 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; ')
}

export function shouldDisableHttpCache(request: Request): boolean {
  let pathname = '/'
  try {
    pathname = new URL(request.url).pathname
  } catch {
    return true
  }

  if (
    pathname === '/admin' ||
    pathname.startsWith('/admin/') ||
    pathname === '/auth' ||
    pathname.startsWith('/auth/') ||
    pathname.startsWith('/api/') ||
    pathname.startsWith('/_serverFn')
  ) {
    return true
  }

  const cookieHeader = request.headers.get('cookie') ?? ''
  if (/(?:^|;\s*)sb-[^=]+=/i.test(cookieHeader)) {
    return true
  }

  return false
}

export function buildSecurityHeaders(
  request: Request,
  options: {
    isProd?: boolean
    supabaseUrl?: string
    nonce?: string
    allowDevUnsafeInline?: boolean
  } = {},
): Record<string, string> {
  const isProd = options.isProd ?? process.env.NODE_ENV === 'production'
  const supabaseUrl = options.supabaseUrl ?? process.env.VITE_SUPABASE_URL
  const allowDevUnsafeInline =
    options.allowDevUnsafeInline ?? (!isProd && process.env.NODE_ENV === 'development')

  const headers: Record<string, string> = {
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'SAMEORIGIN',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
    'Content-Security-Policy': buildContentSecurityPolicy(supabaseUrl, {
      nonce: options.nonce,
      allowDevUnsafeInline,
    }),
  }

  if (isProd || request.url.startsWith('https://')) {
    headers['Strict-Transport-Security'] = 'max-age=63072000; includeSubDomains; preload'
  }

  if (shouldDisableHttpCache(request)) {
    headers['Cache-Control'] = 'private, no-store'
    headers.Vary = 'Cookie'
  } else {
    headers.Vary = 'Cookie'
  }

  return headers
}

export function getAllowedCsrfOrigins(
  request: Request,
  options: { appUrl?: string } = {},
): Set<string> {
  const allowedOrigins = new Set<string>()
  try {
    const requestOrigin = new URL(request.url).origin
    if (requestOrigin && requestOrigin !== 'null') {
      allowedOrigins.add(requestOrigin)
    }
  } catch {
    // invalid request URL yields no request origin
  }

  const resolvedAppUrl =
    options.appUrl ??
    (() => {
      try {
        return getServerEnv().APP_URL
      } catch {
        return process.env.APP_URL
      }
    })()

  if (resolvedAppUrl) {
    try {
      const appOrigin = new URL(resolvedAppUrl).origin
      if (appOrigin && appOrigin !== 'null') {
        allowedOrigins.add(appOrigin)
      }
    } catch {
      // ignore invalid fallback
    }
  }

  return allowedOrigins
}

export function isAllowedCsrfOrigin(
  candidateOrigin: string,
  request: Request,
  options: { appUrl?: string } = {},
): boolean {
  try {
    const normalized = new URL(candidateOrigin).origin
    if (!normalized || normalized === 'null') {
      return false
    }
    return getAllowedCsrfOrigins(request, options).has(normalized)
  } catch {
    return false
  }
}

export function validateCsrfOrigin(request: Request, options: { appUrl?: string } = {}): void {
  const method = request.method.toUpperCase()
  if (SAFE_METHODS.has(method)) {
    return
  }

  let pathname = '/'
  try {
    const parsedUrl = new URL(request.url)
    pathname = parsedUrl.pathname
  } catch {
    throw new AuthorizationError('Invalid request URL.', 'CSRF_ORIGIN_MISMATCH')
  }

  if (MACHINE_TOKEN_EXEMPT_PREFIXES.some((prefix) => pathname.startsWith(prefix))) {
    return
  }

  const allowedOrigins = getAllowedCsrfOrigins(request, options)

  const originHeader = request.headers.get('origin')
  if (originHeader) {
    try {
      const origin = new URL(originHeader).origin
      if (!allowedOrigins.has(origin)) {
        throw new AuthorizationError(
          'Cross-origin state-changing request rejected.',
          'CSRF_ORIGIN_MISMATCH',
        )
      }
      return
    } catch (err) {
      if (err instanceof AuthorizationError) throw err
      throw new AuthorizationError('Malformed Origin header.', 'CSRF_ORIGIN_MISMATCH')
    }
  }

  const secFetchSite = request.headers.get('sec-fetch-site')?.trim().toLowerCase()
  if (secFetchSite && secFetchSite !== 'same-origin' && secFetchSite !== 'none') {
    throw new AuthorizationError(
      'Cross-site state-changing request rejected.',
      'CSRF_ORIGIN_MISMATCH',
    )
  }
}
