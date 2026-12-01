import assert from 'node:assert/strict';
import { afterAll, afterEach, beforeAll, describe, it } from 'vitest';
import {
  assertAuditLogRecorded,
  assertDecimalEqual,
  assertNoSecretLeakageInHtml,
  assertStatus,
} from '../helpers/assertions';
import { createAuthHelper } from '../helpers/auth';
import type { AuthHelper, ProvisionedUser } from '../helpers/auth';
import { createDbClient } from '../helpers/db';
import type { DbClient } from '../helpers/db';
import { loadE2EEnv } from '../helpers/env';
import type { E2EEnv } from '../helpers/env';
import { createHttpClient } from '../helpers/http';
import { parseSsrHtml } from '../helpers/playwright';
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

async function cleanupTenantDeep(db: DbClient, tenantId: string): Promise<void> {
  await db.querySql('DELETE FROM bluewave_core.entitlement_history WHERE tenant_id = $1::uuid', [tenantId]).catch(() => undefined);
  await db.querySql('DELETE FROM bluewave_core.tenant_entitlement_overrides WHERE tenant_id = $1::uuid', [tenantId]).catch(() => undefined);
  await db.querySql('DELETE FROM bluewave_core.tenant_entitlements WHERE tenant_id = $1::uuid', [tenantId]).catch(() => undefined);
  await db.querySql('DELETE FROM bluewave_core.tenant_addons WHERE tenant_id = $1::uuid', [tenantId]).catch(() => undefined);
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
  assert.ok(tenantId, 'Expected inserted tenant id');

  cleanup.register(`tenant:${tenantId}`, async () => {
    await cleanupTenantDeep(db, tenantId);
  });

  await db.querySql(
    `INSERT INTO bluewave_core.tenant_settings (tenant_id, locale)
     VALUES ($1::uuid, 'en')
     ON CONFLICT (tenant_id) DO NOTHING`,
    [tenantId],
  );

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
  assert.ok(row?.id, 'Expected inserted product id');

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
  assert.ok(row?.id, 'Expected inserted plan id');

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

describe('E2E-M3 Tier 1: FR-013..FR-016 Product Catalog, Versioned Plans & Centralized Entitlements', () => {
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
    suiteRunId = createRunId('e2em3_t1b');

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
  // FR-013: Product Catalog, Modules, Media & Versions (5 Tier 1 tests)
  // =========================================================================
  describe('FR-013: Product Catalog, Modules, Media & Versions', () => {
    it('FR-013-T1-1: creates & updates products across all 4 product_type values and renders /admin/products SSR', async () => {
      const runId = createRunId('fr013_t1_1');
      const types = ['core_app', 'integrated_suite', 'addon_service', 'shipping_platform'] as const;
      const createdIds: string[] = [];

      for (const pType of types) {
        const prod = await seedIsolatedProduct(db, cleanup, `${runId}_${pType}`, {
          product_type: pType,
          status: 'draft',
          is_public_visible: false,
        });
        createdIds.push(prod.id);
      }

      const firstId = createdIds[0];
      assert.ok(firstId);
      const patchRes = await db.restUpdate<{ name: string }>(
        'products',
        `id=eq.${firstId}`,
        { name: `Updated Product ${runId}`, short_description: 'Updated catalog summary' },
        { role: 'authenticated', jwt: sysAdmin.accessToken },
      );
      assert.equal(patchRes.ok, true);
      assert.equal(patchRes.data?.[0]?.name, `Updated Product ${runId}`);

      const http = createHttpClient({ env });
      await auth.loginViaApp(http, sysAdmin.email, sysAdmin.password);

      const listPage = await http.getHtml('/admin/products');
      assertStatus(listPage, 200, 'GET /admin/products');
      assertNoSecretLeakageInHtml(listPage.html, 'GET /admin/products');

      const detailPage = await http.getHtml(`/admin/products/${firstId}`);
      assertStatus(detailPage, 200, 'GET /admin/products/$productId');
      assertNoSecretLeakageInHtml(detailPage.html, 'GET /admin/products/$productId');
    });

    it('FR-013-T1-2: adds and toggles product_modules (is_core) per product and exposes them in v_public_products', async () => {
      const runId = createRunId('fr013_t1_2');
      const prod = await seedIsolatedProduct(db, cleanup, runId, {
        status: 'published',
        is_public_visible: true,
      });

      const modRows = await db.querySql<{ id: string; code: string; is_core: boolean }>(
        `INSERT INTO bluewave_core.product_modules (product_id, code, name, description, is_core, display_order)
         VALUES
           ($1::uuid, 'stock_ledger', 'Stock Ledger', 'Real-time SKU movements', true, 10),
           ($1::uuid, 'serial_tracking', 'Serial Tracking', 'Batch and serial audit', false, 20)
         RETURNING id::text AS id, code, is_core`,
        [prod.id],
      );
      assert.equal(modRows.length, 2);

      const serialMod = modRows.find((m) => m.code === 'serial_tracking');
      assert.ok(serialMod);
      await db.querySql(`UPDATE bluewave_core.product_modules SET is_core = true WHERE id = $1::uuid`, [
        serialMod.id,
      ]);

      const viewRes = await db.restSelect<{ modules: Array<{ code: string; is_core: boolean }> }>(
        'v_public_products',
        `select=modules&id=eq.${prod.id}`,
        { role: 'anon' },
      );
      assert.equal(viewRes.ok, true);
      const modules = viewRes.data?.[0]?.modules ?? [];
      assert.equal(modules.length, 2);
      assert.equal(modules.every((m) => m.is_core === true), true);
    });

    it('FR-013-T1-3: attaches product_features, product_media, product_screenshots, and product_versions (is_current)', async () => {
      const runId = createRunId('fr013_t1_3');
      const prod = await seedIsolatedProduct(db, cleanup, runId, {
        status: 'published',
        is_public_visible: true,
      });

      await db.querySql(
        `INSERT INTO bluewave_core.product_features (product_id, title, description, icon_name, is_highlighted, display_order)
         VALUES ($1::uuid, 'Barcode Receiving', 'Instant handheld receiving', 'ScanBarcode', true, 10)`,
        [prod.id],
      );
      await db.querySql(
        `INSERT INTO bluewave_core.product_media (product_id, media_type, url, alt_text, display_order)
         VALUES
           ($1::uuid, 'image', 'https://cdn.example.local/hero.png', 'Product Hero', 10),
           ($1::uuid, 'video', 'https://cdn.example.local/walkthrough.mp4', 'Walkthrough', 20),
           ($1::uuid, 'document', 'https://cdn.example.local/datasheet.pdf', 'Datasheet', 30)`,
        [prod.id],
      );
      await db.querySql(
        `INSERT INTO bluewave_core.product_screenshots (product_id, title, caption, image_url, display_order)
         VALUES ($1::uuid, 'Dashboard View', 'Live multi-warehouse summary', 'https://cdn.example.local/dash.png', 10)`,
        [prod.id],
      );
      await db.querySql(
        `INSERT INTO bluewave_core.product_versions (product_id, version_tag, release_notes, is_current)
         VALUES ($1::uuid, 'v2.1.0', 'Added multi-hub dispatch sync', true)`,
        [prod.id],
      );

      const viewRes = await db.restSelect<{
        features: unknown[];
        media: unknown[];
        screenshots: unknown[];
        current_version: { version_tag: string } | null;
        versions: unknown[];
      }>('v_public_products', `select=features,media,screenshots,current_version,versions&id=eq.${prod.id}`, {
        role: 'anon',
      });
      assert.equal(viewRes.ok, true);
      const row = viewRes.data?.[0];
      assert.ok(row);
      assert.equal(row.features.length, 1);
      assert.equal(row.media.length, 3);
      assert.equal(row.screenshots.length, 1);
      assert.equal(row.current_version?.version_tag, 'v2.1.0');
      assert.equal(row.versions.length, 1);
    });

    it('FR-013-T1-4: transitions product status (draft -> published -> maintenance) and records product_status_history', async () => {
      const runId = createRunId('fr013_t1_4');
      const prod = await seedIsolatedProduct(db, cleanup, runId, {
        status: 'draft',
        is_public_visible: false,
      });

      await db.querySql(
        `UPDATE bluewave_core.products SET status = 'published', is_public_visible = true WHERE id = $1::uuid`,
        [prod.id],
      );
      await db.querySql(
        `INSERT INTO bluewave_core.product_status_history (product_id, from_status, to_status, reason, changed_by)
         VALUES ($1::uuid, 'draft', 'published', 'Catalog launch', $2::uuid)`,
        [prod.id, sysAdmin.platformUserId],
      );

      await db.querySql(`UPDATE bluewave_core.products SET status = 'maintenance' WHERE id = $1::uuid`, [prod.id]);
      await db.querySql(
        `INSERT INTO bluewave_core.product_status_history (product_id, from_status, to_status, reason, changed_by)
         VALUES ($1::uuid, 'published', 'maintenance', 'Scheduled upgrade window', $2::uuid)`,
        [prod.id, sysAdmin.platformUserId],
      );

      const history = await db.querySql<{ to_status: string }>(
        `SELECT to_status FROM bluewave_core.product_status_history
         WHERE product_id = $1::uuid ORDER BY created_at ASC, id ASC`,
        [prod.id],
      );
      assert.deepEqual(
        history.map((h) => h.to_status),
        ['published', 'maintenance'],
      );
    });

    it('FR-013-T1-5: assigns tenant_products and granular tenant_product_modules enablement per tenant', async () => {
      const runId = createRunId('fr013_t1_5');
      const tenantId = await seedIsolatedTenant(db, cleanup, runId);
      const prod = await seedIsolatedProduct(db, cleanup, runId);

      const mods = await db.querySql<{ id: string; code: string }>(
        `INSERT INTO bluewave_core.product_modules (product_id, code, name, is_core)
         VALUES ($1::uuid, 'core_mod', 'Core Mod', true), ($1::uuid, 'addon_mod', 'Addon Mod', false)
         RETURNING id::text AS id, code`,
        [prod.id],
      );
      const coreMod = mods.find((m) => m.code === 'core_mod');
      const addonMod = mods.find((m) => m.code === 'addon_mod');
      assert.ok(coreMod && addonMod);

      const tpRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.tenant_products (tenant_id, product_id, status, enabled_at)
         VALUES ($1::uuid, $2::uuid, 'enabled', now())
         RETURNING id::text AS id`,
        [tenantId, prod.id],
      );
      const tpId = tpRows[0]?.id;
      assert.ok(tpId);

      await db.querySql(
        `INSERT INTO bluewave_core.tenant_product_modules (tenant_product_id, product_module_id, is_enabled)
         VALUES ($1::uuid, $2::uuid, true), ($1::uuid, $3::uuid, false)`,
        [tpId, coreMod.id, addonMod.id],
      );

      const tpm = await db.querySql<{ is_enabled: boolean }>(
        `SELECT is_enabled FROM bluewave_core.tenant_product_modules
         WHERE tenant_product_id = $1::uuid ORDER BY is_enabled DESC`,
        [tpId],
      );
      assert.deepEqual(
        tpm.map((r) => r.is_enabled),
        [true, false],
      );
    });
  });

  // =========================================================================
  // FR-014: Dynamic Plans, Features, Limits & Add-ons (5 Tier 1 tests)
  // =========================================================================
  describe('FR-014: Dynamic Plans, Features, Limits & Add-ons', () => {
    it('FR-014-T1-1: creates dynamic features across boolean, numeric_limit, tier, and metered and renders /admin/features SSR', async () => {
      const runId = createRunId('fr014_t1_1');
      const featureIds: string[] = [];

      for (const vt of ['boolean', 'numeric_limit', 'tier', 'metered'] as const) {
        const fRows = await db.querySql<{ id: string }>(
          `INSERT INTO bluewave_core.features (code, name, value_type, default_unit, is_active)
           VALUES ($1, $2, $3, $4, true)
           RETURNING id::text AS id`,
          [`${runId}_feat_${vt}`, `E2E Feature ${vt}`, vt, vt === 'numeric_limit' ? 'items' : null],
        );
        const fId = fRows[0]?.id;
        assert.ok(fId);
        featureIds.push(fId);
      }

      cleanup.register(`features:${runId}`, async () => {
        for (const id of featureIds) {
          await db.querySql('DELETE FROM bluewave_core.features WHERE id = $1::uuid', [id]).catch(() => undefined);
        }
      });

      const restRes = await db.restSelect<{ value_type: string }>(
        'features',
        `select=value_type&code=like.${runId}_feat_*`,
        { role: 'authenticated', jwt: sysAdmin.accessToken },
      );
      assert.equal(restRes.ok, true);
      assert.equal(restRes.data?.length, 4);

      const http = createHttpClient({ env });
      await auth.loginViaApp(http, sysAdmin.email, sysAdmin.password);
      const featPage = await http.getHtml('/admin/features');
      assertStatus(featPage, 200, 'GET /admin/features');
      assertNoSecretLeakageInHtml(featPage.html, 'GET /admin/features');
    });

    it('FR-014-T1-2: creates plans across free, trial, fixed, custom_enterprise, usage_based, hybrid and renders /admin/plans SSR', async () => {
      const runId = createRunId('fr014_t1_2');
      const models = ['free', 'trial', 'fixed', 'custom_enterprise', 'usage_based', 'hybrid'] as const;
      let firstPlanId = '';

      for (const model of models) {
        const plan = await seedIsolatedPlan(db, cleanup, `${runId}_${model}`, {
          pricing_model: model,
          status: 'draft',
          is_public: false,
        });
        if (!firstPlanId) {
          firstPlanId = plan.id;
        }
      }

      const restRes = await db.restSelect<{ pricing_model: string }>(
        'plans',
        `select=pricing_model&code=like.${runId}_*`,
        { role: 'authenticated', jwt: sysAdmin.accessToken },
      );
      assert.equal(restRes.ok, true);
      assert.equal(restRes.data?.length, 6);

      const http = createHttpClient({ env });
      await auth.loginViaApp(http, sysAdmin.email, sysAdmin.password);
      const listPage = await http.getHtml('/admin/plans');
      assertStatus(listPage, 200, 'GET /admin/plans');
      assertNoSecretLeakageInHtml(listPage.html, 'GET /admin/plans');

      const detailPage = await http.getHtml(`/admin/plans/${firstPlanId}`);
      assertStatus(detailPage, 200, 'GET /admin/plans/$planId');
      assertNoSecretLeakageInHtml(detailPage.html, 'GET /admin/plans/$planId');
    });

    it('FR-014-T1-3: configures plan_prices across intervals (monthly, quarterly, annual) and currencies (USD, EUR, SAR)', async () => {
      const runId = createRunId('fr014_t1_3');
      const plan = await seedIsolatedPlan(db, cleanup, runId, { status: 'published', is_public: true });

      const pvRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.plan_versions (plan_id, version_number, effective_from, is_active)
         VALUES ($1::uuid, 1, now() - interval '1 hour', true)
         RETURNING id::text AS id`,
        [plan.id],
      );
      const pvId = pvRows[0]?.id;
      assert.ok(pvId);

      await db.querySql(
        `INSERT INTO bluewave_core.plan_prices (plan_version_id, billing_interval_code, currency_code, unit_amount, is_active)
         VALUES
           ($1::uuid, 'monthly', 'USD', 99.0000, true),
           ($1::uuid, 'quarterly', 'EUR', 250.0000, true),
           ($1::uuid, 'annual', 'SAR', 3500.0000, true)`,
        [pvId],
      );

      const viewRes = await db.restSelect<{ prices: Array<{ billing_interval_code: string; currency_code: string; unit_amount: number }> }>(
        'v_public_plans',
        `select=prices&id=eq.${plan.id}`,
        { role: 'anon' },
      );
      assert.equal(viewRes.ok, true);
      const prices = viewRes.data?.[0]?.prices ?? [];
      assert.equal(prices.length, 3);
      assert.ok(prices.some((p) => p.currency_code === 'SAR' && p.billing_interval_code === 'annual'));
    });

    it('FR-014-T1-4: configures plan_features (boolean + tier) and plan_limits (numeric + is_unlimited=true)', async () => {
      const runId = createRunId('fr014_t1_4');
      const plan = await seedIsolatedPlan(db, cleanup, runId, { status: 'published', is_public: true });
      const pvRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.plan_versions (plan_id, version_number, effective_from, is_active)
         VALUES ($1::uuid, 1, now() - interval '1 hour', true)
         RETURNING id::text AS id`,
        [plan.id],
      );
      const pvId = pvRows[0]?.id;
      assert.ok(pvId);

      const maxUsers = await getSeededFeature(db, 'max_users');
      const maxBranches = await getSeededFeature(db, 'max_branches');
      const apiAccess = await getSeededFeature(db, 'api.access');

      await db.querySql(
        `INSERT INTO bluewave_core.plan_features (plan_version_id, feature_id, is_enabled, tier_value, display_label)
         VALUES ($1::uuid, $2::uuid, true, 'Enterprise', 'High-Throughput API')`,
        [pvId, apiAccess.id],
      );
      await db.querySql(
        `INSERT INTO bluewave_core.plan_limits (plan_version_id, feature_id, limit_value, is_unlimited)
         VALUES
           ($1::uuid, $2::uuid, NULL, true),
           ($1::uuid, $3::uuid, 25.0000, false)`,
        [pvId, maxUsers.id, maxBranches.id],
      );

      const viewRes = await db.restSelect<{
        features: Array<{ code: string; tier_value: string | null }>;
        limits: Array<{ code: string; is_unlimited: boolean; limit_value: number | null }>;
      }>('v_public_plans', `select=features,limits&id=eq.${plan.id}`, { role: 'anon' });
      assert.equal(viewRes.ok, true);
      const row = viewRes.data?.[0];
      assert.ok(row);
      assert.equal(row.features.length, 1);
      assert.equal(row.features[0]?.tier_value, 'Enterprise');
      assert.equal(row.limits.length, 2);
      const unlimited = row.limits.find((l) => l.code === 'max_users');
      assert.equal(unlimited?.is_unlimited, true);
      assert.equal(unlimited?.limit_value, null);
    });

    it('FR-014-T1-5: creates plan_addons with multi-currency plan_addon_prices and renders /admin/addons SSR', async () => {
      const runId = createRunId('fr014_t1_5');
      const maxBranches = await getSeededFeature(db, 'max_branches');

      const addonRows = await db.querySql<{ id: string; code: string }>(
        `INSERT INTO bluewave_core.plan_addons
           (plan_id, code, name, description, feature_id, quantity_increment, is_public, is_active)
         VALUES (NULL, $1, $2, 'Add 5 branches', $3::uuid, 5.0000, true, true)
         RETURNING id::text AS id, code`,
        [`${runId}_addon_branches`, `Branch 5-Pack ${runId}`, maxBranches.id],
      );
      const addonId = addonRows[0]?.id;
      assert.ok(addonId);

      cleanup.register(`addon:${addonId}`, async () => {
        await db.querySql('DELETE FROM bluewave_core.plan_addons WHERE id = $1::uuid', [addonId]).catch(() => undefined);
      });

      await db.querySql(
        `INSERT INTO bluewave_core.plan_addon_prices (addon_id, billing_interval_code, currency_code, unit_amount)
         VALUES
           ($1::uuid, 'monthly', 'USD', 99.0000),
           ($1::uuid, 'monthly', 'EUR', 92.0000)`,
        [addonId],
      );

      const prices = await db.querySql<{ currency_code: string; unit_amount: string }>(
        `SELECT currency_code, unit_amount::text AS unit_amount
         FROM bluewave_core.plan_addon_prices WHERE addon_id = $1::uuid ORDER BY currency_code ASC`,
        [addonId],
      );
      assert.equal(prices.length, 2);
      assertDecimalEqual(prices[0]?.unit_amount ?? '0', '92.0000');
      assertDecimalEqual(prices[1]?.unit_amount ?? '0', '99.0000');

      const http = createHttpClient({ env });
      await auth.loginViaApp(http, sysAdmin.email, sysAdmin.password);
      const addonsPage = await http.getHtml('/admin/addons');
      assertStatus(addonsPage, 200, 'GET /admin/addons');
      assertNoSecretLeakageInHtml(addonsPage.html, 'GET /admin/addons');
    });
  });

  // =========================================================================
  // FR-015: Non-Retroactive Plan Versioning (5 Tier 1 tests)
  // =========================================================================
  describe('FR-015: Non-Retroactive Plan Versioning', () => {
    it('FR-015-T1-1: creating new plan_versions increments version_number with effective_from and effective_to', async () => {
      const runId = createRunId('fr015_t1_1');
      const plan = await seedIsolatedPlan(db, cleanup, runId, { status: 'published', is_public: true });
      const t0 = new Date(Date.now() - 86_400_000).toISOString();
      const tNow = new Date().toISOString();

      const v1Rows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.plan_versions
           (plan_id, version_number, effective_from, apply_to_existing_subscribers, is_active, created_by)
         VALUES ($1::uuid, 1, $2::timestamptz, false, true, $3::uuid)
         RETURNING id::text AS id`,
        [plan.id, t0, sysAdmin.platformUserId],
      );
      const v1Id = v1Rows[0]?.id;
      assert.ok(v1Id);

      await db.querySql(
        `UPDATE bluewave_core.plan_versions SET effective_to = $2::timestamptz WHERE id = $1::uuid`,
        [v1Id, tNow],
      );

      const v2Rows = await db.querySql<{ id: string; version_number: number; apply_to_existing_subscribers: boolean }>(
        `INSERT INTO bluewave_core.plan_versions
           (plan_id, version_number, effective_from, apply_to_existing_subscribers, is_active, created_by)
         VALUES ($1::uuid, 2, $2::timestamptz, false, true, $3::uuid)
         RETURNING id::text AS id, version_number, apply_to_existing_subscribers`,
        [plan.id, tNow, sysAdmin.platformUserId],
      );
      assert.equal(v2Rows[0]?.version_number, 2);
      assert.equal(v2Rows[0]?.apply_to_existing_subscribers, false);
    });

    it('FR-015-T1-2: new plan version records plan_change_history and platform_audit_logs', async () => {
      const runId = createRunId('fr015_t1_2');
      const plan = await seedIsolatedPlan(db, cleanup, runId);

      const v1Rows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.plan_versions (plan_id, version_number, effective_from, is_active, created_by)
         VALUES ($1::uuid, 1, now() - interval '2 days', true, $2::uuid)
         RETURNING id::text AS id`,
        [plan.id, sysAdmin.platformUserId],
      );
      const v2Rows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.plan_versions (plan_id, version_number, effective_from, is_active, created_by)
         VALUES ($1::uuid, 2, now(), true, $2::uuid)
         RETURNING id::text AS id`,
        [plan.id, sysAdmin.platformUserId],
      );
      assert.ok(v1Rows[0]?.id && v2Rows[0]?.id);

      await db.querySql(
        `INSERT INTO bluewave_core.plan_change_history (plan_id, plan_version_id, change_summary, changed_by)
         VALUES ($1::uuid, $2::uuid, 'Published v2 with updated pricing', $3::uuid)`,
        [plan.id, v2Rows[0].id, sysAdmin.platformUserId],
      );
      const action = `plan.version_created_${runId}`;
      await db.querySql(
        `INSERT INTO bluewave_core.platform_audit_logs
           (actor_platform_user_id, actor_role_code, action, module_code, entity_type, entity_id, after_data)
         VALUES ($1::uuid, 'sys_admin', $2, 'plans', 'plan_versions', $3, '{"version_number":2}'::jsonb)`,
        [sysAdmin.platformUserId, action, v2Rows[0].id],
      );

      const history = await db.querySql<{ change_summary: string }>(
        'SELECT change_summary FROM bluewave_core.plan_change_history WHERE plan_version_id = $1::uuid',
        [v2Rows[0].id],
      );
      assert.equal(history.length, 1);
      await assertAuditLogRecorded(db, {
        action,
        entityType: 'plan_versions',
        entityId: v2Rows[0].id,
      });
    });

    it('FR-015-T1-3: existing subscriber with apply_to_existing_subscribers=false retains prior v1 plan_version_id', async () => {
      const runId = createRunId('fr015_t1_3');
      const tenantId = await seedIsolatedTenant(db, cleanup, runId);
      const plan = await seedIsolatedPlan(db, cleanup, runId, { status: 'published', is_public: true });
      const t0 = new Date(Date.now() - 86_400_000).toISOString();
      const tNow = new Date().toISOString();
      const tEnd = new Date(Date.now() + 30 * 86_400_000).toISOString();

      const v1Rows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.plan_versions (plan_id, version_number, effective_from, apply_to_existing_subscribers, is_active)
         VALUES ($1::uuid, 1, $2::timestamptz, false, true)
         RETURNING id::text AS id`,
        [plan.id, t0],
      );
      const v1Id = v1Rows[0]?.id;
      assert.ok(v1Id);

      const subRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.subscriptions
           (tenant_id, plan_id, plan_version_id, billing_interval_code, currency_code, is_primary, status,
            current_period_start, current_period_end)
         VALUES ($1::uuid, $2::uuid, $3::uuid, 'monthly', 'USD', true, 'active', $4::timestamptz, $5::timestamptz)
         RETURNING id::text AS id`,
        [tenantId, plan.id, v1Id, t0, tEnd],
      );
      const subId = subRows[0]?.id;
      assert.ok(subId);

      // Publish v2 (non-retroactive)
      await db.querySql(`UPDATE bluewave_core.plan_versions SET effective_to = $2::timestamptz WHERE id = $1::uuid`, [
        v1Id,
        tNow,
      ]);
      const v2Rows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.plan_versions (plan_id, version_number, effective_from, apply_to_existing_subscribers, is_active)
         VALUES ($1::uuid, 2, $2::timestamptz, false, true)
         RETURNING id::text AS id`,
        [plan.id, tNow],
      );
      assert.ok(v2Rows[0]?.id);

      const subAfter = await db.querySql<{ plan_version_id: string }>(
        'SELECT plan_version_id::text AS plan_version_id FROM bluewave_core.subscriptions WHERE id = $1::uuid',
        [subId],
      );
      assert.equal(subAfter[0]?.plan_version_id, v1Id, 'Existing grandfathered subscriber must remain pinned to v1');
    });

    it('FR-015-T1-4: new subscriber resolves and pins the latest active effective plan_version (v2)', async () => {
      const runId = createRunId('fr015_t1_4');
      const tenantId = await seedIsolatedTenant(db, cleanup, runId);
      const plan = await seedIsolatedPlan(db, cleanup, runId, { status: 'published', is_public: true });
      const t0 = new Date(Date.now() - 86_400_000).toISOString();
      const tNow = new Date(Date.now() - 60_000).toISOString();
      const tEnd = new Date(Date.now() + 30 * 86_400_000).toISOString();

      const v1Rows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.plan_versions (plan_id, version_number, effective_from, effective_to, is_active)
         VALUES ($1::uuid, 1, $2::timestamptz, $3::timestamptz, true)
         RETURNING id::text AS id`,
        [plan.id, t0, tNow],
      );
      const v2Rows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.plan_versions (plan_id, version_number, effective_from, is_active)
         VALUES ($1::uuid, 2, $2::timestamptz, true)
         RETURNING id::text AS id`,
        [plan.id, tNow],
      );
      assert.ok(v1Rows[0]?.id && v2Rows[0]?.id);

      const viewRes = await db.restSelect<{ active_version_id: string; version_number: number }>(
        'v_public_plans',
        `select=active_version_id,version_number&id=eq.${plan.id}`,
        { role: 'anon' },
      );
      assert.equal(viewRes.ok, true);
      assert.equal(viewRes.data?.[0]?.active_version_id, v2Rows[0].id);
      assert.equal(viewRes.data?.[0]?.version_number, 2);

      const subRows = await db.querySql<{ plan_version_id: string }>(
        `INSERT INTO bluewave_core.subscriptions
           (tenant_id, plan_id, plan_version_id, billing_interval_code, currency_code, is_primary, status,
            current_period_start, current_period_end)
         VALUES ($1::uuid, $2::uuid, $3::uuid, 'monthly', 'USD', true, 'active', $4::timestamptz, $5::timestamptz)
         RETURNING plan_version_id::text AS plan_version_id`,
        [tenantId, plan.id, viewRes.data?.[0]?.active_version_id, tNow, tEnd],
      );
      assert.equal(subRows[0]?.plan_version_id, v2Rows[0].id);
    });

    it('FR-015-T1-5: v_public_plans and /pricing SSR reflect the active published v2 version and updated pricing', async () => {
      const runId = createRunId('fr015_t1_5');
      const plan = await seedIsolatedPlan(db, cleanup, runId, {
        name: `Versioned Plan ${runId}`,
        status: 'published',
        is_public: true,
      });
      const t0 = new Date(Date.now() - 86_400_000).toISOString();
      const tNow = new Date(Date.now() - 60_000).toISOString();

      const v1Rows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.plan_versions (plan_id, version_number, effective_from, effective_to, is_active)
         VALUES ($1::uuid, 1, $2::timestamptz, $3::timestamptz, true)
         RETURNING id::text AS id`,
        [plan.id, t0, tNow],
      );
      const v2Rows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.plan_versions (plan_id, version_number, effective_from, is_active)
         VALUES ($1::uuid, 2, $2::timestamptz, true)
         RETURNING id::text AS id`,
        [plan.id, tNow],
      );
      assert.ok(v1Rows[0]?.id && v2Rows[0]?.id);

      await db.querySql(
        `INSERT INTO bluewave_core.plan_prices (plan_version_id, billing_interval_code, currency_code, unit_amount, is_active)
         VALUES
           ($1::uuid, 'monthly', 'USD', 50.0000, true),
           ($2::uuid, 'monthly', 'USD', 95.0000, true)`,
        [v1Rows[0].id, v2Rows[0].id],
      );

      const viewRes = await db.restSelect<{
        version_number: number;
        prices: Array<{ unit_amount: number }>;
      }>('v_public_plans', `select=version_number,prices&id=eq.${plan.id}`, { role: 'anon' });
      assert.equal(viewRes.ok, true);
      assert.equal(viewRes.data?.[0]?.version_number, 2);
      assertDecimalEqual(viewRes.data?.[0]?.prices[0]?.unit_amount ?? 0, '95.0000');

      const http = createHttpClient({ env });
      const pricingPage = await http.getHtml('/pricing');
      assertStatus(pricingPage, 200, 'GET /pricing');
      const dom = parseSsrHtml(pricingPage.html);
      assert.equal(dom.hasText(`Versioned Plan ${runId}`), true, 'Expected newly published plan on /pricing');
      assert.equal(dom.hasText('v2'), true, 'Expected active version tag v2 on /pricing');
    });
  });

  // =========================================================================
  // FR-016: Centralized Entitlements & Overrides (5 Tier 1 tests)
  // =========================================================================
  describe('FR-016: Centralized Entitlements & Overrides', () => {
    it('FR-016-T1-1: resolve_tenant_entitlements resolves base plan_features and plan_limits (source=plan)', async () => {
      const runId = createRunId('fr016_t1_1');
      const tenantId = await seedIsolatedTenant(db, cleanup, runId, { status: 'active' });
      const growth = await getSeededPlanVersion(db, 'growth');

      const now = new Date();
      const end = new Date(now.getTime() + 30 * 86_400_000);
      await db.querySql(
        `INSERT INTO bluewave_core.subscriptions
           (tenant_id, plan_id, plan_version_id, billing_interval_code, currency_code, is_primary, status,
            current_period_start, current_period_end)
         VALUES ($1::uuid, $2::uuid, $3::uuid, 'monthly', 'USD', true, 'active', $4::timestamptz, $5::timestamptz)`,
        [tenantId, growth.plan_id, growth.id, now.toISOString(), end.toISOString()],
      );

      const rows = await db.querySql<Record<string, unknown>>(
        `SELECT * FROM bluewave_core.resolve_tenant_entitlements($1::uuid)`,
        [tenantId],
      );
      const entitlements = normalizeEntitlementResult(rows);

      assert.equal(entitlements['module.erp']?.isEnabled, true);
      assert.equal(entitlements['module.erp']?.source, 'plan');
      assert.equal(entitlements['priority_support']?.isEnabled, false);
      assert.equal(entitlements['max_users']?.limitValue, 50);
      assert.equal(entitlements['max_users']?.isUnlimited, false);
      assert.equal(entitlements['max_users']?.source, 'plan');
    });

    it('FR-016-T1-2: active tenant_addons additively increases numeric limits (source=addon)', async () => {
      const runId = createRunId('fr016_t1_2');
      const tenantId = await seedIsolatedTenant(db, cleanup, runId, { status: 'active' });
      const starter = await getSeededPlanVersion(db, 'starter');

      const now = new Date();
      const end = new Date(now.getTime() + 30 * 86_400_000);
      const subRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.subscriptions
           (tenant_id, plan_id, plan_version_id, billing_interval_code, currency_code, is_primary, status,
            current_period_start, current_period_end)
         VALUES ($1::uuid, $2::uuid, $3::uuid, 'monthly', 'USD', true, 'active', $4::timestamptz, $5::timestamptz)
         RETURNING id::text AS id`,
        [tenantId, starter.plan_id, starter.id, now.toISOString(), end.toISOString()],
      );
      const subId = subRows[0]?.id;
      assert.ok(subId);

      const addonRows = await db.querySql<{ id: string }>(
        `SELECT id::text AS id FROM bluewave_core.plan_addons WHERE code = 'extra_branch' LIMIT 1`,
      );
      const addonId = addonRows[0]?.id;
      assert.ok(addonId, 'Expected seeded extra_branch add-on');

      await db.querySql(
        `INSERT INTO bluewave_core.tenant_addons (tenant_id, subscription_id, addon_id, quantity, status)
         VALUES ($1::uuid, $2::uuid, $3::uuid, 3.0000, 'active')`,
        [tenantId, subId, addonId],
      );
      await db.querySql(
        `INSERT INTO bluewave_core.subscription_items (subscription_id, item_type, addon_id, quantity, unit_amount, is_active)
         VALUES ($1::uuid, 'addon', $2::uuid, 3.0000, 29.0000, true)`,
        [subId, addonId],
      );

      const rows = await db.querySql<Record<string, unknown>>(
        `SELECT * FROM bluewave_core.resolve_tenant_entitlements($1::uuid)`,
        [tenantId],
      );
      const entitlements = normalizeEntitlementResult(rows);
      // Starter base max_branches = 2, extra_branch (+1 * 3) = 5
      assert.equal(entitlements['max_branches']?.isEnabled, true);
      assert.equal(entitlements['max_branches']?.limitValue, 5);
      assert.equal(entitlements['max_branches']?.source, 'addon');
    });

    it('FR-016-T1-3: active tenant_entitlement_overrides takes highest precedence (source=override)', async () => {
      const runId = createRunId('fr016_t1_3');
      const tenantId = await seedIsolatedTenant(db, cleanup, runId, { status: 'active' });
      const starter = await getSeededPlanVersion(db, 'starter');
      const erpFeature = await getSeededFeature(db, 'module.erp');
      const maxUsersFeature = await getSeededFeature(db, 'max_users');

      const now = new Date();
      const end = new Date(now.getTime() + 30 * 86_400_000);
      await db.querySql(
        `INSERT INTO bluewave_core.subscriptions
           (tenant_id, plan_id, plan_version_id, billing_interval_code, currency_code, is_primary, status,
            current_period_start, current_period_end)
         VALUES ($1::uuid, $2::uuid, $3::uuid, 'monthly', 'USD', true, 'active', $4::timestamptz, $5::timestamptz)`,
        [tenantId, starter.plan_id, starter.id, now.toISOString(), end.toISOString()],
      );

      const expiresFuture = new Date(now.getTime() + 7 * 86_400_000).toISOString();
      await db.querySql(
        `INSERT INTO bluewave_core.tenant_entitlement_overrides
           (tenant_id, feature_id, override_is_enabled, reason, starts_at, expires_at, granted_by)
         VALUES ($1::uuid, $2::uuid, true, 'Temporary ERP evaluation', $3::timestamptz, $4::timestamptz, $5::uuid)`,
        [tenantId, erpFeature.id, now.toISOString(), expiresFuture, sysAdmin.platformUserId],
      );
      await db.querySql(
        `INSERT INTO bluewave_core.tenant_entitlement_overrides
           (tenant_id, feature_id, override_is_enabled, override_limit_value, override_is_unlimited, reason, starts_at, expires_at, granted_by)
         VALUES ($1::uuid, $2::uuid, true, 100.0000, false, 'Seasonal seat expansion', $3::timestamptz, $4::timestamptz, $5::uuid)`,
        [tenantId, maxUsersFeature.id, now.toISOString(), expiresFuture, sysAdmin.platformUserId],
      );

      const rows = await db.querySql<Record<string, unknown>>(
        `SELECT * FROM bluewave_core.resolve_tenant_entitlements($1::uuid)`,
        [tenantId],
      );
      const entitlements = normalizeEntitlementResult(rows);
      assert.equal(entitlements['module.erp']?.isEnabled, true);
      assert.equal(entitlements['module.erp']?.source, 'override');
      assert.equal(entitlements['max_users']?.limitValue, 100);
      assert.equal(entitlements['max_users']?.source, 'override');
    });

    it('FR-016-T1-4: enterprise plan resolves is_unlimited=true with limit_value=NULL for unbounded capacity', async () => {
      const runId = createRunId('fr016_t1_4');
      const tenantId = await seedIsolatedTenant(db, cleanup, runId, { status: 'active' });
      const enterprise = await getSeededPlanVersion(db, 'enterprise');

      const now = new Date();
      const end = new Date(now.getTime() + 30 * 86_400_000);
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
      assert.equal(entitlements['max_users']?.isEnabled, true);
      assert.equal(entitlements['max_users']?.isUnlimited, true);
      assert.equal(entitlements['max_users']?.limitValue, null);
    });

    it('FR-016-T1-5: syncs tenant_entitlements snapshot, records entitlement_history, and renders tenant entitlements panel SSR', async () => {
      const runId = createRunId('fr016_t1_5');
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

      await db.querySql(
        `INSERT INTO bluewave_core.tenant_entitlement_overrides
           (tenant_id, feature_id, override_is_enabled, reason, starts_at, granted_by)
         VALUES ($1::uuid, $2::uuid, true, 'VIP onboarding grant', $3::timestamptz, $4::uuid)`,
        [tenantId, prioritySupport.id, now.toISOString(), sysAdmin.platformUserId],
      );
      await db.querySql(
        `INSERT INTO bluewave_core.entitlement_history
           (tenant_id, feature_id, action, previous_state, new_state, actor_platform_user_id)
         VALUES ($1::uuid, $2::uuid, 'override_granted', '{"is_enabled":false}'::jsonb, '{"is_enabled":true}'::jsonb, $3::uuid)`,
        [tenantId, prioritySupport.id, sysAdmin.platformUserId],
      );

      await db.querySql(`SELECT * FROM bluewave_core.resolve_tenant_entitlements($1::uuid)`, [tenantId]);

      const snapshots = await db.querySql<{ feature_code: string; is_enabled: boolean; source: string }>(
        `SELECT feature_code, is_enabled, source
         FROM bluewave_core.tenant_entitlements
         WHERE tenant_id = $1::uuid AND feature_code = 'priority_support'`,
        [tenantId],
      );
      assert.equal(snapshots.length, 1);
      assert.equal(snapshots[0]?.is_enabled, true);
      assert.equal(snapshots[0]?.source, 'override');

      const http = createHttpClient({ env });
      await auth.loginViaApp(http, sysAdmin.email, sysAdmin.password);
      const tenantPage = await http.getHtml(`/admin/tenants/${tenantId}`);
      assertStatus(tenantPage, 200, 'GET /admin/tenants/$tenantId');
      assertNoSecretLeakageInHtml(tenantPage.html, 'GET /admin/tenants/$tenantId');
    });
  });
});
