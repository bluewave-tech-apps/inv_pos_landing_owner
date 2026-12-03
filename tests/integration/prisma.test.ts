import { afterAll, describe, expect, it } from 'vitest'
import { disconnectPrisma, getPrismaClient } from '@/server/prisma'

afterAll(async () => {
  await disconnectPrisma()
})

describe('Prisma bluewave_core integration', () => {
  it('queries seeded platform_settings and platform_roles in bluewave_core', async () => {
    const prisma = getPrismaClient()

    const settings = await prisma.platform_settings.findUnique({
      where: { setting_key: 'default' },
      select: {
        setting_key: true,
        default_currency_code: true,
        default_locale: true,
      },
    })

    expect(settings).toEqual({
      setting_key: 'default',
      default_currency_code: 'USD',
      default_locale: 'en',
    })

    const roles = await prisma.platform_roles.findMany({
      select: { code: true },
      orderBy: { code: 'asc' },
    })

    expect(roles.map((r) => r.code)).toEqual([
      'app_owner',
      'auditor',
      'billing_manager',
      'sales_manager',
      'support_agent',
      'sys_admin',
    ])
  })

  it('queries introspected bluewave_core public views', async () => {
    const prisma = getPrismaClient()
    const products = await prisma.v_public_products.findMany({
      take: 5,
      orderBy: { display_order: 'asc' },
      select: { id: true, code: true, name: true },
    })

    expect(Array.isArray(products)).toBe(true)
  })
})
