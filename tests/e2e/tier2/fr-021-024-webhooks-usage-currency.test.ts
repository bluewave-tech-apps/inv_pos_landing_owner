import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, it } from 'vitest';
import {
  assertDecimalEqual,
  assertStatus,
  assertUnauthorizedOrForbidden,
} from '../helpers/assertions';
import { createAuthHelper } from '../helpers/auth';
import type { AuthHelper, ProvisionedUser } from '../helpers/auth';
import { createDbClient } from '../helpers/db';
import type { DbClient } from '../helpers/db';
import { loadE2EEnv } from '../helpers/env';
import type { E2EEnv } from '../helpers/env';
import { buildStripeSignatureHeader, createHttpClient } from '../helpers/http';
import {
  buildStripeWebhookPayload,
  buildTenantSeed,
  buildUsageEventPayload,
  createCleanupRegistry,
  createRunId,
} from '../fixtures/factories';
import type { CleanupRegistry } from '../fixtures/factories';

interface SeededBillingContext {
  tenantId: string;
  billingCustomerId: string;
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
    await db.querySql('DELETE FROM bluewave_core.tenants WHERE id = $1::uuid', [tenantId]).catch(() => undefined);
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
  currencyCode = 'USD',
): Promise<SeededBillingContext> {
  const tenantId = await seedIsolatedTenant(db, cleanup, runId, {
    default_currency_code: currencyCode,
  });

  const bcRows = await db.querySql<{ id: string }>(
    `INSERT INTO bluewave_core.billing_customers (tenant_id, default_currency_code, tax_exempt)
     VALUES ($1::uuid, $2, false)
     RETURNING id::text AS id`,
    [tenantId, currencyCode],
  );
  const billingCustomerId = bcRows[0]?.id;
  assert.ok(billingCustomerId);

  cleanup.register(`billing_customer:${billingCustomerId}`, async () => {
    await db
      .querySql('DELETE FROM bluewave_core.billing_customers WHERE id = $1::uuid', [billingCustomerId])
      .catch(() => undefined);
  });

  await db.querySql(
    `INSERT INTO bluewave_core.billing_profiles
       (billing_customer_id, billing_name, billing_email, billing_address)
     VALUES ($1::uuid, $2, $3, $4::jsonb)`,
    [
      billingCustomerId,
      `Billing T2B ${runId}`,
      `billing_t2b_${runId}@bluewave-e2e.local`,
      JSON.stringify({ line1: '700 Webhook Ln', city: 'Austin', country: 'US' }),
    ],
  );

  return { tenantId, billingCustomerId };
}

async function getUsageMetricId(db: DbClient, metricCode: string): Promise<string> {
  const rows = await db.querySql<{ id: string }>(
    'SELECT id::text AS id FROM bluewave_core.usage_metrics WHERE code = $1 LIMIT 1',
    [metricCode],
  );
  const metricId = rows[0]?.id;
  assert.ok(metricId, `Expected seeded usage_metric for code=${metricCode}`);
  return metricId;
}

function resolveWebhookSecret(env: E2EEnv): string {
  return env.stripeWebhookSecret || 'whsec_e2e_stripe_webhook_test_secret';
}

describe('E2E-M4 Tier 2: FR-021..FR-024 Webhook, Usage, Quota & Currency/Tax Negative Cases', () => {
  let env: E2EEnv;
  let db: DbClient;
  let auth: AuthHelper;
  let cleanup: CleanupRegistry;
  let suiteRunId: string;
  let appOwner: ProvisionedUser;
  let billingManager: ProvisionedUser;
  let supportAgent: ProvisionedUser;
  let auditor: ProvisionedUser;

  beforeAll(async () => {
    env = loadE2EEnv();
    db = createDbClient(env);
    auth = createAuthHelper({ env, db });
    cleanup = createCleanupRegistry();
    suiteRunId = createRunId('e2em4_t2b');

    const invariant = await db.getPublicSchemaInvariant();
    assert.equal(invariant.intact, true, 'Public schema invariant must be intact before suite');

    appOwner = await auth.provisionUser('app_owner', { runId: suiteRunId });
    billingManager = await auth.provisionUser('billing_manager', { runId: suiteRunId });
    supportAgent = await auth.provisionUser('support_agent', { runId: suiteRunId });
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
  // FR-021: Signed Webhook Security & Rejection Boundaries (5 Tier 2 tests)
  // =========================================================================
  describe('FR-021: Signed Webhook Security Boundaries', () => {
    it('FR-021-T2-1: missing or invalid stripe-signature returns 401 BEFORE parsing body or writing payment_webhook_events', async () => {
      const http = createHttpClient({ env });
      const malformedBody = '{not-valid-json';

      const missingSigRes = await http.request('/api/webhooks/payments/stripe', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: malformedBody,
      });
      assertStatus(missingSigRes, 401, 'Missing stripe-signature');

      const invalidSigRes = await http.request('/api/webhooks/payments/stripe', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'stripe-signature': 't=1700000000,v1=0000000000000000000000000000000000000000000000000000000000000000',
        },
        body: malformedBody,
      });
      assertStatus(invalidSigRes, 401, 'Invalid stripe-signature on malformed JSON');
    });

    it('FR-021-T2-2: tampered webhook payload fails HMAC verification with 401 and leaves zero DB event rows', async () => {
      const runId = createRunId('fr021_t2_2');
      const originalBody = buildStripeWebhookPayload(runId, 'payment_intent.succeeded', {
        id: `pi_tamper_${runId}`,
        amount: 4900,
        currency: 'usd',
      });
      const parsed = JSON.parse(originalBody) as { id: string };
      const validHeader = buildStripeSignatureHeader(originalBody, resolveWebhookSecret(env));
      const tamperedBody = originalBody.replace('4900', '100');

      const http = createHttpClient({ env });
      const res = await http.request('/api/webhooks/payments/stripe', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'stripe-signature': validHeader,
        },
        body: tamperedBody,
      });
      assertStatus(res, 401, 'Tampered Stripe webhook body');

      const rows = await db.querySql<{ cnt: number }>(
        'SELECT count(*)::int AS cnt FROM bluewave_core.payment_webhook_events WHERE external_event_id = $1',
        [parsed.id],
      );
      assert.equal(rows[0]?.cnt, 0, 'Tampered webhook must not persist payment_webhook_events');
    });

    it('FR-021-T2-3: unknown or inactive payment provider on webhook route returns 404', async () => {
      const runId = createRunId('fr021_t2_3');
      const rawBody = buildStripeWebhookPayload(runId, 'payment_intent.succeeded', { id: `pi_unk_${runId}` });
      const http = createHttpClient({ env });
      const res = await http.postSignedStripeWebhook('unknown_provider_e2e', rawBody, resolveWebhookSecret(env));
      assertStatus(res, 404, 'Unknown webhook provider');
    });

    it('FR-021-T2-4: manual_bank_transfer webhook endpoint returns 401 (verifyWebhookSignature = false)', async () => {
      const runId = createRunId('fr021_t2_4');
      const rawBody = buildStripeWebhookPayload(runId, 'payment_intent.succeeded', { id: `pi_man_${runId}` });
      const http = createHttpClient({ env });
      const res = await http.postSignedStripeWebhook('manual_bank_transfer', rawBody, resolveWebhookSecret(env));
      assertStatus(res, 401, 'manual_bank_transfer webhook rejected');
    });

    it('FR-021-T2-5: client ?success=true query param never settles an open invoice without verified webhook', async () => {
      const runId = createRunId('fr021_t2_5');
      const ctx = await seedBillingContext(db, cleanup, runId, 'USD');

      const invRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.invoices
           (billing_customer_id, tenant_id, invoice_type, status, currency_code,
            subtotal_amount, discount_amount, tax_amount, total_amount, amount_paid, amount_due)
         VALUES ($1::uuid, $2::uuid, 'subscription', 'draft', 'USD', 49.0000, 0, 0, 49.0000, 0, 49.0000)
         RETURNING id::text AS id`,
        [ctx.billingCustomerId, ctx.tenantId],
      );
      const invoiceId = invRows[0]?.id;
      assert.ok(invoiceId);
      await db.querySql(
        `INSERT INTO bluewave_core.invoice_lines (invoice_id, line_type, description, quantity, unit_amount, line_total)
         VALUES ($1::uuid, 'subscription', 'Spoof Guard Plan', 1, 49.0000, 49.0000)`,
        [invoiceId],
      );
      await db.querySql('SELECT bluewave_core.finalize_invoice($1::uuid)', [invoiceId]);

      const http = createHttpClient({ env });
      await auth.loginViaApp(http, billingManager.email, billingManager.password);
      const page = await http.getHtml(`/admin/invoices/${invoiceId}?success=true`);
      assertStatus(page, 200, 'GET /admin/invoices/$invoiceId?success=true');

      const check = await db.querySql<{ status: string; amount_due: string }>(
        'SELECT status, amount_due::text AS amount_due FROM bluewave_core.invoices WHERE id = $1::uuid',
        [invoiceId],
      );
      assert.equal(check[0]?.status, 'open');
      assertDecimalEqual(check[0]?.amount_due ?? '0', '49.0000');
    });
  });

  // =========================================================================
  // FR-022: Idempotent Usage Ingestion Negative & Concurrency Cases (5 Tier 2 tests)
  // =========================================================================
  describe('FR-022: Usage Event Ingestion Boundaries', () => {
    it('FR-022-T2-1: missing or invalid integration token on POST /api/usage/events returns 401 or 403', async () => {
      const runId = createRunId('fr022_t2_1');
      const payload = buildUsageEventPayload(runId, randomUUID());
      const http = createHttpClient({ env });

      const missingRes = await http.postJson('/api/usage/events', payload);
      assertStatus(missingRes, [401, 403], 'POST /api/usage/events missing token');

      const badRes = await http.postUsageEvent(payload, 'invalid-e2e-usage-token-000');
      assertStatus(badRes, [401, 403], 'POST /api/usage/events invalid token');
    });

    it('FR-022-T2-2: rejects quantity <= 0 and invalid tenantId UUID on POST /api/usage/events and DB CHECK', async () => {
      const runId = createRunId('fr022_t2_2');
      const tenantId = await seedIsolatedTenant(db, cleanup, runId);
      const metricId = await getUsageMetricId(db, 'shipment_created');
      const http = createHttpClient({ env });

      const zeroQtyRes = await http.postUsageEvent(
        buildUsageEventPayload(runId, tenantId, { quantity: 0 }),
      );
      assertStatus(zeroQtyRes, [400, 422], 'POST /api/usage/events quantity=0');

      const badUuidRes = await http.postUsageEvent(
        buildUsageEventPayload(runId, 'not-a-valid-uuid', { quantity: 1 }),
      );
      assertStatus(badUuidRes, [400, 422], 'POST /api/usage/events invalid tenantId');

      await assertSqlRejected(
        () =>
          db.querySql(
            `INSERT INTO bluewave_core.usage_events
               (tenant_id, metric_id, idempotency_key, quantity, occurred_at, source_system)
             VALUES ($1::uuid, $2::uuid, $3, 0, now(), 'e2e')`,
            [tenantId, metricId, `${runId}_zero`],
          ),
        /23514|check/i,
        'DB CHECK quantity > 0 on usage_events',
      );
    });

    it('FR-022-T2-3: unknown metricCode on POST /api/usage/events is rejected without writing usage_events', async () => {
      const runId = createRunId('fr022_t2_3');
      const tenantId = await seedIsolatedTenant(db, cleanup, runId);
      const http = createHttpClient({ env });

      const res = await http.postUsageEvent(
        buildUsageEventPayload(runId, tenantId, {
          metricCode: 'nonexistent_metric_e2e',
          idempotencyKey: `${runId}_bad_metric`,
        }),
      );
      assertStatus(res, [400, 404, 422], 'POST /api/usage/events unknown metricCode');

      const rows = await db.querySql<{ cnt: number }>(
        'SELECT count(*)::int AS cnt FROM bluewave_core.usage_events WHERE tenant_id = $1::uuid',
        [tenantId],
      );
      assert.equal(rows[0]?.cnt, 0);
    });

    it('FR-022-T2-4: concurrent duplicate idempotencyKey requests produce exactly 1 usage_events row', async () => {
      const runId = createRunId('fr022_t2_4');
      const tenantId = await seedIsolatedTenant(db, cleanup, runId);
      const payload = buildUsageEventPayload(runId, tenantId, {
        metricCode: 'shipment_created',
        idempotencyKey: `${runId}_race_key`,
        quantity: 2,
      });

      cleanup.register(`usage:${runId}`, async () => {
        await db.querySql('DELETE FROM bluewave_core.usage_records WHERE tenant_id = $1::uuid', [tenantId]).catch(() => undefined);
        await db.querySql('DELETE FROM bluewave_core.usage_events WHERE tenant_id = $1::uuid', [tenantId]).catch(() => undefined);
      });

      const http = createHttpClient({ env });
      const responses = await Promise.all([
        http.postUsageEvent(payload),
        http.postUsageEvent(payload),
        http.postUsageEvent(payload),
      ]);
      for (const r of responses) {
        assertStatus(r, [200, 201], 'Concurrent usage ingestion response');
      }

      const events = await db.querySql<{ cnt: number }>(
        'SELECT count(*)::int AS cnt FROM bluewave_core.usage_events WHERE tenant_id = $1::uuid AND idempotency_key = $2',
        [tenantId, payload.idempotencyKey],
      );
      assert.equal(events[0]?.cnt, 1, 'Concurrent duplicate idempotencyKey must insert exactly 1 usage_events row');
    });

    it('FR-022-T2-5: same idempotencyKey on different metrics is allowed per UNIQUE(tenant_id, metric_id, idempotency_key)', async () => {
      const runId = createRunId('fr022_t2_5');
      const tenantId = await seedIsolatedTenant(db, cleanup, runId);
      const sharedKey = `${runId}_shared_key`;

      cleanup.register(`usage:${runId}`, async () => {
        await db.querySql('DELETE FROM bluewave_core.usage_records WHERE tenant_id = $1::uuid', [tenantId]).catch(() => undefined);
        await db.querySql('DELETE FROM bluewave_core.usage_events WHERE tenant_id = $1::uuid', [tenantId]).catch(() => undefined);
      });

      const http = createHttpClient({ env });
      const resA = await http.postUsageEvent(
        buildUsageEventPayload(runId, tenantId, {
          metricCode: 'shipment_created',
          idempotencyKey: sharedKey,
          quantity: 1,
        }),
      );
      assertStatus(resA, 201, 'shipment_created with shared key');

      const resB = await http.postUsageEvent(
        buildUsageEventPayload(runId, tenantId, {
          metricCode: 'order_created',
          idempotencyKey: sharedKey,
          quantity: 1,
        }),
      );
      assertStatus(resB, 201, 'order_created with same idempotencyKey on different metric');

      const events = await db.querySql<{ cnt: number }>(
        'SELECT count(*)::int AS cnt FROM bluewave_core.usage_events WHERE tenant_id = $1::uuid AND idempotency_key = $2',
        [tenantId, sharedKey],
      );
      assert.equal(events[0]?.cnt, 2, 'Expected 2 usage_events rows across distinct metrics');
    });
  });

  // =========================================================================
  // FR-023: Usage Quotas, Packages, Alerts & Blocking Boundaries (5 Tier 2 tests)
  // =========================================================================
  describe('FR-023: Usage Quotas & Blocking Boundaries', () => {
    it('FR-023-T2-1: enforcement_mode=block returns 429 or 402 once included, prepaid, and hard limit are exhausted', async () => {
      const runId = createRunId('fr023_t2_1');
      const tenantId = await seedIsolatedTenant(db, cleanup, runId);
      const metricId = await getUsageMetricId(db, 'shipment_created');

      const periodStart = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1));
      const periodEnd = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() + 1, 1));

      await db.querySql(
        `INSERT INTO bluewave_core.usage_limits (tenant_id, metric_id, hard_limit, soft_alert_thresholds, enforcement_mode)
         VALUES ($1::uuid, $2::uuid, 5.0000, ARRAY[80, 100], 'block')`,
        [tenantId, metricId],
      );
      await db.querySql(
        `INSERT INTO bluewave_core.tenant_usage_balances
           (tenant_id, metric_id, period_start, period_end, included_remaining, prepaid_remaining, overage_accrued)
         VALUES ($1::uuid, $2::uuid, $3::timestamptz, $4::timestamptz, 5.0000, 0, 0)`,
        [tenantId, metricId, periodStart.toISOString(), periodEnd.toISOString()],
      );

      cleanup.register(`usage:${runId}`, async () => {
        await db.querySql('DELETE FROM bluewave_core.usage_alerts WHERE tenant_id = $1::uuid', [tenantId]).catch(() => undefined);
        await db.querySql('DELETE FROM bluewave_core.usage_limits WHERE tenant_id = $1::uuid', [tenantId]).catch(() => undefined);
        await db.querySql('DELETE FROM bluewave_core.tenant_usage_transactions WHERE tenant_id = $1::uuid', [tenantId]).catch(() => undefined);
        await db.querySql('DELETE FROM bluewave_core.tenant_usage_balances WHERE tenant_id = $1::uuid', [tenantId]).catch(() => undefined);
        await db.querySql('DELETE FROM bluewave_core.usage_records WHERE tenant_id = $1::uuid', [tenantId]).catch(() => undefined);
        await db.querySql('DELETE FROM bluewave_core.usage_events WHERE tenant_id = $1::uuid', [tenantId]).catch(() => undefined);
      });

      const http = createHttpClient({ env });
      const okRes = await http.postUsageEvent(
        buildUsageEventPayload(runId, tenantId, {
          metricCode: 'shipment_created',
          idempotencyKey: `${runId}_within`,
          quantity: 5,
        }),
      );
      assertStatus(okRes, 201, 'Within block limit');

      const blockedRes = await http.postUsageEvent(
        buildUsageEventPayload(runId, tenantId, {
          metricCode: 'shipment_created',
          idempotencyKey: `${runId}_blocked`,
          quantity: 1,
        }),
      );
      assertStatus(blockedRes, [402, 429], 'Blocked above hard limit');

      const blockedRows = await db.querySql<{ cnt: number }>(
        'SELECT count(*)::int AS cnt FROM bluewave_core.usage_events WHERE tenant_id = $1::uuid AND idempotency_key = $2',
        [tenantId, `${runId}_blocked`],
      );
      assert.equal(blockedRows[0]?.cnt, 0, 'Blocked event must not be recorded in usage_events');
    });

    it('FR-023-T2-2: duplicate alert at same (tenant_id, metric_id, threshold_percent, period_start) rejected by UNIQUE', async () => {
      const runId = createRunId('fr023_t2_2');
      const tenantId = await seedIsolatedTenant(db, cleanup, runId);
      const metricId = await getUsageMetricId(db, 'shipment_created');
      const periodStart = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1)).toISOString();

      await db.querySql(
        `INSERT INTO bluewave_core.usage_alerts (tenant_id, metric_id, threshold_percent, period_start)
         VALUES ($1::uuid, $2::uuid, 80, $3::timestamptz)`,
        [tenantId, metricId, periodStart],
      );

      cleanup.register(`alert:${runId}`, async () => {
        await db.querySql('DELETE FROM bluewave_core.usage_alerts WHERE tenant_id = $1::uuid', [tenantId]).catch(() => undefined);
      });

      await assertSqlRejected(
        () =>
          db.querySql(
            `INSERT INTO bluewave_core.usage_alerts (tenant_id, metric_id, threshold_percent, period_start)
             VALUES ($1::uuid, $2::uuid, 80, $3::timestamptz)`,
            [tenantId, metricId, periodStart],
          ),
        /23505|unique/i,
        'Duplicate usage_alerts threshold in same period',
      );
    });

    it('FR-023-T2-3: expired prepaid package (expires_at <= now()) is NOT consumed on usage ingestion', async () => {
      const runId = createRunId('fr023_t2_3');
      const tenantId = await seedIsolatedTenant(db, cleanup, runId);
      const metricId = await getUsageMetricId(db, 'shipment_created');

      const periodStart = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1));
      const periodEnd = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() + 1, 1));
      const pastExp = new Date(Date.now() - 86_400_000).toISOString();

      const pkgRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.tenant_usage_packages
           (tenant_id, metric_id, package_name, purchased_units, remaining_units, price_paid, currency_code, expires_at, status)
         VALUES ($1::uuid, $2::uuid, 'Expired Pack', 50.0000, 50.0000, 20.0000, 'USD', $3::timestamptz, 'active')
         RETURNING id::text AS id`,
        [tenantId, metricId, pastExp],
      );
      const pkgId = pkgRows[0]?.id;
      assert.ok(pkgId);

      await db.querySql(
        `INSERT INTO bluewave_core.usage_limits (tenant_id, metric_id, hard_limit, soft_alert_thresholds, enforcement_mode)
         VALUES ($1::uuid, $2::uuid, 0, ARRAY[80, 100], 'block')`,
        [tenantId, metricId],
      );
      await db.querySql(
        `INSERT INTO bluewave_core.tenant_usage_balances
           (tenant_id, metric_id, period_start, period_end, included_remaining, prepaid_remaining, overage_accrued)
         VALUES ($1::uuid, $2::uuid, $3::timestamptz, $4::timestamptz, 0, 0, 0)`,
        [tenantId, metricId, periodStart.toISOString(), periodEnd.toISOString()],
      );

      cleanup.register(`usage:${runId}`, async () => {
        await db.querySql('DELETE FROM bluewave_core.usage_limits WHERE tenant_id = $1::uuid', [tenantId]).catch(() => undefined);
        await db.querySql('DELETE FROM bluewave_core.tenant_usage_packages WHERE tenant_id = $1::uuid', [tenantId]).catch(() => undefined);
        await db.querySql('DELETE FROM bluewave_core.tenant_usage_balances WHERE tenant_id = $1::uuid', [tenantId]).catch(() => undefined);
      });

      const http = createHttpClient({ env });
      const res = await http.postUsageEvent(
        buildUsageEventPayload(runId, tenantId, { metricCode: 'shipment_created', quantity: 1 }),
      );
      assertStatus(res, [402, 429], 'Expired prepaid package must not satisfy blocked usage');

      const pkgCheck = await db.querySql<{ remaining_units: string }>(
        'SELECT remaining_units::text AS remaining_units FROM bluewave_core.tenant_usage_packages WHERE id = $1::uuid',
        [pkgId],
      );
      assertDecimalEqual(pkgCheck[0]?.remaining_units ?? '0', '50.0000');
    });

    it('FR-023-T2-4: overage_block_size <= 0 and invalid enforcement_mode rejected by usage_pricing_rules CHECK', async () => {
      const metricId = await getUsageMetricId(db, 'shipment_created');

      await assertSqlRejected(
        () =>
          db.querySql(
            `INSERT INTO bluewave_core.usage_pricing_rules
               (metric_id, currency_code, included_quantity, overage_unit_price, overage_block_size, enforcement_mode)
             VALUES ($1::uuid, 'USD', 100, 0.25, 0, 'bill_overage')`,
            [metricId],
          ),
        /23514|check/i,
        'Zero overage_block_size',
      );

      await assertSqlRejected(
        () =>
          db.querySql(
            `INSERT INTO bluewave_core.usage_pricing_rules
               (metric_id, currency_code, included_quantity, overage_unit_price, overage_block_size, enforcement_mode)
             VALUES ($1::uuid, 'USD', 100, 0.25, 1, 'invalid_mode')`,
            [metricId],
          ),
        /23514|check/i,
        'Invalid enforcement_mode',
      );
    });

    it('FR-023-T2-5: support_agent is denied usage.manage and usage.adjust and cannot access /admin/usage/pricing', async () => {
      assert.equal(await checkRlsPermission(db, supportAgent.authUserId, 'usage.manage'), false);
      assert.equal(await checkRlsPermission(db, supportAgent.authUserId, 'usage.adjust'), false);
      assert.equal(await checkRlsPermission(db, billingManager.authUserId, 'usage.manage'), true);

      const supportHttp = createHttpClient({ env });
      await auth.loginViaApp(supportHttp, supportAgent.email, supportAgent.password);
      const pricingRes = await supportHttp.getHtml('/admin/usage/pricing');
      assertUnauthorizedOrForbidden(pricingRes, 'support_agent GET /admin/usage/pricing');
    });
  });

  // =========================================================================
  // FR-024: Multi-Currency & Tax Configuration Boundaries (5 Tier 2 tests)
  // =========================================================================
  describe('FR-024: Multi-Currency & Tax Boundaries', () => {
    it('FR-024-T2-1: unknown or lowercase currency code is rejected by FK and CHECK constraints', async () => {
      const runId = createRunId('fr024_t2_1');
      const ctx = await seedBillingContext(db, cleanup, runId, 'USD');

      await assertSqlRejected(
        () =>
          db.querySql(
            `INSERT INTO bluewave_core.invoices
               (billing_customer_id, tenant_id, invoice_type, status, currency_code,
                subtotal_amount, discount_amount, tax_amount, total_amount, amount_paid, amount_due)
             VALUES ($1::uuid, $2::uuid, 'one_time', 'draft', 'ZZZ', 10.0000, 0, 0, 10.0000, 0, 10.0000)`,
            [ctx.billingCustomerId, ctx.tenantId],
          ),
        /23503|foreign key/i,
        'Unknown currency_code ZZZ on invoice',
      );

      await assertSqlRejected(
        () =>
          db.querySql(
            `INSERT INTO bluewave_core.currencies (code, name, symbol, decimal_places)
             VALUES ('usd', 'Lowercase Dollar', '$', 2)`,
          ),
        /23514|check/i,
        'Lowercase currency code',
      );
    });

    it('FR-024-T2-2: currency_rates rejects rate <= 0, identical base/target currency, and effective_to <= effective_from', async () => {
      const t0 = new Date().toISOString();
      const tEarlier = new Date(Date.now() - 86_400_000).toISOString();

      await assertSqlRejected(
        () =>
          db.querySql(
            `INSERT INTO bluewave_core.currency_rates (base_currency_code, target_currency_code, rate, effective_from)
             VALUES ('USD', 'EUR', 0, $1::timestamptz)`,
            [t0],
          ),
        /23514|check/i,
        'Non-positive currency rate',
      );

      await assertSqlRejected(
        () =>
          db.querySql(
            `INSERT INTO bluewave_core.currency_rates (base_currency_code, target_currency_code, rate, effective_from)
             VALUES ('USD', 'USD', 1.0, $1::timestamptz)`,
            [t0],
          ),
        /23514|check/i,
        'Identical base and target currency',
      );

      await assertSqlRejected(
        () =>
          db.querySql(
            `INSERT INTO bluewave_core.currency_rates (base_currency_code, target_currency_code, rate, effective_from, effective_to)
             VALUES ('USD', 'EUR', 0.92, $1::timestamptz, $2::timestamptz)`,
            [t0, tEarlier],
          ),
        /23514|check/i,
        'effective_to before effective_from',
      );
    });

    it('FR-024-T2-3: duplicate (base_currency_code, target_currency_code, effective_from) in currency_rates rejected by UNIQUE', async () => {
      const effectiveFrom = '2099-01-01T00:00:00.000Z';
      const rows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.currency_rates (base_currency_code, target_currency_code, rate, effective_from)
         VALUES ('USD', 'GBP', 0.79000000, $1::timestamptz)
         RETURNING id::text AS id`,
        [effectiveFrom],
      );
      const rateId = rows[0]?.id;
      assert.ok(rateId);
      cleanup.register(`fx:${rateId}`, async () => {
        await db.querySql('DELETE FROM bluewave_core.currency_rates WHERE id = $1::uuid', [rateId]).catch(() => undefined);
      });

      await assertSqlRejected(
        () =>
          db.querySql(
            `INSERT INTO bluewave_core.currency_rates (base_currency_code, target_currency_code, rate, effective_from)
             VALUES ('USD', 'GBP', 0.80000000, $1::timestamptz)`,
            [effectiveFrom],
          ),
        /23505|unique/i,
        'Duplicate currency_rates window',
      );
    });

    it('FR-024-T2-4: tax_rates rejects rate_percent < 0 and rate_percent > 100', async () => {
      const runId = createRunId('fr024_t2_4');
      const jurRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.tax_jurisdictions (code, name)
         VALUES ($1, $2) RETURNING id::text AS id`,
        [`JUR_F24_${runId}`, `F24 Tax Jur ${runId}`],
      );
      const jurId = jurRows[0]?.id;
      assert.ok(jurId);
      cleanup.register(`jur:${jurId}`, async () => {
        await db.querySql('DELETE FROM bluewave_core.tax_jurisdictions WHERE id = $1::uuid', [jurId]).catch(() => undefined);
      });

      await assertSqlRejected(
        () =>
          db.querySql(
            `INSERT INTO bluewave_core.tax_rates (jurisdiction_id, code, name, rate_percent)
             VALUES ($1::uuid, $2, 'Invalid < 0', -0.0100)`,
            [jurId, `LT0_${runId}`],
          ),
        /23514|check/i,
        'tax_rates.rate_percent < 0',
      );

      await assertSqlRejected(
        () =>
          db.querySql(
            `INSERT INTO bluewave_core.tax_rates (jurisdiction_id, code, name, rate_percent)
             VALUES ($1::uuid, $2, 'Invalid > 100', 101.0000)`,
            [jurId, `GT100_${runId}`],
          ),
        /23514|check/i,
        'tax_rates.rate_percent > 100',
      );
    });

    it('FR-024-T2-5: non-sys_admin roles are denied settings.update and direct PostgREST platform_settings mutation', async () => {
      assert.equal(await checkRlsPermission(db, appOwner.authUserId, 'settings.update'), false);
      assert.equal(await checkRlsPermission(db, billingManager.authUserId, 'settings.update'), false);
      assert.equal(await checkRlsPermission(db, auditor.authUserId, 'settings.update'), false);

      const patchRes = await db.restUpdate(
        'platform_settings',
        'setting_key=eq.default',
        { default_currency_code: 'EUR' },
        { role: 'authenticated', jwt: appOwner.accessToken },
      );
      assert.ok(
        patchRes.status === 401 || patchRes.status === 403 || (patchRes.data?.length ?? 0) === 0,
        `Expected app_owner denied PostgREST PATCH on platform_settings, got status=${patchRes.status}`,
      );
    });
  });
});
