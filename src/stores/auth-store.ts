import { create } from 'zustand'
import type { PermissionCode } from '@/lib/permissions'
import type { PlatformSession, PlatformUserWithRoles } from '@/types/domain'

export type AuthSessionStatus = 'idle' | 'authenticated' | 'unauthenticated'

export interface AuthState {
  status: AuthSessionStatus
  session: PlatformSession | null
  user: PlatformUserWithRoles | null
  authUser: PlatformSession['authUser'] | null
  permissions: PermissionCode[]
  isAuthenticated: boolean
  setSession: (session: PlatformSession | null) => void
  updateUserDetails: (
    patch: Partial<Pick<PlatformUserWithRoles, 'fullName' | 'avatarUrl' | 'lastLoginAt'>>,
  ) => void
  clearSession: () => void
}

export const useAuthStore = create<AuthState>((set) => ({
  status: 'idle',
  session: null,
  user: null,
  authUser: null,
  permissions: [],
  isAuthenticated: false,

  setSession: (session) =>
    set({
      status: session ? 'authenticated' : 'unauthenticated',
      session,
      user: session?.platformUser ?? null,
      authUser: session?.authUser ?? null,
      permissions: session?.permissions ?? [],
      isAuthenticated: Boolean(session),
    }),

  updateUserDetails: (patch) =>
    set((state) => {
      if (!state.session || !state.user) return state
      const nextUser: PlatformUserWithRoles = {
        ...state.user,
        ...patch,
      }
      return {
        user: nextUser,
        session: {
          ...state.session,
          platformUser: nextUser,
        },
      }
    }),

  clearSession: () =>
    set({
      status: 'unauthenticated',
      session: null,
      user: null,
      authUser: null,
      permissions: [],
      isAuthenticated: false,
    }),
}))

/**
 * Resolves the active session safely across SSR and client hydration.
 * While Zustand is still 'idle' (SSR + first paint), returns the per-request initialSession
 * to avoid cross-request leakage or hydration mismatch; once hydrated, returns reactive store state.
 */
export function useResolvedAuthSession(
  initialSession?: PlatformSession | null,
): PlatformSession | null {
  const status = useAuthStore((s) => s.status)
  const session = useAuthStore((s) => s.session)
  if (status === 'idle') {
    return initialSession ?? null
  }
  return session
}
