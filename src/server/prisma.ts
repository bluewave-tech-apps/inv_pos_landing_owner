import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '@/generated/prisma/client'
import { getServerEnv } from './env'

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
  const adapter = new PrismaPg({ connectionString: env.DATABASE_URL }, { schema: 'bluewave_core' })
  const client = new PrismaClient({ adapter })

  if (env.NODE_ENV !== 'production') {
    globalForPrisma.__bluewavePrisma = client
  }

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
