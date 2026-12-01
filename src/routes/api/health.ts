import { createFileRoute } from '@tanstack/react-router'
import { getServerEnv } from '@/server/env'
import { createSupabaseAdminClient } from '@/server/supabase'

export interface HealthPayload {
  status: 'ok' | 'degraded'
  timestamp: string
  database: 'connected' | 'error'
  schema: 'bluewave_core'
}

export async function runHealthCheck(): Promise<{ statusCode: number; payload: HealthPayload }> {
  const timestamp = new Date().toISOString()

  try {
    getServerEnv()
    const admin = createSupabaseAdminClient()
    const { error } = await admin.from('platform_settings').select('id').limit(1)

    if (error) {
      return {
        statusCode: 503,
        payload: {
          status: 'degraded',
          timestamp,
          database: 'error',
          schema: 'bluewave_core',
        },
      }
    }

    return {
      statusCode: 200,
      payload: {
        status: 'ok',
        timestamp,
        database: 'connected',
        schema: 'bluewave_core',
      },
    }
  } catch {
    return {
      statusCode: 503,
      payload: {
        status: 'degraded',
        timestamp,
        database: 'error',
        schema: 'bluewave_core',
      },
    }
  }
}

export const Route = createFileRoute('/api/health')({
  server: {
    handlers: {
      GET: async () => {
        const { statusCode, payload } = await runHealthCheck()
        return Response.json(payload, { status: statusCode })
      },
    },
  },
})
