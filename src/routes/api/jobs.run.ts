import crypto from 'node:crypto'
import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'
import { getServerEnv } from '@/server/env'
import { runBackgroundJobs } from '@/server/jobs/runners'
import { toErrorResponse } from '@/server/middleware/error'

const bodySchema = z
  .object({
    jobCode: z.string().trim().min(1).default('all'),
    idempotencyKey: z.string().trim().max(160).optional(),
  })
  .optional()

function isAuthorizedJobRunner(request: Request): boolean {
  const auth = request.headers.get('authorization') ?? ''
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : ''
  if (!token) return false

  let secret: string | undefined
  try {
    secret = getServerEnv().JOB_RUNNER_SECRET ?? process.env.JOB_RUNNER_SECRET
  } catch {
    secret = process.env.JOB_RUNNER_SECRET
  }
  if (!secret) return false

  const hashA = crypto.createHash('sha256').update(token).digest()
  const hashB = crypto.createHash('sha256').update(secret).digest()
  return crypto.timingSafeEqual(hashA, hashB)
}

export const Route = createFileRoute('/api/jobs/run')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          if (!isAuthorizedJobRunner(request)) {
            return Response.json(
              { error: 'Unauthorized background job runner bearer token.' },
              { status: 401 },
            )
          }

          let raw: unknown = {}
          try {
            const text = await request.text()
            raw = text ? JSON.parse(text) : {}
          } catch {
            return Response.json({ error: 'Invalid JSON body.' }, { status: 400 })
          }

          const parsed = bodySchema.safeParse(raw)
          if (!parsed.success) {
            return Response.json({ error: 'Invalid job runner payload.' }, { status: 400 })
          }

          const summary = await runBackgroundJobs({
            jobKey: parsed.data?.jobCode ?? 'all',
            idempotencyKey: parsed.data?.idempotencyKey,
          })

          return Response.json({
            ok: true,
            executedAt: new Date().toISOString(),
            runs: summary,
          })
        } catch (err) {
          return toErrorResponse(err)
        }
      },
    },
  },
})
