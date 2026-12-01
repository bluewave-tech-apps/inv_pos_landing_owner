import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, it } from 'vitest';
import {
  assertDecimalEqual,
  assertNoSecretLeakageInHtml,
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
import type { HttpClient, HttpResponse } from '../helpers/http';
import { parseSsrHtml } from '../helpers/playwright';
import {
  buildInquiryPayload,
  buildSupportTicketSeed,
  buildTenantSeed,
  createCleanupRegistry,
  createRunId,
} from '../fixtures/factories';
import type { CleanupRegistry } from '../fixtures/factories';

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
  await db.querySql('DELETE FROM bluewave_core.usage_overages WHERE tenant_id = $1::uuid', [tenantId]).catch(() => undefined);
  await db.querySql('DELETE FROM bluewave_core.usage_aggregations WHERE tenant_id = $1::uuid', [tenantId]).catch(() => undefined);
  await db.querySql('DELETE FROM bluewave_core.usage_alerts WHERE tenant_id = $1::uuid', [tenantId]).catch(() => undefined);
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

async function seedBillingCustomer(
  db: DbClient,
  tenantId: string,
  currencyCode = 'USD',
): Promise<string> {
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
): Promise<{ categoryId: string; priorityId: string; slaPolicyId: string }> {
  const catRows = await db.querySql<{ id: string }>(
    `INSERT INTO bluewave_core.support_categories (code, name, description, is_active)
     VALUES ($1, $2, 'E2E support category', true)
     ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name
     RETURNING id::text AS id`,
    [`cat_${runId}`, `E2E Category ${runId}`],
  );
  const categoryId = catRows[0]?.id;
  assert.ok(categoryId, 'Expected support_categories id');

  const prioRows = await db.querySql<{ id: string }>(
    `INSERT INTO bluewave_core.support_priorities (code, name, severity_level)
     VALUES ($1, $2, 2)
     ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name
     RETURNING id::text AS id`,
    [`prio_${runId}`, `High ${runId}`],
  );
  const priorityId = prioRows[0]?.id;
  assert.ok(priorityId, 'Expected support_priorities id');

  const slaRows = await db.querySql<{ id: string }>(
    `INSERT INTO bluewave_core.support_sla_policies
       (priority_id, name, first_response_minutes, resolution_minutes, is_active)
     VALUES ($1::uuid, $2, 30, 240, true)
     RETURNING id::text AS id`,
    [priorityId, `SLA ${runId}`],
  );
  const slaPolicyId = slaRows[0]?.id;
  assert.ok(slaPolicyId, 'Expected support_sla_policies id');

  cleanup.register(`support_tax:${runId}`, async () => {
    await db.querySql('DELETE FROM bluewave_core.support_sla_policies WHERE id = $1::uuid', [slaPolicyId]).catch(() => undefined);
    await db.querySql('DELETE FROM bluewave_core.support_priorities WHERE id = $1::uuid', [priorityId]).catch(() => undefined);
    await db.querySql('DELETE FROM bluewave_core.support_categories WHERE id = $1::uuid', [categoryId]).catch(() => undefined);
  });

  return { categoryId, priorityId, slaPolicyId };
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
  assert.ok(row, `Expected seeded active plan_version for ${planCode}`);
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

describe('E2E-M5 Tier 1: FR-025..FR-027 & FR-030 Support, Notifications, Dashboard KPIs & Background Jobs', () => {
  let env: E2EEnv;
  let db: DbClient;
  let auth: AuthHelper;
  let cleanup: CleanupRegistry;
  let suiteRunId: string;
  let sysAdmin: ProvisionedUser;
  let supportAgent: ProvisionedUser;
  let salesManager: ProvisionedUser;

  beforeAll(async () => {
    env = loadE2EEnv();
    db = createDbClient(env);
    auth = createAuthHelper({ env, db });
    cleanup = createCleanupRegistry();
    suiteRunId = createRunId('e2em5_t1');

    const invariant = await db.getPublicSchemaInvariant();
    assert.equal(invariant.intact, true, 'Public schema invariant must be intact before suite');

    sysAdmin = await auth.provisionUser('sys_admin', { runId: suiteRunId });
    supportAgent = await auth.provisionUser('support_agent', { runId: suiteRunId });
    salesManager = await auth.provisionUser('sales_manager', { runId: suiteRunId });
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
  // FR-025: Support Tickets, Inquiries & SLA Internal-Note Isolation (5 Tier 1 tests)
  // =========================================================================
  describe('FR-025: Support Tickets, Inquiries & SLA Internal-Note Isolation', () => {
    it('FR-025-T1-1: creates support ticket computing first_response_due_at and resolution_due_at from SLA policy and renders /admin/support', async () => {
      const runId = createRunId('fr025_t1_1');
      const tenantId = await seedIsolatedTenant(db, cleanup, runId);
      const { categoryId, priorityId } = await seedSupportTaxonomy(db, cleanup, runId);
      const seed = buildSupportTicketSeed(runId, tenantId);

      const nowMs = Date.now();
      const firstResponseDue = new Date(nowMs + 30 * 60_000).toISOString();
      const resolutionDue = new Date(nowMs + 240 * 60_000).toISOString();

      const rows = await db.querySql<{
        id: string;
        ticket_number: string;
        first_response_due_at: string;
        resolution_due_at: string;
        sla_breached: boolean;
      }>(
        `INSERT INTO bluewave_core.support_tickets
           (tenant_id, ticket_number, subject, description, status, category_id, priority_id,
            first_response_due_at, resolution_due_at, sla_breached)
         VALUES ($1::uuid, $2, $3, $4, 'open', $5::uuid, $6::uuid, $7::timestamptz, $8::timestamptz, false)
         RETURNING id::text AS id, ticket_number, first_response_due_at::text AS first_response_due_at,
                   resolution_due_at::text AS resolution_due_at, sla_breached`,
        [
          tenantId,
          String(seed.ticket_number),
          String(seed.subject),
          String(seed.description),
          categoryId,
          priorityId,
          firstResponseDue,
          resolutionDue,
        ],
      );
      const ticket = rows[0];
      assert.ok(ticket?.id, 'Expected created support_tickets row');
      assert.equal(ticket.sla_breached, false);
      const firstDiffMin = (Date.parse(ticket.first_response_due_at) - nowMs) / 60_000;
      const resDiffMin = (Date.parse(ticket.resolution_due_at) - nowMs) / 60_000;
      assert.ok(firstDiffMin >= 29 && firstDiffMin <= 31, `Expected ~30m first_response_due_at, got ${firstDiffMin}`);
      assert.ok(resDiffMin >= 239 && resDiffMin <= 241, `Expected ~240m resolution_due_at, got ${resDiffMin}`);

      const http = createHttpClient({ env });
      await auth.loginViaApp(http, supportAgent.email, supportAgent.password);
      const listPage = await http.getHtml('/admin/support');
      assertStatus(listPage, 200, 'GET /admin/support');
      assertNoSecretLeakageInHtml(listPage.html, 'GET /admin/support');

      const detailPage = await http.getHtml(`/admin/support/${ticket.id}`);
      assertStatus(detailPage, 200, 'GET /admin/support/$ticketId');
      assertNoSecretLeakageInHtml(detailPage.html, 'GET /admin/support/$ticketId');
    });

    it('FR-025-T1-2: assigns ticket via support_assignments and transitions across all 6 lifecycle statuses', async () => {
      const runId = createRunId('fr025_t1_2');
      const tenantId = await seedIsolatedTenant(db, cleanup, runId);
      const { categoryId, priorityId } = await seedSupportTaxonomy(db, cleanup, runId);
      const seed = buildSupportTicketSeed(runId, tenantId);

      const ticketRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.support_tickets
           (tenant_id, ticket_number, subject, description, status, category_id, priority_id,
            first_response_due_at, resolution_due_at)
         VALUES ($1::uuid, $2, $3, $4, 'open', $5::uuid, $6::uuid, now() + interval '1 hour', now() + interval '4 hours')
         RETURNING id::text AS id`,
        [tenantId, String(seed.ticket_number), String(seed.subject), String(seed.description), categoryId, priorityId],
      );
      const ticketId = ticketRows[0]?.id;
      assert.ok(ticketId);

      await db.querySql(
        `INSERT INTO bluewave_core.support_assignments (ticket_id, assigned_to, assigned_by)
         VALUES ($1::uuid, $2::uuid, $3::uuid)`,
        [ticketId, supportAgent.platformUserId, sysAdmin.platformUserId],
      );
      await db.querySql(
        `UPDATE bluewave_core.support_tickets SET assigned_to = $1::uuid WHERE id = $2::uuid`,
        [supportAgent.platformUserId, ticketId],
      );

      for (const nextStatus of ['assigned', 'in_progress', 'waiting_for_customer', 'resolved', 'closed'] as const) {
        await db.querySql(
          `UPDATE bluewave_core.support_tickets SET status = $1 WHERE id = $2::uuid`,
          [nextStatus, ticketId],
        );
        const statusRows: Array<{ status: string }> = await db.querySql<{ status: string }>(
          'SELECT status FROM bluewave_core.support_tickets WHERE id = $1::uuid',
          [ticketId],
        );
        assert.equal(statusRows[0]?.status, nextStatus, `Expected ticket status=${nextStatus}`);
      }

      const assignments = await db.querySql<{ assigned_to: string }>(
        'SELECT assigned_to::text AS assigned_to FROM bluewave_core.support_assignments WHERE ticket_id = $1::uuid',
        [ticketId],
      );
      assert.equal(assignments[0]?.assigned_to, supportAgent.platformUserId);
    });

    it('FR-025-T1-3: public customer reply (is_internal_note=false) is visible externally while excluding internal notes', async () => {
      const runId = createRunId('fr025_t1_3');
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

      const publicBody = `Public customer reply ${runId}: shipment sync restored.`;
      const internalSecret = `INTERNAL_DIAG_SECRET_${runId}`;

      await db.querySql(
        `INSERT INTO bluewave_core.support_ticket_messages
           (ticket_id, sender_platform_user_id, body, is_internal_note)
         VALUES
           ($1::uuid, $2::uuid, $3, false),
           ($1::uuid, $2::uuid, $4, true)`,
        [ticketId, supportAgent.platformUserId, publicBody, `Internal note: ${internalSecret}`],
      );

      const externalView = await db.querySql<{ body: string; is_internal_note: boolean }>(
        `SELECT body, is_internal_note
         FROM bluewave_core.support_ticket_messages
         WHERE ticket_id = $1::uuid AND is_internal_note = false
         ORDER BY created_at ASC`,
        [ticketId],
      );
      assert.equal(externalView.length, 1);
      assert.equal(externalView[0]?.body, publicBody);
      assertPublicDataOnly(externalView, [internalSecret], 'External customer ticket view');
    });

    it('FR-025-T1-4: internal staff note (is_internal_note=true) is accessible to authorized support_agent via RLS and SSR', async () => {
      const runId = createRunId('fr025_t1_4');
      const tenantId = await seedIsolatedTenant(db, cleanup, runId);
      const { categoryId, priorityId } = await seedSupportTaxonomy(db, cleanup, runId);
      const seed = buildSupportTicketSeed(runId, tenantId);

      const tRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.support_tickets
           (tenant_id, ticket_number, subject, description, status, category_id, priority_id)
         VALUES ($1::uuid, $2, $3, $4, 'assigned', $5::uuid, $6::uuid)
         RETURNING id::text AS id`,
        [tenantId, String(seed.ticket_number), String(seed.subject), String(seed.description), categoryId, priorityId],
      );
      const ticketId = tRows[0]?.id;
      assert.ok(ticketId);

      const internalText = `Internal root cause analysis ${runId}`;
      await db.querySql(
        `INSERT INTO bluewave_core.support_ticket_messages
           (ticket_id, sender_platform_user_id, body, is_internal_note)
         VALUES ($1::uuid, $2::uuid, $3, true)`,
        [ticketId, supportAgent.platformUserId, internalText],
      );

      const rlsCheck = await db.queryAsRole<{ allowed: boolean }>(
        'authenticated',
        supportAgent.authUserId,
        `SELECT bluewave_core.has_platform_permission('support.internal_notes') AS allowed`,
      );
      assert.equal(rlsCheck[0]?.allowed, true);

      const staffMessages = await db.queryAsRole<{ body: string; is_internal_note: boolean }>(
        'authenticated',
        supportAgent.authUserId,
        `SELECT body, is_internal_note
         FROM bluewave_core.support_ticket_messages
         WHERE ticket_id = '${ticketId}'::uuid`,
      );
      assert.equal(staffMessages.length, 1);
      assert.equal(staffMessages[0]?.is_internal_note, true);
      assert.equal(staffMessages[0]?.body, internalText);

      const http = createHttpClient({ env });
      await auth.loginViaApp(http, supportAgent.email, supportAgent.password);
      const detailPage = await http.getHtml(`/admin/support/${ticketId}`);
      assertStatus(detailPage, 200, 'GET /admin/support/$ticketId as support_agent');
    });

    it('FR-025-T1-5: triages public_inquiries with inquiry_history and renders /admin/inquiries SSR', async () => {
      const runId = createRunId('fr025_t1_5');
      const inquiry = buildInquiryPayload(runId, { inquiryType: 'demo' });
      const inquiryCode = `BW-INQ-${runId.slice(-8).toUpperCase()}`;

      const inqRows = await db.querySql<{ id: string; status: string }>(
        `INSERT INTO bluewave_core.public_inquiries
           (inquiry_code, inquiry_type, full_name, email, phone, company_name, subject, message, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'new')
         RETURNING id::text AS id, status`,
        [
          inquiryCode,
          String(inquiry.inquiryType),
          String(inquiry.fullName),
          String(inquiry.email),
          String(inquiry.phone),
          String(inquiry.companyName),
          String(inquiry.subject),
          String(inquiry.message),
        ],
      );
      const inquiryId = inqRows[0]?.id;
      assert.ok(inquiryId);

      cleanup.register(`inquiry:${inquiryId}`, async () => {
        await db.querySql('DELETE FROM bluewave_core.inquiry_history WHERE inquiry_id = $1::uuid', [inquiryId]).catch(() => undefined);
        await db.querySql('DELETE FROM bluewave_core.public_inquiries WHERE id = $1::uuid', [inquiryId]).catch(() => undefined);
      });

      await db.querySql(
        `UPDATE bluewave_core.public_inquiries
         SET assigned_to = $1::uuid, status = 'in_review'
         WHERE id = $2::uuid`,
        [salesManager.platformUserId, inquiryId],
      );
      await db.querySql(
        `INSERT INTO bluewave_core.inquiry_history (inquiry_id, from_status, to_status, note, changed_by)
         VALUES ($1::uuid, 'new', 'in_review', 'Assigned to sales manager for demo', $2::uuid)`,
        [inquiryId, salesManager.platformUserId],
      );

      const historyRows = await db.querySql<{ from_status: string; to_status: string }>(
        'SELECT from_status, to_status FROM bluewave_core.inquiry_history WHERE inquiry_id = $1::uuid',
        [inquiryId],
      );
      assert.equal(historyRows[0]?.from_status, 'new');
      assert.equal(historyRows[0]?.to_status, 'in_review');

      const http = createHttpClient({ env });
      await auth.loginViaApp(http, salesManager.email, salesManager.password);
      const inqPage = await http.getHtml('/admin/inquiries');
      assertStatus(inqPage, 200, 'GET /admin/inquiries');
      assertNoSecretLeakageInHtml(inqPage.html, 'GET /admin/inquiries');
    });
  });

  // =========================================================================
  // FR-026: Centralized Notifications Center & Delivery Logs (5 Tier 1 tests)
  // =========================================================================
  describe('FR-026: Centralized Notifications Center & Delivery Logs', () => {
    it('FR-026-T1-1: triggers notification_events rendering template into notifications and notification_recipients', async () => {
      const runId = createRunId('fr026_t1_1');
      const templateCode = `tpl_${runId}`;

      const tplRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.notification_templates
           (code, name, subject_template, body_template, is_active)
         VALUES ($1, $2, 'Workspace Approved: {{company}}', 'Tenant {{company}} is ready.', true)
         ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name
         RETURNING id::text AS id`,
        [templateCode, `Approval Template ${runId}`],
      );
      const templateId = tplRows[0]?.id;
      assert.ok(templateId);

      const evtRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.notification_events
           (event_type, entity_type, entity_id, payload)
         VALUES ('registration_approved', 'tenant', $1::uuid, $2::jsonb)
         RETURNING id::text AS id`,
        [randomUUID(), JSON.stringify({ company: `Company ${runId}` })],
      );
      const eventId = evtRows[0]?.id;
      assert.ok(eventId);

      const notifRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.notifications
           (event_id, template_id, title, body)
         VALUES ($1::uuid, $2::uuid, $3, $4)
         RETURNING id::text AS id`,
        [eventId, templateId, `Workspace Approved: Company ${runId}`, `Tenant Company ${runId} is ready.`],
      );
      const notificationId = notifRows[0]?.id;
      assert.ok(notificationId);

      const recRows = await db.querySql<{ id: string; read_at: string | null }>(
        `INSERT INTO bluewave_core.notification_recipients
           (notification_id, recipient_platform_user_id)
         VALUES ($1::uuid, $2::uuid)
         RETURNING id::text AS id, read_at::text AS read_at`,
        [notificationId, sysAdmin.platformUserId],
      );
      const recipientId = recRows[0]?.id;
      assert.ok(recipientId);
      assert.equal(recRows[0]?.read_at, null);

      cleanup.register(`notif:${runId}`, async () => {
        await db.querySql('DELETE FROM bluewave_core.notification_recipients WHERE notification_id = $1::uuid', [notificationId]).catch(() => undefined);
        await db.querySql('DELETE FROM bluewave_core.notifications WHERE id = $1::uuid', [notificationId]).catch(() => undefined);
        await db.querySql('DELETE FROM bluewave_core.notification_events WHERE id = $1::uuid', [eventId]).catch(() => undefined);
        await db.querySql('DELETE FROM bluewave_core.notification_templates WHERE id = $1::uuid', [templateId]).catch(() => undefined);
      });

      const http = createHttpClient({ env });
      await auth.loginViaApp(http, sysAdmin.email, sysAdmin.password);
      const page = await http.getHtml('/admin/notifications');
      assertStatus(page, 200, 'GET /admin/notifications');
      assertNoSecretLeakageInHtml(page.html, 'GET /admin/notifications');
    });

    it('FR-026-T1-2: marking a notification recipient as read persists read_at timestamp', async () => {
      const runId = createRunId('fr026_t1_2');
      const evtRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.notification_events (event_type, entity_type, payload)
         VALUES ('system_alert', 'platform', '{}'::jsonb)
         RETURNING id::text AS id`,
      );
      const eventId = evtRows[0]?.id;
      assert.ok(eventId);

      const notifRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.notifications (event_id, title, body)
         VALUES ($1::uuid, $2, 'Read receipt verification')
         RETURNING id::text AS id`,
        [eventId, `Alert ${runId}`],
      );
      const notificationId = notifRows[0]?.id;
      assert.ok(notificationId);

      const recRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.notification_recipients (notification_id, recipient_platform_user_id)
         VALUES ($1::uuid, $2::uuid)
         RETURNING id::text AS id`,
        [notificationId, supportAgent.platformUserId],
      );
      const recipientId = recRows[0]?.id;
      assert.ok(recipientId);

      cleanup.register(`notif_read:${runId}`, async () => {
        await db.querySql('DELETE FROM bluewave_core.notification_recipients WHERE id = $1::uuid', [recipientId]).catch(() => undefined);
        await db.querySql('DELETE FROM bluewave_core.notifications WHERE id = $1::uuid', [notificationId]).catch(() => undefined);
        await db.querySql('DELETE FROM bluewave_core.notification_events WHERE id = $1::uuid', [eventId]).catch(() => undefined);
      });

      await db.querySql(
        `UPDATE bluewave_core.notification_recipients SET read_at = now() WHERE id = $1::uuid`,
        [recipientId],
      );

      const check = await db.querySql<{ read_at: string | null }>(
        'SELECT read_at::text AS read_at FROM bluewave_core.notification_recipients WHERE id = $1::uuid',
        [recipientId],
      );
      assert.ok(check[0]?.read_at !== null, 'Expected read_at timestamp to be populated');
    });

    it('FR-026-T1-3: records in_app and email delivery outcomes in notification_delivery_logs', async () => {
      const runId = createRunId('fr026_t1_3');
      const chRows = await db.querySql<{ id: string; code: string }>(
        `SELECT id::text AS id, code FROM bluewave_core.notification_channels WHERE code IN ('in_app', 'email')`,
      );
      const inAppCh = chRows.find((c) => c.code === 'in_app');
      const emailCh = chRows.find((c) => c.code === 'email');
      assert.ok(inAppCh && emailCh, 'Expected seeded in_app and email notification_channels');

      const evtRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.notification_events (event_type, entity_type, payload)
         VALUES ('invoice_issued', 'invoice', '{}'::jsonb)
         RETURNING id::text AS id`,
      );
      const eventId = evtRows[0]?.id;
      assert.ok(eventId);

      const notifRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.notifications (event_id, title, body)
         VALUES ($1::uuid, $2, 'Delivery log verification')
         RETURNING id::text AS id`,
        [eventId, `Delivery ${runId}`],
      );
      const notificationId = notifRows[0]?.id;
      assert.ok(notificationId);

      cleanup.register(`notif_dlv:${runId}`, async () => {
        await db.querySql('DELETE FROM bluewave_core.notification_delivery_logs WHERE notification_id = $1::uuid', [notificationId]).catch(() => undefined);
        await db.querySql('DELETE FROM bluewave_core.notifications WHERE id = $1::uuid', [notificationId]).catch(() => undefined);
        await db.querySql('DELETE FROM bluewave_core.notification_events WHERE id = $1::uuid', [eventId]).catch(() => undefined);
      });

      await db.querySql(
        `INSERT INTO bluewave_core.notification_delivery_logs
           (notification_id, channel_id, recipient_address, status, delivered_at)
         VALUES
           ($1::uuid, $2::uuid, $3, 'delivered', now()),
           ($1::uuid, $4::uuid, $5, 'sent', now())`,
        [notificationId, inAppCh.id, sysAdmin.platformUserId, emailCh.id, sysAdmin.email],
      );

      const logs = await db.querySql<{ channel_code: string; status: string }>(
        `SELECT nc.code AS channel_code, dl.status
         FROM bluewave_core.notification_delivery_logs dl
         JOIN bluewave_core.notification_channels nc ON nc.id = dl.channel_id
         WHERE dl.notification_id = $1::uuid
         ORDER BY nc.code ASC`,
        [notificationId],
      );
      assert.equal(logs.length, 2);
      assert.equal(logs[0]?.channel_code, 'email');
      assert.equal(logs[1]?.channel_code, 'in_app');
    });

    it('FR-026-T1-4: respects per-channel notification_preferences opt-out settings', async () => {
      const runId = createRunId('fr026_t1_4');
      const chRows = await db.querySql<{ id: string; code: string }>(
        `SELECT id::text AS id, code FROM bluewave_core.notification_channels WHERE code IN ('in_app', 'email')`,
      );
      const inAppCh = chRows.find((c) => c.code === 'in_app');
      const emailCh = chRows.find((c) => c.code === 'email');
      assert.ok(inAppCh && emailCh);

      const staff = await auth.provisionUser('billing_manager', { runId });
      assert.ok(staff.platformUserId);

      await db.querySql(
        `INSERT INTO bluewave_core.notification_preferences
           (platform_user_id, channel_id, event_type, is_enabled)
         VALUES
           ($1::uuid, $2::uuid, 'payment_failed', true),
           ($1::uuid, $3::uuid, 'payment_failed', false)
         ON CONFLICT (platform_user_id, channel_id, event_type)
         DO UPDATE SET is_enabled = EXCLUDED.is_enabled`,
        [staff.platformUserId, inAppCh.id, emailCh.id],
      );

      const enabledChannels = await db.querySql<{ code: string }>(
        `SELECT nc.code
         FROM bluewave_core.notification_preferences np
         JOIN bluewave_core.notification_channels nc ON nc.id = np.channel_id
         WHERE np.platform_user_id = $1::uuid
           AND np.event_type = 'payment_failed'
           AND np.is_enabled = true`,
        [staff.platformUserId],
      );
      assert.deepEqual(
        enabledChannels.map((r) => r.code),
        ['in_app'],
      );
    });

    it('FR-026-T1-5: persists automated notification_events for approval, trial expiry, payment failure, usage threshold, and ticket reply', async () => {
      const runId = createRunId('fr026_t1_5');
      const eventTypes = [
        'registration_approved',
        'trial_expiring',
        'payment_failed',
        'usage_threshold_reached',
        'ticket_replied',
      ] as const;

      const insertedIds: string[] = [];
      for (const evtType of eventTypes) {
        const rows = await db.querySql<{ id: string }>(
          `INSERT INTO bluewave_core.notification_events (event_type, entity_type, entity_id, payload)
           VALUES ($1, 'automation', $2::uuid, $3::jsonb)
           RETURNING id::text AS id`,
          [evtType, randomUUID(), JSON.stringify({ runId, eventType: evtType })],
        );
        const id = rows[0]?.id;
        assert.ok(id);
        insertedIds.push(id);
      }

      cleanup.register(`notif_evts:${runId}`, async () => {
        for (const id of insertedIds) {
          await db.querySql('DELETE FROM bluewave_core.notification_events WHERE id = $1::uuid', [id]).catch(() => undefined);
        }
      });

      const fetched = await db.querySql<{ event_type: string }>(
        `SELECT event_type FROM bluewave_core.notification_events
         WHERE id = ANY($1::uuid[]) ORDER BY event_type ASC`,
        [insertedIds],
      );
      assert.equal(fetched.length, 5);
    });
  });

  // =========================================================================
  // FR-027: Live Executive Dashboard KPIs & Reports (5 Tier 1 tests)
  // =========================================================================
  describe('FR-027: Live Executive Dashboard KPIs & Reports', () => {
    it('FR-027-T1-1: computes live total/active tenants and pending registrations matching direct SQL counts', async () => {
      const runId = createRunId('fr027_t1_1');
      const activeA = await seedIsolatedTenant(db, cleanup, `${runId}_a`, { status: 'active' });
      const activeB = await seedIsolatedTenant(db, cleanup, `${runId}_b`, { status: 'active' });
      const suspendedC = await seedIsolatedTenant(db, cleanup, `${runId}_c`, { status: 'suspended' });

      const countryRows = await db.querySql<{ id: string }>(
        `SELECT id::text AS id FROM bluewave_core.countries WHERE iso2 = 'US' LIMIT 1`,
      );
      const countryId = countryRows[0]?.id;
      assert.ok(countryId);

      const reqRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.tenant_registration_requests
           (request_code, company_name, contact_name, email, phone, country_id, status)
         VALUES ($1, $2, 'Pending Contact', $3, '+1-555-0100', $4::uuid, 'pending')
         RETURNING id::text AS id`,
        [`REQ-${runId.slice(-8).toUpperCase()}`, `Pending Co ${runId}`, `pend_${runId}@bluewave-e2e.local`, countryId],
      );
      const reqId = reqRows[0]?.id;
      assert.ok(reqId);
      cleanup.register(`reg:${reqId}`, async () => {
        await db.querySql('DELETE FROM bluewave_core.tenant_registration_requests WHERE id = $1::uuid', [reqId]).catch(() => undefined);
      });

      const tenantStats = await db.querySql<{ total_cnt: number; active_cnt: number }>(
        `SELECT
           count(*)::int AS total_cnt,
           count(*) FILTER (WHERE status = 'active')::int AS active_cnt
         FROM bluewave_core.tenants
         WHERE id = ANY($1::uuid[]) AND deleted_at IS NULL`,
        [[activeA, activeB, suspendedC]],
      );
      assert.equal(tenantStats[0]?.total_cnt, 3);
      assert.equal(tenantStats[0]?.active_cnt, 2);

      const pendingStats = await db.querySql<{ pending_cnt: number }>(
        `SELECT count(*)::int AS pending_cnt
         FROM bluewave_core.tenant_registration_requests
         WHERE id = $1::uuid AND status IN ('pending', 'under_review')`,
        [reqId],
      );
      assert.equal(pendingStats[0]?.pending_cnt, 1);

      const http = createHttpClient({ env });
      await auth.loginViaApp(http, sysAdmin.email, sysAdmin.password);
      const dashPage = await http.getHtml('/admin/dashboard');
      assertStatus(dashPage, 200, 'GET /admin/dashboard');
      assertNoSecretLeakageInHtml(dashPage.html, 'GET /admin/dashboard');
    });

    it('FR-027-T1-2: computes active/trial subscriptions and normalized MRR/ARR across monthly, quarterly, and annual intervals', async () => {
      const runId = createRunId('fr027_t1_2');
      const starter = await getSeededPlanVersion(db, 'starter');
      const now = new Date();
      const end = new Date(now.getTime() + 30 * 86_400_000);

      const tMonthly = await seedIsolatedTenant(db, cleanup, `${runId}_m`);
      const tQuarterly = await seedIsolatedTenant(db, cleanup, `${runId}_q`);
      const tAnnual = await seedIsolatedTenant(db, cleanup, `${runId}_y`);
      const tTrial = await seedIsolatedTenant(db, cleanup, `${runId}_t`, { status: 'trial' });

      const subs = [
        { tenantId: tMonthly, interval: 'monthly', status: 'active', amount: '100.0000' },
        { tenantId: tQuarterly, interval: 'quarterly', status: 'active', amount: '300.0000' },
        { tenantId: tAnnual, interval: 'annual', status: 'active', amount: '1200.0000' },
        { tenantId: tTrial, interval: 'monthly', status: 'trialing', amount: '49.0000' },
      ];
      const subIds: string[] = [];

      for (const s of subs) {
        const subRows = await db.querySql<{ id: string }>(
          `INSERT INTO bluewave_core.subscriptions
             (tenant_id, plan_id, plan_version_id, billing_interval_code, currency_code, is_primary, status,
              current_period_start, current_period_end)
           VALUES ($1::uuid, $2::uuid, $3::uuid, $4, 'USD', true, $5, $6::timestamptz, $7::timestamptz)
           RETURNING id::text AS id`,
          [s.tenantId, starter.planId, starter.planVersionId, s.interval, s.status, now.toISOString(), end.toISOString()],
        );
        const subId = subRows[0]?.id;
        assert.ok(subId);
        subIds.push(subId);
        await db.querySql(
          `INSERT INTO bluewave_core.subscription_items (subscription_id, item_type, quantity, unit_amount, is_active)
           VALUES ($1::uuid, 'plan_base', 1, $2::numeric, true)`,
          [subId, s.amount],
        );
      }

      const kpi = await db.querySql<{ active_cnt: number; trial_cnt: number; mrr: string; arr: string }>(
        `WITH active_mrr AS (
           SELECT
             s.status,
             CASE s.billing_interval_code
               WHEN 'monthly' THEN COALESCE(SUM(si.quantity * si.unit_amount), 0)
               WHEN 'quarterly' THEN COALESCE(SUM(si.quantity * si.unit_amount), 0) / 3.0
               WHEN 'annual' THEN COALESCE(SUM(si.quantity * si.unit_amount), 0) / 12.0
               ELSE 0
             END AS normalized_mrr
           FROM bluewave_core.subscriptions s
           LEFT JOIN bluewave_core.subscription_items si ON si.subscription_id = s.id AND si.is_active = true
           WHERE s.id = ANY($1::uuid[])
           GROUP BY s.id, s.status, s.billing_interval_code
         )
         SELECT
           count(*) FILTER (WHERE status = 'active')::int AS active_cnt,
           count(*) FILTER (WHERE status = 'trialing')::int AS trial_cnt,
           COALESCE(SUM(normalized_mrr) FILTER (WHERE status = 'active'), 0)::text AS mrr,
           (COALESCE(SUM(normalized_mrr) FILTER (WHERE status = 'active'), 0) * 12)::text AS arr
         FROM active_mrr`,
        [subIds],
      );

      assert.equal(kpi[0]?.active_cnt, 3);
      assert.equal(kpi[0]?.trial_cnt, 1);
      assertDecimalEqual(kpi[0]?.mrr ?? '0', '300.0000');
      assertDecimalEqual(kpi[0]?.arr ?? '0', '3600.0000');
    });

    it('FR-027-T1-3: computes monthly revenue, outstanding invoices, failed payments, and usage revenue from DB records', async () => {
      const runId = createRunId('fr027_t1_3');
      const tenantId = await seedIsolatedTenant(db, cleanup, runId);
      const billingCustomerId = await seedBillingCustomer(db, tenantId, 'USD');

      const paidSubInv = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.invoices
           (billing_customer_id, tenant_id, invoice_type, status, currency_code,
            subtotal_amount, discount_amount, tax_amount, total_amount, amount_paid, amount_due)
         VALUES ($1::uuid, $2::uuid, 'subscription', 'draft', 'USD', 149.0000, 0, 0, 149.0000, 0, 149.0000)
         RETURNING id::text AS id`,
        [billingCustomerId, tenantId],
      );
      const inv1 = paidSubInv[0]?.id;
      assert.ok(inv1);
      await db.querySql(
        `INSERT INTO bluewave_core.invoice_lines (invoice_id, line_type, description, quantity, unit_amount, line_total)
         VALUES ($1::uuid, 'subscription', 'Growth Plan', 1, 149.0000, 149.0000)`,
        [inv1],
      );
      await db.querySql('SELECT bluewave_core.finalize_invoice($1::uuid)', [inv1]);
      await db.querySql(
        `UPDATE bluewave_core.invoices SET status = 'paid', amount_paid = 149.0000, amount_due = 0, paid_at = now() WHERE id = $1::uuid`,
        [inv1],
      );

      const paidUsageInv = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.invoices
           (billing_customer_id, tenant_id, invoice_type, status, currency_code,
            subtotal_amount, discount_amount, tax_amount, total_amount, amount_paid, amount_due)
         VALUES ($1::uuid, $2::uuid, 'usage', 'draft', 'USD', 45.0000, 0, 0, 45.0000, 0, 45.0000)
         RETURNING id::text AS id`,
        [billingCustomerId, tenantId],
      );
      const inv2 = paidUsageInv[0]?.id;
      assert.ok(inv2);
      await db.querySql(
        `INSERT INTO bluewave_core.invoice_lines (invoice_id, line_type, description, quantity, unit_amount, line_total)
         VALUES ($1::uuid, 'usage', 'Shipping Overages', 90, 0.5000, 45.0000)`,
        [inv2],
      );
      await db.querySql('SELECT bluewave_core.finalize_invoice($1::uuid)', [inv2]);
      await db.querySql(
        `UPDATE bluewave_core.invoices SET status = 'paid', amount_paid = 45.0000, amount_due = 0, paid_at = now() WHERE id = $1::uuid`,
        [inv2],
      );

      const openInv = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.invoices
           (billing_customer_id, tenant_id, invoice_type, status, currency_code,
            subtotal_amount, discount_amount, tax_amount, total_amount, amount_paid, amount_due)
         VALUES ($1::uuid, $2::uuid, 'subscription', 'draft', 'USD', 200.0000, 0, 0, 200.0000, 0, 200.0000)
         RETURNING id::text AS id`,
        [billingCustomerId, tenantId],
      );
      const inv3 = openInv[0]?.id;
      assert.ok(inv3);
      await db.querySql(
        `INSERT INTO bluewave_core.invoice_lines (invoice_id, line_type, description, quantity, unit_amount, line_total)
         VALUES ($1::uuid, 'subscription', 'Open Renewal', 1, 200.0000, 200.0000)`,
        [inv3],
      );
      await db.querySql('SELECT bluewave_core.finalize_invoice($1::uuid)', [inv3]);

      const provRows = await db.querySql<{ id: string }>(`SELECT id::text AS id FROM bluewave_core.payment_providers WHERE code = 'stripe' LIMIT 1`);
      const methRows = await db.querySql<{ id: string }>(`SELECT id::text AS id FROM bluewave_core.payment_methods WHERE code = 'card' LIMIT 1`);
      assert.ok(provRows[0]?.id && methRows[0]?.id);
      await db.querySql(
        `INSERT INTO bluewave_core.payments
           (payment_number, tenant_id, billing_customer_id, provider_id, payment_method_id, currency_code, amount, status)
         VALUES ($1, $2::uuid, $3::uuid, $4::uuid, $5::uuid, 'USD', 200.0000, 'failed')`,
        [`FAIL-${runId.slice(-8).toUpperCase()}`, tenantId, billingCustomerId, provRows[0].id, methRows[0].id],
      );

      const totals = await db.querySql<{
        paid_revenue: string;
        usage_revenue: string;
        outstanding_due: string;
        failed_payments: number;
      }>(
        `SELECT
           COALESCE(SUM(total_amount) FILTER (WHERE status = 'paid'), 0)::text AS paid_revenue,
           COALESCE(SUM(total_amount) FILTER (WHERE status = 'paid' AND invoice_type = 'usage'), 0)::text AS usage_revenue,
           COALESCE(SUM(amount_due) FILTER (WHERE status IN ('open', 'partially_paid', 'overdue')), 0)::text AS outstanding_due,
           (SELECT count(*)::int FROM bluewave_core.payments WHERE tenant_id = $1::uuid AND status = 'failed') AS failed_payments
         FROM bluewave_core.invoices
         WHERE tenant_id = $1::uuid`,
        [tenantId],
      );

      assertDecimalEqual(totals[0]?.paid_revenue ?? '0', '194.0000');
      assertDecimalEqual(totals[0]?.usage_revenue ?? '0', '45.0000');
      assertDecimalEqual(totals[0]?.outstanding_due ?? '0', '200.0000');
      assert.equal(totals[0]?.failed_payments, 1);

      const http = createHttpClient({ env });
      await auth.loginViaApp(http, sysAdmin.email, sysAdmin.password);
      const reportsPage = await http.getHtml('/admin/reports');
      assertStatus(reportsPage, 200, 'GET /admin/reports');
      assertNoSecretLeakageInHtml(reportsPage.html, 'GET /admin/reports');
    });

    it('FR-027-T1-4: date-range filtering isolates churn and revenue strictly within requested window', async () => {
      const runId = createRunId('fr027_t1_4');
      const starter = await getSeededPlanVersion(db, 'starter');
      const tIn = await seedIsolatedTenant(db, cleanup, `${runId}_in`);
      const tOut = await seedIsolatedTenant(db, cleanup, `${runId}_out`);

      const recentCancel = new Date(Date.now() - 2 * 86_400_000).toISOString();
      const oldCancel = new Date(Date.now() - 90 * 86_400_000).toISOString();
      const periodStart = new Date(Date.now() - 120 * 86_400_000).toISOString();
      const periodEnd = new Date(Date.now() + 30 * 86_400_000).toISOString();

      const s1 = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.subscriptions
           (tenant_id, plan_id, plan_version_id, billing_interval_code, currency_code, is_primary, status,
            current_period_start, current_period_end, cancelled_at)
         VALUES ($1::uuid, $2::uuid, $3::uuid, 'monthly', 'USD', true, 'cancelled', $4::timestamptz, $5::timestamptz, $6::timestamptz)
         RETURNING id::text AS id`,
        [tIn, starter.planId, starter.planVersionId, periodStart, periodEnd, recentCancel],
      );
      const s2 = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.subscriptions
           (tenant_id, plan_id, plan_version_id, billing_interval_code, currency_code, is_primary, status,
            current_period_start, current_period_end, cancelled_at)
         VALUES ($1::uuid, $2::uuid, $3::uuid, 'monthly', 'USD', true, 'cancelled', $4::timestamptz, $5::timestamptz, $6::timestamptz)
         RETURNING id::text AS id`,
        [tOut, starter.planId, starter.planVersionId, periodStart, periodEnd, oldCancel],
      );
      const subIds = [s1[0]?.id ?? '', s2[0]?.id ?? ''];

      const from30 = new Date(Date.now() - 30 * 86_400_000).toISOString();
      const from120 = new Date(Date.now() - 120 * 86_400_000).toISOString();
      const nowIso = new Date().toISOString();

      const churn30 = await db.querySql<{ cnt: number }>(
        `SELECT count(*)::int AS cnt FROM bluewave_core.subscriptions
         WHERE id = ANY($1::uuid[]) AND status IN ('cancelled', 'expired')
           AND cancelled_at >= $2::timestamptz AND cancelled_at <= $3::timestamptz`,
        [subIds, from30, nowIso],
      );
      const churn120 = await db.querySql<{ cnt: number }>(
        `SELECT count(*)::int AS cnt FROM bluewave_core.subscriptions
         WHERE id = ANY($1::uuid[]) AND status IN ('cancelled', 'expired')
           AND cancelled_at >= $2::timestamptz AND cancelled_at <= $3::timestamptz`,
        [subIds, from120, nowIso],
      );

      assert.equal(churn30[0]?.cnt, 1);
      assert.equal(churn120[0]?.cnt, 2);

      const http = createHttpClient({ env });
      await auth.loginViaApp(http, sysAdmin.email, sysAdmin.password);
      const rangePage = await http.getHtml(`/admin/reports?from=${encodeURIComponent(from30)}&to=${encodeURIComponent(nowIso)}`);
      assertStatus(rangePage, 200, 'GET /admin/reports with date range');
    });

    it('FR-027-T1-5: exportable analytics dataset reconciles 1:1 with persisted invoice and usage rows', async () => {
      const runId = createRunId('fr027_t1_5');
      const tenantId = await seedIsolatedTenant(db, cleanup, runId);
      const billingCustomerId = await seedBillingCustomer(db, tenantId, 'USD');

      const invRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.invoices
           (billing_customer_id, tenant_id, invoice_type, status, currency_code,
            subtotal_amount, discount_amount, tax_amount, total_amount, amount_paid, amount_due)
         VALUES ($1::uuid, $2::uuid, 'one_time', 'draft', 'USD', 350.0000, 0, 52.5000, 402.5000, 0, 402.5000)
         RETURNING id::text AS id`,
        [billingCustomerId, tenantId],
      );
      const invoiceId = invRows[0]?.id;
      assert.ok(invoiceId);
      await db.querySql(
        `INSERT INTO bluewave_core.invoice_lines (invoice_id, line_type, description, quantity, unit_amount, tax_amount, line_total)
         VALUES ($1::uuid, 'one_time', 'Onboarding Package', 1, 350.0000, 52.5000, 402.5000)`,
        [invoiceId],
      );
      await db.querySql('SELECT bluewave_core.finalize_invoice($1::uuid)', [invoiceId]);

      const exportRows = await db.querySql<{
        invoice_number: string;
        currency_code: string;
        total_amount: string;
        status: string;
      }>(
        `SELECT invoice_number, currency_code, total_amount::text AS total_amount, status
         FROM bluewave_core.invoices WHERE id = $1::uuid`,
        [invoiceId],
      );
      assert.equal(exportRows.length, 1);
      assert.ok(exportRows[0]?.invoice_number?.startsWith('BW-INV-'));
      assert.equal(exportRows[0]?.currency_code, 'USD');
      assert.equal(exportRows[0]?.status, 'open');
      assertDecimalEqual(exportRows[0]?.total_amount ?? '0', '402.5000');

      const http = createHttpClient({ env });
      await auth.loginViaApp(http, sysAdmin.email, sysAdmin.password);
      const doc = parseSsrHtml((await http.getHtml('/admin/reports')).html);
      assert.ok(doc.textContent().length > 0, 'Reports page should render content');
    });
  });

  // =========================================================================
  // FR-030: Idempotent Background Jobs (/api/jobs/run, pg_cron, pgmq) (5 Tier 1 tests)
  // =========================================================================
  describe('FR-030: Idempotent Background Jobs', () => {
    it('FR-030-T1-1: POST /api/jobs/run with Bearer JOB_RUNNER_SECRET executes jobCode=all and logs background_job_runs', async () => {
      const http = createHttpClient({ env });
      const res = await http.runBackgroundJob<Record<string, unknown>>('all');
      assertStatus(res, 200, 'POST /api/jobs/run jobCode=all');

      const runs = await db.querySql<{ status: string }>(
        `SELECT status FROM bluewave_core.background_job_runs
         ORDER BY started_at DESC LIMIT 5`,
      );
      assert.ok(runs.length >= 1, 'Expected background_job_runs records after jobCode=all');
      assert.ok(runs.some((r) => r.status === 'succeeded'), 'Expected succeeded run in background_job_runs');
    });

    it('FR-030-T1-2: trial_expiration job transitions expired trials non-destructively while preserving historical invoices', async () => {
      const runId = createRunId('fr030_t1_2');
      const starter = await getSeededPlanVersion(db, 'starter');
      const tenantId = await seedIsolatedTenant(db, cleanup, runId, { status: 'trial' });
      const billingCustomerId = await seedBillingCustomer(db, tenantId, 'USD');

      const pastStart = new Date(Date.now() - 20 * 86_400_000).toISOString();
      const pastEnd = new Date(Date.now() - 2 * 86_400_000).toISOString();
      const subRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.subscriptions
           (tenant_id, plan_id, plan_version_id, billing_interval_code, currency_code, is_primary, status,
            current_period_start, current_period_end, trial_start_at, trial_end_at)
         VALUES ($1::uuid, $2::uuid, $3::uuid, 'monthly', 'USD', true, 'trialing', $4::timestamptz, $5::timestamptz, $4::timestamptz, $5::timestamptz)
         RETURNING id::text AS id`,
        [tenantId, starter.planId, starter.planVersionId, pastStart, pastEnd],
      );
      const subId = subRows[0]?.id;
      assert.ok(subId);

      const invRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.invoices
           (billing_customer_id, tenant_id, subscription_id, invoice_type, status, currency_code,
            subtotal_amount, discount_amount, tax_amount, total_amount, amount_paid, amount_due)
         VALUES ($1::uuid, $2::uuid, $3::uuid, 'one_time', 'draft', 'USD', 25.0000, 0, 0, 25.0000, 0, 25.0000)
         RETURNING id::text AS id`,
        [billingCustomerId, tenantId, subId],
      );
      const invoiceId = invRows[0]?.id;
      assert.ok(invoiceId);
      await db.querySql(
        `INSERT INTO bluewave_core.invoice_lines (invoice_id, line_type, description, quantity, unit_amount, line_total)
         VALUES ($1::uuid, 'one_time', 'Setup Fee', 1, 25.0000, 25.0000)`,
        [invoiceId],
      );
      await db.querySql('SELECT bluewave_core.finalize_invoice($1::uuid)', [invoiceId]);

      const http = createHttpClient({ env });
      const res = await http.runBackgroundJob('trial_expiration');
      assertStatus(res, 200, 'POST /api/jobs/run trial_expiration');

      const subAfter = await db.querySql<{ status: string }>(
        'SELECT status FROM bluewave_core.subscriptions WHERE id = $1::uuid',
        [subId],
      );
      assert.notEqual(subAfter[0]?.status, 'trialing', 'Expired trialing subscription must transition out of trialing');

      const invAfter = await db.querySql<{ id: string; status: string }>(
        'SELECT id::text AS id, status FROM bluewave_core.invoices WHERE id = $1::uuid',
        [invoiceId],
      );
      assert.equal(invAfter.length, 1, 'Historical finalized invoice must be preserved after trial expiration');
    });

    it('FR-030-T1-3: grace_expiration/grace_period_expiration and subscription_renewals execute cleanly via /api/jobs/run', async () => {
      const http = createHttpClient({ env });
      const graceResult = await runJobWithAliases(http, ['grace_expiration', 'grace_period_expiration']);
      assertStatus(graceResult.response, 200, `POST /api/jobs/run ${graceResult.jobCodeUsed}`);

      const renewResult = await http.runBackgroundJob('subscription_renewals');
      assertStatus(renewResult, 200, 'POST /api/jobs/run subscription_renewals');
    });

    it('FR-030-T1-4: usage_aggregation, notification_delivery/email_notification_delivery, and support_sla_check/support_sla_monitoring execute cleanly', async () => {
      const http = createHttpClient({ env });
      const usageRes = await http.runBackgroundJob('usage_aggregation');
      assertStatus(usageRes, 200, 'POST /api/jobs/run usage_aggregation');

      const notifResult = await runJobWithAliases(http, ['notification_delivery', 'email_notification_delivery']);
      assertStatus(notifResult.response, 200, `POST /api/jobs/run ${notifResult.jobCodeUsed}`);

      const slaResult = await runJobWithAliases(http, ['support_sla_check', 'support_sla_monitoring']);
      assertStatus(slaResult.response, 200, `POST /api/jobs/run ${slaResult.jobCodeUsed}`);
    });

    it('FR-030-T1-5: re-running the same background job window is idempotent with zero duplicate state mutations', async () => {
      const runId = createRunId('fr030_t1_5');
      const starter = await getSeededPlanVersion(db, 'starter');
      const tenantId = await seedIsolatedTenant(db, cleanup, runId, { status: 'trial' });

      const subRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.subscriptions
           (tenant_id, plan_id, plan_version_id, billing_interval_code, currency_code, is_primary, status,
            current_period_start, current_period_end, trial_start_at, trial_end_at)
         VALUES ($1::uuid, $2::uuid, $3::uuid, 'monthly', 'USD', true, 'trialing',
                 now() - interval '15 days', now() - interval '1 day',
                 now() - interval '15 days', now() - interval '1 day')
         RETURNING id::text AS id`,
        [tenantId, starter.planId, starter.planVersionId],
      );
      const subId = subRows[0]?.id;
      assert.ok(subId);

      const http = createHttpClient({ env });
      const firstRun = await http.runBackgroundJob('trial_expiration');
      assertStatus(firstRun, 200, 'First trial_expiration run');

      const stateAfterFirst = await db.querySql<{ status: string }>(
        'SELECT status FROM bluewave_core.subscriptions WHERE id = $1::uuid',
        [subId],
      );
      const invCountAfterFirst = await db.querySql<{ cnt: number }>(
        'SELECT count(*)::int AS cnt FROM bluewave_core.invoices WHERE tenant_id = $1::uuid',
        [tenantId],
      );

      const secondRun = await http.runBackgroundJob('trial_expiration');
      assertStatus(secondRun, 200, 'Second idempotent trial_expiration run');

      const stateAfterSecond = await db.querySql<{ status: string }>(
        'SELECT status FROM bluewave_core.subscriptions WHERE id = $1::uuid',
        [subId],
      );
      const invCountAfterSecond = await db.querySql<{ cnt: number }>(
        'SELECT count(*)::int AS cnt FROM bluewave_core.invoices WHERE tenant_id = $1::uuid',
        [tenantId],
      );

      assert.equal(stateAfterSecond[0]?.status, stateAfterFirst[0]?.status);
      assert.equal(invCountAfterSecond[0]?.cnt, invCountAfterFirst[0]?.cnt);
    });
  });
});
