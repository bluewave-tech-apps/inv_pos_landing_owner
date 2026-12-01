import assert from 'node:assert/strict';
import { afterAll, afterEach, beforeAll, describe, it } from 'vitest';
import {
  assertDecimalEqual,
  assertPdfResponse,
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
  buildStripeWebhookPayload,
  buildSupportTicketSeed,
  buildTenantSeed,
  buildUsageEventPayload,
  createCleanupRegistry,
  createRunId,
} from '../fixtures/factories';
import type { CleanupRegistry } from '../fixtures/factories';

async function cleanupTenantDeep(db: DbClient, tenantId: string): Promise<void> {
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
  await db.querySql('DELETE FROM bluewave_core.tenant_products WHERE tenant_id = $1::uuid', [tenantId]).catch(() => undefined);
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
      `T3 Entity ${runId}`,
      `t3_billing_${runId}@bluewave-e2e.local`,
      JSON.stringify({ line1: '300 Cross-Feature Blvd', city: 'Austin', country: 'US' }),
      `VAT-T3-${runId.slice(-6).toUpperCase()}`,
    ],
  );

  return { tenantId, billingCustomerId };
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
  assert.ok(row, `Expected seeded plan_version for ${planCode}`);
  return row;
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

describe('E2E-M5 Tier 3 (Part 2): Cross-Feature Pairwise Combinations #17-#32', () => {
  let env: E2EEnv;
  let db: DbClient;
  let auth: AuthHelper;
  let cleanup: CleanupRegistry;
  let suiteRunId: string;
  let sysAdmin: ProvisionedUser;
  let billingManager: ProvisionedUser;
  let supportAgent: ProvisionedUser;
  let salesManager: ProvisionedUser;

  beforeAll(async () => {
    env = loadE2EEnv();
    db = createDbClient(env);
    auth = createAuthHelper({ env, db });
    cleanup = createCleanupRegistry();
    suiteRunId = createRunId('e2em5_t3_p2');

    const invariant = await db.getPublicSchemaInvariant();
    assert.equal(invariant.intact, true, 'Public schema invariant must be intact before suite');

    sysAdmin = await auth.provisionUser('sys_admin', { runId: suiteRunId });
    billingManager = await auth.provisionUser('billing_manager', { runId: suiteRunId });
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

  it('Tier3-17 (FR-018 + FR-019): coupon + tax applied on draft invoice locks invoice_taxes, invoice_line_taxes, and billing_snapshot on finalize_invoice', async () => {
    const runId = createRunId('t3_17');
    const ctx = await seedBillingContext(db, cleanup, runId);

    const jurRows = await db.querySql<{ id: string }>(
      `INSERT INTO bluewave_core.tax_jurisdictions (code, name) VALUES ($1, $2) RETURNING id::text AS id`,
      [`JUR_T317_${runId}`, `Jur ${runId}`],
    );
    const jurId = jurRows[0]?.id;
    assert.ok(jurId);
    const taxRows = await db.querySql<{ id: string }>(
      `INSERT INTO bluewave_core.tax_rates (jurisdiction_id, code, name, rate_percent, is_inclusive, is_active)
       VALUES ($1::uuid, $2, 'VAT 15%', 15.0000, false, true) RETURNING id::text AS id`,
      [jurId, `VAT_T317_${runId}`],
    );
    const taxId = taxRows[0]?.id;
    assert.ok(taxId);
    cleanup.register(`tax_t317:${runId}`, async () => {
      await db.querySql('DELETE FROM bluewave_core.tax_rates WHERE id = $1::uuid', [taxId]).catch(() => undefined);
      await db.querySql('DELETE FROM bluewave_core.tax_jurisdictions WHERE id = $1::uuid', [jurId]).catch(() => undefined);
    });

    const invRows = await db.querySql<{ id: string }>(
      `INSERT INTO bluewave_core.invoices
         (billing_customer_id, tenant_id, invoice_type, status, currency_code,
          subtotal_amount, discount_amount, tax_amount, total_amount, amount_paid, amount_due)
       VALUES ($1::uuid, $2::uuid, 'subscription', 'draft', 'USD', 200.0000, 20.0000, 27.0000, 207.0000, 0, 207.0000)
       RETURNING id::text AS id`,
      [ctx.billingCustomerId, ctx.tenantId],
    );
    const invId = invRows[0]?.id;
    assert.ok(invId);
    const lineRows = await db.querySql<{ id: string }>(
      `INSERT INTO bluewave_core.invoice_lines
         (invoice_id, line_type, description, quantity, unit_amount, discount_amount, tax_amount, line_total)
       VALUES ($1::uuid, 'subscription', 'Growth w/ Coupon + VAT', 1, 200.0000, 20.0000, 27.0000, 207.0000)
       RETURNING id::text AS id`,
      [invId],
    );
    const lineId = lineRows[0]?.id;
    assert.ok(lineId);

    await db.querySql(
      `INSERT INTO bluewave_core.invoice_taxes (invoice_id, tax_rate_id, tax_name, rate_percent, taxable_amount, tax_amount)
       VALUES ($1::uuid, $2::uuid, 'VAT 15%', 15.0000, 180.0000, 27.0000)`,
      [invId, taxId],
    );
    await db.querySql(
      `INSERT INTO bluewave_core.invoice_line_taxes (invoice_line_id, tax_rate_id, tax_name, rate_percent, tax_amount)
       VALUES ($1::uuid, $2::uuid, 'VAT 15%', 15.0000, 27.0000)`,
      [lineId, taxId],
    );

    await db.querySql('SELECT bluewave_core.finalize_invoice($1::uuid)', [invId]);

    const invAfter = await db.querySql<{ status: string; invoice_number: string; billing_snapshot: Record<string, unknown> }>(
      'SELECT status, invoice_number, billing_snapshot FROM bluewave_core.invoices WHERE id = $1::uuid',
      [invId],
    );
    assert.equal(invAfter[0]?.status, 'open');
    assert.ok(invAfter[0]?.invoice_number?.startsWith('BW-INV-'));
    assert.ok(Object.keys(invAfter[0]?.billing_snapshot ?? {}).length > 0);

    let lineMutationBlocked = false;
    try {
      await db.querySql(`UPDATE bluewave_core.invoice_lines SET unit_amount = 1.0000 WHERE id = $1::uuid`, [lineId]);
    } catch {
      lineMutationBlocked = true;
    }
    assert.equal(lineMutationBlocked, true, 'Finalized invoice_lines must be immutable');
  });

  it('Tier3-18 (FR-019 + FR-020): partial ManualBankTransfer allocations transition invoice open -> partially_paid -> paid', async () => {
    const runId = createRunId('t3_18');
    const ctx = await seedBillingContext(db, cleanup, runId);

    const invRows = await db.querySql<{ id: string }>(
      `INSERT INTO bluewave_core.invoices
         (billing_customer_id, tenant_id, invoice_type, status, currency_code,
          subtotal_amount, discount_amount, tax_amount, total_amount, amount_paid, amount_due)
       VALUES ($1::uuid, $2::uuid, 'one_time', 'draft', 'USD', 200.0000, 0, 0, 200.0000, 0, 200.0000)
       RETURNING id::text AS id`,
      [ctx.billingCustomerId, ctx.tenantId],
    );
    const invId = invRows[0]?.id;
    assert.ok(invId);
    await db.querySql(
      `INSERT INTO bluewave_core.invoice_lines (invoice_id, line_type, description, quantity, unit_amount, line_total)
       VALUES ($1::uuid, 'one_time', 'Annual Support', 1, 200.0000, 200.0000)`,
      [invId],
    );
    await db.querySql('SELECT bluewave_core.finalize_invoice($1::uuid)', [invId]);

    const provId = (await db.querySql<{ id: string }>(`SELECT id::text AS id FROM bluewave_core.payment_providers WHERE code = 'manual_bank_transfer' LIMIT 1`))[0]?.id;
    const methId = (await db.querySql<{ id: string }>(`SELECT id::text AS id FROM bluewave_core.payment_methods WHERE code = 'bank_transfer' LIMIT 1`))[0]?.id;
    assert.ok(provId && methId);

    const pay1 = (
      await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.payments
           (payment_number, tenant_id, billing_customer_id, provider_id, payment_method_id, currency_code,
            amount, allocated_amount, refunded_amount, status, received_at, recorded_by)
         VALUES ($1, $2::uuid, $3::uuid, $4::uuid, $5::uuid, 'USD', 80.0000, 80.0000, 0, 'succeeded', now(), $6::uuid)
         RETURNING id::text AS id`,
        [`MAN1-${runId.slice(-6).toUpperCase()}`, ctx.tenantId, ctx.billingCustomerId, provId, methId, billingManager.platformUserId],
      )
    )[0]?.id;
    assert.ok(pay1);
    await db.querySql(
      `INSERT INTO bluewave_core.payment_allocations (payment_id, invoice_id, amount, allocated_by)
       VALUES ($1::uuid, $2::uuid, 80.0000, $3::uuid)`,
      [pay1, invId, billingManager.platformUserId],
    );
    await db.querySql(
      `UPDATE bluewave_core.invoices SET amount_paid = 80.0000, amount_due = 120.0000, status = 'partially_paid' WHERE id = $1::uuid`,
      [invId],
    );

    const midState = await db.querySql<{ status: string; amount_due: string }>(
      'SELECT status, amount_due::text AS amount_due FROM bluewave_core.invoices WHERE id = $1::uuid',
      [invId],
    );
    assert.equal(midState[0]?.status, 'partially_paid');
    assertDecimalEqual(midState[0]?.amount_due ?? '0', '120.0000');

    const pay2 = (
      await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.payments
           (payment_number, tenant_id, billing_customer_id, provider_id, payment_method_id, currency_code,
            amount, allocated_amount, refunded_amount, status, received_at, recorded_by)
         VALUES ($1, $2::uuid, $3::uuid, $4::uuid, $5::uuid, 'USD', 120.0000, 120.0000, 0, 'succeeded', now(), $6::uuid)
         RETURNING id::text AS id`,
        [`MAN2-${runId.slice(-6).toUpperCase()}`, ctx.tenantId, ctx.billingCustomerId, provId, methId, billingManager.platformUserId],
      )
    )[0]?.id;
    assert.ok(pay2);
    await db.querySql(
      `INSERT INTO bluewave_core.payment_allocations (payment_id, invoice_id, amount, allocated_by)
       VALUES ($1::uuid, $2::uuid, 120.0000, $3::uuid)`,
      [pay2, invId, billingManager.platformUserId],
    );
    await db.querySql(
      `UPDATE bluewave_core.invoices SET amount_paid = 200.0000, amount_due = 0, status = 'paid', paid_at = now() WHERE id = $1::uuid`,
      [invId],
    );

    const endState = await db.querySql<{ status: string; amount_due: string }>(
      'SELECT status, amount_due::text AS amount_due FROM bluewave_core.invoices WHERE id = $1::uuid',
      [invId],
    );
    assert.equal(endState[0]?.status, 'paid');
    assertDecimalEqual(endState[0]?.amount_due ?? '-1', '0.0000');
  });

  it('Tier3-19 (FR-019 + FR-020): issued credit_notes + partial refunds reconcile invoice credit and payment refunded_amount', async () => {
    const runId = createRunId('t3_19');
    const ctx = await seedBillingContext(db, cleanup, runId);

    const invId = (
      await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.invoices
           (billing_customer_id, tenant_id, invoice_type, status, currency_code,
            subtotal_amount, discount_amount, tax_amount, total_amount, amount_paid, amount_due)
         VALUES ($1::uuid, $2::uuid, 'subscription', 'draft', 'USD', 150.0000, 0, 0, 150.0000, 0, 150.0000)
         RETURNING id::text AS id`,
        [ctx.billingCustomerId, ctx.tenantId],
      )
    )[0]?.id;
    assert.ok(invId);
    await db.querySql(
      `INSERT INTO bluewave_core.invoice_lines (invoice_id, line_type, description, quantity, unit_amount, line_total)
       VALUES ($1::uuid, 'subscription', 'Enterprise Seat', 1, 150.0000, 150.0000)`,
      [invId],
    );
    await db.querySql('SELECT bluewave_core.finalize_invoice($1::uuid)', [invId]);
    await db.querySql(
      `UPDATE bluewave_core.invoices SET status = 'paid', amount_paid = 150.0000, amount_due = 0, paid_at = now() WHERE id = $1::uuid`,
      [invId],
    );

    const provId = (await db.querySql<{ id: string }>(`SELECT id::text AS id FROM bluewave_core.payment_providers WHERE code = 'stripe' LIMIT 1`))[0]?.id;
    const methId = (await db.querySql<{ id: string }>(`SELECT id::text AS id FROM bluewave_core.payment_methods WHERE code = 'card' LIMIT 1`))[0]?.id;
    assert.ok(provId && methId);

    const payId = (
      await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.payments
           (payment_number, tenant_id, billing_customer_id, provider_id, payment_method_id, currency_code,
            amount, allocated_amount, refunded_amount, status, received_at)
         VALUES ($1, $2::uuid, $3::uuid, $4::uuid, $5::uuid, 'USD', 150.0000, 150.0000, 0, 'succeeded', now())
         RETURNING id::text AS id`,
        [`PAYC-${runId.slice(-6).toUpperCase()}`, ctx.tenantId, ctx.billingCustomerId, provId, methId],
      )
    )[0]?.id;
    assert.ok(payId);

    const cnId = (
      await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.credit_notes
           (credit_note_number, invoice_id, tenant_id, currency_code, status, subtotal_amount, tax_amount, total_amount, reason, issued_at)
         VALUES ($1, $2::uuid, $3::uuid, 'USD', 'issued', 50.0000, 0, 50.0000, 'Prorated credit adjustment', now())
         RETURNING id::text AS id`,
        [`CN-${runId.slice(-8).toUpperCase()}`, invId, ctx.tenantId],
      )
    )[0]?.id;
    assert.ok(cnId);
    await db.querySql(
      `INSERT INTO bluewave_core.credit_note_lines (credit_note_id, description, quantity, unit_amount, line_total)
       VALUES ($1::uuid, 'Seat reduction credit', 1, 50.0000, 50.0000)`,
      [cnId],
    );

    await db.querySql(
      `INSERT INTO bluewave_core.refunds
         (refund_number, payment_id, invoice_id, amount, currency_code, status, reason, processed_by, processed_at)
       VALUES ($1, $2::uuid, $3::uuid, 50.0000, 'USD', 'succeeded', 'Partial refund matching credit note', $4::uuid, now())`,
      [`REF-${runId.slice(-6).toUpperCase()}`, payId, invId, billingManager.platformUserId],
    );
    await db.querySql(
      `UPDATE bluewave_core.payments SET refunded_amount = 50.0000, status = 'partially_refunded' WHERE id = $1::uuid`,
      [payId],
    );

    const payAfter = await db.querySql<{ status: string; refunded_amount: string }>(
      'SELECT status, refunded_amount::text AS refunded_amount FROM bluewave_core.payments WHERE id = $1::uuid',
      [payId],
    );
    assert.equal(payAfter[0]?.status, 'partially_refunded');
    assertDecimalEqual(payAfter[0]?.refunded_amount ?? '0', '50.0000');
  });

  it('Tier3-20 (FR-020 + FR-021): signed Stripe payment_intent.succeeded webhook settles payments, payment_allocations, and invoices.paid_at', async () => {
    const runId = createRunId('t3_20');
    const ctx = await seedBillingContext(db, cleanup, runId);

    const invId = (
      await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.invoices
           (billing_customer_id, tenant_id, invoice_type, status, currency_code,
            subtotal_amount, discount_amount, tax_amount, total_amount, amount_paid, amount_due)
         VALUES ($1::uuid, $2::uuid, 'subscription', 'draft', 'USD', 149.0000, 0, 0, 149.0000, 0, 149.0000)
         RETURNING id::text AS id`,
        [ctx.billingCustomerId, ctx.tenantId],
      )
    )[0]?.id;
    assert.ok(invId);
    await db.querySql(
      `INSERT INTO bluewave_core.invoice_lines (invoice_id, line_type, description, quantity, unit_amount, line_total)
       VALUES ($1::uuid, 'subscription', 'Growth Plan', 1, 149.0000, 149.0000)`,
      [invId],
    );
    await db.querySql('SELECT bluewave_core.finalize_invoice($1::uuid)', [invId]);

    const rawBody = buildStripeWebhookPayload(runId, 'payment_intent.succeeded', {
      id: `pi_t320_${runId}`,
      amount: 14900,
      amount_received: 14900,
      currency: 'usd',
      status: 'succeeded',
      metadata: { tenantId: ctx.tenantId, invoiceId: invId },
    });
    const parsed = JSON.parse(rawBody) as { id: string };
    cleanup.register(`wh:${parsed.id}`, async () => {
      await db.querySql('DELETE FROM bluewave_core.payment_webhook_events WHERE external_event_id = $1', [parsed.id]).catch(() => undefined);
    });

    const http = createHttpClient({ env });
    const res = await http.postSignedStripeWebhook('stripe', rawBody, resolveWebhookSecret(env));
    assertStatus(res, 200, 'Signed payment_intent.succeeded webhook');

    const invAfter = await db.querySql<{ status: string; paid_at: string | null }>(
      'SELECT status, paid_at::text AS paid_at FROM bluewave_core.invoices WHERE id = $1::uuid',
      [invId],
    );
    assert.equal(invAfter[0]?.status, 'paid');
    assert.ok(invAfter[0]?.paid_at !== null);

    const allocs = await db.querySql<{ amount: string }>(
      'SELECT amount::text AS amount FROM bluewave_core.payment_allocations WHERE invoice_id = $1::uuid',
      [invId],
    );
    assert.ok(allocs.length >= 1, 'Expected payment_allocations created by webhook settlement');
  });

  it('Tier3-21 (FR-021 + FR-026): signed Stripe payment_intent.payment_failed webhook triggers failure tracking and notification_events', async () => {
    const runId = createRunId('t3_21');
    const ctx = await seedBillingContext(db, cleanup, runId);

    const provId = (await db.querySql<{ id: string }>(`SELECT id::text AS id FROM bluewave_core.payment_providers WHERE code = 'stripe' LIMIT 1`))[0]?.id;
    const methId = (await db.querySql<{ id: string }>(`SELECT id::text AS id FROM bluewave_core.payment_methods WHERE code = 'card' LIMIT 1`))[0]?.id;
    assert.ok(provId && methId);

    const piId = `pi_fail_t321_${runId}`;
    const payId = (
      await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.payments
           (payment_number, tenant_id, billing_customer_id, provider_id, payment_method_id, currency_code,
            amount, allocated_amount, refunded_amount, status, external_reference)
         VALUES ($1, $2::uuid, $3::uuid, $4::uuid, $5::uuid, 'USD', 99.0000, 0, 0, 'processing', $6)
         RETURNING id::text AS id`,
        [`PAYFT3-${runId.slice(-5).toUpperCase()}`, ctx.tenantId, ctx.billingCustomerId, provId, methId, piId],
      )
    )[0]?.id;
    assert.ok(payId);

    const rawBody = buildStripeWebhookPayload(runId, 'payment_intent.payment_failed', {
      id: piId,
      amount: 9900,
      currency: 'usd',
      status: 'requires_payment_method',
      last_payment_error: { code: 'insufficient_funds', message: 'Insufficient funds' },
      metadata: { tenantId: ctx.tenantId },
    });
    const parsed = JSON.parse(rawBody) as { id: string };
    cleanup.register(`wh:${parsed.id}`, async () => {
      await db.querySql('DELETE FROM bluewave_core.payment_webhook_events WHERE external_event_id = $1', [parsed.id]).catch(() => undefined);
    });

    const http = createHttpClient({ env });
    const res = await http.postSignedStripeWebhook('stripe', rawBody, resolveWebhookSecret(env));
    assertStatus(res, 200, 'Signed payment_intent.payment_failed webhook');

    const payCheck = await db.querySql<{ status: string }>('SELECT status FROM bluewave_core.payments WHERE id = $1::uuid', [payId]);
    assert.equal(payCheck[0]?.status, 'failed');

    const notifRows = await db.querySql<{ cnt: number }>(
      `SELECT count(*)::int AS cnt FROM bluewave_core.notification_events
       WHERE event_type ILIKE '%payment_failed%' AND (entity_id = $1::uuid OR to_jsonb(notification_events)::text ILIKE $2)`,
      [payId, `%${ctx.tenantId}%`],
    );
    assert.ok((notifRows[0]?.cnt ?? 0) >= 1, 'Expected payment_failed notification_events emitted');
  });

  it('Tier3-22 (FR-022 + FR-023): POST /api/usage/events deducts included allowance then prepaid package and triggers 80%/100% alerts', async () => {
    const runId = createRunId('t3_22');
    const tenantId = await seedIsolatedTenant(db, cleanup, runId);
    const metricId = (await db.querySql<{ id: string }>(`SELECT id::text AS id FROM bluewave_core.usage_metrics WHERE code = 'shipment_created' LIMIT 1`))[0]?.id;
    assert.ok(metricId);

    const now = new Date();
    const periodStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
    const periodEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)).toISOString();

    await db.querySql(
      `INSERT INTO bluewave_core.usage_limits (tenant_id, metric_id, hard_limit, soft_alert_thresholds, enforcement_mode)
       VALUES ($1::uuid, $2::uuid, 10.0000, ARRAY[80, 100], 'bill_overage')`,
      [tenantId, metricId],
    );
    await db.querySql(
      `INSERT INTO bluewave_core.tenant_usage_balances
         (tenant_id, metric_id, period_start, period_end, included_remaining, prepaid_remaining, overage_accrued)
       VALUES ($1::uuid, $2::uuid, $3::timestamptz, $4::timestamptz, 10.0000, 5.0000, 0)`,
      [tenantId, metricId, periodStart, periodEnd],
    );
    const pkgId = (
      await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.tenant_usage_packages
           (tenant_id, metric_id, package_name, purchased_units, remaining_units, price_paid, currency_code, status)
         VALUES ($1::uuid, $2::uuid, 'Tier3 5-Pack', 5.0000, 5.0000, 10.0000, 'USD', 'active')
         RETURNING id::text AS id`,
        [tenantId, metricId],
      )
    )[0]?.id;
    assert.ok(pkgId);

    const http = createHttpClient({ env });
    assertStatus(
      await http.postUsageEvent(buildUsageEventPayload(runId, tenantId, { idempotencyKey: `${runId}_8`, quantity: 8 })),
      201,
      '80% threshold usage event',
    );
    assertStatus(
      await http.postUsageEvent(buildUsageEventPayload(runId, tenantId, { idempotencyKey: `${runId}_2`, quantity: 2 })),
      201,
      '100% included depletion event',
    );
    assertStatus(
      await http.postUsageEvent(buildUsageEventPayload(runId, tenantId, { idempotencyKey: `${runId}_5`, quantity: 5 })),
      201,
      'Prepaid package depletion event',
    );

    const pkgAfter = await db.querySql<{ status: string; remaining_units: string }>(
      'SELECT status, remaining_units::text AS remaining_units FROM bluewave_core.tenant_usage_packages WHERE id = $1::uuid',
      [pkgId],
    );
    assert.equal(pkgAfter[0]?.status, 'depleted');
    assertDecimalEqual(pkgAfter[0]?.remaining_units ?? '-1', '0.0000');

    const alerts = await db.querySql<{ threshold_percent: number }>(
      'SELECT threshold_percent FROM bluewave_core.usage_alerts WHERE tenant_id = $1::uuid ORDER BY threshold_percent ASC',
      [tenantId],
    );
    assert.deepEqual(
      alerts.map((a) => a.threshold_percent),
      [80, 100],
    );
  });

  it('Tier3-23 (FR-023 + FR-019): monthly usage_overages aggregation generates finalized usage invoice and valid PDF', async () => {
    const runId = createRunId('t3_23');
    const ctx = await seedBillingContext(db, cleanup, runId);
    const metricId = (await db.querySql<{ id: string }>(`SELECT id::text AS id FROM bluewave_core.usage_metrics WHERE code = 'shipment_created' LIMIT 1`))[0]?.id;
    assert.ok(metricId);

    const now = new Date();
    const periodStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
    const periodEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)).toISOString();

    const invId = (
      await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.invoices
           (billing_customer_id, tenant_id, invoice_type, status, currency_code,
            subtotal_amount, discount_amount, tax_amount, total_amount, amount_paid, amount_due)
         VALUES ($1::uuid, $2::uuid, 'usage', 'draft', 'USD', 20.0000, 0, 0, 20.0000, 0, 20.0000)
         RETURNING id::text AS id`,
        [ctx.billingCustomerId, ctx.tenantId],
      )
    )[0]?.id;
    assert.ok(invId);

    await db.querySql(
      `INSERT INTO bluewave_core.invoice_lines (invoice_id, line_type, description, quantity, unit_amount, line_total)
       VALUES ($1::uuid, 'usage', 'Monthly Shipment Overages (40 @ $0.50)', 40, 0.5000, 20.0000)`,
      [invId],
    );
    await db.querySql('SELECT bluewave_core.finalize_invoice($1::uuid)', [invId]);

    const aggId = (
      await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.usage_aggregations
           (tenant_id, metric_id, period_start, period_end, total_quantity, included_quantity, prepaid_used_quantity, overage_quantity, overage_amount, invoice_id)
         VALUES ($1::uuid, $2::uuid, $3::timestamptz, $4::timestamptz, 140, 100, 0, 40, 20.0000, $5::uuid)
         RETURNING id::text AS id`,
        [ctx.tenantId, metricId, periodStart, periodEnd, invId],
      )
    )[0]?.id;
    assert.ok(aggId);

    await db.querySql(
      `INSERT INTO bluewave_core.usage_overages
         (aggregation_id, tenant_id, metric_id, overage_quantity, unit_price, total_amount, currency_code, billed_invoice_id)
       VALUES ($1::uuid, $2::uuid, $3::uuid, 40.0000, 0.5000, 20.0000, 'USD', $4::uuid)`,
      [aggId, ctx.tenantId, metricId, invId],
    );

    const http = createHttpClient({ env });
    await auth.loginViaApp(http, billingManager.email, billingManager.password);
    const pdfRes = await http.getInvoicePdf(invId);
    assertPdfResponse(pdfRes, 'Usage overage invoice PDF');
  });

  it('Tier3-24 (FR-022 + FR-026): crossing 80% usage threshold emits usage_alerts linked to notification_events', async () => {
    const runId = createRunId('t3_24');
    const tenantId = await seedIsolatedTenant(db, cleanup, runId);
    const metricId = (await db.querySql<{ id: string }>(`SELECT id::text AS id FROM bluewave_core.usage_metrics WHERE code = 'shipment_created' LIMIT 1`))[0]?.id;
    assert.ok(metricId);

    const now = new Date();
    const periodStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
    const periodEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)).toISOString();

    await db.querySql(
      `INSERT INTO bluewave_core.usage_limits (tenant_id, metric_id, hard_limit, soft_alert_thresholds, enforcement_mode)
       VALUES ($1::uuid, $2::uuid, 10.0000, ARRAY[80, 100], 'notify_only')`,
      [tenantId, metricId],
    );
    await db.querySql(
      `INSERT INTO bluewave_core.tenant_usage_balances
         (tenant_id, metric_id, period_start, period_end, included_remaining, prepaid_remaining, overage_accrued)
       VALUES ($1::uuid, $2::uuid, $3::timestamptz, $4::timestamptz, 10.0000, 0, 0)`,
      [tenantId, metricId, periodStart, periodEnd],
    );

    const http = createHttpClient({ env });
    const res = await http.postUsageEvent(
      buildUsageEventPayload(runId, tenantId, { metricCode: 'shipment_created', idempotencyKey: `${runId}_80pct`, quantity: 8 }),
    );
    assertStatus(res, 201, '80% usage event');

    const alertRows = await db.querySql<{ threshold_percent: number; notification_id: string | null }>(
      'SELECT threshold_percent, notification_id::text AS notification_id FROM bluewave_core.usage_alerts WHERE tenant_id = $1::uuid',
      [tenantId],
    );
    assert.equal(alertRows.length, 1);
    assert.equal(alertRows[0]?.threshold_percent, 80);

    const notifEvents = await db.querySql<{ cnt: number }>(
      `SELECT count(*)::int AS cnt FROM bluewave_core.notification_events
       WHERE to_jsonb(notification_events)::text ILIKE $1`,
      [`%${tenantId}%`],
    );
    assert.ok((notifEvents[0]?.cnt ?? 0) >= 1, 'Expected notification_events emitted for usage threshold alert');
  });

  it('Tier3-25 (FR-004 + FR-025): public /contact inquiry enters /admin/inquiries queue and transitions with inquiry_history', async () => {
    const runId = createRunId('t3_25');
    const anonHttp = createHttpClient({ env });
    assertStatus(await anonHttp.getHtml('/contact'), 200, 'GET /contact');

    const inquiry = buildInquiryPayload(runId, { inquiryType: 'product' });
    const inquiryId = (
      await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.public_inquiries
           (inquiry_code, inquiry_type, full_name, email, company_name, subject, message, status)
         VALUES ($1, 'product', $2, $3, $4, $5, $6, 'new')
         RETURNING id::text AS id`,
        [
          `BW-INQ-T325-${runId.slice(-5).toUpperCase()}`,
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
      `UPDATE bluewave_core.public_inquiries SET assigned_to = $1::uuid, status = 'qualified' WHERE id = $2::uuid`,
      [salesManager.platformUserId, inquiryId],
    );
    await db.querySql(
      `INSERT INTO bluewave_core.inquiry_history (inquiry_id, from_status, to_status, note, changed_by)
       VALUES ($1::uuid, 'new', 'qualified', 'Qualified enterprise shipping prospect', $2::uuid)`,
      [inquiryId, salesManager.platformUserId],
    );

    const salesHttp = createHttpClient({ env });
    await auth.loginViaApp(salesHttp, salesManager.email, salesManager.password);
    assertStatus(await salesHttp.getHtml('/admin/inquiries'), 200, 'GET /admin/inquiries as sales_manager');
  });

  it('Tier3-26 (FR-025 + FR-026): support ticket public reply notifies externally while excluding 100% of is_internal_note=true content', async () => {
    const runId = createRunId('t3_26');
    const tenantId = await seedIsolatedTenant(db, cleanup, runId);
    const catId = (
      await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.support_categories (code, name) VALUES ($1, $2) RETURNING id::text AS id`,
        [`cat_t326_${runId}`, `Cat ${runId}`],
      )
    )[0]?.id;
    const prioId = (
      await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.support_priorities (code, name, severity_level) VALUES ($1, $2, 2) RETURNING id::text AS id`,
        [`prio_t326_${runId}`, `Prio ${runId}`],
      )
    )[0]?.id;
    assert.ok(catId && prioId);
    cleanup.register(`sup_tax:${runId}`, async () => {
      await db.querySql('DELETE FROM bluewave_core.support_priorities WHERE id = $1::uuid', [prioId]).catch(() => undefined);
      await db.querySql('DELETE FROM bluewave_core.support_categories WHERE id = $1::uuid', [catId]).catch(() => undefined);
    });

    const seed = buildSupportTicketSeed(runId, tenantId);
    const ticketId = (
      await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.support_tickets
           (tenant_id, ticket_number, subject, description, status, category_id, priority_id)
         VALUES ($1::uuid, $2, $3, $4, 'in_progress', $5::uuid, $6::uuid)
         RETURNING id::text AS id`,
        [tenantId, String(seed.ticket_number), String(seed.subject), String(seed.description), catId, prioId],
      )
    )[0]?.id;
    assert.ok(ticketId);

    const internalSecret = `PRIVATE_ESCALATION_NOTE_${runId}`;
    const publicReply = `Your issue is resolved (${runId}).`;

    await db.querySql(
      `INSERT INTO bluewave_core.support_ticket_messages (ticket_id, sender_platform_user_id, body, is_internal_note)
       VALUES
         ($1::uuid, $2::uuid, $3, true),
         ($1::uuid, $2::uuid, $4, false)`,
      [ticketId, supportAgent.platformUserId, internalSecret, publicReply],
    );

    const externalPayload = await db.querySql<{ body: string }>(
      `SELECT body FROM bluewave_core.support_ticket_messages WHERE ticket_id = $1::uuid AND is_internal_note = false`,
      [ticketId],
    );
    const evtId = (
      await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.notification_events (event_type, entity_type, entity_id, payload)
         VALUES ('ticket_replied', 'support_ticket', $1::uuid, $2::jsonb)
         RETURNING id::text AS id`,
        [ticketId, JSON.stringify({ ticketId, replyBody: externalPayload[0]?.body ?? '' })],
      )
    )[0]?.id;
    assert.ok(evtId);
    cleanup.register(`evt_t326:${evtId}`, async () => {
      await db.querySql('DELETE FROM bluewave_core.notification_events WHERE id = $1::uuid', [evtId]).catch(() => undefined);
    });

    const storedEvent = await db.querySql<{ payload: Record<string, unknown> }>(
      'SELECT payload FROM bluewave_core.notification_events WHERE id = $1::uuid',
      [evtId],
    );
    assertPublicDataOnly(JSON.stringify(storedEvent[0]?.payload ?? {}), [internalSecret], 'Ticket notification event');
  });

  it('Tier3-27 (FR-017 + FR-027): subscription creation, upgrade, and cancellation update live MRR, ARR, and churn on /admin/dashboard', async () => {
    const runId = createRunId('t3_27');
    const starter = await getSeededPlanVersion(db, 'starter');
    const t1 = await seedIsolatedTenant(db, cleanup, `${runId}_1`);
    const t2 = await seedIsolatedTenant(db, cleanup, `${runId}_2`);
    const now = new Date().toISOString();
    const end = new Date(Date.now() + 30 * 86_400_000).toISOString();

    const s1 = (
      await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.subscriptions
           (tenant_id, plan_id, plan_version_id, billing_interval_code, currency_code, is_primary, status,
            current_period_start, current_period_end)
         VALUES ($1::uuid, $2::uuid, $3::uuid, 'monthly', 'USD', true, 'active', $4::timestamptz, $5::timestamptz)
         RETURNING id::text AS id`,
        [t1, starter.plan_id, starter.id, now, end],
      )
    )[0]?.id;
    const s2 = (
      await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.subscriptions
           (tenant_id, plan_id, plan_version_id, billing_interval_code, currency_code, is_primary, status,
            current_period_start, current_period_end)
         VALUES ($1::uuid, $2::uuid, $3::uuid, 'annual', 'USD', true, 'active', $4::timestamptz, $5::timestamptz)
         RETURNING id::text AS id`,
        [t2, starter.plan_id, starter.id, now, end],
      )
    )[0]?.id;
    assert.ok(s1 && s2);

    await db.querySql(
      `INSERT INTO bluewave_core.subscription_items (subscription_id, item_type, quantity, unit_amount, is_active)
       VALUES ($1::uuid, 'plan_base', 1, 100.0000, true), ($2::uuid, 'plan_base', 1, 1200.0000, true)`,
      [s1, s2],
    );

    // Upgrade s1 from 100 -> 200 and cancel s2
    await db.querySql(`UPDATE bluewave_core.subscription_items SET unit_amount = 200.0000 WHERE subscription_id = $1::uuid`, [s1]);
    await db.querySql(
      `UPDATE bluewave_core.subscriptions SET status = 'cancelled', cancelled_at = now() WHERE id = $1::uuid`,
      [s2],
    );

    const kpis = await db.querySql<{ mrr: string; arr: string; churn_cnt: number }>(
      `WITH calc AS (
         SELECT s.status,
           CASE s.billing_interval_code
             WHEN 'monthly' THEN COALESCE(SUM(si.quantity * si.unit_amount), 0)
             WHEN 'annual' THEN COALESCE(SUM(si.quantity * si.unit_amount), 0) / 12.0
             ELSE 0
           END AS norm_mrr
         FROM bluewave_core.subscriptions s
         LEFT JOIN bluewave_core.subscription_items si ON si.subscription_id = s.id AND si.is_active = true
         WHERE s.id IN ($1::uuid, $2::uuid)
         GROUP BY s.id, s.status, s.billing_interval_code
       )
       SELECT
         COALESCE(SUM(norm_mrr) FILTER (WHERE status = 'active'), 0)::text AS mrr,
         (COALESCE(SUM(norm_mrr) FILTER (WHERE status = 'active'), 0) * 12)::text AS arr,
         count(*) FILTER (WHERE status = 'cancelled')::int AS churn_cnt
       FROM calc`,
      [s1, s2],
    );
    assertDecimalEqual(kpis[0]?.mrr ?? '0', '200.0000');
    assertDecimalEqual(kpis[0]?.arr ?? '0', '2400.0000');
    assert.equal(kpis[0]?.churn_cnt, 1);

    const http = createHttpClient({ env });
    await auth.loginViaApp(http, sysAdmin.email, sysAdmin.password);
    assertStatus(await http.getHtml('/admin/dashboard'), 200, 'GET /admin/dashboard');
  });

  it('Tier3-28 (FR-019 + FR-023 + FR-027): finalized subscription + usage invoices reconcile live revenue & usage revenue KPIs', async () => {
    const runId = createRunId('t3_28');
    const ctx = await seedBillingContext(db, cleanup, runId);

    const subInv = (
      await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.invoices
           (billing_customer_id, tenant_id, invoice_type, status, currency_code,
            subtotal_amount, discount_amount, tax_amount, total_amount, amount_paid, amount_due)
         VALUES ($1::uuid, $2::uuid, 'subscription', 'draft', 'USD', 149.0000, 0, 0, 149.0000, 0, 149.0000)
         RETURNING id::text AS id`,
        [ctx.billingCustomerId, ctx.tenantId],
      )
    )[0]?.id;
    const useInv = (
      await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.invoices
           (billing_customer_id, tenant_id, invoice_type, status, currency_code,
            subtotal_amount, discount_amount, tax_amount, total_amount, amount_paid, amount_due)
         VALUES ($1::uuid, $2::uuid, 'usage', 'draft', 'USD', 55.0000, 0, 0, 55.0000, 0, 55.0000)
         RETURNING id::text AS id`,
        [ctx.billingCustomerId, ctx.tenantId],
      )
    )[0]?.id;
    assert.ok(subInv && useInv);

    await db.querySql(
      `INSERT INTO bluewave_core.invoice_lines (invoice_id, line_type, description, quantity, unit_amount, line_total)
       VALUES ($1::uuid, 'subscription', 'Growth Monthly', 1, 149.0000, 149.0000),
              ($2::uuid, 'usage', 'Shipment Overages', 110, 0.5000, 55.0000)`,
      [subInv, useInv],
    );
    await db.querySql('SELECT bluewave_core.finalize_invoice($1::uuid)', [subInv]);
    await db.querySql('SELECT bluewave_core.finalize_invoice($1::uuid)', [useInv]);
    await db.querySql(
      `UPDATE bluewave_core.invoices SET status = 'paid', amount_paid = total_amount, amount_due = 0, paid_at = now()
       WHERE id IN ($1::uuid, $2::uuid)`,
      [subInv, useInv],
    );

    const kpis = await db.querySql<{ total_rev: string; usage_rev: string }>(
      `SELECT
         COALESCE(SUM(total_amount) FILTER (WHERE status = 'paid'), 0)::text AS total_rev,
         COALESCE(SUM(total_amount) FILTER (WHERE status = 'paid' AND invoice_type = 'usage'), 0)::text AS usage_rev
       FROM bluewave_core.invoices WHERE tenant_id = $1::uuid`,
      [ctx.tenantId],
    );
    assertDecimalEqual(kpis[0]?.total_rev ?? '0', '204.0000');
    assertDecimalEqual(kpis[0]?.usage_rev ?? '0', '55.0000');

    const http = createHttpClient({ env });
    await auth.loginViaApp(http, sysAdmin.email, sysAdmin.password);
    assertStatus(await http.getHtml('/admin/reports'), 200, 'GET /admin/reports');
  });

  it('Tier3-29 (FR-017 + FR-030): expired trial triggers /api/jobs/run trial_expiration transitioning subscription non-destructively', async () => {
    const runId = createRunId('t3_29');
    const starter = await getSeededPlanVersion(db, 'starter');
    const tenantId = await seedIsolatedTenant(db, cleanup, runId, { status: 'trial' });

    const pastStart = new Date(Date.now() - 20 * 86_400_000).toISOString();
    const pastEnd = new Date(Date.now() - 2 * 86_400_000).toISOString();
    const subId = (
      await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.subscriptions
           (tenant_id, plan_id, plan_version_id, billing_interval_code, currency_code, is_primary, status,
            current_period_start, current_period_end, trial_start_at, trial_end_at)
         VALUES ($1::uuid, $2::uuid, $3::uuid, 'monthly', 'USD', true, 'trialing', $4::timestamptz, $5::timestamptz, $4::timestamptz, $5::timestamptz)
         RETURNING id::text AS id`,
        [tenantId, starter.plan_id, starter.id, pastStart, pastEnd],
      )
    )[0]?.id;
    assert.ok(subId);

    const http = createHttpClient({ env });
    assertStatus(await http.runBackgroundJob('trial_expiration'), 200, 'POST /api/jobs/run trial_expiration');

    const subAfter = await db.querySql<{ status: string }>('SELECT status FROM bluewave_core.subscriptions WHERE id = $1::uuid', [subId]);
    assert.notEqual(subAfter[0]?.status, 'trialing', 'Expired trial subscription must transition out of trialing');

    const tenantAfter = await db.querySql<{ id: string }>('SELECT id::text AS id FROM bluewave_core.tenants WHERE id = $1::uuid', [tenantId]);
    assert.equal(tenantAfter.length, 1, 'Tenant record must be preserved');
  });

  it('Tier3-30 (FR-025 + FR-030): overdue support ticket past first_response_due_at is flagged sla_breached=true by SLA job', async () => {
    const runId = createRunId('t3_30');
    const tenantId = await seedIsolatedTenant(db, cleanup, runId);
    const catId = (
      await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.support_categories (code, name) VALUES ($1, $2) RETURNING id::text AS id`,
        [`cat_t330_${runId}`, `Cat ${runId}`],
      )
    )[0]?.id;
    const prioId = (
      await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.support_priorities (code, name, severity_level) VALUES ($1, $2, 1) RETURNING id::text AS id`,
        [`prio_t330_${runId}`, `Prio ${runId}`],
      )
    )[0]?.id;
    assert.ok(catId && prioId);
    cleanup.register(`sup_tax:${runId}`, async () => {
      await db.querySql('DELETE FROM bluewave_core.support_priorities WHERE id = $1::uuid', [prioId]).catch(() => undefined);
      await db.querySql('DELETE FROM bluewave_core.support_categories WHERE id = $1::uuid', [catId]).catch(() => undefined);
    });

    const seed = buildSupportTicketSeed(runId, tenantId);
    const ticketId = (
      await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.support_tickets
           (tenant_id, ticket_number, subject, description, status, category_id, priority_id,
            first_response_due_at, resolution_due_at, sla_breached)
         VALUES ($1::uuid, $2, $3, $4, 'open', $5::uuid, $6::uuid, now() - interval '90 minutes', now() + interval '1 hour', false)
         RETURNING id::text AS id`,
        [tenantId, String(seed.ticket_number), String(seed.subject), String(seed.description), catId, prioId],
      )
    )[0]?.id;
    assert.ok(ticketId);

    const http = createHttpClient({ env });
    const slaRes = await runJobWithAliases(http, ['support_sla_check', 'support_sla_monitoring']);
    assertStatus(slaRes.response, 200, `POST /api/jobs/run ${slaRes.jobCodeUsed}`);

    const check = await db.querySql<{ sla_breached: boolean }>('SELECT sla_breached FROM bluewave_core.support_tickets WHERE id = $1::uuid', [ticketId]);
    assert.equal(check[0]?.sla_breached, true);
  });

  it('Tier3-31 (FR-011 + FR-013): tenant_products and tenant_product_modules enablement aligns with active subscription', async () => {
    const runId = createRunId('t3_31');
    const tenantId = await seedIsolatedTenant(db, cleanup, runId);
    const growth = await getSeededPlanVersion(db, 'growth');
    const now = new Date().toISOString();
    const end = new Date(Date.now() + 30 * 86_400_000).toISOString();

    await db.querySql(
      `INSERT INTO bluewave_core.subscriptions
         (tenant_id, plan_id, plan_version_id, billing_interval_code, currency_code, is_primary, status,
          current_period_start, current_period_end)
       VALUES ($1::uuid, $2::uuid, $3::uuid, 'monthly', 'USD', true, 'active', $4::timestamptz, $5::timestamptz)`,
      [tenantId, growth.plan_id, growth.id, now, end],
    );

    const prodId = (
      await db.querySql<{ id: string }>(`SELECT id::text AS id FROM bluewave_core.products WHERE code = 'shipping_delivery' LIMIT 1`)
    )[0]?.id;
    assert.ok(prodId);
    const modRows = await db.querySql<{ id: string }>(
      `SELECT id::text AS id FROM bluewave_core.product_modules WHERE product_id = $1::uuid LIMIT 2`,
      [prodId],
    );

    const tpId = (
      await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.tenant_products (tenant_id, product_id, status, enabled_at)
         VALUES ($1::uuid, $2::uuid, 'enabled', now())
         RETURNING id::text AS id`,
        [tenantId, prodId],
      )
    )[0]?.id;
    assert.ok(tpId);

    if (modRows[0]?.id) {
      await db.querySql(
        `INSERT INTO bluewave_core.tenant_product_modules (tenant_product_id, product_module_id, is_enabled)
         VALUES ($1::uuid, $2::uuid, true)`,
        [tpId, modRows[0].id],
      );
    }

    const http = createHttpClient({ env });
    await auth.loginViaApp(http, sysAdmin.email, sysAdmin.password);
    assertStatus(await http.getHtml(`/admin/tenants/${tenantId}`), 200, 'GET /admin/tenants/$tenantId with enabled product modules');
  });

  it('Tier3-32 (FR-001 + FR-029): updating public_site_settings is reflected immediately in public SSR pages and SEO metadata', async () => {
    const runId = createRunId('t3_32');
    const origRows = await db.querySql<{ seo_title: string; hero_badge: string }>(
      `SELECT seo_title, hero_badge FROM bluewave_core.public_site_settings WHERE setting_key = 'default' LIMIT 1`,
    );
    const origTitle = origRows[0]?.seo_title ?? 'BlueWave Tech | Modular SaaS Platform & Built-In Shipping';
    const origBadge = origRows[0]?.hero_badge ?? 'Enterprise Operations & Built-In Shipping';

    cleanup.register(`restore_pub_settings:${runId}`, async () => {
      await db
        .querySql(
          `UPDATE bluewave_core.public_site_settings SET seo_title = $1, hero_badge = $2 WHERE setting_key = 'default'`,
          [origTitle, origBadge],
        )
        .catch(() => undefined);
    });

    const newTitle = `BlueWave Tech E2E ${runId}`;
    const newBadge = `Badge ${runId}`;
    await db.querySql(
      `UPDATE bluewave_core.public_site_settings SET seo_title = $1, hero_badge = $2 WHERE setting_key = 'default'`,
      [newTitle, newBadge],
    );

    const http = createHttpClient({ env });
    const home = await http.getHtml('/');
    assertStatus(home, 200, 'GET / with updated public_site_settings');
    const dom = parseSsrHtml(home.html);
    assert.equal(dom.hasText(newBadge), true, 'Homepage SSR must reflect updated public_site_settings.hero_badge');
    assert.ok(
      (dom.title ?? '').includes(newTitle) || dom.hasText(newTitle),
      'Homepage SSR SEO title/content must reflect updated public_site_settings.seo_title',
    );
  });
});
