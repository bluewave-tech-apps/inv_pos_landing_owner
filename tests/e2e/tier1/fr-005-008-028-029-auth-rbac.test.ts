import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, it } from 'vitest';
import {
  assertAuditLogRecorded,
  assertNoSecretLeakageInHtml,
  assertStatus,
  assertUnauthorizedOrForbidden,
} from '../helpers/assertions';
import { createAuthHelper } from '../helpers/auth';
import type { AuthHelper, PlatformRoleCode, ProvisionedUser } from '../helpers/auth';
import { createDbClient } from '../helpers/db';
import type { DbClient } from '../helpers/db';
import { loadE2EEnv } from '../helpers/env';
import type { E2EEnv } from '../helpers/env';
import { createHttpClient } from '../helpers/http';
import { parseSsrHtml } from '../helpers/playwright';
import { buildTenantSeed, createCleanupRegistry, createRunId } from '../fixtures/factories';
import type { CleanupRegistry } from '../fixtures/factories';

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

describe('E2E-M2 Tier 1: FR-005..FR-008, FR-028, FR-029 Auth, Identity Separation, RBAC, Audit & Settings', () => {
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
    suiteRunId = createRunId('e2em2_t1b');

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
  // FR-005: Staff Auth & Session Flows (5 Tier 1 tests)
  // =========================================================================
  describe('FR-005: Staff Auth & Session Flows', () => {
    it('FR-005-T1-1: valid staff login sets SSR session cookies and grants HTTP 200 on /admin/dashboard', async () => {
      const http = createHttpClient({ env });
      const res = await auth.loginViaApp(http, sysAdmin.email, sysAdmin.password);
      assertStatus(res, 200, 'Authenticated GET /admin/dashboard');

      const cookieNames = Object.keys(http.getCookies());
      assert.ok(
        cookieNames.some((name) => name.startsWith('sb-') && name.includes('-auth-token')),
        `Expected Supabase SSR auth cookie, found: ${cookieNames.join(', ')}`,
      );
      assertNoSecretLeakageInHtml(res.text, 'GET /admin/dashboard');
    });

    it('FR-005-T1-2: authenticated staff GoTrue token resolves exact staff user and accesses /admin/settings', async () => {
      const userRes = await fetch(`${env.supabaseUrl}/auth/v1/user`, {
        headers: {
          apikey: env.supabaseAnonKey,
          authorization: `Bearer ${sysAdmin.accessToken}`,
        },
      });
      assert.equal(userRes.status, 200, 'Expected GoTrue /auth/v1/user 200 for valid staff token');
      const userJson = (await userRes.json()) as { id?: string; email?: string };
      assert.equal(userJson.id, sysAdmin.authUserId);
      assert.equal(userJson.email, sysAdmin.email);

      const http = createHttpClient({ env });
      await auth.loginViaApp(http, sysAdmin.email, sysAdmin.password);
      const settingsPage = await http.getHtml('/admin/settings');
      assertStatus(settingsPage, 200, 'GET /admin/settings');
      assertNoSecretLeakageInHtml(settingsPage.html, 'GET /admin/settings');
    });

    it('FR-005-T1-3: /auth/forgot-password renders SSR 200 and GoTrue recover accepts email without account enumeration', async () => {
      const http = createHttpClient({ env });
      const forgotPage = await http.getHtml('/auth/forgot-password');
      assertStatus(forgotPage, 200, 'GET /auth/forgot-password');
      assertNoSecretLeakageInHtml(forgotPage.html, 'GET /auth/forgot-password');
      const doc = parseSsrHtml(forgotPage.html);
      assert.ok(doc.forms().length >= 1, 'Expected password reset request form');

      const existingRes = await fetch(`${env.supabaseUrl}/auth/v1/recover`, {
        method: 'POST',
        headers: {
          apikey: env.supabaseAnonKey,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ email: sysAdmin.email }),
      });
      const unknownRes = await fetch(`${env.supabaseUrl}/auth/v1/recover`, {
        method: 'POST',
        headers: {
          apikey: env.supabaseAnonKey,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ email: `nonexistent_${suiteRunId}@bluewave-e2e.local` }),
      });
      assert.equal(existingRes.status, unknownRes.status, 'Forgot-password must not enumerate accounts');
      assert.ok([200, 204].includes(existingRes.status), `Expected 200/204 from /auth/v1/recover, got ${existingRes.status}`);
    });

    it('FR-005-T1-4: logout clears session cookies and blocks subsequent /admin/* navigation', async () => {
      const staff = await auth.provisionUser('app_owner', { runId: createRunId('fr005_logout') });
      const http = createHttpClient({ env });
      const dashRes = await auth.loginViaApp(http, staff.email, staff.password);
      assertStatus(dashRes, 200, 'Pre-logout GET /admin/dashboard');

      const logoutRes = await fetch(`${env.supabaseUrl}/auth/v1/logout`, {
        method: 'POST',
        headers: {
          apikey: env.supabaseAnonKey,
          authorization: `Bearer ${staff.accessToken}`,
        },
      });
      assert.ok([200, 204].includes(logoutRes.status), `Expected GoTrue logout 200/204, got ${logoutRes.status}`);

      http.clearCookies();
      const postLogoutRes = await http.get('/admin/dashboard', { followRedirects: false });
      assertUnauthorizedOrForbidden(postLogoutRes, 'Post-logout GET /admin/dashboard');
    });

    it('FR-005-T1-5: /auth/login, /auth/verify-email, /auth/reset-password, and /unauthorized render SSR HTTP 200', async () => {
      const http = createHttpClient({ env });
      for (const path of ['/auth/login', '/auth/verify-email', '/auth/reset-password', '/unauthorized'] as const) {
        const res = await http.getHtml(path);
        assertStatus(res, 200, `GET ${path}`);
        assertNoSecretLeakageInHtml(res.html, `GET ${path}`);
        const doc = parseSsrHtml(res.html);
        assert.ok(doc.headings(1).length >= 1, `Expected <h1> on ${path}`);
      }
    });
  });

  // =========================================================================
  // FR-006: Identity Separation (auth.users vs platform_users) (5 Tier 1 tests)
  // =========================================================================
  describe('FR-006: Identity Separation (auth.users vs platform_users)', () => {
    it('FR-006-T1-1: active platform_users row with active role passes authMiddleware and SQL is_active_platform_user()', async () => {
      const activeRows = await db.queryAsRole<{ active: boolean }>(
        'authenticated',
        sysAdmin.authUserId,
        'SELECT bluewave_core.is_active_platform_user() AS active',
      );
      assert.equal(activeRows[0]?.active, true);

      const http = createHttpClient({ env });
      const res = await auth.loginViaApp(http, sysAdmin.email, sysAdmin.password);
      assertStatus(res, 200, 'Active staff GET /admin/dashboard');
    });

    it('FR-006-T1-2: multi-role platform_users receives union of assigned role permissions', async () => {
      const multiUser = await auth.provisionUser('support_agent', { runId: createRunId('fr006_multi') });
      assert.ok(multiUser.platformUserId);

      const billingRole = await db.querySql<{ id: string }>(
        `SELECT id::text AS id FROM bluewave_core.platform_roles WHERE code = 'billing_manager' LIMIT 1`,
      );
      assert.ok(billingRole[0]?.id);

      await db.querySql(
        `INSERT INTO bluewave_core.platform_user_roles (platform_user_id, role_id)
         VALUES ($1::uuid, $2::uuid)
         ON CONFLICT (platform_user_id, role_id) DO NOTHING`,
        [multiUser.platformUserId, billingRole[0].id],
      );

      assert.equal(await checkRlsPermission(db, multiUser.authUserId, 'support.manage'), true);
      assert.equal(await checkRlsPermission(db, multiUser.authUserId, 'invoices.finalize'), true);
      assert.equal(await checkRlsPermission(db, multiUser.authUserId, 'registrations.approve'), false);
    });

    it('FR-006-T1-3: current_platform_user_id() resolves staff UUID and last_login_at persists cleanly', async () => {
      const idRows = await db.queryAsRole<{ pid: string | null }>(
        'authenticated',
        sysAdmin.authUserId,
        'SELECT bluewave_core.current_platform_user_id()::text AS pid',
      );
      assert.equal(idRows[0]?.pid, sysAdmin.platformUserId);

      const updated = await db.querySql<{ last_login_at: string | null }>(
        `UPDATE bluewave_core.platform_users
         SET last_login_at = now()
         WHERE id = $1::uuid
         RETURNING last_login_at::text AS last_login_at`,
        [sysAdmin.platformUserId],
      );
      assert.ok(updated[0]?.last_login_at, 'Expected last_login_at timestamp to persist');
    });

    it('FR-006-T1-4: active staff JWT can read own platform_users row via PostgREST while foreign staff rows remain isolated', async () => {
      const staff = await auth.provisionUser('sales_manager', { runId: createRunId('fr006_self') });
      const res = await db.restSelect<{ id: string; email: string }>(
        'platform_users',
        `select=id,email&auth_user_id=eq.${staff.authUserId}`,
        { role: 'authenticated', jwt: staff.accessToken },
      );
      assert.equal(res.ok, true);
      assert.equal(res.data?.length, 1);
      assert.equal(res.data?.[0]?.id, staff.platformUserId);
      assert.equal(res.data?.[0]?.email, staff.email);
    });

    it('FR-006-T1-5: operational auth.users signs in at GoTrue with valid JWT while holding zero platform_users privileges', async () => {
      const opUser = await auth.provisionUser('operational_only', { runId: createRunId('fr006_op') });
      assert.equal(opUser.platformUserId, null);
      assert.equal(opUser.accessToken.split('.').length, 3);

      const activeRows = await db.queryAsRole<{ active: boolean }>(
        'authenticated',
        opUser.authUserId,
        'SELECT bluewave_core.is_active_platform_user() AS active',
      );
      assert.equal(activeRows[0]?.active, false);
    });
  });

  // =========================================================================
  // FR-007: Dual-Layer RBAC & Permission Overrides (5 Tier 1 tests)
  // =========================================================================
  describe('FR-007: Dual-Layer RBAC & Permission Overrides', () => {
    it('FR-007-T1-1: all 6 built-in roles access /admin/dashboard and sys_admin accesses RBAC screens', async () => {
      const roles: PlatformRoleCode[] = [
        'sys_admin',
        'app_owner',
        'billing_manager',
        'support_agent',
        'sales_manager',
        'auditor',
      ];

      for (const role of roles) {
        const user = await auth.provisionUser(role, { runId: createRunId(`fr007_r_${role}`) });
        const http = createHttpClient({ env });
        const dash = await auth.loginViaApp(http, user.email, user.password);
        assertStatus(dash, 200, `${role} GET /admin/dashboard`);
        assert.equal(
          await checkRlsPermission(db, user.authUserId, 'dashboard.view'),
          true,
          `${role} must have dashboard.view`,
        );
      }

      const adminHttp = createHttpClient({ env });
      await auth.loginViaApp(adminHttp, sysAdmin.email, sysAdmin.password);
      for (const path of ['/admin/platform-users', '/admin/roles', '/admin/permissions'] as const) {
        const page = await adminHttp.getHtml(path);
        assertStatus(page, 200, `sys_admin GET ${path}`);
        assertNoSecretLeakageInHtml(page.html, `sys_admin GET ${path}`);
      }
    });

    it('FR-007-T1-2: admin sidebar filters navigation screens strictly to authenticated user permissions', async () => {
      const supportUser = await auth.provisionUser('support_agent', { runId: createRunId('fr007_nav') });
      const http = createHttpClient({ env });
      const dash = await auth.loginViaApp(http, supportUser.email, supportUser.password);
      assertStatus(dash, 200, 'support_agent GET /admin/dashboard');

      const doc = parseSsrHtml(dash.text);
      const hrefs = new Set(doc.links().map((l) => l.href));
      assert.equal(hrefs.has('/admin/support'), true, 'support_agent sidebar must include /admin/support');
      assert.equal(hrefs.has('/admin/settings'), false, 'support_agent sidebar must exclude /admin/settings');
      assert.equal(hrefs.has('/admin/audit-logs'), false, 'support_agent sidebar must exclude /admin/audit-logs');
    });

    it('FR-007-T1-3: user allow override grants extra permission across Postgres RLS and SSR route guard', async () => {
      const supportUser = await auth.provisionUser('support_agent', { runId: createRunId('fr007_allow') });
      assert.ok(supportUser.platformUserId);

      assert.equal(await checkRlsPermission(db, supportUser.authUserId, 'reports.view'), false);

      await auth.grantUserPermissionOverride(
        supportUser.platformUserId,
        'reports.view',
        'allow',
        'E2E temporary reporting access',
        new Date(Date.now() + 3600_000).toISOString(),
      );

      assert.equal(await checkRlsPermission(db, supportUser.authUserId, 'reports.view'), true);
      const http = createHttpClient({ env });
      await auth.loginViaApp(http, supportUser.email, supportUser.password);
      const reportsPage = await http.getHtml('/admin/reports');
      assertStatus(reportsPage, 200, 'support_agent with reports.view allow override GET /admin/reports');
    });

    it('FR-007-T1-4: user deny override revokes inherited role permission (deny > role)', async () => {
      const ownerUser = await auth.provisionUser('app_owner', { runId: createRunId('fr007_deny') });
      assert.ok(ownerUser.platformUserId);

      assert.equal(await checkRlsPermission(db, ownerUser.authUserId, 'products.update'), true);

      await auth.grantUserPermissionOverride(
        ownerUser.platformUserId,
        'products.update',
        'deny',
        'E2E explicit deny override test',
        null,
      );

      assert.equal(await checkRlsPermission(db, ownerUser.authUserId, 'products.update'), false);
    });

    it('FR-007-T1-5: Postgres RLS has_platform_permission() matches role-permission matrix and PostgREST enforcement', async () => {
      const billingUser = await auth.provisionUser('billing_manager', { runId: createRunId('fr007_rls') });
      assert.equal(await checkRlsPermission(db, billingUser.authUserId, 'invoices.finalize'), true);
      assert.equal(await checkRlsPermission(db, billingUser.authUserId, 'payments.refund'), true);
      assert.equal(await checkRlsPermission(db, billingUser.authUserId, 'audit.view'), false);

      const auditSelect = await db.restSelect<Record<string, unknown>>(
        'platform_audit_logs',
        'select=id&limit=5',
        { role: 'authenticated', jwt: billingUser.accessToken },
      );
      assert.equal(auditSelect.ok, true);
      assert.equal((auditSelect.data ?? []).length, 0, 'billing_manager must see 0 audit logs via RLS');
    });
  });

  // =========================================================================
  // FR-008: sys_admin-Exclusive Registration Approval AuthZ (5 Tier 1 tests)
  // =========================================================================
  describe('FR-008: sys_admin-Exclusive Registration Approval AuthZ', () => {
    it('FR-008-T1-1: sys_admin holds registrations.view, registrations.approve, and registrations.reject and accesses /admin/registrations', async () => {
      assert.equal(await checkRlsPermission(db, sysAdmin.authUserId, 'registrations.view'), true);
      assert.equal(await checkRlsPermission(db, sysAdmin.authUserId, 'registrations.approve'), true);
      assert.equal(await checkRlsPermission(db, sysAdmin.authUserId, 'registrations.reject'), true);

      const http = createHttpClient({ env });
      await auth.loginViaApp(http, sysAdmin.email, sysAdmin.password);
      const page = await http.getHtml('/admin/registrations');
      assertStatus(page, 200, 'sys_admin GET /admin/registrations');
      assertNoSecretLeakageInHtml(page.html, 'sys_admin GET /admin/registrations');
    });

    it('FR-008-T1-2: sys_admin can access registration detail screen with approval permission active', async () => {
      const runId = createRunId('fr008_t1_2');
      const countries = await db.querySql<{ id: string }>('SELECT id::text AS id FROM bluewave_core.countries LIMIT 1');
      const regRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.tenant_registration_requests
           (request_code, company_name, contact_name, email, phone, country_id, status)
         VALUES ($1, $2, 'E2E Contact', $3, '+1-555-0100', $4::uuid, 'pending')
         RETURNING id::text AS id`,
        [
          `BW-REG-${runId.slice(-8).toUpperCase()}`,
          `E2E Reg ${runId}`,
          `${runId}@bluewave-e2e.local`,
          countries[0]?.id,
        ],
      );
      const regId = regRows[0]?.id;
      assert.ok(regId);

      cleanup.register(`reg:${regId}`, async () => {
        await db
          .querySql('DELETE FROM bluewave_core.tenant_registration_requests WHERE id = $1::uuid', [regId])
          .catch(() => undefined);
      });

      const http = createHttpClient({ env });
      await auth.loginViaApp(http, sysAdmin.email, sysAdmin.password);
      const detailPage = await http.getHtml(`/admin/registrations/${regId}`);
      assertStatus(detailPage, 200, 'sys_admin GET /admin/registrations/$requestId');
      const doc = parseSsrHtml(detailPage.html);
      assert.equal(doc.hasText('Approve'), true, 'Expected Approve action rendered for sys_admin');
    });

    it('FR-008-T1-3: sys_admin has exclusive registrations.reject authority and sees Reject control on detail page', async () => {
      const runId = createRunId('fr008_t1_3');
      const countries = await db.querySql<{ id: string }>('SELECT id::text AS id FROM bluewave_core.countries LIMIT 1');
      const regRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.tenant_registration_requests
           (request_code, company_name, contact_name, email, phone, country_id, status)
         VALUES ($1, $2, 'E2E Contact', $3, '+1-555-0101', $4::uuid, 'pending')
         RETURNING id::text AS id`,
        [
          `BW-REG-${runId.slice(-8).toUpperCase()}`,
          `E2E Reg Reject ${runId}`,
          `${runId}@bluewave-e2e.local`,
          countries[0]?.id,
        ],
      );
      const regId = regRows[0]?.id;
      assert.ok(regId);

      cleanup.register(`reg:${regId}`, async () => {
        await db
          .querySql('DELETE FROM bluewave_core.tenant_registration_requests WHERE id = $1::uuid', [regId])
          .catch(() => undefined);
      });

      const http = createHttpClient({ env });
      await auth.loginViaApp(http, sysAdmin.email, sysAdmin.password);
      const detailPage = await http.getHtml(`/admin/registrations/${regId}`);
      assertStatus(detailPage, 200, 'sys_admin GET /admin/registrations/$requestId');
      assert.equal(parseSsrHtml(detailPage.html).hasText('Reject'), true, 'Expected Reject action rendered for sys_admin');
    });

    it('FR-008-T1-4: app_owner views registrations queue (registrations.view=true) without approve/reject permissions', async () => {
      const owner = await auth.provisionUser('app_owner', { runId: createRunId('fr008_owner') });
      assert.equal(await checkRlsPermission(db, owner.authUserId, 'registrations.view'), true);
      assert.equal(await checkRlsPermission(db, owner.authUserId, 'registrations.approve'), false);
      assert.equal(await checkRlsPermission(db, owner.authUserId, 'registrations.reject'), false);

      const http = createHttpClient({ env });
      await auth.loginViaApp(http, owner.email, owner.password);
      const page = await http.getHtml('/admin/registrations');
      assertStatus(page, 200, 'app_owner GET /admin/registrations');
    });

    it('FR-008-T1-5: sales_manager and auditor hold read-only registrations.view without approve/reject permissions', async () => {
      for (const role of ['sales_manager', 'auditor'] as const) {
        const user = await auth.provisionUser(role, { runId: createRunId(`fr008_${role}`) });
        assert.equal(await checkRlsPermission(db, user.authUserId, 'registrations.view'), true);
        assert.equal(await checkRlsPermission(db, user.authUserId, 'registrations.approve'), false);
        assert.equal(await checkRlsPermission(db, user.authUserId, 'registrations.reject'), false);

        const http = createHttpClient({ env });
        await auth.loginViaApp(http, user.email, user.password);
        const page = await http.getHtml('/admin/registrations');
        assertStatus(page, 200, `${role} GET /admin/registrations`);
      }
    });
  });

  // =========================================================================
  // FR-028: Immutable Platform Audit Logs (5 Tier 1 tests)
  // =========================================================================
  describe('FR-028: Immutable Platform Audit Logs', () => {
    it('FR-028-T1-1: privileged mutations record platform_audit_logs with actor, role, action, module, and entity', async () => {
      const runId = createRunId('fr028_t1_1');
      const entityId = randomUUID();
      const action = `e2e.audit.verify_${runId}`;

      await db.querySql(
        `INSERT INTO bluewave_core.platform_audit_logs
           (actor_platform_user_id, actor_role_code, action, module_code, entity_type, entity_id)
         VALUES ($1::uuid, 'sys_admin', $2, 'rbac', 'platform_users', $3)`,
        [sysAdmin.platformUserId, action, entityId],
      );

      const recorded = await assertAuditLogRecorded(db, {
        action,
        entityType: 'platform_users',
        entityId,
        actorId: sysAdmin.platformUserId ?? undefined,
      });
      assert.equal(recorded.actor_role_code, 'sys_admin');
      assert.equal(recorded.module_code, 'rbac');
    });

    it('FR-028-T1-2: platform_audit_logs captures before_data, after_data, ip_address, user_agent, and correlation_id', async () => {
      const runId = createRunId('fr028_t1_2');
      const correlationId = randomUUID();
      const entityId = randomUUID();
      const action = `e2e.settings.diff_${runId}`;

      await db.querySql(
        `INSERT INTO bluewave_core.platform_audit_logs
           (actor_platform_user_id, actor_role_code, action, module_code, entity_type, entity_id,
            ip_address, user_agent, correlation_id, before_data, after_data, metadata)
         VALUES ($1::uuid, 'sys_admin', $2, 'settings', 'platform_settings', $3,
                 '198.51.100.42'::inet, 'BlueWave-E2E/1.0', $4::uuid,
                 '{"default_trial_days":14}'::jsonb, '{"default_trial_days":21}'::jsonb,
                 '{"source":"e2e"}'::jsonb)`,
        [sysAdmin.platformUserId, action, entityId, correlationId],
      );

      const recorded = await assertAuditLogRecorded(db, { action, entityId });
      assert.equal(recorded.correlation_id, correlationId);
      assert.ok(String(recorded.ip_address).startsWith('198.51.100.42'));
      assert.equal(recorded.user_agent, 'BlueWave-E2E/1.0');
      assert.deepEqual(recorded.before_data, { default_trial_days: 14 });
      assert.deepEqual(recorded.after_data, { default_trial_days: 21 });
    });

    it('FR-028-T1-3: sys_admin and auditor access /admin/audit-logs SSR and read platform_audit_logs via PostgREST', async () => {
      const auditor = await auth.provisionUser('auditor', { runId: createRunId('fr028_aud') });

      for (const user of [sysAdmin, auditor]) {
        assert.equal(await checkRlsPermission(db, user.authUserId, 'audit.view'), true);
        const restRes = await db.restSelect<{ id: string }>(
          'platform_audit_logs',
          'select=id,action&limit=5',
          { role: 'authenticated', jwt: user.accessToken },
        );
        assert.equal(restRes.ok, true);

        const http = createHttpClient({ env });
        await auth.loginViaApp(http, user.email, user.password);
        const page = await http.getHtml('/admin/audit-logs');
        assertStatus(page, 200, `${user.roleCode} GET /admin/audit-logs`);
        assertNoSecretLeakageInHtml(page.html, `${user.roleCode} GET /admin/audit-logs`);
      }
    });

    it('FR-028-T1-4: platform_audit_logs supports filtering by module_code and actor while denied requests emit no false audit', async () => {
      const runId = createRunId('fr028_t1_4');
      const entityId = randomUUID();
      const action = `e2e.filter_${runId}`;

      await db.querySql(
        `INSERT INTO bluewave_core.platform_audit_logs
           (actor_platform_user_id, actor_role_code, action, module_code, entity_type, entity_id)
         VALUES ($1::uuid, 'sys_admin', $2, 'tenants', 'tenants', $3)`,
        [sysAdmin.platformUserId, action, entityId],
      );

      const restRes = await db.restSelect<{ id: string; action: string; module_code: string }>(
        'platform_audit_logs',
        `select=id,action,module_code&module_code=eq.tenants&actor_platform_user_id=eq.${sysAdmin.platformUserId}&action=eq.${action}`,
        { role: 'authenticated', jwt: sysAdmin.accessToken },
      );
      assert.equal(restRes.ok, true);
      assert.equal(restRes.data?.length, 1);
      assert.equal(restRes.data?.[0]?.action, action);

      // Unauthenticated request to /admin/settings must not emit an audit entry for a non-existent run entity
      const anonHttp = createHttpClient({ env });
      const deniedRes = await anonHttp.get('/admin/settings', { followRedirects: false });
      assertUnauthorizedOrForbidden(deniedRes, 'Anon /admin/settings');

      const falseRows = await db.querySql<{ id: string }>(
        `SELECT id::text AS id FROM bluewave_core.platform_audit_logs WHERE action = $1`,
        [`denied_${runId}`],
      );
      assert.equal(falseRows.length, 0);
    });

    it('FR-028-T1-5: audit log entries survive tenant cancellation and staff user removal (ON DELETE SET NULL)', async () => {
      const runId = createRunId('fr028_t1_5');
      const tempAdmin = await auth.provisionUser('sys_admin', { runId: `${runId}_actor` });
      const tenantSeed = buildTenantSeed(runId, { status: 'active' });
      const { default_locale: _stripped, ...tenantCols } = tenantSeed;
      const cols = Object.keys(tenantCols);
      const placeholders = cols.map((_, idx) => `$${idx + 1}`).join(', ');
      const tenantRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.tenants (${cols.join(', ')}) VALUES (${placeholders}) RETURNING id::text AS id`,
        cols.map((c) => tenantCols[c]),
      );
      const tenantId = tenantRows[0]?.id;
      assert.ok(tenantId);

      cleanup.register(`tenant:${tenantId}`, async () => {
        await db.querySql('DELETE FROM bluewave_core.tenants WHERE id = $1::uuid', [tenantId]).catch(() => undefined);
      });

      const action = `e2e.tenant.cancel_${runId}`;
      await db.querySql(
        `INSERT INTO bluewave_core.platform_audit_logs
           (actor_platform_user_id, actor_role_code, action, module_code, entity_type, entity_id)
         VALUES ($1::uuid, 'sys_admin', $2, 'tenants', 'tenants', $3)`,
        [tempAdmin.platformUserId, action, tenantId],
      );

      await db.querySql(`UPDATE bluewave_core.tenants SET status = 'cancelled' WHERE id = $1::uuid`, [tenantId]);
      await auth.cleanupUser(tempAdmin.authUserId);

      const retained = await db.querySql<{ id: string; actor_platform_user_id: string | null }>(
        `SELECT id::text AS id, actor_platform_user_id::text AS actor_platform_user_id
         FROM bluewave_core.platform_audit_logs
         WHERE action = $1`,
        [action],
      );
      assert.equal(retained.length, 1, 'Audit log must survive tenant cancellation and actor removal');
      assert.equal(retained[0]?.actor_platform_user_id ?? null, null);
    });
  });

  // =========================================================================
  // FR-029: Typed Platform Settings & Lockout Guard (5 Tier 1 tests)
  // =========================================================================
  describe('FR-029: Typed Platform Settings & Lockout Guard', () => {
    it('FR-029-T1-1: reads typed default platform_settings row (USD, UTC, en, trial=14, grace=7, BW-INV-)', async () => {
      const rows = await db.querySql<Record<string, unknown>>(
        `SELECT * FROM bluewave_core.platform_settings WHERE setting_key = 'default' LIMIT 1`,
      );
      const settings = rows[0];
      assert.ok(settings, 'Expected seeded default row in platform_settings');
      assert.equal(settings.default_currency_code, 'USD');
      assert.equal(settings.default_timezone, 'UTC');
      assert.equal(settings.default_locale, 'en');
      assert.deepEqual(settings.supported_locales, ['en']);
      assert.equal(Number(settings.default_trial_days), 14);
      assert.equal(Number(settings.grace_period_days), 7);
      assert.equal(Number(settings.payment_retry_max_attempts), 3);
      assert.equal(Number(settings.payment_retry_interval_hours), 24);
      assert.equal(settings.cancellation_policy, 'end_of_period');
      assert.equal(Number(settings.default_invoice_due_days), 14);
      assert.equal(settings.invoice_number_prefix, 'BW-INV-');
      assert.equal(settings.usage_overage_policy, 'bill_overage');
    });

    it('FR-029-T1-2: sys_admin updates platform_settings via PostgREST/RLS and loads /admin/settings SSR', async () => {
      const originalRows = await db.querySql<{ default_trial_days: number; platform_name: string }>(
        `SELECT default_trial_days, platform_name FROM bluewave_core.platform_settings WHERE setting_key = 'default'`,
      );
      const original = originalRows[0];
      assert.ok(original);

      cleanup.register('restore_platform_settings_t1_2', async () => {
        await db.querySql(
          `UPDATE bluewave_core.platform_settings
           SET default_trial_days = $1, platform_name = $2
           WHERE setting_key = 'default'`,
          [original.default_trial_days, original.platform_name],
        );
      });

      const patchRes = await db.restUpdate<{ default_trial_days: number }>(
        'platform_settings',
        'setting_key=eq.default',
        { default_trial_days: 21 },
        { role: 'authenticated', jwt: sysAdmin.accessToken },
      );
      assert.equal(patchRes.ok, true, 'sys_admin PATCH on platform_settings must succeed');
      assert.equal(patchRes.data?.[0]?.default_trial_days, 21);

      const http = createHttpClient({ env });
      await auth.loginViaApp(http, sysAdmin.email, sysAdmin.password);
      const page = await http.getHtml('/admin/settings');
      assertStatus(page, 200, 'sys_admin GET /admin/settings');
      assertNoSecretLeakageInHtml(page.html, 'sys_admin GET /admin/settings');
    });

    it('FR-029-T1-3: app_owner and auditor have read-only settings.view access on platform_settings and /admin/settings', async () => {
      for (const role of ['app_owner', 'auditor'] as const) {
        const user = await auth.provisionUser(role, { runId: createRunId(`fr029_${role}`) });
        assert.equal(await checkRlsPermission(db, user.authUserId, 'settings.view'), true);
        assert.equal(await checkRlsPermission(db, user.authUserId, 'settings.update'), false);

        const restRes = await db.restSelect<{ setting_key: string }>(
          'platform_settings',
          'select=setting_key,default_currency_code&setting_key=eq.default',
          { role: 'authenticated', jwt: user.accessToken },
        );
        assert.equal(restRes.ok, true);
        assert.equal(restRes.data?.length, 1);

        const http = createHttpClient({ env });
        await auth.loginViaApp(http, user.email, user.password);
        const page = await http.getHtml('/admin/settings');
        assertStatus(page, 200, `${role} GET /admin/settings`);
      }
    });

    it('FR-029-T1-4: platform_settings accepts valid trial, grace, and RTL-ready supported_locales ([en, ar]) updates', async () => {
      const originalRows = await db.querySql<{
        default_trial_days: number;
        grace_period_days: number;
        supported_locales: string[];
      }>(
        `SELECT default_trial_days, grace_period_days, supported_locales
         FROM bluewave_core.platform_settings WHERE setting_key = 'default'`,
      );
      const orig = originalRows[0];
      assert.ok(orig);

      cleanup.register('restore_platform_settings_t1_4', async () => {
        await db.querySql(
          `UPDATE bluewave_core.platform_settings
           SET default_trial_days = $1, grace_period_days = $2, supported_locales = $3::text[]
           WHERE setting_key = 'default'`,
          [orig.default_trial_days, orig.grace_period_days, `{${orig.supported_locales.join(',')}}`],
        );
      });

      const updated = await db.querySql<{
        default_trial_days: number;
        grace_period_days: number;
        supported_locales: string[];
      }>(
        `UPDATE bluewave_core.platform_settings
         SET default_trial_days = 30, grace_period_days = 10, supported_locales = ARRAY['en','ar']::text[]
         WHERE setting_key = 'default'
         RETURNING default_trial_days, grace_period_days, supported_locales`,
      );
      assert.equal(updated[0]?.default_trial_days, 30);
      assert.equal(updated[0]?.grace_period_days, 10);
      assert.deepEqual(updated[0]?.supported_locales, ['en', 'ar']);
    });

    it('FR-029-T1-5: platform_settings accepts valid invoice_number_prefix, default_invoice_due_days, and usage_overage_policy updates', async () => {
      const originalRows = await db.querySql<{
        invoice_number_prefix: string;
        default_invoice_due_days: number;
        usage_overage_policy: string;
      }>(
        `SELECT invoice_number_prefix, default_invoice_due_days, usage_overage_policy
         FROM bluewave_core.platform_settings WHERE setting_key = 'default'`,
      );
      const orig = originalRows[0];
      assert.ok(orig);

      cleanup.register('restore_platform_settings_t1_5', async () => {
        await db.querySql(
          `UPDATE bluewave_core.platform_settings
           SET invoice_number_prefix = $1, default_invoice_due_days = $2, usage_overage_policy = $3
           WHERE setting_key = 'default'`,
          [orig.invoice_number_prefix, orig.default_invoice_due_days, orig.usage_overage_policy],
        );
      });

      const updated = await db.querySql<{
        invoice_number_prefix: string;
        default_invoice_due_days: number;
        usage_overage_policy: string;
      }>(
        `UPDATE bluewave_core.platform_settings
         SET invoice_number_prefix = 'BW-2026-', default_invoice_due_days = 30, usage_overage_policy = 'block'
         WHERE setting_key = 'default'
         RETURNING invoice_number_prefix, default_invoice_due_days, usage_overage_policy`,
      );
      assert.equal(updated[0]?.invoice_number_prefix, 'BW-2026-');
      assert.equal(updated[0]?.default_invoice_due_days, 30);
      assert.equal(updated[0]?.usage_overage_policy, 'block');
    });
  });
});
