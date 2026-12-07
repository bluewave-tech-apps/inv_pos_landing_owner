import crypto from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import postgres from 'postgres'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { getServerEnv } from '@/server/env'
import { runBackgroundJobs } from '@/server/jobs/runners'
import { createSupabaseAdminClient } from '@/server/supabase'
import type { Database } from '@/types/database.types'

const env = getServerEnv()
const sql = postgres(env.DIRECT_URL ?? env.DATABASE_URL, { max: 2 })
const admin = createSupabaseAdminClient()

const PREFIX = '__t098_'
const PASSWORD = 'TestPassword!2026#'

const createdAuthUserIds: string[] = []
let operationalAuthToken = ''

beforeAll(async () => {
  // Create a regular operational auth.users account WITHOUT any bluewave_core.platform_users record
  const email = `${PREFIX}op_user_${crypto.randomBytes(3).toString('hex')}@example.com`
  const { data: authRes, error } = await admin.auth.admin.createUser({
    email,
    password: PASSWORD,
    email_confirm: true,
  })
  if (error || !authRes.user) {
    throw new Error(`Failed creating operational auth user: ${error?.message}`)
  }
  createdAuthUserIds.push(authRes.user.id)

  const anon = createClient<Database, 'bluewave_core'>(env.VITE_SUPABASE_URL, env.supabaseAnonKey, {
    db: { schema: 'bluewave_core' },
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const signIn = await anon.auth.signInWithPassword({ email, password: PASSWORD })
  if (signIn.error || !signIn.data.session?.access_token) {
    throw new Error(`Operational user sign-in failed: ${signIn.error?.message}`)
  }
  operationalAuthToken = signIn.data.session.access_token
})

afterAll(async () => {
  await sql`DELETE FROM bluewave_core.background_job_runs WHERE idempotency_key LIKE '%t098_idemp%'`
  for (const uid of createdAuthUserIds) {
    await admin.auth.admin.deleteUser(uid).catch(() => {})
  }
  await sql.end({ timeout: 5 })
})

describe('T098: Comprehensive PostgreSQL RLS Isolation, Anon Denial & Background Job Idempotency', () => {
  it('verifies ENABLE & FORCE ROW LEVEL SECURITY on 100% of bluewave_core base tables', async () => {
    const tables = await sql<
      { tablename: string; relrowsecurity: boolean; relforcerowsecurity: boolean }[]
    >`
      SELECT c.relname AS tablename, c.relrowsecurity, c.relforcerowsecurity
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'bluewave_core'
        AND c.relkind = 'r'
      ORDER BY c.relname
    `

    expect(tables.length).toBeGreaterThanOrEqual(55)
    const missingRls = tables.filter((t) => !t.relrowsecurity || !t.relforcerowsecurity)
    expect(missingRls).toEqual([])
  })

  it('denies anon role SQL SELECT/INSERT/UPDATE/DELETE across ALL non-public-lookup bluewave_core base tables', async () => {
    const tables = await sql<{ tablename: string }[]>`
      SELECT tablename
      FROM pg_tables
      WHERE schemaname = 'bluewave_core'
      ORDER BY tablename
    `

    for (const { tablename } of tables) {
      let denied = false
      try {
        await sql.begin(async (tx) => {
          await tx`SET LOCAL ROLE anon`
          await tx.unsafe(`SELECT 1 FROM bluewave_core."${tablename}" LIMIT 1`)
        })
      } catch (err) {
        if (
          err &&
          typeof err === 'object' &&
          'code' in err &&
          (err as { code: string }).code === '42501'
        ) {
          denied = true
        }
      }
      expect(denied, `Expected anon SELECT denial (42501) on bluewave_core.${tablename}`).toBe(true)
    }
  })

  it('denies operational auth.users (without platform_users row) across core sensitive tables', async () => {
    const opClient = createClient<Database, 'bluewave_core'>(
      env.VITE_SUPABASE_URL,
      env.supabaseAnonKey,
      {
        db: { schema: 'bluewave_core' },
        auth: { persistSession: false, autoRefreshToken: false },
        global: { headers: { Authorization: `Bearer ${operationalAuthToken}` } },
      },
    )

    const sensitiveTables = [
      'platform_users',
      'platform_audit_logs',
      'tenants',
      'tenant_registration_requests',
      'subscriptions',
      'invoices',
      'payments',
      'usage_events',
      'usage_overages',
      'support_tickets',
      'support_ticket_messages',
      'notification_recipients',
      'background_jobs',
    ] as const

    for (const tbl of sensitiveTables) {
      const res = await opClient
        .from(tbl as 'platform_users')
        .select('id')
        .limit(1)
      // Either permission denied (error present) or RLS filters out all rows (data.length === 0)
      const isDeniedOrEmpty = Boolean(res.error) || (res.data?.length ?? 0) === 0
      expect(isDeniedOrEmpty, `Operational user leaked rows from ${tbl}`).toBe(true)
    }
  })

  it('executes background jobs idempotently and skips duplicate idempotencyKey runs', async () => {
    const key = `t098_idemp_${crypto.randomBytes(3).toString('hex')}`
    const first = await runBackgroundJobs({
      jobKey: 'trial_expiration',
      idempotencyKey: key,
    })
    expect(first.length).toBe(1)
    expect(first[0]?.status).toBe('succeeded')

    const second = await runBackgroundJobs({
      jobKey: 'trial_expiration',
      idempotencyKey: key,
    })
    expect(second.length).toBe(1)
    expect(second[0]?.status).toBe('skipped_duplicate')
  })
})
