import { z } from 'zod'

const FORBIDDEN_CLIENT_SECRET_PATTERN =
  /^VITE_.*(SECRET|SERVICE_ROLE|PRIVATE|PASSWORD|TOKEN|DATABASE_URL|DIRECT_URL|ENCRYPTION|API_KEY|WEBHOOK)/i
const ALLOWED_VITE_PUBLIC_KEYS = new Set(['VITE_SUPABASE_KEY', 'VITE_SUPABASE_ANON_KEY'])

export class EnvValidationError extends Error {
  public readonly offendingKeys: string[]

  constructor(message: string, offendingKeys: string[] = []) {
    super(message)
    this.name = 'EnvValidationError'
    this.offendingKeys = offendingKeys
  }
}

const emptyToUndefined = (val: unknown): unknown =>
  typeof val === 'string' && val.trim() === '' ? undefined : val

const normalizedLowerOptional = (val: unknown): unknown => {
  if (typeof val !== 'string') return val
  const trimmed = val.trim().toLowerCase()
  return trimmed === '' ? undefined : trimmed
}

const serverEnvSchema = z
  .object({
    VITE_SUPABASE_URL: z.url(),
    VITE_SUPABASE_KEY: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
    VITE_SUPABASE_ANON_KEY: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
    SUPABASE_SERVICE_ROLE_KEY: z.string().min(1),
    DATABASE_URL: z.string().min(1),
    DIRECT_URL: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
    PORT: z.coerce.number().int().positive().default(3066),
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    APP_URL: z.url().default('http://localhost:3066'),
    JOB_RUNNER_SECRET: z.preprocess(emptyToUndefined, z.string().min(16).optional()),
    USAGE_INGEST_SECRET: z.preprocess(emptyToUndefined, z.string().min(16).optional()),
    STRIPE_SECRET_KEY: z.preprocess(emptyToUndefined, z.string().optional()),
    STRIPE_WEBHOOK_SECRET: z.preprocess(emptyToUndefined, z.string().optional()),
    RESEND_API_KEY: z.preprocess(emptyToUndefined, z.string().optional()),
    TRUSTED_PROXY_HOPS: z.preprocess(
      emptyToUndefined,
      z.coerce.number().int().min(0).max(10).default(0),
    ),
    TRUSTED_PROXY_HEADER: z.preprocess(emptyToUndefined, z.string().trim().min(1).optional()),
    ALLOW_PAYMENT_SIMULATION: z.preprocess(
      normalizedLowerOptional,
      z.enum(['true', 'false']).optional(),
    ),
    PG_SSL: z.preprocess(
      normalizedLowerOptional,
      z.enum(['disable', 'false', 'no-verify', 'require', 'verify-full', 'true']).optional(),
    ),
    PG_SSL_REJECT_UNAUTHORIZED: z.preprocess(
      normalizedLowerOptional,
      z.enum(['true', 'false']).optional(),
    ),
    PG_POOL_MAX: z.preprocess(
      emptyToUndefined,
      z.coerce.number().int().positive().max(100).optional(),
    ),
    PG_IDLE_TIMEOUT_MS: z.preprocess(
      emptyToUndefined,
      z.coerce.number().int().nonnegative().optional(),
    ),
    PG_CONNECTION_TIMEOUT_MS: z.preprocess(
      emptyToUndefined,
      z.coerce.number().int().positive().optional(),
    ),
  })
  .superRefine((data, ctx) => {
    if (data.NODE_ENV === 'production') {
      try {
        const host = new URL(data.APP_URL).hostname.toLowerCase()
        if (host === 'localhost' || host === '127.0.0.1' || host === '::1') {
          ctx.addIssue({
            code: 'custom',
            path: ['APP_URL'],
            message: 'APP_URL must not point to localhost in production.',
          })
        }
      } catch {
        ctx.addIssue({
          code: 'custom',
          path: ['APP_URL'],
          message: 'APP_URL is invalid.',
        })
      }

      if (data.JOB_RUNNER_SECRET && data.JOB_RUNNER_SECRET.length < 32) {
        ctx.addIssue({
          code: 'custom',
          path: ['JOB_RUNNER_SECRET'],
          message: 'JOB_RUNNER_SECRET must be at least 32 characters in production.',
        })
      }
      if (data.USAGE_INGEST_SECRET && data.USAGE_INGEST_SECRET.length < 32) {
        ctx.addIssue({
          code: 'custom',
          path: ['USAGE_INGEST_SECRET'],
          message: 'USAGE_INGEST_SECRET must be at least 32 characters in production.',
        })
      }
    }
  })

export type ServerEnv = z.infer<typeof serverEnvSchema> & {
  supabaseAnonKey: string
}

export type PgSslConfig = false | { rejectUnauthorized: boolean } | undefined

export function resolvePgSslConfig(
  env: Pick<ServerEnv, 'PG_SSL' | 'PG_SSL_REJECT_UNAUTHORIZED'>,
): PgSslConfig {
  if (!env.PG_SSL) {
    return undefined
  }
  if (env.PG_SSL === 'disable' || env.PG_SSL === 'false') {
    return false
  }
  if (env.PG_SSL === 'no-verify' || env.PG_SSL_REJECT_UNAUTHORIZED === 'false') {
    return { rejectUnauthorized: false }
  }
  return { rejectUnauthorized: true }
}

let cachedEnv: ServerEnv | null = null

export function resetEnvCacheForTest(): void {
  cachedEnv = null
}

export function validateEnv(rawEnv: Record<string, string | undefined> = process.env): ServerEnv {
  const offendingKeys = Object.keys(rawEnv).filter(
    (key) =>
      !ALLOWED_VITE_PUBLIC_KEYS.has(key) &&
      FORBIDDEN_CLIENT_SECRET_PATTERN.test(key) &&
      rawEnv[key] !== undefined,
  )

  if (offendingKeys.length > 0) {
    throw new EnvValidationError(
      `Security violation: client-exposed secret variable(s) detected (${offendingKeys.join(', ')}). Remove VITE_ prefix and use server-only environment variables.`,
      offendingKeys,
    )
  }

  const parsed = serverEnvSchema.safeParse(rawEnv)
  if (!parsed.success) {
    const issuePaths = parsed.error.issues.map((issue) => issue.path.join('.') || 'env')
    throw new EnvValidationError(
      `Invalid server environment configuration for: ${issuePaths.join(', ')}`,
      issuePaths,
    )
  }

  const supabaseAnonKey = parsed.data.VITE_SUPABASE_KEY ?? parsed.data.VITE_SUPABASE_ANON_KEY
  if (!supabaseAnonKey) {
    throw new EnvValidationError(
      'Invalid server environment configuration: VITE_SUPABASE_KEY or VITE_SUPABASE_ANON_KEY must be provided.',
      ['VITE_SUPABASE_KEY', 'VITE_SUPABASE_ANON_KEY'],
    )
  }

  return {
    ...parsed.data,
    supabaseAnonKey,
  }
}

export function getServerEnv(): ServerEnv {
  if (typeof window !== 'undefined') {
    throw new EnvValidationError('getServerEnv() must never be invoked in browser context.')
  }

  if (!cachedEnv) {
    cachedEnv = validateEnv(process.env)
  }
  return cachedEnv
}
