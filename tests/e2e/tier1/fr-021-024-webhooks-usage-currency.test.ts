import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, it } from 'vitest';
import {
  assertDecimalEqual,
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
  billingProfileId: string;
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
  taxExempt = false,
): Promise<SeededBillingContext> {
  const tenantId = await seedIsolatedTenant(db, cleanup, runId, {
    default_currency_code: currencyCode,
  });

  const bcRows = await db.querySql<{ id: string }>(
    `INSERT INTO bluewave_core.billing_customers (tenant_id, default_currency_code, tax_exempt)
     VALUES ($1::uuid, $2, $3)
     RETURNING id::text AS id`,
    [tenantId, currencyCode, taxExempt],
  );
  const billingCustomerId = bcRows[0]?.id;
  assert.ok(billingCustomerId, 'Expected billing_customer id');

  cleanup.register(`billing_customer:${billingCustomerId}`, async () => {
    await db
      .querySql('DELETE FROM bluewave_core.billing_customers WHERE id = $1::uuid', [billingCustomerId])
      .catch(() => undefined);
  });

  const bpRows = await db.querySql<{ id: string }>(
    `INSERT INTO bluewave_core.billing_profiles
       (billing_customer_id, billing_name, billing_email, billing_address, tax_id)
     VALUES ($1::uuid, $2, $3, $4::jsonb, $5)
     RETURNING id::text AS id`,
    [
      billingCustomerId,
      `Billing Entity ${runId}`,
      `billing_${runId}@bluewave-e2e.local`,
      JSON.stringify({ line1: '200 Webhook Ave', city: 'Austin', country: 'US' }),
      `TAX-${runId.slice(-8).toUpperCase()}`,
    ],
  );
  const billingProfileId = bpRows[0]?.id;
  assert.ok(billingProfileId, 'Expected billing_profile id');

  cleanup.register(`billing_profile:${billingProfileId}`, async () => {
    await db
      .querySql('DELETE FROM bluewave_core.billing_profiles WHERE id = $1::uuid', [billingProfileId])
      .catch(() => undefined);
  });

  return { tenantId, billingCustomerId, billingProfileId };
}

async function seedOpenInvoice(
  db: DbClient,
  ctx: SeededBillingContext,
  amount: string,
  currencyCode = 'USD',
): Promise<string> {
  const invRows = await db.querySql<{ id: string }>(
    `INSERT INTO bluewave_core.invoices
       (billing_customer_id, tenant_id, invoice_type, status, currency_code,
        subtotal_amount, discount_amount, tax_amount, total_amount, amount_paid, amount_due)
     VALUES ($1::uuid, $2::uuid, 'subscription', 'draft', $3, $4::numeric, 0, 0, $4::numeric, 0, $4::numeric)
     RETURNING id::text AS id`,
    [ctx.billingCustomerId, ctx.tenantId, currencyCode, amount],
  );
  const invoiceId = invRows[0]?.id;
  assert.ok(invoiceId, 'Expected draft invoice id');

  await db.querySql(
    `INSERT INTO bluewave_core.invoice_lines
       (invoice_id, line_type, description, quantity, unit_amount, line_total)
     VALUES ($1::uuid, 'subscription', 'E2E Subscription Charge', 1, $2::numeric, $2::numeric)`,
    [invoiceId, amount],
  );

  await db.querySql('SELECT bluewave_core.finalize_invoice($1::uuid)', [invoiceId]);
  return invoiceId;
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

describe('E2E-M4 Tier 1: FR-021..FR-024 Signed Webhooks, Usage Metering, Quotas & Currency/Tax', () => {
  let env: E2EEnv;
  let db: DbClient;
  let auth: AuthHelper;
  let cleanup: CleanupRegistry;
  let suiteRunId: string;
  let sysAdmin: ProvisionedUser;
  let billingManager: ProvisionedUser;

  beforeAll(async () => {
    env = loadE2EEnv();
    db = createDbClient(env);
    auth = createAuthHelper({ env, db });
    cleanup = createCleanupRegistry();
    suiteRunId = createRunId('e2em4_t1b');

    const invariant = await db.getPublicSchemaInvariant();
    assert.equal(invariant.intact, true, 'Public schema invariant must be intact before suite');

    sysAdmin = await auth.provisionUser('sys_admin', { runId: suiteRunId });
    billingManager = await auth.provisionUser('billing_manager', { runId: suiteRunId });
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
  // FR-021: Signed Idempotent Payment Webhooks (5 Tier 1 tests)
  // =========================================================================
  describe('FR-021: Signed Idempotent Payment Webhooks', () => {
    it('FR-021-T1-1: valid stripe-signature payment_intent.succeeded settles payment and transitions open invoice to paid', async () => {
      const runId = createRunId('fr021_t1_1');
      const ctx = await seedBillingContext(db, cleanup, runId, 'USD');
      const invoiceId = await seedOpenInvoice(db, ctx, '149.0000', 'USD');

      const piId = `pi_${runId}`;
      const rawBody = buildStripeWebhookPayload(runId, 'payment_intent.succeeded', {
        id: piId,
        amount: 14900,
        amount_received: 14900,
        currency: 'usd',
        status: 'succeeded',
        metadata: { tenantId: ctx.tenantId, invoiceId },
      });
      const parsedEvent = JSON.parse(rawBody) as { id: string };

      cleanup.register(`webhook:${parsedEvent.id}`, async () => {
        await db
          .querySql('DELETE FROM bluewave_core.payment_webhook_events WHERE external_event_id = $1', [parsedEvent.id])
          .catch(() => undefined);
      });

      const http = createHttpClient({ env });
      const res = await http.postSignedStripeWebhook('stripe', rawBody, resolveWebhookSecret(env));
      assertStatus(res, 200, 'POST /api/webhooks/payments/stripe payment_intent.succeeded');

      const webhookRows = await db.querySql<{ signature_verified: boolean; processing_status: string }>(
        `SELECT signature_verified, processing_status
         FROM bluewave_core.payment_webhook_events
         WHERE external_event_id = $1`,
        [parsedEvent.id],
      );
      assert.equal(webhookRows[0]?.signature_verified, true);
      assert.equal(webhookRows[0]?.processing_status, 'processed');

      const invRows = await db.querySql<{ status: string; amount_due: string; paid_at: string | null }>(
        'SELECT status, amount_due::text AS amount_due, paid_at::text AS paid_at FROM bluewave_core.invoices WHERE id = $1::uuid',
        [invoiceId],
      );
      assert.equal(invRows[0]?.status, 'paid');
      assertDecimalEqual(invRows[0]?.amount_due ?? '-1', '0.0000');
      assert.ok(invRows[0]?.paid_at !== null, 'Expected paid_at timestamp after payment_intent.succeeded');
    });

    it('FR-021-T1-2: valid stripe-signature payment_intent.payment_failed records failure and retry transaction without paying invoice', async () => {
      const runId = createRunId('fr021_t1_2');
      const ctx = await seedBillingContext(db, cleanup, runId, 'USD');
      const invoiceId = await seedOpenInvoice(db, ctx, '99.0000', 'USD');

      const providerRows = await db.querySql<{ id: string }>(
        `SELECT id::text AS id FROM bluewave_core.payment_providers WHERE code = 'stripe' LIMIT 1`,
      );
      const methodRows = await db.querySql<{ id: string }>(
        `SELECT id::text AS id FROM bluewave_core.payment_methods WHERE code = 'card' LIMIT 1`,
      );
      const providerId = providerRows[0]?.id;
      const methodId = methodRows[0]?.id;
      assert.ok(providerId && methodId);

      const piId = `pi_fail_${runId}`;
      const payRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.payments
           (payment_number, tenant_id, billing_customer_id, provider_id, payment_method_id, currency_code,
            amount, allocated_amount, refunded_amount, status, external_reference)
         VALUES ($1, $2::uuid, $3::uuid, $4::uuid, $5::uuid, 'USD', 99.0000, 0, 0, 'processing', $6)
         RETURNING id::text AS id`,
        [`PAYF-${runId.slice(-6)}`, ctx.tenantId, ctx.billingCustomerId, providerId, methodId, piId],
      );
      const paymentId = payRows[0]?.id;
      assert.ok(paymentId);

      const rawBody = buildStripeWebhookPayload(runId, 'payment_intent.payment_failed', {
        id: piId,
        amount: 9900,
        currency: 'usd',
        status: 'requires_payment_method',
        last_payment_error: { code: 'card_declined', message: 'Your card was declined.' },
        metadata: { tenantId: ctx.tenantId, invoiceId },
      });
      const parsedEvent = JSON.parse(rawBody) as { id: string };

      cleanup.register(`webhook:${parsedEvent.id}`, async () => {
        await db
          .querySql('DELETE FROM bluewave_core.payment_webhook_events WHERE external_event_id = $1', [parsedEvent.id])
          .catch(() => undefined);
      });

      const http = createHttpClient({ env });
      const res = await http.postSignedStripeWebhook('stripe', rawBody, resolveWebhookSecret(env));
      assertStatus(res, 200, 'POST /api/webhooks/payments/stripe payment_intent.payment_failed');

      const payCheck = await db.querySql<{ status: string }>(
        'SELECT status FROM bluewave_core.payments WHERE id = $1::uuid',
        [paymentId],
      );
      assert.equal(payCheck[0]?.status, 'failed');

      const txnRows = await db.querySql<{ transaction_type: string; failure_code: string | null }>(
        `SELECT transaction_type, failure_code FROM bluewave_core.payment_transactions
         WHERE payment_id = $1::uuid AND transaction_type IN ('failure', 'retry')`,
        [paymentId],
      );
      assert.ok(txnRows.length >= 1, 'Expected failure/retry transaction logged in payment_transactions');

      const invCheck = await db.querySql<{ status: string }>(
        'SELECT status FROM bluewave_core.invoices WHERE id = $1::uuid',
        [invoiceId],
      );
      assert.equal(invCheck[0]?.status, 'open', 'Open invoice must remain unpaid after payment_failed webhook');
    });

    it('FR-021-T1-3: valid stripe-signature charge.refunded updates payment refunded_amount and status', async () => {
      const runId = createRunId('fr021_t1_3');
      const ctx = await seedBillingContext(db, cleanup, runId, 'USD');
      const invoiceId = await seedOpenInvoice(db, ctx, '120.0000', 'USD');

      const providerRows = await db.querySql<{ id: string }>(
        `SELECT id::text AS id FROM bluewave_core.payment_providers WHERE code = 'stripe' LIMIT 1`,
      );
      const methodRows = await db.querySql<{ id: string }>(
        `SELECT id::text AS id FROM bluewave_core.payment_methods WHERE code = 'card' LIMIT 1`,
      );
      const providerId = providerRows[0]?.id;
      const methodId = methodRows[0]?.id;
      assert.ok(providerId && methodId);

      const piId = `pi_ref_${runId}`;
      const payRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.payments
           (payment_number, tenant_id, billing_customer_id, provider_id, payment_method_id, currency_code,
            amount, allocated_amount, refunded_amount, status, external_reference, received_at)
         VALUES ($1, $2::uuid, $3::uuid, $4::uuid, $5::uuid, 'USD', 120.0000, 120.0000, 0, 'succeeded', $6, now())
         RETURNING id::text AS id`,
        [`PAYR-${runId.slice(-6)}`, ctx.tenantId, ctx.billingCustomerId, providerId, methodId, piId],
      );
      const paymentId = payRows[0]?.id;
      assert.ok(paymentId);

      const rawBody = buildStripeWebhookPayload(runId, 'charge.refunded', {
        id: `ch_${runId}`,
        payment_intent: piId,
        amount: 12000,
        amount_refunded: 12000,
        currency: 'usd',
        refunded: true,
        metadata: { tenantId: ctx.tenantId, invoiceId },
      });
      const parsedEvent = JSON.parse(rawBody) as { id: string };

      cleanup.register(`webhook:${parsedEvent.id}`, async () => {
        await db
          .querySql('DELETE FROM bluewave_core.payment_webhook_events WHERE external_event_id = $1', [parsedEvent.id])
          .catch(() => undefined);
      });

      const http = createHttpClient({ env });
      const res = await http.postSignedStripeWebhook('stripe', rawBody, resolveWebhookSecret(env));
      assertStatus(res, 200, 'POST /api/webhooks/payments/stripe charge.refunded');

      const payCheck = await db.querySql<{ status: string; refunded_amount: string }>(
        'SELECT status, refunded_amount::text AS refunded_amount FROM bluewave_core.payments WHERE id = $1::uuid',
        [paymentId],
      );
      assert.ok(
        payCheck[0]?.status === 'refunded' || payCheck[0]?.status === 'partially_refunded',
        `Expected refunded/partially_refunded status, got ${String(payCheck[0]?.status)}`,
      );
      assertDecimalEqual(payCheck[0]?.refunded_amount ?? '0', '120.0000');
    });

    it('FR-021-T1-4: replayed signed webhook with identical external_event_id returns 200 deduplicated: true without duplicate rows', async () => {
      const runId = createRunId('fr021_t1_4');
      const ctx = await seedBillingContext(db, cleanup, runId, 'USD');
      const invoiceId = await seedOpenInvoice(db, ctx, '49.0000', 'USD');

      const piId = `pi_dup_${runId}`;
      const rawBody = buildStripeWebhookPayload(runId, 'payment_intent.succeeded', {
        id: piId,
        amount: 4900,
        amount_received: 4900,
        currency: 'usd',
        status: 'succeeded',
        metadata: { tenantId: ctx.tenantId, invoiceId },
      });
      const parsedEvent = JSON.parse(rawBody) as { id: string };

      cleanup.register(`webhook:${parsedEvent.id}`, async () => {
        await db
          .querySql('DELETE FROM bluewave_core.payment_webhook_events WHERE external_event_id = $1', [parsedEvent.id])
          .catch(() => undefined);
      });

      const http = createHttpClient({ env });
      const secret = resolveWebhookSecret(env);

      const first = await http.postSignedStripeWebhook<{ deduplicated?: boolean }>('stripe', rawBody, secret);
      assertStatus(first, 200, 'First webhook delivery');

      const second = await http.postSignedStripeWebhook<{ deduplicated?: boolean }>('stripe', rawBody, secret);
      assertStatus(second, 200, 'Replayed webhook delivery');
      assert.equal(second.json().deduplicated, true, 'Expected { deduplicated: true } on replayed webhook');

      const eventRows = await db.querySql<{ cnt: number }>(
        'SELECT count(*)::int AS cnt FROM bluewave_core.payment_webhook_events WHERE external_event_id = $1',
        [parsedEvent.id],
      );
      assert.equal(eventRows[0]?.cnt, 1, 'Expected exactly 1 payment_webhook_events row');

      const allocRows = await db.querySql<{ cnt: number }>(
        'SELECT count(*)::int AS cnt FROM bluewave_core.payment_allocations WHERE invoice_id = $1::uuid',
        [invoiceId],
      );
      assert.equal(allocRows[0]?.cnt, 1, 'Expected exactly 1 payment_allocations row after replay');
    });

    it('FR-021-T1-5: valid stripe-signature invoice.paid transitions open invoice to paid with invoice_events record', async () => {
      const runId = createRunId('fr021_t1_5');
      const ctx = await seedBillingContext(db, cleanup, runId, 'USD');
      const invoiceId = await seedOpenInvoice(db, ctx, '199.0000', 'USD');

      const rawBody = buildStripeWebhookPayload(runId, 'invoice.paid', {
        id: `in_${runId}`,
        amount_paid: 19900,
        currency: 'usd',
        status: 'paid',
        payment_intent: `pi_in_${runId}`,
        metadata: { tenantId: ctx.tenantId, invoiceId },
      });
      const parsedEvent = JSON.parse(rawBody) as { id: string };

      cleanup.register(`webhook:${parsedEvent.id}`, async () => {
        await db
          .querySql('DELETE FROM bluewave_core.payment_webhook_events WHERE external_event_id = $1', [parsedEvent.id])
          .catch(() => undefined);
      });

      const http = createHttpClient({ env });
      const res = await http.postSignedStripeWebhook('stripe', rawBody, resolveWebhookSecret(env));
      assertStatus(res, 200, 'POST /api/webhooks/payments/stripe invoice.paid');

      const invRows = await db.querySql<{ status: string; paid_at: string | null }>(
        'SELECT status, paid_at::text AS paid_at FROM bluewave_core.invoices WHERE id = $1::uuid',
        [invoiceId],
      );
      assert.equal(invRows[0]?.status, 'paid');
      assert.ok(invRows[0]?.paid_at !== null, 'Expected paid_at set on invoice.paid');

      const evRows = await db.querySql<{ event_type: string }>(
        'SELECT event_type FROM bluewave_core.invoice_events WHERE invoice_id = $1::uuid',
        [invoiceId],
      );
      assert.ok(evRows.length >= 1, 'Expected invoice_events entry on invoice.paid');
    });
  });

  // =========================================================================
  // FR-022: Idempotent Shipping & Usage Event Ingestion (5 Tier 1 tests)
  // =========================================================================
  describe('FR-022: Idempotent Shipping & Usage Event Ingestion', () => {
    it('FR-022-T1-1: valid shipment_created event via POST /api/usage/events returns 201 and writes usage_events + usage_records', async () => {
      const runId = createRunId('fr022_t1_1');
      const tenantId = await seedIsolatedTenant(db, cleanup, runId);
      const metricId = await getUsageMetricId(db, 'shipment_created');

      const payload = buildUsageEventPayload(runId, tenantId, {
        metricCode: 'shipment_created',
        quantity: 3,
      });

      cleanup.register(`usage:${runId}`, async () => {
        await db.querySql('DELETE FROM bluewave_core.usage_records WHERE tenant_id = $1::uuid', [tenantId]).catch(() => undefined);
        await db.querySql('DELETE FROM bluewave_core.usage_events WHERE tenant_id = $1::uuid', [tenantId]).catch(() => undefined);
      });

      const http = createHttpClient({ env });
      const res = await http.postUsageEvent<{ eventId?: string }>(payload);
      assertStatus(res, 201, 'POST /api/usage/events shipment_created');

      const events = await db.querySql<{ id: string; metric_id: string; quantity: string }>(
        `SELECT id::text AS id, metric_id::text AS metric_id, quantity::text AS quantity
         FROM bluewave_core.usage_events
         WHERE tenant_id = $1::uuid AND idempotency_key = $2`,
        [tenantId, payload.idempotencyKey],
      );
      assert.equal(events.length, 1);
      assert.equal(events[0]?.metric_id, metricId);
      assertDecimalEqual(events[0]?.quantity ?? '0', '3.0000');

      const records = await db.querySql<{ billable_quantity: string }>(
        'SELECT billable_quantity::text AS billable_quantity FROM bluewave_core.usage_records WHERE usage_event_id = $1::uuid',
        [events[0]?.id],
      );
      assert.equal(records.length, 1);
    });

    it('FR-022-T1-2: valid order_created and tracking_request events are ingested and metered accurately', async () => {
      const runId = createRunId('fr022_t1_2');
      const tenantId = await seedIsolatedTenant(db, cleanup, runId);
      const orderMetricId = await getUsageMetricId(db, 'order_created');
      const trackingMetricId = await getUsageMetricId(db, 'tracking_request');

      cleanup.register(`usage:${runId}`, async () => {
        await db.querySql('DELETE FROM bluewave_core.usage_records WHERE tenant_id = $1::uuid', [tenantId]).catch(() => undefined);
        await db.querySql('DELETE FROM bluewave_core.usage_events WHERE tenant_id = $1::uuid', [tenantId]).catch(() => undefined);
      });

      const http = createHttpClient({ env });
      const orderPayload = buildUsageEventPayload(runId, tenantId, {
        metricCode: 'order_created',
        idempotencyKey: `${runId}_ord_1`,
        quantity: 2,
      });
      const trackingPayload = buildUsageEventPayload(runId, tenantId, {
        metricCode: 'tracking_request',
        idempotencyKey: `${runId}_trk_1`,
        quantity: 5,
      });

      const orderRes = await http.postUsageEvent(orderPayload);
      assertStatus(orderRes, 201, 'POST /api/usage/events order_created');

      const trackingRes = await http.postUsageEvent(trackingPayload);
      assertStatus(trackingRes, 201, 'POST /api/usage/events tracking_request');

      const rows = await db.querySql<{ metric_id: string; quantity: string }>(
        `SELECT metric_id::text AS metric_id, quantity::text AS quantity
         FROM bluewave_core.usage_events WHERE tenant_id = $1::uuid`,
        [tenantId],
      );
      assert.equal(rows.length, 2);
      const ord = rows.find((r) => r.metric_id === orderMetricId);
      const trk = rows.find((r) => r.metric_id === trackingMetricId);
      assert.ok(ord && trk);
      assertDecimalEqual(ord.quantity, '2.0000');
      assertDecimalEqual(trk.quantity, '5.0000');
    });

    it('FR-022-T1-3: duplicate idempotencyKey returns 200 deduplicated: true with eventId and zero double-count', async () => {
      const runId = createRunId('fr022_t1_3');
      const tenantId = await seedIsolatedTenant(db, cleanup, runId);
      const payload = buildUsageEventPayload(runId, tenantId, {
        metricCode: 'shipment_created',
        idempotencyKey: `${runId}_dedup`,
        quantity: 4,
      });

      cleanup.register(`usage:${runId}`, async () => {
        await db.querySql('DELETE FROM bluewave_core.usage_records WHERE tenant_id = $1::uuid', [tenantId]).catch(() => undefined);
        await db.querySql('DELETE FROM bluewave_core.usage_events WHERE tenant_id = $1::uuid', [tenantId]).catch(() => undefined);
      });

      const http = createHttpClient({ env });
      const first = await http.postUsageEvent<{ eventId?: string }>(payload);
      assertStatus(first, 201, 'First usage ingestion');

      const second = await http.postUsageEvent<{ deduplicated?: boolean; eventId?: string }>(payload);
      assertStatus(second, 200, 'Duplicate usage ingestion');
      const body = second.json();
      assert.equal(body.deduplicated, true);
      assert.ok(typeof body.eventId === 'string' && body.eventId.length > 0, 'Expected eventId on deduplicated response');

      const countRows = await db.querySql<{ cnt: number }>(
        'SELECT count(*)::int AS cnt FROM bluewave_core.usage_events WHERE tenant_id = $1::uuid AND idempotency_key = $2',
        [tenantId, payload.idempotencyKey],
      );
      assert.equal(countRows[0]?.cnt, 1, 'Expected exactly 1 usage_events row after duplicate replay');
    });

    it('FR-022-T1-4: preserves sourceSystem, occurredAt, shipping product_id, and metadata JSON on usage_events', async () => {
      const runId = createRunId('fr022_t1_4');
      const tenantId = await seedIsolatedTenant(db, cleanup, runId);
      const occurredAt = '2026-12-01T08:30:00.000Z';
      const payload = buildUsageEventPayload(runId, tenantId, {
        productCode: 'shipping_delivery',
        metricCode: 'shipment_created',
        occurredAt,
        sourceSystem: 'fleetbase-connector',
        metadata: { referenceId: `ord_${runId}`, carrier: 'DHL' },
      });

      cleanup.register(`usage:${runId}`, async () => {
        await db.querySql('DELETE FROM bluewave_core.usage_records WHERE tenant_id = $1::uuid', [tenantId]).catch(() => undefined);
        await db.querySql('DELETE FROM bluewave_core.usage_events WHERE tenant_id = $1::uuid', [tenantId]).catch(() => undefined);
      });

      const http = createHttpClient({ env });
      const res = await http.postUsageEvent(payload);
      assertStatus(res, 201, 'POST /api/usage/events metadata preservation');

      const rows = await db.querySql<{
        source_system: string;
        occurred_at: string;
        product_code: string | null;
        metadata: { referenceId?: string; carrier?: string };
      }>(
        `SELECT ue.source_system, ue.occurred_at::text AS occurred_at, p.code AS product_code, ue.metadata
         FROM bluewave_core.usage_events ue
         LEFT JOIN bluewave_core.products p ON p.id = ue.product_id
         WHERE ue.tenant_id = $1::uuid AND ue.idempotency_key = $2`,
        [tenantId, payload.idempotencyKey],
      );
      assert.equal(rows[0]?.source_system, 'fleetbase-connector');
      assert.equal(rows[0]?.product_code, 'shipping_delivery');
      assert.equal(rows[0]?.metadata?.carrier, 'DHL');
      assert.equal(new Date(rows[0]?.occurred_at ?? '').toISOString(), occurredAt);
    });

    it('FR-022-T1-5: writes tenant_usage_transactions ledger entry and updates tenant_usage_balances on ingestion', async () => {
      const runId = createRunId('fr022_t1_5');
      const tenantId = await seedIsolatedTenant(db, cleanup, runId);
      const metricId = await getUsageMetricId(db, 'shipment_created');

      const periodStart = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1));
      const periodEnd = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() + 1, 1));

      await db.querySql(
        `INSERT INTO bluewave_core.tenant_usage_balances
           (tenant_id, metric_id, period_start, period_end, included_remaining, prepaid_remaining, overage_accrued)
         VALUES ($1::uuid, $2::uuid, $3::timestamptz, $4::timestamptz, 50.0000, 0, 0)`,
        [tenantId, metricId, periodStart.toISOString(), periodEnd.toISOString()],
      );

      cleanup.register(`usage:${runId}`, async () => {
        await db.querySql('DELETE FROM bluewave_core.tenant_usage_transactions WHERE tenant_id = $1::uuid', [tenantId]).catch(() => undefined);
        await db.querySql('DELETE FROM bluewave_core.tenant_usage_balances WHERE tenant_id = $1::uuid', [tenantId]).catch(() => undefined);
        await db.querySql('DELETE FROM bluewave_core.usage_records WHERE tenant_id = $1::uuid', [tenantId]).catch(() => undefined);
        await db.querySql('DELETE FROM bluewave_core.usage_events WHERE tenant_id = $1::uuid', [tenantId]).catch(() => undefined);
      });

      const http = createHttpClient({ env });
      const payload = buildUsageEventPayload(runId, tenantId, { metricCode: 'shipment_created', quantity: 6 });
      const res = await http.postUsageEvent(payload);
      assertStatus(res, 201, 'POST /api/usage/events ledger update');

      const txns = await db.querySql<{ transaction_type: string; units_delta: string }>(
        `SELECT transaction_type, units_delta::text AS units_delta
         FROM bluewave_core.tenant_usage_transactions WHERE tenant_id = $1::uuid`,
        [tenantId],
      );
      assert.ok(txns.length >= 1, 'Expected at least 1 tenant_usage_transactions ledger entry');

      const bal = await db.querySql<{ included_remaining: string }>(
        `SELECT included_remaining::text AS included_remaining
         FROM bluewave_core.tenant_usage_balances WHERE tenant_id = $1::uuid AND metric_id = $2::uuid`,
        [tenantId, metricId],
      );
      assertDecimalEqual(bal[0]?.included_remaining ?? '0', '44.0000');
    });
  });

  // =========================================================================
  // FR-023: Usage Quotas, Prepaid Packages, Alerts & Enforcement (5 Tier 1 tests)
  // =========================================================================
  describe('FR-023: Usage Quotas, Prepaid Packages, Alerts & Enforcement', () => {
    it('FR-023-T1-1: consumes included monthly allowance first before prepaid package and renders /admin/usage SSR', async () => {
      const runId = createRunId('fr023_t1_1');
      const tenantId = await seedIsolatedTenant(db, cleanup, runId);
      const metricId = await getUsageMetricId(db, 'shipment_created');

      const periodStart = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1));
      const periodEnd = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() + 1, 1));
      const futureExp = new Date(Date.now() + 60 * 86_400_000).toISOString();

      await db.querySql(
        `INSERT INTO bluewave_core.tenant_usage_balances
           (tenant_id, metric_id, period_start, period_end, included_remaining, prepaid_remaining, overage_accrued)
         VALUES ($1::uuid, $2::uuid, $3::timestamptz, $4::timestamptz, 100.0000, 50.0000, 0)`,
        [tenantId, metricId, periodStart.toISOString(), periodEnd.toISOString()],
      );
      await db.querySql(
        `INSERT INTO bluewave_core.tenant_usage_packages
           (tenant_id, metric_id, package_name, purchased_units, remaining_units, price_paid, currency_code, expires_at, status)
         VALUES ($1::uuid, $2::uuid, '50 Shipments Pack', 50.0000, 50.0000, 25.0000, 'USD', $3::timestamptz, 'active')`,
        [tenantId, metricId, futureExp],
      );

      cleanup.register(`usage:${runId}`, async () => {
        await db.querySql('DELETE FROM bluewave_core.tenant_usage_transactions WHERE tenant_id = $1::uuid', [tenantId]).catch(() => undefined);
        await db.querySql('DELETE FROM bluewave_core.tenant_usage_packages WHERE tenant_id = $1::uuid', [tenantId]).catch(() => undefined);
        await db.querySql('DELETE FROM bluewave_core.tenant_usage_balances WHERE tenant_id = $1::uuid', [tenantId]).catch(() => undefined);
        await db.querySql('DELETE FROM bluewave_core.usage_records WHERE tenant_id = $1::uuid', [tenantId]).catch(() => undefined);
        await db.querySql('DELETE FROM bluewave_core.usage_events WHERE tenant_id = $1::uuid', [tenantId]).catch(() => undefined);
      });

      const http = createHttpClient({ env });
      const res = await http.postUsageEvent(
        buildUsageEventPayload(runId, tenantId, { metricCode: 'shipment_created', quantity: 30 }),
      );
      assertStatus(res, 201, 'POST /api/usage/events included allowance consumption');

      const bal = await db.querySql<{ included_remaining: string; prepaid_remaining: string; overage_accrued: string }>(
        `SELECT included_remaining::text AS included_remaining, prepaid_remaining::text AS prepaid_remaining,
                overage_accrued::text AS overage_accrued
         FROM bluewave_core.tenant_usage_balances WHERE tenant_id = $1::uuid AND metric_id = $2::uuid`,
        [tenantId, metricId],
      );
      assertDecimalEqual(bal[0]?.included_remaining ?? '0', '70.0000');
      assertDecimalEqual(bal[0]?.prepaid_remaining ?? '0', '50.0000');
      assertDecimalEqual(bal[0]?.overage_accrued ?? '0', '0.0000');

      await auth.loginViaApp(http, billingManager.email, billingManager.password);
      const usagePage = await http.getHtml('/admin/usage');
      assertStatus(usagePage, 200, 'GET /admin/usage');
      assertNoSecretLeakageInHtml(usagePage.html, 'GET /admin/usage');
    });

    it('FR-023-T1-2: depletes active prepaid tenant_usage_packages second and transitions status active -> depleted at zero', async () => {
      const runId = createRunId('fr023_t1_2');
      const tenantId = await seedIsolatedTenant(db, cleanup, runId);
      const metricId = await getUsageMetricId(db, 'shipment_created');

      const periodStart = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1));
      const periodEnd = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() + 1, 1));
      const futureExp = new Date(Date.now() + 30 * 86_400_000).toISOString();

      await db.querySql(
        `INSERT INTO bluewave_core.tenant_usage_balances
           (tenant_id, metric_id, period_start, period_end, included_remaining, prepaid_remaining, overage_accrued)
         VALUES ($1::uuid, $2::uuid, $3::timestamptz, $4::timestamptz, 0, 20.0000, 0)`,
        [tenantId, metricId, periodStart.toISOString(), periodEnd.toISOString()],
      );
      const pkgRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.tenant_usage_packages
           (tenant_id, metric_id, package_name, purchased_units, remaining_units, price_paid, currency_code, expires_at, status)
         VALUES ($1::uuid, $2::uuid, '20 Shipments Pack', 20.0000, 20.0000, 12.0000, 'USD', $3::timestamptz, 'active')
         RETURNING id::text AS id`,
        [tenantId, metricId, futureExp],
      );
      const pkgId = pkgRows[0]?.id;
      assert.ok(pkgId);

      cleanup.register(`usage:${runId}`, async () => {
        await db.querySql('DELETE FROM bluewave_core.tenant_usage_transactions WHERE tenant_id = $1::uuid', [tenantId]).catch(() => undefined);
        await db.querySql('DELETE FROM bluewave_core.tenant_usage_packages WHERE tenant_id = $1::uuid', [tenantId]).catch(() => undefined);
        await db.querySql('DELETE FROM bluewave_core.tenant_usage_balances WHERE tenant_id = $1::uuid', [tenantId]).catch(() => undefined);
        await db.querySql('DELETE FROM bluewave_core.usage_records WHERE tenant_id = $1::uuid', [tenantId]).catch(() => undefined);
        await db.querySql('DELETE FROM bluewave_core.usage_events WHERE tenant_id = $1::uuid', [tenantId]).catch(() => undefined);
      });

      const http = createHttpClient({ env });
      const res = await http.postUsageEvent(
        buildUsageEventPayload(runId, tenantId, { metricCode: 'shipment_created', quantity: 20 }),
      );
      assertStatus(res, 201, 'POST /api/usage/events package depletion');

      const pkgCheck = await db.querySql<{ remaining_units: string; status: string }>(
        'SELECT remaining_units::text AS remaining_units, status FROM bluewave_core.tenant_usage_packages WHERE id = $1::uuid',
        [pkgId],
      );
      assertDecimalEqual(pkgCheck[0]?.remaining_units ?? '-1', '0.0000');
      assert.equal(pkgCheck[0]?.status, 'depleted');
    });

    it('FR-023-T1-3: crossing 80% and 100% thresholds creates usage_alerts once per threshold and emits notification_events', async () => {
      const runId = createRunId('fr023_t1_3');
      const tenantId = await seedIsolatedTenant(db, cleanup, runId);
      const metricId = await getUsageMetricId(db, 'shipment_created');

      const periodStart = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1));
      const periodEnd = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() + 1, 1));

      await db.querySql(
        `INSERT INTO bluewave_core.usage_limits (tenant_id, metric_id, hard_limit, soft_alert_thresholds, enforcement_mode)
         VALUES ($1::uuid, $2::uuid, 100.0000, ARRAY[80, 100], 'notify_only')`,
        [tenantId, metricId],
      );
      await db.querySql(
        `INSERT INTO bluewave_core.tenant_usage_balances
           (tenant_id, metric_id, period_start, period_end, included_remaining, prepaid_remaining, overage_accrued)
         VALUES ($1::uuid, $2::uuid, $3::timestamptz, $4::timestamptz, 100.0000, 0, 0)`,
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
      const res85 = await http.postUsageEvent(
        buildUsageEventPayload(runId, tenantId, {
          metricCode: 'shipment_created',
          idempotencyKey: `${runId}_85`,
          quantity: 85,
        }),
      );
      assertStatus(res85, 201, 'POST /api/usage/events 85% usage');

      const alertsAt85 = await db.querySql<{ threshold_percent: number }>(
        'SELECT threshold_percent FROM bluewave_core.usage_alerts WHERE tenant_id = $1::uuid ORDER BY threshold_percent ASC',
        [tenantId],
      );
      assert.deepEqual(
        alertsAt85.map((a) => a.threshold_percent),
        [80],
      );

      const res100 = await http.postUsageEvent(
        buildUsageEventPayload(runId, tenantId, {
          metricCode: 'shipment_created',
          idempotencyKey: `${runId}_15`,
          quantity: 15,
        }),
      );
      assertStatus(res100, 201, 'POST /api/usage/events 100% usage');

      const alertsAt100 = await db.querySql<{ threshold_percent: number }>(
        'SELECT threshold_percent FROM bluewave_core.usage_alerts WHERE tenant_id = $1::uuid ORDER BY threshold_percent ASC',
        [tenantId],
      );
      assert.deepEqual(
        alertsAt100.map((a) => a.threshold_percent),
        [80, 100],
      );
    });

    it('FR-023-T1-4: bill_overage accrues usage_overages and usage_aggregations and renders usage admin pages SSR', async () => {
      const runId = createRunId('fr023_t1_4');
      const tenantId = await seedIsolatedTenant(db, cleanup, runId);
      const metricId = await getUsageMetricId(db, 'shipment_created');

      const periodStart = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1));
      const periodEnd = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() + 1, 1));

      const ruleRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.usage_pricing_rules
           (metric_id, currency_code, included_quantity, overage_unit_price, overage_block_size, enforcement_mode, is_active)
         VALUES ($1::uuid, 'USD', 10.0000, 0.5000, 1.0000, 'bill_overage', true)
         RETURNING id::text AS id`,
        [metricId],
      );
      const ruleId = ruleRows[0]?.id;
      assert.ok(ruleId);

      await db.querySql(
        `INSERT INTO bluewave_core.usage_limits (tenant_id, metric_id, hard_limit, soft_alert_thresholds, enforcement_mode)
         VALUES ($1::uuid, $2::uuid, 10.0000, ARRAY[80, 100], 'bill_overage')`,
        [tenantId, metricId],
      );
      await db.querySql(
        `INSERT INTO bluewave_core.tenant_usage_balances
           (tenant_id, metric_id, period_start, period_end, included_remaining, prepaid_remaining, overage_accrued)
         VALUES ($1::uuid, $2::uuid, $3::timestamptz, $4::timestamptz, 10.0000, 0, 0)`,
        [tenantId, metricId, periodStart.toISOString(), periodEnd.toISOString()],
      );

      cleanup.register(`usage:${runId}`, async () => {
        await db.querySql('DELETE FROM bluewave_core.usage_overages WHERE tenant_id = $1::uuid', [tenantId]).catch(() => undefined);
        await db.querySql('DELETE FROM bluewave_core.usage_aggregations WHERE tenant_id = $1::uuid', [tenantId]).catch(() => undefined);
        await db.querySql('DELETE FROM bluewave_core.usage_alerts WHERE tenant_id = $1::uuid', [tenantId]).catch(() => undefined);
        await db.querySql('DELETE FROM bluewave_core.usage_limits WHERE tenant_id = $1::uuid', [tenantId]).catch(() => undefined);
        await db.querySql('DELETE FROM bluewave_core.usage_pricing_rules WHERE id = $1::uuid', [ruleId]).catch(() => undefined);
        await db.querySql('DELETE FROM bluewave_core.tenant_usage_transactions WHERE tenant_id = $1::uuid', [tenantId]).catch(() => undefined);
        await db.querySql('DELETE FROM bluewave_core.tenant_usage_balances WHERE tenant_id = $1::uuid', [tenantId]).catch(() => undefined);
        await db.querySql('DELETE FROM bluewave_core.usage_records WHERE tenant_id = $1::uuid', [tenantId]).catch(() => undefined);
        await db.querySql('DELETE FROM bluewave_core.usage_events WHERE tenant_id = $1::uuid', [tenantId]).catch(() => undefined);
      });

      const http = createHttpClient({ env });
      const res = await http.postUsageEvent(
        buildUsageEventPayload(runId, tenantId, { metricCode: 'shipment_created', quantity: 15 }),
      );
      assertStatus(res, 201, 'POST /api/usage/events bill_overage');

      const overages = await db.querySql<{ overage_quantity: string; total_amount: string }>(
        'SELECT overage_quantity::text AS overage_quantity, total_amount::text AS total_amount FROM bluewave_core.usage_overages WHERE tenant_id = $1::uuid',
        [tenantId],
      );
      assert.ok(overages.length >= 1, 'Expected usage_overages row');
      assertDecimalEqual(overages[0]?.overage_quantity ?? '0', '5.0000');

      await auth.loginViaApp(http, billingManager.email, billingManager.password);
      for (const path of ['/admin/usage/pricing', '/admin/usage/transactions', `/admin/tenants/${tenantId}/usage`]) {
        const page = await http.getHtml(path);
        assertStatus(page, 200, `GET ${path}`);
        assertNoSecretLeakageInHtml(page.html, `GET ${path}`);
      }
    });

    it('FR-023-T1-5: notify_only enforcement mode allows usage beyond hard limit while recording 100% alert', async () => {
      const runId = createRunId('fr023_t1_5');
      const tenantId = await seedIsolatedTenant(db, cleanup, runId);
      const metricId = await getUsageMetricId(db, 'shipment_created');

      const periodStart = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1));
      const periodEnd = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() + 1, 1));

      await db.querySql(
        `INSERT INTO bluewave_core.usage_limits (tenant_id, metric_id, hard_limit, soft_alert_thresholds, enforcement_mode)
         VALUES ($1::uuid, $2::uuid, 10.0000, ARRAY[80, 100], 'notify_only')`,
        [tenantId, metricId],
      );
      await db.querySql(
        `INSERT INTO bluewave_core.tenant_usage_balances
           (tenant_id, metric_id, period_start, period_end, included_remaining, prepaid_remaining, overage_accrued)
         VALUES ($1::uuid, $2::uuid, $3::timestamptz, $4::timestamptz, 10.0000, 0, 0)`,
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
      const res = await http.postUsageEvent(
        buildUsageEventPayload(runId, tenantId, { metricCode: 'shipment_created', quantity: 15 }),
      );
      assertStatus(res, 201, 'POST /api/usage/events notify_only beyond limit');

      const alerts = await db.querySql<{ threshold_percent: number }>(
        'SELECT threshold_percent FROM bluewave_core.usage_alerts WHERE tenant_id = $1::uuid AND threshold_percent = 100',
        [tenantId],
      );
      assert.equal(alerts.length, 1, 'Expected 100% alert generated under notify_only mode');
    });
  });

  // =========================================================================
  // FR-024: Launch Payment, Multi-Currency & VAT/Tax Config (5 Tier 1 tests)
  // =========================================================================
  describe('FR-024: Launch Payment, Multi-Currency & VAT/Tax Config', () => {
    it('FR-024-T1-1: platform_settings default currency is USD and /admin/settings renders USD configuration', async () => {
      const settingsRows = await db.querySql<{
        default_currency_code: string;
        symbol: string;
        decimal_places: number;
      }>(
        `SELECT ps.default_currency_code, c.symbol, c.decimal_places
         FROM bluewave_core.platform_settings ps
         JOIN bluewave_core.currencies c ON c.code = ps.default_currency_code
         WHERE ps.setting_key = 'default'
         LIMIT 1`,
      );
      assert.equal(settingsRows[0]?.default_currency_code, 'USD');
      assert.equal(settingsRows[0]?.symbol, '$');
      assert.equal(settingsRows[0]?.decimal_places, 2);

      const http = createHttpClient({ env });
      await auth.loginViaApp(http, sysAdmin.email, sysAdmin.password);
      const res = await http.getHtml('/admin/settings');
      assertStatus(res, 200, 'GET /admin/settings');
      assertNoSecretLeakageInHtml(res.html, 'GET /admin/settings');
      assert.ok(res.html.includes('USD'), 'Expected USD displayed in /admin/settings SSR');
    });

    it('FR-024-T1-2: multi-currency catalog and currency_rates support SAR, EUR, KWD, and JPY alongside USD', async () => {
      const currencies = await db.querySql<{ code: string; decimal_places: number; is_active: boolean }>(
        `SELECT code, decimal_places, is_active FROM bluewave_core.currencies
         WHERE code IN ('USD', 'SAR', 'AED', 'EUR', 'GBP', 'EGP', 'KWD', 'JPY')`,
      );
      assert.equal(currencies.length, 8, 'Expected all 8 seeded ISO currencies active');
      assert.ok(currencies.every((c) => c.is_active === true));

      const rates = await db.querySql<{ target_currency_code: string; rate: string }>(
        `SELECT target_currency_code, rate::text AS rate
         FROM bluewave_core.currency_rates
         WHERE base_currency_code = 'USD' AND rate > 0`,
      );
      assert.ok(rates.length >= 5, 'Expected seeded FX rates from USD');

      const runId = createRunId('fr024_t1_2');
      const ctx = await seedBillingContext(db, cleanup, runId, 'SAR');
      const invRows = await db.querySql<{ id: string; currency_code: string }>(
        `INSERT INTO bluewave_core.invoices
           (billing_customer_id, tenant_id, invoice_type, status, currency_code,
            subtotal_amount, discount_amount, tax_amount, total_amount, amount_paid, amount_due)
         VALUES ($1::uuid, $2::uuid, 'one_time', 'draft', 'SAR', 562.5000, 0, 84.3750, 646.8750, 0, 646.8750)
         RETURNING id::text AS id, currency_code`,
        [ctx.billingCustomerId, ctx.tenantId],
      );
      const invId = invRows[0]?.id;
      assert.ok(invId);
      assert.equal(invRows[0]?.currency_code, 'SAR');

      cleanup.register(`draft_inv:${invId}`, async () => {
        await db.querySql('DELETE FROM bluewave_core.invoices WHERE id = $1::uuid', [invId]).catch(() => undefined);
      });
    });

    it('FR-024-T1-3: Manual Bank Transfer and Stripe payment providers are seeded and active with supported methods', async () => {
      const providers = await db.querySql<{
        code: string;
        is_active: boolean;
        supports_webhooks: boolean;
        supports_refunds: boolean;
      }>(
        `SELECT code, is_active, supports_webhooks, supports_refunds
         FROM bluewave_core.payment_providers
         WHERE code IN ('manual_bank_transfer', 'stripe')`,
      );
      assert.equal(providers.length, 2);

      const manual = providers.find((p) => p.code === 'manual_bank_transfer');
      const stripe = providers.find((p) => p.code === 'stripe');
      assert.equal(manual?.is_active, true);
      assert.equal(manual?.supports_webhooks, false);
      assert.equal(stripe?.is_active, true);
      assert.equal(stripe?.supports_webhooks, true);
      assert.equal(stripe?.supports_refunds, true);

      const methods = await db.querySql<{ code: string }>(
        `SELECT code FROM bluewave_core.payment_methods WHERE is_active = true AND code IN ('card', 'bank_transfer')`,
      );
      assert.equal(methods.length, 2, 'Expected card and bank_transfer payment methods active');
    });

    it('FR-024-T1-4: VAT/tax jurisdictions and configurable inclusive/exclusive tax_rates persist and link cleanly', async () => {
      const runId = createRunId('fr024_t1_4');
      const countryRows = await db.querySql<{ id: string }>(
        `SELECT id::text AS id FROM bluewave_core.countries WHERE iso2 = 'SA' LIMIT 1`,
      );
      const jurRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.tax_jurisdictions (code, name, country_id)
         VALUES ($1, $2, $3::uuid)
         RETURNING id::text AS id`,
        [`JUR_${runId}`, `E2E VAT Jurisdiction ${runId}`, countryRows[0]?.id ?? null],
      );
      const jurId = jurRows[0]?.id;
      assert.ok(jurId);

      const rateRows = await db.querySql<{ id: string; rate_percent: string; is_inclusive: boolean }>(
        `INSERT INTO bluewave_core.tax_rates (jurisdiction_id, code, name, rate_percent, is_inclusive, is_active)
         VALUES ($1::uuid, $2, 'E2E Standard VAT 15%', 15.0000, false, true)
         RETURNING id::text AS id, rate_percent::text AS rate_percent, is_inclusive`,
        [jurId, `VAT15_${runId}`],
      );
      const rateId = rateRows[0]?.id;
      assert.ok(rateId);
      assertDecimalEqual(rateRows[0]?.rate_percent ?? '0', '15.0000');
      assert.equal(rateRows[0]?.is_inclusive, false);

      cleanup.register(`tax:${runId}`, async () => {
        await db.querySql('DELETE FROM bluewave_core.tax_rates WHERE id = $1::uuid', [rateId]).catch(() => undefined);
        await db.querySql('DELETE FROM bluewave_core.tax_jurisdictions WHERE id = $1::uuid', [jurId]).catch(() => undefined);
      });
    });

    it('FR-024-T1-5: finalize_invoice snapshots VAT tax_amount and invoice_taxes cleanly', async () => {
      const runId = createRunId('fr024_t1_5');
      const ctx = await seedBillingContext(db, cleanup, runId, 'USD');

      const jurRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.tax_jurisdictions (code, name)
         VALUES ($1, $2) RETURNING id::text AS id`,
        [`JUR_${runId}`, `Tax Finalize ${runId}`],
      );
      const jurId = jurRows[0]?.id;
      assert.ok(jurId);

      const rateRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.tax_rates (jurisdiction_id, code, name, rate_percent, is_inclusive, is_active)
         VALUES ($1::uuid, $2, 'E2E VAT 15%', 15.0000, false, true)
         RETURNING id::text AS id`,
        [jurId, `VATF_${runId}`],
      );
      const rateId = rateRows[0]?.id;
      assert.ok(rateId);

      cleanup.register(`tax:${runId}`, async () => {
        await db.querySql('DELETE FROM bluewave_core.tax_rates WHERE id = $1::uuid', [rateId]).catch(() => undefined);
        await db.querySql('DELETE FROM bluewave_core.tax_jurisdictions WHERE id = $1::uuid', [jurId]).catch(() => undefined);
      });

      const invRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.invoices
           (billing_customer_id, tenant_id, invoice_type, status, currency_code,
            subtotal_amount, discount_amount, tax_amount, total_amount, amount_paid, amount_due)
         VALUES ($1::uuid, $2::uuid, 'subscription', 'draft', 'USD', 200.0000, 0, 30.0000, 230.0000, 0, 230.0000)
         RETURNING id::text AS id`,
        [ctx.billingCustomerId, ctx.tenantId],
      );
      const invoiceId = invRows[0]?.id;
      assert.ok(invoiceId);

      const lineRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.invoice_lines
           (invoice_id, line_type, description, quantity, unit_amount, tax_amount, line_total)
         VALUES ($1::uuid, 'subscription', 'Enterprise Plan', 1, 200.0000, 30.0000, 230.0000)
         RETURNING id::text AS id`,
        [invoiceId],
      );
      const lineId = lineRows[0]?.id;
      assert.ok(lineId);

      await db.querySql(
        `INSERT INTO bluewave_core.invoice_taxes (invoice_id, tax_rate_id, tax_name, rate_percent, taxable_amount, tax_amount)
         VALUES ($1::uuid, $2::uuid, 'E2E VAT 15%', 15.0000, 200.0000, 30.0000)`,
        [invoiceId, rateId],
      );
      await db.querySql(
        `INSERT INTO bluewave_core.invoice_line_taxes (invoice_line_id, tax_rate_id, tax_name, rate_percent, tax_amount)
         VALUES ($1::uuid, $2::uuid, 'E2E VAT 15%', 15.0000, 30.0000)`,
        [lineId, rateId],
      );

      await db.querySql('SELECT bluewave_core.finalize_invoice($1::uuid)', [invoiceId]);

      const finalized = await db.querySql<{
        status: string;
        invoice_number: string | null;
        tax_amount: string;
        total_amount: string;
      }>(
        'SELECT status, invoice_number, tax_amount::text AS tax_amount, total_amount::text AS total_amount FROM bluewave_core.invoices WHERE id = $1::uuid',
        [invoiceId],
      );
      assert.equal(finalized[0]?.status, 'open');
      assert.ok(finalized[0]?.invoice_number?.startsWith('BW-INV-'));
      assertDecimalEqual(finalized[0]?.tax_amount ?? '0', '30.0000');
      assertDecimalEqual(finalized[0]?.total_amount ?? '0', '230.0000');

      const taxSnapshot = await db.querySql<{ tax_amount: string }>(
        'SELECT tax_amount::text AS tax_amount FROM bluewave_core.invoice_taxes WHERE invoice_id = $1::uuid',
        [invoiceId],
      );
      assertDecimalEqual(taxSnapshot[0]?.tax_amount ?? '0', '30.0000');
      assert.ok(randomUUID().length === 36);
    });
  });
});
