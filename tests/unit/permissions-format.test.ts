import { beforeEach, describe, expect, it } from 'vitest'
import { formatCurrency, formatDate, formatDateTime, formatNumber } from '@/lib/format'
import { hasAllPermissions, hasAnyPermission, hasPermission, PERMISSIONS } from '@/lib/permissions'
import { sanitizeAuditValue } from '@/server/audit'
import { AppError, serializeError, ValidationError } from '@/server/middleware/error'
import {
  checkSlidingWindowRateLimit,
  resetRateLimitsForTest,
} from '@/server/middleware/rate-limit.server'
import { useUiStore } from '@/stores/ui-store'

describe('permissions helpers', () => {
  it('defines critical control-plane permissions', () => {
    expect(PERMISSIONS.REGISTRATIONS_APPROVE).toBe('registrations.approve')
    expect(PERMISSIONS.REGISTRATIONS_REJECT).toBe('registrations.reject')
    expect(PERMISSIONS.AUDIT_VIEW).toBe('audit.view')
    expect(PERMISSIONS.FEATURES_MANAGE).toBe('features.manage')
    expect(PERMISSIONS.INVOICES_MANAGE).toBe('invoices.manage')
  })

  it('evaluates single, all, and any permission checks', () => {
    const granted = new Set([PERMISSIONS.DASHBOARD_VIEW, PERMISSIONS.TENANTS_VIEW])
    expect(hasPermission(granted, PERMISSIONS.DASHBOARD_VIEW)).toBe(true)
    expect(hasPermission(granted, PERMISSIONS.REGISTRATIONS_APPROVE)).toBe(false)
    expect(hasAllPermissions(granted, [PERMISSIONS.DASHBOARD_VIEW, PERMISSIONS.TENANTS_VIEW])).toBe(
      true,
    )
    expect(
      hasAllPermissions(granted, [PERMISSIONS.DASHBOARD_VIEW, PERMISSIONS.REGISTRATIONS_APPROVE]),
    ).toBe(false)
    expect(
      hasAnyPermission(granted, [PERMISSIONS.REGISTRATIONS_APPROVE, PERMISSIONS.TENANTS_VIEW]),
    ).toBe(true)
    expect(hasPermission(null, PERMISSIONS.DASHBOARD_VIEW)).toBe(false)
  })
})

describe('formatters', () => {
  it('formats multi-currency amounts accurately', () => {
    expect(formatCurrency('149.0000', 'USD', 'en-US')).toBe('$149.00')
    expect(formatCurrency(12.345, 'KWD', 'en-US')).toContain('12.345')
    expect(formatCurrency(1500, 'JPY', 'en-US')).toBe('¥1,500')
  })

  it('formats numbers and ISO dates safely', () => {
    expect(formatNumber('12345.678', 'en-US')).toBe('12,345.68')
    expect(formatDate('2026-11-30T12:00:00Z')).toBe('Nov 30, 2026')
    expect(formatDateTime(null)).toBe('—')
    expect(formatDate('not-a-date')).toBe('—')
  })
})

describe('useUiStore', () => {
  beforeEach(() => {
    useUiStore.setState({
      sidebarCollapsed: false,
      theme: 'light',
      locale: 'en',
      dir: 'ltr',
    })
  })

  it('updates sidebar, theme, and RTL locale direction', () => {
    expect(useUiStore.getState().dir).toBe('ltr')
    useUiStore.getState().toggleSidebar()
    expect(useUiStore.getState().sidebarCollapsed).toBe(true)

    useUiStore.getState().setTheme('dark')
    expect(useUiStore.getState().theme).toBe('dark')

    useUiStore.getState().setLocale('ar')
    expect(useUiStore.getState().locale).toBe('ar')
    expect(useUiStore.getState().dir).toBe('rtl')
  })
})

describe('audit sanitization, error serialization & rate limiting', () => {
  beforeEach(() => {
    resetRateLimitsForTest()
  })

  it('redacts sensitive fields recursively from audit payloads', () => {
    const sanitized = sanitizeAuditValue({
      companyName: 'BlueWave',
      passwordHash: 'secret123',
      nested: {
        api_key: 'live_key',
        authorizationHeader: 'Bearer abc',
        safeField: 42,
      },
    }) as Record<string, unknown>

    expect(sanitized.companyName).toBe('BlueWave')
    expect(sanitized.passwordHash).toBe('[REDACTED]')
    const nested = sanitized.nested as Record<string, unknown>
    expect(nested.api_key).toBe('[REDACTED]')
    expect(nested.authorizationHeader).toBe('[REDACTED]')
    expect(nested.safeField).toBe(42)
  })

  it('masks internal 500 error details and exposes typed 4xx AppError messages', () => {
    const internal = serializeError(new Error('SQL syntax near password=xyz'), 'corr-1')
    expect(internal.statusCode).toBe(500)
    expect(internal.body.error.message).not.toContain('password=xyz')
    expect(internal.body.error.correlationId).toBe('corr-1')

    const validation = serializeError(new ValidationError('Invalid email'), 'corr-2')
    expect(validation.statusCode).toBe(400)
    expect(validation.body.error.message).toBe('Invalid email')

    const custom = new AppError('Secret DB failure', { statusCode: 500, exposeMessage: false })
    expect(serializeError(custom).body.error.message).not.toContain('Secret DB failure')
  })

  it('enforces sliding-window rate limits per bucket and identifier', () => {
    const now = 1_700_000_000_000
    const cfg = { windowMs: 60_000, maxRequests: 2 }

    expect(checkSlidingWindowRateLimit('inquiry', '10.0.0.1', cfg, now).allowed).toBe(true)
    expect(checkSlidingWindowRateLimit('inquiry', '10.0.0.1', cfg, now + 1000).allowed).toBe(true)
    const blocked = checkSlidingWindowRateLimit('inquiry', '10.0.0.1', cfg, now + 2000)
    expect(blocked.allowed).toBe(false)
    expect(blocked.retryAfterSeconds).toBeGreaterThanOrEqual(1)

    // After window passes, requests are allowed again
    expect(checkSlidingWindowRateLimit('inquiry', '10.0.0.1', cfg, now + 61_000).allowed).toBe(true)
  })
})
