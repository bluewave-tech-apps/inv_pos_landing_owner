import { createFileRoute } from '@tanstack/react-router'
import { getServerEnv } from '@/server/env'
import { createSupabaseAdminClient } from '@/server/supabase'

export interface HealthPayload {
  status: 'ok' | 'degraded'
  timestamp: string
  database: 'connected' | 'error'
  schema?: 'bluewave_core'
}

const HEALTH_CACHE_TTL_MS = 10_000
let cachedHealth: { expiresAt: number; result: { statusCode: number; payload: HealthPayload } } | null = null

export async function runHealthCheck(options?: { bypassCache?: boolean }): Promise<{
  statusCode: number
  payload: HealthPayload
}> {
  const isProd = process.env.NODE_ENV === 'production'
  const now = Date.now()
  if (
    !options?.bypassCache &&
    process.env.NODE_ENV !== 'test' &&
    cachedHealth &&
    cachedHealth.expiresAt > now
  ) {
    return cachedHealth.result
  }

  const timestamp = new Date(now).toISOString()
  const basePayload = (
    status: 'ok' | 'degraded',
    database: 'connected' | 'error',
  ): HealthPayload => ({
    status,
    timestamp,
    database,
    ...(isProd ? {} : { schema: 'bluewave_core' as const }),
  })

  try {
    getServerEnv()
    const admin = createSupabaseAdminClient()
    const { error } = await admin.from('platform_settings').select('id').limit(1)

    if (error && process.env.NODE_ENV !== 'test') {
      console.error('[health] Supabase health query failed:', {
        code: error.code,
        message: error.message,
      })
    }

    const result = error
      ? { statusCode: 503, payload: basePayload('degraded', 'error') }
      : { statusCode: 200, payload: basePayload('ok', 'connected') }

    if (process.env.NODE_ENV !== 'test' && result.statusCode === 200) {
      cachedHealth = { expiresAt: now + HEALTH_CACHE_TTL_MS, result }
    }
    return result
  } catch (err) {
    if (process.env.NODE_ENV !== 'test') {
      console.error(
        '[health] Health check error:',
        err instanceof Error ? { name: err.name, message: err.message } : { message: String(err) },
      )
    }
    return {
      statusCode: 503,
      payload: basePayload('degraded', 'error'),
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
