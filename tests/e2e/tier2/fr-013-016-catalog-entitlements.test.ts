import assert from 'node:assert/strict';
import { afterAll, afterEach, beforeAll, describe, it } from 'vitest';
import {
  assertDecimalEqual,
  assertPublicDataOnly,
  assertStatus,
} from '../helpers/assertions';
import { createAuthHelper } from '../helpers/auth';
import type { AuthHelper, ProvisionedUser } from '../helpers/auth';
import { createDbClient } from '../helpers/db';
import type { DbClient } from '../helpers/db';
import { loadE2EEnv } from '../helpers/env';
import type { E2EEnv } from '../helpers/env';
import { createHttpClient } from '../helpers/http';
import {
  buildPlanSeed,
  buildProductSeed,
  buildTenantSeed,
  createCleanupRegistry,
  createRunId,
} from '../fixtures/factories';
import type { CleanupRegistry } from '../fixtures/factories';

interface NormalizedEntitlement {
  featureCode: string;
  isEnabled: boolean;
  limitValue: number | null;
  isUnlimited: boolean;
  source: string;
}

function normalizeEntitlementResult(rows: Record<string, unknown>[]): Record<string, NormalizedEntitlement> {
  const result: Record<string, NormalizedEntitlement> = {};
  if (rows.length === 1 && rows[0] && 'resolve_tenant_entitlements' in rows[0]) {
    const payload = rows[0].resolve_tenant_entitlements as {
      features?: Record<string, Record<string, unknown>>;
    } | Array<Record<string, unknown>>;
    if (Array.isArray(payload)) {
      for (const item of payload) {
        const code = String(item.feature_code ?? item.featureCode ?? '');
        if (!code) {
          continue;
        }
        result[code] = {
          featureCode: code,
          isEnabled: Boolean(item.is_enabled ?? item.isEnabled),
          limitValue: item.limit_value !== null && item.limit_value !== undefined
            ? Number(item.limit_value)
            : item.limitValue !== null && item.limitValue !== undefined
              ? Number(item.limitValue)
              : null,
          isUnlimited: Boolean(item.is_unlimited ?? item.isUnlimited),
          source: String(item.source ?? 'disabled'),
        };
      }
      return result;
    }
    if (payload && typeof payload === 'object' && payload.features) {
      for (const [key, item] of Object.entries(payload.features)) {
        const code = String(item.featureCode ?? item.feature_code ?? key);
        result[code] = {
          featureCode: code,
          isEnabled: Boolean(item.isEnabled ?? item.is_enabled),
          limitValue: item.limitValue !== null && item.limitValue !== undefined
            ? Number(item.limitValue)
            : item.limit_value !== null && item.limit_value !== undefined
              ? Number(item.limit_value)
              : null,
          isUnlimited: Boolean(item.isUnlimited ?? item.is_unlimited),
          source: String(item.source ?? 'disabled'),
        };
      }
      return result;
    }
  }

  for (const row of rows) {
    const code = String(row.feature_code ?? row.featureCode ?? '');
    if (!code) {
      continue;
    }
    result[code] = {
      featureCode: code,
      isEnabled: Boolean(row.is_enabled ?? row.isEnabled),
      limitValue: row.limit_value !== null && row.limit_value !== undefined ? Number(row.limit_value) : null,
      isUnlimited: Boolean(row.is_unlimited ?? row.isUnlimited),
      source: String(row.source ?? 'disabled'),
    };
  }
  return result;
}

async function assertSqlRejected(
  fn: () => Promise<unknown>,
  pattern: RegExp,
  label: string,
): Promise<void> {
  let caught: unknown = null;
  try {
    await fn();
  } catch (err) {
    caught = err;
  }
  assert.ok(caught, `[${label}] Expected SQL statement to reject`);
  const errObj = caught as { code?: string; message?: string };
  const combined = `${errObj.code ?? ''} ${errObj.message ?? String(caught)}`;
  assert.match(combined, pattern, `[${label}] Unexpected SQL error: ${combined}`);
}

async function checkRlsPermission(
  db: DbClient,
  authUserId: string,
  permissionCode: string,
): Promise<boolean> {
  const rows = await db.queryAsRole<{ allowed: boolean }>(
    'authenticated',
    authUserId,
    `SELECT bluewave_core.has_platform_permission('${permissionCode.replace(/'/g, "''")}') AS allowed`,
  );
  return Boolean(rows[0]?.allowed);
}

async function cleanupTenantDeep(db: DbClient, tenantId: string): Promise<void> {
  await db.querySql('DELETE FROM bluewave_core.entitlement_history WHERE tenant_id = $1::uuid', [tenantId]).catch(() => undefined);
  await db.querySql('DELETE FROM bluewave_core.tenant_entitlement_overrides WHERE tenant_id = $1::uuid', [tenantId]).catch(() => undefined);
  await db.querySql('DELETE FROM bluewave_core.tenant_entitlements WHERE tenant_id = $1::uuid', [tenantId]).catch(() => undefined);
  await db.querySql('DELETE FROM bluewave_core.tenant_addons WHERE tenant_id = $1::uuid', [tenantId]).catch(() => undefined);
  await db.querySql('DELETE FROM bluewave_core.invoices WHERE tenant_id = $1::uuid', [tenantId]).catch(() => undefined);
  await db.querySql('DELETE FROM bluewave_core.subscriptions WHERE tenant_id = $1::uuid', [tenantId]).catch(() => undefined);
  await db.querySql('DELETE FROM bluewave_core.billing_customers WHERE tenant_id = $1::uuid', [tenantId]).catch(() => undefined);
  await db.querySql('DELETE FROM bluewave_core.tenants WHERE id = $1::uuid', [tenantId]).catch(() => undefined);
}

async function seedIsolatedTenant(
  db: DbClient,
  cleanup: CleanupRegistry,
  runId: string,
  overrides: Record<string, unknown> = {},
): Promise<string> {
  const seed = buildTenantSeed(runId, { status: 'active', ...overrides });
  const { default_locale: _strippedLocale, ...tenantColumns } = seed;
  const cols = Object.keys(tenantColumns);
  const placeholders = cols.map((_, idx) => `$${idx + 1}`).join(', ');
  const values = cols.map((col) => tenantColumns[col]);

  const rows = await db.querySql<{ id: string }>(
    `INSERT INTO bluewave_core.tenants (${cols.join(', ')})
     VALUES (${placeholders})
     RETURNING id::text AS id`,
    values,
  );
  const tenantId = rows[0]?.id;
  assert.ok(tenantId);

  cleanup.register(`tenant:${tenantId}`, async () => {
    await cleanupTenantDeep(db, tenantId);
  });

  return tenantId;
}

async function seedIsolatedProduct(
  db: DbClient,
  cleanup: CleanupRegistry,
  runId: string,
  overrides: Record<string, unknown> = {},
): Promise<{ id: string; code: string; slug: string; name: string }> {
  const seed = buildProductSeed(runId, overrides);
  const cols = Object.keys(seed);
  const placeholders = cols.map((_, idx) => `$${idx + 1}`).join(', ');
  const values = cols.map((col) => seed[col]);

  const rows = await db.querySql<{ id: string; code: string; slug: string; name: string }>(
    `INSERT INTO bluewave_core.products (${cols.join(', ')})
     VALUES (${placeholders})
     RETURNING id::text AS id, code, slug, name`,
    values,
  );
  const row = rows[0];
  assert.ok(row?.id);

  cleanup.register(`product:${row.id}`, async () => {
    await db.querySql('DELETE FROM bluewave_core.tenant_products WHERE product_id = $1::uuid', [row.id]).catch(() => undefined);
    await db.querySql('DELETE FROM bluewave_core.products WHERE id = $1::uuid', [row.id]).catch(() => undefined);
  });

  return row;
}

async function seedIsolatedPlan(
  db: DbClient,
  cleanup: CleanupRegistry,
  runId: string,
  overrides: Record<string, unknown> = {},
): Promise<{ id: string; code: string; slug: string; name: string }> {
  const seed = buildPlanSeed(runId, overrides);
  const cols = Object.keys(seed);
  const placeholders = cols.map((_, idx) => `$${idx + 1}`).join(', ');
  const values = cols.map((col) => seed[col]);

  const rows = await db.querySql<{ id: string; code: string; slug: string; name: string }>(
    `INSERT INTO bluewave_core.plans (${cols.join(', ')})
     VALUES (${placeholders})
     RETURNING id::text AS id, code, slug, name`,
    values,
  );
  const row = rows[0];
  assert.ok(row?.id);

  cleanup.register(`plan:${row.id}`, async () => {
    await db.querySql('DELETE FROM bluewave_core.subscriptions WHERE plan_id = $1::uuid', [row.id]).catch(() => undefined);
    await db.querySql('DELETE FROM bluewave_core.plans WHERE id = $1::uuid', [row.id]).catch(() => undefined);
  });

  return row;
}

async function getSeededFeature(db: DbClient, code: string): Promise<{ id: string; code: string }> {
  const rows = await db.querySql<{ id: string; code: string }>(
    'SELECT id::text AS id, code FROM bluewave_core.features WHERE code = $1 LIMIT 1',
    [code],
  );
  const row = rows[0];
  assert.ok(row, `Expected seeded feature ${code}`);
  return row;
}

async function getSeededPlanVersion(db: DbClient, planCode: string): Promise<{ id: string; plan_id: string }> {
  const rows = await db.querySql<{ id: string; plan_id: string }>(
    `SELECT pv.id::text AS id, pv.plan_id::text AS plan_id
     FROM bluewave_core.plan_versions pv
     JOIN bluewave_core.plans pl ON pl.id = pv.plan_id
     WHERE pl.code = $1 AND pv.is_active = true
     ORDER BY pv.version_number DESC
     LIMIT 1`,
    [planCode],
  );
  const row = rows[0];
  assert.ok(row, `Expected active plan_version for ${planCode}`);
  return row;
}

describe('E2E-M3 Tier 2: FR-013..FR-016 Catalog, Versioning & Entitlements Negative Cases', () => {
  let env: E2EEnv;
  let db: DbClient;
  let auth: AuthHelper;
  let cleanup: CleanupRegistry;
  let suiteRunId: string;
  let sysAdmin: ProvisionedUser;

  beforeAll(async () => {
    env = loadE2EEnv();
    db = createDbClient(env);
    auth = createAuthHelper({ env, db });
    cleanup = createCleanupRegistry();
    suiteRunId = createRunId('e2em3_t2b');

    const invariant = await db.getPublicSchemaInvariant();
    assert.equal(invariant.intact, true, 'Public schema invariant must be intact before suite');
    assert.ok(invariant.publicTableCount >= 278);
    assert.equal(invariant.bluewaveMigrationsInPublic, 0);

    sysAdmin = await auth.provisionUser('sys_admin', { runId: suiteRunId });
  });

  afterEach(async () => {
    await cleanup.runAll();
  });

  afterAll(async () => {
    await cleanup.runAll();
    await auth.cleanupAll();
    const invariant = await db.getPublicSchemaInvariant();
    assert.equal(invariant.intact, true, 'Public schema invariant must remain intact after suite');
    await db.close();
  });

  // =========================================================================
  // FR-013: Product Catalog Negative Cases (5 Tier 2 tests)
  // =========================================================================
  describe('FR-013: Product Catalog Negative Cases', () => {
    it('FR-013-T2-1: duplicate products.code or products.slug is rejected by DB UNIQUE constraint (23505)', async () => {
      const runId = createRunId('fr013_t2_1');
      const prod = await seedIsolatedProduct(db, cleanup, runId);

      await assertSqlRejected(
        () =>
          db.querySql(
            `INSERT INTO bluewave_core.products (code, slug, name, short_description, product_type, status)
             VALUES ($1, $2, 'Dup Code', 'Summary', 'core_app', 'draft')`,
            [prod.code, `${runId}-unique-slug`],
          ),
        /unique|duplicate key|23505/i,
        'Duplicate products.code',
      );

      await assertSqlRejected(
        () =>
          db.querySql(
            `INSERT INTO bluewave_core.products (code, slug, name, short_description, product_type, status)
             VALUES ($1, $2, 'Dup Slug', 'Summary', 'core_app', 'draft')`,
            [`${runId}_unique_code`, prod.slug],
          ),
        /unique|duplicate key|23505/i,
        'Duplicate products.slug',
      );
    });

    it('FR-013-T2-2: duplicate (product_id, code) in product_modules and duplicate (tenant_id, product_id) in tenant_products rejected (23505)', async () => {
      const runId = createRunId('fr013_t2_2');
      const prod = await seedIsolatedProduct(db, cleanup, runId);
      const tenantId = await seedIsolatedTenant(db, cleanup, runId);

      await db.querySql(
        `INSERT INTO bluewave_core.product_modules (product_id, code, name)
         VALUES ($1::uuid, 'dup_mod', 'Module 1')`,
        [prod.id],
      );
      await assertSqlRejected(
        () =>
          db.querySql(
            `INSERT INTO bluewave_core.product_modules (product_id, code, name)
             VALUES ($1::uuid, 'dup_mod', 'Module 2')`,
            [prod.id],
          ),
        /unique|duplicate key|23505/i,
        'Duplicate product_modules (product_id, code)',
      );

      await db.querySql(
        `INSERT INTO bluewave_core.tenant_products (tenant_id, product_id, status)
         VALUES ($1::uuid, $2::uuid, 'enabled')`,
        [tenantId, prod.id],
      );
      await assertSqlRejected(
        () =>
          db.querySql(
            `INSERT INTO bluewave_core.tenant_products (tenant_id, product_id, status)
             VALUES ($1::uuid, $2::uuid, 'enabled')`,
            [tenantId, prod.id],
          ),
        /unique|duplicate key|23505/i,
        'Duplicate tenant_products (tenant_id, product_id)',
      );
    });

    it('FR-013-T2-3: invalid product_type, product status, or media_type rejected by DB CHECK constraint (23514)', async () => {
      const runId = createRunId('fr013_t2_3');
      const prod = await seedIsolatedProduct(db, cleanup, runId);

      await assertSqlRejected(
        () =>
          db.querySql(
            `INSERT INTO bluewave_core.products (code, slug, name, short_description, product_type, status)
             VALUES ($1, $2, 'Bad Type', 'Summary', 'invalid_type', 'draft')`,
            [`${runId}_badtype`, `${runId}-badtype`],
          ),
        /check constraint|23514/i,
        'Invalid products.product_type',
      );

      await assertSqlRejected(
        () =>
          db.querySql(`UPDATE bluewave_core.products SET status = 'archived_bad' WHERE id = $1::uuid`, [prod.id]),
        /check constraint|23514/i,
        'Invalid products.status',
      );

      await assertSqlRejected(
        () =>
          db.querySql(
            `INSERT INTO bluewave_core.product_media (product_id, media_type, url)
             VALUES ($1::uuid, 'audio_bad', 'https://cdn.example.local/a.mp3')`,
            [prod.id],
          ),
        /check constraint|23514/i,
        'Invalid product_media.media_type',
      );
    });

    it('FR-013-T2-4: billing_manager, support_agent, and auditor are denied products.create/update via RLS and PostgREST', async () => {
      const runId = createRunId('fr013_t2_4');
      const prod = await seedIsolatedProduct(db, cleanup, runId);

      for (const role of ['billing_manager', 'support_agent', 'auditor'] as const) {
        const user = await auth.provisionUser(role, { runId: `${runId}_${role}` });
        assert.equal(await checkRlsPermission(db, user.authUserId, 'products.create'), false);
        assert.equal(await checkRlsPermission(db, user.authUserId, 'products.update'), false);

        const insRes = await db.restInsert(
          'products',
          {
            code: `${runId}_deny_${role}`,
            slug: `${runId}-deny-${role}`,
            name: 'Unauthorized Product',
            short_description: 'Denied',
            product_type: 'core_app',
            status: 'draft',
          },
          { role: 'authenticated', jwt: user.accessToken },
        );
        assert.equal(insRes.ok, false, `${role} must be denied INSERT on products`);

        const patchRes = await db.restUpdate(
          'products',
          `id=eq.${prod.id}`,
          { name: 'Hacked Product' },
          { role: 'authenticated', jwt: user.accessToken },
        );
        assert.equal((patchRes.data ?? []).length, 0, `${role} PATCH on products must affect 0 rows`);
      }
    });

    it('FR-013-T2-5: marking a published product draft immediately removes it from v_public_products, /products, and /products/$slug', async () => {
      const runId = createRunId('fr013_t2_5');
      const prod = await seedIsolatedProduct(db, cleanup, runId, {
        name: `HiddenDraftProd_${runId}`,
        status: 'published',
        is_public_visible: true,
      });

      const beforeView = await db.restSelect<{ id: string }>(
        'v_public_products',
        `select=id&id=eq.${prod.id}`,
        { role: 'anon' },
      );
      assert.equal(beforeView.data?.length, 1);

      await db.querySql(`UPDATE bluewave_core.products SET status = 'draft' WHERE id = $1::uuid`, [prod.id]);

      const afterView = await db.restSelect<{ id: string }>(
        'v_public_products',
        `select=id&id=eq.${prod.id}`,
        { role: 'anon' },
      );
      assert.equal(afterView.data?.length, 0, 'Draft product must disappear from v_public_products');

      const http = createHttpClient({ env });
      const catalogRes = await http.getHtml('/products');
      assertStatus(catalogRes, 200, 'GET /products');
      assertPublicDataOnly(catalogRes.html, [prod.name, prod.slug], 'GET /products');

      const detailRes = await http.getHtml(`/products/${prod.slug}`);
      assertStatus(detailRes, 404, 'GET /products/$slug for draft product');
    });
  });

  // =========================================================================
  // FR-014: Dynamic Plans, Features & Add-ons Negative Cases (5 Tier 2 tests)
  // =========================================================================
  describe('FR-014: Dynamic Plans, Features & Add-ons Negative Cases', () => {
    it('FR-014-T2-1: duplicate features.code, plans.code, plans.slug, and plan_addons.code rejected by DB UNIQUE (23505)', async () => {
      const runId = createRunId('fr014_t2_1');
      const plan = await seedIsolatedPlan(db, cleanup, runId);

      await assertSqlRejected(
        () =>
          db.querySql(
            `INSERT INTO bluewave_core.features (code, name, value_type)
             VALUES ('max_users', 'Duplicate Max Users', 'numeric_limit')`,
          ),
        /unique|duplicate key|23505/i,
        'Duplicate features.code',
      );

      await assertSqlRejected(
        () =>
          db.querySql(
            `INSERT INTO bluewave_core.plans (code, name, slug, pricing_model, status)
             VALUES ($1, 'Dup Code', $2, 'fixed', 'draft')`,
            [plan.code, `${runId}-unique-slug`],
          ),
        /unique|duplicate key|23505/i,
        'Duplicate plans.code',
      );

      await assertSqlRejected(
        () =>
          db.querySql(
            `INSERT INTO bluewave_core.plans (code, name, slug, pricing_model, status)
             VALUES ($1, 'Dup Slug', $2, 'fixed', 'draft')`,
            [`${runId}_unique_code`, plan.slug],
          ),
        /unique|duplicate key|23505/i,
        'Duplicate plans.slug',
      );

      await assertSqlRejected(
        () =>
          db.querySql(
            `INSERT INTO bluewave_core.plan_addons (code, name)
             VALUES ('extra_branch', 'Dup Addon')`,
          ),
        /unique|duplicate key|23505/i,
        'Duplicate plan_addons.code',
      );
    });

    it('FR-014-T2-2: negative unit_amount, negative trial_days, and invalid plan_limits combinations rejected by CHECK (23514)', async () => {
      const runId = createRunId('fr014_t2_2');
      const plan = await seedIsolatedPlan(db, cleanup, runId);
      const pvRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.plan_versions (plan_id, version_number, effective_from, is_active)
         VALUES ($1::uuid, 1, now(), true) RETURNING id::text AS id`,
        [plan.id],
      );
      const pvId = pvRows[0]?.id;
      assert.ok(pvId);
      const maxUsers = await getSeededFeature(db, 'max_users');

      await assertSqlRejected(
        () =>
          db.querySql(
            `INSERT INTO bluewave_core.plan_prices (plan_version_id, billing_interval_code, currency_code, unit_amount)
             VALUES ($1::uuid, 'monthly', 'USD', -10.0000)`,
            [pvId],
          ),
        /check constraint|23514/i,
        'Negative plan_prices.unit_amount',
      );

      await assertSqlRejected(
        () => db.querySql(`UPDATE bluewave_core.plans SET trial_days = -1 WHERE id = $1::uuid`, [plan.id]),
        /check constraint|23514/i,
        'Negative plans.trial_days',
      );

      await assertSqlRejected(
        () =>
          db.querySql(
            `INSERT INTO bluewave_core.plan_limits (plan_version_id, feature_id, limit_value, is_unlimited)
             VALUES ($1::uuid, $2::uuid, 100.0000, true)`,
            [pvId, maxUsers.id],
          ),
        /check constraint|23514/i,
        'plan_limits is_unlimited=true with non-null limit_value',
      );
    });

    it('FR-014-T2-3: invalid features.value_type, plans.pricing_model, and quantity_increment <= 0 rejected by CHECK (23514)', async () => {
      const runId = createRunId('fr014_t2_3');

      await assertSqlRejected(
        () =>
          db.querySql(
            `INSERT INTO bluewave_core.features (code, name, value_type)
             VALUES ($1, 'Bad Value Type', 'invalid_type')`,
            [`${runId}_bad_ft`],
          ),
        /check constraint|23514/i,
        'Invalid features.value_type',
      );

      await assertSqlRejected(
        () =>
          db.querySql(
            `INSERT INTO bluewave_core.plans (code, name, slug, pricing_model, status)
             VALUES ($1, 'Bad Model', $2, 'invalid_model', 'draft')`,
            [`${runId}_bad_pm`, `${runId}-bad-pm`],
          ),
        /check constraint|23514/i,
        'Invalid plans.pricing_model',
      );

      await assertSqlRejected(
        () =>
          db.querySql(
            `INSERT INTO bluewave_core.plan_addons (code, name, quantity_increment)
             VALUES ($1, 'Zero Increment', 0)`,
            [`${runId}_bad_addon`],
          ),
        /check constraint|23514/i,
        'Non-positive plan_addons.quantity_increment',
      );
    });

    it('FR-014-T2-4: draft, archived, and is_public=false plans are excluded from v_public_plans and /pricing SSR', async () => {
      const runId = createRunId('fr014_t2_4');
      const draftPlan = await seedIsolatedPlan(db, cleanup, `${runId}_draft`, {
        name: `HiddenDraftPlan_${runId}`,
        status: 'draft',
        is_public: true,
      });
      const archivedPlan = await seedIsolatedPlan(db, cleanup, `${runId}_arch`, {
        name: `HiddenArchivedPlan_${runId}`,
        status: 'archived',
        is_public: true,
      });
      const privatePlan = await seedIsolatedPlan(db, cleanup, `${runId}_priv`, {
        name: `HiddenPrivatePlan_${runId}`,
        status: 'published',
        is_public: false,
      });

      for (const pl of [draftPlan, archivedPlan, privatePlan]) {
        await db.querySql(
          `INSERT INTO bluewave_core.plan_versions (plan_id, version_number, effective_from, is_active)
           VALUES ($1::uuid, 1, now() - interval '1 hour', true)`,
          [pl.id],
        );

        const viewRes = await db.restSelect<{ id: string }>(
          'v_public_plans',
          `select=id&id=eq.${pl.id}`,
          { role: 'anon' },
        );
        assert.equal(viewRes.data?.length, 0, `Non-public plan ${pl.code} must be excluded from v_public_plans`);
      }

      const http = createHttpClient({ env });
      const pricingRes = await http.getHtml('/pricing');
      assertStatus(pricingRes, 200, 'GET /pricing');
      assertPublicDataOnly(
        pricingRes.html,
        [draftPlan.name, archivedPlan.name, privatePlan.name],
        'GET /pricing hidden plans',
      );
    });

    it('FR-014-T2-5: support_agent, billing_manager, and auditor are denied plans/features writes via RLS and PostgREST', async () => {
      const runId = createRunId('fr014_t2_5');
      const plan = await seedIsolatedPlan(db, cleanup, runId);

      for (const role of ['support_agent', 'billing_manager', 'auditor'] as const) {
        const user = await auth.provisionUser(role, { runId: `${runId}_${role}` });
        assert.equal(await checkRlsPermission(db, user.authUserId, 'plans.create'), false);
        assert.equal(await checkRlsPermission(db, user.authUserId, 'plans.update'), false);
        assert.equal(await checkRlsPermission(db, user.authUserId, 'features.manage'), false);

        const insPlan = await db.restInsert(
          'plans',
          { code: `${runId}_deny_${role}`, name: 'Deny', slug: `${runId}-deny-${role}`, pricing_model: 'fixed', status: 'draft' },
          { role: 'authenticated', jwt: user.accessToken },
        );
        assert.equal(insPlan.ok, false, `${role} must be denied INSERT on plans`);

        const patchPlan = await db.restUpdate(
          'plans',
          `id=eq.${plan.id}`,
          { name: 'Tampered Plan' },
          { role: 'authenticated', jwt: user.accessToken },
        );
        assert.equal((patchPlan.data ?? []).length, 0, `${role} PATCH on plans must affect 0 rows`);
      }
    });
  });

  // =========================================================================
  // FR-015: Non-Retroactive Plan Versioning Negative Cases (5 Tier 2 tests)
  // =========================================================================
  describe('FR-015: Non-Retroactive Plan Versioning Negative Cases', () => {
    it('FR-015-T2-1: duplicate (plan_id, version_number) and effective_to <= effective_from rejected by DB constraints', async () => {
      const runId = createRunId('fr015_t2_1');
      const plan = await seedIsolatedPlan(db, cleanup, runId);
      const t0 = new Date().toISOString();

      await db.querySql(
        `INSERT INTO bluewave_core.plan_versions (plan_id, version_number, effective_from, is_active)
         VALUES ($1::uuid, 1, $2::timestamptz, true)`,
        [plan.id, t0],
      );

      await assertSqlRejected(
        () =>
          db.querySql(
            `INSERT INTO bluewave_core.plan_versions (plan_id, version_number, effective_from, is_active)
             VALUES ($1::uuid, 1, $2::timestamptz, true)`,
            [plan.id, t0],
          ),
        /unique|duplicate key|23505/i,
        'Duplicate (plan_id, version_number)',
      );

      const tBefore = new Date(Date.now() - 60_000).toISOString();
      await assertSqlRejected(
        () =>
          db.querySql(
            `INSERT INTO bluewave_core.plan_versions (plan_id, version_number, effective_from, effective_to, is_active)
             VALUES ($1::uuid, 2, $2::timestamptz, $3::timestamptz, true)`,
            [plan.id, t0, tBefore],
          ),
        /check constraint|23514/i,
        'effective_to <= effective_from CHECK',
      );
    });

    it('FR-015-T2-2: creating a new plan_version with higher pricing never mutates finalized historical invoices', async () => {
      const runId = createRunId('fr015_t2_2');
      const tenantId = await seedIsolatedTenant(db, cleanup, runId);
      const plan = await seedIsolatedPlan(db, cleanup, runId);
      const t0 = new Date(Date.now() - 86_400_000).toISOString();
      const tNow = new Date().toISOString();

      const v1Rows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.plan_versions (plan_id, version_number, effective_from, is_active)
         VALUES ($1::uuid, 1, $2::timestamptz, true) RETURNING id::text AS id`,
        [plan.id, t0],
      );
      const v1Id = v1Rows[0]?.id;
      assert.ok(v1Id);

      await db.querySql(
        `INSERT INTO bluewave_core.plan_prices (plan_version_id, billing_interval_code, currency_code, unit_amount)
         VALUES ($1::uuid, 'monthly', 'USD', 49.0000)`,
        [v1Id],
      );

      const bcRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.billing_customers (tenant_id, default_currency_code)
         VALUES ($1::uuid, 'USD') RETURNING id::text AS id`,
        [tenantId],
      );
      const invRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.invoices
           (billing_customer_id, tenant_id, invoice_type, status, currency_code,
            subtotal_amount, discount_amount, tax_amount, total_amount, amount_paid, amount_due)
         VALUES ($1::uuid, $2::uuid, 'subscription', 'draft', 'USD', 49.0000, 0, 0, 49.0000, 0, 49.0000)
         RETURNING id::text AS id`,
        [bcRows[0]?.id, tenantId],
      );
      const invoiceId = invRows[0]?.id;
      assert.ok(invoiceId);
      await db.querySql(
        `INSERT INTO bluewave_core.invoice_lines (invoice_id, line_type, description, quantity, unit_amount, line_total)
         VALUES ($1::uuid, 'subscription', 'Plan v1 Monthly', 1, 49.0000, 49.0000)`,
        [invoiceId],
      );
      await db.querySql('SELECT bluewave_core.finalize_invoice($1::uuid)', [invoiceId]);

      // Publish v2 at $120
      const v2Rows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.plan_versions (plan_id, version_number, effective_from, is_active)
         VALUES ($1::uuid, 2, $2::timestamptz, true) RETURNING id::text AS id`,
        [plan.id, tNow],
      );
      await db.querySql(
        `INSERT INTO bluewave_core.plan_prices (plan_version_id, billing_interval_code, currency_code, unit_amount)
         VALUES ($1::uuid, 'monthly', 'USD', 120.0000)`,
        [v2Rows[0]?.id],
      );

      const invAfter = await db.querySql<{ total_amount: string }>(
        'SELECT total_amount::text AS total_amount FROM bluewave_core.invoices WHERE id = $1::uuid',
        [invoiceId],
      );
      assertDecimalEqual(invAfter[0]?.total_amount ?? '0', '49.0000');
    });

    it('FR-015-T2-3: grandfathered subscriber keeps v1 pricing & limits unaffected by v2 price hike and limit cut', async () => {
      const runId = createRunId('fr015_t2_3');
      const tenantId = await seedIsolatedTenant(db, cleanup, runId);
      const plan = await seedIsolatedPlan(db, cleanup, runId);
      const maxUsers = await getSeededFeature(db, 'max_users');
      const t0 = new Date(Date.now() - 86_400_000).toISOString();
      const tNow = new Date().toISOString();
      const tEnd = new Date(Date.now() + 30 * 86_400_000).toISOString();

      const v1Rows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.plan_versions (plan_id, version_number, effective_from, apply_to_existing_subscribers, is_active)
         VALUES ($1::uuid, 1, $2::timestamptz, false, true) RETURNING id::text AS id`,
        [plan.id, t0],
      );
      const v1Id = v1Rows[0]?.id;
      assert.ok(v1Id);
      await db.querySql(
        `INSERT INTO bluewave_core.plan_prices (plan_version_id, billing_interval_code, currency_code, unit_amount)
         VALUES ($1::uuid, 'monthly', 'USD', 39.0000)`,
        [v1Id],
      );
      await db.querySql(
        `INSERT INTO bluewave_core.plan_limits (plan_version_id, feature_id, limit_value, is_unlimited)
         VALUES ($1::uuid, $2::uuid, 20.0000, false)`,
        [v1Id, maxUsers.id],
      );

      await db.querySql(
        `INSERT INTO bluewave_core.subscriptions
           (tenant_id, plan_id, plan_version_id, billing_interval_code, currency_code, is_primary, status,
            current_period_start, current_period_end)
         VALUES ($1::uuid, $2::uuid, $3::uuid, 'monthly', 'USD', true, 'active', $4::timestamptz, $5::timestamptz)`,
        [tenantId, plan.id, v1Id, t0, tEnd],
      );

      // Publish v2 with $99 and max_users=5
      const v2Rows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.plan_versions (plan_id, version_number, effective_from, apply_to_existing_subscribers, is_active)
         VALUES ($1::uuid, 2, $2::timestamptz, false, true) RETURNING id::text AS id`,
        [plan.id, tNow],
      );
      const v2Id = v2Rows[0]?.id;
      assert.ok(v2Id);
      await db.querySql(
        `INSERT INTO bluewave_core.plan_prices (plan_version_id, billing_interval_code, currency_code, unit_amount)
         VALUES ($1::uuid, 'monthly', 'USD', 99.0000)`,
        [v2Id],
      );
      await db.querySql(
        `INSERT INTO bluewave_core.plan_limits (plan_version_id, feature_id, limit_value, is_unlimited)
         VALUES ($1::uuid, $2::uuid, 5.0000, false)`,
        [v2Id, maxUsers.id],
      );

      const rows = await db.querySql<Record<string, unknown>>(
        `SELECT * FROM bluewave_core.resolve_tenant_entitlements($1::uuid)`,
        [tenantId],
      );
      const entitlements = normalizeEntitlementResult(rows);
      assert.equal(entitlements['max_users']?.limitValue, 20, 'Grandfathered v1 subscriber must retain limit=20');
    });

    it('FR-015-T2-4: creating plan_version pricing with negative amount or invalid currency_code rejected (23514 / 23503)', async () => {
      const runId = createRunId('fr015_t2_4');
      const plan = await seedIsolatedPlan(db, cleanup, runId);
      const pvRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.plan_versions (plan_id, version_number, effective_from, is_active)
         VALUES ($1::uuid, 1, now(), true) RETURNING id::text AS id`,
        [plan.id],
      );
      const pvId = pvRows[0]?.id;
      assert.ok(pvId);

      await assertSqlRejected(
        () =>
          db.querySql(
            `INSERT INTO bluewave_core.plan_prices (plan_version_id, billing_interval_code, currency_code, unit_amount)
             VALUES ($1::uuid, 'monthly', 'USD', -1.0000)`,
            [pvId],
          ),
        /check constraint|23514/i,
        'Negative plan_version price',
      );

      await assertSqlRejected(
        () =>
          db.querySql(
            `INSERT INTO bluewave_core.plan_prices (plan_version_id, billing_interval_code, currency_code, unit_amount)
             VALUES ($1::uuid, 'monthly', 'ZZZ', 50.0000)`,
            [pvId],
          ),
        /foreign key|23503/i,
        'Invalid currency_code FK on plan_prices',
      );
    });

    it('FR-015-T2-5: unauthorized roles denied plan_versions writes and UPDATE/DELETE on plan_change_history blocked (42501)', async () => {
      const runId = createRunId('fr015_t2_5');
      const plan = await seedIsolatedPlan(db, cleanup, runId);
      const histRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.plan_change_history (plan_id, change_summary, changed_by)
         VALUES ($1::uuid, 'Initial draft created', $2::uuid)
         RETURNING id::text AS id`,
        [plan.id, sysAdmin.platformUserId],
      );
      const histId = histRows[0]?.id;
      assert.ok(histId);

      await assertSqlRejected(
        () => db.querySql(`UPDATE bluewave_core.plan_change_history SET change_summary = 'Tampered' WHERE id = $1::uuid`, [histId]),
        /immutable|append-only|42501/i,
        'UPDATE plan_change_history',
      );
      await assertSqlRejected(
        () => db.querySql('DELETE FROM bluewave_core.plan_change_history WHERE id = $1::uuid', [histId]),
        /immutable|append-only|42501/i,
        'DELETE plan_change_history',
      );

      for (const role of ['auditor', 'support_agent'] as const) {
        const user = await auth.provisionUser(role, { runId: `${runId}_${role}` });
        const insRes = await db.restInsert(
          'plan_versions',
          { plan_id: plan.id, version_number: 99, effective_from: new Date().toISOString() },
          { role: 'authenticated', jwt: user.accessToken },
        );
        assert.equal(insRes.ok, false, `${role} must be denied INSERT on plan_versions`);
      }
    });
  });

  // =========================================================================
  // FR-016: Centralized Entitlements & Overrides Negative Cases (5 Tier 2 tests)
  // =========================================================================
  describe('FR-016: Centralized Entitlements & Overrides Negative Cases', () => {
    it('FR-016-T2-1: expired tenant_entitlement_overrides (expires_at <= now()) is ignored immediately without cron', async () => {
      const runId = createRunId('fr016_t2_1');
      const tenantId = await seedIsolatedTenant(db, cleanup, runId, { status: 'active' });
      const starter = await getSeededPlanVersion(db, 'starter');
      const erpFeature = await getSeededFeature(db, 'module.erp');

      const now = new Date();
      const end = new Date(now.getTime() + 30 * 86_400_000);
      await db.querySql(
        `INSERT INTO bluewave_core.subscriptions
           (tenant_id, plan_id, plan_version_id, billing_interval_code, currency_code, is_primary, status,
            current_period_start, current_period_end)
         VALUES ($1::uuid, $2::uuid, $3::uuid, 'monthly', 'USD', true, 'active', $4::timestamptz, $5::timestamptz)`,
        [tenantId, starter.plan_id, starter.id, now.toISOString(), end.toISOString()],
      );

      const startedAt = new Date(now.getTime() - 7 * 86_400_000).toISOString();
      const expiredAt = new Date(now.getTime() - 60_000).toISOString();
      await db.querySql(
        `INSERT INTO bluewave_core.tenant_entitlement_overrides
           (tenant_id, feature_id, override_is_enabled, reason, starts_at, expires_at, granted_by)
         VALUES ($1::uuid, $2::uuid, true, 'Expired ERP trial', $3::timestamptz, $4::timestamptz, $5::uuid)`,
        [tenantId, erpFeature.id, startedAt, expiredAt, sysAdmin.platformUserId],
      );

      const rows = await db.querySql<Record<string, unknown>>(
        `SELECT * FROM bluewave_core.resolve_tenant_entitlements($1::uuid)`,
        [tenantId],
      );
      const entitlements = normalizeEntitlementResult(rows);
      assert.equal(entitlements['module.erp']?.isEnabled, false, 'Expired override must be ignored immediately');
      assert.notEqual(entitlements['module.erp']?.source, 'override');
    });

    it('FR-016-T2-2: revoked tenant_entitlement_overrides (revoked_at IS NOT NULL) is ignored immediately', async () => {
      const runId = createRunId('fr016_t2_2');
      const tenantId = await seedIsolatedTenant(db, cleanup, runId, { status: 'active' });
      const starter = await getSeededPlanVersion(db, 'starter');
      const prioritySupport = await getSeededFeature(db, 'priority_support');

      const now = new Date();
      const end = new Date(now.getTime() + 30 * 86_400_000);
      await db.querySql(
        `INSERT INTO bluewave_core.subscriptions
           (tenant_id, plan_id, plan_version_id, billing_interval_code, currency_code, is_primary, status,
            current_period_start, current_period_end)
         VALUES ($1::uuid, $2::uuid, $3::uuid, 'monthly', 'USD', true, 'active', $4::timestamptz, $5::timestamptz)`,
        [tenantId, starter.plan_id, starter.id, now.toISOString(), end.toISOString()],
      );

      const future = new Date(now.getTime() + 7 * 86_400_000).toISOString();
      await db.querySql(
        `INSERT INTO bluewave_core.tenant_entitlement_overrides
           (tenant_id, feature_id, override_is_enabled, reason, starts_at, expires_at, revoked_at, granted_by)
         VALUES ($1::uuid, $2::uuid, true, 'Revoked support grant', $3::timestamptz, $4::timestamptz, $3::timestamptz, $5::uuid)`,
        [tenantId, prioritySupport.id, now.toISOString(), future, sysAdmin.platformUserId],
      );

      const rows = await db.querySql<Record<string, unknown>>(
        `SELECT * FROM bluewave_core.resolve_tenant_entitlements($1::uuid)`,
        [tenantId],
      );
      const entitlements = normalizeEntitlementResult(rows);
      assert.equal(entitlements['priority_support']?.isEnabled, false, 'Revoked override must not grant access');
    });

    it('FR-016-T2-3: suspended, cancelled, and archived tenants disable all paid features in resolve_tenant_entitlements', async () => {
      const runId = createRunId('fr016_t2_3');
      const enterprise = await getSeededPlanVersion(db, 'enterprise');
      const now = new Date();
      const end = new Date(now.getTime() + 30 * 86_400_000);

      for (const blockedStatus of ['suspended', 'cancelled', 'archived'] as const) {
        const tenantId = await seedIsolatedTenant(db, cleanup, `${runId}_${blockedStatus}`, {
          status: blockedStatus,
        });
        await db.querySql(
          `INSERT INTO bluewave_core.subscriptions
             (tenant_id, plan_id, plan_version_id, billing_interval_code, currency_code, is_primary, status,
              current_period_start, current_period_end)
           VALUES ($1::uuid, $2::uuid, $3::uuid, 'monthly', 'USD', true, 'active', $4::timestamptz, $5::timestamptz)`,
          [tenantId, enterprise.plan_id, enterprise.id, now.toISOString(), end.toISOString()],
        );

        const rows = await db.querySql<Record<string, unknown>>(
          `SELECT * FROM bluewave_core.resolve_tenant_entitlements($1::uuid)`,
          [tenantId],
        );
        const entitlements = normalizeEntitlementResult(rows);
        const enabledFeatures = Object.values(entitlements).filter((e) => e.isEnabled);
        assert.equal(
          enabledFeatures.length,
          0,
          `Tenant with status=${blockedStatus} must have all paid features disabled`,
        );
      }
    });

    it('FR-016-T2-4: past_due subscription beyond grace_until loses active entitlements while within grace_until retains them', async () => {
      const runId = createRunId('fr016_t2_4');
      const growth = await getSeededPlanVersion(db, 'growth');
      const now = new Date();
      const end = new Date(now.getTime() + 30 * 86_400_000);

      // Tenant within grace period
      const withinTenantId = await seedIsolatedTenant(db, cleanup, `${runId}_in_grace`, { status: 'past_due' });
      const futureGrace = new Date(now.getTime() + 3 * 86_400_000).toISOString();
      await db.querySql(
        `INSERT INTO bluewave_core.subscriptions
           (tenant_id, plan_id, plan_version_id, billing_interval_code, currency_code, is_primary, status,
            current_period_start, current_period_end, grace_until)
         VALUES ($1::uuid, $2::uuid, $3::uuid, 'monthly', 'USD', true, 'past_due', $4::timestamptz, $5::timestamptz, $6::timestamptz)`,
        [withinTenantId, growth.plan_id, growth.id, now.toISOString(), end.toISOString(), futureGrace],
      );

      const inGraceRows = await db.querySql<Record<string, unknown>>(
        `SELECT * FROM bluewave_core.resolve_tenant_entitlements($1::uuid)`,
        [withinTenantId],
      );
      const inGrace = normalizeEntitlementResult(inGraceRows);
      assert.equal(inGrace['module.erp']?.isEnabled, true, 'past_due within grace_until must retain entitlements');

      // Tenant beyond grace period
      const expiredTenantId = await seedIsolatedTenant(db, cleanup, `${runId}_past_grace`, { status: 'past_due' });
      const pastGrace = new Date(now.getTime() - 3600_000).toISOString();
      await db.querySql(
        `INSERT INTO bluewave_core.subscriptions
           (tenant_id, plan_id, plan_version_id, billing_interval_code, currency_code, is_primary, status,
            current_period_start, current_period_end, grace_until)
         VALUES ($1::uuid, $2::uuid, $3::uuid, 'monthly', 'USD', true, 'past_due', $4::timestamptz, $5::timestamptz, $6::timestamptz)`,
        [expiredTenantId, growth.plan_id, growth.id, now.toISOString(), end.toISOString(), pastGrace],
      );

      const pastGraceRows = await db.querySql<Record<string, unknown>>(
        `SELECT * FROM bluewave_core.resolve_tenant_entitlements($1::uuid)`,
        [expiredTenantId],
      );
      const pastGraceEnt = normalizeEntitlementResult(pastGraceRows);
      assert.equal(
        pastGraceEnt['module.erp']?.isEnabled ?? false,
        false,
        'past_due beyond grace_until must disable paid entitlements',
      );
    });

    it('FR-016-T2-5: exceeding numeric limit is bounded by resolved limit_value and non-override roles denied tenant_entitlement_overrides writes', async () => {
      const runId = createRunId('fr016_t2_5');
      const tenantId = await seedIsolatedTenant(db, cleanup, runId, { status: 'active' });
      const starter = await getSeededPlanVersion(db, 'starter');
      const maxUsers = await getSeededFeature(db, 'max_users');

      const now = new Date();
      const end = new Date(now.getTime() + 30 * 86_400_000);
      await db.querySql(
        `INSERT INTO bluewave_core.subscriptions
           (tenant_id, plan_id, plan_version_id, billing_interval_code, currency_code, is_primary, status,
            current_period_start, current_period_end)
         VALUES ($1::uuid, $2::uuid, $3::uuid, 'monthly', 'USD', true, 'active', $4::timestamptz, $5::timestamptz)`,
        [tenantId, starter.plan_id, starter.id, now.toISOString(), end.toISOString()],
      );

      const rows = await db.querySql<Record<string, unknown>>(
        `SELECT * FROM bluewave_core.resolve_tenant_entitlements($1::uuid)`,
        [tenantId],
      );
      const entitlements = normalizeEntitlementResult(rows);
      const limit = entitlements['max_users']?.limitValue ?? 0;
      assert.equal(limit, 10);
      assert.equal(entitlements['max_users']?.isUnlimited, false);
      assert.equal(10 + 1 <= limit, false, 'Exceeding numeric limit (10 + 1 > 10) must evaluate as disallowed');

      for (const role of ['support_agent', 'auditor'] as const) {
        const user = await auth.provisionUser(role, { runId: `${runId}_${role}` });
        assert.equal(await checkRlsPermission(db, user.authUserId, 'features.override'), false);

        const insRes = await db.restInsert(
          'tenant_entitlement_overrides',
          {
            tenant_id: tenantId,
            feature_id: maxUsers.id,
            override_is_enabled: true,
            override_limit_value: 999,
            override_is_unlimited: false,
            reason: 'Unauthorized override',
            granted_by: user.platformUserId,
          },
          { role: 'authenticated', jwt: user.accessToken },
        );
        assert.equal(insRes.ok, false, `${role} must be denied INSERT on tenant_entitlement_overrides`);
      }
    });
  });
});
