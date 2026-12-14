import { z } from 'zod'

const SAFE_HTTP_PROTOCOLS = new Set(['http:', 'https:'])
const ALLOWED_INTERNAL_REDIRECT_PREFIXES = ['/admin', '/auth/reset-password']

export function isSafeHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw.trim())
    return SAFE_HTTP_PROTOCOLS.has(parsed.protocol.toLowerCase())
  } catch {
    return false
  }
}

export const safeHttpUrlSchema = z
  .string()
  .trim()
  .url('Must be a valid URL.')
  .refine(isSafeHttpUrl, 'URL must use http:// or https://.')

export function toSafeHttpUrl(raw: string | null | undefined): string | null {
  if (!raw) return null
  const trimmed = raw.trim()
  if (!trimmed || !isSafeHttpUrl(trimmed)) {
    return null
  }
  return trimmed
}

export function sanitizeInternalRedirectPath(
  candidate: string | null | undefined,
  fallback = '/admin',
  allowedPrefixes: readonly string[] = ALLOWED_INTERNAL_REDIRECT_PREFIXES,
): string {
  if (!candidate) return fallback
  const trimmed = candidate.trim()
  if (!trimmed?.startsWith('/') || trimmed.startsWith('//') || trimmed.includes('\\')) {
    return fallback
  }
  // Reject ASCII control characters (CR/LF/TAB/NULL)
  for (let i = 0; i < trimmed.length; i += 1) {
    if (trimmed.charCodeAt(i) < 0x20 || trimmed.charCodeAt(i) === 0x7f) {
      return fallback
    }
  }

  try {
    const base = 'https://bluewave.internal'
    const parsed = new URL(trimmed, base)
    if (parsed.origin !== base) {
      return fallback
    }
    const matchesAllowed = allowedPrefixes.some(
      (prefix) => parsed.pathname === prefix || parsed.pathname.startsWith(`${prefix}/`),
    )
    if (!matchesAllowed) {
      return fallback
    }
    return `${parsed.pathname}${parsed.search}${parsed.hash}`
  } catch {
    return fallback
  }
}

export function sanitizePostgrestSearchTerm(
  raw: string | null | undefined,
  maxLength = 120,
): string {
  if (!raw) return ''
  return raw
    .trim()
    .slice(0, maxLength)
    .replace(/[(),."\\]/g, ' ')
    .replace(/[%_]/g, (ch) => `\\${ch}`)
    .replace(/\s+/g, ' ')
    .trim()
}

export function escapeSqlLikePattern(raw: string, maxLength = 100): string {
  return raw
    .trim()
    .slice(0, maxLength)
    .replace(/[\\%_]/g, (ch) => `\\${ch}`)
}

export function sanitizeFilename(raw: string, fallback = 'document.pdf'): string {
  const cleaned = raw.trim().replace(/[^A-Za-z0-9._-]/g, '_')
  if (!cleaned || cleaned === '.' || cleaned === '..') {
    return fallback
  }
  return cleaned.slice(0, 120)
}
