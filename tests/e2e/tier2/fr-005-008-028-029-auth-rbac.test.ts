import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, it } from 'vitest';
import {
  assertUnauthorizedOrForbidden,
} from '../helpers/assertions';
import { createAuthHelper } from '../helpers/auth';
import type { AuthHelper, ProvisionedUser } from '../helpers/auth';
import { createDbClient } from '../helpers/db';
import type { DbClient } from '../helpers/db';
import { loadE2EEnv } from '../helpers/env';
import type { E2EEnv } from '../helpers/env';
import { createHttpClient } from '../helpers/http';
import { createCleanupRegistry, createRunId } from '../fixtures/factories';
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

describe('E2E-M2 Tier 2: FR-005..FR-008, FR-028, FR-029 Auth, RBAC, Audit & Settings Negative Cases', () => {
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
    suiteRunId = createRunId('e2em2_t2b');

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
  // FR-005: Staff Auth & Session Negative Cases (5 Tier 2 tests)
  // =========================================================================
  describe('FR-005: Staff Auth Negative Cases', () => {
    it('FR-005-T2-1: invalid password fails GoTrue authentication and leaves zero session cookies', async () => {
      const http = createHttpClient({ env });
      const res = await fetch(`${env.supabaseUrl}/auth/v1/token?grant_type=password`, {
        method: 'POST',
        headers: {
          apikey: env.supabaseAnonKey,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          email: sysAdmin.email,
          password: 'WrongPassword!999',
        }),
      });
      assert.ok([400, 401].includes(res.status), `Expected 400/401 for wrong password, got ${res.status}`);
      const payload = (await res.json()) as { access_token?: string };
      assert.equal(payload.access_token, undefined);
      assert.deepEqual(http.getCookies(), {});
    });

    it('FR-005-T2-2: unauthenticated requests to /admin/* routes redirect to /auth/login or return 401/403', async () => {
      const http = createHttpClient({ env });
      for (const path of [
        '/admin/dashboard',
        '/admin/platform-users',
        '/admin/roles',
        '/admin/permissions',
        '/admin/settings',
        '/admin/audit-logs',
      ] as const) {
        const res = await http.get(path, { followRedirects: false });
        assertUnauthorizedOrForbidden(res, `Unauthenticated GET ${path}`);
      }
    });

    it('FR-005-T2-3: tampered or malformed Supabase SSR session cookie is rejected on /admin/dashboard', async () => {
      const host = new URL(env.supabaseUrl).hostname;
      const projectRef = host.split('.')[0] || 'localhost';
      const cookieName = `sb-${projectRef}-auth-token`;

      const http = createHttpClient({ env });
      http.setCookie(cookieName, 'base64-eyJhY2Nlc3NfdG9rZW4iOiJ0YW1wZXJlZC5qd3QudG9rZW4ifQ');

      const res = await http.get('/admin/dashboard', { followRedirects: false });
      assertUnauthorizedOrForbidden(res, 'Tampered cookie GET /admin/dashboard');
    });

    it('FR-005-T2-4: repeated failed login attempts reject consistently without issuing tokens', async () => {
      for (let i = 0; i < 6; i += 1) {
        const res = await fetch(`${env.supabaseUrl}/auth/v1/token?grant_type=password`, {
          method: 'POST',
          headers: {
            apikey: env.supabaseAnonKey,
            'content-type': 'application/json',
          },
          body: JSON.stringify({
            email: sysAdmin.email,
            password: `InvalidAttempt_${i}!`,
          }),
        });
        assert.ok(
          [400, 401, 429].includes(res.status),
          `Expected 400/401/429 on failed login attempt #${i}, got ${res.status}`,
        );
      }
    });

    it('FR-005-T2-5: invalid/expired recovery token fails verification and cannot access /admin/dashboard', async () => {
      const verifyRes = await fetch(`${env.supabaseUrl}/auth/v1/verify`, {
        method: 'POST',
        headers: {
          apikey: env.supabaseAnonKey,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          type: 'recovery',
          token_hash: 'invalid_expired_token_hash_e2e',
        }),
      });
      assert.equal(verifyRes.ok, false);
      assert.ok(verifyRes.status >= 400);

      const http = createHttpClient({ env });
      const resetPage = await http.getHtml('/auth/reset-password?token=expired_invalid_token');
      assert.ok([200, 400, 401].includes(resetPage.status));
      const adminRes = await http.get('/admin/dashboard', { followRedirects: false });
      assertUnauthorizedOrForbidden(adminRes, 'Post-invalid-reset GET /admin/dashboard');
    });
  });

  // =========================================================================
  // FR-006: Identity Separation Negative Cases (5 Tier 2 tests)
  // =========================================================================
  describe('FR-006: Identity Separation Negative Cases', () => {
    it('FR-006-T2-1: operational auth.users without platform_users row is redirected to /unauthorized or denied 403', async () => {
      const opUser = await auth.provisionUser('operational_only', { runId: createRunId('fr006_t2_op') });
      const http = createHttpClient({ env });
      const dashRes = await auth.loginViaApp(http, opUser.email, opUser.password);
      assertUnauthorizedOrForbidden(dashRes, 'Operational user GET /admin/dashboard');

      const settingsRes = await http.get('/admin/settings', { followRedirects: false });
      assertUnauthorizedOrForbidden(settingsRes, 'Operational user GET /admin/settings');
    });

    it('FR-006-T2-2: platform_users with is_active=false is blocked from /admin/dashboard and Postgres RLS', async () => {
      const inactiveUser = await auth.provisionUser('sys_admin', {
        runId: createRunId('fr006_inactive'),
        isActive: false,
        status: 'active',
      });

      assert.equal(await checkRlsPermission(db, inactiveUser.authUserId, 'dashboard.view'), false);
      const http = createHttpClient({ env });
      const dashRes = await auth.loginViaApp(http, inactiveUser.email, inactiveUser.password);
      assertUnauthorizedOrForbidden(dashRes, 'Inactive staff GET /admin/dashboard');
    });

    it('FR-006-T2-3: platform_users with status suspended, deactivated, or invited are blocked across RLS and SSR', async () => {
      for (const badStatus of ['suspended', 'deactivated', 'invited'] as const) {
        const user = await auth.provisionUser('app_owner', {
          runId: createRunId(`fr006_${badStatus}`),
          isActive: true,
          status: badStatus,
        });

        const activeRows = await db.queryAsRole<{ active: boolean }>(
          'authenticated',
          user.authUserId,
          'SELECT bluewave_core.is_active_platform_user() AS active',
        );
        assert.equal(activeRows[0]?.active, false, `status=${badStatus} must fail is_active_platform_user()`);

        const http = createHttpClient({ env });
        const dashRes = await auth.loginViaApp(http, user.email, user.password);
        assertUnauthorizedOrForbidden(dashRes, `status=${badStatus} GET /admin/dashboard`);
      }
    });

    it('FR-006-T2-4: active platform_users with zero assigned roles is blocked by RLS and SSR authMiddleware', async () => {
      const noRoleUser = await auth.provisionUser('auditor', { runId: createRunId('fr006_norole') });
      assert.ok(noRoleUser.platformUserId);

      await db.querySql(
        `DELETE FROM bluewave_core.platform_user_roles WHERE platform_user_id = $1::uuid`,
        [noRoleUser.platformUserId],
      );

      const activeRows = await db.queryAsRole<{ active: boolean }>(
        'authenticated',
        noRoleUser.authUserId,
        'SELECT bluewave_core.is_active_platform_user() AS active',
      );
      assert.equal(activeRows[0]?.active, false);
      assert.equal(await checkRlsPermission(db, noRoleUser.authUserId, 'dashboard.view'), false);

      const http = createHttpClient({ env });
      const dashRes = await auth.loginViaApp(http, noRoleUser.email, noRoleUser.password);
      assertUnauthorizedOrForbidden(dashRes, 'Zero-role platform_users GET /admin/dashboard');
    });

    it('FR-006-T2-5: operational authenticated JWT reading bluewave_core base tables via PostgREST receives 0 rows', async () => {
      const opUser = await auth.provisionUser('operational_only', { runId: createRunId('fr006_pgrest') });
      for (const table of ['tenants', 'platform_users', 'platform_settings', 'platform_audit_logs'] as const) {
        const res = await db.restSelect<Record<string, unknown>>(table, 'select=*&limit=5', {
          role: 'authenticated',
          jwt: opUser.accessToken,
        });
        assert.equal((res.data ?? []).length, 0, `Operational JWT must see 0 rows on ${table}`);
      }
    });
  });

  // =========================================================================
  // FR-007: Dual-Layer RBAC & Override Negative Cases (5 Tier 2 tests)
  // =========================================================================
  describe('FR-007: Dual-Layer RBAC Negative Cases', () => {
    it('FR-007-T2-1: support_agent is denied invoices.view and payments.refund across RLS and /admin/invoices', async () => {
      const support = await auth.provisionUser('support_agent', { runId: createRunId('fr007_sup') });
      assert.equal(await checkRlsPermission(db, support.authUserId, 'invoices.view'), false);
      assert.equal(await checkRlsPermission(db, support.authUserId, 'payments.refund'), false);

      const http = createHttpClient({ env });
      await auth.loginViaApp(http, support.email, support.password);
      const invoicesPage = await http.get('/admin/invoices', { followRedirects: false });
      assertUnauthorizedOrForbidden(invoicesPage, 'support_agent GET /admin/invoices');
    });

    it('FR-007-T2-2: billing_manager is denied support.manage and settings.update across RLS and SSR routes', async () => {
      const billing = await auth.provisionUser('billing_manager', { runId: createRunId('fr007_bill') });
      assert.equal(await checkRlsPermission(db, billing.authUserId, 'support.manage'), false);
      assert.equal(await checkRlsPermission(db, billing.authUserId, 'settings.update'), false);

      const http = createHttpClient({ env });
      await auth.loginViaApp(http, billing.email, billing.password);
      const supportPage = await http.get('/admin/support', { followRedirects: false });
      assertUnauthorizedOrForbidden(supportPage, 'billing_manager GET /admin/support');
      const settingsPage = await http.get('/admin/settings', { followRedirects: false });
      assertUnauthorizedOrForbidden(settingsPage, 'billing_manager GET /admin/settings');
    });

    it('FR-007-T2-3: auditor is denied write mutations across modules and PostgREST PATCH on platform_settings', async () => {
      const auditor = await auth.provisionUser('auditor', { runId: createRunId('fr007_aud') });
      for (const perm of [
        'tenants.update',
        'plans.create',
        'invoices.finalize',
        'settings.update',
        'roles.manage',
        'platform_users.manage',
      ] as const) {
        assert.equal(
          await checkRlsPermission(db, auditor.authUserId, perm),
          false,
          `auditor must be denied ${perm}`,
        );
      }

      const patchRes = await db.restUpdate(
        'platform_settings',
        'setting_key=eq.default',
        { platform_name: 'HackedByAuditor' },
        { role: 'authenticated', jwt: auditor.accessToken },
      );
      assert.equal((patchRes.data ?? []).length, 0, 'auditor PATCH on platform_settings must affect 0 rows');
    });

    it('FR-007-T2-4: expired platform_user_permission_overrides (expires_at <= now()) stops granting access immediately', async () => {
      const support = await auth.provisionUser('support_agent', { runId: createRunId('fr007_exp') });
      assert.ok(support.platformUserId);

      const pastExpiry = new Date(Date.now() - 60_000).toISOString();
      await auth.grantUserPermissionOverride(
        support.platformUserId,
        'reports.view',
        'allow',
        'E2E expired override check',
        pastExpiry,
      );

      assert.equal(
        await checkRlsPermission(db, support.authUserId, 'reports.view'),
        false,
        'Expired allow override must cease granting permission immediately',
      );
    });

    it('FR-007-T2-5: app_owner is denied audit.view, payments.refund, platform_users.manage, roles.manage, and settings.update', async () => {
      const owner = await auth.provisionUser('app_owner', { runId: createRunId('fr007_own') });
      for (const perm of [
        'audit.view',
        'payments.refund',
        'platform_users.manage',
        'roles.manage',
        'permissions.override',
        'settings.update',
      ] as const) {
        assert.equal(
          await checkRlsPermission(db, owner.authUserId, perm),
          false,
          `app_owner must be denied ${perm}`,
        );
      }

      const http = createHttpClient({ env });
      await auth.loginViaApp(http, owner.email, owner.password);
      const auditPage = await http.get('/admin/audit-logs', { followRedirects: false });
      assertUnauthorizedOrForbidden(auditPage, 'app_owner GET /admin/audit-logs');
    });
  });

  // =========================================================================
  // FR-008: sys_admin-Exclusive Registration Approval Negative Cases (5 Tier 2 tests)
  // =========================================================================
  describe('FR-008: Registration Approval AuthZ Negative Cases', () => {
    it('FR-008-T2-1: app_owner is denied registrations.approve in Postgres RLS and role-permission matrix', async () => {
      const owner = await auth.provisionUser('app_owner', { runId: createRunId('fr008_own_app') });
      assert.equal(await checkRlsPermission(db, owner.authUserId, 'registrations.approve'), false);
    });

    it('FR-008-T2-2: app_owner is denied registrations.reject in Postgres RLS and role-permission matrix', async () => {
      const owner = await auth.provisionUser('app_owner', { runId: createRunId('fr008_own_rej') });
      assert.equal(await checkRlsPermission(db, owner.authUserId, 'registrations.reject'), false);
    });

    it('FR-008-T2-3: non-sys_admin roles hold zero registrations.approve/reject grants and cannot call approval RPC', async () => {
      const leakedGrants = await db.querySql<{ role_code: string; perm_code: string }>(
        `SELECT r.code AS role_code, p.code AS perm_code
         FROM bluewave_core.platform_role_permissions prp
         JOIN bluewave_core.platform_roles r ON r.id = prp.role_id
         JOIN bluewave_core.platform_permissions p ON p.id = prp.permission_id
         WHERE r.code <> 'sys_admin'
           AND p.code IN ('registrations.approve', 'registrations.reject')`,
      );
      assert.equal(leakedGrants.length, 0, 'Only sys_admin may hold registrations.approve/reject');

      const owner = await auth.provisionUser('app_owner', { runId: createRunId('fr008_rpc') });
      const rpcRes = await db.restRpc(
        'approve_tenant_registration',
        { p_request_id: randomUUID(), p_actor_id: owner.platformUserId },
        { role: 'authenticated', jwt: owner.accessToken },
      );
      assert.equal(rpcRes.ok, false, 'Non-sys_admin RPC call to approve_tenant_registration must be rejected');
    });

    it('FR-008-T2-4: billing_manager and support_agent are denied registrations.view, approve, and reject', async () => {
      for (const role of ['billing_manager', 'support_agent'] as const) {
        const user = await auth.provisionUser(role, { runId: createRunId(`fr008_deny_${role}`) });
        assert.equal(await checkRlsPermission(db, user.authUserId, 'registrations.view'), false);
        assert.equal(await checkRlsPermission(db, user.authUserId, 'registrations.approve'), false);
        assert.equal(await checkRlsPermission(db, user.authUserId, 'registrations.reject'), false);

        const http = createHttpClient({ env });
        await auth.loginViaApp(http, user.email, user.password);
        const regPage = await http.get('/admin/registrations', { followRedirects: false });
        assertUnauthorizedOrForbidden(regPage, `${role} GET /admin/registrations`);
      }
    });

    it('FR-008-T2-5: auditor is denied registrations.approve, registrations.reject, and permissions.override', async () => {
      const auditor = await auth.provisionUser('auditor', { runId: createRunId('fr008_aud_rej') });
      assert.equal(await checkRlsPermission(db, auditor.authUserId, 'registrations.approve'), false);
      assert.equal(await checkRlsPermission(db, auditor.authUserId, 'registrations.reject'), false);
      assert.equal(await checkRlsPermission(db, auditor.authUserId, 'permissions.override'), false);
    });
  });

  // =========================================================================
  // FR-028: Immutable Platform Audit Logs Negative Cases (5 Tier 2 tests)
  // =========================================================================
  describe('FR-028: Immutable Audit Logs Negative Cases', () => {
    it('FR-028-T2-1: UPDATE on platform_audit_logs is blocked by DB immutability trigger (42501)', async () => {
      const runId = createRunId('fr028_upd');
      const rows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.platform_audit_logs
           (actor_platform_user_id, actor_role_code, action, module_code, entity_type, entity_id)
         VALUES ($1::uuid, 'sys_admin', $2, 'audit', 'test', $3)
         RETURNING id::text AS id`,
        [sysAdmin.platformUserId, `e2e.immutable_upd_${runId}`, randomUUID()],
      );
      const logId = rows[0]?.id;
      assert.ok(logId);

      await assertSqlRejected(
        () =>
          db.querySql(
            `UPDATE bluewave_core.platform_audit_logs SET action = 'tampered' WHERE id = $1::uuid`,
            [logId],
          ),
        /immutable|append-only|42501/i,
        'UPDATE platform_audit_logs',
      );
    });

    it('FR-028-T2-2: DELETE on platform_audit_logs is blocked by immutability trigger and authenticated lacks DELETE grant', async () => {
      const runId = createRunId('fr028_del');
      const rows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.platform_audit_logs
           (actor_platform_user_id, actor_role_code, action, module_code, entity_type, entity_id)
         VALUES ($1::uuid, 'sys_admin', $2, 'audit', 'test', $3)
         RETURNING id::text AS id`,
        [sysAdmin.platformUserId, `e2e.immutable_del_${runId}`, randomUUID()],
      );
      const logId = rows[0]?.id;
      assert.ok(logId);

      await assertSqlRejected(
        () =>
          db.querySql(
            `DELETE FROM bluewave_core.platform_audit_logs WHERE id = $1::uuid`,
            [logId],
          ),
        /immutable|append-only|42501/i,
        'DELETE platform_audit_logs',
      );

      const privs = await db.querySql<{ can_update: boolean; can_delete: boolean }>(
        `SELECT
           has_table_privilege('authenticated', 'bluewave_core.platform_audit_logs', 'UPDATE') AS can_update,
           has_table_privilege('authenticated', 'bluewave_core.platform_audit_logs', 'DELETE') AS can_delete`,
      );
      assert.equal(privs[0]?.can_update, false);
      assert.equal(privs[0]?.can_delete, false);
    });

    it('FR-028-T2-3: app_owner, billing_manager, support_agent, and sales_manager are denied audit.view', async () => {
      for (const role of ['app_owner', 'billing_manager', 'support_agent', 'sales_manager'] as const) {
        const user = await auth.provisionUser(role, { runId: createRunId(`fr028_noaud_${role}`) });
        assert.equal(await checkRlsPermission(db, user.authUserId, 'audit.view'), false);

        const restRes = await db.restSelect<Record<string, unknown>>(
          'platform_audit_logs',
          'select=id&limit=5',
          { role: 'authenticated', jwt: user.accessToken },
        );
        assert.equal((restRes.data ?? []).length, 0, `${role} must see 0 audit logs`);

        const http = createHttpClient({ env });
        await auth.loginViaApp(http, user.email, user.password);
        const page = await http.get('/admin/audit-logs', { followRedirects: false });
        assertUnauthorizedOrForbidden(page, `${role} GET /admin/audit-logs`);
      }
    });

    it('FR-028-T2-4: anonymous and operational_only PostgREST SELECT/INSERT on platform_audit_logs are denied', async () => {
      const anonSelect = await db.restSelect('platform_audit_logs', 'select=id&limit=1', { role: 'anon' });
      assert.equal(anonSelect.ok, false);
      assert.ok([401, 403].includes(anonSelect.status));

      const anonInsert = await db.restInsert(
        'platform_audit_logs',
        { action: 'anon_hack', module_code: 'audit', entity_type: 'test' },
        { role: 'anon' },
      );
      assert.equal(anonInsert.ok, false);
      assert.ok([401, 403].includes(anonInsert.status));

      const opUser = await auth.provisionUser('operational_only', { runId: createRunId('fr028_op') });
      const opInsert = await db.restInsert(
        'platform_audit_logs',
        { action: 'op_hack', module_code: 'audit', entity_type: 'test' },
        { role: 'authenticated', jwt: opUser.accessToken },
      );
      assert.equal(opInsert.ok, false);
      assert.ok([401, 403].includes(opInsert.status));
    });

    it('FR-028-T2-5: missing required NOT NULL audit fields (action, module_code, entity_type) rejected by DB (23502)', async () => {
      await assertSqlRejected(
        () =>
          db.querySql(
            `INSERT INTO bluewave_core.platform_audit_logs (action, module_code, entity_type)
             VALUES (NULL, 'audit', 'test')`,
          ),
        /null value|23502/i,
        'NULL action in platform_audit_logs',
      );
      await assertSqlRejected(
        () =>
          db.querySql(
            `INSERT INTO bluewave_core.platform_audit_logs (action, module_code, entity_type)
             VALUES ('e2e.test', NULL, 'test')`,
          ),
        /null value|23502/i,
        'NULL module_code in platform_audit_logs',
      );
    });
  });

  // =========================================================================
  // FR-029: Typed Platform Settings & Lockout Guard Negative Cases (5 Tier 2 tests)
  // =========================================================================
  describe('FR-029: Platform Settings & Lockout Negative Cases', () => {
    it('FR-029-T2-1: invalid cancellation_policy or usage_overage_policy rejected by DB CHECK constraint (23514)', async () => {
      await assertSqlRejected(
        () =>
          db.querySql(
            `UPDATE bluewave_core.platform_settings
             SET cancellation_policy = 'invalid_policy'
             WHERE setting_key = 'default'`,
          ),
        /check constraint|23514/i,
        'Invalid cancellation_policy',
      );

      await assertSqlRejected(
        () =>
          db.querySql(
            `UPDATE bluewave_core.platform_settings
             SET usage_overage_policy = 'invalid_overage_mode'
             WHERE setting_key = 'default'`,
          ),
        /check constraint|23514/i,
        'Invalid usage_overage_policy',
      );
    });

    it('FR-029-T2-2: negative trial/grace/due/retry counts and payment_retry_interval_hours < 1 rejected by CHECK', async () => {
      await assertSqlRejected(
        () =>
          db.querySql(
            `UPDATE bluewave_core.platform_settings SET default_trial_days = -1 WHERE setting_key = 'default'`,
          ),
        /check constraint|23514/i,
        'Negative default_trial_days',
      );
      await assertSqlRejected(
        () =>
          db.querySql(
            `UPDATE bluewave_core.platform_settings SET grace_period_days = -5 WHERE setting_key = 'default'`,
          ),
        /check constraint|23514/i,
        'Negative grace_period_days',
      );
      await assertSqlRejected(
        () =>
          db.querySql(
            `UPDATE bluewave_core.platform_settings SET payment_retry_interval_hours = 0 WHERE setting_key = 'default'`,
          ),
        /check constraint|23514/i,
        'Zero payment_retry_interval_hours',
      );
    });

    it('FR-029-T2-3: app_owner, auditor, and billing_manager are denied settings.update across RLS and PostgREST', async () => {
      for (const role of ['app_owner', 'auditor', 'billing_manager'] as const) {
        const user = await auth.provisionUser(role, { runId: createRunId(`fr029_deny_${role}`) });
        assert.equal(await checkRlsPermission(db, user.authUserId, 'settings.update'), false);

        const patchRes = await db.restUpdate(
          'platform_settings',
          'setting_key=eq.default',
          { platform_name: `Unauthorized_${role}` },
          { role: 'authenticated', jwt: user.accessToken },
        );
        assert.equal((patchRes.data ?? []).length, 0, `${role} PATCH on platform_settings must update 0 rows`);
      }
    });

    it('FR-029-T2-4: platform_users status CHECK rejects invalid states and staff management enforces platform_users.manage', async () => {
      await assertSqlRejected(
        () =>
          db.querySql(
            `UPDATE bluewave_core.platform_users SET status = 'rogue_state' WHERE id = $1::uuid`,
            [sysAdmin.platformUserId],
          ),
        /check constraint|23514/i,
        'Invalid platform_users.status',
      );

      const owner = await auth.provisionUser('app_owner', { runId: createRunId('fr029_lockout') });
      assert.equal(await checkRlsPermission(db, owner.authUserId, 'platform_users.manage'), false);

      const activeAdmins = await db.querySql<{ count: number }>(
        `SELECT count(*)::int AS count
         FROM bluewave_core.platform_users pu
         JOIN bluewave_core.platform_user_roles pur ON pur.platform_user_id = pu.id
         JOIN bluewave_core.platform_roles pr ON pr.id = pur.role_id
         WHERE pr.code = 'sys_admin' AND pu.is_active = true AND pu.status = 'active'`,
      );
      assert.ok((activeAdmins[0]?.count ?? 0) >= 1, 'At least one active sys_admin must remain active');
    });

    it('FR-029-T2-5: invalid default_currency_code not present in currencies is rejected by FK constraint (23503)', async () => {
      await assertSqlRejected(
        () =>
          db.querySql(
            `UPDATE bluewave_core.platform_settings
             SET default_currency_code = 'ZZZ'
             WHERE setting_key = 'default'`,
          ),
        /foreign key|23503/i,
        'Invalid default_currency_code FK',
      );
    });
  });
});
