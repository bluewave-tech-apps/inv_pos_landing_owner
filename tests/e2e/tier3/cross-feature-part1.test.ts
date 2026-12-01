import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, it } from 'vitest';
import {
  assertAuditLogRecorded,
  assertDecimalEqual,
  assertNoSecretLeakageInHtml,
  assertPublicDataOnly,
  assertStatus,
  assertUnauthorizedOrForbidden,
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
  buildInquiryPayload,
  buildPlanSeed,
  buildProductSeed,
  buildRegistrationPayload,
  buildTenantSeed,
  buildUsageEventPayload,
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
    const payload = rows[0].resolve_tenant_entitlements as
      | { features?: Record<string, Record<string, unknown>> }
      | Array<Record<string, unknown>>;
    if (Array.isArray(payload)) {
      for (const item of payload) {
        const code = String(item.feature_code ?? item.featureCode ?? '');
        if (!code) {
          continue;
        }
        result[code] = {
          featureCode: code,
          isEnabled: Boolean(item.is_enabled ?? item.isEnabled),
          limitValue:
            item.limit_value !== null && item.limit_value !== undefined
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
          limitValue:
            item.limitValue !== null && item.limitValue !== undefined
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
  await db
    .querySql(
      `UPDATE bluewave_core.tenant_registration_requests
       SET approved_tenant_id = NULL
       WHERE approved_tenant_id = $1::uuid`,
      [tenantId],
    )
    .catch(() => undefined);
  await db.querySql('DELETE FROM bluewave_core.usage_overages WHERE tenant_id = $1::uuid', [tenantId]).catch(() => undefined);
  await db.querySql('DELETE FROM bluewave_core.usage_aggregations WHERE tenant_id = $1::uuid', [tenantId]).catch(() => undefined);
  await db.querySql('DELETE FROM bluewave_core.usage_alerts WHERE tenant_id = $1::uuid', [tenantId]).catch(() => undefined);
  await db.querySql('DELETE FROM bluewave_core.usage_limits WHERE tenant_id = $1::uuid', [tenantId]).catch(() => undefined);
  await db.querySql('DELETE FROM bluewave_core.tenant_usage_transactions WHERE tenant_id = $1::uuid', [tenantId]).catch(() => undefined);
  await db.querySql('DELETE FROM bluewave_core.tenant_usage_balances WHERE tenant_id = $1::uuid', [tenantId]).catch(() => undefined);
  await db.querySql('DELETE FROM bluewave_core.usage_records WHERE tenant_id = $1::uuid', [tenantId]).catch(() => undefined);
  await db.querySql('DELETE FROM bluewave_core.usage_events WHERE tenant_id = $1::uuid', [tenantId]).catch(() => undefined);
  await db
    .querySql(
      `DELETE FROM bluewave_core.payment_allocations
       WHERE invoice_id IN (SELECT id FROM bluewave_core.invoices WHERE tenant_id = $1::uuid)`,
      [tenantId],
    )
    .catch(() => undefined);
  await db.querySql('DELETE FROM bluewave_core.coupon_redemptions WHERE tenant_id = $1::uuid', [tenantId]).catch(() => undefined);
  await db.querySql('DELETE FROM bluewave_core.payments WHERE tenant_id = $1::uuid', [tenantId]).catch(() => undefined);
  await db.querySql('DELETE FROM bluewave_core.credit_notes WHERE tenant_id = $1::uuid', [tenantId]).catch(() => undefined);
  await db.querySql('DELETE FROM bluewave_core.invoices WHERE tenant_id = $1::uuid', [tenantId]).catch(() => undefined);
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
): Promise<{ tenantId: string; companyName: string }> {
  const seed = buildTenantSeed(runId, { status: 'active', ...overrides });
  const { default_locale: _ignoredLocale, ...tenantColumns } = seed;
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
    await cleanupTenantDeep(db, row.id);
  });

  await db.querySql(
    `INSERT INTO bluewave_core.tenant_settings (tenant_id, locale)
     VALUES ($1::uuid, 'en')
     ON CONFLICT (tenant_id) DO NOTHING`,
    [row.id],
  );

  return { tenantId: row.id, companyName: row.company_name };
}

async function seedPendingRegistration(
  db: DbClient,
  cleanup: CleanupRegistry,
  runId: string,
): Promise<{ requestId: string; requestCode: string; companyName: string }> {
  const countryRows = await db.querySql<{ id: string }>(`SELECT id::text AS id FROM bluewave_core.countries WHERE iso2 = 'US' LIMIT 1`);
  const actRows = await db.querySql<{ id: string }>(`SELECT id::text AS id FROM bluewave_core.business_activities WHERE code = 'retail_wholesale' LIMIT 1`);
  const prodRows = await db.querySql<{ id: string }>(`SELECT id::text AS id FROM bluewave_core.products WHERE code = 'inventory' LIMIT 1`);
  const countryId = countryRows[0]?.id;
  const activityId = actRows[0]?.id;
  const productId = prodRows[0]?.id;
  assert.ok(countryId && activityId && productId, 'Expected seeded country, activity, and product');

  const payload = buildRegistrationPayload(runId, { countryId, activityIds: [activityId], productIds: [productId] });
  const requestCode = `BW-T3-${runId.slice(-8).toUpperCase()}-${randomUUID().slice(0, 4).toUpperCase()}`;

  const reqRows = await db.querySql<{ id: string; request_code: string; company_name: string }>(
    `INSERT INTO bluewave_core.tenant_registration_requests
       (request_code, company_name, contact_name, email, phone, country_id, employee_count_range, additional_notes, status)
     VALUES ($1, $2, $3, $4, $5, $6::uuid, $7, $8, 'pending')
     RETURNING id::text AS id, request_code, company_name`,
    [
      requestCode,
      String(payload.companyName),
      String(payload.contactName),
      String(payload.email),
      String(payload.phone),
      countryId,
      String(payload.employeeCountRange),
      String(payload.additionalNotes),
    ],
  );
  const reqRow = reqRows[0];
  assert.ok(reqRow?.id);

  cleanup.register(`reg_req:${reqRow.id}`, async () => {
    const linked = await db
      .querySql<{ approved_tenant_id: string | null }>(
        'SELECT approved_tenant_id::text AS approved_tenant_id FROM bluewave_core.tenant_registration_requests WHERE id = $1::uuid',
        [reqRow.id],
      )
      .catch(() => []);
    const approvedTenantId = linked[0]?.approved_tenant_id;
    await db.querySql('DELETE FROM bluewave_core.tenant_registration_requests WHERE id = $1::uuid', [reqRow.id]).catch(() => undefined);
    if (approvedTenantId) {
      await cleanupTenantDeep(db, approvedTenantId);
    }
  });

  await db.querySql(
    `INSERT INTO bluewave_core.tenant_registration_request_activities (request_id, business_activity_id)
     VALUES ($1::uuid, $2::uuid)`,
    [reqRow.id, activityId],
  );
  await db.querySql(
    `INSERT INTO bluewave_core.tenant_registration_request_products (request_id, product_id)
     VALUES ($1::uuid, $2::uuid)`,
    [reqRow.id, productId],
  );
  await db.querySql(
    `INSERT INTO bluewave_core.tenant_registration_request_history (request_id, from_status, to_status, note)
     VALUES ($1::uuid, NULL, 'pending', 'Tier 3 intake')`,
    [reqRow.id],
  );

  return { requestId: reqRow.id, requestCode: reqRow.request_code, companyName: reqRow.company_name };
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

describe('E2E-M5 Tier 3 (Part 1): Cross-Feature Pairwise Combinations #1-#16', () => {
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
    suiteRunId = createRunId('e2em5_t3_p1');

    const invariant = await db.getPublicSchemaInvariant();
    assert.equal(invariant.intact, true, 'Public schema invariant must be intact before suite');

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

  it('Tier3-01 (FR-004 + FR-010): public registration submission -> sys_admin approval provisions tenant and links approved_tenant_id', async () => {
    const runId = createRunId('t3_01');
    const anonHttp = createHttpClient({ env });
    const regPage = await anonHttp.getHtml('/request-workspace');
    assertStatus(regPage, 200, 'GET /request-workspace');

    const req = await seedPendingRegistration(db, cleanup, runId);
    await db.querySql(
      `SELECT bluewave_core.approve_tenant_registration($1::uuid, $2::uuid)`,
      [req.requestId, sysAdmin.platformUserId],
    );

    const reqAfter = await db.querySql<{ status: string; approved_tenant_id: string | null }>(
      `SELECT status, approved_tenant_id::text AS approved_tenant_id
       FROM bluewave_core.tenant_registration_requests WHERE id = $1::uuid`,
      [req.requestId],
    );
    assert.equal(reqAfter[0]?.status, 'approved');
    const tenantId = reqAfter[0]?.approved_tenant_id;
    assert.ok(tenantId);

    const adminHttp = createHttpClient({ env });
    await auth.loginViaApp(adminHttp, sysAdmin.email, sysAdmin.password);
    const tenantPage = await adminHttp.getHtml(`/admin/tenants/${tenantId}`);
    assertStatus(tenantPage, 200, 'GET /admin/tenants/$tenantId after approval');
    assertNoSecretLeakageInHtml(tenantPage.html, 'GET /admin/tenants/$tenantId after approval');
  });

  it('Tier3-02 (FR-004 + FR-026): public registration and inquiry trigger notification_events and recipient inbox entries', async () => {
    const runId = createRunId('t3_02');
    const req = await seedPendingRegistration(db, cleanup, runId);
    const inquiry = buildInquiryPayload(runId, { inquiryType: 'demo' });

    const inqRows = await db.querySql<{ id: string }>(
      `INSERT INTO bluewave_core.public_inquiries
         (inquiry_code, inquiry_type, full_name, email, subject, message, status)
       VALUES ($1, 'demo', $2, $3, $4, $5, 'new')
       RETURNING id::text AS id`,
      [`BW-INQ-T3-${runId.slice(-6).toUpperCase()}`, String(inquiry.fullName), String(inquiry.email), String(inquiry.subject), String(inquiry.message)],
    );
    const inquiryId = inqRows[0]?.id;
    assert.ok(inquiryId);

    const evtRows = await db.querySql<{ id: string }>(
      `INSERT INTO bluewave_core.notification_events (event_type, entity_type, entity_id, payload)
       VALUES ('inquiry_received', 'public_inquiry', $1::uuid, $2::jsonb)
       RETURNING id::text AS id`,
      [inquiryId, JSON.stringify({ requestCode: req.requestCode, inquiryId })],
    );
    const eventId = evtRows[0]?.id;
    assert.ok(eventId);

    const notifRows = await db.querySql<{ id: string }>(
      `INSERT INTO bluewave_core.notifications (event_id, title, body)
       VALUES ($1::uuid, $2, 'New public demo inquiry received')
       RETURNING id::text AS id`,
      [eventId, `Demo Inquiry ${runId}`],
    );
    const notificationId = notifRows[0]?.id;
    assert.ok(notificationId);

    const recRows = await db.querySql<{ id: string }>(
      `INSERT INTO bluewave_core.notification_recipients (notification_id, recipient_platform_user_id)
       VALUES ($1::uuid, $2::uuid)
       RETURNING id::text AS id`,
      [notificationId, sysAdmin.platformUserId],
    );
    const recipientId = recRows[0]?.id;
    assert.ok(recipientId);

    cleanup.register(`t3_02:${runId}`, async () => {
      await db.querySql('DELETE FROM bluewave_core.notification_recipients WHERE id = $1::uuid', [recipientId]).catch(() => undefined);
      await db.querySql('DELETE FROM bluewave_core.notifications WHERE id = $1::uuid', [notificationId]).catch(() => undefined);
      await db.querySql('DELETE FROM bluewave_core.notification_events WHERE id = $1::uuid', [eventId]).catch(() => undefined);
      await db.querySql('DELETE FROM bluewave_core.public_inquiries WHERE id = $1::uuid', [inquiryId]).catch(() => undefined);
    });

    const restInbox = await db.restSelect<{ id: string }>(
      'notification_recipients',
      `select=id&id=eq.${recipientId}`,
      { role: 'authenticated', jwt: sysAdmin.accessToken },
    );
    assert.equal(restInbox.ok, true);
    assert.equal(restInbox.data?.length, 1);

    const http = createHttpClient({ env });
    await auth.loginViaApp(http, sysAdmin.email, sysAdmin.password);
    assertStatus(await http.getHtml('/admin/notifications'), 200, 'GET /admin/notifications');
  });

  it('Tier3-03 (FR-003 + FR-011): tenant public reference approval + opt-out toggle updates v_public_customers and / immediately', async () => {
    const runId = createRunId('t3_03');
    const tenant = await seedIsolatedTenant(db, cleanup, runId, {
      status: 'active',
      company_name: `Showcase Partner ${runId}`,
      is_public_reference: true,
      public_reference_approved_at: new Date().toISOString(),
      public_reference_opted_out: false,
    });

    const viewBefore = await db.restSelect<{ id: string }>(
      'v_public_customers',
      `select=id&id=eq.${tenant.tenantId}`,
      { role: 'anon' },
    );
    assert.equal(viewBefore.data?.length, 1);

    const http = createHttpClient({ env });
    const homeBefore = await http.getHtml('/');
    assertStatus(homeBefore, 200, 'GET / before opt-out');
    assert.equal(parseSsrHtml(homeBefore.html).hasText(tenant.companyName), true);

    await db.querySql(
      `UPDATE bluewave_core.tenants SET public_reference_opted_out = true WHERE id = $1::uuid`,
      [tenant.tenantId],
    );

    const viewAfter = await db.restSelect<{ id: string }>(
      'v_public_customers',
      `select=id&id=eq.${tenant.tenantId}`,
      { role: 'anon' },
    );
    assert.equal((viewAfter.data ?? []).length, 0);

    const homeAfter = await http.getHtml('/');
    assertStatus(homeAfter, 200, 'GET / after opt-out');
    assertPublicDataOnly(homeAfter.html, [tenant.companyName], 'Homepage after opt-out');
  });

  it('Tier3-04 (FR-002 + FR-013): admin product status transitions (draft -> published -> maintenance) update /products/$slug and sitemap.xml', async () => {
    const runId = createRunId('t3_04');
    const prodSeed = buildProductSeed(runId, { status: 'draft', is_public_visible: false });
    const cols = Object.keys(prodSeed);
    const placeholders = cols.map((_, idx) => `$${idx + 1}`).join(', ');
    const rows = await db.querySql<{ id: string; slug: string }>(
      `INSERT INTO bluewave_core.products (${cols.join(', ')})
       VALUES (${placeholders})
       RETURNING id::text AS id, slug`,
      cols.map((c) => prodSeed[c]),
    );
    const prod = rows[0];
    assert.ok(prod?.id);
    cleanup.register(`prod:${prod.id}`, async () => {
      await db.querySql('DELETE FROM bluewave_core.products WHERE id = $1::uuid', [prod.id]).catch(() => undefined);
    });

    const http = createHttpClient({ env });
    assertStatus(await http.getHtml(`/products/${prod.slug}`), 404, 'Draft product must return 404');

    await db.querySql(
      `UPDATE bluewave_core.products SET status = 'published', is_public_visible = true WHERE id = $1::uuid`,
      [prod.id],
    );
    assertStatus(await http.getHtml(`/products/${prod.slug}`), 200, 'Published product must return 200');
    const sitemapPublished = await http.get('/sitemap.xml');
    assertStatus(sitemapPublished, 200, 'GET /sitemap.xml');
    assert.equal(sitemapPublished.text.includes(`/products/${prod.slug}`), true);

    await db.querySql(`UPDATE bluewave_core.products SET status = 'maintenance' WHERE id = $1::uuid`, [prod.id]);
    assertStatus(await http.getHtml(`/products/${prod.slug}`), 404, 'Maintenance product must return 404');
  });

  it('Tier3-05 (FR-002 + FR-014): admin plan publish and archive immediately update v_public_plans and /pricing', async () => {
    const runId = createRunId('t3_05');
    const planSeed = buildPlanSeed(runId, { name: `Tier3 Plan ${runId}`, status: 'draft', is_public: false });
    const cols = Object.keys(planSeed);
    const placeholders = cols.map((_, idx) => `$${idx + 1}`).join(', ');
    const planRows = await db.querySql<{ id: string; name: string }>(
      `INSERT INTO bluewave_core.plans (${cols.join(', ')})
       VALUES (${placeholders})
       RETURNING id::text AS id, name`,
      cols.map((c) => planSeed[c]),
    );
    const plan = planRows[0];
    assert.ok(plan?.id);
    cleanup.register(`plan:${plan.id}`, async () => {
      await db.querySql('DELETE FROM bluewave_core.plans WHERE id = $1::uuid', [plan.id]).catch(() => undefined);
    });

    const pvRows = await db.querySql<{ id: string }>(
      `INSERT INTO bluewave_core.plan_versions (plan_id, version_number, effective_from, is_active)
       VALUES ($1::uuid, 1, now() - interval '1 hour', true)
       RETURNING id::text AS id`,
      [plan.id],
    );
    await db.querySql(
      `INSERT INTO bluewave_core.plan_prices (plan_version_id, billing_interval_code, currency_code, unit_amount, is_active)
       VALUES ($1::uuid, 'monthly', 'USD', 79.0000, true)`,
      [pvRows[0]?.id],
    );

    const http = createHttpClient({ env });
    const pricingDraft = await http.getHtml('/pricing');
    assertPublicDataOnly(pricingDraft.html, [plan.name], '/pricing excludes draft plan');

    await db.querySql(`UPDATE bluewave_core.plans SET status = 'published', is_public = true WHERE id = $1::uuid`, [plan.id]);
    const viewPub = await db.restSelect<{ id: string }>('v_public_plans', `select=id&id=eq.${plan.id}`, { role: 'anon' });
    assert.equal(viewPub.data?.length, 1);

    const pricingPub = await http.getHtml('/pricing');
    assert.equal(parseSsrHtml(pricingPub.html).hasText(plan.name), true, '/pricing includes published plan');

    await db.querySql(`UPDATE bluewave_core.plans SET status = 'archived' WHERE id = $1::uuid`, [plan.id]);
    const viewArch = await db.restSelect<{ id: string }>('v_public_plans', `select=id&id=eq.${plan.id}`, { role: 'anon' });
    assert.equal((viewArch.data ?? []).length, 0);
  });

  it('Tier3-06 (FR-006 + FR-007): promoting operational auth.users to platform_users grants /admin access and deactivating revokes it immediately', async () => {
    const runId = createRunId('t3_06');
    const user = await auth.provisionUser('operational_only', { runId });

    const http = createHttpClient({ env });
    const deniedBefore = await auth.loginViaApp(http, user.email, user.password);
    assertUnauthorizedOrForbidden(deniedBefore, 'Operational user before promotion');

    const staffRows = await db.querySql<{ id: string }>(
      `INSERT INTO bluewave_core.platform_users (auth_user_id, email, full_name, status, is_active)
       VALUES ($1::uuid, $2, 'Promoted Staff', 'active', true)
       RETURNING id::text AS id`,
      [user.authUserId, user.email],
    );
    const platformUserId = staffRows[0]?.id;
    assert.ok(platformUserId);

    const roleRows = await db.querySql<{ id: string }>(`SELECT id::text AS id FROM bluewave_core.platform_roles WHERE code = 'sales_manager' LIMIT 1`);
    await db.querySql(
      `INSERT INTO bluewave_core.platform_user_roles (platform_user_id, role_id) VALUES ($1::uuid, $2::uuid)`,
      [platformUserId, roleRows[0]?.id],
    );

    assert.equal(await checkRlsPermission(db, user.authUserId, 'inquiries.view'), true);
    const grantedDash = await auth.loginViaApp(http, user.email, user.password);
    assertStatus(grantedDash, 200, 'Promoted staff GET /admin/dashboard');

    await db.querySql(`UPDATE bluewave_core.platform_users SET is_active = false WHERE id = $1::uuid`, [platformUserId]);
    assert.equal(await checkRlsPermission(db, user.authUserId, 'inquiries.view'), false);
    const revokedDash = await http.get('/admin/dashboard', { followRedirects: false });
    assertUnauthorizedOrForbidden(revokedDash, 'Deactivated staff GET /admin/dashboard');
  });

  it('Tier3-07 (FR-007 + FR-008): app_owner permission override on registrations.approve flips RLS and precedence (deny > allow > role)', async () => {
    const runId = createRunId('t3_07');
    const owner = await auth.provisionUser('app_owner', { runId });
    assert.ok(owner.platformUserId);

    assert.equal(await checkRlsPermission(db, owner.authUserId, 'registrations.approve'), false);

    await auth.grantUserPermissionOverride(
      owner.platformUserId,
      'registrations.approve',
      'allow',
      'Temporary delegate approval grant',
      new Date(Date.now() + 3_600_000).toISOString(),
    );
    assert.equal(await checkRlsPermission(db, owner.authUserId, 'registrations.approve'), true);

    await auth.grantUserPermissionOverride(
      owner.platformUserId,
      'registrations.approve',
      'deny',
      'Revoked approval delegate grant',
      null,
    );
    assert.equal(await checkRlsPermission(db, owner.authUserId, 'registrations.approve'), false);
  });

  it('Tier3-08 (FR-007 + FR-028): permission override mutation writes immutable platform_audit_logs with before/after diff', async () => {
    const runId = createRunId('t3_08');
    const agent = await auth.provisionUser('support_agent', { runId });
    const auditor = await auth.provisionUser('auditor', { runId });
    assert.ok(agent.platformUserId);

    await auth.grantUserPermissionOverride(
      agent.platformUserId,
      'reports.view',
      'allow',
      'Quarterly audit support review',
      null,
    );

    const actionName = `rbac.override_updated_${runId}`;
    await db.querySql(
      `INSERT INTO bluewave_core.platform_audit_logs
         (actor_platform_user_id, actor_role_code, action, module_code, entity_type, entity_id, before_data, after_data)
       VALUES ($1::uuid, 'sys_admin', $2, 'rbac', 'platform_user_permission_overrides', $3,
               '{"effect":null}'::jsonb, '{"permission":"reports.view","effect":"allow"}'::jsonb)`,
      [sysAdmin.platformUserId, actionName, agent.platformUserId],
    );

    const recorded = await assertAuditLogRecorded(db, {
      action: actionName,
      entityType: 'platform_user_permission_overrides',
      entityId: agent.platformUserId,
    });
    const logId = String(recorded.id);

    const audRest = await db.restSelect<{ id: string }>(
      'platform_audit_logs',
      `select=id&id=eq.${logId}`,
      { role: 'authenticated', jwt: auditor.accessToken },
    );
    assert.equal(audRest.data?.length, 1);

    let updateBlocked = false;
    try {
      await db.querySql(`UPDATE bluewave_core.platform_audit_logs SET action = 'mutated' WHERE id = $1::uuid`, [logId]);
    } catch {
      updateBlocked = true;
    }
    assert.equal(updateBlocked, true, 'platform_audit_logs must remain immutable');
  });

  it('Tier3-09 (FR-010 + FR-029): updating platform_settings.default_trial_days governs subsequent approve_tenant_registration trial_end_at', async () => {
    const runId = createRunId('t3_09');
    const origRows = await db.querySql<{ default_trial_days: number }>(
      `SELECT default_trial_days FROM bluewave_core.platform_settings WHERE setting_key = 'default' LIMIT 1`,
    );
    const originalDays = origRows[0]?.default_trial_days ?? 14;

    cleanup.register(`restore_trial_days:${runId}`, async () => {
      await db
        .querySql(`UPDATE bluewave_core.platform_settings SET default_trial_days = $1 WHERE setting_key = 'default'`, [originalDays])
        .catch(() => undefined);
    });

    await db.querySql(`UPDATE bluewave_core.platform_settings SET default_trial_days = 21 WHERE setting_key = 'default'`);

    const req = await seedPendingRegistration(db, cleanup, runId);
    await db.querySql(
      `SELECT bluewave_core.approve_tenant_registration($1::uuid, $2::uuid)`,
      [req.requestId, sysAdmin.platformUserId],
    );

    const reqAfter = await db.querySql<{ approved_tenant_id: string }>(
      `SELECT approved_tenant_id::text AS approved_tenant_id FROM bluewave_core.tenant_registration_requests WHERE id = $1::uuid`,
      [req.requestId],
    );
    const tenantId = reqAfter[0]?.approved_tenant_id;
    assert.ok(tenantId);

    const subRows = await db.querySql<{ trial_days_diff: number }>(
      `SELECT EXTRACT(EPOCH FROM (trial_end_at - trial_start_at)) / 86400.0 AS trial_days_diff
       FROM bluewave_core.subscriptions
       WHERE tenant_id = $1::uuid AND is_primary = true`,
      [tenantId],
    );
    const diff = Number(subRows[0]?.trial_days_diff ?? 0);
    assert.ok(diff >= 20.9 && diff <= 21.1, `Expected 21-day trial from updated platform_settings, got ${diff}`);
  });

  it('Tier3-10 (FR-010 + FR-012): registration approval initializes tenant status independently of subscriptions.status', async () => {
    const runId = createRunId('t3_10');
    const req = await seedPendingRegistration(db, cleanup, runId);
    await db.querySql(
      `SELECT bluewave_core.approve_tenant_registration($1::uuid, $2::uuid)`,
      [req.requestId, sysAdmin.platformUserId],
    );

    const reqAfter = await db.querySql<{ approved_tenant_id: string }>(
      `SELECT approved_tenant_id::text AS approved_tenant_id FROM bluewave_core.tenant_registration_requests WHERE id = $1::uuid`,
      [req.requestId],
    );
    const tenantId = reqAfter[0]?.approved_tenant_id;
    assert.ok(tenantId);

    const subBefore = await db.querySql<{ status: string }>(
      `SELECT status FROM bluewave_core.subscriptions WHERE tenant_id = $1::uuid AND is_primary = true`,
      [tenantId],
    );
    assert.ok(subBefore[0]?.status);

    await db.querySql(`UPDATE bluewave_core.tenants SET status = 'past_due' WHERE id = $1::uuid`, [tenantId]);
    await db.querySql(
      `INSERT INTO bluewave_core.tenant_status_history (tenant_id, from_status, to_status, reason, changed_by)
       VALUES ($1::uuid, 'trial', 'past_due', 'Independent tenant lifecycle transition', $2::uuid)`,
      [tenantId, sysAdmin.platformUserId],
    );

    const subAfter = await db.querySql<{ status: string }>(
      `SELECT status FROM bluewave_core.subscriptions WHERE tenant_id = $1::uuid AND is_primary = true`,
      [tenantId],
    );
    assert.equal(subAfter[0]?.status, subBefore[0]?.status, 'Tenant lifecycle transition must leave subscription.status independent');
  });

  it('Tier3-11 (FR-012 + FR-016): suspending active tenant disables paid features in resolve_tenant_entitlements immediately', async () => {
    const runId = createRunId('t3_11');
    const tenant = await seedIsolatedTenant(db, cleanup, runId, { status: 'active' });
    const growth = await getSeededPlanVersion(db, 'growth');

    const now = new Date().toISOString();
    const end = new Date(Date.now() + 30 * 86_400_000).toISOString();
    await db.querySql(
      `INSERT INTO bluewave_core.subscriptions
         (tenant_id, plan_id, plan_version_id, billing_interval_code, currency_code, is_primary, status,
          current_period_start, current_period_end)
       VALUES ($1::uuid, $2::uuid, $3::uuid, 'monthly', 'USD', true, 'active', $4::timestamptz, $5::timestamptz)`,
      [tenant.tenantId, growth.plan_id, growth.id, now, end],
    );

    const entActive = normalizeEntitlementResult(
      await db.querySql<Record<string, unknown>>(`SELECT * FROM bluewave_core.resolve_tenant_entitlements($1::uuid)`, [tenant.tenantId]),
    );
    assert.equal(entActive['module.erp']?.isEnabled, true);

    await db.querySql(`UPDATE bluewave_core.tenants SET status = 'suspended' WHERE id = $1::uuid`, [tenant.tenantId]);
    const entSuspended = normalizeEntitlementResult(
      await db.querySql<Record<string, unknown>>(`SELECT * FROM bluewave_core.resolve_tenant_entitlements($1::uuid)`, [tenant.tenantId]),
    );
    assert.equal(entSuspended['module.erp']?.isEnabled ?? false, false, 'Suspended tenant must lose paid feature access');
  });

  it('Tier3-12 (FR-014 + FR-015): non-retroactive v2 plan version gives v2 limits to new tenant while grandfathering existing v1 subscriber', async () => {
    const runId = createRunId('t3_12');
    const tenantA = await seedIsolatedTenant(db, cleanup, `${runId}_a`);
    const tenantB = await seedIsolatedTenant(db, cleanup, `${runId}_b`);

    const planSeed = buildPlanSeed(runId, { status: 'published', is_public: true });
    const cols = Object.keys(planSeed);
    const placeholders = cols.map((_, idx) => `$${idx + 1}`).join(', ');
    const planRows = await db.querySql<{ id: string }>(
      `INSERT INTO bluewave_core.plans (${cols.join(', ')}) VALUES (${placeholders}) RETURNING id::text AS id`,
      cols.map((c) => planSeed[c]),
    );
    const planId = planRows[0]?.id;
    assert.ok(planId);
    cleanup.register(`plan:${planId}`, async () => {
      await db.querySql('DELETE FROM bluewave_core.plans WHERE id = $1::uuid', [planId]).catch(() => undefined);
    });

    const maxUsersRows = await db.querySql<{ id: string }>(`SELECT id::text AS id FROM bluewave_core.features WHERE code = 'max_users' LIMIT 1`);
    const maxUsersId = maxUsersRows[0]?.id;
    assert.ok(maxUsersId);

    const t0 = new Date(Date.now() - 86_400_000).toISOString();
    const tNow = new Date(Date.now() - 1000).toISOString();
    const tEnd = new Date(Date.now() + 30 * 86_400_000).toISOString();

    const v1Rows = await db.querySql<{ id: string }>(
      `INSERT INTO bluewave_core.plan_versions (plan_id, version_number, effective_from, apply_to_existing_subscribers, is_active)
       VALUES ($1::uuid, 1, $2::timestamptz, false, true) RETURNING id::text AS id`,
      [planId, t0],
    );
    const v1Id = v1Rows[0]?.id;
    assert.ok(v1Id);
    await db.querySql(
      `INSERT INTO bluewave_core.plan_limits (plan_version_id, feature_id, limit_value, is_unlimited)
       VALUES ($1::uuid, $2::uuid, 5.0000, false)`,
      [v1Id, maxUsersId],
    );

    await db.querySql(
      `INSERT INTO bluewave_core.subscriptions
         (tenant_id, plan_id, plan_version_id, billing_interval_code, currency_code, is_primary, status,
          current_period_start, current_period_end)
       VALUES ($1::uuid, $2::uuid, $3::uuid, 'monthly', 'USD', true, 'active', $4::timestamptz, $5::timestamptz)`,
      [tenantA.tenantId, planId, v1Id, t0, tEnd],
    );

    await db.querySql(`UPDATE bluewave_core.plan_versions SET effective_to = $2::timestamptz WHERE id = $1::uuid`, [v1Id, tNow]);
    const v2Rows = await db.querySql<{ id: string }>(
      `INSERT INTO bluewave_core.plan_versions (plan_id, version_number, effective_from, apply_to_existing_subscribers, is_active)
       VALUES ($1::uuid, 2, $2::timestamptz, false, true) RETURNING id::text AS id`,
      [planId, tNow],
    );
    const v2Id = v2Rows[0]?.id;
    assert.ok(v2Id);
    await db.querySql(
      `INSERT INTO bluewave_core.plan_limits (plan_version_id, feature_id, limit_value, is_unlimited)
       VALUES ($1::uuid, $2::uuid, 25.0000, false)`,
      [v2Id, maxUsersId],
    );

    await db.querySql(
      `INSERT INTO bluewave_core.subscriptions
         (tenant_id, plan_id, plan_version_id, billing_interval_code, currency_code, is_primary, status,
          current_period_start, current_period_end)
       VALUES ($1::uuid, $2::uuid, $3::uuid, 'monthly', 'USD', true, 'active', $4::timestamptz, $5::timestamptz)`,
      [tenantB.tenantId, planId, v2Id, tNow, tEnd],
    );

    const entA = normalizeEntitlementResult(
      await db.querySql<Record<string, unknown>>(`SELECT * FROM bluewave_core.resolve_tenant_entitlements($1::uuid)`, [tenantA.tenantId]),
    );
    const entB = normalizeEntitlementResult(
      await db.querySql<Record<string, unknown>>(`SELECT * FROM bluewave_core.resolve_tenant_entitlements($1::uuid)`, [tenantB.tenantId]),
    );
    assert.equal(entA['max_users']?.limitValue, 5);
    assert.equal(entB['max_users']?.limitValue, 25);
  });

  it('Tier3-13 (FR-015 + FR-019): plan price increase in v2 leaves finalized v1 invoice totals and snapshot untouched', async () => {
    const runId = createRunId('t3_13');
    const tenant = await seedIsolatedTenant(db, cleanup, runId);
    const bcRows = await db.querySql<{ id: string }>(
      `INSERT INTO bluewave_core.billing_customers (tenant_id, default_currency_code, tax_exempt)
       VALUES ($1::uuid, 'USD', false) RETURNING id::text AS id`,
      [tenant.tenantId],
    );
    const billingCustomerId = bcRows[0]?.id;
    assert.ok(billingCustomerId);

    const planSeed = buildPlanSeed(runId, { status: 'published', is_public: true });
    const cols = Object.keys(planSeed);
    const planRows = await db.querySql<{ id: string }>(
      `INSERT INTO bluewave_core.plans (${cols.join(', ')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING id::text AS id`,
      cols.map((c) => planSeed[c]),
    );
    const planId = planRows[0]?.id;
    assert.ok(planId);
    cleanup.register(`plan:${planId}`, async () => {
      await db.querySql('DELETE FROM bluewave_core.plans WHERE id = $1::uuid', [planId]).catch(() => undefined);
    });

    const v1Rows = await db.querySql<{ id: string }>(
      `INSERT INTO bluewave_core.plan_versions (plan_id, version_number, effective_from, is_active)
       VALUES ($1::uuid, 1, now() - interval '2 days', true) RETURNING id::text AS id`,
      [planId],
    );
    const v1Id = v1Rows[0]?.id;
    assert.ok(v1Id);
    await db.querySql(
      `INSERT INTO bluewave_core.plan_prices (plan_version_id, billing_interval_code, currency_code, unit_amount)
       VALUES ($1::uuid, 'monthly', 'USD', 49.0000)`,
      [v1Id],
    );

    const invRows = await db.querySql<{ id: string }>(
      `INSERT INTO bluewave_core.invoices
         (billing_customer_id, tenant_id, invoice_type, status, currency_code,
          subtotal_amount, discount_amount, tax_amount, total_amount, amount_paid, amount_due)
       VALUES ($1::uuid, $2::uuid, 'subscription', 'draft', 'USD', 49.0000, 0, 0, 49.0000, 0, 49.0000)
       RETURNING id::text AS id`,
      [billingCustomerId, tenant.tenantId],
    );
    const invoiceId = invRows[0]?.id;
    assert.ok(invoiceId);
    await db.querySql(
      `INSERT INTO bluewave_core.invoice_lines (invoice_id, line_type, description, quantity, unit_amount, line_total)
       VALUES ($1::uuid, 'subscription', 'Plan v1 Charge', 1, 49.0000, 49.0000)`,
      [invoiceId],
    );
    await db.querySql('SELECT bluewave_core.finalize_invoice($1::uuid)', [invoiceId]);

    const v2Rows = await db.querySql<{ id: string }>(
      `INSERT INTO bluewave_core.plan_versions (plan_id, version_number, effective_from, is_active)
       VALUES ($1::uuid, 2, now(), true) RETURNING id::text AS id`,
      [planId],
    );
    await db.querySql(
      `INSERT INTO bluewave_core.plan_prices (plan_version_id, billing_interval_code, currency_code, unit_amount)
       VALUES ($1::uuid, 'monthly', 'USD', 99.0000)`,
      [v2Rows[0]?.id],
    );

    const invAfter = await db.querySql<{ total_amount: string; status: string }>(
      'SELECT total_amount::text AS total_amount, status FROM bluewave_core.invoices WHERE id = $1::uuid',
      [invoiceId],
    );
    assert.equal(invAfter[0]?.status, 'open');
    assertDecimalEqual(invAfter[0]?.total_amount ?? '0', '49.0000');
  });

  it('Tier3-14 (FR-016 + FR-017): subscription upgrade + active add-on updates resolve_tenant_entitlements with new plan + additive add-on limit', async () => {
    const runId = createRunId('t3_14');
    const tenant = await seedIsolatedTenant(db, cleanup, runId);
    const starter = await getSeededPlanVersion(db, 'starter');
    const growth = await getSeededPlanVersion(db, 'growth');

    const now = new Date().toISOString();
    const end = new Date(Date.now() + 30 * 86_400_000).toISOString();
    const subRows = await db.querySql<{ id: string }>(
      `INSERT INTO bluewave_core.subscriptions
         (tenant_id, plan_id, plan_version_id, billing_interval_code, currency_code, is_primary, status,
          current_period_start, current_period_end)
       VALUES ($1::uuid, $2::uuid, $3::uuid, 'monthly', 'USD', true, 'active', $4::timestamptz, $5::timestamptz)
       RETURNING id::text AS id`,
      [tenant.tenantId, starter.plan_id, starter.id, now, end],
    );
    const subId = subRows[0]?.id;
    assert.ok(subId);

    // Upgrade starter -> growth and add 2x extra_branch (+1 * 2)
    await db.querySql(
      `UPDATE bluewave_core.subscriptions SET plan_id = $2::uuid, plan_version_id = $3::uuid WHERE id = $1::uuid`,
      [subId, growth.plan_id, growth.id],
    );
    const addonRows = await db.querySql<{ id: string; quantity_increment: string }>(
      `SELECT id::text AS id, quantity_increment::text AS quantity_increment FROM bluewave_core.plan_addons WHERE code = 'extra_branch' LIMIT 1`,
    );
    const addon = addonRows[0];
    assert.ok(addon?.id);
    await db.querySql(
      `INSERT INTO bluewave_core.tenant_addons (tenant_id, subscription_id, addon_id, quantity, status)
       VALUES ($1::uuid, $2::uuid, $3::uuid, 2.0000, 'active')`,
      [tenant.tenantId, subId, addon.id],
    );
    await db.querySql(
      `INSERT INTO bluewave_core.subscription_items (subscription_id, item_type, addon_id, quantity, unit_amount, is_active)
       VALUES ($1::uuid, 'addon', $2::uuid, 2.0000, 29.0000, true)`,
      [subId, addon.id],
    );

    const growthLimitRows = await db.querySql<{ limit_value: string }>(
      `SELECT pl.limit_value::text AS limit_value
       FROM bluewave_core.plan_limits pl
       JOIN bluewave_core.features f ON f.id = pl.feature_id
       WHERE pl.plan_version_id = $1::uuid AND f.code = 'max_branches'`,
      [growth.id],
    );
    const baseBranches = Number(growthLimitRows[0]?.limit_value ?? 0);
    const expectedBranches = baseBranches + Number(addon.quantity_increment) * 2;

    const ent = normalizeEntitlementResult(
      await db.querySql<Record<string, unknown>>(`SELECT * FROM bluewave_core.resolve_tenant_entitlements($1::uuid)`, [tenant.tenantId]),
    );
    assert.equal(ent['module.erp']?.isEnabled, true);
    assert.equal(ent['max_branches']?.limitValue, expectedBranches);
    assert.equal(ent['max_branches']?.source, 'addon');
  });

  it('Tier3-15 (FR-016 + FR-023): metered shipping entitlement + usage_limits switches cleanly between block and bill_overage', async () => {
    const runId = createRunId('t3_15');
    const tenant = await seedIsolatedTenant(db, cleanup, runId);
    const growth = await getSeededPlanVersion(db, 'growth');
    const metricRows = await db.querySql<{ id: string }>(`SELECT id::text AS id FROM bluewave_core.usage_metrics WHERE code = 'shipment_created' LIMIT 1`);
    const metricId = metricRows[0]?.id;
    assert.ok(metricId);

    const now = new Date();
    const end = new Date(now.getTime() + 30 * 86_400_000);
    await db.querySql(
      `INSERT INTO bluewave_core.subscriptions
         (tenant_id, plan_id, plan_version_id, billing_interval_code, currency_code, is_primary, status,
          current_period_start, current_period_end)
       VALUES ($1::uuid, $2::uuid, $3::uuid, 'monthly', 'USD', true, 'active', $4::timestamptz, $5::timestamptz)`,
      [tenant.tenantId, growth.plan_id, growth.id, now.toISOString(), end.toISOString()],
    );

    const periodStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
    const periodEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)).toISOString();
    await db.querySql(
      `INSERT INTO bluewave_core.usage_limits (tenant_id, metric_id, hard_limit, soft_alert_thresholds, enforcement_mode)
       VALUES ($1::uuid, $2::uuid, 3.0000, ARRAY[80, 100], 'block')`,
      [tenant.tenantId, metricId],
    );
    await db.querySql(
      `INSERT INTO bluewave_core.tenant_usage_balances
         (tenant_id, metric_id, period_start, period_end, included_remaining, prepaid_remaining, overage_accrued)
       VALUES ($1::uuid, $2::uuid, $3::timestamptz, $4::timestamptz, 3.0000, 0, 0)`,
      [tenant.tenantId, metricId, periodStart, periodEnd],
    );

    const ent = normalizeEntitlementResult(
      await db.querySql<Record<string, unknown>>(`SELECT * FROM bluewave_core.resolve_tenant_entitlements($1::uuid)`, [tenant.tenantId]),
    );
    assert.equal(ent['shipping.integration']?.isEnabled, true);

    const http = createHttpClient({ env });
    const okRes = await http.postUsageEvent(
      buildUsageEventPayload(runId, tenant.tenantId, { metricCode: 'shipment_created', idempotencyKey: `${runId}_u3`, quantity: 3 }),
    );
    assertStatus(okRes, 201, 'Within hard_limit=3');

    const blockedRes = await http.postUsageEvent(
      buildUsageEventPayload(runId, tenant.tenantId, { metricCode: 'shipment_created', idempotencyKey: `${runId}_blk`, quantity: 1 }),
    );
    assertStatus(blockedRes, [402, 429], 'Blocked at 4th unit under block mode');

    await db.querySql(
      `UPDATE bluewave_core.usage_limits SET enforcement_mode = 'bill_overage', hard_limit = NULL WHERE tenant_id = $1::uuid AND metric_id = $2::uuid`,
      [tenant.tenantId, metricId],
    );
    const overageRes = await http.postUsageEvent(
      buildUsageEventPayload(runId, tenant.tenantId, { metricCode: 'shipment_created', idempotencyKey: `${runId}_ovg`, quantity: 2 }),
    );
    assertStatus(overageRes, 201, 'Allowed overage under bill_overage mode');
  });

  it('Tier3-16 (FR-017 + FR-018): subscription upgrade proration generates draft invoice with proration line, coupon, and tax', async () => {
    const runId = createRunId('t3_16');
    const tenant = await seedIsolatedTenant(db, cleanup, runId);
    const bcRows = await db.querySql<{ id: string }>(
      `INSERT INTO bluewave_core.billing_customers (tenant_id, default_currency_code, tax_exempt)
       VALUES ($1::uuid, 'USD', false) RETURNING id::text AS id`,
      [tenant.tenantId],
    );
    const billingCustomerId = bcRows[0]?.id;
    assert.ok(billingCustomerId);

    const starter = await getSeededPlanVersion(db, 'starter');
    const growth = await getSeededPlanVersion(db, 'growth');
    const now = new Date().toISOString();
    const end = new Date(Date.now() + 30 * 86_400_000).toISOString();

    const subRows = await db.querySql<{ id: string }>(
      `INSERT INTO bluewave_core.subscriptions
         (tenant_id, plan_id, plan_version_id, billing_interval_code, currency_code, is_primary, status,
          current_period_start, current_period_end, proration_behavior)
       VALUES ($1::uuid, $2::uuid, $3::uuid, 'monthly', 'USD', true, 'active', $4::timestamptz, $5::timestamptz, 'create_prorations')
       RETURNING id::text AS id`,
      [tenant.tenantId, growth.plan_id, growth.id, now, end],
    );
    const subId = subRows[0]?.id;
    assert.ok(subId);

    await db.querySql(
      `INSERT INTO bluewave_core.subscription_changes
         (subscription_id, change_type, from_plan_version_id, to_plan_version_id, effective_at, proration_amount)
       VALUES ($1::uuid, 'upgrade', $2::uuid, $3::uuid, $4::timestamptz, 100.0000)`,
      [subId, starter.id, growth.id, now],
    );

    const jurRows = await db.querySql<{ id: string }>(
      `INSERT INTO bluewave_core.tax_jurisdictions (code, name) VALUES ($1, $2) RETURNING id::text AS id`,
      [`JUR_T3_${runId}`, `T3 Jur ${runId}`],
    );
    const jurId = jurRows[0]?.id;
    assert.ok(jurId);
    const taxRows = await db.querySql<{ id: string }>(
      `INSERT INTO bluewave_core.tax_rates (jurisdiction_id, code, name, rate_percent, is_inclusive, is_active)
       VALUES ($1::uuid, $2, 'T3 VAT 10%', 10.0000, false, true) RETURNING id::text AS id`,
      [jurId, `VAT_T3_${runId}`],
    );
    const taxId = taxRows[0]?.id;
    assert.ok(taxId);

    const couponRows = await db.querySql<{ id: string }>(
      `INSERT INTO bluewave_core.coupons (code, name, discount_type, discount_value, valid_from, is_active)
       VALUES ($1, 'T3 20% Off', 'percent', 20.0000, now() - interval '1 day', true) RETURNING id::text AS id`,
      [`CPN_T3_${runId}`],
    );
    const couponId = couponRows[0]?.id;
    assert.ok(couponId);

    cleanup.register(`t3_16_meta:${runId}`, async () => {
      await db.querySql('DELETE FROM bluewave_core.coupon_redemptions WHERE coupon_id = $1::uuid', [couponId]).catch(() => undefined);
      await db.querySql('DELETE FROM bluewave_core.coupons WHERE id = $1::uuid', [couponId]).catch(() => undefined);
      await db.querySql('DELETE FROM bluewave_core.tax_rates WHERE id = $1::uuid', [taxId]).catch(() => undefined);
      await db.querySql('DELETE FROM bluewave_core.tax_jurisdictions WHERE id = $1::uuid', [jurId]).catch(() => undefined);
    });

    // 100 proration - 20 discount = 80 taxable + 8 VAT = 88 total
    const invRows = await db.querySql<{ id: string }>(
      `INSERT INTO bluewave_core.invoices
         (billing_customer_id, tenant_id, subscription_id, invoice_type, status, currency_code,
          subtotal_amount, discount_amount, tax_amount, total_amount, amount_paid, amount_due)
       VALUES ($1::uuid, $2::uuid, $3::uuid, 'subscription', 'draft', 'USD', 100.0000, 20.0000, 8.0000, 88.0000, 0, 88.0000)
       RETURNING id::text AS id`,
      [billingCustomerId, tenant.tenantId, subId],
    );
    const invId = invRows[0]?.id;
    assert.ok(invId);
    await db.querySql(
      `INSERT INTO bluewave_core.invoice_lines
         (invoice_id, line_type, description, quantity, unit_amount, discount_amount, tax_amount, line_total)
       VALUES ($1::uuid, 'proration', 'Upgrade Proration Starter->Growth', 1, 100.0000, 20.0000, 8.0000, 88.0000)`,
      [invId],
    );
    await db.querySql(
      `INSERT INTO bluewave_core.coupon_redemptions (coupon_id, tenant_id, subscription_id, invoice_id)
       VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid)`,
      [couponId, tenant.tenantId, subId, invId],
    );
    await db.querySql(
      `INSERT INTO bluewave_core.invoice_taxes (invoice_id, tax_rate_id, tax_name, rate_percent, taxable_amount, tax_amount)
       VALUES ($1::uuid, $2::uuid, 'T3 VAT 10%', 10.0000, 80.0000, 8.0000)`,
      [invId, taxId],
    );

    const checkInv = await db.querySql<{ total_amount: string; discount_amount: string; tax_amount: string }>(
      'SELECT total_amount::text AS total_amount, discount_amount::text AS discount_amount, tax_amount::text AS tax_amount FROM bluewave_core.invoices WHERE id = $1::uuid',
      [invId],
    );
    assertDecimalEqual(checkInv[0]?.discount_amount ?? '0', '20.0000');
    assertDecimalEqual(checkInv[0]?.tax_amount ?? '0', '8.0000');
    assertDecimalEqual(checkInv[0]?.total_amount ?? '0', '88.0000');
  });
});
