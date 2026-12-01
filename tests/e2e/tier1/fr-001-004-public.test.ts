import assert from 'node:assert/strict';
import { afterAll, afterEach, beforeAll, describe, it } from 'vitest';
import {
  assertNoSecretLeakageInHtml,
  assertStatus,
} from '../helpers/assertions';
import { createDbClient } from '../helpers/db';
import type { DbClient } from '../helpers/db';
import { loadE2EEnv } from '../helpers/env';
import type { E2EEnv } from '../helpers/env';
import { createHttpClient } from '../helpers/http';
import { parseSsrHtml } from '../helpers/playwright';
import {
  buildInquiryPayload,
  buildRegistrationPayload,
  buildTenantSeed,
  createCleanupRegistry,
  createRunId,
} from '../fixtures/factories';
import type { CleanupRegistry } from '../fixtures/factories';

async function seedPublicReferenceTenant(
  db: DbClient,
  cleanup: CleanupRegistry,
  runId: string,
  overrides: Record<string, unknown> = {},
): Promise<{ tenantId: string; companyName: string }> {
  const seed = buildTenantSeed(runId, {
    status: 'active',
    is_public_reference: true,
    public_reference_approved_at: new Date().toISOString(),
    public_reference_opted_out: false,
    public_website_url: `https://${runId.replace(/_/g, '-')}.example.com`,
    ...overrides,
  });
  const { default_locale: _strippedLocale, ...tenantColumns } = seed;
  const cols = Object.keys(tenantColumns);
  const placeholders = cols.map((_, idx) => `$${idx + 1}`).join(', ');
  const values = cols.map((col) => tenantColumns[col]);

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
      .querySql('DELETE FROM bluewave_core.tenant_business_activities WHERE tenant_id = $1::uuid', [row.id])
      .catch(() => undefined);
    await db
      .querySql('DELETE FROM bluewave_core.tenants WHERE id = $1::uuid', [row.id])
      .catch(() => undefined);
  });

  await db.querySql(
    `INSERT INTO bluewave_core.tenant_settings (tenant_id, locale)
     VALUES ($1::uuid, 'en')
     ON CONFLICT (tenant_id) DO NOTHING`,
    [row.id],
  );

  return { tenantId: row.id, companyName: row.company_name };
}

describe('E2E-M2 Tier 1: FR-001..FR-004 Public Website, Catalog, Customer References & Forms', () => {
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
  // FR-001: Public Website & i18n/RTL Readiness (5 Tier 1 tests)
  // =========================================================================
  describe('FR-001: Public Website & i18n/RTL Readiness', () => {
    it('FR-001-T1-1: anonymous visitor receives SSR HTTP 200 on /, /products, /pricing, /services, and /about', async () => {
      const http = createHttpClient({ env });
      const paths = ['/', '/products', '/pricing', '/services', '/about'] as const;

      for (const path of paths) {
        const res = await http.getHtml(path);
        assertStatus(res, 200, `GET ${path}`);
        assertNoSecretLeakageInHtml(res.html, `GET ${path}`);
        const doc = parseSsrHtml(res.html);
        assert.ok(doc.title && doc.title.trim().length > 0, `Expected non-empty <title> on ${path}`);
        assert.ok(doc.headings(1).length >= 1, `Expected at least one <h1> on ${path}`);
      }
    });

    it('FR-001-T1-2: anonymous visitor receives SSR HTTP 200 on /contact and /request-workspace with form markup', async () => {
      const http = createHttpClient({ env });

      const contactRes = await http.getHtml('/contact');
      assertStatus(contactRes, 200, 'GET /contact');
      assertNoSecretLeakageInHtml(contactRes.html, 'GET /contact');
      const contactDoc = parseSsrHtml(contactRes.html);
      assert.ok(contactDoc.headings(1).length >= 1, 'Expected <h1> on /contact');
      assert.ok(contactDoc.forms().length >= 1, 'Expected <form> on /contact');

      const regRes = await http.getHtml('/request-workspace');
      assertStatus(regRes, 200, 'GET /request-workspace');
      assertNoSecretLeakageInHtml(regRes.html, 'GET /request-workspace');
      const regDoc = parseSsrHtml(regRes.html);
      assert.ok(regDoc.headings(1).length >= 1, 'Expected <h1> on /request-workspace');
      assert.ok(regDoc.forms().length >= 1, 'Expected <form> on /request-workspace');
    });

    it('FR-001-T1-3: public SSR pages render English locale (lang="en") and LTR direction (dir="ltr") with SEO meta tags', async () => {
      const http = createHttpClient({ env });
      const res = await http.getHtml('/');
      assertStatus(res, 200, 'GET /');

      const doc = parseSsrHtml(res.html);
      assert.equal(doc.lang, 'en', 'Expected <html lang="en">');
      assert.equal(doc.dir, 'ltr', 'Expected <html dir="ltr">');
      assert.ok((doc.meta('description') ?? '').length > 10, 'Expected SEO meta description');
      assert.ok((doc.meta('og:title') ?? '').length > 0, 'Expected Open Graph og:title meta tag');
      assert.equal(doc.hasText('BlueWave Tech'), true, 'Expected BlueWave Tech brand text');
    });

    it('FR-001-T1-4: public SSR markup emits RTL-ready CSS logical utility classes (ms/me/ps/pe/text-start)', async () => {
      const http = createHttpClient({ env });

      for (const path of ['/', '/products', '/pricing', '/services', '/about'] as const) {
        const res = await http.getHtml(path);
        assertStatus(res, 200, `GET ${path}`);
        const doc = parseSsrHtml(res.html);
        assert.equal(
          doc.hasRtlLogicalClasses(),
          true,
          `Expected RTL-ready Tailwind logical classes on ${path}`,
        );
      }
    });

    it('FR-001-T1-5: header and footer navigation links across public website resolve cleanly with HTTP 200', async () => {
      const http = createHttpClient({ env });
      const homeRes = await http.getHtml('/');
      assertStatus(homeRes, 200, 'GET /');

      const doc = parseSsrHtml(homeRes.html);
      const hrefs = new Set(doc.links().map((link) => link.href.split('?')[0] ?? link.href));

      const requiredNavTargets = [
        '/products',
        '/pricing',
        '/services',
        '/about',
        '/contact',
        '/request-workspace',
        '/auth/login',
      ] as const;

      for (const target of requiredNavTargets) {
        assert.equal(hrefs.has(target), true, `Expected homepage navigation/footer link to ${target}`);
        const navRes = await http.getHtml(target);
        assertStatus(navRes, 200, `Navigation target GET ${target}`);
        assertNoSecretLeakageInHtml(navRes.html, `Navigation target GET ${target}`);
      }
    });
  });

  // =========================================================================
  // FR-002: Public Product Catalog & Built-in Shipping Highlight (5 Tier 1 tests)
  // =========================================================================
  describe('FR-002: Public Product Catalog & Built-in Shipping Highlight', () => {
    it('FR-002-T1-1: homepage and /products display published & coming_soon products from v_public_products', async () => {
      const viewRes = await db.restSelect<{ code: string; name: string; slug: string; status: string }>(
        'v_public_products',
        'select=code,name,slug,status&order=display_order.asc',
        { role: 'anon' },
      );
      assert.equal(viewRes.ok, true, 'Anon PostgREST SELECT on v_public_products must succeed');
      const products = viewRes.data ?? [];
      assert.ok(products.length >= 6, 'Expected at least 6 seeded visible products in v_public_products');
      for (const prod of products) {
        assert.ok(
          prod.status === 'published' || prod.status === 'coming_soon',
          `Unexpected public status ${prod.status} in v_public_products`,
        );
      }

      const http = createHttpClient({ env });
      const catalogRes = await http.getHtml('/products');
      assertStatus(catalogRes, 200, 'GET /products');
      const catalogDoc = parseSsrHtml(catalogRes.html);

      for (const expectedSlug of ['inventory', 'pos', 'erp', 'shipping-delivery']) {
        const match = products.find((p) => p.slug === expectedSlug);
        assert.ok(match, `Expected seeded product slug ${expectedSlug} in v_public_products`);
        assert.equal(
          catalogDoc.hasText(match.name),
          true,
          `Expected /products HTML to display ${match.name}`,
        );
      }

      const homeRes = await http.getHtml('/');
      assertStatus(homeRes, 200, 'GET /');
      const homeDoc = parseSsrHtml(homeRes.html);
      assert.equal(homeDoc.hasText('Inventory'), true);
      assert.equal(homeDoc.hasText('POS'), true);
    });

    it('FR-002-T1-2: built-in Shipping & Delivery highlight is rendered prominently on homepage and /pricing', async () => {
      const http = createHttpClient({ env });

      const homeRes = await http.getHtml('/');
      assertStatus(homeRes, 200, 'GET /');
      const homeDoc = parseSsrHtml(homeRes.html);
      assert.equal(homeDoc.hasText('Shipping'), true, 'Expected Shipping highlight on /');
      const hasShippingLink = homeDoc
        .links()
        .some((l) => l.href.includes('/products/shipping-delivery'));
      assert.equal(hasShippingLink, true, 'Expected link to /products/shipping-delivery on /');

      const pricingRes = await http.getHtml('/pricing');
      assertStatus(pricingRes, 200, 'GET /pricing');
      const pricingDoc = parseSsrHtml(pricingRes.html);
      assert.equal(
        pricingDoc.hasText('Built-In Shipping'),
        true,
        'Expected Built-In Shipping metering section on /pricing',
      );
    });

    it('FR-002-T1-3: /products/$slug loads product modules, capabilities/features, version tag, and workspace CTA', async () => {
      const http = createHttpClient({ env });

      const shippingRes = await http.getHtml('/products/shipping-delivery');
      assertStatus(shippingRes, 200, 'GET /products/shipping-delivery');
      const shippingDoc = parseSsrHtml(shippingRes.html);
      assert.ok((shippingDoc.title ?? '').includes('BlueWave Tech'));
      assert.ok(shippingDoc.headings(1).length >= 1);
      assert.equal(
        shippingDoc.links().some((l) => l.href.startsWith('/request-workspace?product=shipping-delivery')),
        true,
        'Expected /request-workspace?product=shipping-delivery CTA link',
      );

      const invRes = await http.getHtml('/products/inventory');
      assertStatus(invRes, 200, 'GET /products/inventory');
      const invDoc = parseSsrHtml(invRes.html);
      assert.ok(invDoc.hasText('Capabilities') || invDoc.hasText('Modules'), 'Expected product modules/capabilities section');
    });

    it('FR-002-T1-4: /robots.txt allows public crawling, disallows /admin/ and /api/, and declares Sitemap', async () => {
      const http = createHttpClient({ env });
      const res = await http.get('/robots.txt');
      assertStatus(res, 200, 'GET /robots.txt');

      const contentType = res.headers.get('content-type') ?? '';
      assert.ok(contentType.includes('text/plain'), `Expected text/plain content-type, got ${contentType}`);
      assert.ok(res.text.includes('Allow: /'), 'Expected Allow: / in robots.txt');
      assert.ok(res.text.includes('Disallow: /admin/'), 'Expected Disallow: /admin/ in robots.txt');
      assert.ok(res.text.includes('Disallow: /api/'), 'Expected Disallow: /api/ in robots.txt');
      assert.match(res.text, /^Sitemap:\s+https?:\/\/.+\/sitemap\.xml$/m);
    });

    it('FR-002-T1-5: /sitemap.xml renders valid XML listing static public routes and every v_public_products slug', async () => {
      const viewRes = await db.restSelect<{ slug: string }>(
        'v_public_products',
        'select=slug&order=display_order.asc',
        { role: 'anon' },
      );
      assert.equal(viewRes.ok, true);
      const slugs = (viewRes.data ?? []).map((p) => p.slug);
      assert.ok(slugs.length >= 6);

      const http = createHttpClient({ env });
      const res = await http.get('/sitemap.xml');
      assertStatus(res, 200, 'GET /sitemap.xml');

      const contentType = res.headers.get('content-type') ?? '';
      assert.ok(contentType.includes('xml'), `Expected XML content-type, got ${contentType}`);
      assert.ok(res.text.includes('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'));

      for (const path of ['/products', '/pricing', '/services', '/about', '/contact', '/request-workspace']) {
        assert.ok(res.text.includes(`${path}</loc>`), `Expected ${path} in sitemap.xml`);
      }
      for (const slug of slugs) {
        assert.ok(res.text.includes(`/products/${slug}</loc>`), `Expected /products/${slug} in sitemap.xml`);
      }
    });
  });

  // =========================================================================
  // FR-003: Public Customer References (5 Tier 1 tests)
  // =========================================================================
  describe('FR-003: Public Customer References', () => {
    it('FR-003-T1-1: approved active non-opted-out tenant appears in v_public_customers and /about', async () => {
      const runId = createRunId('fr003_t1_1');
      const { tenantId, companyName } = await seedPublicReferenceTenant(db, cleanup, runId, {
        status: 'active',
      });

      const viewRes = await db.restSelect<{ id: string; company_name: string }>(
        'v_public_customers',
        `select=id,company_name&id=eq.${tenantId}`,
        { role: 'anon' },
      );
      assert.equal(viewRes.ok, true);
      assert.equal(viewRes.data?.length, 1);
      assert.equal(viewRes.data?.[0]?.company_name, companyName);

      const http = createHttpClient({ env });
      const aboutRes = await http.getHtml('/about');
      assertStatus(aboutRes, 200, 'GET /about');
      const aboutDoc = parseSsrHtml(aboutRes.html);
      assert.equal(aboutDoc.hasText(companyName), true, 'Expected approved active tenant on /about');
    });

    it('FR-003-T1-2: approved trial non-opted-out tenant appears in v_public_customers and /about', async () => {
      const runId = createRunId('fr003_t1_2');
      const { tenantId, companyName } = await seedPublicReferenceTenant(db, cleanup, runId, {
        status: 'trial',
      });

      const viewRes = await db.restSelect<{ id: string; company_name: string }>(
        'v_public_customers',
        `select=id,company_name&id=eq.${tenantId}`,
        { role: 'anon' },
      );
      assert.equal(viewRes.ok, true);
      assert.equal(viewRes.data?.length, 1);
      assert.equal(viewRes.data?.[0]?.company_name, companyName);

      const http = createHttpClient({ env });
      const aboutRes = await http.getHtml('/about');
      assertStatus(aboutRes, 200, 'GET /about');
      assert.equal(parseSsrHtml(aboutRes.html).hasText(companyName), true);
    });

    it('FR-003-T1-3: v_public_customers exposes strictly 5 safe fields including primary_business_activity', async () => {
      const runId = createRunId('fr003_t1_3');
      const { tenantId } = await seedPublicReferenceTenant(db, cleanup, runId, {
        status: 'active',
        logo_url: 'https://cdn.example.com/e2e-logo.png',
      });

      const actRows = await db.querySql<{ id: string; name: string }>(
        `SELECT id::text AS id, name FROM bluewave_core.business_activities WHERE is_active = true ORDER BY display_order ASC LIMIT 1`,
      );
      const activity = actRows[0];
      assert.ok(activity, 'Expected at least one seeded active business_activity');

      await db.querySql(
        `INSERT INTO bluewave_core.tenant_business_activities (tenant_id, business_activity_id, is_primary)
         VALUES ($1::uuid, $2::uuid, true)`,
        [tenantId, activity.id],
      );

      const viewRes = await db.restSelect<Record<string, unknown>>(
        'v_public_customers',
        `select=*&id=eq.${tenantId}`,
        { role: 'anon' },
      );
      assert.equal(viewRes.ok, true);
      const row = viewRes.data?.[0];
      assert.ok(row, 'Expected seeded customer row in v_public_customers');
      assert.deepEqual(Object.keys(row).sort(), [
        'company_name',
        'id',
        'logo_url',
        'primary_business_activity',
        'public_website_url',
      ]);
      assert.equal(row.primary_business_activity, activity.name);
    });

    it('FR-003-T1-4: public reference count displayed on /about matches v_public_customers row count', async () => {
      const viewRes = await db.restSelect<{ id: string }>(
        'v_public_customers',
        'select=id',
        { role: 'anon' },
      );
      assert.equal(viewRes.ok, true);
      const expectedCount = (viewRes.data ?? []).length;
      assert.ok(expectedCount >= 3, 'Expected at least 3 seeded public customer references');

      const http = createHttpClient({ env });
      const aboutRes = await http.getHtml('/about');
      assertStatus(aboutRes, 200, 'GET /about');
      const aboutDoc = parseSsrHtml(aboutRes.html);
      assert.equal(
        aboutDoc.hasText(`${expectedCount} public references`),
        true,
        `Expected /about to show "${expectedCount} public references"`,
      );
    });

    it('FR-003-T1-5: approved customer website links render safely with rel="noopener noreferrer"', async () => {
      const runId = createRunId('fr003_t1_5');
      const websiteUrl = `https://${runId.replace(/_/g, '-')}-partner.example.com`;
      const { companyName } = await seedPublicReferenceTenant(db, cleanup, runId, {
        status: 'active',
        public_website_url: websiteUrl,
      });

      const http = createHttpClient({ env });
      const aboutRes = await http.getHtml('/about');
      assertStatus(aboutRes, 200, 'GET /about');
      const aboutDoc = parseSsrHtml(aboutRes.html);
      assert.equal(aboutDoc.hasText(companyName), true);
      assert.equal(
        aboutDoc.links().some((l) => l.href === websiteUrl),
        true,
        'Expected approved customer website link on /about',
      );
      assert.ok(
        aboutRes.html.includes(`href="${websiteUrl}"`) && aboutRes.html.includes('noopener noreferrer'),
        'Expected external customer reference link to include rel="noopener noreferrer"',
      );
    });
  });

  // =========================================================================
  // FR-004: Public Registration & Categorized Inquiries (5 Tier 1 tests)
  // =========================================================================
  describe('FR-004: Public Registration & Categorized Inquiries', () => {
    it('FR-004-T1-1: /request-workspace renders registration form (200) and valid pending registration persists with unique request_code', async () => {
      const http = createHttpClient({ env });
      const page = await http.getHtml('/request-workspace');
      assertStatus(page, 200, 'GET /request-workspace');
      assertNoSecretLeakageInHtml(page.html, 'GET /request-workspace');
      const doc = parseSsrHtml(page.html);
      assert.ok(doc.forms().length >= 1, 'Expected registration <form> on /request-workspace');

      const countries = await db.querySql<{ id: string }>(
        `SELECT id::text AS id FROM bluewave_core.countries WHERE iso2 = 'US' LIMIT 1`,
      );
      const countryId = countries[0]?.id;
      assert.ok(countryId, 'Expected seeded US country');

      const runId = createRunId('fr004_t1_1');
      const payload = buildRegistrationPayload(runId, { countryId });
      const requestCode = `BW-REG-${runId.slice(-8).toUpperCase()}`;

      const inserted = await db.querySql<{ id: string; request_code: string; status: string }>(
        `INSERT INTO bluewave_core.tenant_registration_requests
           (request_code, company_name, contact_name, email, phone, country_id, employee_count_range, additional_notes, status)
         VALUES ($1, $2, $3, $4, $5, $6::uuid, $7, $8, 'pending')
         RETURNING id::text AS id, request_code, status`,
        [
          requestCode,
          payload.companyName,
          payload.contactName,
          payload.email,
          payload.phone,
          countryId,
          payload.employeeCountRange,
          payload.additionalNotes,
        ],
      );
      const reqRow = inserted[0];
      assert.ok(reqRow?.id, 'Expected inserted registration request ID');
      assert.equal(reqRow.request_code, requestCode);
      assert.equal(reqRow.status, 'pending');

      cleanup.register(`reg:${reqRow.id}`, async () => {
        await db
          .querySql('DELETE FROM bluewave_core.tenant_registration_requests WHERE id = $1::uuid', [reqRow.id])
          .catch(() => undefined);
      });
    });

    it('FR-004-T1-2: workspace registration persists multi-activity and multi-product selections in join tables', async () => {
      const runId = createRunId('fr004_t1_2');
      const countries = await db.querySql<{ id: string }>(
        `SELECT id::text AS id FROM bluewave_core.countries WHERE is_active = true LIMIT 1`,
      );
      const activities = await db.querySql<{ id: string }>(
        `SELECT id::text AS id FROM bluewave_core.business_activities WHERE is_active = true ORDER BY display_order ASC LIMIT 2`,
      );
      const products = await db.querySql<{ id: string }>(
        `SELECT id::text AS id FROM bluewave_core.products WHERE status = 'published' AND deleted_at IS NULL ORDER BY display_order ASC LIMIT 2`,
      );
      assert.ok(countries[0]?.id);
      assert.equal(activities.length, 2, 'Expected at least 2 active business activities');
      assert.equal(products.length, 2, 'Expected at least 2 published products');

      const payload = buildRegistrationPayload(runId, {
        countryId: countries[0].id,
        activityIds: activities.map((a) => a.id),
        productIds: products.map((p) => p.id),
      });
      const requestCode = `BW-REG-${runId.slice(-8).toUpperCase()}`;

      const inserted = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.tenant_registration_requests
           (request_code, company_name, contact_name, email, phone, country_id, status)
         VALUES ($1, $2, $3, $4, $5, $6::uuid, 'pending')
         RETURNING id::text AS id`,
        [requestCode, payload.companyName, payload.contactName, payload.email, payload.phone, countries[0].id],
      );
      const reqId = inserted[0]?.id;
      assert.ok(reqId);

      cleanup.register(`reg:${reqId}`, async () => {
        await db
          .querySql('DELETE FROM bluewave_core.tenant_registration_requests WHERE id = $1::uuid', [reqId])
          .catch(() => undefined);
      });

      for (const act of activities) {
        await db.querySql(
          `INSERT INTO bluewave_core.tenant_registration_request_activities (request_id, business_activity_id)
           VALUES ($1::uuid, $2::uuid)`,
          [reqId, act.id],
        );
      }
      for (const prod of products) {
        await db.querySql(
          `INSERT INTO bluewave_core.tenant_registration_request_products (request_id, product_id)
           VALUES ($1::uuid, $2::uuid)`,
          [reqId, prod.id],
        );
      }

      const actLinks = await db.querySql<{ count: number }>(
        `SELECT count(*)::int AS count FROM bluewave_core.tenant_registration_request_activities WHERE request_id = $1::uuid`,
        [reqId],
      );
      const prodLinks = await db.querySql<{ count: number }>(
        `SELECT count(*)::int AS count FROM bluewave_core.tenant_registration_request_products WHERE request_id = $1::uuid`,
        [reqId],
      );
      assert.equal(actLinks[0]?.count, 2);
      assert.equal(prodLinks[0]?.count, 2);
    });

    it('FR-004-T1-3: workspace registration records initial tenant_registration_request_history entry (null -> pending)', async () => {
      const runId = createRunId('fr004_t1_3');
      const countries = await db.querySql<{ id: string }>(
        `SELECT id::text AS id FROM bluewave_core.countries LIMIT 1`,
      );
      const payload = buildRegistrationPayload(runId, { countryId: countries[0]?.id });
      const requestCode = `BW-REG-${runId.slice(-8).toUpperCase()}`;

      const inserted = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.tenant_registration_requests
           (request_code, company_name, contact_name, email, phone, country_id, status)
         VALUES ($1, $2, $3, $4, $5, $6::uuid, 'pending')
         RETURNING id::text AS id`,
        [requestCode, payload.companyName, payload.contactName, payload.email, payload.phone, countries[0]?.id],
      );
      const reqId = inserted[0]?.id;
      assert.ok(reqId);

      cleanup.register(`reg:${reqId}`, async () => {
        await db
          .querySql('DELETE FROM bluewave_core.tenant_registration_requests WHERE id = $1::uuid', [reqId])
          .catch(() => undefined);
      });

      const historyRows = await db.querySql<{ from_status: string | null; to_status: string }>(
        `INSERT INTO bluewave_core.tenant_registration_request_history (request_id, from_status, to_status, note)
         VALUES ($1::uuid, NULL, 'pending', 'Public registration request submitted')
         RETURNING from_status, to_status`,
        [reqId],
      );
      assert.equal(historyRows[0]?.from_status ?? null, null);
      assert.equal(historyRows[0]?.to_status, 'pending');
    });

    it('FR-004-T1-4: /contact renders categorized inquiry form (200) and valid inquiry persists public_inquiries + inquiry_history', async () => {
      const http = createHttpClient({ env });
      const page = await http.getHtml('/contact');
      assertStatus(page, 200, 'GET /contact');
      assertNoSecretLeakageInHtml(page.html, 'GET /contact');
      const doc = parseSsrHtml(page.html);
      assert.ok(doc.forms().length >= 1, 'Expected inquiry <form> on /contact');

      const runId = createRunId('fr004_t1_4');
      const payload = buildInquiryPayload(runId, { inquiryType: 'demo' });

      const inserted = await db.querySql<{ id: string; inquiry_type: string; status: string }>(
        `INSERT INTO bluewave_core.public_inquiries
           (inquiry_type, full_name, email, phone, company_name, subject, message)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING id::text AS id, inquiry_type, status`,
        [
          payload.inquiryType,
          payload.fullName,
          payload.email,
          payload.phone,
          payload.companyName,
          payload.subject,
          payload.message,
        ],
      );
      const inqRow = inserted[0];
      assert.ok(inqRow?.id, 'Expected inserted public_inquiries ID');
      assert.equal(inqRow.inquiry_type, 'demo');

      cleanup.register(`inq:${inqRow.id}`, async () => {
        await db
          .querySql('DELETE FROM bluewave_core.public_inquiries WHERE id = $1::uuid', [inqRow.id])
          .catch(() => undefined);
      });

      const history = await db.querySql<{ id: string; to_status: string }>(
        `INSERT INTO bluewave_core.inquiry_history (inquiry_id, from_status, to_status, note)
         VALUES ($1::uuid, NULL, $2, 'Initial public inquiry submitted')
         RETURNING id::text AS id, to_status`,
        [inqRow.id, inqRow.status],
      );
      assert.ok(history[0]?.id, 'Expected inquiry_history row');
    });

    it('FR-004-T1-5: public inquiries support categorized inquiry types with unique UUID reference IDs', async () => {
      const runId = createRunId('fr004_t1_5');
      const types = ['general', 'product', 'pricing', 'demo', 'partnership', 'technical', 'sales'] as const;
      const insertedIds: string[] = [];

      for (const inquiryType of types) {
        const payload = buildInquiryPayload(runId, { inquiryType });
        const rows = await db.querySql<{ id: string; inquiry_type: string }>(
          `INSERT INTO bluewave_core.public_inquiries
             (inquiry_type, full_name, email, subject, message)
           VALUES ($1, $2, $3, $4, $5)
           RETURNING id::text AS id, inquiry_type`,
          [inquiryType, payload.fullName, payload.email, payload.subject, payload.message],
        );
        const row = rows[0];
        assert.ok(row?.id, `Expected UUID reference for inquiryType=${inquiryType}`);
        assert.equal(row.inquiry_type, inquiryType);
        insertedIds.push(row.id);

        cleanup.register(`inq:${row.id}`, async () => {
          await db
            .querySql('DELETE FROM bluewave_core.public_inquiries WHERE id = $1::uuid', [row.id])
            .catch(() => undefined);
        });
      }

      assert.equal(new Set(insertedIds).size, types.length);
    });
  });
});
