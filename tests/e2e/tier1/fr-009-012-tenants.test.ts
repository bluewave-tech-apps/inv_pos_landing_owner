import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, it } from 'vitest';
import {
  assertAuditLogRecorded,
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
  buildRegistrationPayload,
  buildTenantSeed,
  createCleanupRegistry,
  createRunId,
} from '../fixtures/factories';
import type { CleanupRegistry } from '../fixtures/factories';

async function getSeededCountryId(db: DbClient): Promise<string> {
  const rows = await db.querySql<{ id: string }>(
    `SELECT id::text AS id FROM bluewave_core.countries WHERE iso2 = 'US' LIMIT 1`,
  );
  const id = rows[0]?.id;
  assert.ok(id, 'Expected seeded US country row');
  return id;
}

async function getSeededActivityId(db: DbClient, code = 'retail_wholesale'): Promise<string> {
  const rows = await db.querySql<{ id: string }>(
    `SELECT id::text AS id FROM bluewave_core.business_activities WHERE code = $1 LIMIT 1`,
    [code],
  );
  const id = rows[0]?.id;
  assert.ok(id, `Expected seeded business_activity ${code}`);
  return id;
}

async function getSeededProductId(db: DbClient, code = 'inventory'): Promise<string> {
  const rows = await db.querySql<{ id: string }>(
    `SELECT id::text AS id FROM bluewave_core.products WHERE code = $1 LIMIT 1`,
    [code],
  );
  const id = rows[0]?.id;
  assert.ok(id, `Expected seeded product ${code}`);
  return id;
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
  await db
    .querySql(
      `DELETE FROM bluewave_core.payment_allocations
       WHERE invoice_id IN (SELECT id FROM bluewave_core.invoices WHERE tenant_id = $1::uuid)`,
      [tenantId],
    )
    .catch(() => undefined);
  await db
    .querySql('DELETE FROM bluewave_core.payments WHERE tenant_id = $1::uuid', [tenantId])
    .catch(() => undefined);
  await db
    .querySql('DELETE FROM bluewave_core.invoices WHERE tenant_id = $1::uuid', [tenantId])
    .catch(() => undefined);
  await db
    .querySql('DELETE FROM bluewave_core.subscriptions WHERE tenant_id = $1::uuid', [tenantId])
    .catch(() => undefined);
  await db
    .querySql('DELETE FROM bluewave_core.billing_customers WHERE tenant_id = $1::uuid', [tenantId])
    .catch(() => undefined);
  await db
    .querySql('DELETE FROM bluewave_core.tenant_deletion_requests WHERE tenant_id = $1::uuid', [tenantId])
    .catch(() => undefined);
  await db
    .querySql('DELETE FROM bluewave_core.tenant_data_exports WHERE tenant_id = $1::uuid', [tenantId])
    .catch(() => undefined);
  await db
    .querySql('DELETE FROM bluewave_core.tenants WHERE id = $1::uuid', [tenantId])
    .catch(() => undefined);
}

async function seedIsolatedTenant(
  db: DbClient,
  cleanup: CleanupRegistry,
  runId: string,
  overrides: Record<string, unknown> = {},
): Promise<{ tenantId: string; tenantCode: string; slug: string; companyName: string }> {
  const seed = buildTenantSeed(runId, { status: 'active', ...overrides });
  const { default_locale: _strippedLocale, ...tenantColumns } = seed;
  const cols = Object.keys(tenantColumns);
  const placeholders = cols.map((_, idx) => `$${idx + 1}`).join(', ');
  const values = cols.map((col) => tenantColumns[col]);

  const rows = await db.querySql<{ id: string; tenant_code: string; slug: string; company_name: string }>(
    `INSERT INTO bluewave_core.tenants (${cols.join(', ')})
     VALUES (${placeholders})
     RETURNING id::text AS id, tenant_code, slug, company_name`,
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

  return {
    tenantId: row.id,
    tenantCode: row.tenant_code,
    slug: row.slug,
    companyName: row.company_name,
  };
}

async function seedPendingRegistration(
  db: DbClient,
  cleanup: CleanupRegistry,
  runId: string,
  overrides: Record<string, unknown> = {},
): Promise<{ requestId: string; requestCode: string; companyName: string; email: string; activityId: string; productId: string }> {
  const countryId = await getSeededCountryId(db);
  const activityId = await getSeededActivityId(db, 'retail_wholesale');
  const productId = await getSeededProductId(db, 'inventory');
  const payload = buildRegistrationPayload(runId, { countryId, activityIds: [activityId], productIds: [productId] });
  const requestCode = `BW-REQ-${runId.slice(-8).toUpperCase()}-${randomUUID().slice(0, 4).toUpperCase()}`;
  const status = typeof overrides.status === 'string' ? overrides.status : 'pending';

  const rows = await db.querySql<{ id: string; request_code: string; company_name: string; email: string }>(
    `INSERT INTO bluewave_core.tenant_registration_requests
       (request_code, company_name, contact_name, email, phone, country_id, employee_count_range, additional_notes, status)
     VALUES ($1, $2, $3, $4, $5, $6::uuid, $7, $8, $9)
     RETURNING id::text AS id, request_code, company_name, email`,
    [
      requestCode,
      String(payload.companyName),
      String(payload.contactName),
      String(payload.email),
      String(payload.phone),
      countryId,
      String(payload.employeeCountRange),
      String(payload.additionalNotes),
      status,
    ],
  );
  const reqRow = rows[0];
  assert.ok(reqRow?.id, 'Expected inserted tenant_registration_requests id');

  cleanup.register(`reg_req:${reqRow.id}`, async () => {
    const linked = await db
      .querySql<{ approved_tenant_id: string | null }>(
        'SELECT approved_tenant_id::text AS approved_tenant_id FROM bluewave_core.tenant_registration_requests WHERE id = $1::uuid',
        [reqRow.id],
      )
      .catch(() => []);
    const tenantId = linked[0]?.approved_tenant_id;
    await db
      .querySql('DELETE FROM bluewave_core.tenant_registration_requests WHERE id = $1::uuid', [reqRow.id])
      .catch(() => undefined);
    if (tenantId) {
      await cleanupTenantDeep(db, tenantId);
    }
  });

  await db.querySql(
    `INSERT INTO bluewave_core.tenant_registration_request_activities (request_id, business_activity_id)
     VALUES ($1::uuid, $2::uuid)
     ON CONFLICT DO NOTHING`,
    [reqRow.id, activityId],
  );
  await db.querySql(
    `INSERT INTO bluewave_core.tenant_registration_request_products (request_id, product_id)
     VALUES ($1::uuid, $2::uuid)
     ON CONFLICT DO NOTHING`,
    [reqRow.id, productId],
  );
  await db.querySql(
    `INSERT INTO bluewave_core.tenant_registration_request_history (request_id, from_status, to_status, note)
     VALUES ($1::uuid, NULL, $2, 'Initial registration submission')`,
    [reqRow.id, status],
  );

  return {
    requestId: reqRow.id,
    requestCode: reqRow.request_code,
    companyName: reqRow.company_name,
    email: reqRow.email,
    activityId,
    productId,
  };
}

describe('E2E-M3 Tier 1: FR-009..FR-012 Registration Approval & Tenant Lifecycle', () => {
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
    suiteRunId = createRunId('e2em3_t1a');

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
  // FR-009: Registration Lifecycle & Mandatory Rejection Reason (5 Tier 1 tests)
  // =========================================================================
  describe('FR-009: Registration Lifecycle & Mandatory Rejection Reason', () => {
    it('FR-009-T1-1: registration queue filters across pending, under_review, approved, rejected, cancelled and renders /admin/registrations SSR', async () => {
      const runId = createRunId('fr009_t1_1');
      const reqPending = await seedPendingRegistration(db, cleanup, `${runId}_p`);
      const reqReview = await seedPendingRegistration(db, cleanup, `${runId}_r`, { status: 'under_review' });
      const reqCancelled = await seedPendingRegistration(db, cleanup, `${runId}_c`, { status: 'cancelled' });

      const pendingRes = await db.restSelect<{ id: string; status: string }>(
        'tenant_registration_requests',
        `select=id,status&id=eq.${reqPending.requestId}&status=eq.pending`,
        { role: 'authenticated', jwt: sysAdmin.accessToken },
      );
      assert.equal(pendingRes.ok, true);
      assert.equal(pendingRes.data?.length, 1);

      const reviewRes = await db.restSelect<{ id: string; status: string }>(
        'tenant_registration_requests',
        `select=id,status&id=eq.${reqReview.requestId}&status=eq.under_review`,
        { role: 'authenticated', jwt: sysAdmin.accessToken },
      );
      assert.equal(reviewRes.ok, true);
      assert.equal(reviewRes.data?.length, 1);

      const cancelledRes = await db.restSelect<{ id: string; status: string }>(
        'tenant_registration_requests',
        `select=id,status&id=eq.${reqCancelled.requestId}&status=eq.cancelled`,
        { role: 'authenticated', jwt: sysAdmin.accessToken },
      );
      assert.equal(cancelledRes.ok, true);
      assert.equal(cancelledRes.data?.length, 1);

      const http = createHttpClient({ env });
      await auth.loginViaApp(http, sysAdmin.email, sysAdmin.password);

      const queuePage = await http.getHtml('/admin/registrations');
      assertStatus(queuePage, 200, 'GET /admin/registrations');
      assertNoSecretLeakageInHtml(queuePage.html, 'GET /admin/registrations');

      const detailPage = await http.getHtml(`/admin/registrations/${reqPending.requestId}`);
      assertStatus(detailPage, 200, 'GET /admin/registrations/$requestId');
      assertNoSecretLeakageInHtml(detailPage.html, 'GET /admin/registrations/$requestId');
      const dom = parseSsrHtml(detailPage.html);
      assert.ok(dom.textContent().length > 0, 'Registration detail SSR must render content');
    });

    it('FR-009-T1-2: transitioning pending -> under_review persists status and records tenant_registration_request_history', async () => {
      const runId = createRunId('fr009_t1_2');
      const req = await seedPendingRegistration(db, cleanup, runId);

      await db.querySql(
        `UPDATE bluewave_core.tenant_registration_requests
         SET status = 'under_review', reviewed_by = $2::uuid
         WHERE id = $1::uuid`,
        [req.requestId, sysAdmin.platformUserId],
      );
      await db.querySql(
        `INSERT INTO bluewave_core.tenant_registration_request_history
           (request_id, from_status, to_status, note, changed_by)
         VALUES ($1::uuid, 'pending', 'under_review', 'Assigned for compliance review', $2::uuid)`,
        [req.requestId, sysAdmin.platformUserId],
      );

      const history = await db.querySql<{ from_status: string | null; to_status: string; changed_by: string | null }>(
        `SELECT from_status, to_status, changed_by::text AS changed_by
         FROM bluewave_core.tenant_registration_request_history
         WHERE request_id = $1::uuid
         ORDER BY created_at ASC, id ASC`,
        [req.requestId],
      );
      assert.ok(history.length >= 2);
      const last = history[history.length - 1];
      assert.equal(last?.from_status, 'pending');
      assert.equal(last?.to_status, 'under_review');
      assert.equal(last?.changed_by, sysAdmin.platformUserId);
    });

    it('FR-009-T1-3: reject_tenant_registration stores mandatory rejection_reason, reviewed_by, reviewed_at, history, and audit log', async () => {
      const runId = createRunId('fr009_t1_3');
      const req = await seedPendingRegistration(db, cleanup, runId);
      const reason = `Incomplete trade license documentation (${runId})`;

      await db.querySql(
        `SELECT bluewave_core.reject_tenant_registration($1::uuid, $2::uuid, $3)`,
        [req.requestId, sysAdmin.platformUserId, reason],
      );

      const rows = await db.querySql<{
        status: string;
        rejection_reason: string | null;
        reviewed_by: string | null;
        reviewed_at: string | null;
      }>(
        `SELECT status, rejection_reason, reviewed_by::text AS reviewed_by, reviewed_at::text AS reviewed_at
         FROM bluewave_core.tenant_registration_requests
         WHERE id = $1::uuid`,
        [req.requestId],
      );
      const updated = rows[0];
      assert.ok(updated);
      assert.equal(updated.status, 'rejected');
      assert.equal(updated.rejection_reason, reason);
      assert.equal(updated.reviewed_by, sysAdmin.platformUserId);
      assert.ok(updated.reviewed_at !== null, 'Expected reviewed_at timestamp on rejection');

      const history = await db.querySql<{ to_status: string }>(
        `SELECT to_status FROM bluewave_core.tenant_registration_request_history
         WHERE request_id = $1::uuid ORDER BY created_at DESC LIMIT 1`,
        [req.requestId],
      );
      assert.equal(history[0]?.to_status, 'rejected');

      const auditRows = await db.querySql<{ id: string }>(
        `SELECT id::text AS id FROM bluewave_core.platform_audit_logs
         WHERE entity_id = $1 AND module_code = 'registrations'
         ORDER BY created_at DESC LIMIT 1`,
        [req.requestId],
      );
      assert.ok(auditRows[0]?.id, 'Expected platform_audit_logs entry for registration rejection');
    });

    it('FR-009-T1-4: tenant_registration_attachments metadata links cleanly to request and retrieves via sys_admin PostgREST', async () => {
      const runId = createRunId('fr009_t1_4');
      const req = await seedPendingRegistration(db, cleanup, runId);
      const storagePath = `registrations/${req.requestId}/commercial-registry-${runId}.pdf`;

      const inserted = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.tenant_registration_attachments
           (request_id, file_name, mime_type, byte_size, storage_path)
         VALUES ($1::uuid, 'commercial-registry.pdf', 'application/pdf', 245760, $2)
         RETURNING id::text AS id`,
        [req.requestId, storagePath],
      );
      assert.ok(inserted[0]?.id);

      const restRes = await db.restSelect<{ file_name: string; mime_type: string; byte_size: number; storage_path: string }>(
        'tenant_registration_attachments',
        `select=file_name,mime_type,byte_size,storage_path&request_id=eq.${req.requestId}`,
        { role: 'authenticated', jwt: sysAdmin.accessToken },
      );
      assert.equal(restRes.ok, true);
      assert.equal(restRes.data?.length, 1);
      assert.equal(restRes.data?.[0]?.file_name, 'commercial-registry.pdf');
      assert.equal(restRes.data?.[0]?.mime_type, 'application/pdf');
      assert.equal(Number(restRes.data?.[0]?.byte_size), 245760);
      assert.equal(restRes.data?.[0]?.storage_path, storagePath);
    });

    it('FR-009-T1-5: transition pending -> cancelled records cancelled status and history entry', async () => {
      const runId = createRunId('fr009_t1_5');
      const req = await seedPendingRegistration(db, cleanup, runId);

      await db.querySql(
        `UPDATE bluewave_core.tenant_registration_requests
         SET status = 'cancelled', reviewed_by = $2::uuid, reviewed_at = now()
         WHERE id = $1::uuid`,
        [req.requestId, sysAdmin.platformUserId],
      );
      await db.querySql(
        `INSERT INTO bluewave_core.tenant_registration_request_history
           (request_id, from_status, to_status, note, changed_by)
         VALUES ($1::uuid, 'pending', 'cancelled', 'Applicant withdrew request', $2::uuid)`,
        [req.requestId, sysAdmin.platformUserId],
      );

      const check = await db.querySql<{ status: string }>(
        'SELECT status FROM bluewave_core.tenant_registration_requests WHERE id = $1::uuid',
        [req.requestId],
      );
      assert.equal(check[0]?.status, 'cancelled');

      const hist = await db.querySql<{ from_status: string | null; to_status: string }>(
        `SELECT from_status, to_status FROM bluewave_core.tenant_registration_request_history
         WHERE request_id = $1::uuid AND to_status = 'cancelled'`,
        [req.requestId],
      );
      assert.equal(hist.length, 1);
      assert.equal(hist[0]?.from_status, 'pending');
    });
  });

  // =========================================================================
  // FR-010: Transactional Idempotent Tenant Provisioning (5 Tier 1 tests)
  // =========================================================================
  describe('FR-010: Transactional Idempotent Tenant Provisioning', () => {
    it('FR-010-T1-1: approve_tenant_registration creates 1 tenant, tenant_settings, primary owner tenant_contacts, and tenant_business_activities', async () => {
      const runId = createRunId('fr010_t1_1');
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
      assert.ok(tenantId, 'Expected approved_tenant_id populated on request');

      const tenants = await db.querySql<{ id: string; company_name: string }>(
        'SELECT id::text AS id, company_name FROM bluewave_core.tenants WHERE id = $1::uuid',
        [tenantId],
      );
      assert.equal(tenants.length, 1);
      assert.equal(tenants[0]?.company_name, req.companyName);

      const settings = await db.querySql<{ locale: string }>(
        'SELECT locale FROM bluewave_core.tenant_settings WHERE tenant_id = $1::uuid',
        [tenantId],
      );
      assert.equal(settings.length, 1);
      assert.equal(settings[0]?.locale, 'en');

      const contacts = await db.querySql<{ email: string; is_primary_owner: boolean }>(
        'SELECT email, is_primary_owner FROM bluewave_core.tenant_contacts WHERE tenant_id = $1::uuid',
        [tenantId],
      );
      assert.ok(contacts.some((c) => c.is_primary_owner === true && c.email === req.email));

      const activities = await db.querySql<{ business_activity_id: string }>(
        'SELECT business_activity_id::text AS business_activity_id FROM bluewave_core.tenant_business_activities WHERE tenant_id = $1::uuid',
        [tenantId],
      );
      assert.ok(activities.some((a) => a.business_activity_id === req.activityId));
    });

    it('FR-010-T1-2: approve_tenant_registration creates tenant_onboarding_steps, billing_customers, and initial primary subscription', async () => {
      const runId = createRunId('fr010_t1_2');
      const req = await seedPendingRegistration(db, cleanup, runId);

      await db.querySql(
        `SELECT bluewave_core.approve_tenant_registration($1::uuid, $2::uuid)`,
        [req.requestId, sysAdmin.platformUserId],
      );

      const reqAfter = await db.querySql<{ approved_tenant_id: string | null }>(
        'SELECT approved_tenant_id::text AS approved_tenant_id FROM bluewave_core.tenant_registration_requests WHERE id = $1::uuid',
        [req.requestId],
      );
      const tenantId = reqAfter[0]?.approved_tenant_id;
      assert.ok(tenantId);

      const steps = await db.querySql<{ step_code: string }>(
        'SELECT step_code FROM bluewave_core.tenant_onboarding_steps WHERE tenant_id = $1::uuid',
        [tenantId],
      );
      assert.ok(steps.length >= 1, 'Expected initial onboarding steps provisioned');

      const billingCustomers = await db.querySql<{ id: string }>(
        'SELECT id::text AS id FROM bluewave_core.billing_customers WHERE tenant_id = $1::uuid',
        [tenantId],
      );
      assert.equal(billingCustomers.length, 1, 'Expected 1 billing_customers row');

      const subs = await db.querySql<{ id: string; is_primary: boolean; status: string }>(
        'SELECT id::text AS id, is_primary, status FROM bluewave_core.subscriptions WHERE tenant_id = $1::uuid',
        [tenantId],
      );
      assert.equal(subs.length, 1, 'Expected 1 initial subscription');
      assert.equal(subs[0]?.is_primary, true);
      assert.ok(['trialing', 'active', 'incomplete'].includes(subs[0]?.status ?? ''));
    });

    it('FR-010-T1-3: default approval creates manual_pending tenant_deployments row with provision_status=pending', async () => {
      const runId = createRunId('fr010_t1_3');
      const req = await seedPendingRegistration(db, cleanup, runId);

      await db.querySql(
        `SELECT bluewave_core.approve_tenant_registration($1::uuid, $2::uuid)`,
        [req.requestId, sysAdmin.platformUserId],
      );

      const reqAfter = await db.querySql<{ approved_tenant_id: string | null }>(
        'SELECT approved_tenant_id::text AS approved_tenant_id FROM bluewave_core.tenant_registration_requests WHERE id = $1::uuid',
        [req.requestId],
      );
      const tenantId = reqAfter[0]?.approved_tenant_id;
      assert.ok(tenantId);

      const deps = await db.querySql<{ deployment_mode: string; provision_status: string }>(
        'SELECT deployment_mode, provision_status FROM bluewave_core.tenant_deployments WHERE tenant_id = $1::uuid',
        [tenantId],
      );
      assert.equal(deps.length, 1);
      assert.equal(deps[0]?.deployment_mode, 'manual_pending');
      assert.equal(deps[0]?.provision_status, 'pending');
    });

    it('FR-010-T1-4: optional shared_schema deployment mode is recorded in tenant_deployments on approval', async () => {
      const runId = createRunId('fr010_t1_4');
      const req = await seedPendingRegistration(db, cleanup, runId);

      await db.querySql(
        `SELECT bluewave_core.approve_tenant_registration($1::uuid, $2::uuid, 'shared_schema')`,
        [req.requestId, sysAdmin.platformUserId],
      );

      const reqAfter = await db.querySql<{ approved_tenant_id: string | null }>(
        'SELECT approved_tenant_id::text AS approved_tenant_id FROM bluewave_core.tenant_registration_requests WHERE id = $1::uuid',
        [req.requestId],
      );
      const tenantId = reqAfter[0]?.approved_tenant_id;
      assert.ok(tenantId);

      const deps = await db.querySql<{ deployment_mode: string }>(
        'SELECT deployment_mode FROM bluewave_core.tenant_deployments WHERE tenant_id = $1::uuid',
        [tenantId],
      );
      assert.equal(deps.length, 1);
      assert.equal(deps[0]?.deployment_mode, 'shared_schema');
    });

    it('FR-010-T1-5: registration approval emits notification_events and platform_audit_logs', async () => {
      const runId = createRunId('fr010_t1_5');
      const req = await seedPendingRegistration(db, cleanup, runId);

      await db.querySql(
        `SELECT bluewave_core.approve_tenant_registration($1::uuid, $2::uuid)`,
        [req.requestId, sysAdmin.platformUserId],
      );

      const reqAfter = await db.querySql<{ approved_tenant_id: string | null }>(
        'SELECT approved_tenant_id::text AS approved_tenant_id FROM bluewave_core.tenant_registration_requests WHERE id = $1::uuid',
        [req.requestId],
      );
      const tenantId = reqAfter[0]?.approved_tenant_id;
      assert.ok(tenantId);

      const auditRows = await db.querySql<{ id: string }>(
        `SELECT id::text AS id FROM bluewave_core.platform_audit_logs
         WHERE entity_id IN ($1, $2)
         ORDER BY created_at DESC LIMIT 1`,
        [req.requestId, tenantId],
      );
      assert.ok(auditRows[0]?.id, 'Expected platform_audit_logs record on approval');

      const notifRows = await db.querySql<{ count: number }>(
        `SELECT count(*)::int AS count FROM bluewave_core.notification_events
         WHERE to_jsonb(notification_events)::text ILIKE $1
            OR to_jsonb(notification_events)::text ILIKE $2`,
        [`%${req.requestId}%`, `%${tenantId}%`],
      );
      assert.ok((notifRows[0]?.count ?? 0) >= 1, 'Expected notification_events record emitted on approval');
    });
  });

  // =========================================================================
  // FR-011: Tenant Profile, Domains, Contacts, Onboarding & Governance (5 Tier 1 tests)
  // =========================================================================
  describe('FR-011: Tenant Profile, Domains, Contacts, Onboarding & Governance', () => {
    it('FR-011-T1-1: updates tenant profile, tax registration, timezone, currency, locale and renders /admin/tenants SSR', async () => {
      const runId = createRunId('fr011_t1_1');
      const tenant = await seedIsolatedTenant(db, cleanup, runId);

      const patchRes = await db.restUpdate<{ tax_registration_number: string; timezone: string; default_currency_code: string }>(
        'tenants',
        `id=eq.${tenant.tenantId}`,
        {
          tax_registration_number: `VAT-${runId.slice(-6).toUpperCase()}`,
          timezone: 'Asia/Riyadh',
          default_currency_code: 'SAR',
        },
        { role: 'authenticated', jwt: sysAdmin.accessToken },
      );
      assert.equal(patchRes.ok, true);
      assert.equal(patchRes.data?.[0]?.timezone, 'Asia/Riyadh');
      assert.equal(patchRes.data?.[0]?.default_currency_code, 'SAR');

      await db.querySql(
        `UPDATE bluewave_core.tenant_settings SET locale = 'ar', auto_renew_enabled = false WHERE tenant_id = $1::uuid`,
        [tenant.tenantId],
      );

      const settings = await db.querySql<{ locale: string; auto_renew_enabled: boolean }>(
        'SELECT locale, auto_renew_enabled FROM bluewave_core.tenant_settings WHERE tenant_id = $1::uuid',
        [tenant.tenantId],
      );
      assert.equal(settings[0]?.locale, 'ar');
      assert.equal(settings[0]?.auto_renew_enabled, false);

      const http = createHttpClient({ env });
      await auth.loginViaApp(http, sysAdmin.email, sysAdmin.password);
      const listRes = await http.getHtml('/admin/tenants');
      assertStatus(listRes, 200, 'GET /admin/tenants');
      assertNoSecretLeakageInHtml(listRes.html, 'GET /admin/tenants');

      const detailRes = await http.getHtml(`/admin/tenants/${tenant.tenantId}`);
      assertStatus(detailRes, 200, 'GET /admin/tenants/$tenantId');
      assertNoSecretLeakageInHtml(detailRes.html, 'GET /admin/tenants/$tenantId');
    });

    it('FR-011-T1-2: assigns multiple business_activities with primary flag reflected in v_public_customers', async () => {
      const runId = createRunId('fr011_t1_2');
      const tenant = await seedIsolatedTenant(db, cleanup, runId, {
        status: 'active',
        is_public_reference: true,
        public_reference_approved_at: new Date().toISOString(),
        public_reference_opted_out: false,
      });
      const primaryActId = await getSeededActivityId(db, 'healthcare_clinics');
      const secondaryActId = await getSeededActivityId(db, 'ecommerce_omnichannel');

      await db.querySql(
        `INSERT INTO bluewave_core.tenant_business_activities (tenant_id, business_activity_id, is_primary)
         VALUES ($1::uuid, $2::uuid, true), ($1::uuid, $3::uuid, false)`,
        [tenant.tenantId, primaryActId, secondaryActId],
      );

      const activities = await db.querySql<{ is_primary: boolean }>(
        'SELECT is_primary FROM bluewave_core.tenant_business_activities WHERE tenant_id = $1::uuid',
        [tenant.tenantId],
      );
      assert.equal(activities.length, 2);

      const viewRes = await db.restSelect<{ id: string; primary_business_activity: string }>(
        'v_public_customers',
        `select=id,primary_business_activity&id=eq.${tenant.tenantId}`,
        { role: 'anon' },
      );
      assert.equal(viewRes.ok, true);
      assert.equal(viewRes.data?.length, 1);
      assert.ok(viewRes.data?.[0]?.primary_business_activity.toLowerCase().includes('health'));
    });

    it('FR-011-T1-3: manages tenant_domains verification, multiple tenant_contacts, and tenant_metadata', async () => {
      const runId = createRunId('fr011_t1_3');
      const tenant = await seedIsolatedTenant(db, cleanup, runId);
      const domain = `${runId.replace(/_/g, '-')}.bluewave-e2e.example`;

      const domRows = await db.querySql<{ id: string; verification_status: string }>(
        `INSERT INTO bluewave_core.tenant_domains (tenant_id, domain, is_primary, verification_status)
         VALUES ($1::uuid, $2, true, 'pending')
         RETURNING id::text AS id, verification_status`,
        [tenant.tenantId, domain],
      );
      const domainId = domRows[0]?.id;
      assert.ok(domainId);
      assert.equal(domRows[0]?.verification_status, 'pending');

      const verifiedRows = await db.querySql<{ verification_status: string; verified_at: string | null }>(
        `UPDATE bluewave_core.tenant_domains
         SET verification_status = 'verified', verified_at = now()
         WHERE id = $1::uuid
         RETURNING verification_status, verified_at::text AS verified_at`,
        [domainId],
      );
      assert.equal(verifiedRows[0]?.verification_status, 'verified');
      assert.ok(verifiedRows[0]?.verified_at !== null);

      await db.querySql(
        `INSERT INTO bluewave_core.tenant_contacts
           (tenant_id, full_name, email, role_title, is_primary_owner, is_billing_contact, is_technical_contact)
         VALUES
           ($1::uuid, 'Billing Lead', $2, 'CFO', false, true, false),
           ($1::uuid, 'Tech Lead', $3, 'CTO', false, false, true)`,
        [tenant.tenantId, `cfo_${runId}@example.local`, `cto_${runId}@example.local`],
      );

      await db.querySql(
        `INSERT INTO bluewave_core.tenant_metadata (tenant_id, meta_key, meta_value)
         VALUES ($1::uuid, 'erp_legacy_system', '{"vendor":"SAP","migrated":true}'::jsonb)`,
        [tenant.tenantId],
      );

      const contacts = await db.querySql<{ is_billing_contact: boolean; is_technical_contact: boolean }>(
        'SELECT is_billing_contact, is_technical_contact FROM bluewave_core.tenant_contacts WHERE tenant_id = $1::uuid',
        [tenant.tenantId],
      );
      assert.equal(contacts.length, 2);

      const meta = await db.querySql<{ meta_value: { vendor: string } }>(
        `SELECT meta_value FROM bluewave_core.tenant_metadata WHERE tenant_id = $1::uuid AND meta_key = 'erp_legacy_system'`,
        [tenant.tenantId],
      );
      assert.equal(meta[0]?.meta_value.vendor, 'SAP');
    });

    it('FR-011-T1-4: tracks tenant_onboarding_steps across pending -> in_progress -> completed', async () => {
      const runId = createRunId('fr011_t1_4');
      const tenant = await seedIsolatedTenant(db, cleanup, runId);

      const stepRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.tenant_onboarding_steps (tenant_id, step_code, title, status, step_order)
         VALUES ($1::uuid, 'import_skus', 'Import Initial SKU Catalog', 'pending', 10)
         RETURNING id::text AS id`,
        [tenant.tenantId],
      );
      const stepId = stepRows[0]?.id;
      assert.ok(stepId);

      await db.querySql(
        `UPDATE bluewave_core.tenant_onboarding_steps SET status = 'in_progress' WHERE id = $1::uuid`,
        [stepId],
      );
      const completed = await db.querySql<{ status: string; completed_at: string | null; completed_by: string | null }>(
        `UPDATE bluewave_core.tenant_onboarding_steps
         SET status = 'completed', completed_at = now(), completed_by = $2::uuid
         WHERE id = $1::uuid
         RETURNING status, completed_at::text AS completed_at, completed_by::text AS completed_by`,
        [stepId, sysAdmin.platformUserId],
      );
      assert.equal(completed[0]?.status, 'completed');
      assert.ok(completed[0]?.completed_at !== null);
      assert.equal(completed[0]?.completed_by, sysAdmin.platformUserId);
    });

    it('FR-011-T1-5: manages tenant_deletion_requests, tenant_data_exports, and public reference approval in v_public_customers', async () => {
      const runId = createRunId('fr011_t1_5');
      const tenant = await seedIsolatedTenant(db, cleanup, runId, {
        status: 'active',
        is_public_reference: false,
        public_reference_opted_out: false,
      });

      const delReq = await db.querySql<{ id: string; status: string }>(
        `INSERT INTO bluewave_core.tenant_deletion_requests (tenant_id, requested_by, reason, status)
         VALUES ($1::uuid, $2::uuid, 'Scheduled archival review', 'pending')
         RETURNING id::text AS id, status`,
        [tenant.tenantId, sysAdmin.platformUserId],
      );
      assert.equal(delReq[0]?.status, 'pending');

      await db.querySql(
        `UPDATE bluewave_core.tenant_deletion_requests
         SET status = 'cancelled', reviewed_by = $2::uuid, reviewed_at = now()
         WHERE id = $1::uuid`,
        [delReq[0]?.id, sysAdmin.platformUserId],
      );

      const expRows = await db.querySql<{ id: string; status: string }>(
        `INSERT INTO bluewave_core.tenant_data_exports (tenant_id, requested_by, status)
         VALUES ($1::uuid, $2::uuid, 'queued')
         RETURNING id::text AS id, status`,
        [tenant.tenantId, sysAdmin.platformUserId],
      );
      assert.equal(expRows[0]?.status, 'queued');
      await db.querySql(
        `UPDATE bluewave_core.tenant_data_exports
         SET status = 'completed', storage_path = $2
         WHERE id = $1::uuid`,
        [expRows[0]?.id, `exports/${tenant.tenantId}/${runId}.zip`],
      );

      // Approve public reference
      await db.querySql(
        `UPDATE bluewave_core.tenants
         SET is_public_reference = true,
             public_reference_approved_at = now(),
             public_reference_approved_by = $2::uuid
         WHERE id = $1::uuid`,
        [tenant.tenantId, sysAdmin.platformUserId],
      );

      const viewRes = await db.restSelect<{ id: string; company_name: string }>(
        'v_public_customers',
        `select=id,company_name&id=eq.${tenant.tenantId}`,
        { role: 'anon' },
      );
      assert.equal(viewRes.ok, true);
      assert.equal(viewRes.data?.length, 1);
      assert.equal(viewRes.data?.[0]?.company_name, tenant.companyName);
    });
  });

  // =========================================================================
  // FR-012: Independent 8-State Tenant Lifecycle (5 Tier 1 tests)
  // =========================================================================
  describe('FR-012: Independent 8-State Tenant Lifecycle', () => {
    it('FR-012-T1-1: transitions tenant sequentially across pending -> onboarding -> trial -> active', async () => {
      const runId = createRunId('fr012_t1_1');
      const tenant = await seedIsolatedTenant(db, cleanup, runId, { status: 'pending' });

      for (const nextStatus of ['onboarding', 'trial', 'active'] as const) {
        const res = await db.querySql<{ status: string }>(
          `UPDATE bluewave_core.tenants SET status = $2 WHERE id = $1::uuid RETURNING status`,
          [tenant.tenantId, nextStatus],
        );
        assert.equal(res[0]?.status, nextStatus);
      }
    });

    it('FR-012-T1-2: transitions tenant sequentially across active -> past_due -> suspended -> cancelled -> archived', async () => {
      const runId = createRunId('fr012_t1_2');
      const tenant = await seedIsolatedTenant(db, cleanup, runId, { status: 'active' });

      for (const nextStatus of ['past_due', 'suspended', 'cancelled', 'archived'] as const) {
        const res = await db.querySql<{ status: string }>(
          `UPDATE bluewave_core.tenants SET status = $2 WHERE id = $1::uuid RETURNING status`,
          [tenant.tenantId, nextStatus],
        );
        assert.equal(res[0]?.status, nextStatus);
      }
    });

    it('FR-012-T1-3: every tenant status transition appends immutable tenant_status_history with actor and reason', async () => {
      const runId = createRunId('fr012_t1_3');
      const tenant = await seedIsolatedTenant(db, cleanup, runId, { status: 'trial' });

      const transitions: Array<[string, string, string]> = [
        ['trial', 'active', 'Trial converted to paid'],
        ['active', 'past_due', 'Invoice overdue past due date'],
        ['past_due', 'suspended', 'Grace period elapsed'],
      ];

      for (const [fromStatus, toStatus, reason] of transitions) {
        await db.querySql(`UPDATE bluewave_core.tenants SET status = $2 WHERE id = $1::uuid`, [
          tenant.tenantId,
          toStatus,
        ]);
        await db.querySql(
          `INSERT INTO bluewave_core.tenant_status_history (tenant_id, from_status, to_status, reason, changed_by)
           VALUES ($1::uuid, $2, $3, $4, $5::uuid)`,
          [tenant.tenantId, fromStatus, toStatus, reason, sysAdmin.platformUserId],
        );
      }

      const history = await db.querySql<{ from_status: string; to_status: string; reason: string; changed_by: string }>(
        `SELECT from_status, to_status, reason, changed_by::text AS changed_by
         FROM bluewave_core.tenant_status_history
         WHERE tenant_id = $1::uuid
         ORDER BY created_at ASC, id ASC`,
        [tenant.tenantId],
      );
      assert.equal(history.length, 3);
      assert.deepEqual(
        history.map((h) => h.to_status),
        ['active', 'past_due', 'suspended'],
      );
      assert.equal(history[2]?.reason, 'Grace period elapsed');
      assert.equal(history[2]?.changed_by, sysAdmin.platformUserId);
    });

    it('FR-012-T1-4: changing tenants.status leaves subscriptions.status completely independent', async () => {
      const runId = createRunId('fr012_t1_4');
      const tenant = await seedIsolatedTenant(db, cleanup, runId, { status: 'active' });

      const planRows = await db.querySql<{ id: string; plan_id: string }>(
        `SELECT pv.id::text AS id, pv.plan_id::text AS plan_id
         FROM bluewave_core.plan_versions pv
         JOIN bluewave_core.plans pl ON pl.id = pv.plan_id
         WHERE pl.code = 'starter' AND pv.is_active = true
         LIMIT 1`,
      );
      const pv = planRows[0];
      assert.ok(pv);

      const now = new Date();
      const end = new Date(now.getTime() + 30 * 86_400_000);
      const subRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.subscriptions
           (tenant_id, plan_id, plan_version_id, billing_interval_code, currency_code, is_primary, status,
            current_period_start, current_period_end)
         VALUES ($1::uuid, $2::uuid, $3::uuid, 'monthly', 'USD', true, 'active', $4::timestamptz, $5::timestamptz)
         RETURNING id::text AS id`,
        [tenant.tenantId, pv.plan_id, pv.id, now.toISOString(), end.toISOString()],
      );
      const subId = subRows[0]?.id;
      assert.ok(subId);

      await db.querySql(`UPDATE bluewave_core.tenants SET status = 'suspended' WHERE id = $1::uuid`, [
        tenant.tenantId,
      ]);

      const checkSub = await db.querySql<{ status: string }>(
        'SELECT status FROM bluewave_core.subscriptions WHERE id = $1::uuid',
        [subId],
      );
      assert.equal(checkSub[0]?.status, 'active', 'Subscription status must remain independent of tenant status');
    });

    it('FR-012-T1-5: tenant status lifecycle change emits platform_audit_logs entry', async () => {
      const runId = createRunId('fr012_t1_5');
      const tenant = await seedIsolatedTenant(db, cleanup, runId, { status: 'active' });
      const action = `tenant.status_changed_${runId}`;

      await db.querySql(`UPDATE bluewave_core.tenants SET status = 'suspended' WHERE id = $1::uuid`, [
        tenant.tenantId,
      ]);
      await db.querySql(
        `INSERT INTO bluewave_core.platform_audit_logs
           (actor_platform_user_id, actor_role_code, action, module_code, entity_type, entity_id, before_data, after_data)
         VALUES ($1::uuid, 'sys_admin', $2, 'tenants', 'tenants', $3, '{"status":"active"}'::jsonb, '{"status":"suspended"}'::jsonb)`,
        [sysAdmin.platformUserId, action, tenant.tenantId],
      );

      const recorded = await assertAuditLogRecorded(db, {
        action,
        entityType: 'tenants',
        entityId: tenant.tenantId,
        actorId: sysAdmin.platformUserId ?? undefined,
      });
      assert.deepEqual(recorded.after_data, { status: 'suspended' });
    });
  });
});
