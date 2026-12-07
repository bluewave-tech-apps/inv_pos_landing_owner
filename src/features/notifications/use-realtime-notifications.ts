import { createBrowserClient } from '@supabase/ssr'
import { useRouter } from '@tanstack/react-router'
import { useEffect } from 'react'
import { toast } from 'sonner'
import type { Database } from '@/types/database.types'

/**
 * Subscribes to Supabase Realtime inserts on `bluewave_core.notification_recipients`
 * for the authenticated staff member and refreshes notification routes cleanly.
 */
export function useRealtimeNotifications(platformUserId: string | undefined) {
  const router = useRouter()

  useEffect(() => {
    const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined
    const supabaseKey = (import.meta.env.VITE_SUPABASE_KEY ??
      import.meta.env.VITE_SUPABASE_ANON_KEY) as string | undefined

    if (!platformUserId || !supabaseUrl || !supabaseKey) return

    const client = createBrowserClient<Database, 'bluewave_core'>(supabaseUrl, supabaseKey, {
      db: { schema: 'bluewave_core' },
    })

    const channel = client
      .channel(`staff-notifications-${platformUserId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'bluewave_core',
          table: 'notification_recipients',
          filter: `recipient_platform_user_id=eq.${platformUserId}`,
        },
        () => {
          toast.info('New control-plane notification received.')
          void router.invalidate()
        },
      )
      .subscribe()

    return () => {
      void client.removeChannel(channel)
    }
  }, [platformUserId, router])
}
