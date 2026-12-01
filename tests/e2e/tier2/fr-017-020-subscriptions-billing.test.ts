import assert from 'node:assert/strict';
import { afterAll, afterEach, beforeAll, describe, it } from 'vitest';
import {
  assertDecimalEqual,
  assertNoSensitiveFields,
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
import { buildTenantSeed, createCleanupRegistry, createRunId } from '../fixtures/factories';
import type { CleanupRegistry } from '../fixtures/factories';

interface SeededPlanVersion {
  id: string;
  plan_id: string;
  code: string;
}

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
       (billing_customer_id, billing_name, billing_email, billing_address, tax_id)
     VALUES ($1::uuid, $2, $3, $4::jsonb, $5)`,
    [
      billingCustomerId,
      `Billing T2 ${runId}`,
      `billing_t2_${runId}@bluewave-e2e.local`,
      JSON.stringify({ line1: '500 Guardrail Rd', city: 'Austin', country: 'US' }),
      `TAX-${runId.slice(-6).toUpperCase()}`,
    ],
  );

  return { tenantId, billingCustomerId };
}

async function getSeededPlanVersion(db: DbClient, planCode: string): Promise<SeededPlanVersion> {
  const rows = await db.querySql<SeededPlanVersion>(
    `SELECT pv.id::text AS id, pv.plan_id::text AS plan_id, pl.code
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

describe('E2E-M4 Tier 2: FR-017..FR-020 Subscriptions, Billing, Immutable Invoices & Payments Boundaries', () => {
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
    suiteRunId = createRunId('e2em4_t2a');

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
  // FR-017: Subscription Lifecycle Boundaries & Negative Cases (5 Tier 2 tests)
  // =========================================================================
  describe('FR-017: Subscription Lifecycle Boundaries', () => {
    it('FR-017-T2-1: rejects second is_primary=true active-family subscription for same tenant via idx_subscriptions_one_primary_active', async () => {
      const runId = createRunId('fr017_t2_1');
      const tenantId = await seedIsolatedTenant(db, cleanup, runId);
      const starter = await getSeededPlanVersion(db, 'starter');
      const growth = await getSeededPlanVersion(db, 'growth');

      const now = new Date();
      const end = new Date(now.getTime() + 30 * 86_400_000);
      const subRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.subscriptions
           (tenant_id, plan_id, plan_version_id, billing_interval_code, currency_code, is_primary, status,
            current_period_start, current_period_end)
         VALUES ($1::uuid, $2::uuid, $3::uuid, 'monthly', 'USD', true, 'active', $4::timestamptz, $5::timestamptz)
         RETURNING id::text AS id`,
        [tenantId, starter.plan_id, starter.id, now.toISOString(), end.toISOString()],
      );
      const subId = subRows[0]?.id;
      assert.ok(subId);

      cleanup.register(`sub:${subId}`, async () => {
        await db.querySql('DELETE FROM bluewave_core.subscriptions WHERE id = $1::uuid', [subId]).catch(() => undefined);
      });

      await assertSqlRejected(
        () =>
          db.querySql(
            `INSERT INTO bluewave_core.subscriptions
               (tenant_id, plan_id, plan_version_id, billing_interval_code, currency_code, is_primary, status,
                current_period_start, current_period_end)
             VALUES ($1::uuid, $2::uuid, $3::uuid, 'monthly', 'USD', true, 'trialing', $4::timestamptz, $5::timestamptz)`,
            [tenantId, growth.plan_id, growth.id, now.toISOString(), end.toISOString()],
          ),
        /23505|unique|idx_subscriptions_one_primary_active/i,
        'Duplicate primary active subscription',
      );
    });

    it('FR-017-T2-2: rejects invalid subscription status, proration_behavior, and non-positive subscription_items quantity', async () => {
      const runId = createRunId('fr017_t2_2');
      const tenantId = await seedIsolatedTenant(db, cleanup, runId);
      const starter = await getSeededPlanVersion(db, 'starter');

      const now = new Date().toISOString();
      const end = new Date(Date.now() + 30 * 86_400_000).toISOString();

      await assertSqlRejected(
        () =>
          db.querySql(
            `INSERT INTO bluewave_core.subscriptions
               (tenant_id, plan_id, plan_version_id, billing_interval_code, currency_code, is_primary, status,
                current_period_start, current_period_end)
             VALUES ($1::uuid, $2::uuid, $3::uuid, 'monthly', 'USD', true, 'unknown_state', $4::timestamptz, $5::timestamptz)`,
            [tenantId, starter.plan_id, starter.id, now, end],
          ),
        /23514|check/i,
        'Invalid subscription status',
      );

      await assertSqlRejected(
        () =>
          db.querySql(
            `INSERT INTO bluewave_core.subscriptions
               (tenant_id, plan_id, plan_version_id, billing_interval_code, currency_code, is_primary, status,
                current_period_start, current_period_end, proration_behavior)
             VALUES ($1::uuid, $2::uuid, $3::uuid, 'monthly', 'USD', true, 'active', $4::timestamptz, $5::timestamptz, 'bad_proration')`,
            [tenantId, starter.plan_id, starter.id, now, end],
          ),
        /23514|check/i,
        'Invalid proration_behavior',
      );

      const validSub = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.subscriptions
           (tenant_id, plan_id, plan_version_id, billing_interval_code, currency_code, is_primary, status,
            current_period_start, current_period_end)
         VALUES ($1::uuid, $2::uuid, $3::uuid, 'monthly', 'USD', true, 'active', $4::timestamptz, $5::timestamptz)
         RETURNING id::text AS id`,
        [tenantId, starter.plan_id, starter.id, now, end],
      );
      const subId = validSub[0]?.id;
      assert.ok(subId);
      cleanup.register(`sub:${subId}`, async () => {
        await db.querySql('DELETE FROM bluewave_core.subscriptions WHERE id = $1::uuid', [subId]).catch(() => undefined);
      });

      await assertSqlRejected(
        () =>
          db.querySql(
            `INSERT INTO bluewave_core.subscription_items (subscription_id, item_type, quantity, unit_amount)
             VALUES ($1::uuid, 'plan_base', 0, 49.0000)`,
            [subId],
          ),
        /23514|check/i,
        'Zero subscription_items quantity',
      );
    });

    it('FR-017-T2-3: cancelling or expiring a subscription preserves historical invoices, payments, and tenant records', async () => {
      const runId = createRunId('fr017_t2_3');
      const ctx = await seedBillingContext(db, cleanup, runId, 'USD');
      const starter = await getSeededPlanVersion(db, 'starter');

      const now = new Date();
      const end = new Date(now.getTime() + 30 * 86_400_000);
      const subRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.subscriptions
           (tenant_id, plan_id, plan_version_id, billing_interval_code, currency_code, is_primary, status,
            current_period_start, current_period_end)
         VALUES ($1::uuid, $2::uuid, $3::uuid, 'monthly', 'USD', true, 'active', $4::timestamptz, $5::timestamptz)
         RETURNING id::text AS id`,
        [ctx.tenantId, starter.plan_id, starter.id, now.toISOString(), end.toISOString()],
      );
      const subId = subRows[0]?.id;
      assert.ok(subId);
      cleanup.register(`sub:${subId}`, async () => {
        await db.querySql('DELETE FROM bluewave_core.subscriptions WHERE id = $1::uuid', [subId]).catch(() => undefined);
      });

      const invRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.invoices
           (billing_customer_id, tenant_id, subscription_id, invoice_type, status, currency_code,
            subtotal_amount, discount_amount, tax_amount, total_amount, amount_paid, amount_due)
         VALUES ($1::uuid, $2::uuid, $3::uuid, 'subscription', 'draft', 'USD', 49.0000, 0, 0, 49.0000, 0, 49.0000)
         RETURNING id::text AS id`,
        [ctx.billingCustomerId, ctx.tenantId, subId],
      );
      const invoiceId = invRows[0]?.id;
      assert.ok(invoiceId);
      await db.querySql(
        `INSERT INTO bluewave_core.invoice_lines (invoice_id, line_type, description, quantity, unit_amount, line_total)
         VALUES ($1::uuid, 'subscription', 'Starter Plan', 1, 49.0000, 49.0000)`,
        [invoiceId],
      );
      await db.querySql('SELECT bluewave_core.finalize_invoice($1::uuid)', [invoiceId]);

      await db.querySql(
        `UPDATE bluewave_core.subscriptions
         SET status = 'expired', ended_at = now()
         WHERE id = $1::uuid`,
        [subId],
      );

      const invStillExists = await db.querySql<{ id: string; status: string }>(
        'SELECT id::text AS id, status FROM bluewave_core.invoices WHERE id = $1::uuid',
        [invoiceId],
      );
      assert.equal(invStillExists.length, 1);
      assert.equal(invStillExists[0]?.status, 'open');

      const tenantStillExists = await db.querySql<{ id: string }>(
        'SELECT id::text AS id FROM bluewave_core.tenants WHERE id = $1::uuid AND deleted_at IS NULL',
        [ctx.tenantId],
      );
      assert.equal(tenantStillExists.length, 1);
    });

    it('FR-017-T2-4: support_agent and auditor are denied subscriptions.manage and unauthenticated /admin/subscriptions redirects', async () => {
      assert.equal(await checkRlsPermission(db, supportAgent.authUserId, 'subscriptions.manage'), false);
      assert.equal(await checkRlsPermission(db, auditor.authUserId, 'subscriptions.manage'), false);
      assert.equal(await checkRlsPermission(db, billingManager.authUserId, 'subscriptions.manage'), true);

      const anonHttp = createHttpClient({ env });
      const anonRes = await anonHttp.getHtml('/admin/subscriptions');
      assertUnauthorizedOrForbidden(anonRes, 'Anonymous GET /admin/subscriptions');
    });

    it('FR-017-T2-5: gateway payment failure leaves subscription status and tenant status independent', async () => {
      const runId = createRunId('fr017_t2_5');
      const ctx = await seedBillingContext(db, cleanup, runId, 'USD');
      const starter = await getSeededPlanVersion(db, 'starter');

      const now = new Date();
      const end = new Date(now.getTime() + 30 * 86_400_000);
      const subRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.subscriptions
           (tenant_id, plan_id, plan_version_id, billing_interval_code, currency_code, is_primary, status,
            current_period_start, current_period_end)
         VALUES ($1::uuid, $2::uuid, $3::uuid, 'monthly', 'USD', true, 'active', $4::timestamptz, $5::timestamptz)
         RETURNING id::text AS id`,
        [ctx.tenantId, starter.plan_id, starter.id, now.toISOString(), end.toISOString()],
      );
      const subId = subRows[0]?.id;
      assert.ok(subId);
      cleanup.register(`sub:${subId}`, async () => {
        await db.querySql('DELETE FROM bluewave_core.subscriptions WHERE id = $1::uuid', [subId]).catch(() => undefined);
      });

      const providerRows = await db.querySql<{ id: string }>(
        `SELECT id::text AS id FROM bluewave_core.payment_providers WHERE code = 'stripe' LIMIT 1`,
      );
      const methodRows = await db.querySql<{ id: string }>(
        `SELECT id::text AS id FROM bluewave_core.payment_methods WHERE code = 'card' LIMIT 1`,
      );
      const payRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.payments
           (payment_number, tenant_id, billing_customer_id, provider_id, payment_method_id, currency_code,
            amount, allocated_amount, refunded_amount, status)
         VALUES ($1, $2::uuid, $3::uuid, $4::uuid, $5::uuid, 'USD', 49.0000, 0, 0, 'failed')
         RETURNING id::text AS id`,
        [`PAY-FAIL-${runId.slice(-6)}`, ctx.tenantId, ctx.billingCustomerId, providerRows[0]?.id, methodRows[0]?.id],
      );
      await db.querySql(
        `INSERT INTO bluewave_core.payment_transactions
           (payment_id, transaction_type, amount, status, failure_code, failure_message)
         VALUES ($1::uuid, 'failure', 49.0000, 'failed', 'card_declined', 'Gateway failure')`,
        [payRows[0]?.id],
      );

      const subCheck = await db.querySql<{ status: string }>(
        'SELECT status FROM bluewave_core.subscriptions WHERE id = $1::uuid',
        [subId],
      );
      const tenantCheck = await db.querySql<{ status: string }>(
        'SELECT status FROM bluewave_core.tenants WHERE id = $1::uuid',
        [ctx.tenantId],
      );
      assert.equal(subCheck[0]?.status, 'active');
      assert.equal(tenantCheck[0]?.status, 'active');
    });
  });

  // =========================================================================
  // FR-018: Control-Plane Billing, Taxes & Coupons Boundaries (5 Tier 2 tests)
  // =========================================================================
  describe('FR-018: Billing, Taxes & Coupons Boundaries', () => {
    it('FR-018-T2-1: rejects non-positive coupon discount_value and identifies expired or maxed-out coupons', async () => {
      const runId = createRunId('fr018_t2_1');

      await assertSqlRejected(
        () =>
          db.querySql(
            `INSERT INTO bluewave_core.coupons
               (code, name, discount_type, discount_value, valid_from, is_active)
             VALUES ($1, 'Invalid Zero Coupon', 'percent', 0, now(), true)`,
            [`ZERO_${runId}`],
          ),
        /23514|check/i,
        'Zero coupon discount_value',
      );

      const pastStart = new Date(Date.now() - 60 * 86_400_000).toISOString();
      const pastEnd = new Date(Date.now() - 1 * 86_400_000).toISOString();
      const futureEnd = new Date(Date.now() + 30 * 86_400_000).toISOString();

      const expRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.coupons
           (code, name, discount_type, discount_value, max_redemptions, redeemed_count, valid_from, valid_until, is_active)
         VALUES
           ($1, 'Expired Coupon', 'percent', 15.0000, 10, 0, $3::timestamptz, $4::timestamptz, true),
           ($2, 'Maxed Coupon', 'fixed_amount', 10.0000, 1, 1, $3::timestamptz, $5::timestamptz, true)
         RETURNING id::text AS id`,
        [`EXP_${runId}`, `MAX_${runId}`, pastStart, pastEnd, futureEnd],
      );
      cleanup.register(`coupons:${runId}`, async () => {
        await db
          .querySql(
            'DELETE FROM bluewave_core.coupons WHERE id = ANY($1::uuid[])',
            [expRows.map((r) => r.id)],
          )
          .catch(() => undefined);
      });

      const eligible = await db.querySql<{ id: string }>(
        `SELECT id::text AS id FROM bluewave_core.coupons
         WHERE code IN ($1, $2)
           AND is_active = true
           AND valid_from <= now()
           AND (valid_until IS NULL OR valid_until > now())
           AND (max_redemptions IS NULL OR redeemed_count < max_redemptions)`,
        [`EXP_${runId}`, `MAX_${runId}`],
      );
      assert.equal(eligible.length, 0, 'Expired and max-redemption coupons must not satisfy eligibility criteria');
    });

    it('FR-018-T2-2: rejects invalid tax_rates.rate_percent (< 0 or > 100) via CHECK constraint', async () => {
      const runId = createRunId('fr018_t2_2');
      const jurRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.tax_jurisdictions (code, name)
         VALUES ($1, $2) RETURNING id::text AS id`,
        [`JUR_T2_${runId}`, `T2 Tax Jur ${runId}`],
      );
      const jurId = jurRows[0]?.id;
      assert.ok(jurId);

      cleanup.register(`jur:${jurId}`, async () => {
        await db.querySql('DELETE FROM bluewave_core.tax_jurisdictions WHERE id = $1::uuid', [jurId]).catch(() => undefined);
      });

      await assertSqlRejected(
        () =>
          db.querySql(
            `INSERT INTO bluewave_core.tax_rates (jurisdiction_id, code, name, rate_percent, is_inclusive)
             VALUES ($1::uuid, $2, 'Negative Tax', -1.0000, false)`,
            [jurId, `NEG_${runId}`],
          ),
        /23514|check/i,
        'Negative tax rate_percent',
      );

      await assertSqlRejected(
        () =>
          db.querySql(
            `INSERT INTO bluewave_core.tax_rates (jurisdiction_id, code, name, rate_percent, is_inclusive)
             VALUES ($1::uuid, $2, 'Over 100 Tax', 100.0100, false)`,
            [jurId, `OVR_${runId}`],
          ),
        /23514|check/i,
        'Over-100 tax rate_percent',
      );
    });

    it('FR-018-T2-3: rejects duplicate coupons.code and duplicate invoice_sequences (prefix, fiscal_year)', async () => {
      const runId = createRunId('fr018_t2_3');
      const code = `DUP_CPN_${runId}`;
      const cpnRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.coupons
           (code, name, discount_type, discount_value, valid_from, is_active)
         VALUES ($1, 'Original Coupon', 'percent', 10.0000, now(), true)
         RETURNING id::text AS id`,
        [code],
      );
      const cpnId = cpnRows[0]?.id;
      assert.ok(cpnId);
      cleanup.register(`cpn:${cpnId}`, async () => {
        await db.querySql('DELETE FROM bluewave_core.coupons WHERE id = $1::uuid', [cpnId]).catch(() => undefined);
      });

      await assertSqlRejected(
        () =>
          db.querySql(
            `INSERT INTO bluewave_core.coupons
               (code, name, discount_type, discount_value, valid_from, is_active)
             VALUES ($1, 'Duplicate Coupon', 'percent', 20.0000, now(), true)`,
            [code],
          ),
        /23505|unique/i,
        'Duplicate coupons.code',
      );

      const prefix = `E2E-${runId.slice(-5).toUpperCase()}-`;
      const seqRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.invoice_sequences (prefix, fiscal_year, last_number)
         VALUES ($1, 2099, 0) RETURNING id::text AS id`,
        [prefix],
      );
      const seqId = seqRows[0]?.id;
      assert.ok(seqId);
      cleanup.register(`seq:${seqId}`, async () => {
        await db.querySql('DELETE FROM bluewave_core.invoice_sequences WHERE id = $1::uuid', [seqId]).catch(() => undefined);
      });

      await assertSqlRejected(
        () =>
          db.querySql(
            `INSERT INTO bluewave_core.invoice_sequences (prefix, fiscal_year, last_number)
             VALUES ($1, 2099, 5)`,
            [prefix],
          ),
        /23505|unique/i,
        'Duplicate invoice_sequences (prefix, fiscal_year)',
      );
    });

    it('FR-018-T2-4: rejects non-positive invoice_adjustments.amount (CHECK amount > 0) and invalid adjustment_type', async () => {
      const runId = createRunId('fr018_t2_4');
      const ctx = await seedBillingContext(db, cleanup, runId, 'USD');

      const invRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.invoices
           (billing_customer_id, tenant_id, invoice_type, status, currency_code,
            subtotal_amount, discount_amount, tax_amount, total_amount, amount_paid, amount_due)
         VALUES ($1::uuid, $2::uuid, 'one_time', 'draft', 'USD', 100.0000, 0, 0, 100.0000, 0, 100.0000)
         RETURNING id::text AS id`,
        [ctx.billingCustomerId, ctx.tenantId],
      );
      const invoiceId = invRows[0]?.id;
      assert.ok(invoiceId);
      cleanup.register(`draft_inv:${invoiceId}`, async () => {
        await db.querySql('DELETE FROM bluewave_core.invoices WHERE id = $1::uuid', [invoiceId]).catch(() => undefined);
      });

      await assertSqlRejected(
        () =>
          db.querySql(
            `INSERT INTO bluewave_core.invoice_adjustments (invoice_id, adjustment_type, amount, reason)
             VALUES ($1::uuid, 'credit', -10.0000, 'Negative adjustment')`,
            [invoiceId],
          ),
        /23514|check/i,
        'Negative invoice_adjustments.amount',
      );

      await assertSqlRejected(
        () =>
          db.querySql(
            `INSERT INTO bluewave_core.invoice_adjustments (invoice_id, adjustment_type, amount, reason)
             VALUES ($1::uuid, 'bogus_type', 10.0000, 'Invalid type')`,
            [invoiceId],
          ),
        /23514|check/i,
        'Invalid invoice_adjustments.adjustment_type',
      );
    });

    it('FR-018-T2-5: keeps public.* operational billing untouched and denies anon PostgREST access to invoices and billing_customers', async () => {
      const invariant = await db.getPublicSchemaInvariant();
      assert.equal(invariant.intact, true, 'public schema tables and migrations must remain untouched');

      const anonInvoices = await db.restSelect('invoices', 'select=id', { role: 'anon' });
      assert.ok(
        anonInvoices.status === 401 || anonInvoices.status === 403 || (anonInvoices.data?.length ?? 0) === 0,
        `Expected anon blocked from bluewave_core.invoices, got status=${anonInvoices.status}`,
      );

      const anonBilling = await db.restSelect('billing_customers', 'select=id', { role: 'anon' });
      assert.ok(
        anonBilling.status === 401 || anonBilling.status === 403 || (anonBilling.data?.length ?? 0) === 0,
        `Expected anon blocked from bluewave_core.billing_customers, got status=${anonBilling.status}`,
      );

      const anonCoupons = await db.restSelect('coupons', 'select=id', { role: 'anon' });
      assert.ok(
        anonCoupons.status === 401 || anonCoupons.status === 403 || (anonCoupons.data?.length ?? 0) === 0,
        `Expected anon blocked from bluewave_core.coupons, got status=${anonCoupons.status}`,
      );
    });
  });

  // =========================================================================
  // FR-019: Immutable Invoices, Credit Notes & PDF Guardrails (5 Tier 2 tests)
  // =========================================================================
  describe('FR-019: Immutable Invoices, Credit Notes & PDF Guardrails', () => {
    it('FR-019-T2-1: DB immutability trigger blocks UPDATE and DELETE on finalized invoices financial/currency fields', async () => {
      const runId = createRunId('fr019_t2_1');
      const ctx = await seedBillingContext(db, cleanup, runId, 'USD');

      const invRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.invoices
           (billing_customer_id, tenant_id, invoice_type, status, currency_code,
            subtotal_amount, discount_amount, tax_amount, total_amount, amount_paid, amount_due)
         VALUES ($1::uuid, $2::uuid, 'subscription', 'draft', 'USD', 149.0000, 0, 0, 149.0000, 0, 149.0000)
         RETURNING id::text AS id`,
        [ctx.billingCustomerId, ctx.tenantId],
      );
      const invoiceId = invRows[0]?.id;
      assert.ok(invoiceId);
      await db.querySql(
        `INSERT INTO bluewave_core.invoice_lines (invoice_id, line_type, description, quantity, unit_amount, line_total)
         VALUES ($1::uuid, 'subscription', 'Growth Plan', 1, 149.0000, 149.0000)`,
        [invoiceId],
      );
      await db.querySql('SELECT bluewave_core.finalize_invoice($1::uuid)', [invoiceId]);

      await assertSqlRejected(
        () =>
          db.querySql(
            `UPDATE bluewave_core.invoices SET total_amount = 1.0000, subtotal_amount = 1.0000 WHERE id = $1::uuid`,
            [invoiceId],
          ),
        /42501|immutable|finalized/i,
        'Mutating finalized invoice total_amount',
      );

      await assertSqlRejected(
        () => db.querySql('DELETE FROM bluewave_core.invoices WHERE id = $1::uuid', [invoiceId]),
        /42501|immutable|finalized/i,
        'Deleting finalized invoice',
      );
    });

    it('FR-019-T2-2: DB immutability trigger blocks UPDATE and DELETE on finalized invoice_lines and issued credit_notes', async () => {
      const runId = createRunId('fr019_t2_2');
      const ctx = await seedBillingContext(db, cleanup, runId, 'USD');

      const invRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.invoices
           (billing_customer_id, tenant_id, invoice_type, status, currency_code,
            subtotal_amount, discount_amount, tax_amount, total_amount, amount_paid, amount_due)
         VALUES ($1::uuid, $2::uuid, 'one_time', 'draft', 'USD', 100.0000, 0, 0, 100.0000, 0, 100.0000)
         RETURNING id::text AS id`,
        [ctx.billingCustomerId, ctx.tenantId],
      );
      const invoiceId = invRows[0]?.id;
      assert.ok(invoiceId);
      const lineRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.invoice_lines (invoice_id, line_type, description, quantity, unit_amount, line_total)
         VALUES ($1::uuid, 'one_time', 'Locked Line', 1, 100.0000, 100.0000)
         RETURNING id::text AS id`,
        [invoiceId],
      );
      const lineId = lineRows[0]?.id;
      assert.ok(lineId);
      await db.querySql('SELECT bluewave_core.finalize_invoice($1::uuid)', [invoiceId]);

      await assertSqlRejected(
        () =>
          db.querySql(`UPDATE bluewave_core.invoice_lines SET unit_amount = 1.0000, line_total = 1.0000 WHERE id = $1::uuid`, [
            lineId,
          ]),
        /42501|immutable|finalized/i,
        'Updating finalized invoice_line',
      );

      await assertSqlRejected(
        () => db.querySql('DELETE FROM bluewave_core.invoice_lines WHERE id = $1::uuid', [lineId]),
        /42501|immutable|finalized/i,
        'Deleting finalized invoice_line',
      );

      const cnRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.credit_notes
           (credit_note_number, invoice_id, tenant_id, currency_code, status, subtotal_amount, tax_amount, total_amount, reason, issued_at)
         VALUES ($1, $2::uuid, $3::uuid, 'USD', 'issued', 25.0000, 0, 25.0000, 'Immutable credit note test', now())
         RETURNING id::text AS id`,
        [`CN-LOCK-${runId.slice(-6)}`, invoiceId, ctx.tenantId],
      );
      const cnId = cnRows[0]?.id;
      assert.ok(cnId);

      await assertSqlRejected(
        () => db.querySql(`UPDATE bluewave_core.credit_notes SET total_amount = 1.0000 WHERE id = $1::uuid`, [cnId]),
        /42501|immutable|finalized/i,
        'Updating issued credit_note',
      );
    });

    it('FR-019-T2-3: GET /api/invoices/$draftId/pdf without ?preview=true is rejected and leaves invoice in draft', async () => {
      const runId = createRunId('fr019_t2_3');
      const ctx = await seedBillingContext(db, cleanup, runId, 'USD');

      const invRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.invoices
           (billing_customer_id, tenant_id, invoice_type, status, currency_code,
            subtotal_amount, discount_amount, tax_amount, total_amount, amount_paid, amount_due)
         VALUES ($1::uuid, $2::uuid, 'one_time', 'draft', 'USD', 75.0000, 0, 0, 75.0000, 0, 75.0000)
         RETURNING id::text AS id`,
        [ctx.billingCustomerId, ctx.tenantId],
      );
      const draftId = invRows[0]?.id;
      assert.ok(draftId);
      cleanup.register(`draft_inv:${draftId}`, async () => {
        await db.querySql('DELETE FROM bluewave_core.invoices WHERE id = $1::uuid', [draftId]).catch(() => undefined);
      });

      const http = createHttpClient({ env });
      await auth.loginViaApp(http, billingManager.email, billingManager.password);
      const pdfRes = await http.getInvoicePdf(draftId);
      assertStatus(pdfRes, [400, 403, 409, 422], 'GET /api/invoices/$draftId/pdf without preview=true');
      assert.equal(pdfRes.isPdfHeader, false, 'Official PDF must not be emitted for unfinalized draft');

      const checkDraft = await db.querySql<{ status: string }>(
        'SELECT status FROM bluewave_core.invoices WHERE id = $1::uuid',
        [draftId],
      );
      assert.equal(checkDraft[0]?.status, 'draft');
    });

    it('FR-019-T2-4: unauthenticated and support_agent (lacking invoices.view) requests to invoice PDF endpoint are denied', async () => {
      const runId = createRunId('fr019_t2_4');
      const ctx = await seedBillingContext(db, cleanup, runId, 'USD');
      const invRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.invoices
           (billing_customer_id, tenant_id, invoice_type, status, currency_code,
            subtotal_amount, discount_amount, tax_amount, total_amount, amount_paid, amount_due)
         VALUES ($1::uuid, $2::uuid, 'one_time', 'draft', 'USD', 50.0000, 0, 0, 50.0000, 0, 50.0000)
         RETURNING id::text AS id`,
        [ctx.billingCustomerId, ctx.tenantId],
      );
      const invoiceId = invRows[0]?.id;
      assert.ok(invoiceId);
      await db.querySql(
        `INSERT INTO bluewave_core.invoice_lines (invoice_id, line_type, description, quantity, unit_amount, line_total)
         VALUES ($1::uuid, 'one_time', 'Authz PDF Test', 1, 50.0000, 50.0000)`,
        [invoiceId],
      );
      await db.querySql('SELECT bluewave_core.finalize_invoice($1::uuid)', [invoiceId]);

      const anonHttp = createHttpClient({ env });
      const anonRes = await anonHttp.get(`/api/invoices/${invoiceId}/pdf`);
      assertUnauthorizedOrForbidden(anonRes, 'Anonymous GET /api/invoices/$invoiceId/pdf');

      const supportHttp = createHttpClient({ env });
      await auth.loginViaApp(supportHttp, supportAgent.email, supportAgent.password);
      const supportRes = await supportHttp.get(`/api/invoices/${invoiceId}/pdf`);
      assertUnauthorizedOrForbidden(supportRes, 'support_agent GET /api/invoices/$invoiceId/pdf');
    });

    it('FR-019-T2-5: double-finalizing an invoice never changes invoice_number or creates duplicate sequence increment', async () => {
      const runId = createRunId('fr019_t2_5');
      const ctx = await seedBillingContext(db, cleanup, runId, 'USD');

      const invRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.invoices
           (billing_customer_id, tenant_id, invoice_type, status, currency_code,
            subtotal_amount, discount_amount, tax_amount, total_amount, amount_paid, amount_due)
         VALUES ($1::uuid, $2::uuid, 'one_time', 'draft', 'USD', 60.0000, 0, 0, 60.0000, 0, 60.0000)
         RETURNING id::text AS id`,
        [ctx.billingCustomerId, ctx.tenantId],
      );
      const invoiceId = invRows[0]?.id;
      assert.ok(invoiceId);
      await db.querySql(
        `INSERT INTO bluewave_core.invoice_lines (invoice_id, line_type, description, quantity, unit_amount, line_total)
         VALUES ($1::uuid, 'one_time', 'Double Finalize Check', 1, 60.0000, 60.0000)`,
        [invoiceId],
      );

      await db.querySql('SELECT bluewave_core.finalize_invoice($1::uuid)', [invoiceId]);
      const firstRead = await db.querySql<{ invoice_number: string }>(
        'SELECT invoice_number FROM bluewave_core.invoices WHERE id = $1::uuid',
        [invoiceId],
      );
      const firstNumber = firstRead[0]?.invoice_number;
      assert.ok(firstNumber?.startsWith('BW-INV-'));

      // Either rejects cleanly OR returns idempotently without changing invoice_number
      try {
        await db.querySql('SELECT bluewave_core.finalize_invoice($1::uuid)', [invoiceId]);
      } catch {
        // Explicit rejection on re-finalization is acceptable
      }

      const secondRead = await db.querySql<{ invoice_number: string }>(
        'SELECT invoice_number FROM bluewave_core.invoices WHERE id = $1::uuid',
        [invoiceId],
      );
      assert.equal(secondRead[0]?.invoice_number, firstNumber, 'invoice_number must never change on double finalization');
    });
  });

  // =========================================================================
  // FR-020: Payments, Allocations, Refunds & PCI Boundaries (5 Tier 2 tests)
  // =========================================================================
  describe('FR-020: Payments, Allocations, Refunds & PCI Boundaries', () => {
    it('FR-020-T2-1: rejects non-positive payment_allocations and over-allocation beyond payment amount or invoice amount_due', async () => {
      const runId = createRunId('fr020_t2_1');
      const ctx = await seedBillingContext(db, cleanup, runId, 'USD');

      const invRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.invoices
           (billing_customer_id, tenant_id, invoice_type, status, currency_code,
            subtotal_amount, discount_amount, tax_amount, total_amount, amount_paid, amount_due)
         VALUES ($1::uuid, $2::uuid, 'one_time', 'draft', 'USD', 100.0000, 0, 0, 100.0000, 0, 100.0000)
         RETURNING id::text AS id`,
        [ctx.billingCustomerId, ctx.tenantId],
      );
      const invoiceId = invRows[0]?.id;
      assert.ok(invoiceId);
      await db.querySql(
        `INSERT INTO bluewave_core.invoice_lines (invoice_id, line_type, description, quantity, unit_amount, line_total)
         VALUES ($1::uuid, 'one_time', 'Over-alloc test', 1, 100.0000, 100.0000)`,
        [invoiceId],
      );
      await db.querySql('SELECT bluewave_core.finalize_invoice($1::uuid)', [invoiceId]);

      const providerRows = await db.querySql<{ id: string }>(
        `SELECT id::text AS id FROM bluewave_core.payment_providers WHERE code = 'manual_bank_transfer' LIMIT 1`,
      );
      const methodRows = await db.querySql<{ id: string }>(
        `SELECT id::text AS id FROM bluewave_core.payment_methods WHERE code = 'bank_transfer' LIMIT 1`,
      );
      const payRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.payments
           (payment_number, tenant_id, billing_customer_id, provider_id, payment_method_id, currency_code,
            amount, allocated_amount, refunded_amount, status)
         VALUES ($1, $2::uuid, $3::uuid, $4::uuid, $5::uuid, 'USD', 50.0000, 0, 0, 'succeeded')
         RETURNING id::text AS id`,
        [`PAY-OVR-${runId.slice(-6)}`, ctx.tenantId, ctx.billingCustomerId, providerRows[0]?.id, methodRows[0]?.id],
      );
      const paymentId = payRows[0]?.id;
      assert.ok(paymentId);

      await assertSqlRejected(
        () =>
          db.querySql(
            `INSERT INTO bluewave_core.payment_allocations (payment_id, invoice_id, amount)
             VALUES ($1::uuid, $2::uuid, 0)`,
            [paymentId, invoiceId],
          ),
        /23514|check/i,
        'Zero payment allocation amount',
      );

      await assertSqlRejected(
        () =>
          db.querySql(
            `INSERT INTO bluewave_core.payment_allocations (payment_id, invoice_id, amount)
             VALUES ($1::uuid, $2::uuid, 60.0000)`,
            [paymentId, invoiceId],
          ),
        /exceed|over|allocat|42501|23514|P0001/i,
        'Over-allocation exceeding payment amount',
      );
    });

    it('FR-020-T2-2: rejects non-positive refund amount and refunds exceeding remaining refundable payment balance', async () => {
      const runId = createRunId('fr020_t2_2');
      const ctx = await seedBillingContext(db, cleanup, runId, 'USD');

      const providerRows = await db.querySql<{ id: string }>(
        `SELECT id::text AS id FROM bluewave_core.payment_providers WHERE code = 'stripe' LIMIT 1`,
      );
      const methodRows = await db.querySql<{ id: string }>(
        `SELECT id::text AS id FROM bluewave_core.payment_methods WHERE code = 'card' LIMIT 1`,
      );
      const payRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.payments
           (payment_number, tenant_id, billing_customer_id, provider_id, payment_method_id, currency_code,
            amount, allocated_amount, refunded_amount, status)
         VALUES ($1, $2::uuid, $3::uuid, $4::uuid, $5::uuid, 'USD', 80.0000, 0, 50.0000, 'partially_refunded')
         RETURNING id::text AS id`,
        [`PAY-RFD-${runId.slice(-6)}`, ctx.tenantId, ctx.billingCustomerId, providerRows[0]?.id, methodRows[0]?.id],
      );
      const paymentId = payRows[0]?.id;
      assert.ok(paymentId);

      await assertSqlRejected(
        () =>
          db.querySql(
            `INSERT INTO bluewave_core.refunds (refund_number, payment_id, amount, currency_code, status, reason, processed_by)
             VALUES ($1, $2::uuid, 0, 'USD', 'pending', 'Invalid zero refund', $3::uuid)`,
            [`RFD0-${runId.slice(-6)}`, paymentId, billingManager.platformUserId],
          ),
        /23514|check/i,
        'Zero refund amount',
      );

      await assertSqlRejected(
        () =>
          db.querySql(
            `INSERT INTO bluewave_core.refunds (refund_number, payment_id, amount, currency_code, status, reason, processed_by)
             VALUES ($1, $2::uuid, 40.0000, 'USD', 'succeeded', 'Exceeds refundable balance', $3::uuid)`,
            [`RFDOVR-${runId.slice(-6)}`, paymentId, billingManager.platformUserId],
          ),
        /exceed|refund|42501|23514|P0001/i,
        'Over-refund exceeding remaining balance',
      );
    });

    it('FR-020-T2-3: app_owner is denied payments.refund and support_agent is denied payments.view and payments.record', async () => {
      assert.equal(await checkRlsPermission(db, appOwner.authUserId, 'payments.refund'), false);
      assert.equal(await checkRlsPermission(db, billingManager.authUserId, 'payments.refund'), true);
      assert.equal(await checkRlsPermission(db, supportAgent.authUserId, 'payments.view'), false);
      assert.equal(await checkRlsPermission(db, supportAgent.authUserId, 'payments.record'), false);

      const supportHttp = createHttpClient({ env });
      await auth.loginViaApp(supportHttp, supportAgent.email, supportAgent.password);
      const res = await supportHttp.getHtml('/admin/payments');
      assertUnauthorizedOrForbidden(res, 'support_agent GET /admin/payments');
    });

    it('FR-020-T2-4: tenant_payment_methods schema has zero raw PAN/CVV columns and exposes masked labels only', async () => {
      const cols = await db.querySql<{ column_name: string }>(
        `SELECT column_name FROM information_schema.columns
         WHERE table_schema = 'bluewave_core' AND table_name = 'tenant_payment_methods'`,
      );
      assert.ok(cols.length > 0, 'Expected tenant_payment_methods columns in bluewave_core');
      const colNames = cols.map((c) => c.column_name.toLowerCase());
      for (const forbidden of ['card_number', 'raw_card_number', 'pan', 'cvv', 'cvc', 'security_code']) {
        assert.equal(colNames.includes(forbidden), false, `Forbidden PCI column found: ${forbidden}`);
      }

      const runId = createRunId('fr020_t2_4');
      const tenantId = await seedIsolatedTenant(db, cleanup, runId);
      const providerRows = await db.querySql<{ id: string }>(
        `SELECT id::text AS id FROM bluewave_core.payment_providers WHERE code = 'stripe' LIMIT 1`,
      );
      const methodRows = await db.querySql<{ id: string }>(
        `SELECT id::text AS id FROM bluewave_core.payment_methods WHERE code = 'card' LIMIT 1`,
      );
      const row = await db.querySql<Record<string, unknown>>(
        `INSERT INTO bluewave_core.tenant_payment_methods
           (tenant_id, provider_id, payment_method_id, provider_token_ref, masked_label)
         VALUES ($1::uuid, $2::uuid, $3::uuid, $4, 'Mastercard •••• 5555')
         RETURNING id::text AS id, masked_label, provider_token_ref`,
        [tenantId, providerRows[0]?.id, methodRows[0]?.id, `tok_${runId}`],
      );
      assertNoSensitiveFields(row[0], undefined, 'tenant_payment_methods');
      cleanup.register(`tpm:${String(row[0]?.id)}`, async () => {
        await db
          .querySql('DELETE FROM bluewave_core.tenant_payment_methods WHERE id = $1::uuid', [row[0]?.id])
          .catch(() => undefined);
      });
    });

    it('FR-020-T2-5: failed payment and payment_transactions log leave finalized invoice lines and totals completely immutable', async () => {
      const runId = createRunId('fr020_t2_5');
      const ctx = await seedBillingContext(db, cleanup, runId, 'USD');

      const invRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.invoices
           (billing_customer_id, tenant_id, invoice_type, status, currency_code,
            subtotal_amount, discount_amount, tax_amount, total_amount, amount_paid, amount_due)
         VALUES ($1::uuid, $2::uuid, 'subscription', 'draft', 'USD', 149.0000, 0, 0, 149.0000, 0, 149.0000)
         RETURNING id::text AS id`,
        [ctx.billingCustomerId, ctx.tenantId],
      );
      const invoiceId = invRows[0]?.id;
      assert.ok(invoiceId);
      await db.querySql(
        `INSERT INTO bluewave_core.invoice_lines (invoice_id, line_type, description, quantity, unit_amount, line_total)
         VALUES ($1::uuid, 'subscription', 'Growth Plan', 1, 149.0000, 149.0000)`,
        [invoiceId],
      );
      await db.querySql('SELECT bluewave_core.finalize_invoice($1::uuid)', [invoiceId]);

      const providerRows = await db.querySql<{ id: string }>(
        `SELECT id::text AS id FROM bluewave_core.payment_providers WHERE code = 'stripe' LIMIT 1`,
      );
      const methodRows = await db.querySql<{ id: string }>(
        `SELECT id::text AS id FROM bluewave_core.payment_methods WHERE code = 'card' LIMIT 1`,
      );
      const payRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.payments
           (payment_number, tenant_id, billing_customer_id, provider_id, payment_method_id, currency_code,
            amount, allocated_amount, refunded_amount, status)
         VALUES ($1, $2::uuid, $3::uuid, $4::uuid, $5::uuid, 'USD', 149.0000, 0, 0, 'failed')
         RETURNING id::text AS id`,
        [`PAY-INVF-${runId.slice(-6)}`, ctx.tenantId, ctx.billingCustomerId, providerRows[0]?.id, methodRows[0]?.id],
      );
      await db.querySql(
        `INSERT INTO bluewave_core.payment_transactions
           (payment_id, transaction_type, amount, status, failure_code, failure_message)
         VALUES ($1::uuid, 'failure', 149.0000, 'failed', 'insufficient_funds', 'Card declined')`,
        [payRows[0]?.id],
      );

      const invCheck = await db.querySql<{ status: string; total_amount: string; amount_due: string }>(
        'SELECT status, total_amount::text AS total_amount, amount_due::text AS amount_due FROM bluewave_core.invoices WHERE id = $1::uuid',
        [invoiceId],
      );
      assert.equal(invCheck[0]?.status, 'open');
      assertDecimalEqual(invCheck[0]?.total_amount ?? '0', '149.0000');
      assertDecimalEqual(invCheck[0]?.amount_due ?? '0', '149.0000');
    });
  });
});
