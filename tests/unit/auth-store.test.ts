import { beforeEach, describe, expect, it } from 'vitest'
import { evaluatePasswordStrength, getUserInitials } from '@/lib/avatar'
import { useAuthStore } from '@/stores/auth-store'
import type { PlatformSession } from '@/types/domain'

const mockSession: PlatformSession = {
  authUser: { id: 'auth-1', email: 'ahmed@bluewavetech.io' },
  platformUser: {
    id: 'pu-1',
    authUserId: 'auth-1',
    email: 'ahmed@bluewavetech.io',
    fullName: 'Ahmed Hassan',
    avatarUrl: null,
    status: 'active',
    isActive: true,
    lastLoginAt: '2026-12-01T10:00:00Z',
    createdAt: '2026-01-01T10:00:00Z',
    roles: [{ id: 'r-1', code: 'sys_admin', name: 'System Admin' }],
  },
  permissions: ['dashboard.view', 'tenants.view'],
  sidebarScreens: [],
}

describe('useAuthStore', () => {
  beforeEach(() => {
    useAuthStore.setState({
      status: 'idle',
      session: null,
      user: null,
      authUser: null,
      permissions: [],
      isAuthenticated: false,
    })
  })

  it('starts idle and unauthenticated', () => {
    const s = useAuthStore.getState()
    expect(s.status).toBe('idle')
    expect(s.isAuthenticated).toBe(false)
    expect(s.session).toBeNull()
  })

  it('setSession hydrates user details and permissions', () => {
    useAuthStore.getState().setSession(mockSession)
    const s = useAuthStore.getState()
    expect(s.status).toBe('authenticated')
    expect(s.isAuthenticated).toBe(true)
    expect(s.user?.fullName).toBe('Ahmed Hassan')
    expect(s.authUser?.id).toBe('auth-1')
    expect(s.permissions).toEqual(['dashboard.view', 'tenants.view'])
  })

  it('setSession(null) marks the store unauthenticated', () => {
    useAuthStore.getState().setSession(null)
    const s = useAuthStore.getState()
    expect(s.status).toBe('unauthenticated')
    expect(s.isAuthenticated).toBe(false)
    expect(s.user).toBeNull()
  })

  it('updateUserDetails patches both user and session.platformUser', () => {
    useAuthStore.getState().setSession(mockSession)
    useAuthStore.getState().updateUserDetails({ fullName: 'Updated Name' })
    const s = useAuthStore.getState()
    expect(s.user?.fullName).toBe('Updated Name')
    expect(s.session?.platformUser.fullName).toBe('Updated Name')
    expect(s.session?.platformUser.email).toBe('ahmed@bluewavetech.io')
    // original fixture must stay untouched (immutable update)
    expect(mockSession.platformUser.fullName).toBe('Ahmed Hassan')
  })

  it('updateUserDetails is a no-op without a session', () => {
    useAuthStore.getState().updateUserDetails({ fullName: 'Ghost' })
    expect(useAuthStore.getState().user).toBeNull()
  })

  it('clearSession resets everything', () => {
    useAuthStore.getState().setSession(mockSession)
    useAuthStore.getState().clearSession()
    const s = useAuthStore.getState()
    expect(s.status).toBe('unauthenticated')
    expect(s.session).toBeNull()
    expect(s.permissions).toEqual([])
    expect(s.isAuthenticated).toBe(false)
  })
})

describe('getUserInitials', () => {
  it('uses first + last initials for multi-word names', () => {
    expect(getUserInitials('Ahmed Hassan')).toBe('AH')
    expect(getUserInitials('  mona   el  sayed ')).toBe('MS')
  })

  it('uses first two characters for single-word names', () => {
    expect(getUserInitials('admin')).toBe('AD')
  })

  it('supports Arabic names', () => {
    expect(getUserInitials('أحمد حسن')).toBe('أح')
  })

  it('falls back to email, then BW', () => {
    expect(getUserInitials('', 'support@bluewave.io')).toBe('SU')
    expect(getUserInitials(null, null)).toBe('BW')
  })
})

describe('evaluatePasswordStrength', () => {
  it('returns empty for no input', () => {
    expect(evaluatePasswordStrength('').level).toBe('empty')
    expect(evaluatePasswordStrength('').score).toBe(0)
  })

  it('caps short passwords at weak', () => {
    const r = evaluatePasswordStrength('Ab1!')
    expect(r.level).toBe('weak')
    expect(r.checks.minLength).toBe(false)
  })

  it('grades progressively stronger passwords', () => {
    expect(evaluatePasswordStrength('abcdefgh').level).toBe('weak')
    expect(evaluatePasswordStrength('abcdefg1').level).toBe('fair')
    expect(evaluatePasswordStrength('Abcdefg1').level).toBe('good')
    expect(evaluatePasswordStrength('Abcdefg1!').level).toBe('strong')
  })

  it('reports individual checks', () => {
    const r = evaluatePasswordStrength('Abcdefg1!')
    expect(r.checks).toEqual({
      minLength: true,
      hasLower: true,
      hasUpper: true,
      hasNumber: true,
      hasSymbol: true,
    })
  })
})
