import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resetEnvCacheForTest } from '@/server/env'
import { disconnectPrisma, getPrismaClient } from '@/server/prisma'

const TEST_ENV = {
  VITE_SUPABASE_URL: 'http://localhost:8001',
  VITE_SUPABASE_KEY: 'sb_publishable_test_key',
  SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_test_key',
  DATABASE_URL: 'postgresql://postgres:password@localhost:5433/inventory',
  NODE_ENV: 'test',
} as const

beforeEach(() => {
  resetEnvCacheForTest()
  for (const [key, value] of Object.entries(TEST_ENV)) {
    vi.stubEnv(key, value)
  }
})

afterEach(async () => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  resetEnvCacheForTest()
  await disconnectPrisma()
})

describe('getPrismaClient', () => {
  it('throws immediately when called in a browser context', () => {
    vi.stubGlobal('window', {})
    expect(() => getPrismaClient()).toThrow(
      'getPrismaClient() must NEVER be called in browser context.',
    )
  })

  it('returns the same singleton instance across calls in non-production environments', () => {
    const first = getPrismaClient()
    const second = getPrismaClient()
    expect(first).toBe(second)
  })

  it('returns the same singleton instance across calls in production', () => {
    vi.stubEnv('NODE_ENV', 'production')
    const first = getPrismaClient()
    const second = getPrismaClient()
    expect(first).toBe(second)
  })
})
