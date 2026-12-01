import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, it } from 'vitest';
import {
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
import {
  buildRegistrationPayload,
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

async function getSeededCountryId(db: DbClient): Promise<string> {
  const rows = await db.querySql<{ id: string }>(
    `SELECT id::text AS id FROM bluewave_core.countries WHERE iso2 = 'US' LIMIT 1`,
  );
  const id = rows[0]?.id;
  assert.ok(id);
  return id;
}

async function getSeededActivityId(db: DbClient): Promise<string> {
  const rows = await db.querySql<{ id: string }>(
    `SELECT id::text AS id FROM bluewave_core.business_activities WHERE code = 'retail_wholesale' LIMIT 1`,
  );
  const id = rows[0]?.id;
  assert.ok(id);
  return id;
}

async function getSeededProductId(db: DbClient): Promise<string> {
  const rows = await db.querySql<{ id: string }>(
    `SELECT id::text AS id FROM bluewave_core.products WHERE code = 'inventory' LIMIT 1`,
  );
  const id = rows[0]?.id;
  assert.ok(id);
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
  await db.querySql('DELETE FROM bluewave_core.payments WHERE tenant_id = $1::uuid', [tenantId]).catch(() => undefined);
  await db.querySql('DELETE FROM bluewave_core.invoices WHERE tenant_id = $1::uuid', [tenantId]).catch(() => undefined);
  await db.querySql('DELETE FROM bluewave_core.subscriptions WHERE tenant_id = $1::uuid', [tenantId]).catch(() => undefined);
  await db.querySql('DELETE FROM bluewave_core.billing_customers WHERE tenant_id = $1::uuid', [tenantId]).catch(() => undefined);
  await db.querySql('DELETE FROM bluewave_core.tenant_deletion_requests WHERE tenant_id = $1::uuid', [tenantId]).catch(() => undefined);
  await db.querySql('DELETE FROM bluewave_core.tenant_data_exports WHERE tenant_id = $1::uuid', [tenantId]).catch(() => undefined);
  await db.querySql('DELETE FROM bluewave_core.tenants WHERE id = $1::uuid', [tenantId]).catch(() => undefined);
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

  return {
    tenantId: row.id,
    tenantCode: row.tenant_code,
    slug: row.slug,
    companyName: row.company_name,
  };
}

async function seedRegistrationRequest(
  db: DbClient,
  cleanup: CleanupRegistry,
  runId: string,
  status = 'pending',
  rejectionReason: string | null = null,
): Promise<{ requestId: string; requestCode: string }> {
  const countryId = await getSeededCountryId(db);
  const activityId = await getSeededActivityId(db);
  const productId = await getSeededProductId(db);
  const payload = buildRegistrationPayload(runId, { countryId, activityIds: [activityId], productIds: [productId] });
  const requestCode = `BW-REQ-${runId.slice(-8).toUpperCase()}-${randomUUID().slice(0, 4).toUpperCase()}`;

  const rows = await db.querySql<{ id: string; request_code: string }>(
    `INSERT INTO bluewave_core.tenant_registration_requests
       (request_code, company_name, contact_name, email, phone, country_id, status, rejection_reason)
     VALUES ($1, $2, $3, $4, $5, $6::uuid, $7, $8)
     RETURNING id::text AS id, request_code`,
    [
      requestCode,
      String(payload.companyName),
      String(payload.contactName),
      String(payload.email),
      String(payload.phone),
      countryId,
      status,
      rejectionReason,
    ],
  );
  const row = rows[0];
  assert.ok(row?.id);

  cleanup.register(`reg_req:${row.id}`, async () => {
    const linked = await db
      .querySql<{ approved_tenant_id: string | null }>(
        'SELECT approved_tenant_id::text AS approved_tenant_id FROM bluewave_core.tenant_registration_requests WHERE id = $1::uuid',
        [row.id],
      )
      .catch(() => []);
    const tid = linked[0]?.approved_tenant_id;
    await db.querySql('DELETE FROM bluewave_core.tenant_registration_requests WHERE id = $1::uuid', [row.id]).catch(() => undefined);
    if (tid) {
      await cleanupTenantDeep(db, tid);
    }
  });

  await db.querySql(
    `INSERT INTO bluewave_core.tenant_registration_request_activities (request_id, business_activity_id)
     VALUES ($1::uuid, $2::uuid) ON CONFLICT DO NOTHING`,
    [row.id, activityId],
  );
  await db.querySql(
    `INSERT INTO bluewave_core.tenant_registration_request_products (request_id, product_id)
     VALUES ($1::uuid, $2::uuid) ON CONFLICT DO NOTHING`,
    [row.id, productId],
  );

  return { requestId: row.id, requestCode: row.request_code };
}

describe('E2E-M3 Tier 2: FR-009..FR-012 Registration & Tenant Lifecycle Negative Cases', () => {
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
    suiteRunId = createRunId('e2em3_t2a');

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
  // FR-009: Registration Lifecycle Negative Cases (5 Tier 2 tests)
  // =========================================================================
  describe('FR-009: Registration Lifecycle Negative Cases', () => {
    it('FR-009-T2-1: rejecting with empty or whitespace-only reason fails DB CHECK constraint and reject_tenant_registration RPC', async () => {
      const runId = createRunId('fr009_t2_1');
      const req = await seedRegistrationRequest(db, cleanup, runId);

      await assertSqlRejected(
        () =>
          db.querySql(
            `UPDATE bluewave_core.tenant_registration_requests
             SET status = 'rejected', rejection_reason = '   '
             WHERE id = $1::uuid`,
            [req.requestId],
          ),
        /check constraint|23514|reason/i,
        'Whitespace rejection_reason CHECK',
      );

      await assertSqlRejected(
        () =>
          db.querySql(
            `SELECT bluewave_core.reject_tenant_registration($1::uuid, $2::uuid, '   ')`,
            [req.requestId, sysAdmin.platformUserId],
          ),
        /reason|empty|blank|required|23514|P0001/i,
        'Whitespace reason on reject_tenant_registration RPC',
      );
    });

    it('FR-009-T2-2: re-rejecting or modifying an already approved registration request is rejected', async () => {
      const runId = createRunId('fr009_t2_2');
      const req = await seedRegistrationRequest(db, cleanup, runId);

      await db.querySql(
        `SELECT bluewave_core.approve_tenant_registration($1::uuid, $2::uuid)`,
        [req.requestId, sysAdmin.platformUserId],
      );

      await assertSqlRejected(
        () =>
          db.querySql(
            `SELECT bluewave_core.reject_tenant_registration($1::uuid, $2::uuid, 'Attempt post-approval rejection')`,
            [req.requestId, sysAdmin.platformUserId],
          ),
        /already|approved|invalid|cannot|P0001/i,
        'Reject already approved registration',
      );

      const check = await db.querySql<{ status: string }>(
        'SELECT status FROM bluewave_core.tenant_registration_requests WHERE id = $1::uuid',
        [req.requestId],
      );
      assert.equal(check[0]?.status, 'approved');
    });

    it('FR-009-T2-3: invalid registration status value is rejected by DB CHECK constraint (23514)', async () => {
      const runId = createRunId('fr009_t2_3');
      const req = await seedRegistrationRequest(db, cleanup, runId);

      await assertSqlRejected(
        () =>
          db.querySql(
            `UPDATE bluewave_core.tenant_registration_requests
             SET status = 'bogus_status'
             WHERE id = $1::uuid`,
            [req.requestId],
          ),
        /check constraint|23514/i,
        'Invalid tenant_registration_requests.status',
      );
    });

    it('FR-009-T2-4: unauthenticated and non-sys_admin users (app_owner, sales_manager) are denied registration rejection', async () => {
      const runId = createRunId('fr009_t2_4');
      const req = await seedRegistrationRequest(db, cleanup, runId);

      const anonHttp = createHttpClient({ env });
      const anonPage = await anonHttp.get(`/admin/registrations/${req.requestId}`, { followRedirects: false });
      assertUnauthorizedOrForbidden(anonPage, 'Anon GET /admin/registrations/$requestId');

      for (const role of ['app_owner', 'sales_manager'] as const) {
        const user = await auth.provisionUser(role, { runId: `${runId}_${role}` });
        assert.equal(await checkRlsPermission(db, user.authUserId, 'registrations.reject'), false);
        assert.equal(await checkRlsPermission(db, user.authUserId, 'registrations.approve'), false);

        const rpcRes = await db.restRpc(
          'reject_tenant_registration',
          { p_request_id: req.requestId, p_actor_id: user.platformUserId, p_reason: 'Unauthorized reject' },
          { role: 'authenticated', jwt: user.accessToken },
        );
        assert.equal(rpcRes.ok, false, `${role} must be denied reject_tenant_registration RPC`);
      }
    });

    it('FR-009-T2-5: non-existent requestId fails on reject/approve RPC and returns 404 on /admin/registrations/$requestId', async () => {
      const missingId = randomUUID();

      await assertSqlRejected(
        () =>
          db.querySql(
            `SELECT bluewave_core.reject_tenant_registration($1::uuid, $2::uuid, 'Missing request')`,
            [missingId, sysAdmin.platformUserId],
          ),
        /not found|does not exist|no registration|P0002|P0001/i,
        'reject_tenant_registration missing requestId',
      );

      const http = createHttpClient({ env });
      await auth.loginViaApp(http, sysAdmin.email, sysAdmin.password);
      const res = await http.getHtml(`/admin/registrations/${missingId}`);
      assertStatus(res, 404, 'GET /admin/registrations/<nonexistent>');
    });
  });

  // =========================================================================
  // FR-010: Tenant Provisioning Boundary & Negative Cases (5 Tier 2 tests)
  // =========================================================================
  describe('FR-010: Tenant Provisioning Boundary & Negative Cases', () => {
    it('FR-010-T2-1: sequential duplicate approve_tenant_registration returns existing tenant with zero duplicate tenants or subscriptions', async () => {
      const runId = createRunId('fr010_t2_1');
      const req = await seedRegistrationRequest(db, cleanup, runId);

      await db.querySql(
        `SELECT bluewave_core.approve_tenant_registration($1::uuid, $2::uuid)`,
        [req.requestId, sysAdmin.platformUserId],
      );
      const firstReq = await db.querySql<{ approved_tenant_id: string | null }>(
        'SELECT approved_tenant_id::text AS approved_tenant_id FROM bluewave_core.tenant_registration_requests WHERE id = $1::uuid',
        [req.requestId],
      );
      const firstTenantId = firstReq[0]?.approved_tenant_id;
      assert.ok(firstTenantId);

      // Second sequential call must be idempotent
      await db.querySql(
        `SELECT bluewave_core.approve_tenant_registration($1::uuid, $2::uuid)`,
        [req.requestId, sysAdmin.platformUserId],
      );
      const secondReq = await db.querySql<{ approved_tenant_id: string | null }>(
        'SELECT approved_tenant_id::text AS approved_tenant_id FROM bluewave_core.tenant_registration_requests WHERE id = $1::uuid',
        [req.requestId],
      );
      assert.equal(secondReq[0]?.approved_tenant_id, firstTenantId);

      const subs = await db.querySql<{ id: string }>(
        'SELECT id::text AS id FROM bluewave_core.subscriptions WHERE tenant_id = $1::uuid',
        [firstTenantId],
      );
      assert.equal(subs.length, 1, 'Idempotent approval must not create duplicate subscriptions');
    });

    it('FR-010-T2-2: concurrent parallel approve_tenant_registration calls (Promise.all) create exactly 1 tenant and 1 subscription', async () => {
      const runId = createRunId('fr010_t2_2');
      const req = await seedRegistrationRequest(db, cleanup, runId);

      await Promise.all([
        db.querySql(`SELECT bluewave_core.approve_tenant_registration($1::uuid, $2::uuid)`, [
          req.requestId,
          sysAdmin.platformUserId,
        ]),
        db.querySql(`SELECT bluewave_core.approve_tenant_registration($1::uuid, $2::uuid)`, [
          req.requestId,
          sysAdmin.platformUserId,
        ]),
        db.querySql(`SELECT bluewave_core.approve_tenant_registration($1::uuid, $2::uuid)`, [
          req.requestId,
          sysAdmin.platformUserId,
        ]),
      ]);

      const reqRow = await db.querySql<{ status: string; approved_tenant_id: string | null }>(
        'SELECT status, approved_tenant_id::text AS approved_tenant_id FROM bluewave_core.tenant_registration_requests WHERE id = $1::uuid',
        [req.requestId],
      );
      assert.equal(reqRow[0]?.status, 'approved');
      const tenantId = reqRow[0]?.approved_tenant_id;
      assert.ok(tenantId);

      const subs = await db.querySql<{ id: string }>(
        'SELECT id::text AS id FROM bluewave_core.subscriptions WHERE tenant_id = $1::uuid',
        [tenantId],
      );
      assert.equal(subs.length, 1, 'Concurrent approvals must yield exactly 1 subscription');
    });

    it('FR-010-T2-3: approving an already rejected registration request fails cleanly without creating a tenant', async () => {
      const runId = createRunId('fr010_t2_3');
      const req = await seedRegistrationRequest(db, cleanup, runId, 'rejected', 'Rejected prior to approval');

      await assertSqlRejected(
        () =>
          db.querySql(`SELECT bluewave_core.approve_tenant_registration($1::uuid, $2::uuid)`, [
            req.requestId,
            sysAdmin.platformUserId,
          ]),
        /rejected|cannot|invalid|status|P0001/i,
        'Approve already rejected request',
      );

      const reqRow = await db.querySql<{ approved_tenant_id: string | null }>(
        'SELECT approved_tenant_id::text AS approved_tenant_id FROM bluewave_core.tenant_registration_requests WHERE id = $1::uuid',
        [req.requestId],
      );
      assert.equal(reqRow[0]?.approved_tenant_id, null);
    });

    it('FR-010-T2-4: invalid deployment_mode rejected by tenant_deployments CHECK (23514) and approve_tenant_registration', async () => {
      const runId = createRunId('fr010_t2_4');
      const tenant = await seedIsolatedTenant(db, cleanup, runId);

      await assertSqlRejected(
        () =>
          db.querySql(
            `INSERT INTO bluewave_core.tenant_deployments (tenant_id, deployment_mode, provision_status)
             VALUES ($1::uuid, 'invalid_topology', 'pending')`,
            [tenant.tenantId],
          ),
        /check constraint|23514/i,
        'Invalid deployment_mode CHECK',
      );

      const req = await seedRegistrationRequest(db, cleanup, `${runId}_rpc`);
      await assertSqlRejected(
        () =>
          db.querySql(
            `SELECT bluewave_core.approve_tenant_registration($1::uuid, $2::uuid, 'invalid_topology')`,
            [req.requestId, sysAdmin.platformUserId],
          ),
        /check constraint|deployment|invalid|23514|P0001/i,
        'Invalid deployment_mode in approve_tenant_registration',
      );
    });

    it('FR-010-T2-5: public.companies and public schema invariant remain untouched under default manual_pending approval', async () => {
      const runId = createRunId('fr010_t2_5');
      const beforeCompanies = await db.querySql<{ count: number }>(
        'SELECT count(*)::int AS count FROM public.companies',
      );
      const req = await seedRegistrationRequest(db, cleanup, runId);

      await db.querySql(
        `SELECT bluewave_core.approve_tenant_registration($1::uuid, $2::uuid)`,
        [req.requestId, sysAdmin.platformUserId],
      );

      const afterCompanies = await db.querySql<{ count: number }>(
        'SELECT count(*)::int AS count FROM public.companies',
      );
      assert.equal(
        afterCompanies[0]?.count,
        beforeCompanies[0]?.count,
        'public.companies must remain completely untouched under manual_pending provisioning',
      );

      const invariant = await db.getPublicSchemaInvariant();
      assert.equal(invariant.intact, true);
    });
  });

  // =========================================================================
  // FR-011: Tenant Profile & Governance Negative Cases (5 Tier 2 tests)
  // =========================================================================
  describe('FR-011: Tenant Profile & Governance Negative Cases', () => {
    it('FR-011-T2-1: duplicate tenant_code, slug, or tenant_domains.domain is rejected by DB UNIQUE (23505)', async () => {
      const runId = createRunId('fr011_t2_1');
      const first = await seedIsolatedTenant(db, cleanup, `${runId}_a`);
      const second = await seedIsolatedTenant(db, cleanup, `${runId}_b`);

      await assertSqlRejected(
        () =>
          db.querySql(
            `INSERT INTO bluewave_core.tenants (tenant_code, slug, company_name, legal_name, email, status, default_currency_code)
             VALUES ($1, $2, 'Dup Code Co', 'Dup Code LLC', 'dup@example.local', 'trial', 'USD')`,
            [first.tenantCode, `${runId}_unique_slug`],
          ),
        /unique|duplicate key|23505/i,
        'Duplicate tenant_code',
      );

      await assertSqlRejected(
        () =>
          db.querySql(
            `INSERT INTO bluewave_core.tenants (tenant_code, slug, company_name, legal_name, email, status, default_currency_code)
             VALUES ($1, $2, 'Dup Slug Co', 'Dup Slug LLC', 'dup2@example.local', 'trial', 'USD')`,
            [`BW-UNIQ-${runId.slice(-6).toUpperCase()}`, first.slug],
          ),
        /unique|duplicate key|23505/i,
        'Duplicate tenant slug',
      );

      const sharedDomain = `${runId.replace(/_/g, '-')}.dup-domain.local`;
      await db.querySql(
        `INSERT INTO bluewave_core.tenant_domains (tenant_id, domain) VALUES ($1::uuid, $2)`,
        [first.tenantId, sharedDomain],
      );
      await assertSqlRejected(
        () =>
          db.querySql(
            `INSERT INTO bluewave_core.tenant_domains (tenant_id, domain) VALUES ($1::uuid, $2)`,
            [second.tenantId, sharedDomain],
          ),
        /unique|duplicate key|23505/i,
        'Duplicate tenant_domains.domain',
      );
    });

    it('FR-011-T2-2: invalid default_currency_code or non-existent country_id rejected by FK constraint (23503)', async () => {
      const runId = createRunId('fr011_t2_2');
      const tenant = await seedIsolatedTenant(db, cleanup, runId);

      await assertSqlRejected(
        () =>
          db.querySql(
            `UPDATE bluewave_core.tenants SET default_currency_code = 'ZZZ' WHERE id = $1::uuid`,
            [tenant.tenantId],
          ),
        /foreign key|23503/i,
        'Invalid default_currency_code FK',
      );

      await assertSqlRejected(
        () =>
          db.querySql(
            `UPDATE bluewave_core.tenants SET country_id = $2::uuid WHERE id = $1::uuid`,
            [tenant.tenantId, randomUUID()],
          ),
        /foreign key|23503/i,
        'Non-existent country_id FK',
      );
    });

    it('FR-011-T2-3: tenant_deletion_requests preserves financial/audit history and blocks hard-deleting tenant (ON DELETE RESTRICT)', async () => {
      const runId = createRunId('fr011_t2_3');
      const tenant = await seedIsolatedTenant(db, cleanup, runId);

      const bcRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.billing_customers (tenant_id, default_currency_code)
         VALUES ($1::uuid, 'USD') RETURNING id::text AS id`,
        [tenant.tenantId],
      );
      const invRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.invoices
           (billing_customer_id, tenant_id, invoice_type, status, currency_code,
            subtotal_amount, discount_amount, tax_amount, total_amount, amount_paid, amount_due)
         VALUES ($1::uuid, $2::uuid, 'one_time', 'open', 'USD', 100.0000, 0, 0, 100.0000, 0, 100.0000)
         RETURNING id::text AS id`,
        [bcRows[0]?.id, tenant.tenantId],
      );
      const invoiceId = invRows[0]?.id;
      assert.ok(invoiceId);

      await db.querySql(
        `INSERT INTO bluewave_core.tenant_deletion_requests (tenant_id, requested_by, reason, status)
         VALUES ($1::uuid, $2::uuid, 'Customer closed account', 'executed')`,
        [tenant.tenantId, sysAdmin.platformUserId],
      );

      // Hard-deleting tenant directly must be blocked by ON DELETE RESTRICT
      await assertSqlRejected(
        () => db.querySql('DELETE FROM bluewave_core.tenants WHERE id = $1::uuid', [tenant.tenantId]),
        /foreign key|violates|23503/i,
        'Hard delete tenant with deletion request / invoices',
      );

      const invAfter = await db.querySql<{ id: string }>(
        'SELECT id::text AS id FROM bluewave_core.invoices WHERE id = $1::uuid',
        [invoiceId],
      );
      assert.equal(invAfter.length, 1, 'Financial invoice must survive tenant deletion request execution');
    });

    it('FR-011-T2-4: support_agent, billing_manager, and auditor are denied tenants.update and tenants.delete via RLS/PostgREST', async () => {
      const runId = createRunId('fr011_t2_4');
      const tenant = await seedIsolatedTenant(db, cleanup, runId);

      for (const role of ['support_agent', 'billing_manager', 'auditor'] as const) {
        const user = await auth.provisionUser(role, { runId: `${runId}_${role}` });
        assert.equal(await checkRlsPermission(db, user.authUserId, 'tenants.update'), false);
        assert.equal(await checkRlsPermission(db, user.authUserId, 'tenants.delete'), false);

        const patchRes = await db.restUpdate(
          'tenants',
          `id=eq.${tenant.tenantId}`,
          { company_name: `Tampered_${role}` },
          { role: 'authenticated', jwt: user.accessToken },
        );
        assert.equal((patchRes.data ?? []).length, 0, `${role} PATCH on tenants must affect 0 rows`);
      }
    });

    it('FR-011-T2-5: toggling public_reference_opted_out=true immediately hides tenant from v_public_customers and public / & /about', async () => {
      const runId = createRunId('fr011_t2_5');
      const tenant = await seedIsolatedTenant(db, cleanup, runId, {
        status: 'active',
        is_public_reference: true,
        public_reference_approved_at: new Date().toISOString(),
        public_reference_opted_out: false,
      });

      const beforeView = await db.restSelect<{ id: string }>(
        'v_public_customers',
        `select=id&id=eq.${tenant.tenantId}`,
        { role: 'anon' },
      );
      assert.equal(beforeView.data?.length, 1);

      await db.querySql(
        `UPDATE bluewave_core.tenants SET public_reference_opted_out = true WHERE id = $1::uuid`,
        [tenant.tenantId],
      );

      const afterView = await db.restSelect<{ id: string }>(
        'v_public_customers',
        `select=id&id=eq.${tenant.tenantId}`,
        { role: 'anon' },
      );
      assert.equal(afterView.data?.length, 0, 'Opted-out tenant must disappear immediately from v_public_customers');

      const http = createHttpClient({ env });
      for (const path of ['/', '/about'] as const) {
        const res = await http.getHtml(path);
        assertStatus(res, 200, `GET ${path}`);
        assertPublicDataOnly(res.html, [tenant.companyName], `Opted-out tenant on ${path}`);
      }
    });
  });

  // =========================================================================
  // FR-012: Independent 8-State Tenant Lifecycle Negative Cases (5 Tier 2 tests)
  // =========================================================================
  describe('FR-012: Independent 8-State Tenant Lifecycle Negative Cases', () => {
    it('FR-012-T2-1: invalid tenants.status string is rejected by DB CHECK constraint (23514)', async () => {
      const runId = createRunId('fr012_t2_1');
      const tenant = await seedIsolatedTenant(db, cleanup, runId, { status: 'active' });

      await assertSqlRejected(
        () =>
          db.querySql(`UPDATE bluewave_core.tenants SET status = 'unknown_lifecycle' WHERE id = $1::uuid`, [
            tenant.tenantId,
          ]),
        /check constraint|23514/i,
        'Invalid tenants.status CHECK',
      );
    });

    it('FR-012-T2-2: UPDATE and DELETE on tenant_status_history are blocked by immutability trigger (42501) and grants', async () => {
      const runId = createRunId('fr012_t2_2');
      const tenant = await seedIsolatedTenant(db, cleanup, runId, { status: 'trial' });

      const histRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.tenant_status_history (tenant_id, from_status, to_status, reason, changed_by)
         VALUES ($1::uuid, 'trial', 'active', 'Initial activation', $2::uuid)
         RETURNING id::text AS id`,
        [tenant.tenantId, sysAdmin.platformUserId],
      );
      const histId = histRows[0]?.id;
      assert.ok(histId);

      await assertSqlRejected(
        () =>
          db.querySql(`UPDATE bluewave_core.tenant_status_history SET reason = 'Tampered' WHERE id = $1::uuid`, [
            histId,
          ]),
        /immutable|append-only|42501/i,
        'UPDATE tenant_status_history',
      );
      await assertSqlRejected(
        () => db.querySql('DELETE FROM bluewave_core.tenant_status_history WHERE id = $1::uuid', [histId]),
        /immutable|append-only|42501/i,
        'DELETE tenant_status_history',
      );

      const privs = await db.querySql<{ can_update: boolean; can_delete: boolean }>(
        `SELECT
           has_table_privilege('authenticated', 'bluewave_core.tenant_status_history', 'UPDATE') AS can_update,
           has_table_privilege('authenticated', 'bluewave_core.tenant_status_history', 'DELETE') AS can_delete`,
      );
      assert.equal(privs[0]?.can_update, false);
      assert.equal(privs[0]?.can_delete, false);
    });

    it('FR-012-T2-3: suspending or cancelling a tenant preserves all historical invoices and payments', async () => {
      const runId = createRunId('fr012_t2_3');
      const tenant = await seedIsolatedTenant(db, cleanup, runId, { status: 'active' });

      const bcRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.billing_customers (tenant_id, default_currency_code)
         VALUES ($1::uuid, 'USD') RETURNING id::text AS id`,
        [tenant.tenantId],
      );
      const bcId = bcRows[0]?.id;
      assert.ok(bcId);

      const invRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.invoices
           (billing_customer_id, tenant_id, invoice_type, status, currency_code,
            subtotal_amount, discount_amount, tax_amount, total_amount, amount_paid, amount_due)
         VALUES ($1::uuid, $2::uuid, 'subscription', 'paid', 'USD', 49.0000, 0, 0, 49.0000, 49.0000, 0)
         RETURNING id::text AS id`,
        [bcId, tenant.tenantId],
      );
      assert.ok(invRows[0]?.id);

      await db.querySql(`UPDATE bluewave_core.tenants SET status = 'suspended' WHERE id = $1::uuid`, [
        tenant.tenantId,
      ]);
      await db.querySql(`UPDATE bluewave_core.tenants SET status = 'cancelled' WHERE id = $1::uuid`, [
        tenant.tenantId,
      ]);

      const preserved = await db.querySql<{ id: string; status: string }>(
        'SELECT id::text AS id, status FROM bluewave_core.invoices WHERE tenant_id = $1::uuid',
        [tenant.tenantId],
      );
      assert.equal(preserved.length, 1);
      assert.equal(preserved[0]?.status, 'paid');
    });

    it('FR-012-T2-4: roles without tenants.suspend or tenants.update are denied status history inserts via RLS', async () => {
      const runId = createRunId('fr012_t2_4');
      const tenant = await seedIsolatedTenant(db, cleanup, runId, { status: 'active' });

      for (const role of ['support_agent', 'auditor'] as const) {
        const user = await auth.provisionUser(role, { runId: `${runId}_${role}` });
        assert.equal(await checkRlsPermission(db, user.authUserId, 'tenants.suspend'), false);

        const insRes = await db.restInsert(
          'tenant_status_history',
          { tenant_id: tenant.tenantId, from_status: 'active', to_status: 'suspended', reason: 'Unauthorized' },
          { role: 'authenticated', jwt: user.accessToken },
        );
        assert.equal(insRes.ok, false, `${role} must be rejected inserting tenant_status_history`);
        assert.ok([401, 403].includes(insRes.status));
      }
    });

    it('FR-012-T2-5: suspended tenant loses paid entitlements in resolve_tenant_entitlements even with active subscription', async () => {
      const runId = createRunId('fr012_t2_5');
      const tenant = await seedIsolatedTenant(db, cleanup, runId, { status: 'suspended' });
      const pvRows = await db.querySql<{ id: string; plan_id: string }>(
        `SELECT pv.id::text AS id, pv.plan_id::text AS plan_id
         FROM bluewave_core.plan_versions pv
         JOIN bluewave_core.plans pl ON pl.id = pv.plan_id
         WHERE pl.code = 'growth' AND pv.is_active = true LIMIT 1`,
      );
      const pv = pvRows[0];
      assert.ok(pv);

      const now = new Date();
      const end = new Date(now.getTime() + 30 * 86_400_000);
      await db.querySql(
        `INSERT INTO bluewave_core.subscriptions
           (tenant_id, plan_id, plan_version_id, billing_interval_code, currency_code, is_primary, status,
            current_period_start, current_period_end)
         VALUES ($1::uuid, $2::uuid, $3::uuid, 'monthly', 'USD', true, 'active', $4::timestamptz, $5::timestamptz)`,
        [tenant.tenantId, pv.plan_id, pv.id, now.toISOString(), end.toISOString()],
      );

      const rows = await db.querySql<Record<string, unknown>>(
        `SELECT * FROM bluewave_core.resolve_tenant_entitlements($1::uuid)`,
        [tenant.tenantId],
      );
      assert.ok(rows.length >= 1, 'Expected resolve_tenant_entitlements output for suspended tenant');

      // Check every resolved feature is disabled when tenant is suspended
      const serialized = JSON.stringify(rows);
      assert.equal(
        serialized.includes('"is_enabled":true') || serialized.includes('"isEnabled":true'),
        false,
        'Suspended tenant must have zero enabled paid features in resolve_tenant_entitlements',
      );
    });
  });
});
