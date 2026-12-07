import crypto from 'node:crypto'
import { createFileRoute } from '@tanstack/react-router'
import { getServerEnv } from '@/server/env'
import { toErrorResponse } from '@/server/middleware/error'
import { ingestUsageEvent } from '@/server/usage/metering-engine'

function timingSafeEqualString(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a).digest()
  const hashB = crypto.createHash('sha256').update(b).digest()
  return crypto.timingSafeEqual(hashA, hashB)
}

function isAuthorizedUsageIngestRequest(request: Request): boolean {
  const authHeader =
    request.headers.get('authorization') ?? request.headers.get('x-usage-token') ?? ''
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : authHeader.trim()
  if (!token) return false

  let envSecret: string | undefined
  try {
    const env = getServerEnv()
    envSecret = process.env.USAGE_INGEST_SECRET ?? env.JOB_RUNNER_SECRET
  } catch {
    envSecret = process.env.USAGE_INGEST_SECRET ?? process.env.JOB_RUNNER_SECRET
  }

  if (!envSecret) return false
  return timingSafeEqualString(token, envSecret)
}

export const Route = createFileRoute('/api/usage/events')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          if (!isAuthorizedUsageIngestRequest(request)) {
            return Response.json(
              { error: 'Unauthorized server-to-server usage ingestion token.' },
              { status: 401 },
            )
          }

          let body: unknown
          try {
            body = await request.json()
          } catch {
            return Response.json({ error: 'Invalid JSON request body.' }, { status: 400 })
          }

          const result = await ingestUsageEvent(body)
          return Response.json(result, {
            status: result.deduplicated ? 200 : 201,
          })
        } catch (err) {
          return toErrorResponse(err)
        }
      },
    },
  },
})
