import { afterEach, describe, expect, it } from 'vitest'
import { EnvValidationError, resetEnvCacheForTest, validateEnv } from '@/server/env'

const BASE_VALID_ENV = {
  VITE_SUPABASE_URL: 'http://localhost:8001',
  VITE_SUPABASE_KEY: 'sb_publishable_test_key',
  SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_test_key',
  DATABASE_URL: 'postgresql://postgres:password@localhost:5433/inventory',
  PORT: '3055',
  NODE_ENV: 'test',
  APP_URL: 'http://localhost:3055',
} as const

afterEach(() => {
  resetEnvCacheForTest()
})

describe('validateEnv', () => {
  it('accepts valid environment using VITE_SUPABASE_KEY', () => {
    const env = validateEnv({ ...BASE_VALID_ENV })
    expect(env.VITE_SUPABASE_URL).toBe('http://localhost:8001')
    expect(env.supabaseAnonKey).toBe('sb_publishable_test_key')
    expect(env.PORT).toBe(3055)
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
})
