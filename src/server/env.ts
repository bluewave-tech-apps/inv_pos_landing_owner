import { z } from 'zod'

const FORBIDDEN_CLIENT_SECRET_PATTERN = /^VITE_.*(SECRET|SERVICE_ROLE)/i

export class EnvValidationError extends Error {
  public readonly offendingKeys: string[]

  constructor(message: string, offendingKeys: string[] = []) {
    super(message)
    this.name = 'EnvValidationError'
    this.offendingKeys = offendingKeys
  }
}

const serverEnvSchema = z.object({
  VITE_SUPABASE_URL: z.url(),
  VITE_SUPABASE_KEY: z.string().min(1).optional(),
  VITE_SUPABASE_ANON_KEY: z.string().min(1).optional(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1),
  DATABASE_URL: z.string().min(1),
  DIRECT_URL: z.string().min(1).optional(),
  PORT: z.coerce.number().int().positive().default(3066),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  APP_URL: z.url().default('http://localhost:3066'),
  JOB_RUNNER_SECRET: z.string().min(16).optional(),
  STRIPE_SECRET_KEY: z.string().optional(),
  STRIPE_WEBHOOK_SECRET: z.string().optional(),
  RESEND_API_KEY: z.string().optional(),
})

export type ServerEnv = z.infer<typeof serverEnvSchema> & {
  supabaseAnonKey: string
}

let cachedEnv: ServerEnv | null = null

export function resetEnvCacheForTest(): void {
  cachedEnv = null
}

export function validateEnv(rawEnv: Record<string, string | undefined> = process.env): ServerEnv {
  const offendingKeys = Object.keys(rawEnv).filter(
    (key) => FORBIDDEN_CLIENT_SECRET_PATTERN.test(key) && rawEnv[key] !== undefined,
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
