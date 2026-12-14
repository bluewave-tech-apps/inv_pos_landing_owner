import crypto from 'node:crypto'
import { isIP } from 'node:net'
import * as startServer from '@tanstack/react-start/server'
import { type BluewaveSupabaseClient, createSupabaseServerClient } from '@/server/supabase'

export interface RequestContextData {
  correlationId: string
  ipAddress: string | null
  userAgent: string | null
  supabase: BluewaveSupabaseClient
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function resolveCorrelationId(incoming: string | null | undefined): string {
  const trimmed = incoming?.trim()
  if (trimmed && UUID_REGEX.test(trimmed)) {
    return trimmed
  }
  return crypto.randomUUID()
}

export function normalizeIpAddress(raw: string | null | undefined): string | null {
  const trimmed = raw?.trim()
  if (!trimmed || trimmed.includes('%')) return null

  if (isIP(trimmed) !== 0) {
    return trimmed
  }

  // Strip optional port from bracketed IPv6: [2001:db8::1]:443 or [2001:db8::1]
  const bracketedIpv6 = /^\[([^\]]+)\](?::(\d{1,5}))?$/.exec(trimmed)
  if (bracketedIpv6?.[1]) {
    const port = bracketedIpv6[2] !== undefined ? Number(bracketedIpv6[2]) : null
    if ((port === null || (port >= 1 && port <= 65535)) && isIP(bracketedIpv6[1]) === 6) {
      return bracketedIpv6[1]
    }
    return null
  }

  // Strip optional port from IPv4: 203.0.113.5:41234
  const ipv4WithPort = /^(\d{1,3}(?:\.\d{1,3}){3}):(\d{1,5})$/.exec(trimmed)
  if (ipv4WithPort?.[1] && ipv4WithPort[2]) {
    const port = Number(ipv4WithPort[2])
    if (port >= 1 && port <= 65535 && isIP(ipv4WithPort[1]) === 4) {
      return ipv4WithPort[1]
    }
    return null
  }

  return null
}

function extractSocketIp(): string | null {
  try {
    if (typeof startServer.getRequestIP === 'function') {
      const normalized = normalizeIpAddress(startServer.getRequestIP())
      if (normalized) return normalized
    }
    if (typeof startServer.getRequest === 'function') {
      const req = startServer.getRequest() as unknown as {
        ip?: string
        context?: { clientAddress?: string }
        runtime?: { node?: { req?: { socket?: { remoteAddress?: string } } } }
        socket?: { remoteAddress?: string }
      }
      const candidate =
        req?.context?.clientAddress ??
        req?.ip ??
        req?.runtime?.node?.req?.socket?.remoteAddress ??
        req?.socket?.remoteAddress
      return normalizeIpAddress(candidate)
    }
  } catch {
    // Outside an active TanStack Start request event (e.g. unit test mocks)
  }
  return null
}

function getTrustedProxyConfig(): { hops: number; headerName?: string } {
  const rawHops = Number(process.env.TRUSTED_PROXY_HOPS ?? '0')
  const hops = Number.isInteger(rawHops) && rawHops > 0 ? Math.min(rawHops, 10) : 0
  const headerName = process.env.TRUSTED_PROXY_HEADER?.trim().toLowerCase() || undefined
  return { hops, headerName }
}

export function extractClientIp(): string | null {
  const { hops, headerName } = getTrustedProxyConfig()

  if (hops > 0) {
    if (headerName) {
      const trustedHeaderIp = normalizeIpAddress(startServer.getRequestHeader(headerName))
      if (trustedHeaderIp) return trustedHeaderIp
    }

    const forwarded = startServer.getRequestHeader('x-forwarded-for')
    if (forwarded) {
      const validIps = forwarded
        .split(',')
        .map((part) => normalizeIpAddress(part))
        .filter((ip): ip is string => ip !== null)
      if (validIps.length > 0) {
        const idx = Math.max(0, validIps.length - hops)
        return validIps[idx] ?? null
      }
    }

    const realIp = normalizeIpAddress(startServer.getRequestHeader('x-real-ip'))
    if (realIp) return realIp
  }

  return extractSocketIp()
}

export function buildRequestContext(): RequestContextData {
  const correlationId = resolveCorrelationId(startServer.getRequestHeader('x-correlation-id'))
  const ipAddress = extractClientIp()
  const userAgent = startServer.getRequestHeader('user-agent')?.trim() || null
  const supabase = createSupabaseServerClient()

  return {
    correlationId,
    ipAddress,
    userAgent,
    supabase,
  }
}
