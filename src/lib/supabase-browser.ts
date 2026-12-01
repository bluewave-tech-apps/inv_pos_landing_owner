import { createBrowserClient } from '@supabase/ssr'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/types/database.types'

let browserClient: SupabaseClient<Database, 'bluewave_core'> | null = null

export function createSupabaseBrowserClient(): SupabaseClient<Database, 'bluewave_core'> {
  const url = import.meta.env.VITE_SUPABASE_URL
  const anonKey = import.meta.env.VITE_SUPABASE_KEY || import.meta.env.VITE_SUPABASE_ANON_KEY

  if (!url || !anonKey) {
    throw new Error(
      'Missing VITE_SUPABASE_URL or VITE_SUPABASE_KEY / VITE_SUPABASE_ANON_KEY in browser environment.',
    )
  }

  return createBrowserClient<Database, 'bluewave_core'>(url, anonKey, {
    db: { schema: 'bluewave_core' },
  })
}

export function getSupabaseBrowserClient(): SupabaseClient<Database, 'bluewave_core'> {
  if (typeof window === 'undefined') {
    throw new Error('getSupabaseBrowserClient() is intended for browser execution only.')
  }
  if (!browserClient) {
    browserClient = createSupabaseBrowserClient()
  }
  return browserClient
}
