import postgres from 'postgres'
import { afterAll, describe, expect, it } from 'vitest'
import { runHealthCheck } from '@/routes/api/health'
import { getServerEnv } from '@/server/env'

const env = getServerEnv()
const sql = postgres(env.DIRECT_URL ?? env.DATABASE_URL, { max: 2 })

afterAll(async () => {
  await sql.end({ timeout: 5 })
})

describe('M1 database isolation, seed integrity, PostgREST exposure, and /api/health', () => {
  it('preserves existing public schema tables (278) and keeps public._prisma_migrations free of bluewave mutations', async () => {
    const [publicTables] = await sql<{ count: string }[]>`
      SELECT count(*)::text AS count
      FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
    `
    const [prismaMigrations] = await sql<{ count: string }[]>`
      SELECT count(*)::text AS count FROM public._prisma_migrations
    `
    const [bluewaveMigrations] = await sql<{ count: string }[]>`
      SELECT count(*)::text AS count
      FROM public._prisma_migrations
      WHERE migration_name ILIKE '%bluewave%'
    `

    const [bluewaveInPublic] = await sql<{ count: string }[]>`
      SELECT count(*)::text AS count
      FROM information_schema.tables
      WHERE table_schema = 'public'
        AND table_name IN (
          'platform_settings',
          'platform_modules',
          'platform_screens',
          'platform_roles',
          'platform_permissions',
          'platform_users',
          'platform_audit_logs',
          'tenant_registration_requests',
          'public_inquiries',
          'public_site_settings',
          'background_jobs'
        )
    `

    expect(Number(publicTables?.count)).toBeGreaterThanOrEqual(278)
    expect(Number(prismaMigrations?.count)).toBeGreaterThanOrEqual(66)
    expect(Number(bluewaveMigrations?.count)).toBe(0)
    expect(Number(bluewaveInPublic?.count)).toBe(0)
  })

  it('creates all 17 bluewave_core foundation tables with FORCE ROW LEVEL SECURITY', async () => {
    const [bwTables] = await sql<{ count: string }[]>`
      SELECT count(*)::text AS count
      FROM information_schema.tables
      WHERE table_schema = 'bluewave_core' AND table_type = 'BASE TABLE'
    `
    const [unforced] = await sql<{ count: string }[]>`
      SELECT count(*)::text AS count
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'bluewave_core'
        AND c.relkind = 'r'
        AND (NOT c.relrowsecurity OR NOT c.relforcerowsecurity)
    `

    expect(Number(bwTables?.count)).toBeGreaterThanOrEqual(17)
    expect(Number(unforced?.count)).toBe(0)
  })

  it('seeds 6 roles, 17 modules, 33 screens, 11 jobs, USD/en settings, and sys_admin-exclusive approval permissions', async () => {
    const roles = await sql<{ code: string }[]>`
      SELECT code FROM bluewave_core.platform_roles ORDER BY code
    `
    expect(roles.map((r) => r.code)).toEqual([
      'app_owner',
      'auditor',
      'billing_manager',
      'sales_manager',
      'support_agent',
      'sys_admin',
    ])

    const [modules] = await sql<{ count: string }[]>`
      SELECT count(*)::text AS count FROM bluewave_core.platform_modules
    `
    const [screens] = await sql<{ count: string }[]>`
      SELECT count(*)::text AS count FROM bluewave_core.platform_screens
    `
    const [jobs] = await sql<{ count: string }[]>`
      SELECT count(*)::text AS count FROM bluewave_core.background_jobs
    `
    expect(Number(modules?.count)).toBe(17)
    expect(Number(screens?.count)).toBe(33)
    expect(Number(jobs?.count)).toBe(11)

    const [settings] = await sql<{ default_currency_code: string; default_locale: string }[]>`
      SELECT default_currency_code, default_locale
      FROM bluewave_core.platform_settings
      WHERE setting_key = 'default'
    `
    expect(settings?.default_currency_code).toBe('USD')
    expect(settings?.default_locale).toBe('en')

    const approveHolders = await sql<{ role_code: string; perm_code: string }[]>`
      SELECT r.code AS role_code, p.code AS perm_code
      FROM bluewave_core.platform_role_permissions rp
      JOIN bluewave_core.platform_roles r ON r.id = rp.role_id
      JOIN bluewave_core.platform_permissions p ON p.id = rp.permission_id
      WHERE p.code IN ('registrations.approve', 'registrations.reject')
    `
    expect(approveHolders.length).toBe(4)
    expect(
      approveHolders.every((row) => row.role_code === 'sys_admin' || row.role_code === 'app_owner'),
    ).toBe(true)
  })

  it('exposes bluewave_core on PostgREST (:8001) to service_role while denying anon base table reads', async () => {
    const serviceRes = await fetch(`${env.VITE_SUPABASE_URL}/rest/v1/`, {
      headers: {
        apikey: env.SUPABASE_SERVICE_ROLE_KEY,
        Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
        'Accept-Profile': 'bluewave_core',
      },
    })
    expect(serviceRes.status).toBe(200)
    expect(serviceRes.headers.get('content-profile')).toBe('bluewave_core')

    const anonRes = await fetch(`${env.VITE_SUPABASE_URL}/rest/v1/platform_settings?select=id`, {
      headers: {
        apikey: env.supabaseAnonKey,
        Authorization: `Bearer ${env.supabaseAnonKey}`,
        'Accept-Profile': 'bluewave_core',
      },
    })
    expect([401, 403]).toContain(anonRes.status)
  })

  it('returns HTTP 200 ok from /api/health handler', async () => {
    const result = await runHealthCheck()
    expect(result.statusCode).toBe(200)
    expect(result.payload.status).toBe('ok')
    expect(result.payload.database).toBe('connected')
    expect(result.payload.schema).toBe('bluewave_core')
  })
})
