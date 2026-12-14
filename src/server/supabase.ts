import { createServerClient } from '@supabase/ssr'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { getCookies, setCookie } from '@tanstack/react-start/server'
import type { Database } from '@/types/database.types'
import { getServerEnv } from './env'

export type BluewaveSupabaseClient = SupabaseClient<Database, 'bluewave_core'>

export function createSupabaseServerClient(): BluewaveSupabaseClient {
  if (typeof window !== 'undefined') {
    throw new Error('createSupabaseServerClient() must only be called on the server.')
  }

  const env = getServerEnv()
  const isProd = env.NODE_ENV === 'production'

  return createServerClient<Database, 'bluewave_core'>(env.VITE_SUPABASE_URL, env.supabaseAnonKey, {
    db: { schema: 'bluewave_core' },
    cookies: {
      getAll() {
        const allCookies = getCookies()
        return Object.entries(allCookies).map(([name, value]) => ({
          name,
          value: value ?? '',
        }))
      },
      setAll(cookiesToSet) {
        for (const { name, value, options } of cookiesToSet) {
          // Spread @supabase/ssr defaults first so hardened attributes cannot be downgraded.
          // Note: httpOnly remains false intentionally because useRealtimeNotifications creates a
          // browser client for Supabase Realtime WebSockets; mitigated via strict CSP & CSRF checks.
          setCookie(name, value, {
            ...options,
            path: '/',
            sameSite: 'lax',
            httpOnly: false,
            secure: isProd,
          })
        }
      },
    },
  })
}

export const createServerSupabaseClient = createSupabaseServerClient

export function createSupabaseAdminClient(): BluewaveSupabaseClient {
  if (typeof window !== 'undefined') {
    throw new Error('createSupabaseAdminClient() must NEVER be called in browser context.')
  }

  const env = getServerEnv()

  return createClient<Database, 'bluewave_core'>(
    env.VITE_SUPABASE_URL,
    env.SUPABASE_SERVICE_ROLE_KEY,
    {
      db: { schema: 'bluewave_core' },
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    },
  )
}

export const createServiceSupabaseClient = createSupabaseAdminClient
