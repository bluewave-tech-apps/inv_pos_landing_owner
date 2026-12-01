import { createClient } from '@supabase/supabase-js'
import postgres from 'postgres'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { getServerEnv } from '@/server/env'
import type { Database } from '@/types/database.types'

const env = getServerEnv()
const sql = postgres(env.DIRECT_URL ?? env.DATABASE_URL, { max: 2 })

const anonClient = createClient<Database, 'bluewave_core'>(
  env.VITE_SUPABASE_URL,
  env.supabaseAnonKey,
  {
    db: { schema: 'bluewave_core' },
    auth: { persistSession: false, autoRefreshToken: false },
  },
)

const PREFIX = '__t026_'

const ids = {
  activity: '',
  productPublished: '',
  productComingSoon: '',
  productDraft: '',
  productHidden: '',
  productMaintenance: '',
  productDiscontinued: '',
  productDeleted: '',
  planPublished: '',
  planDraft: '',
  planPrivate: '',
  planArchived: '',
  planDeleted: '',
  planVersionActive: '',
  planVersionInactive: '',
  addonPublic: '',
  addonPrivate: '',
  tenantApprovedActive: '',
  tenantApprovedTrial: '',
  tenantOptedOut: '',
  tenantUnapprovedFlag: '',
  tenantUnapprovedTimestamp: '',
  tenantSuspended: '',
  tenantDeleted: '',
}

async function fetchPostgrest(path: string, init?: RequestInit): Promise<Response> {
  return fetch(`${env.VITE_SUPABASE_URL}/rest/v1/${path}`, {
    ...init,
    headers: {
      apikey: env.supabaseAnonKey,
      Authorization: `Bearer ${env.supabaseAnonKey}`,
      'Accept-Profile': 'bluewave_core',
      'Content-Profile': 'bluewave_core',
      ...(init?.headers ?? {}),
    },
  })
}

async function cleanupFixtures(): Promise<void> {
  const [regCheck] = await sql<{ reg: string | null }[]>`
    SELECT to_regclass('bluewave_core.products')::text AS reg
  `
  if (!regCheck?.reg) return

  await sql`
    DELETE FROM bluewave_core.tenant_business_activities
    WHERE business_activity_id IN (
      SELECT id FROM bluewave_core.business_activities WHERE code LIKE ${`${PREFIX}%`}
    )
    OR tenant_id IN (
      SELECT id FROM bluewave_core.tenants WHERE slug LIKE ${`${PREFIX}%`}
    )
  `
  await sql`DELETE FROM bluewave_core.tenants WHERE slug LIKE ${`${PREFIX}%`}`
  await sql`DELETE FROM bluewave_core.business_activities WHERE code LIKE ${`${PREFIX}%`}`
  await sql`DELETE FROM bluewave_core.plan_addon_prices WHERE addon_id IN (SELECT id FROM bluewave_core.plan_addons WHERE code LIKE ${`${PREFIX}%`})`
  await sql`DELETE FROM bluewave_core.plan_addons WHERE code LIKE ${`${PREFIX}%`}`
  await sql`DELETE FROM bluewave_core.plan_prices WHERE plan_version_id IN (SELECT pv.id FROM bluewave_core.plan_versions pv JOIN bluewave_core.plans p ON p.id = pv.plan_id WHERE p.code LIKE ${`${PREFIX}%`})`
  await sql`DELETE FROM bluewave_core.plan_versions WHERE plan_id IN (SELECT id FROM bluewave_core.plans WHERE code LIKE ${`${PREFIX}%`})`
  await sql`DELETE FROM bluewave_core.plans WHERE code LIKE ${`${PREFIX}%`}`
  await sql`DELETE FROM bluewave_core.products WHERE code LIKE ${`${PREFIX}%`}`
}

beforeAll(async () => {
  await cleanupFixtures()
  // Ensure billing interval & currency prerequisites exist
  await sql`
    INSERT INTO bluewave_core.currencies (code, name, symbol, decimal_places, is_active)
    VALUES ('USD', 'US Dollar', '$', 2, true)
    ON CONFLICT (code) DO NOTHING
  `
  await sql`
    INSERT INTO bluewave_core.billing_intervals (code, name, months_count, display_order)
    VALUES ('monthly', 'Monthly', 1, 10)
    ON CONFLICT (code) DO NOTHING
  `

  const [activity] = await sql<{ id: string }[]>`
    INSERT INTO bluewave_core.business_activities (code, name, display_order, is_active)
    VALUES (${`${PREFIX}activity`}, 'T026 Test Logistics', 999, true)
    ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name
    RETURNING id
  `
  ids.activity = activity!.id

  // Products fixtures
  const productRows = await sql<{ id: string; code: string }[]>`
    INSERT INTO bluewave_core.products (
      code, name, slug, short_description, product_type, status, is_public_visible, is_featured, display_order, deleted_at
    )
    VALUES
      (${`${PREFIX}prod_pub`}, 'T026 Published App', ${`${PREFIX}prod-pub`}, 'Published visible', 'core_app', 'published', true, false, 901, NULL),
      (${`${PREFIX}prod_soon`}, 'T026 Coming Soon App', ${`${PREFIX}prod-soon`}, 'Coming soon visible', 'core_app', 'coming_soon', true, false, 902, NULL),
      (${`${PREFIX}prod_draft`}, 'T026 Draft App', ${`${PREFIX}prod-draft`}, 'Draft hidden', 'core_app', 'draft', true, false, 903, NULL),
      (${`${PREFIX}prod_hidden`}, 'T026 Hidden App', ${`${PREFIX}prod-hidden`}, 'Not public visible', 'core_app', 'published', false, false, 904, NULL),
      (${`${PREFIX}prod_maint`}, 'T026 Maintenance App', ${`${PREFIX}prod-maint`}, 'Under maintenance', 'core_app', 'maintenance', true, false, 905, NULL),
      (${`${PREFIX}prod_disc`}, 'T026 Discontinued App', ${`${PREFIX}prod-disc`}, 'Discontinued', 'core_app', 'discontinued', true, false, 906, NULL),
      (${`${PREFIX}prod_del`}, 'T026 Deleted App', ${`${PREFIX}prod-del`}, 'Soft deleted', 'core_app', 'published', true, false, 907, now())
    RETURNING id, code
  `
  for (const row of productRows) {
    if (row.code === `${PREFIX}prod_pub`) ids.productPublished = row.id
    if (row.code === `${PREFIX}prod_soon`) ids.productComingSoon = row.id
    if (row.code === `${PREFIX}prod_draft`) ids.productDraft = row.id
    if (row.code === `${PREFIX}prod_hidden`) ids.productHidden = row.id
    if (row.code === `${PREFIX}prod_maint`) ids.productMaintenance = row.id
    if (row.code === `${PREFIX}prod_disc`) ids.productDiscontinued = row.id
    if (row.code === `${PREFIX}prod_del`) ids.productDeleted = row.id
  }

  // Plans fixtures
  const planRows = await sql<{ id: string; code: string }[]>`
    INSERT INTO bluewave_core.plans (
      code, name, slug, description, pricing_model, is_public, is_featured, trial_days, status, display_order, deleted_at
    )
    VALUES
      (${`${PREFIX}plan_pub`}, 'T026 Public Plan', ${`${PREFIX}plan-pub`}, 'Public published plan', 'fixed', true, false, 14, 'published', 901, NULL),
      (${`${PREFIX}plan_draft`}, 'T026 Draft Plan', ${`${PREFIX}plan-draft`}, 'Draft plan', 'fixed', true, false, 14, 'draft', 902, NULL),
      (${`${PREFIX}plan_priv`}, 'T026 Private Plan', ${`${PREFIX}plan-priv`}, 'Internal plan', 'fixed', false, false, 14, 'published', 903, NULL),
      (${`${PREFIX}plan_arch`}, 'T026 Archived Plan', ${`${PREFIX}plan-arch`}, 'Archived plan', 'fixed', true, false, 14, 'archived', 904, NULL),
      (${`${PREFIX}plan_del`}, 'T026 Deleted Plan', ${`${PREFIX}plan-del`}, 'Deleted plan', 'fixed', true, false, 14, 'published', 905, now())
    RETURNING id, code
  `
  for (const row of planRows) {
    if (row.code === `${PREFIX}plan_pub`) ids.planPublished = row.id
    if (row.code === `${PREFIX}plan_draft`) ids.planDraft = row.id
    if (row.code === `${PREFIX}plan_priv`) ids.planPrivate = row.id
    if (row.code === `${PREFIX}plan_arch`) ids.planArchived = row.id
    if (row.code === `${PREFIX}plan_del`) ids.planDeleted = row.id
  }

  const versionRows = await sql<{ id: string; version_number: number }[]>`
    INSERT INTO bluewave_core.plan_versions (
      plan_id, version_number, effective_from, apply_to_existing_subscribers, is_active
    )
    VALUES
      (${ids.planPublished}, 1, now() - interval '1 day', false, true),
      (${ids.planPublished}, 2, now() - interval '1 hour', false, false)
    RETURNING id, version_number
  `
  for (const row of versionRows) {
    if (row.version_number === 1) ids.planVersionActive = row.id
    if (row.version_number === 2) ids.planVersionInactive = row.id
  }

  // Also add active version to hidden/draft/archived/deleted plans to prove the plan filter itself excludes them
  for (const planId of [ids.planDraft, ids.planPrivate, ids.planArchived, ids.planDeleted]) {
    await sql`
      INSERT INTO bluewave_core.plan_versions (
        plan_id, version_number, effective_from, apply_to_existing_subscribers, is_active
      )
      VALUES (${planId}, 1, now() - interval '1 day', false, true)
    `
  }

  await sql`
    INSERT INTO bluewave_core.plan_prices (
      plan_version_id, billing_interval_code, currency_code, unit_amount, is_active
    )
    VALUES
      (${ids.planVersionActive}, 'monthly', 'USD', 99.0000, true),
      (${ids.planVersionActive}, 'monthly', 'EUR', 89.0000, false)
  `

  const addonRows = await sql<{ id: string; code: string }[]>`
    INSERT INTO bluewave_core.plan_addons (plan_id, code, name, description, is_public, is_active)
    VALUES
      (${ids.planPublished}, ${`${PREFIX}addon_pub`}, 'T026 Public Addon', 'Visible addon', true, true),
      (${ids.planPublished}, ${`${PREFIX}addon_priv`}, 'T026 Private Addon', 'Hidden addon', false, true)
    RETURNING id, code
  `
  for (const row of addonRows) {
    if (row.code === `${PREFIX}addon_pub`) ids.addonPublic = row.id
    if (row.code === `${PREFIX}addon_priv`) ids.addonPrivate = row.id
  }

  await sql`
    INSERT INTO bluewave_core.plan_addon_prices (addon_id, billing_interval_code, currency_code, unit_amount)
    VALUES
      (${ids.addonPublic}, 'monthly', 'USD', 15.0000),
      (${ids.addonPrivate}, 'monthly', 'USD', 25.0000)
  `

  // Tenant fixtures
  const tenantRows = await sql<{ id: string; tenant_code: string }[]>`
    INSERT INTO bluewave_core.tenants (
      tenant_code, slug, company_name, legal_name, logo_url, email, phone, tax_registration_number,
      status, is_public_reference, public_reference_approved_at, public_reference_opted_out, public_website_url, deleted_at
    )
    VALUES
      ('BW-T-T026-1', ${`${PREFIX}tenant-1`}, 'T026 Approved Active Corp', 'T026 Approved Active Legal LLC', 'https://example.com/logo1.png', 'secret1@t026.test', '+15550001', 'TAX-SECRET-1', 'active', true, now(), false, 'https://approved1.example.com', NULL),
      ('BW-T-T026-2', ${`${PREFIX}tenant-2`}, 'T026 Approved Trial Corp', 'T026 Approved Trial Legal LLC', NULL, 'secret2@t026.test', '+15550002', 'TAX-SECRET-2', 'trial', true, now(), false, 'https://approved2.example.com', NULL),
      ('BW-T-T026-3', ${`${PREFIX}tenant-3`}, 'T026 Opted Out Corp', 'T026 Opted Out Legal LLC', NULL, 'secret3@t026.test', '+15550003', 'TAX-SECRET-3', 'active', true, now(), true, 'https://optedout.example.com', NULL),
      ('BW-T-T026-4', ${`${PREFIX}tenant-4`}, 'T026 Unapproved Flag Corp', 'T026 Unapproved Flag Legal LLC', NULL, 'secret4@t026.test', '+15550004', 'TAX-SECRET-4', 'active', false, NULL, false, 'https://unapproved1.example.com', NULL),
      ('BW-T-T026-5', ${`${PREFIX}tenant-5`}, 'T026 Unapproved Timestamp Corp', 'T026 Unapproved TS Legal LLC', NULL, 'secret5@t026.test', '+15550005', 'TAX-SECRET-5', 'active', true, NULL, false, 'https://unapproved2.example.com', NULL),
      ('BW-T-T026-6', ${`${PREFIX}tenant-6`}, 'T026 Suspended Corp', 'T026 Suspended Legal LLC', NULL, 'secret6@t026.test', '+15550006', 'TAX-SECRET-6', 'suspended', true, now(), false, 'https://suspended.example.com', NULL),
      ('BW-T-T026-7', ${`${PREFIX}tenant-7`}, 'T026 Deleted Corp', 'T026 Deleted Legal LLC', NULL, 'secret7@t026.test', '+15550007', 'TAX-SECRET-7', 'active', true, now(), false, 'https://deleted.example.com', now())
    RETURNING id, tenant_code
  `
  for (const row of tenantRows) {
    if (row.tenant_code === 'BW-T-T026-1') ids.tenantApprovedActive = row.id
    if (row.tenant_code === 'BW-T-T026-2') ids.tenantApprovedTrial = row.id
    if (row.tenant_code === 'BW-T-T026-3') ids.tenantOptedOut = row.id
    if (row.tenant_code === 'BW-T-T026-4') ids.tenantUnapprovedFlag = row.id
    if (row.tenant_code === 'BW-T-T026-5') ids.tenantUnapprovedTimestamp = row.id
    if (row.tenant_code === 'BW-T-T026-6') ids.tenantSuspended = row.id
    if (row.tenant_code === 'BW-T-T026-7') ids.tenantDeleted = row.id
  }

  await sql`
    INSERT INTO bluewave_core.tenant_business_activities (tenant_id, business_activity_id, is_primary)
    VALUES (${ids.tenantApprovedActive}, ${ids.activity}, true)
  `
})

afterAll(async () => {
  try {
    await cleanupFixtures()
  } finally {
    await sql.end({ timeout: 5 })
  }
})

describe('US1 public exposure & privacy restrictions', () => {
  it('TC1: v_public_products exposes only published/coming_soon public non-deleted products via supabase-js and PostgREST', async () => {
    const { data, error } = await anonClient
      .from('v_public_products')
      .select('id, code, slug, status')
      .like('code', `${PREFIX}%`)

    expect(error).toBeNull()
    const codes = (data ?? []).map((row) => row.code).sort()
    expect(codes).toEqual([`${PREFIX}prod_pub`, `${PREFIX}prod_soon`])

    const restRes = await fetchPostgrest(
      `v_public_products?select=id,code,slug,status&code=like.${PREFIX}*`,
    )
    expect(restRes.status).toBe(200)
    const restRows = (await restRes.json()) as Array<{ code: string }>
    expect(restRows.map((r) => r.code).sort()).toEqual([`${PREFIX}prod_pub`, `${PREFIX}prod_soon`])
  })

  it('TC2: v_public_plans exposes only published public non-deleted plans with active versions, active prices, and public addons', async () => {
    const { data, error } = await anonClient
      .from('v_public_plans')
      .select('id, code, active_version_id, version_number, prices, addons')
      .like('code', `${PREFIX}%`)

    expect(error).toBeNull()
    expect(data).toHaveLength(1)
    const plan = data?.[0]
    expect(plan?.code).toBe(`${PREFIX}plan_pub`)
    expect(plan?.active_version_id).toBe(ids.planVersionActive)
    expect(plan?.version_number).toBe(1)

    const prices = (plan?.prices ?? []) as Array<{ currency_code: string; is_active?: boolean }>
    expect(prices.map((p) => p.currency_code)).toEqual(['USD'])

    const addons = (plan?.addons ?? []) as Array<{ code: string }>
    const addonCodes = addons.map((a) => a.code)
    expect(addonCodes).toContain(`${PREFIX}addon_pub`)
    expect(addonCodes).not.toContain(`${PREFIX}addon_priv`)

    const restRes = await fetchPostgrest(`v_public_plans?select=id,code&code=like.${PREFIX}*`)
    expect(restRes.status).toBe(200)
    const restRows = (await restRes.json()) as Array<{ code: string }>
    expect(restRows.map((r) => r.code)).toEqual([`${PREFIX}plan_pub`])
  })

  it('TC3: v_public_customers exposes only approved non-opted-out active/trial tenants and strictly 5 safe columns', async () => {
    const { data, error } = await anonClient
      .from('v_public_customers')
      .select('*')
      .in('id', [
        ids.tenantApprovedActive,
        ids.tenantApprovedTrial,
        ids.tenantOptedOut,
        ids.tenantUnapprovedFlag,
        ids.tenantUnapprovedTimestamp,
        ids.tenantSuspended,
        ids.tenantDeleted,
      ])

    expect(error).toBeNull()
    const names = (data ?? []).map((row) => row.company_name).sort()
    expect(names).toEqual(['T026 Approved Active Corp', 'T026 Approved Trial Corp'])

    const restRes = await fetchPostgrest(`v_public_customers?select=*&company_name=like.T026*`)
    expect(restRes.status).toBe(200)
    const restRows = (await restRes.json()) as Array<Record<string, unknown>>
    expect(restRows.map((r) => r.company_name).sort()).toEqual([
      'T026 Approved Active Corp',
      'T026 Approved Trial Corp',
    ])

    const expectedColumns = [
      'company_name',
      'id',
      'logo_url',
      'primary_business_activity',
      'public_website_url',
    ]
    for (const row of [...(data ?? []), ...restRows]) {
      expect(Object.keys(row).sort()).toEqual(expectedColumns)
      expect(row).not.toHaveProperty('tenant_code')
      expect(row).not.toHaveProperty('email')
      expect(row).not.toHaveProperty('phone')
      expect(row).not.toHaveProperty('tax_registration_number')
      expect(row).not.toHaveProperty('owner_email')
      expect(row).not.toHaveProperty('status')
      expect(row).not.toHaveProperty('slug')
    }

    const activeRow = restRows.find((r) => r.id === ids.tenantApprovedActive)
    expect(activeRow?.primary_business_activity).toBe('T026 Test Logistics')
  })

  it('TC4: denies anon direct access to all sensitive base tables via PostgREST (:8001) and SQL ROLE anon (42501)', async () => {
    const baseTables = [
      'tenants',
      'tenant_settings',
      'tenant_domains',
      'tenant_contacts',
      'tenant_deployments',
      'business_activities',
      'products',
      'product_modules',
      'product_features',
      'product_versions',
      'plans',
      'plan_versions',
      'plan_prices',
      'plan_features',
      'plan_limits',
      'plan_addons',
      'features',
      'billing_intervals',
      'platform_settings',
      'platform_users',
      'public_site_settings',
      'public_services',
    ] as const

    for (const table of baseTables) {
      const restRes = await fetchPostgrest(`${table}?select=*&limit=1`)
      expect([401, 403], `Expected 401/403 on PostgREST for ${table}`).toContain(restRes.status)

      await expect(
        sql.begin(async (tx) => {
          await tx`SET LOCAL ROLE anon`
          await tx.unsafe(`SELECT 1 FROM bluewave_core.${table} LIMIT 1`)
        }),
      ).rejects.toMatchObject({ code: '42501' })
    }
  })

  it('TC5: denies anon write operations (POST, PATCH, DELETE) on public views', async () => {
    const viewConfigs = [
      {
        view: 'v_public_products',
        id: ids.productPublished,
        payload: { code: 'hacked', name: 'hacked', slug: 'hacked', short_description: 'hacked' },
      },
      {
        view: 'v_public_plans',
        id: ids.planPublished,
        payload: { code: 'hacked', name: 'hacked', slug: 'hacked' },
      },
      {
        view: 'v_public_customers',
        id: ids.tenantApprovedActive,
        payload: { company_name: 'hacked' },
      },
    ] as const

    for (const { view, id, payload } of viewConfigs) {
      const postRes = await fetchPostgrest(view, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      expect(postRes.ok).toBe(false)
      expect(postRes.status).toBeGreaterThanOrEqual(400)

      const patchRes = await fetchPostgrest(`${view}?id=eq.${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      expect(patchRes.ok).toBe(false)
      expect(patchRes.status).toBeGreaterThanOrEqual(400)

      const delRes = await fetchPostgrest(`${view}?id=eq.${id}`, {
        method: 'DELETE',
      })
      expect(delRes.ok).toBe(false)
      expect(delRes.status).toBeGreaterThanOrEqual(400)

      const [privs] = await sql<
        { can_insert: boolean; can_update: boolean; can_delete: boolean }[]
      >`
        SELECT
          has_table_privilege('anon', ${`bluewave_core.${view}`}, 'INSERT') AS can_insert,
          has_table_privilege('anon', ${`bluewave_core.${view}`}, 'UPDATE') AS can_update,
          has_table_privilege('anon', ${`bluewave_core.${view}`}, 'DELETE') AS can_delete
      `
      expect(privs).toEqual({ can_insert: false, can_update: false, can_delete: false })

      await expect(
        sql.begin(async (tx) => {
          await tx`SET LOCAL ROLE anon`
          await tx.unsafe(`DELETE FROM bluewave_core.${view} WHERE id = '${id}'`)
        }),
      ).rejects.toSatisfy(
        (err: { code?: string }) => err?.code === '42501' || err?.code === '55000',
      )
    }
  })

  it('TC6: enforces ENABLE and FORCE ROW LEVEL SECURITY across all bluewave_core tables', async () => {
    const [unforced] = await sql<{ count: string }[]>`
      SELECT count(*)::text AS count
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'bluewave_core'
        AND c.relkind = 'r'
        AND (NOT c.relrowsecurity OR NOT c.relforcerowsecurity)
    `
    expect(Number(unforced?.count)).toBe(0)
  })
})
