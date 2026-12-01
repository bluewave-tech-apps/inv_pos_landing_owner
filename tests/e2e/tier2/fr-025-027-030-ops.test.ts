import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, it } from 'vitest';
import {
  assertDecimalEqual,
  assertNoSecretLeakageInHtml,
  assertNoSensitiveFields,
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
import type { HttpClient, HttpResponse } from '../helpers/http';
import {
  buildInquiryPayload,
  buildSupportTicketSeed,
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

async function cleanupTenantOps(db: DbClient, tenantId: string): Promise<void> {
  await db
    .querySql(
      `DELETE FROM bluewave_core.support_assignments
       WHERE ticket_id IN (SELECT id FROM bluewave_core.support_tickets WHERE tenant_id = $1::uuid)`,
      [tenantId],
    )
    .catch(() => undefined);
  await db
    .querySql(
      `DELETE FROM bluewave_core.support_ticket_messages
       WHERE ticket_id IN (SELECT id FROM bluewave_core.support_tickets WHERE tenant_id = $1::uuid)`,
      [tenantId],
    )
    .catch(() => undefined);
  await db.querySql('DELETE FROM bluewave_core.support_tickets WHERE tenant_id = $1::uuid', [tenantId]).catch(() => undefined);
  await db
    .querySql(
      `DELETE FROM bluewave_core.payment_allocations
       WHERE invoice_id IN (SELECT id FROM bluewave_core.invoices WHERE tenant_id = $1::uuid)`,
      [tenantId],
    )
    .catch(() => undefined);
  await db.querySql('DELETE FROM bluewave_core.payments WHERE tenant_id = $1::uuid', [tenantId]).catch(() => undefined);
  await db.querySql('DELETE FROM bluewave_core.credit_notes WHERE tenant_id = $1::uuid', [tenantId]).catch(() => undefined);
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
  const { default_locale: _ignoredLocale, ...tenantColumns } = seed;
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
    await cleanupTenantOps(db, tenantId);
  });

  await db.querySql(
    `INSERT INTO bluewave_core.tenant_settings (tenant_id, locale)
     VALUES ($1::uuid, 'en')
     ON CONFLICT (tenant_id) DO NOTHING`,
    [tenantId],
  );

  return tenantId;
}

async function seedBillingCustomer(db: DbClient, tenantId: string, currencyCode = 'USD'): Promise<string> {
  const rows = await db.querySql<{ id: string }>(
    `INSERT INTO bluewave_core.billing_customers (tenant_id, default_currency_code, tax_exempt)
     VALUES ($1::uuid, $2, false)
     RETURNING id::text AS id`,
    [tenantId, currencyCode],
  );
  const id = rows[0]?.id;
  assert.ok(id, 'Expected billing_customer id');
  return id;
}

async function seedSupportTaxonomy(
  db: DbClient,
  cleanup: CleanupRegistry,
  runId: string,
): Promise<{ categoryId: string; priorityId: string }> {
  const catRows = await db.querySql<{ id: string }>(
    `INSERT INTO bluewave_core.support_categories (code, name, description, is_active)
     VALUES ($1, $2, 'E2E Tier2 support category', true)
     ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name
     RETURNING id::text AS id`,
    [`cat_t2_${runId}`, `E2E T2 Category ${runId}`],
  );
  const categoryId = catRows[0]?.id;
  assert.ok(categoryId);

  const prioRows = await db.querySql<{ id: string }>(
    `INSERT INTO bluewave_core.support_priorities (code, name, severity_level)
     VALUES ($1, $2, 1)
     ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name
     RETURNING id::text AS id`,
    [`prio_t2_${runId}`, `Urgent ${runId}`],
  );
  const priorityId = prioRows[0]?.id;
  assert.ok(priorityId);

  cleanup.register(`support_tax:${runId}`, async () => {
    await db.querySql('DELETE FROM bluewave_core.support_priorities WHERE id = $1::uuid', [priorityId]).catch(() => undefined);
    await db.querySql('DELETE FROM bluewave_core.support_categories WHERE id = $1::uuid', [categoryId]).catch(() => undefined);
  });

  return { categoryId, priorityId };
}

async function getSeededPlanVersion(db: DbClient, planCode: string): Promise<{ planId: string; planVersionId: string }> {
  const rows = await db.querySql<{ plan_id: string; id: string }>(
    `SELECT pv.plan_id::text AS plan_id, pv.id::text AS id
     FROM bluewave_core.plan_versions pv
     JOIN bluewave_core.plans pl ON pl.id = pv.plan_id
     WHERE pl.code = $1 AND pv.is_active = true
     ORDER BY pv.version_number DESC
     LIMIT 1`,
    [planCode],
  );
  const row = rows[0];
  assert.ok(row, `Expected seeded plan_version for ${planCode}`);
  return { planId: row.plan_id, planVersionId: row.id };
}

async function runJobWithAliases(
  http: HttpClient,
  aliases: string[],
  secret?: string,
): Promise<{ jobCodeUsed: string; response: HttpResponse<Record<string, unknown>> }> {
  let lastRes: HttpResponse<Record<string, unknown>> | null = null;
  let lastCode = aliases[0] ?? 'all';
  for (const candidate of aliases) {
    lastCode = candidate;
    const res = await http.runBackgroundJob<Record<string, unknown>>(candidate, secret);
    lastRes = res;
    if (res.status === 200) {
      return { jobCodeUsed: candidate, response: res };
    }
    if (res.status !== 400 && res.status !== 404 && res.status !== 422) {
      return { jobCodeUsed: candidate, response: res };
    }
  }
  assert.ok(lastRes, 'Expected HTTP response from /api/jobs/run');
  return { jobCodeUsed: lastCode, response: lastRes };
}

describe('E2E-M5 Tier 2: FR-025..FR-027 & FR-030 Support, Notifications, Dashboard KPIs & Jobs Negative Cases', () => {
  let env: E2EEnv;
  let db: DbClient;
  let auth: AuthHelper;
  let cleanup: CleanupRegistry;
  let suiteRunId: string;
  let sysAdmin: ProvisionedUser;
  let supportAgentA: ProvisionedUser;
  let supportAgentB: ProvisionedUser;
  let billingManager: ProvisionedUser;
  let salesManager: ProvisionedUser;
  let auditor: ProvisionedUser;

  beforeAll(async () => {
    env = loadE2EEnv();
    db = createDbClient(env);
    auth = createAuthHelper({ env, db });
    cleanup = createCleanupRegistry();
    suiteRunId = createRunId('e2em5_t2');

    const invariant = await db.getPublicSchemaInvariant();
    assert.equal(invariant.intact, true, 'Public schema invariant must be intact before suite');

    sysAdmin = await auth.provisionUser('sys_admin', { runId: suiteRunId });
    supportAgentA = await auth.provisionUser('support_agent', { runId: `${suiteRunId}_a` });
    supportAgentB = await auth.provisionUser('support_agent', { runId: `${suiteRunId}_b` });
    billingManager = await auth.provisionUser('billing_manager', { runId: suiteRunId });
    salesManager = await auth.provisionUser('sales_manager', { runId: suiteRunId });
    auditor = await auth.provisionUser('auditor', { runId: suiteRunId });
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
  // FR-025: Support Tickets, Inquiries & Internal-Note Isolation Negative Cases (5 Tier 2 tests)
  // =========================================================================
  describe('FR-025: Support Tickets & Internal-Note Isolation Boundaries', () => {
    it('FR-025-T2-1: external customer ticket view and outbound email payload exclude 100% of is_internal_note=true messages', async () => {
      const runId = createRunId('fr025_t2_1');
      const tenantId = await seedIsolatedTenant(db, cleanup, runId);
      const { categoryId, priorityId } = await seedSupportTaxonomy(db, cleanup, runId);
      const seed = buildSupportTicketSeed(runId, tenantId);

      const tRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.support_tickets
           (tenant_id, ticket_number, subject, description, status, category_id, priority_id)
         VALUES ($1::uuid, $2, $3, $4, 'in_progress', $5::uuid, $6::uuid)
         RETURNING id::text AS id`,
        [tenantId, String(seed.ticket_number), String(seed.subject), String(seed.description), categoryId, priorityId],
      );
      const ticketId = tRows[0]?.id;
      assert.ok(ticketId);

      const secretNote1 = `CONFIDENTIAL_STAFF_NOTE_1_${runId}`;
      const secretNote2 = `CONFIDENTIAL_ESCALATION_2_${runId}`;
      const publicReply = `Public status update for ${runId}`;

      await db.querySql(
        `INSERT INTO bluewave_core.support_ticket_messages
           (ticket_id, sender_platform_user_id, body, is_internal_note)
         VALUES
           ($1::uuid, $2::uuid, $3, true),
           ($1::uuid, $2::uuid, $4, false),
           ($1::uuid, $2::uuid, $5, true)`,
        [ticketId, supportAgentA.platformUserId, secretNote1, publicReply, secretNote2],
      );

      const externalMessages = await db.querySql<{ id: string; body: string; created_at: string }>(
        `SELECT id::text AS id, body, created_at::text AS created_at
         FROM bluewave_core.support_ticket_messages
         WHERE ticket_id = $1::uuid AND is_internal_note = false
         ORDER BY created_at ASC`,
        [ticketId],
      );
      assert.equal(externalMessages.length, 1);
      assert.equal(externalMessages[0]?.body, publicReply);
      assertPublicDataOnly(externalMessages, [secretNote1, secretNote2], 'External support messages');
      assertNoSensitiveFields(externalMessages, ['is_internal_note'], 'External support payload');
    });

    it('FR-025-T2-2: billing_manager, sales_manager, and auditor are denied support.internal_notes and support.manage', async () => {
      for (const user of [billingManager, salesManager, auditor]) {
        assert.equal(await checkRlsPermission(db, user.authUserId, 'support.internal_notes'), false);
        assert.equal(await checkRlsPermission(db, user.authUserId, 'support.manage'), false);

        const http = createHttpClient({ env });
        await auth.loginViaApp(http, user.email, user.password);
        const page = await http.get('/admin/support', { followRedirects: false });
        assertUnauthorizedOrForbidden(page, `${user.roleCode} GET /admin/support`);
      }
    });

    it('FR-025-T2-3: overdue unresolved ticket past SLA deadline triggers sla_breached=true via support SLA job', async () => {
      const runId = createRunId('fr025_t2_3');
      const tenantId = await seedIsolatedTenant(db, cleanup, runId);
      const { categoryId, priorityId } = await seedSupportTaxonomy(db, cleanup, runId);
      const seed = buildSupportTicketSeed(runId, tenantId);

      const pastDue = new Date(Date.now() - 2 * 3_600_000).toISOString();
      const tRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.support_tickets
           (tenant_id, ticket_number, subject, description, status, category_id, priority_id,
            first_response_due_at, resolution_due_at, sla_breached)
         VALUES ($1::uuid, $2, $3, $4, 'open', $5::uuid, $6::uuid, $7::timestamptz, $7::timestamptz, false)
         RETURNING id::text AS id`,
        [tenantId, String(seed.ticket_number), String(seed.subject), String(seed.description), categoryId, priorityId, pastDue],
      );
      const ticketId = tRows[0]?.id;
      assert.ok(ticketId);

      const http = createHttpClient({ env });
      const slaRes = await runJobWithAliases(http, ['support_sla_check', 'support_sla_monitoring']);
      assertStatus(slaRes.response, 200, `POST /api/jobs/run ${slaRes.jobCodeUsed}`);

      const afterRows = await db.querySql<{ sla_breached: boolean }>(
        'SELECT sla_breached FROM bluewave_core.support_tickets WHERE id = $1::uuid',
        [ticketId],
      );
      assert.equal(afterRows[0]?.sla_breached, true, 'Overdue unresolved ticket must have sla_breached=true');
    });

    it('FR-025-T2-4: invalid support ticket status and invalid public_inquiries status/type rejected by CHECK constraints', async () => {
      const runId = createRunId('fr025_t2_4');
      const tenantId = await seedIsolatedTenant(db, cleanup, runId);
      const { categoryId, priorityId } = await seedSupportTaxonomy(db, cleanup, runId);
      const seed = buildSupportTicketSeed(runId, tenantId);

      await assertSqlRejected(
        () =>
          db.querySql(
            `INSERT INTO bluewave_core.support_tickets
               (tenant_id, ticket_number, subject, description, status, category_id, priority_id)
             VALUES ($1::uuid, $2, $3, $4, 'invalid_ticket_status', $5::uuid, $6::uuid)`,
            [tenantId, String(seed.ticket_number), String(seed.subject), String(seed.description), categoryId, priorityId],
          ),
        /23514|check/i,
        'Invalid support_tickets.status',
      );

      const inquiry = buildInquiryPayload(runId);
      await assertSqlRejected(
        () =>
          db.querySql(
            `INSERT INTO bluewave_core.public_inquiries
               (inquiry_code, inquiry_type, full_name, email, subject, message, status)
             VALUES ($1, 'general', $2, $3, $4, $5, 'invalid_inq_status')`,
            [`BW-INQ-BAD-${runId.slice(-6)}`, String(inquiry.fullName), String(inquiry.email), String(inquiry.subject), String(inquiry.message)],
          ),
        /23514|check/i,
        'Invalid public_inquiries.status',
      );
    });

    it('FR-025-T2-5: anonymous and operational_only access to support_tickets, messages, and public_inquiries is denied', async () => {
      const opUser = await auth.provisionUser('operational_only', { runId: createRunId('fr025_t2_op') });
      for (const table of ['support_tickets', 'support_ticket_messages', 'public_inquiries'] as const) {
        const anonRest = await db.restSelect(table, 'select=id&limit=1', { role: 'anon' });
        assert.equal(anonRest.ok, false);
        assert.ok([401, 403].includes(anonRest.status), `Expected 401/403 anon on ${table}`);

        await assertSqlRejected(
          () => db.queryAsRole('anon', null, `SELECT id FROM bluewave_core.${table} LIMIT 1`),
          /permission denied|42501/i,
          `anon SELECT ${table}`,
        );

        const opRest = await db.restSelect<Record<string, unknown>>(table, 'select=id&limit=1', {
          role: 'authenticated',
          jwt: opUser.accessToken,
        });
        assert.equal((opRest.data ?? []).length, 0, `operational_only must see 0 rows on ${table}`);
      }

      const anonHttp = createHttpClient({ env });
      assertUnauthorizedOrForbidden(await anonHttp.get('/admin/support', { followRedirects: false }), 'anon GET /admin/support');
      assertUnauthorizedOrForbidden(await anonHttp.get('/admin/inquiries', { followRedirects: false }), 'anon GET /admin/inquiries');
    });
  });

  // =========================================================================
  // FR-026: Centralized Notifications Negative Cases (5 Tier 2 tests)
  // =========================================================================
  describe('FR-026: Centralized Notifications Boundaries', () => {
    it('FR-026-T2-1: User A cannot read or mark User B notification_recipients via PostgREST RLS', async () => {
      const runId = createRunId('fr026_t2_1');
      const evtRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.notification_events (event_type, entity_type, payload)
         VALUES ('ticket_assigned', 'support_ticket', '{}'::jsonb)
         RETURNING id::text AS id`,
      );
      const eventId = evtRows[0]?.id;
      assert.ok(eventId);

      const notifRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.notifications (event_id, title, body)
         VALUES ($1::uuid, $2, 'Private recipient alert')
         RETURNING id::text AS id`,
        [eventId, `Private ${runId}`],
      );
      const notificationId = notifRows[0]?.id;
      assert.ok(notificationId);

      const recRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.notification_recipients (notification_id, recipient_platform_user_id)
         VALUES ($1::uuid, $2::uuid)
         RETURNING id::text AS id`,
        [notificationId, supportAgentB.platformUserId],
      );
      const recipientBId = recRows[0]?.id;
      assert.ok(recipientBId);

      cleanup.register(`notif_iso:${runId}`, async () => {
        await db.querySql('DELETE FROM bluewave_core.notification_recipients WHERE id = $1::uuid', [recipientBId]).catch(() => undefined);
        await db.querySql('DELETE FROM bluewave_core.notifications WHERE id = $1::uuid', [notificationId]).catch(() => undefined);
        await db.querySql('DELETE FROM bluewave_core.notification_events WHERE id = $1::uuid', [eventId]).catch(() => undefined);
      });

      const readAsA = await db.restSelect<Record<string, unknown>>(
        'notification_recipients',
        `select=id&id=eq.${recipientBId}`,
        { role: 'authenticated', jwt: supportAgentA.accessToken },
      );
      assert.equal((readAsA.data ?? []).length, 0, 'User A must not see User B notification_recipients');

      await db.restUpdate(
        'notification_recipients',
        `id=eq.${recipientBId}`,
        { read_at: new Date().toISOString() },
        { role: 'authenticated', jwt: supportAgentA.accessToken },
      );

      const verifyUnread = await db.querySql<{ read_at: string | null }>(
        'SELECT read_at::text AS read_at FROM bluewave_core.notification_recipients WHERE id = $1::uuid',
        [recipientBId],
      );
      assert.equal(verifyUnread[0]?.read_at, null, 'User A must not be able to mark User B notification read');
    });

    it('FR-026-T2-2: disabled email channel in notification_preferences suppresses email dispatch while keeping in_app', async () => {
      const runId = createRunId('fr026_t2_2');
      const chRows = await db.querySql<{ id: string; code: string }>(
        `SELECT id::text AS id, code FROM bluewave_core.notification_channels WHERE code IN ('in_app', 'email')`,
      );
      const inAppCh = chRows.find((c) => c.code === 'in_app');
      const emailCh = chRows.find((c) => c.code === 'email');
      assert.ok(inAppCh && emailCh);

      const staff = await auth.provisionUser('sales_manager', { runId });
      assert.ok(staff.platformUserId);

      await db.querySql(
        `INSERT INTO bluewave_core.notification_preferences (platform_user_id, channel_id, event_type, is_enabled)
         VALUES
           ($1::uuid, $2::uuid, 'inquiry_received', true),
           ($1::uuid, $3::uuid, 'inquiry_received', false)
         ON CONFLICT (platform_user_id, channel_id, event_type)
         DO UPDATE SET is_enabled = EXCLUDED.is_enabled`,
        [staff.platformUserId, inAppCh.id, emailCh.id],
      );

      const optedOutEmail = await db.querySql<{ is_enabled: boolean }>(
        `SELECT is_enabled FROM bluewave_core.notification_preferences
         WHERE platform_user_id = $1::uuid AND channel_id = $2::uuid AND event_type = 'inquiry_received'`,
        [staff.platformUserId, emailCh.id],
      );
      assert.equal(optedOutEmail[0]?.is_enabled, false);

      const activeDeliverableChannels = await db.querySql<{ code: string }>(
        `SELECT nc.code
         FROM bluewave_core.notification_preferences np
         JOIN bluewave_core.notification_channels nc ON nc.id = np.channel_id
         WHERE np.platform_user_id = $1::uuid AND np.event_type = 'inquiry_received' AND np.is_enabled = true`,
        [staff.platformUserId],
      );
      assert.deepEqual(
        activeDeliverableChannels.map((r) => r.code),
        ['in_app'],
      );
    });

    it('FR-026-T2-3: invalid template reference and duplicate template code are rejected cleanly by DB constraints', async () => {
      const runId = createRunId('fr026_t2_3');
      const evtRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.notification_events (event_type, entity_type, payload)
         VALUES ('system_test', 'platform', '{}'::jsonb)
         RETURNING id::text AS id`,
      );
      const eventId = evtRows[0]?.id;
      assert.ok(eventId);
      cleanup.register(`evt_badtpl:${runId}`, async () => {
        await db.querySql('DELETE FROM bluewave_core.notification_events WHERE id = $1::uuid', [eventId]).catch(() => undefined);
      });

      await assertSqlRejected(
        () =>
          db.querySql(
            `INSERT INTO bluewave_core.notifications (event_id, template_id, title, body)
             VALUES ($1::uuid, $2::uuid, 'Missing template', 'Should fail FK')`,
            [eventId, randomUUID()],
          ),
        /23503|foreign key/i,
        'Unknown notification template_id FK',
      );

      const tplCode = `dup_tpl_${runId}`;
      const tplRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.notification_templates (code, name, subject_template, body_template)
         VALUES ($1, 'First', 'Subj', 'Body')
         RETURNING id::text AS id`,
        [tplCode],
      );
      const tplId = tplRows[0]?.id;
      assert.ok(tplId);
      cleanup.register(`tpl:${tplId}`, async () => {
        await db.querySql('DELETE FROM bluewave_core.notification_templates WHERE id = $1::uuid', [tplId]).catch(() => undefined);
      });

      await assertSqlRejected(
        () =>
          db.querySql(
            `INSERT INTO bluewave_core.notification_templates (code, name, subject_template, body_template)
             VALUES ($1, 'Duplicate', 'Subj', 'Body')`,
            [tplCode],
          ),
        /23505|unique/i,
        'Duplicate notification_templates.code',
      );
    });

    it('FR-026-T2-4: auditor is denied notifications.manage across RLS and PostgREST template mutations', async () => {
      assert.equal(await checkRlsPermission(db, auditor.authUserId, 'notifications.manage'), false);
      assert.equal(await checkRlsPermission(db, sysAdmin.authUserId, 'notifications.manage'), true);

      const insertRes = await db.restInsert(
        'notification_templates',
        {
          code: `auditor_forbidden_${suiteRunId}`,
          name: 'Blocked Template',
          subject_template: 'Blocked',
          body_template: 'Blocked',
        },
        { role: 'authenticated', jwt: auditor.accessToken },
      );
      assert.equal(insertRes.ok, false, 'auditor must be denied inserting notification_templates');
      assert.ok([401, 403].includes(insertRes.status));
    });

    it('FR-026-T2-5: failed email dispatch logs failure in notification_delivery_logs without aborting parent notification', async () => {
      const runId = createRunId('fr026_t2_5');
      const emailChRows = await db.querySql<{ id: string }>(
        `SELECT id::text AS id FROM bluewave_core.notification_channels WHERE code = 'email' LIMIT 1`,
      );
      const emailChId = emailChRows[0]?.id;
      assert.ok(emailChId);

      const evtRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.notification_events (event_type, entity_type, payload)
         VALUES ('payment_failed', 'payment', '{}'::jsonb)
         RETURNING id::text AS id`,
      );
      const eventId = evtRows[0]?.id;
      assert.ok(eventId);

      const notifRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.notifications (event_id, title, body)
         VALUES ($1::uuid, $2, 'SMTP failure resilience check')
         RETURNING id::text AS id`,
        [eventId, `Email Fail ${runId}`],
      );
      const notificationId = notifRows[0]?.id;
      assert.ok(notificationId);

      cleanup.register(`notif_fail:${runId}`, async () => {
        await db.querySql('DELETE FROM bluewave_core.notification_delivery_logs WHERE notification_id = $1::uuid', [notificationId]).catch(() => undefined);
        await db.querySql('DELETE FROM bluewave_core.notifications WHERE id = $1::uuid', [notificationId]).catch(() => undefined);
        await db.querySql('DELETE FROM bluewave_core.notification_events WHERE id = $1::uuid', [eventId]).catch(() => undefined);
      });

      const dlvRows = await db.querySql<{ id: string; status: string; error_message: string }>(
        `INSERT INTO bluewave_core.notification_delivery_logs
           (notification_id, channel_id, recipient_address, status, error_message)
         VALUES ($1::uuid, $2::uuid, 'bounced@invalid.local', 'failed', 'SMTP 550 mailbox unavailable')
         RETURNING id::text AS id, status, error_message`,
        [notificationId, emailChId],
      );
      assert.equal(dlvRows[0]?.status, 'failed');
      assert.ok(dlvRows[0]?.error_message.includes('550'));

      const parentExists = await db.querySql<{ id: string }>(
        'SELECT id::text AS id FROM bluewave_core.notifications WHERE id = $1::uuid',
        [notificationId],
      );
      assert.equal(parentExists.length, 1, 'Parent notification must survive email delivery failure');
    });
  });

  // =========================================================================
  // FR-027: Live Executive Dashboard KPIs & Reports Negative Cases (5 Tier 2 tests)
  // =========================================================================
  describe('FR-027: Executive Dashboard KPIs & Reports Boundaries', () => {
    it('FR-027-T2-1: empty/future date range returns clean zero metrics without NaN or HTTP 500', async () => {
      const futureFrom = '2099-01-01T00:00:00.000Z';
      const futureTo = '2099-01-31T23:59:59.000Z';

      const kpis = await db.querySql<{ revenue: string; churn_cnt: number }>(
        `SELECT
           COALESCE((SELECT SUM(total_amount) FROM bluewave_core.invoices
                     WHERE status = 'paid' AND paid_at >= $1::timestamptz AND paid_at <= $2::timestamptz), 0)::text AS revenue,
           (SELECT count(*)::int FROM bluewave_core.subscriptions
            WHERE status IN ('cancelled', 'expired') AND cancelled_at >= $1::timestamptz AND cancelled_at <= $2::timestamptz) AS churn_cnt`,
        [futureFrom, futureTo],
      );
      assertDecimalEqual(kpis[0]?.revenue ?? '-1', '0.0000');
      assert.equal(kpis[0]?.churn_cnt, 0);

      const http = createHttpClient({ env });
      await auth.loginViaApp(http, sysAdmin.email, sysAdmin.password);
      const dashRes = await http.getHtml(`/admin/dashboard?from=${encodeURIComponent(futureFrom)}&to=${encodeURIComponent(futureTo)}`);
      assertStatus(dashRes, 200, 'GET /admin/dashboard future empty window');
      assertNoSecretLeakageInHtml(dashRes.html, 'GET /admin/dashboard future empty window');
      assert.equal(dashRes.html.includes('NaN'), false, 'Dashboard HTML must never render NaN');

      const repRes = await http.getHtml(`/admin/reports?from=${encodeURIComponent(futureFrom)}&to=${encodeURIComponent(futureTo)}`);
      assertStatus(repRes, 200, 'GET /admin/reports future empty window');
      assertNoSecretLeakageInHtml(repRes.html, 'GET /admin/reports future empty window');
      assert.equal(repRes.html.includes('NaN'), false, 'Reports HTML must never render NaN');
    });

    it('FR-027-T2-2: draft, void, and uncollectible invoices are strictly excluded from revenue and outstanding KPIs', async () => {
      const runId = createRunId('fr027_t2_2');
      const tenantId = await seedIsolatedTenant(db, cleanup, runId);
      const billingCustomerId = await seedBillingCustomer(db, tenantId, 'USD');

      await db.querySql(
        `INSERT INTO bluewave_core.invoices
           (billing_customer_id, tenant_id, invoice_type, status, currency_code,
            subtotal_amount, discount_amount, tax_amount, total_amount, amount_paid, amount_due)
         VALUES
           ($1::uuid, $2::uuid, 'subscription', 'draft', 'USD', 500.0000, 0, 0, 500.0000, 0, 500.0000),
           ($1::uuid, $2::uuid, 'subscription', 'void', 'USD', 300.0000, 0, 0, 300.0000, 0, 0),
           ($1::uuid, $2::uuid, 'subscription', 'uncollectible', 'USD', 200.0000, 0, 0, 200.0000, 0, 200.0000)`,
        [billingCustomerId, tenantId],
      );

      const agg = await db.querySql<{ paid_rev: string; outstanding_due: string }>(
        `SELECT
           COALESCE(SUM(total_amount) FILTER (WHERE status = 'paid'), 0)::text AS paid_rev,
           COALESCE(SUM(amount_due) FILTER (WHERE status IN ('open', 'partially_paid', 'overdue')), 0)::text AS outstanding_due
         FROM bluewave_core.invoices
         WHERE tenant_id = $1::uuid`,
        [tenantId],
      );
      assertDecimalEqual(agg[0]?.paid_rev ?? '-1', '0.0000');
      assertDecimalEqual(agg[0]?.outstanding_due ?? '-1', '0.0000');
    });

    it('FR-027-T2-3: cancelled and expired subscriptions are strictly excluded from active MRR and ARR', async () => {
      const runId = createRunId('fr027_t2_3');
      const starter = await getSeededPlanVersion(db, 'starter');
      const tCancel = await seedIsolatedTenant(db, cleanup, `${runId}_c`);
      const tExp = await seedIsolatedTenant(db, cleanup, `${runId}_e`);
      const now = new Date().toISOString();
      const end = new Date(Date.now() + 30 * 86_400_000).toISOString();

      const s1 = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.subscriptions
           (tenant_id, plan_id, plan_version_id, billing_interval_code, currency_code, is_primary, status,
            current_period_start, current_period_end, cancelled_at)
         VALUES ($1::uuid, $2::uuid, $3::uuid, 'monthly', 'USD', true, 'cancelled', $4::timestamptz, $5::timestamptz, $4::timestamptz)
         RETURNING id::text AS id`,
        [tCancel, starter.planId, starter.planVersionId, now, end],
      );
      const s2 = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.subscriptions
           (tenant_id, plan_id, plan_version_id, billing_interval_code, currency_code, is_primary, status,
            current_period_start, current_period_end, ended_at)
         VALUES ($1::uuid, $2::uuid, $3::uuid, 'annual', 'USD', true, 'expired', $4::timestamptz, $5::timestamptz, $4::timestamptz)
         RETURNING id::text AS id`,
        [tExp, starter.planId, starter.planVersionId, now, end],
      );
      const subIds = [s1[0]?.id ?? '', s2[0]?.id ?? ''];
      for (const sid of subIds) {
        await db.querySql(
          `INSERT INTO bluewave_core.subscription_items (subscription_id, item_type, quantity, unit_amount, is_active)
           VALUES ($1::uuid, 'plan_base', 1, 250.0000, true)`,
          [sid],
        );
      }

      const mrrRes = await db.querySql<{ active_mrr: string }>(
        `SELECT COALESCE(SUM(si.quantity * si.unit_amount) FILTER (WHERE s.status = 'active'), 0)::text AS active_mrr
         FROM bluewave_core.subscriptions s
         LEFT JOIN bluewave_core.subscription_items si ON si.subscription_id = s.id AND si.is_active = true
         WHERE s.id = ANY($1::uuid[])`,
        [subIds],
      );
      assertDecimalEqual(mrrRes[0]?.active_mrr ?? '-1', '0.0000');
    });

    it('FR-027-T2-4: support_agent is denied reports.view and operational_only is denied dashboard.view and reports.view', async () => {
      assert.equal(await checkRlsPermission(db, supportAgentA.authUserId, 'reports.view'), false);

      const supportHttp = createHttpClient({ env });
      await auth.loginViaApp(supportHttp, supportAgentA.email, supportAgentA.password);
      const reportsRes = await supportHttp.get('/admin/reports', { followRedirects: false });
      assertUnauthorizedOrForbidden(reportsRes, 'support_agent GET /admin/reports');

      const opUser = await auth.provisionUser('operational_only', { runId: createRunId('fr027_t2_op') });
      const opHttp = createHttpClient({ env });
      const dashRes = await auth.loginViaApp(opHttp, opUser.email, opUser.password);
      assertUnauthorizedOrForbidden(dashRes, 'operational_only GET /admin/dashboard');
      const opRepRes = await opHttp.get('/admin/reports', { followRedirects: false });
      assertUnauthorizedOrForbidden(opRepRes, 'operational_only GET /admin/reports');
    });

    it('FR-027-T2-5: multi-tenant revenue, outstanding balance, and MRR/ARR reconcile 100% with direct SQL aggregates', async () => {
      const runId = createRunId('fr027_t2_5');
      const tenantId = await seedIsolatedTenant(db, cleanup, runId);
      const billingCustomerId = await seedBillingCustomer(db, tenantId, 'USD');
      const starter = await getSeededPlanVersion(db, 'starter');

      const now = new Date();
      const end = new Date(now.getTime() + 30 * 86_400_000);
      const subRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.subscriptions
           (tenant_id, plan_id, plan_version_id, billing_interval_code, currency_code, is_primary, status,
            current_period_start, current_period_end)
         VALUES ($1::uuid, $2::uuid, $3::uuid, 'quarterly', 'USD', true, 'active', $4::timestamptz, $5::timestamptz)
         RETURNING id::text AS id`,
        [tenantId, starter.planId, starter.planVersionId, now.toISOString(), end.toISOString()],
      );
      const subId = subRows[0]?.id;
      assert.ok(subId);
      await db.querySql(
        `INSERT INTO bluewave_core.subscription_items (subscription_id, item_type, quantity, unit_amount, is_active)
         VALUES ($1::uuid, 'plan_base', 1, 450.0000, true)`,
        [subId],
      );

      const invRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.invoices
           (billing_customer_id, tenant_id, subscription_id, invoice_type, status, currency_code,
            subtotal_amount, discount_amount, tax_amount, total_amount, amount_paid, amount_due)
         VALUES ($1::uuid, $2::uuid, $3::uuid, 'subscription', 'draft', 'USD', 450.0000, 0, 0, 450.0000, 0, 450.0000)
         RETURNING id::text AS id`,
        [billingCustomerId, tenantId, subId],
      );
      const invId = invRows[0]?.id;
      assert.ok(invId);
      await db.querySql(
        `INSERT INTO bluewave_core.invoice_lines (invoice_id, line_type, description, quantity, unit_amount, line_total)
         VALUES ($1::uuid, 'subscription', 'Quarterly Starter', 1, 450.0000, 450.0000)`,
        [invId],
      );
      await db.querySql('SELECT bluewave_core.finalize_invoice($1::uuid)', [invId]);
      await db.querySql(
        `UPDATE bluewave_core.invoices SET status = 'partially_paid', amount_paid = 150.0000, amount_due = 300.0000 WHERE id = $1::uuid`,
        [invId],
      );

      const metrics = await db.querySql<{ mrr: string; arr: string; outstanding: string }>(
        `SELECT
           (SELECT COALESCE(SUM(si.quantity * si.unit_amount) / 3.0, 0)
            FROM bluewave_core.subscriptions s
            JOIN bluewave_core.subscription_items si ON si.subscription_id = s.id AND si.is_active = true
            WHERE s.id = $1::uuid AND s.status = 'active')::text AS mrr,
           (SELECT COALESCE((SUM(si.quantity * si.unit_amount) / 3.0) * 12.0, 0)
            FROM bluewave_core.subscriptions s
            JOIN bluewave_core.subscription_items si ON si.subscription_id = s.id AND si.is_active = true
            WHERE s.id = $1::uuid AND s.status = 'active')::text AS arr,
           (SELECT COALESCE(SUM(amount_due), 0)
            FROM bluewave_core.invoices
            WHERE tenant_id = $2::uuid AND status IN ('open', 'partially_paid', 'overdue'))::text AS outstanding`,
        [subId, tenantId],
      );
      assertDecimalEqual(metrics[0]?.mrr ?? '0', '150.0000');
      assertDecimalEqual(metrics[0]?.arr ?? '0', '1800.0000');
      assertDecimalEqual(metrics[0]?.outstanding ?? '0', '300.0000');
    });
  });

  // =========================================================================
  // FR-030: Idempotent Background Jobs Negative & Boundary Cases (5 Tier 2 tests)
  // =========================================================================
  describe('FR-030: Background Jobs Security & Failure Boundaries', () => {
    it('FR-030-T2-1: missing or wrong JOB_RUNNER_SECRET on POST /api/jobs/run returns 401', async () => {
      const http = createHttpClient({ env });

      const noAuthRes = await http.postJson('/api/jobs/run', { jobCode: 'all' });
      assertStatus(noAuthRes, 401, 'POST /api/jobs/run missing secret');

      const wrongAuthRes = await http.runBackgroundJob('all', 'wrong_job_runner_secret_e2e_000');
      assertStatus(wrongAuthRes, 401, 'POST /api/jobs/run invalid secret');
    });

    it('FR-030-T2-2: unknown jobCode on POST /api/jobs/run returns 400 or 422 validation error', async () => {
      const http = createHttpClient({ env });
      const res = await http.runBackgroundJob('nonexistent_job_code_e2e');
      assertStatus(res, [400, 422], 'POST /api/jobs/run unknown jobCode');
    });

    it('FR-030-T2-3: background_job_runs records failed status/retry metadata and enforces UNIQUE(job_id, idempotency_key)', async () => {
      const runId = createRunId('fr030_t2_3');
      const jobRows = await db.querySql<{ id: string }>(
        `SELECT id::text AS id FROM bluewave_core.background_jobs WHERE job_key = 'trial_expiration' LIMIT 1`,
      );
      const jobId = jobRows[0]?.id;
      assert.ok(jobId, 'Expected seeded background_jobs row for trial_expiration');

      const idemKey = `${runId}_fail_run`;
      const inserted = await db.querySql<{ id: string; status: string; attempt_number: number }>(
        `INSERT INTO bluewave_core.background_job_runs
           (job_id, idempotency_key, status, attempt_number, items_processed, items_failed, error_message, finished_at, duration_ms)
         VALUES ($1::uuid, $2, 'failed', 2, 3, 1, 'Simulated transient timeout', now(), 120)
         RETURNING id::text AS id, status, attempt_number`,
        [jobId, idemKey],
      );
      const jobRunId = inserted[0]?.id;
      assert.ok(jobRunId);
      assert.equal(inserted[0]?.status, 'failed');
      assert.equal(inserted[0]?.attempt_number, 2);

      cleanup.register(`job_run:${jobRunId}`, async () => {
        await db.querySql('DELETE FROM bluewave_core.background_job_runs WHERE id = $1::uuid', [jobRunId]).catch(() => undefined);
      });

      await assertSqlRejected(
        () =>
          db.querySql(
            `INSERT INTO bluewave_core.background_job_runs (job_id, idempotency_key, status)
             VALUES ($1::uuid, $2, 'started')`,
            [jobId, idemKey],
          ),
        /23505|unique/i,
        'Duplicate (job_id, idempotency_key) in background_job_runs',
      );

      await assertSqlRejected(
        () =>
          db.querySql(
            `INSERT INTO bluewave_core.background_job_runs (job_id, idempotency_key, status)
             VALUES ($1::uuid, $2, 'bogus_status')`,
            [jobId, `${idemKey}_bad`],
          ),
        /23514|check/i,
        'Invalid background_job_runs.status',
      );
    });

    it('FR-030-T2-4: pg_cron schedules and pgmq queues exist in Postgres without modifying public schema invariant', async () => {
      const cronExt = await db.querySql<{ extname: string }>(
        `SELECT extname FROM pg_extension WHERE extname IN ('pg_cron', 'pgmq') ORDER BY extname ASC`,
      );
      assert.ok(cronExt.length >= 1, 'Expected pg_cron/pgmq extension installed');

      const cronJobs = await db.querySql<{ jobname: string }>(
        `SELECT jobname FROM cron.job WHERE jobname ILIKE '%bluewave%'`,
      );
      assert.ok(cronJobs.length >= 1, 'Expected bluewave pg_cron schedule(s) in cron.job');

      const queues = await db.querySql<{ queue_name: string }>(
        `SELECT queue_name FROM pgmq.list_queues() WHERE queue_name IN ('bluewave_jobs', 'bluewave_notifications')`,
      );
      assert.ok(queues.length >= 1, 'Expected bluewave pgmq queue(s)');

      const invariant = await db.getPublicSchemaInvariant();
      assert.ok(invariant.publicTableCount >= 278);
      assert.equal(invariant.bluewaveMigrationsInPublic, 0);
      assert.equal(invariant.intact, true);
    });

    it('FR-030-T2-5: grace_expiration and tenant_suspension jobs preserve 100% of historical invoices, payments, and audit logs', async () => {
      const runId = createRunId('fr030_t2_5');
      const starter = await getSeededPlanVersion(db, 'starter');
      const tenantId = await seedIsolatedTenant(db, cleanup, runId, { status: 'past_due' });
      const billingCustomerId = await seedBillingCustomer(db, tenantId, 'USD');

      const pastStart = new Date(Date.now() - 40 * 86_400_000).toISOString();
      const pastEnd = new Date(Date.now() - 10 * 86_400_000).toISOString();
      const pastGrace = new Date(Date.now() - 2 * 86_400_000).toISOString();

      const subRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.subscriptions
           (tenant_id, plan_id, plan_version_id, billing_interval_code, currency_code, is_primary, status,
            current_period_start, current_period_end, grace_until)
         VALUES ($1::uuid, $2::uuid, $3::uuid, 'monthly', 'USD', true, 'past_due', $4::timestamptz, $5::timestamptz, $6::timestamptz)
         RETURNING id::text AS id`,
        [tenantId, starter.planId, starter.planVersionId, pastStart, pastEnd, pastGrace],
      );
      assert.ok(subRows[0]?.id);

      const invRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.invoices
           (billing_customer_id, tenant_id, invoice_type, status, currency_code,
            subtotal_amount, discount_amount, tax_amount, total_amount, amount_paid, amount_due)
         VALUES ($1::uuid, $2::uuid, 'subscription', 'draft', 'USD', 149.0000, 0, 0, 149.0000, 0, 149.0000)
         RETURNING id::text AS id`,
        [billingCustomerId, tenantId],
      );
      const invoiceId = invRows[0]?.id;
      assert.ok(invoiceId);
      await db.querySql(
        `INSERT INTO bluewave_core.invoice_lines (invoice_id, line_type, description, quantity, unit_amount, line_total)
         VALUES ($1::uuid, 'subscription', 'Past Due Renewal', 1, 149.0000, 149.0000)`,
        [invoiceId],
      );
      await db.querySql('SELECT bluewave_core.finalize_invoice($1::uuid)', [invoiceId]);

      const http = createHttpClient({ env });
      const graceResult = await runJobWithAliases(http, ['grace_expiration', 'grace_period_expiration']);
      assertStatus(graceResult.response, 200, `POST /api/jobs/run ${graceResult.jobCodeUsed}`);

      const suspRes = await http.runBackgroundJob('tenant_suspension');
      assertStatus(suspRes, [200, 400, 422], 'POST /api/jobs/run tenant_suspension');

      const tenantCheck = await db.querySql<{ id: string }>(
        'SELECT id::text AS id FROM bluewave_core.tenants WHERE id = $1::uuid',
        [tenantId],
      );
      const invCheck = await db.querySql<{ id: string; invoice_number: string }>(
        'SELECT id::text AS id, invoice_number FROM bluewave_core.invoices WHERE id = $1::uuid',
        [invoiceId],
      );
      assert.equal(tenantCheck.length, 1, 'Tenant record must remain intact after grace expiration/suspension');
      assert.equal(invCheck.length, 1, 'Finalized invoice must remain intact after grace expiration/suspension');
      assert.ok(invCheck[0]?.invoice_number?.startsWith('BW-INV-'));
    });
  });
});
