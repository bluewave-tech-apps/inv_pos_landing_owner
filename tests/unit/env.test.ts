import { afterEach, describe, expect, it } from 'vitest'
import {
  EnvValidationError,
  resetEnvCacheForTest,
  resolvePgSslConfig,
  validateEnv,
} from '@/server/env'

const BASE_VALID_ENV = {
  VITE_SUPABASE_URL: 'http://localhost:8001',
  VITE_SUPABASE_KEY: 'sb_publishable_test_key',
  SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_test_key',
  DATABASE_URL: 'postgresql://postgres:password@localhost:5433/inventory',
  PORT: '3066',
  NODE_ENV: 'test',
  APP_URL: 'http://localhost:3066',
} as const

afterEach(() => {
  resetEnvCacheForTest()
})

describe('validateEnv', () => {
  it('accepts valid environment using VITE_SUPABASE_KEY', () => {
    const env = validateEnv({ ...BASE_VALID_ENV })
    expect(env.VITE_SUPABASE_URL).toBe('http://localhost:8001')
    expect(env.supabaseAnonKey).toBe('sb_publishable_test_key')
    expect(env.PORT).toBe(3066)
    expect(env.NODE_ENV).toBe('test')
  })

  it('accepts VITE_SUPABASE_ANON_KEY when VITE_SUPABASE_KEY is absent', () => {
    const { VITE_SUPABASE_KEY: _unused, ...withoutViteKey } = BASE_VALID_ENV
    const env = validateEnv({
      ...withoutViteKey,
      VITE_SUPABASE_ANON_KEY: 'anon_fallback_key',
    })
    expect(env.supabaseAnonKey).toBe('anon_fallback_key')
  })

  it.each(['VITE_SUPABASE_SECRET_KEY', 'VITE_SERVICE_ROLE_KEY', 'VITE_MY_SECRET'])(
    'rejects client-exposed secret key %s without leaking its value',
    (forbiddenKey) => {
      const secretSentinel = 'DO_NOT_LEAK_THIS_VALUE_12345'
      let thrown: unknown
      try {
        validateEnv({
          ...BASE_VALID_ENV,
          [forbiddenKey]: secretSentinel,
        })
      } catch (err) {
        thrown = err
      }

      expect(thrown).toBeInstanceOf(EnvValidationError)
      const envErr = thrown as EnvValidationError
      expect(envErr.offendingKeys).toContain(forbiddenKey)
      expect(envErr.message).toContain(forbiddenKey)
      expect(envErr.message).not.toContain(secretSentinel)
    },
  )

  it('rejects missing SUPABASE_SERVICE_ROLE_KEY', () => {
    const { SUPABASE_SERVICE_ROLE_KEY: _unused, ...missingSecret } = BASE_VALID_ENV
    expect(() => validateEnv(missingSecret)).toThrow(EnvValidationError)
  })

  it('rejects missing both VITE_SUPABASE_KEY and VITE_SUPABASE_ANON_KEY', () => {
    const { VITE_SUPABASE_KEY: _unused, ...missingAnon } = BASE_VALID_ENV
    expect(() => validateEnv(missingAnon)).toThrow(EnvValidationError)
  })

  it('rejects invalid VITE_SUPABASE_URL', () => {
    expect(() =>
      validateEnv({
        ...BASE_VALID_ENV,
        VITE_SUPABASE_URL: 'not-a-valid-url',
      }),
    ).toThrow(EnvValidationError)
  })

  it('normalizes empty-string optional variables to undefined', () => {
    const env = validateEnv({
      ...BASE_VALID_ENV,
      JOB_RUNNER_SECRET: '',
      USAGE_INGEST_SECRET: '   ',
      STRIPE_SECRET_KEY: '',
      STRIPE_WEBHOOK_SECRET: '',
      RESEND_API_KEY: '',
      PG_SSL: '',
      PG_SSL_REJECT_UNAUTHORIZED: '',
      PG_POOL_MAX: '',
      PG_IDLE_TIMEOUT_MS: '',
      PG_CONNECTION_TIMEOUT_MS: '',
    })

    expect(env.JOB_RUNNER_SECRET).toBeUndefined()
    expect(env.USAGE_INGEST_SECRET).toBeUndefined()
    expect(env.PG_SSL).toBeUndefined()
    expect(env.PG_POOL_MAX).toBeUndefined()
  })

  it('parses PG pool options and USAGE_INGEST_SECRET', () => {
    const env = validateEnv({
      ...BASE_VALID_ENV,
      USAGE_INGEST_SECRET: '0123456789abcdef',
      PG_SSL: 'no-verify',
      PG_SSL_REJECT_UNAUTHORIZED: 'false',
      PG_POOL_MAX: '10',
      PG_IDLE_TIMEOUT_MS: '30000',
      PG_CONNECTION_TIMEOUT_MS: '5000',
    })

    expect(env.USAGE_INGEST_SECRET).toBe('0123456789abcdef')
    expect(env.PG_SSL).toBe('no-verify')
    expect(env.PG_SSL_REJECT_UNAUTHORIZED).toBe('false')
    expect(env.PG_POOL_MAX).toBe(10)
    expect(env.PG_IDLE_TIMEOUT_MS).toBe(30000)
    expect(env.PG_CONNECTION_TIMEOUT_MS).toBe(5000)
  })
})

describe('resolvePgSslConfig', () => {
  it('returns undefined when PG_SSL is unset', () => {
    expect(resolvePgSslConfig({ PG_SSL: undefined, PG_SSL_REJECT_UNAUTHORIZED: undefined })).toBeUndefined()
  })

  it.each(['disable', 'false'] as const)('returns false when PG_SSL is %s', (mode) => {
    expect(resolvePgSslConfig({ PG_SSL: mode, PG_SSL_REJECT_UNAUTHORIZED: undefined })).toBe(false)
  })

  it('returns rejectUnauthorized: false for no-verify', () => {
    expect(
      resolvePgSslConfig({ PG_SSL: 'no-verify', PG_SSL_REJECT_UNAUTHORIZED: undefined }),
    ).toEqual({ rejectUnauthorized: false })
  })

  it('returns rejectUnauthorized: true for require by default', () => {
    expect(
      resolvePgSslConfig({ PG_SSL: 'require', PG_SSL_REJECT_UNAUTHORIZED: undefined }),
    ).toEqual({ rejectUnauthorized: true })
  })

  it('honors PG_SSL_REJECT_UNAUTHORIZED=false when PG_SSL is require', () => {
    expect(
      resolvePgSslConfig({ PG_SSL: 'require', PG_SSL_REJECT_UNAUTHORIZED: 'false' }),
    ).toEqual({ rejectUnauthorized: false })
  })
})
