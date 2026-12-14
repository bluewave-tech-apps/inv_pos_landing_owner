import { PrismaPg } from '@prisma/adapter-pg'
import type { PoolConfig } from 'pg'
import { PrismaClient } from '@/generated/prisma/client'
import { getServerEnv, resolvePgSslConfig } from './env'

const globalForPrisma = globalThis as unknown as {
  __bluewavePrisma?: PrismaClient
}

/**
 * Returns the lazily initialized server-only PrismaClient bound to `bluewave_core`.
 */
export function getPrismaClient(): PrismaClient {
  if (typeof window !== 'undefined') {
    throw new Error('getPrismaClient() must NEVER be called in browser context.')
  }

  if (globalForPrisma.__bluewavePrisma) {
    return globalForPrisma.__bluewavePrisma
  }

  const env = getServerEnv()
  const ssl = resolvePgSslConfig(env)
  const poolConfig: PoolConfig = {
    connectionString: env.DATABASE_URL,
    ...(ssl !== undefined ? { ssl } : {}),
    ...(env.PG_POOL_MAX !== undefined ? { max: env.PG_POOL_MAX } : {}),
    ...(env.PG_IDLE_TIMEOUT_MS !== undefined ? { idleTimeoutMillis: env.PG_IDLE_TIMEOUT_MS } : {}),
    ...(env.PG_CONNECTION_TIMEOUT_MS !== undefined
      ? { connectionTimeoutMillis: env.PG_CONNECTION_TIMEOUT_MS }
      : {}),
  }

  const adapter = new PrismaPg(poolConfig, { schema: 'bluewave_core' })
  const client = new PrismaClient({ adapter })

  globalForPrisma.__bluewavePrisma = client

  return client
}

/**
 * Disconnects the cached PrismaClient singleton and clears the global reference.
 */
export async function disconnectPrisma(): Promise<void> {
  if (globalForPrisma.__bluewavePrisma) {
    await globalForPrisma.__bluewavePrisma.$disconnect()
    globalForPrisma.__bluewavePrisma = undefined
  }
}
