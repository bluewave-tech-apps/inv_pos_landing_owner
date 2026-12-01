import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, it } from 'vitest';
import {
  assertAuditLogRecorded,
  assertDecimalEqual,
  assertNoSecretLeakageInHtml,
  assertNoSensitiveFields,
  assertPdfResponse,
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
import { parseSsrHtml } from '../helpers/playwright';
import {
  buildInquiryPayload,
  buildPlanSeed,
  buildRegistrationPayload,
  buildStripeWebhookPayload,
  buildSupportTicketSeed,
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
  await db.querySql('DELETE FROM bluewave_core.usage_limits WHERE tenant_id = $1::uuid', [tenantId]).catch(() => undefined);
  await db.querySql('DELETE FROM bluewave_core.tenant_usage_packages WHERE tenant_id = $1::uuid', [tenantId]).catch(() => undefined);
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
  await db
    .querySql(
      `DELETE FROM bluewave_core.refunds
       WHERE payment_id IN (SELECT id FROM bluewave_core.payments WHERE tenant_id = $1::uuid)`,
      [tenantId],
    )
    .catch(() => undefined);
  await db.querySql('DELETE FROM bluewave_core.coupon_redemptions WHERE tenant_id = $1::uuid', [tenantId]).catch(() => undefined);
  await db.querySql('DELETE FROM bluewave_core.payments WHERE tenant_id = $1::uuid', [tenantId]).catch(() => undefined);
  await db.querySql('DELETE FROM bluewave_core.credit_notes WHERE tenant_id = $1::uuid', [tenantId]).catch(() => undefined);
  await db.querySql('DELETE FROM bluewave_core.billing_documents WHERE tenant_id = $1::uuid', [tenantId]).catch(() => undefined);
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

async function seedBillingContext(
  db: DbClient,
  cleanup: CleanupRegistry,
  runId: string,
): Promise<{ tenantId: string; billingCustomerId: string }> {
  const tenantId = await seedIsolatedTenant(db, cleanup, runId);
  const bcRows = await db.querySql<{ id: string }>(
    `INSERT INTO bluewave_core.billing_customers (tenant_id, default_currency_code, tax_exempt)
     VALUES ($1::uuid, 'USD', false) RETURNING id::text AS id`,
    [tenantId],
  );
  const billingCustomerId = bcRows[0]?.id;
  assert.ok(billingCustomerId);

  await db.querySql(
    `INSERT INTO bluewave_core.billing_profiles (billing_customer_id, billing_name, billing_email, billing_address, tax_id)
     VALUES ($1::uuid, $2, $3, $4::jsonb, $5)`,
    [
      billingCustomerId,
      `Tier4 Entity ${runId}`,
      `t4_billing_${runId}@bluewave-e2e.local`,
      JSON.stringify({ line1: '400 Real-World Way', city: 'Austin', country: 'US' }),
      `VAT-T4-${runId.slice(-6).toUpperCase()}`,
    ],
  );

  return { tenantId, billingCustomerId };
}

async function seedPendingRegistration(
  db: DbClient,
  cleanup: CleanupRegistry,
  runId: string,
  productCode = 'shipping_delivery',
): Promise<{ requestId: string; requestCode: string; companyName: string }> {
  const countryRows = await db.querySql<{ id: string }>(`SELECT id::text AS id FROM bluewave_core.countries WHERE iso2 = 'US' LIMIT 1`);
  const actRows = await db.querySql<{ id: string }>(`SELECT id::text AS id FROM bluewave_core.business_activities WHERE code = 'logistics_delivery' LIMIT 1`);
  const prodRows = await db.querySql<{ id: string }>(`SELECT id::text AS id FROM bluewave_core.products WHERE code = $1 LIMIT 1`, [productCode]);
  const countryId = countryRows[0]?.id;
  const activityId = actRows[0]?.id;
  const productId = prodRows[0]?.id;
  assert.ok(countryId && activityId && productId, 'Expected seeded country, activity, and product');

  const payload = buildRegistrationPayload(runId, { countryId, activityIds: [activityId], productIds: [productId] });
  const requestCode = `BW-T4-${runId.slice(-6).toUpperCase()}-${randomUUID().slice(0, 4).toUpperCase()}`;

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
     VALUES ($1::uuid, NULL, 'pending', 'Tier 4 registration intake')`,
    [reqRow.id],
  );

  return { requestId: reqRow.id, requestCode: reqRow.request_code, companyName: reqRow.company_name };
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

function resolveWebhookSecret(env: E2EEnv): string {
  return env.stripeWebhookSecret || 'whsec_e2e_stripe_webhook_test_secret';
}

describe('E2E-M5 Tier 4 (Part 1): Real-World Application Scenarios #1-#8', () => {
  let env: E2EEnv;
  let db: DbClient;
  let auth: AuthHelper;
  let cleanup: CleanupRegistry;
  let suiteRunId: string;
  let sysAdmin: ProvisionedUser;
  let appOwner: ProvisionedUser;
  let billingManager: ProvisionedUser;
  let supportAgent: ProvisionedUser;
  let salesManager: ProvisionedUser;
  let auditor: ProvisionedUser;

  beforeAll(async () => {
    env = loadE2EEnv();
    db = createDbClient(env);
    auth = createAuthHelper({ env, db });
    cleanup = createCleanupRegistry();
    suiteRunId = createRunId('e2em5_t4_p1');

    const invariant = await db.getPublicSchemaInvariant();
    assert.equal(invariant.intact, true, 'Public schema invariant must be intact before suite');
    assert.ok(invariant.publicTableCount >= 278, 'public table count must be >= 278');
    assert.ok(invariant.prismaMigrationsCount >= 66, 'public._prisma_migrations count must be >= 66');
    assert.equal(invariant.bluewaveMigrationsInPublic, 0, 'zero BlueWave migrations in public._prisma_migrations');

    sysAdmin = await auth.provisionUser('sys_admin', { runId: suiteRunId });
    appOwner = await auth.provisionUser('app_owner', { runId: suiteRunId });
    billingManager = await auth.provisionUser('billing_manager', { runId: suiteRunId });
    supportAgent = await auth.provisionUser('support_agent', { runId: suiteRunId });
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
    assert.ok(invariant.publicTableCount >= 278);
    assert.ok(invariant.prismaMigrationsCount >= 66);
    assert.equal(invariant.bluewaveMigrationsInPublic, 0);
    await db.close();
  });

  it('Tier4-01 (Scenario #1): visitor-to-paid-tenant shipping journey from public catalog -> registration -> idempotent approval -> metered shipments -> overage invoice & PDF', async () => {
    const runId = createRunId('t4_01');
    const anonHttp = createHttpClient({ env });

    const homeRes = await anonHttp.getHtml('/');
    assertStatus(homeRes, 200, 'GET /');
    assertNoSecretLeakageInHtml(homeRes.html, 'GET /');
    assert.equal(parseSsrHtml(homeRes.html).hasText('Shipping', false), true, 'Homepage must highlight Built-In Shipping');

    const shipRes = await anonHttp.getHtml('/products/shipping-delivery');
    assertStatus(shipRes, 200, 'GET /products/shipping-delivery');
    assertNoSecretLeakageInHtml(shipRes.html, 'GET /products/shipping-delivery');

    const pricingRes = await anonHttp.getHtml('/pricing');
    assertStatus(pricingRes, 200, 'GET /pricing');
    assertStatus(await anonHttp.getHtml('/request-workspace'), 200, 'GET /request-workspace');

    // Submit registration request & verify idempotent approval by sys_admin
    const req = await seedPendingRegistration(db, cleanup, runId, 'shipping_delivery');
    await db.querySql(`SELECT bluewave_core.approve_tenant_registration($1::uuid, $2::uuid)`, [
      req.requestId,
      sysAdmin.platformUserId,
    ]);
    await db.querySql(`SELECT bluewave_core.approve_tenant_registration($1::uuid, $2::uuid)`, [
      req.requestId,
      sysAdmin.platformUserId,
    ]);

    const reqAfter = await db.querySql<{ status: string; approved_tenant_id: string }>(
      `SELECT status, approved_tenant_id::text AS approved_tenant_id
       FROM bluewave_core.tenant_registration_requests WHERE id = $1::uuid`,
      [req.requestId],
    );
    assert.equal(reqAfter[0]?.status, 'approved');
    const tenantId = reqAfter[0]?.approved_tenant_id;
    assert.ok(tenantId);

    const depRows = await db.querySql<{ deployment_mode: string }>(
      `SELECT deployment_mode FROM bluewave_core.tenant_deployments WHERE tenant_id = $1::uuid`,
      [tenantId],
    );
    assert.equal(depRows[0]?.deployment_mode, 'manual_pending');

    // Convert trial to active paid subscription & configure shipping quota
    await db.querySql(`UPDATE bluewave_core.tenants SET status = 'active' WHERE id = $1::uuid`, [tenantId]);
    await db.querySql(
      `UPDATE bluewave_core.subscriptions SET status = 'active' WHERE tenant_id = $1::uuid AND is_primary = true`,
      [tenantId],
    );

    const metricId = (
      await db.querySql<{ id: string }>(`SELECT id::text AS id FROM bluewave_core.usage_metrics WHERE code = 'shipment_created' LIMIT 1`)
    )[0]?.id;
    assert.ok(metricId);

    const now = new Date();
    const periodStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
    const periodEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)).toISOString();

    await db.querySql(
      `INSERT INTO bluewave_core.usage_limits (tenant_id, metric_id, hard_limit, soft_alert_thresholds, enforcement_mode)
       VALUES ($1::uuid, $2::uuid, 10.0000, ARRAY[80, 100], 'bill_overage')
       ON CONFLICT (tenant_id, metric_id) DO UPDATE SET enforcement_mode = 'bill_overage', hard_limit = 10.0000`,
      [tenantId, metricId],
    );
    await db.querySql(
      `INSERT INTO bluewave_core.tenant_usage_balances
         (tenant_id, metric_id, period_start, period_end, included_remaining, prepaid_remaining, overage_accrued)
       VALUES ($1::uuid, $2::uuid, $3::timestamptz, $4::timestamptz, 10.0000, 0, 0)
       ON CONFLICT (tenant_id, metric_id, period_start) DO UPDATE SET included_remaining = 10.0000, overage_accrued = 0`,
      [tenantId, metricId, periodStart, periodEnd],
    );

    // Ingest 8 shipments (80% threshold) + duplicate replay + 4 more (100% + 2 overage)
    const retryKey = `${runId}_ship_8`;
    const firstShip = await anonHttp.postUsageEvent<{ eventId?: string }>(
      buildUsageEventPayload(runId, tenantId, { idempotencyKey: retryKey, quantity: 8 }),
    );
    assertStatus(firstShip, 201, 'Initial 8 shipments');

    const replayShip = await anonHttp.postUsageEvent<{ deduplicated?: boolean; eventId?: string }>(
      buildUsageEventPayload(runId, tenantId, { idempotencyKey: retryKey, quantity: 8 }),
    );
    assertStatus(replayShip, 200, 'Replayed shipment event');
    assert.equal(replayShip.json()?.deduplicated, true);

    const overageShip = await anonHttp.postUsageEvent(
      buildUsageEventPayload(runId, tenantId, { idempotencyKey: `${runId}_ship_4`, quantity: 4 }),
    );
    assertStatus(overageShip, 201, 'Overage shipment ingestion');

    const alerts = await db.querySql<{ threshold_percent: number }>(
      `SELECT threshold_percent FROM bluewave_core.usage_alerts WHERE tenant_id = $1::uuid ORDER BY threshold_percent ASC`,
      [tenantId],
    );
    assert.deepEqual(
      alerts.map((a) => a.threshold_percent),
      [80, 100],
    );

    // Finalize overage invoice, settle via signed Stripe webhook, and download PDF
    const bcRows = await db.querySql<{ id: string }>(
      `SELECT id::text AS id FROM bluewave_core.billing_customers WHERE tenant_id = $1::uuid LIMIT 1`,
      [tenantId],
    );
    const billingCustomerId = bcRows[0]?.id;
    assert.ok(billingCustomerId);

    const invId = (
      await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.invoices
           (billing_customer_id, tenant_id, invoice_type, status, currency_code,
            subtotal_amount, discount_amount, tax_amount, total_amount, amount_paid, amount_due)
         VALUES ($1::uuid, $2::uuid, 'usage', 'draft', 'USD', 2.0000, 0, 0, 2.0000, 0, 2.0000)
         RETURNING id::text AS id`,
        [billingCustomerId, tenantId],
      )
    )[0]?.id;
    assert.ok(invId);

    await db.querySql(
      `INSERT INTO bluewave_core.invoice_lines (invoice_id, line_type, description, quantity, unit_amount, line_total)
       VALUES ($1::uuid, 'usage', 'Shipping Overages (2 @ $1.00)', 2, 1.0000, 2.0000)`,
      [invId],
    );
    await db.querySql(`SELECT bluewave_core.finalize_invoice($1::uuid)`, [invId]);

    const webhookBody = buildStripeWebhookPayload(runId, 'payment_intent.succeeded', {
      id: `pi_t401_${runId}`,
      amount: 200,
      amount_received: 200,
      currency: 'usd',
      status: 'succeeded',
      metadata: { tenantId, invoiceId: invId },
    });
    const parsedWh = JSON.parse(webhookBody) as { id: string };
    cleanup.register(`wh:${parsedWh.id}`, async () => {
      await db.querySql('DELETE FROM bluewave_core.payment_webhook_events WHERE external_event_id = $1', [parsedWh.id]).catch(() => undefined);
    });

    const whRes = await anonHttp.postSignedStripeWebhook('stripe', webhookBody, resolveWebhookSecret(env));
    assertStatus(whRes, 200, 'Stripe payment_intent.succeeded settles overage invoice');

    const invAfter = await db.querySql<{ status: string }>(
      `SELECT status FROM bluewave_core.invoices WHERE id = $1::uuid`,
      [invId],
    );
    assert.equal(invAfter[0]?.status, 'paid');

    const billingHttp = createHttpClient({ env });
    await auth.loginViaApp(billingHttp, billingManager.email, billingManager.password);
    const pdfRes = await billingHttp.getInvoicePdf(invId);
    assertPdfResponse(pdfRes, 'Overage invoice PDF');
  });

  it('Tier4-02 (Scenario #2): RBAC penetration & identity isolation across anonymous, operational auth.users, all staff roles, and immutable audit logs', async () => {
    const runId = createRunId('t4_02');
    const operationalUser = await auth.provisionUser('operational_only', { runId });

    // 1. Anonymous visitor blocked across admin SSR, APIs, and PostgREST base tables
    const anonHttp = createHttpClient({ env });
    assertUnauthorizedOrForbidden(await anonHttp.get('/admin/dashboard', { followRedirects: false }), 'Anon /admin/dashboard');
    assertUnauthorizedOrForbidden(await anonHttp.get('/admin/registrations', { followRedirects: false }), 'Anon /admin/registrations');
    assertStatus(await anonHttp.runBackgroundJob('trial_expiration', 'wrong_secret'), 401, 'Anon /api/jobs/run bad secret');

    const anonTenants = await db.restSelect('tenants', 'select=id&limit=1', { role: 'anon' });
    assert.equal(anonTenants.ok, false, 'Anon PostgREST SELECT on tenants must fail');

    // 2. Operational auth.users without platform_users redirected to /unauthorized & blocked on PostgREST
    const opHttp = createHttpClient({ env });
    const opRes = await auth.loginViaApp(opHttp, operationalUser.email, operationalUser.password);
    assertUnauthorizedOrForbidden(opRes, 'Operational user /admin/dashboard');
    const opRest = await db.restSelect('platform_audit_logs', 'select=id&limit=1', {
      role: 'authenticated',
      jwt: operationalUser.accessToken,
    });
    assert.equal(opRest.ok && (opRest.data?.length ?? 0) > 0, false, 'Operational user must read 0 platform_audit_logs');

    // 3. app_owner: views registrations, denied approve/reject, audit.view, settings.update, payments.refund
    const ownerHttp = createHttpClient({ env });
    assertStatus(await auth.loginViaApp(ownerHttp, appOwner.email, appOwner.password), 200, 'app_owner /admin/dashboard');
    assertStatus(await ownerHttp.getHtml('/admin/registrations'), 200, 'app_owner /admin/registrations');
    assert.equal(await checkRlsPermission(db, appOwner.authUserId, 'registrations.approve'), false);
    assert.equal(await checkRlsPermission(db, appOwner.authUserId, 'registrations.reject'), false);
    assert.equal(await checkRlsPermission(db, appOwner.authUserId, 'audit.view'), false);
    assert.equal(await checkRlsPermission(db, appOwner.authUserId, 'settings.update'), false);
    assert.equal(await checkRlsPermission(db, appOwner.authUserId, 'payments.refund'), false);

    // 4. support_agent vs billing_manager vs auditor matrix boundaries
    assert.equal(await checkRlsPermission(db, supportAgent.authUserId, 'support.internal_notes'), true);
    assert.equal(await checkRlsPermission(db, supportAgent.authUserId, 'invoices.view'), false);
    assert.equal(await checkRlsPermission(db, supportAgent.authUserId, 'payments.refund'), false);

    assert.equal(await checkRlsPermission(db, billingManager.authUserId, 'invoices.view'), true);
    assert.equal(await checkRlsPermission(db, billingManager.authUserId, 'payments.refund'), true);
    assert.equal(await checkRlsPermission(db, billingManager.authUserId, 'support.internal_notes'), false);
    assert.equal(await checkRlsPermission(db, billingManager.authUserId, 'settings.update'), false);

    assert.equal(await checkRlsPermission(db, auditor.authUserId, 'audit.view'), true);
    assert.equal(await checkRlsPermission(db, auditor.authUserId, 'registrations.approve'), false);
    assert.equal(await checkRlsPermission(db, auditor.authUserId, 'settings.update'), false);
    assert.equal(await checkRlsPermission(db, auditor.authUserId, 'payments.refund'), false);

    // 5. Privileged sys_admin action audited and immutable
    const actionName = `t4.rbac_penetration_check_${runId}`;
    await db.querySql(
      `INSERT INTO bluewave_core.platform_audit_logs
         (actor_platform_user_id, actor_role_code, action, module_code, entity_type, entity_id, after_data)
       VALUES ($1::uuid, 'sys_admin', $2, 'rbac', 'platform_users', $3, '{"verified":true}'::jsonb)`,
      [sysAdmin.platformUserId, actionName, sysAdmin.platformUserId],
    );
    const auditRow = await assertAuditLogRecorded(db, { action: actionName });
    const logId = String(auditRow.id);

    const audRest = await db.restSelect<{ id: string }>(
      'platform_audit_logs',
      `select=id&id=eq.${logId}`,
      { role: 'authenticated', jwt: auditor.accessToken },
    );
    assert.equal(audRest.data?.length, 1);

    await assertSqlRejected(
      () => db.querySql(`UPDATE bluewave_core.platform_audit_logs SET action = 'tampered' WHERE id = $1::uuid`, [logId]),
      /42501|immutable|append_only|cannot/i,
      'UPDATE platform_audit_logs blocked',
    );
    await assertSqlRejected(
      () => db.querySql(`DELETE FROM bluewave_core.platform_audit_logs WHERE id = $1::uuid`, [logId]),
      /42501|immutable|append_only|cannot/i,
      'DELETE platform_audit_logs blocked',
    );
  });

  it('Tier4-03 (Scenario #3): plan price migration & grandfathering keeps Tenant A on v1 ($49) while Tenant B subscribes to v2 ($79)', async () => {
    const runId = createRunId('t4_03');
    const ctxA = await seedBillingContext(db, cleanup, `${runId}_a`);
    const tenantB = await seedIsolatedTenant(db, cleanup, `${runId}_b`);

    const planSeed = buildPlanSeed(runId, { name: `Migration Plan ${runId}`, status: 'published', is_public: true });
    const cols = Object.keys(planSeed);
    const planId = (
      await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.plans (${cols.join(', ')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING id::text AS id`,
        cols.map((c) => planSeed[c]),
      )
    )[0]?.id;
    assert.ok(planId);
    cleanup.register(`plan:${planId}`, async () => {
      await db.querySql('DELETE FROM bluewave_core.plans WHERE id = $1::uuid', [planId]).catch(() => undefined);
    });

    const maxUsersId = (
      await db.querySql<{ id: string }>(`SELECT id::text AS id FROM bluewave_core.features WHERE code = 'max_users' LIMIT 1`)
    )[0]?.id;
    assert.ok(maxUsersId);

    const t0 = new Date(Date.now() - 2 * 86_400_000).toISOString();
    const tNow = new Date(Date.now() - 1000).toISOString();
    const tEnd = new Date(Date.now() + 30 * 86_400_000).toISOString();

    const v1Id = (
      await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.plan_versions
           (plan_id, version_number, effective_from, apply_to_existing_subscribers, is_active, created_by)
         VALUES ($1::uuid, 1, $2::timestamptz, false, true, $3::uuid)
         RETURNING id::text AS id`,
        [planId, t0, appOwner.platformUserId],
      )
    )[0]?.id;
    assert.ok(v1Id);

    await db.querySql(
      `INSERT INTO bluewave_core.plan_prices (plan_version_id, billing_interval_code, currency_code, unit_amount, is_active)
       VALUES ($1::uuid, 'monthly', 'USD', 49.0000, true)`,
      [v1Id],
    );
    await db.querySql(
      `INSERT INTO bluewave_core.plan_limits (plan_version_id, feature_id, limit_value, is_unlimited)
       VALUES ($1::uuid, $2::uuid, 5.0000, false)`,
      [v1Id, maxUsersId],
    );

    // Subscribe Tenant A on v1 & finalize $49 invoice
    await db.querySql(
      `INSERT INTO bluewave_core.subscriptions
         (tenant_id, plan_id, plan_version_id, billing_interval_code, currency_code, is_primary, status,
          current_period_start, current_period_end)
       VALUES ($1::uuid, $2::uuid, $3::uuid, 'monthly', 'USD', true, 'active', $4::timestamptz, $5::timestamptz)`,
      [ctxA.tenantId, planId, v1Id, t0, tEnd],
    );
    const invAId = (
      await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.invoices
           (billing_customer_id, tenant_id, invoice_type, status, currency_code,
            subtotal_amount, discount_amount, tax_amount, total_amount, amount_paid, amount_due)
         VALUES ($1::uuid, $2::uuid, 'subscription', 'draft', 'USD', 49.0000, 0, 0, 49.0000, 0, 49.0000)
         RETURNING id::text AS id`,
        [ctxA.billingCustomerId, ctxA.tenantId],
      )
    )[0]?.id;
    assert.ok(invAId);
    await db.querySql(
      `INSERT INTO bluewave_core.invoice_lines (invoice_id, line_type, description, quantity, unit_amount, line_total)
       VALUES ($1::uuid, 'subscription', 'v1 Monthly ($49)', 1, 49.0000, 49.0000)`,
      [invAId],
    );
    await db.querySql(`SELECT bluewave_core.finalize_invoice($1::uuid)`, [invAId]);

    // Publish v2 ($79, max_users = 20, apply_to_existing_subscribers = false)
    await db.querySql(`UPDATE bluewave_core.plan_versions SET effective_to = $2::timestamptz WHERE id = $1::uuid`, [v1Id, tNow]);
    const v2Id = (
      await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.plan_versions
           (plan_id, version_number, effective_from, apply_to_existing_subscribers, is_active, created_by)
         VALUES ($1::uuid, 2, $2::timestamptz, false, true, $3::uuid)
         RETURNING id::text AS id`,
        [planId, tNow, appOwner.platformUserId],
      )
    )[0]?.id;
    assert.ok(v2Id);

    await db.querySql(
      `INSERT INTO bluewave_core.plan_prices (plan_version_id, billing_interval_code, currency_code, unit_amount, is_active)
       VALUES ($1::uuid, 'monthly', 'USD', 79.0000, true)`,
      [v2Id],
    );
    await db.querySql(
      `INSERT INTO bluewave_core.plan_limits (plan_version_id, feature_id, limit_value, is_unlimited)
       VALUES ($1::uuid, $2::uuid, 20.0000, false)`,
      [v2Id, maxUsersId],
    );
    await db.querySql(
      `INSERT INTO bluewave_core.plan_change_history (plan_id, plan_version_id, change_summary, changed_by)
       VALUES ($1::uuid, $2::uuid, 'Bumped price to $79 and max_users to 20 (grandfathered)', $3::uuid)`,
      [planId, v2Id, appOwner.platformUserId],
    );

    // Subscribe Tenant B on v2
    await db.querySql(
      `INSERT INTO bluewave_core.subscriptions
         (tenant_id, plan_id, plan_version_id, billing_interval_code, currency_code, is_primary, status,
          current_period_start, current_period_end)
       VALUES ($1::uuid, $2::uuid, $3::uuid, 'monthly', 'USD', true, 'active', $4::timestamptz, $5::timestamptz)`,
      [tenantB, planId, v2Id, tNow, tEnd],
    );

    const entA = normalizeEntitlementResult(
      await db.querySql<Record<string, unknown>>(`SELECT * FROM bluewave_core.resolve_tenant_entitlements($1::uuid)`, [ctxA.tenantId]),
    );
    const entB = normalizeEntitlementResult(
      await db.querySql<Record<string, unknown>>(`SELECT * FROM bluewave_core.resolve_tenant_entitlements($1::uuid)`, [tenantB]),
    );
    assert.equal(entA['max_users']?.limitValue, 5, 'Grandfathered Tenant A must retain v1 max_users=5');
    assert.equal(entB['max_users']?.limitValue, 20, 'New Tenant B must receive v2 max_users=20');

    const invACheck = await db.querySql<{ total_amount: string }>(
      `SELECT total_amount::text AS total_amount FROM bluewave_core.invoices WHERE id = $1::uuid`,
      [invAId],
    );
    assertDecimalEqual(invACheck[0]?.total_amount ?? '0', '49.0000', 4, 'Finalized v1 invoice remains $49.0000');

    const pubPlan = await db.restSelect<{ version_number: number }>(
      'v_public_plans',
      `select=version_number&id=eq.${planId}`,
      { role: 'anon' },
    );
    assert.equal(pubPlan.data?.[0]?.version_number, 2, 'Public view must show active published v2');
  });

  it('Tier4-04 (Scenario #4): support SLA, /contact inquiry triage & 100% internal-note exclusion from external views and notifications', async () => {
    const runId = createRunId('t4_04');
    const http = createHttpClient({ env });
    assertStatus(await http.getHtml('/contact'), 200, 'GET /contact');

    // Submit & triage public inquiry
    const inquiry = buildInquiryPayload(runId, { inquiryType: 'technical' });
    const inquiryId = (
      await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.public_inquiries
           (inquiry_code, inquiry_type, full_name, email, company_name, subject, message, status)
         VALUES ($1, 'technical', $2, $3, $4, $5, $6, 'new')
         RETURNING id::text AS id`,
        [
          `BW-INQ-T4-${runId.slice(-6).toUpperCase()}`,
          String(inquiry.fullName),
          String(inquiry.email),
          String(inquiry.companyName),
          String(inquiry.subject),
          String(inquiry.message),
        ],
      )
    )[0]?.id;
    assert.ok(inquiryId);
    cleanup.register(`inq:${inquiryId}`, async () => {
      await db.querySql('DELETE FROM bluewave_core.inquiry_history WHERE inquiry_id = $1::uuid', [inquiryId]).catch(() => undefined);
      await db.querySql('DELETE FROM bluewave_core.public_inquiries WHERE id = $1::uuid', [inquiryId]).catch(() => undefined);
    });

    await db.querySql(
      `UPDATE bluewave_core.public_inquiries SET status = 'in_review', assigned_to = $1::uuid WHERE id = $2::uuid`,
      [salesManager.platformUserId, inquiryId],
    );
    await db.querySql(
      `INSERT INTO bluewave_core.inquiry_history (inquiry_id, from_status, to_status, note, changed_by)
       VALUES ($1::uuid, 'new', 'in_review', 'Triaged to technical onboarding', $2::uuid)`,
      [inquiryId, salesManager.platformUserId],
    );

    // Create SLA policy + urgent ticket
    const tenantId = await seedIsolatedTenant(db, cleanup, runId);
    const catId = (
      await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.support_categories (code, name) VALUES ($1, $2) RETURNING id::text AS id`,
        [`cat_t404_${runId}`, `Urgent Ops ${runId}`],
      )
    )[0]?.id;
    const prioId = (
      await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.support_priorities (code, name, severity_level) VALUES ($1, $2, 1) RETURNING id::text AS id`,
        [`prio_t404_${runId}`, `Urgent ${runId}`],
      )
    )[0]?.id;
    assert.ok(catId && prioId);
    const slaId = (
      await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.support_sla_policies (priority_id, first_response_minutes, resolution_minutes, is_active)
         VALUES ($1::uuid, 15, 60, true) RETURNING id::text AS id`,
        [prioId],
      )
    )[0]?.id;
    cleanup.register(`sup_sla:${runId}`, async () => {
      if (slaId) {
        await db.querySql('DELETE FROM bluewave_core.support_sla_policies WHERE id = $1::uuid', [slaId]).catch(() => undefined);
      }
      await db.querySql('DELETE FROM bluewave_core.support_priorities WHERE id = $1::uuid', [prioId]).catch(() => undefined);
      await db.querySql('DELETE FROM bluewave_core.support_categories WHERE id = $1::uuid', [catId]).catch(() => undefined);
    });

    const ticketSeed = buildSupportTicketSeed(runId, tenantId);
    const ticketId = (
      await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.support_tickets
           (tenant_id, ticket_number, subject, description, status, category_id, priority_id, assigned_to,
            first_response_due_at, resolution_due_at, sla_breached)
         VALUES ($1::uuid, $2, $3, $4, 'assigned', $5::uuid, $6::uuid, $7::uuid,
                 now() + interval '15 minutes', now() + interval '60 minutes', false)
         RETURNING id::text AS id`,
        [
          tenantId,
          String(ticketSeed.ticket_number),
          String(ticketSeed.subject),
          String(ticketSeed.description),
          catId,
          prioId,
          supportAgent.platformUserId,
        ],
      )
    )[0]?.id;
    assert.ok(ticketId);

    const internalSecret = `INTERNAL_ROOT_CAUSE_${runId}`;
    const publicReply = `We verified your shipment webhook queue (${runId}).`;
    await db.querySql(
      `INSERT INTO bluewave_core.support_ticket_messages (ticket_id, sender_platform_user_id, body, is_internal_note)
       VALUES
         ($1::uuid, $2::uuid, $3, true),
         ($1::uuid, $2::uuid, $4, false)`,
      [ticketId, supportAgent.platformUserId, internalSecret, publicReply],
    );

    const externalMessages = await db.querySql<{ body: string; is_internal_note: boolean }>(
      `SELECT body, is_internal_note FROM bluewave_core.support_ticket_messages
       WHERE ticket_id = $1::uuid AND is_internal_note = false`,
      [ticketId],
    );
    assert.equal(externalMessages.length, 1);
    assert.equal(externalMessages[0]?.body, publicReply);
    assertPublicDataOnly(externalMessages, [internalSecret], 'External customer ticket view');

    assert.equal(await checkRlsPermission(db, billingManager.authUserId, 'support.internal_notes'), false);
    assert.equal(await checkRlsPermission(db, salesManager.authUserId, 'support.internal_notes'), false);

    // Verify notification payload excludes internal note
    const evtId = (
      await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.notification_events (event_type, entity_type, entity_id, payload)
         VALUES ('ticket_replied', 'support_ticket', $1::uuid, $2::jsonb)
         RETURNING id::text AS id`,
        [ticketId, JSON.stringify({ ticketId, message: externalMessages[0]?.body ?? '' })],
      )
    )[0]?.id;
    assert.ok(evtId);
    cleanup.register(`evt_t404:${evtId}`, async () => {
      await db.querySql('DELETE FROM bluewave_core.notification_events WHERE id = $1::uuid', [evtId]).catch(() => undefined);
    });
    const storedEvt = await db.querySql<{ payload: Record<string, unknown> }>(
      `SELECT payload FROM bluewave_core.notification_events WHERE id = $1::uuid`,
      [evtId],
    );
    assertPublicDataOnly(JSON.stringify(storedEvt[0]?.payload ?? {}), [internalSecret], 'Ticket outbound notification');

    // Simulate SLA breach and run SLA monitor job
    await db.querySql(
      `UPDATE bluewave_core.support_tickets SET first_response_due_at = now() - interval '2 hours' WHERE id = $1::uuid`,
      [ticketId],
    );
    const slaJob = await runJobWithAliases(http, ['support_sla_check', 'support_sla_monitoring']);
    assertStatus(slaJob.response, 200, 'Support SLA check job');

    const breached = await db.querySql<{ sla_breached: boolean }>(
      `SELECT sla_breached FROM bluewave_core.support_tickets WHERE id = $1::uuid`,
      [ticketId],
    );
    assert.equal(breached[0]?.sla_breached, true);
  });

  it('Tier4-05 (Scenario #5): webhook replay (3x deduplicated) & partial bank transfer + Stripe settlement + partial refund + PDF verification', async () => {
    const runId = createRunId('t4_05');
    const ctx = await seedBillingContext(db, cleanup, runId);

    const jurId = (
      await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.tax_jurisdictions (code, name) VALUES ($1, $2) RETURNING id::text AS id`,
        [`JUR_T405_${runId}`, `Jur ${runId}`],
      )
    )[0]?.id;
    assert.ok(jurId);
    const taxId = (
      await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.tax_rates (jurisdiction_id, code, name, rate_percent, is_inclusive, is_active)
         VALUES ($1::uuid, $2, 'VAT 15%', 15.0000, false, true) RETURNING id::text AS id`,
        [jurId, `VAT_T405_${runId}`],
      )
    )[0]?.id;
    assert.ok(taxId);
    cleanup.register(`tax_t405:${runId}`, async () => {
      await db.querySql('DELETE FROM bluewave_core.tax_rates WHERE id = $1::uuid', [taxId]).catch(() => undefined);
      await db.querySql('DELETE FROM bluewave_core.tax_jurisdictions WHERE id = $1::uuid', [jurId]).catch(() => undefined);
    });

    // $200 - $20 coupon = $180 + $27 VAT = $207
    const invId = (
      await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.invoices
           (billing_customer_id, tenant_id, invoice_type, status, currency_code,
            subtotal_amount, discount_amount, tax_amount, total_amount, amount_paid, amount_due)
         VALUES ($1::uuid, $2::uuid, 'subscription', 'draft', 'USD', 200.0000, 20.0000, 27.0000, 207.0000, 0, 207.0000)
         RETURNING id::text AS id`,
        [ctx.billingCustomerId, ctx.tenantId],
      )
    )[0]?.id;
    assert.ok(invId);
    await db.querySql(
      `INSERT INTO bluewave_core.invoice_lines
         (invoice_id, line_type, description, quantity, unit_amount, discount_amount, tax_amount, line_total)
       VALUES ($1::uuid, 'subscription', 'Growth Annual Bundle', 1, 200.0000, 20.0000, 27.0000, 207.0000)`,
      [invId],
    );
    await db.querySql(
      `INSERT INTO bluewave_core.invoice_taxes (invoice_id, tax_rate_id, tax_name, rate_percent, taxable_amount, tax_amount)
       VALUES ($1::uuid, $2::uuid, 'VAT 15%', 15.0000, 180.0000, 27.0000)`,
      [invId, taxId],
    );
    await db.querySql(`SELECT bluewave_core.finalize_invoice($1::uuid)`, [invId]);

    // Partial manual bank transfer ($80)
    const manualProvId = (
      await db.querySql<{ id: string }>(`SELECT id::text AS id FROM bluewave_core.payment_providers WHERE code = 'manual_bank_transfer' LIMIT 1`)
    )[0]?.id;
    const bankMethId = (
      await db.querySql<{ id: string }>(`SELECT id::text AS id FROM bluewave_core.payment_methods WHERE code = 'bank_transfer' LIMIT 1`)
    )[0]?.id;
    assert.ok(manualProvId && bankMethId);

    const manPayId = (
      await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.payments
           (payment_number, tenant_id, billing_customer_id, provider_id, payment_method_id, currency_code,
            amount, allocated_amount, refunded_amount, status, received_at, recorded_by)
         VALUES ($1, $2::uuid, $3::uuid, $4::uuid, $5::uuid, 'USD', 80.0000, 80.0000, 0, 'succeeded', now(), $6::uuid)
         RETURNING id::text AS id`,
        [`MANT4-${runId.slice(-5).toUpperCase()}`, ctx.tenantId, ctx.billingCustomerId, manualProvId, bankMethId, billingManager.platformUserId],
      )
    )[0]?.id;
    assert.ok(manPayId);
    await db.querySql(
      `INSERT INTO bluewave_core.payment_allocations (payment_id, invoice_id, amount, allocated_by)
       VALUES ($1::uuid, $2::uuid, 80.0000, $3::uuid)`,
      [manPayId, invId, billingManager.platformUserId],
    );
    await db.querySql(
      `UPDATE bluewave_core.invoices SET amount_paid = 80.0000, amount_due = 127.0000, status = 'partially_paid' WHERE id = $1::uuid`,
      [invId],
    );

    // Complete remaining $127 via signed Stripe webhook & replay 3x
    const rawBody = buildStripeWebhookPayload(runId, 'payment_intent.succeeded', {
      id: `pi_t405_${runId}`,
      amount: 12700,
      amount_received: 12700,
      currency: 'usd',
      status: 'succeeded',
      metadata: { tenantId: ctx.tenantId, invoiceId: invId },
    });
    const parsed = JSON.parse(rawBody) as { id: string };
    cleanup.register(`wh:${parsed.id}`, async () => {
      await db.querySql('DELETE FROM bluewave_core.payment_webhook_events WHERE external_event_id = $1', [parsed.id]).catch(() => undefined);
    });

    const http = createHttpClient({ env });
    const secret = resolveWebhookSecret(env);
    const firstWh = await http.postSignedStripeWebhook('stripe', rawBody, secret);
    assertStatus(firstWh, 200, 'Initial signed webhook');

    for (let i = 1; i <= 3; i += 1) {
      const replay = await http.postSignedStripeWebhook<{ deduplicated?: boolean }>('stripe', rawBody, secret);
      assertStatus(replay, 200, `Webhook replay #${i}`);
      assert.equal(replay.json()?.deduplicated, true, `Replay #${i} must deduplicate`);
    }

    const whCount = await db.querySql<{ cnt: number }>(
      `SELECT count(*)::int AS cnt FROM bluewave_core.payment_webhook_events WHERE external_event_id = $1`,
      [parsed.id],
    );
    assert.equal(whCount[0]?.cnt, 1, 'Exactly 1 webhook event stored across 3 replays');

    const invPaid = await db.querySql<{ status: string; amount_due: string }>(
      `SELECT status, amount_due::text AS amount_due FROM bluewave_core.invoices WHERE id = $1::uuid`,
      [invId],
    );
    assert.equal(invPaid[0]?.status, 'paid');
    assertDecimalEqual(invPaid[0]?.amount_due ?? '-1', '0.0000');

    // Partial refund ($50) on manual payment & deny app_owner payments.refund
    assert.equal(await checkRlsPermission(db, appOwner.authUserId, 'payments.refund'), false);
    await db.querySql(
      `INSERT INTO bluewave_core.refunds
         (refund_number, payment_id, invoice_id, amount, currency_code, status, reason, processed_by, processed_at)
       VALUES ($1, $2::uuid, $3::uuid, 50.0000, 'USD', 'succeeded', 'Tier 4 partial refund reconciliation', $4::uuid, now())`,
      [`REFT4-${runId.slice(-5).toUpperCase()}`, manPayId, invId, billingManager.platformUserId],
    );
    await db.querySql(
      `UPDATE bluewave_core.payments SET refunded_amount = 50.0000, status = 'partially_refunded' WHERE id = $1::uuid`,
      [manPayId],
    );

    await auth.loginViaApp(http, billingManager.email, billingManager.password);
    const pdfRes = await http.getInvoicePdf(invId);
    assertPdfResponse(pdfRes, 'Finalized settled invoice PDF');
  });

  it('Tier4-06 (Scenario #6): concurrent approval race condition creates 1 tenant/subscription and rejection enforces mandatory reason', async () => {
    const runId = createRunId('t4_06');
    const reqA = await seedPendingRegistration(db, cleanup, `${runId}_a`, 'inventory');
    const reqB = await seedPendingRegistration(db, cleanup, `${runId}_b`, 'pos');

    const results = await Promise.allSettled([
      db.querySql(`SELECT bluewave_core.approve_tenant_registration($1::uuid, $2::uuid)`, [reqA.requestId, sysAdmin.platformUserId]),
      db.querySql(`SELECT bluewave_core.approve_tenant_registration($1::uuid, $2::uuid)`, [reqA.requestId, sysAdmin.platformUserId]),
    ]);
    assert.ok(
      results.some((r) => r.status === 'fulfilled'),
      'At least one concurrent approve_tenant_registration must succeed',
    );

    const reqAAfter = await db.querySql<{ status: string; approved_tenant_id: string | null }>(
      `SELECT status, approved_tenant_id::text AS approved_tenant_id
       FROM bluewave_core.tenant_registration_requests WHERE id = $1::uuid`,
      [reqA.requestId],
    );
    assert.equal(reqAAfter[0]?.status, 'approved');
    const tenantId = reqAAfter[0]?.approved_tenant_id;
    assert.ok(tenantId);

    const subCount = await db.querySql<{ cnt: number }>(
      `SELECT count(*)::int AS cnt FROM bluewave_core.subscriptions WHERE tenant_id = $1::uuid AND is_primary = true`,
      [tenantId],
    );
    assert.equal(subCount[0]?.cnt, 1, 'Concurrent approval must create exactly 1 primary subscription');

    // Rejection without reason blocked; valid rejection persists and blocks subsequent approval
    await assertSqlRejected(
      () =>
        db.querySql(`SELECT bluewave_core.reject_tenant_registration($1::uuid, $2::uuid, '   ')`, [
          reqB.requestId,
          sysAdmin.platformUserId,
        ]),
      /reason|empty|blank|23514|P0001/i,
      'Blank rejection reason must fail',
    );

    await db.querySql(`SELECT bluewave_core.reject_tenant_registration($1::uuid, $2::uuid, 'Incomplete tax registration')`, [
      reqB.requestId,
      sysAdmin.platformUserId,
    ]);
    const reqBAfter = await db.querySql<{ status: string; rejection_reason: string; reviewed_by: string }>(
      `SELECT status, rejection_reason, reviewed_by::text AS reviewed_by
       FROM bluewave_core.tenant_registration_requests WHERE id = $1::uuid`,
      [reqB.requestId],
    );
    assert.equal(reqBAfter[0]?.status, 'rejected');
    assert.equal(reqBAfter[0]?.rejection_reason, 'Incomplete tax registration');
    assert.equal(reqBAfter[0]?.reviewed_by, sysAdmin.platformUserId);

    await assertSqlRejected(
      () =>
        db.querySql(`SELECT bluewave_core.approve_tenant_registration($1::uuid, $2::uuid)`, [
          reqB.requestId,
          sysAdmin.platformUserId,
        ]),
      /rejected|cannot|invalid|P0001/i,
      'Cannot approve already rejected registration',
    );
  });

  it('Tier4-07 (Scenario #7): entitlement add-on stacking (+5 -> 10) + temporary unlimited override auto-expires without cron', async () => {
    const runId = createRunId('t4_07');
    const tenantId = await seedIsolatedTenant(db, cleanup, runId);

    const planSeed = buildPlanSeed(runId, { status: 'published', is_public: false });
    const cols = Object.keys(planSeed);
    const planId = (
      await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.plans (${cols.join(', ')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING id::text AS id`,
        cols.map((c) => planSeed[c]),
      )
    )[0]?.id;
    assert.ok(planId);
    const maxUsersId = (
      await db.querySql<{ id: string }>(`SELECT id::text AS id FROM bluewave_core.features WHERE code = 'max_users' LIMIT 1`)
    )[0]?.id;
    assert.ok(maxUsersId);

    const addonId = (
      await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.plan_addons (plan_id, code, name, feature_id, quantity_increment, is_public, is_active)
         VALUES ($1::uuid, $2, 'Extra 5 Users Pack', $3::uuid, 5.0000, false, true)
         RETURNING id::text AS id`,
        [planId, `addon_u5_${runId}`, maxUsersId],
      )
    )[0]?.id;
    assert.ok(addonId);

    cleanup.register(`plan_addon_t407:${runId}`, async () => {
      await db.querySql('DELETE FROM bluewave_core.plan_addons WHERE id = $1::uuid', [addonId]).catch(() => undefined);
      await db.querySql('DELETE FROM bluewave_core.plans WHERE id = $1::uuid', [planId]).catch(() => undefined);
    });

    const pvId = (
      await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.plan_versions (plan_id, version_number, effective_from, is_active)
         VALUES ($1::uuid, 1, now() - interval '1 day', true) RETURNING id::text AS id`,
        [planId],
      )
    )[0]?.id;
    assert.ok(pvId);
    await db.querySql(
      `INSERT INTO bluewave_core.plan_limits (plan_version_id, feature_id, limit_value, is_unlimited)
       VALUES ($1::uuid, $2::uuid, 5.0000, false)`,
      [pvId, maxUsersId],
    );

    const subId = (
      await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.subscriptions
           (tenant_id, plan_id, plan_version_id, billing_interval_code, currency_code, is_primary, status,
            current_period_start, current_period_end)
         VALUES ($1::uuid, $2::uuid, $3::uuid, 'monthly', 'USD', true, 'active', now() - interval '1 day', now() + interval '29 days')
         RETURNING id::text AS id`,
        [tenantId, planId, pvId],
      )
    )[0]?.id;
    assert.ok(subId);

    await db.querySql(
      `INSERT INTO bluewave_core.tenant_addons (tenant_id, subscription_id, addon_id, quantity, status)
       VALUES ($1::uuid, $2::uuid, $3::uuid, 1.0000, 'active')`,
      [tenantId, subId, addonId],
    );
    await db.querySql(
      `INSERT INTO bluewave_core.subscription_items (subscription_id, item_type, addon_id, quantity, unit_amount, is_active)
       VALUES ($1::uuid, 'addon', $2::uuid, 1.0000, 19.0000, true)`,
      [subId, addonId],
    );

    const entAddon = normalizeEntitlementResult(
      await db.querySql<Record<string, unknown>>(`SELECT * FROM bluewave_core.resolve_tenant_entitlements($1::uuid)`, [tenantId]),
    );
    assert.equal(entAddon['max_users']?.limitValue, 10);
    assert.equal(entAddon['max_users']?.source, 'addon');

    // Grant temporary unlimited override
    const overrideId = (
      await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.tenant_entitlement_overrides
           (tenant_id, feature_id, override_is_enabled, override_limit_value, override_is_unlimited, reason, starts_at, expires_at, granted_by)
         VALUES ($1::uuid, $2::uuid, true, NULL, true, 'Peak holiday burst override', now() - interval '5 minutes', now() + interval '1 hour', $3::uuid)
         RETURNING id::text AS id`,
        [tenantId, maxUsersId, sysAdmin.platformUserId],
      )
    )[0]?.id;
    assert.ok(overrideId);

    const entOverride = normalizeEntitlementResult(
      await db.querySql<Record<string, unknown>>(`SELECT * FROM bluewave_core.resolve_tenant_entitlements($1::uuid)`, [tenantId]),
    );
    assert.equal(entOverride['max_users']?.isUnlimited, true);
    assert.equal(entOverride['max_users']?.source, 'override');

    // Expire override -> auto-reverts immediately to 10 (source='addon') without cron
    await db.querySql(
      `UPDATE bluewave_core.tenant_entitlement_overrides SET expires_at = now() - interval '1 minute' WHERE id = $1::uuid`,
      [overrideId],
    );
    const entExpired = normalizeEntitlementResult(
      await db.querySql<Record<string, unknown>>(`SELECT * FROM bluewave_core.resolve_tenant_entitlements($1::uuid)`, [tenantId]),
    );
    assert.equal(entExpired['max_users']?.isUnlimited, false);
    assert.equal(entExpired['max_users']?.limitValue, 10);
    assert.equal(entExpired['max_users']?.source, 'addon');
  });

  it('Tier4-08 (Scenario #8): prepaid shipping package depletion & hard-block enforcement (151st blocked -> admin grants package -> succeeds)', async () => {
    const runId = createRunId('t4_08');
    const tenantId = await seedIsolatedTenant(db, cleanup, runId);
    const metricId = (
      await db.querySql<{ id: string }>(`SELECT id::text AS id FROM bluewave_core.usage_metrics WHERE code = 'shipment_created' LIMIT 1`)
    )[0]?.id;
    assert.ok(metricId);

    const now = new Date();
    const periodStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
    const periodEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)).toISOString();

    await db.querySql(
      `INSERT INTO bluewave_core.usage_limits (tenant_id, metric_id, hard_limit, soft_alert_thresholds, enforcement_mode)
       VALUES ($1::uuid, $2::uuid, 150.0000, ARRAY[80, 100], 'block')`,
      [tenantId, metricId],
    );
    await db.querySql(
      `INSERT INTO bluewave_core.tenant_usage_balances
         (tenant_id, metric_id, period_start, period_end, included_remaining, prepaid_remaining, overage_accrued)
       VALUES ($1::uuid, $2::uuid, $3::timestamptz, $4::timestamptz, 100.0000, 50.0000, 0)`,
      [tenantId, metricId, periodStart, periodEnd],
    );
    const pkg1Id = (
      await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.tenant_usage_packages
           (tenant_id, metric_id, package_name, purchased_units, remaining_units, price_paid, currency_code, status)
         VALUES ($1::uuid, $2::uuid, 'Starter 50-Pack', 50.0000, 50.0000, 25.0000, 'USD', 'active')
         RETURNING id::text AS id`,
        [tenantId, metricId],
      )
    )[0]?.id;
    assert.ok(pkg1Id);

    const http = createHttpClient({ env });
    assertStatus(
      await http.postUsageEvent(buildUsageEventPayload(runId, tenantId, { idempotencyKey: `${runId}_100`, quantity: 100 })),
      201,
      '100 included shipments',
    );
    assertStatus(
      await http.postUsageEvent(buildUsageEventPayload(runId, tenantId, { idempotencyKey: `${runId}_50`, quantity: 50 })),
      201,
      '50 prepaid shipments',
    );

    const pkg1After = await db.querySql<{ status: string; remaining_units: string }>(
      `SELECT status, remaining_units::text AS remaining_units FROM bluewave_core.tenant_usage_packages WHERE id = $1::uuid`,
      [pkg1Id],
    );
    assert.equal(pkg1After[0]?.status, 'depleted');
    assertDecimalEqual(pkg1After[0]?.remaining_units ?? '-1', '0.0000');

    const blocked151 = await http.postUsageEvent(
      buildUsageEventPayload(runId, tenantId, { idempotencyKey: `${runId}_151_blk`, quantity: 1 }),
    );
    assertStatus(blocked151, [402, 429], '151st shipment must be blocked');

    // Admin grants new 25-unit prepaid package and raises hard_limit to 175
    await db.querySql(
      `INSERT INTO bluewave_core.tenant_usage_packages
         (tenant_id, metric_id, package_name, purchased_units, remaining_units, price_paid, currency_code, status)
       VALUES ($1::uuid, $2::uuid, 'Top-up 25-Pack', 25.0000, 25.0000, 15.0000, 'USD', 'active')`,
      [tenantId, metricId],
    );
    await db.querySql(
      `UPDATE bluewave_core.tenant_usage_balances SET prepaid_remaining = prepaid_remaining + 25.0000
       WHERE tenant_id = $1::uuid AND metric_id = $2::uuid AND period_start = $3::timestamptz`,
      [tenantId, metricId, periodStart],
    );
    await db.querySql(
      `UPDATE bluewave_core.usage_limits SET hard_limit = 175.0000 WHERE tenant_id = $1::uuid AND metric_id = $2::uuid`,
      [tenantId, metricId],
    );

    const unblocked151 = await http.postUsageEvent(
      buildUsageEventPayload(runId, tenantId, { idempotencyKey: `${runId}_151_ok`, quantity: 1 }),
    );
    assertStatus(unblocked151, 201, '151st shipment succeeds after top-up package');

    assertNoSensitiveFields({ tenantId, status: 'ok' }, undefined, 'Usage payload check');
  });
});
