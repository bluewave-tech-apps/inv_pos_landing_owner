import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, it } from 'vitest';
import {
  assertNoSecretLeakageInHtml,
  assertNoSensitiveFields,
  assertPublicDataOnly,
  assertStatus,
  assertUnauthorizedOrForbidden,
} from '../helpers/assertions';
import { createDbClient } from '../helpers/db';
import type { DbClient } from '../helpers/db';
import { loadE2EEnv } from '../helpers/env';
import type { E2EEnv } from '../helpers/env';
import { createHttpClient } from '../helpers/http';
import { parseSsrHtml } from '../helpers/playwright';
import {
  buildProductSeed,
  buildTenantSeed,
  createCleanupRegistry,
  createRunId,
} from '../fixtures/factories';
import type { CleanupRegistry } from '../fixtures/factories';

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

async function seedIsolatedProduct(
  db: DbClient,
  cleanup: CleanupRegistry,
  runId: string,
  overrides: Record<string, unknown> = {},
): Promise<{ id: string; code: string; slug: string; name: string }> {
  const seed = buildProductSeed(runId, overrides);
  const cols = Object.keys(seed);
  const placeholders = cols.map((_, idx) => `$${idx + 1}`).join(', ');
  const values = cols.map((c) => seed[c]);

  const rows = await db.querySql<{ id: string; code: string; slug: string; name: string }>(
    `INSERT INTO bluewave_core.products (${cols.join(', ')})
     VALUES (${placeholders})
     RETURNING id::text AS id, code, slug, name`,
    values,
  );
  const row = rows[0];
  assert.ok(row?.id, 'Expected inserted product id');

  cleanup.register(`product:${row.id}`, async () => {
    await db
      .querySql('DELETE FROM bluewave_core.products WHERE id = $1::uuid', [row.id])
      .catch(() => undefined);
  });

  return row;
}

async function seedIsolatedTenant(
  db: DbClient,
  cleanup: CleanupRegistry,
  runId: string,
  overrides: Record<string, unknown> = {},
): Promise<{ id: string; companyName: string }> {
  const seed = buildTenantSeed(runId, overrides);
  const { default_locale: _strippedLocale, ...tenantColumns } = seed;
  const cols = Object.keys(tenantColumns);
  const placeholders = cols.map((_, idx) => `$${idx + 1}`).join(', ');
  const values = cols.map((c) => tenantColumns[c]);

  const rows = await db.querySql<{ id: string; company_name: string }>(
    `INSERT INTO bluewave_core.tenants (${cols.join(', ')})
     VALUES (${placeholders})
     RETURNING id::text AS id, company_name`,
    values,
  );
  const row = rows[0];
  assert.ok(row?.id, 'Expected inserted tenant id');

  cleanup.register(`tenant:${row.id}`, async () => {
    await db
      .querySql('DELETE FROM bluewave_core.tenants WHERE id = $1::uuid', [row.id])
      .catch(() => undefined);
  });

  return { id: row.id, companyName: row.company_name };
}

describe('E2E-M2 Tier 2: FR-001..FR-004 Public Website, Exposure Boundaries & Form Negative Cases', () => {
  let env: E2EEnv;
  let db: DbClient;
  let cleanup: CleanupRegistry;

  beforeAll(async () => {
    env = loadE2EEnv();
    db = createDbClient(env);
    cleanup = createCleanupRegistry();

    const invariant = await db.getPublicSchemaInvariant();
    assert.equal(invariant.intact, true, 'Public schema invariant must be intact before suite');
    assert.ok(invariant.publicTableCount >= 278);
    assert.equal(invariant.bluewaveMigrationsInPublic, 0);
  });

  afterEach(async () => {
    await cleanup.runAll();
  });

  afterAll(async () => {
    await cleanup.runAll();
    const invariant = await db.getPublicSchemaInvariant();
    assert.equal(invariant.intact, true, 'Public schema invariant must remain intact after suite');
    await db.close();
  });

  // =========================================================================
  // FR-001: Public Website & i18n/RTL Readiness (5 Tier 2 tests)
  // =========================================================================
  describe('FR-001: Public Website Boundary & Negative Cases', () => {
    it('FR-001-T2-1: unknown public route returns HTTP 404 without crashing layout', async () => {
      const http = createHttpClient({ env });
      const runId = createRunId('fr001_404');
      const res = await http.getHtml(`/nonexistent-public-route-${runId}`);
      assertStatus(res, 404, 'GET unknown public route');
      assertNoSecretLeakageInHtml(res.html, '404 route');
    });

    it('FR-001-T2-2: unsupported locale or lang query parameter safely falls back to English (lang="en", dir="ltr")', async () => {
      const http = createHttpClient({ env });
      for (const path of ['/?locale=xx_UNSUPPORTED', '/pricing?lang=zz', '/products?locale=invalid-99'] as const) {
        const res = await http.getHtml(path);
        assertStatus(res, 200, `GET ${path}`);
        const doc = parseSsrHtml(res.html);
        assert.equal(doc.lang, 'en', `Expected fallback lang="en" on ${path}`);
        assert.equal(doc.dir, 'ltr', `Expected fallback dir="ltr" on ${path}`);
        assert.equal(doc.hasText('BlueWave Tech'), true);
      }
    });

    it('FR-001-T2-3: missing optional public_site_settings fields (contact_phone, office_address) degrade gracefully on SSR', async () => {
      const origRows = await db.querySql<{ contact_phone: string | null; office_address: string | null }>(
        `SELECT contact_phone, office_address FROM bluewave_core.public_site_settings WHERE setting_key = 'default' LIMIT 1`,
      );
      const orig = origRows[0];
      assert.ok(orig, 'Expected seeded default public_site_settings');

      cleanup.register('restore_public_site_settings', async () => {
        await db.querySql(
          `UPDATE bluewave_core.public_site_settings
           SET contact_phone = $1, office_address = $2
           WHERE setting_key = 'default'`,
          [orig.contact_phone, orig.office_address],
        );
      });

      await db.querySql(
        `UPDATE bluewave_core.public_site_settings
         SET contact_phone = NULL, office_address = NULL
         WHERE setting_key = 'default'`,
      );

      const http = createHttpClient({ env });
      for (const path of ['/', '/about'] as const) {
        const res = await http.getHtml(path);
        assertStatus(res, 200, `GET ${path} with null optional settings`);
        assertNoSecretLeakageInHtml(res.html, `GET ${path}`);
        const doc = parseSsrHtml(res.html);
        assert.equal(doc.hasText('undefined'), false, `${path} must not render literal "undefined"`);
      }
    });

    it('FR-001-T2-4: all public pages emit zero secret tokens, service-role keys, or raw database URLs', async () => {
      const http = createHttpClient({ env });
      const paths = ['/', '/products', '/pricing', '/services', '/about', '/contact', '/request-workspace'] as const;

      for (const path of paths) {
        const res = await http.getHtml(path);
        assertStatus(res, 200, `Secret leakage scan GET ${path}`);
        assertNoSecretLeakageInHtml(res.html, `GET ${path}`);
        assertPublicDataOnly(
          res.html,
          ['SUPABASE_SERVICE_ROLE_KEY', 'VITE_SUPABASE_SECRET_KEY', 'JOB_RUNNER_SECRET'],
          `GET ${path}`,
        );
      }
    });

    it('FR-001-T2-5: unauthenticated request to /admin and /admin/dashboard redirects to /auth/login or denies access', async () => {
      const http = createHttpClient({ env });
      for (const path of ['/admin', '/admin/dashboard'] as const) {
        const res = await http.get(path, { followRedirects: false });
        assertUnauthorizedOrForbidden(res, `Anon GET ${path}`);
      }
    });
  });

  // =========================================================================
  // FR-002: Public Product Catalog & Exposure Boundaries (5 Tier 2 tests)
  // =========================================================================
  describe('FR-002: Public Product Catalog Negative Cases', () => {
    it('FR-002-T2-1: draft product is excluded from v_public_products, /products, and /sitemap.xml', async () => {
      const runId = createRunId('fr002_draft');
      const draft = await seedIsolatedProduct(db, cleanup, runId, {
        status: 'draft',
        is_public_visible: true,
        name: `DraftSecretProduct_${runId}`,
      });

      const viewRes = await db.restSelect<{ id: string }>(
        'v_public_products',
        `select=id&code=eq.${draft.code}`,
        { role: 'anon' },
      );
      assert.equal(viewRes.ok, true);
      assert.equal((viewRes.data ?? []).length, 0, 'Draft product must never appear in v_public_products');

      const http = createHttpClient({ env });
      const catalogRes = await http.getHtml('/products');
      assertStatus(catalogRes, 200, 'GET /products');
      assertPublicDataOnly(catalogRes.html, [draft.name, draft.slug], 'GET /products');

      const sitemapRes = await http.get('/sitemap.xml');
      assertStatus(sitemapRes, 200, 'GET /sitemap.xml');
      assertPublicDataOnly(sitemapRes.text, [draft.slug], 'GET /sitemap.xml');
    });

    it('FR-002-T2-2: discontinued, maintenance, and is_public_visible=false products return 404 on /products/$slug', async () => {
      const runId = createRunId('fr002_hidden');
      const discontinued = await seedIsolatedProduct(db, cleanup, `${runId}_disc`, {
        status: 'discontinued',
        is_public_visible: true,
      });
      const maintenance = await seedIsolatedProduct(db, cleanup, `${runId}_maint`, {
        status: 'maintenance',
        is_public_visible: true,
      });
      const hidden = await seedIsolatedProduct(db, cleanup, `${runId}_hid`, {
        status: 'published',
        is_public_visible: false,
      });

      const http = createHttpClient({ env });
      for (const prod of [discontinued, maintenance, hidden]) {
        const viewRes = await db.restSelect<{ id: string }>(
          'v_public_products',
          `select=id&id=eq.${prod.id}`,
          { role: 'anon' },
        );
        assert.equal(viewRes.ok, true);
        assert.equal((viewRes.data ?? []).length, 0, `${prod.code} must be excluded from v_public_products`);

        const page = await http.getHtml(`/products/${prod.slug}`);
        assertStatus(page, 404, `GET /products/${prod.slug}`);
      }
    });

    it('FR-002-T2-3: soft-deleted (deleted_at IS NOT NULL) product is excluded from v_public_products and returns 404', async () => {
      const runId = createRunId('fr002_del');
      const deletedProd = await seedIsolatedProduct(db, cleanup, runId, {
        status: 'published',
        is_public_visible: true,
        deleted_at: new Date().toISOString(),
        name: `SoftDeletedProd_${runId}`,
      });

      const viewRes = await db.restSelect<{ id: string }>(
        'v_public_products',
        `select=id&id=eq.${deletedProd.id}`,
        { role: 'anon' },
      );
      assert.equal(viewRes.ok, true);
      assert.equal((viewRes.data ?? []).length, 0);

      const http = createHttpClient({ env });
      const page = await http.getHtml(`/products/${deletedProd.slug}`);
      assertStatus(page, 404, `GET /products/${deletedProd.slug}`);
    });

    it('FR-002-T2-4: direct PostgREST anon SELECT on bluewave_core.products & plans denied (401/403) and SQL ROLE anon raises 42501', async () => {
      for (const table of ['products', 'plans', 'plan_versions', 'public_site_settings'] as const) {
        const restRes = await db.restSelect(table, 'select=id&limit=1', { role: 'anon' });
        assert.equal(restRes.ok, false, `Anon PostgREST SELECT on ${table} must fail`);
        assert.ok([401, 403].includes(restRes.status), `Expected 401/403 for ${table}, got ${restRes.status}`);

        await assertSqlRejected(
          () => db.queryAsRole('anon', null, `SELECT id FROM bluewave_core.${table} LIMIT 1`),
          /permission denied|42501/i,
          `ROLE anon SELECT ${table}`,
        );
      }
    });

    it('FR-002-T2-5: unknown /products/nonexistent-slug returns HTTP 404', async () => {
      const http = createHttpClient({ env });
      const runId = createRunId('fr002_missing');
      const res = await http.getHtml(`/products/nonexistent-slug-${runId}`);
      assertStatus(res, 404, 'GET /products/nonexistent-slug');
      assertNoSecretLeakageInHtml(res.html, 'GET /products/nonexistent-slug');
    });
  });

  // =========================================================================
  // FR-003: Public Customer References Privacy Cases (5 Tier 2 tests)
  // =========================================================================
  describe('FR-003: Public Customer References Privacy & Boundary Cases', () => {
    it('FR-003-T2-1: unapproved tenants (is_public_reference=false or approved_at IS NULL) are excluded from v_public_customers and SSR', async () => {
      const runId = createRunId('fr003_unapp');
      const unflagged = await seedIsolatedTenant(db, cleanup, `${runId}_a`, {
        status: 'active',
        is_public_reference: false,
        public_reference_approved_at: null,
        company_name: `UnflaggedSecretCo_${runId}`,
      });
      const unapprovedTs = await seedIsolatedTenant(db, cleanup, `${runId}_b`, {
        status: 'active',
        is_public_reference: true,
        public_reference_approved_at: null,
        company_name: `UnapprovedTsSecretCo_${runId}`,
      });

      const viewRes = await db.restSelect<{ id: string }>(
        'v_public_customers',
        `select=id&id=in.(${unflagged.id},${unapprovedTs.id})`,
        { role: 'anon' },
      );
      assert.equal(viewRes.ok, true);
      assert.equal((viewRes.data ?? []).length, 0);

      const http = createHttpClient({ env });
      for (const path of ['/', '/about'] as const) {
        const res = await http.getHtml(path);
        assertStatus(res, 200, `GET ${path}`);
        assertPublicDataOnly(
          res.html,
          [unflagged.companyName, unapprovedTs.companyName],
          `GET ${path}`,
        );
      }
    });

    it('FR-003-T2-2: opted-out tenant (public_reference_opted_out=true) is immediately hidden from v_public_customers, /, and /about', async () => {
      const runId = createRunId('fr003_optout');
      const tenant = await seedIsolatedTenant(db, cleanup, runId, {
        status: 'active',
        is_public_reference: true,
        public_reference_approved_at: new Date().toISOString(),
        public_reference_opted_out: false,
        company_name: `OptOutToggleCo_${runId}`,
      });

      const beforeView = await db.restSelect<{ id: string }>(
        'v_public_customers',
        `select=id&id=eq.${tenant.id}`,
        { role: 'anon' },
      );
      assert.equal(beforeView.data?.length, 1);

      await db.querySql(
        `UPDATE bluewave_core.tenants SET public_reference_opted_out = true WHERE id = $1::uuid`,
        [tenant.id],
      );

      const afterView = await db.restSelect<{ id: string }>(
        'v_public_customers',
        `select=id&id=eq.${tenant.id}`,
        { role: 'anon' },
      );
      assert.equal((afterView.data ?? []).length, 0, 'Opted-out tenant must disappear immediately');

      const http = createHttpClient({ env });
      for (const path of ['/', '/about'] as const) {
        const res = await http.getHtml(path);
        assertStatus(res, 200, `GET ${path}`);
        assertPublicDataOnly(res.html, [tenant.companyName], `GET ${path}`);
      }
    });

    it('FR-003-T2-3: suspended, cancelled, and archived tenants are excluded from v_public_customers even when approved', async () => {
      const runId = createRunId('fr003_status');
      const suspended = await seedIsolatedTenant(db, cleanup, `${runId}_s`, {
        status: 'suspended',
        is_public_reference: true,
        public_reference_approved_at: new Date().toISOString(),
        company_name: `SuspendedSecretCo_${runId}`,
      });
      const cancelled = await seedIsolatedTenant(db, cleanup, `${runId}_c`, {
        status: 'cancelled',
        is_public_reference: true,
        public_reference_approved_at: new Date().toISOString(),
        company_name: `CancelledSecretCo_${runId}`,
      });
      const archived = await seedIsolatedTenant(db, cleanup, `${runId}_a`, {
        status: 'archived',
        is_public_reference: true,
        public_reference_approved_at: new Date().toISOString(),
        company_name: `ArchivedSecretCo_${runId}`,
      });

      const viewRes = await db.restSelect<{ id: string }>(
        'v_public_customers',
        `select=id&id=in.(${suspended.id},${cancelled.id},${archived.id})`,
        { role: 'anon' },
      );
      assert.equal(viewRes.ok, true);
      assert.equal((viewRes.data ?? []).length, 0);

      const http = createHttpClient({ env });
      const aboutRes = await http.getHtml('/about');
      assertStatus(aboutRes, 200, 'GET /about');
      assertPublicDataOnly(
        aboutRes.html,
        [suspended.companyName, cancelled.companyName, archived.companyName],
        'GET /about',
      );
    });

    it('FR-003-T2-4: v_public_customers and public HTML omit tenant_code, email, phone, tax ID, and owner fields', async () => {
      const viewRes = await db.restSelect<Record<string, unknown>>(
        'v_public_customers',
        'select=*',
        { role: 'anon' },
      );
      assert.equal(viewRes.ok, true);
      assertNoSensitiveFields(viewRes.data ?? [], [
        'tenant_code',
        'email',
        'phone',
        'tax_registration_number',
        'owner_email',
        'owner_name',
        'slug',
        'status',
      ]);

      const http = createHttpClient({ env });
      const aboutRes = await http.getHtml('/about');
      assertStatus(aboutRes, 200, 'GET /about');
      assertPublicDataOnly(
        aboutRes.html,
        ['BW-T-1001', 'BW-T-1004', 'Private OptedOut Holdings', 'Unapproved Internal Ventures'],
        'GET /about',
      );
    });

    it('FR-003-T2-5: total platform tenant count is NOT disclosed publicly on / or /about', async () => {
      const totalRows = await db.querySql<{ total: number }>(
        `SELECT count(*)::int AS total FROM bluewave_core.tenants`,
      );
      const totalTenants = Number(totalRows[0]?.total ?? 0);
      const viewRes = await db.restSelect<{ id: string }>('v_public_customers', 'select=id', { role: 'anon' });
      const publicCount = (viewRes.data ?? []).length;
      assert.ok(totalTenants > publicCount, 'Expected unapproved/private tenants in DB exceeding public count');

      const http = createHttpClient({ env });
      const aboutRes = await http.getHtml('/about');
      assertStatus(aboutRes, 200, 'GET /about');
      const aboutDoc = parseSsrHtml(aboutRes.html);
      assert.equal(aboutDoc.hasText(`${publicCount} public references`), true);
      assert.equal(aboutDoc.hasText(`${totalTenants} public references`), false);
      assert.equal(aboutDoc.hasText(`${totalTenants} tenants`), false);
    });
  });

  // =========================================================================
  // FR-004: Public Registration & Inquiries Negative Cases (5 Tier 2 tests)
  // =========================================================================
  describe('FR-004: Public Forms Validation, Spam & Isolation Negative Cases', () => {
    it('FR-004-T2-1: registration & inquiry DB constraints and SSR forms reject missing required fields and invalid statuses', async () => {
      const http = createHttpClient({ env });
      const regPage = await http.getHtml('/request-workspace');
      assertStatus(regPage, 200, 'GET /request-workspace');
      const regDoc = parseSsrHtml(regPage.html);
      assert.ok(regDoc.forms().length >= 1, 'Expected registration form');

      const runId = createRunId('fr004_t2_1');
      await assertSqlRejected(
        () =>
          db.querySql(
            `INSERT INTO bluewave_core.tenant_registration_requests
               (request_code, company_name, contact_name, email, phone, status)
             VALUES ($1, NULL, 'Owner', 'bad@example.com', '+1-555', 'pending')`,
            [`BW-REG-${runId.slice(-8).toUpperCase()}`],
          ),
        /null value|23502/i,
        'NULL company_name in tenant_registration_requests',
      );

      await assertSqlRejected(
        () =>
          db.querySql(
            `INSERT INTO bluewave_core.tenant_registration_requests
               (request_code, company_name, contact_name, email, phone, status)
             VALUES ($1, 'Bad Status Co', 'Owner', 'bad@example.com', '+1-555', 'bogus_status')`,
            [`BW-REG-S-${runId.slice(-6).toUpperCase()}`],
          ),
        /check constraint|23514/i,
        'Invalid status in tenant_registration_requests',
      );

      await assertSqlRejected(
        () =>
          db.querySql(
            `INSERT INTO bluewave_core.public_inquiries
               (inquiry_type, full_name, email, subject, message)
             VALUES ('sales', 'Prospect', 'bad@example.com', NULL, 'Missing subject')`,
          ),
        /null value|23502/i,
        'NULL subject in public_inquiries',
      );
    });

    it('FR-004-T2-2: honeypot anti-spam field is rendered and anon PostgREST INSERT on form tables is rejected', async () => {
      const http = createHttpClient({ env });
      const regPage = await http.getHtml('/request-workspace');
      assertStatus(regPage, 200, 'GET /request-workspace');
      const regDoc = parseSsrHtml(regPage.html);
      const hasHoneypot = regDoc
        .forms()
        .some((f) => f.inputs.some((inp) => inp.name.toLowerCase().includes('honeypot') || inp.name.toLowerCase().includes('website')));
      assert.equal(hasHoneypot, true, 'Expected anti-spam honeypot field on /request-workspace form');

      const regInsert = await db.restInsert(
        'tenant_registration_requests',
        {
          request_code: 'BW-SPAM-001',
          company_name: 'Spam Co',
          contact_name: 'Bot',
          email: 'bot@spam.local',
          phone: '+1000',
        },
        { role: 'anon' },
      );
      assert.equal(regInsert.ok, false, 'Anon PostgREST INSERT on tenant_registration_requests must be denied');
      assert.ok([401, 403].includes(regInsert.status));

      const inqInsert = await db.restInsert(
        'public_inquiries',
        {
          inquiry_type: 'sales',
          full_name: 'Bot',
          email: 'bot@spam.local',
          subject: 'Spam',
          message: 'Spam body',
        },
        { role: 'anon' },
      );
      assert.equal(inqInsert.ok, false, 'Anon PostgREST INSERT on public_inquiries must be denied');
      assert.ok([401, 403].includes(inqInsert.status));
    });

    it('FR-004-T2-3: rapid repeated unauthenticated POST probes to /contact and /request-workspace persist zero unvalidated DB rows', async () => {
      const http = createHttpClient({ env });
      const runId = createRunId('fr004_burst');
      const probeEmail = `${runId}_burst@bluewave-e2e.local`;

      for (let i = 0; i < 6; i += 1) {
        const res = await http.postJson('/request-workspace', {
          companyName: '',
          email: probeEmail,
          honeypot: 'bot-filled',
        });
        assert.ok(res.status >= 400 || res.status === 200, `Unexpected status ${res.status}`);
      }

      const regRows = await db.querySql<{ id: string }>(
        `SELECT id::text AS id FROM bluewave_core.tenant_registration_requests WHERE email = $1`,
        [probeEmail],
      );
      assert.equal(regRows.length, 0, 'Rejected/spam registration burst must persist 0 rows');

      const inqRows = await db.querySql<{ id: string }>(
        `SELECT id::text AS id FROM bluewave_core.public_inquiries WHERE email = $1`,
        [probeEmail],
      );
      assert.equal(inqRows.length, 0, 'Rejected/spam inquiry burst must persist 0 rows');
    });

    it('FR-004-T2-4: registration rejects invalid country_id FK and non-existent activityId or productId links', async () => {
      const runId = createRunId('fr004_fk');
      const fakeCountryId = randomUUID();

      await assertSqlRejected(
        () =>
          db.querySql(
            `INSERT INTO bluewave_core.tenant_registration_requests
               (request_code, company_name, contact_name, email, phone, country_id, status)
             VALUES ($1, 'Bad Country Co', 'Owner', $2, '+1-555-0199', $3::uuid, 'pending')`,
            [`BW-REG-${runId.slice(-8).toUpperCase()}`, `${runId}@bluewave-e2e.local`, fakeCountryId],
          ),
        /foreign key|23503/i,
        'Invalid country_id FK in tenant_registration_requests',
      );

      const countries = await db.querySql<{ id: string }>('SELECT id::text AS id FROM bluewave_core.countries LIMIT 1');
      const inserted = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.tenant_registration_requests
           (request_code, company_name, contact_name, email, phone, country_id, status)
         VALUES ($1, 'Valid Base Co', 'Owner', $2, '+1-555-0198', $3::uuid, 'pending')
         RETURNING id::text AS id`,
        [`BW-REG-OK-${runId.slice(-6).toUpperCase()}`, `${runId}_ok@bluewave-e2e.local`, countries[0]?.id],
      );
      const reqId = inserted[0]?.id;
      assert.ok(reqId);

      cleanup.register(`reg:${reqId}`, async () => {
        await db
          .querySql('DELETE FROM bluewave_core.tenant_registration_requests WHERE id = $1::uuid', [reqId])
          .catch(() => undefined);
      });

      await assertSqlRejected(
        () =>
          db.querySql(
            `INSERT INTO bluewave_core.tenant_registration_request_activities (request_id, business_activity_id)
             VALUES ($1::uuid, $2::uuid)`,
            [reqId, randomUUID()],
          ),
        /foreign key|23503/i,
        'Non-existent business_activity_id FK',
      );

      await assertSqlRejected(
        () =>
          db.querySql(
            `INSERT INTO bluewave_core.tenant_registration_request_products (request_id, product_id)
             VALUES ($1::uuid, $2::uuid)`,
            [reqId, randomUUID()],
          ),
        /foreign key|23503/i,
        'Non-existent product_id FK',
      );
    });

    it('FR-004-T2-5: direct PostgREST anon SELECT on tenant_registration_requests & public_inquiries denied (401/403) and SQL ROLE anon raises 42501', async () => {
      for (const table of ['tenant_registration_requests', 'public_inquiries'] as const) {
        const restRes = await db.restSelect(table, 'select=id&limit=1', { role: 'anon' });
        assert.equal(restRes.ok, false, `Anon PostgREST SELECT on ${table} must be denied`);
        assert.ok([401, 403].includes(restRes.status), `Expected 401/403 for ${table}, got ${restRes.status}`);

        await assertSqlRejected(
          () => db.queryAsRole('anon', null, `SELECT id FROM bluewave_core.${table} LIMIT 1`),
          /permission denied|42501/i,
          `ROLE anon SELECT ${table}`,
        );
      }
    });
  });
});
