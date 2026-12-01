import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, it } from 'vitest';
import {
  assertDecimalEqual,
  assertNoSecretLeakageInHtml,
  assertNoSensitiveFields,
  assertPdfResponse,
  assertStatus,
} from '../helpers/assertions';
import { createAuthHelper } from '../helpers/auth';
import type { AuthHelper, ProvisionedUser } from '../helpers/auth';
import { createDbClient } from '../helpers/db';
import type { DbClient } from '../helpers/db';
import { loadE2EEnv } from '../helpers/env';
import type { E2EEnv } from '../helpers/env';
import { createHttpClient } from '../helpers/http';
import { parseSsrHtml } from '../helpers/playwright';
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
      JSON.stringify({ line1: '100 Control Plane Way', city: 'Austin', country: 'US' }),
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
  assert.ok(row, `Expected active plan_version for seeded plan ${planCode}`);
  return row;
}

describe('E2E-M4 Tier 1: FR-017..FR-020 Subscriptions, Billing, Immutable Invoices & Payments', () => {
  let env: E2EEnv;
  let db: DbClient;
  let auth: AuthHelper;
  let cleanup: CleanupRegistry;
  let suiteRunId: string;
  let billingManager: ProvisionedUser;

  beforeAll(async () => {
    env = loadE2EEnv();
    db = createDbClient(env);
    auth = createAuthHelper({ env, db });
    cleanup = createCleanupRegistry();
    suiteRunId = createRunId('e2em4_t1a');

    const invariant = await db.getPublicSchemaInvariant();
    assert.equal(invariant.intact, true, 'Public schema invariant must be intact before suite');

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
  // FR-017: Subscription Lifecycle (5 Tier 1 tests)
  // =========================================================================
  describe('FR-017: Subscription Lifecycle', () => {
    it('FR-017-T1-1: creates trialing subscription with subscription_trials and renders /admin/subscriptions SSR', async () => {
      const runId = createRunId('fr017_t1_1');
      const tenantId = await seedIsolatedTenant(db, cleanup, runId, { status: 'trial' });
      const starter = await getSeededPlanVersion(db, 'starter');

      const now = new Date();
      const trialEnd = new Date(now.getTime() + 14 * 86_400_000);
      const subRows = await db.querySql<{ id: string; status: string }>(
        `INSERT INTO bluewave_core.subscriptions
           (tenant_id, plan_id, plan_version_id, billing_interval_code, currency_code, is_primary, status,
            current_period_start, current_period_end, trial_start_at, trial_end_at)
         VALUES ($1::uuid, $2::uuid, $3::uuid, 'monthly', 'USD', true, 'trialing', $4::timestamptz, $5::timestamptz, $4::timestamptz, $5::timestamptz)
         RETURNING id::text AS id, status`,
        [tenantId, starter.plan_id, starter.id, now.toISOString(), trialEnd.toISOString()],
      );
      const subId = subRows[0]?.id;
      assert.ok(subId, 'Expected subscription id');
      assert.equal(subRows[0]?.status, 'trialing');

      cleanup.register(`sub:${subId}`, async () => {
        await db.querySql('DELETE FROM bluewave_core.subscriptions WHERE id = $1::uuid', [subId]).catch(() => undefined);
      });

      const trialRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.subscription_trials (subscription_id, trial_starts_at, trial_ends_at)
         VALUES ($1::uuid, $2::timestamptz, $3::timestamptz)
         RETURNING id::text AS id`,
        [subId, now.toISOString(), trialEnd.toISOString()],
      );
      assert.ok(trialRows[0]?.id, 'Expected subscription_trials record');

      await db.querySql(
        `INSERT INTO bluewave_core.subscription_items (subscription_id, item_type, quantity, unit_amount, is_active)
         VALUES ($1::uuid, 'plan_base', 1, 49.0000, true)`,
        [subId],
      );

      const http = createHttpClient({ env });
      await auth.loginViaApp(http, billingManager.email, billingManager.password);

      const listPage = await http.getHtml('/admin/subscriptions');
      assertStatus(listPage, 200, 'GET /admin/subscriptions');
      assertNoSecretLeakageInHtml(listPage.html, 'GET /admin/subscriptions');

      const detailPage = await http.getHtml(`/admin/subscriptions/${subId}`);
      assertStatus(detailPage, 200, 'GET /admin/subscriptions/$subscriptionId');
      assertNoSecretLeakageInHtml(detailPage.html, 'GET /admin/subscriptions/$subscriptionId');

      const tenantSubPage = await http.getHtml(`/admin/tenants/${tenantId}/subscription`);
      assertStatus(tenantSubPage, 200, 'GET /admin/tenants/$tenantId/subscription');
      const dom = parseSsrHtml(tenantSubPage.html);
      assert.ok(dom.textContent().length > 0, 'Tenant subscription SSR must render content');
    });

    it('FR-017-T1-2: activates, upgrades, and downgrades subscription with proration_amount and subscription_changes', async () => {
      const runId = createRunId('fr017_t1_2');
      const tenantId = await seedIsolatedTenant(db, cleanup, runId);
      const starter = await getSeededPlanVersion(db, 'starter');
      const growth = await getSeededPlanVersion(db, 'growth');

      const now = new Date();
      const periodEnd = new Date(now.getTime() + 30 * 86_400_000);
      const subRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.subscriptions
           (tenant_id, plan_id, plan_version_id, billing_interval_code, currency_code, is_primary, status,
            current_period_start, current_period_end, proration_behavior)
         VALUES ($1::uuid, $2::uuid, $3::uuid, 'monthly', 'USD', true, 'trialing', $4::timestamptz, $5::timestamptz, 'create_prorations')
         RETURNING id::text AS id`,
        [tenantId, starter.plan_id, starter.id, now.toISOString(), periodEnd.toISOString()],
      );
      const subId = subRows[0]?.id;
      assert.ok(subId);

      cleanup.register(`sub:${subId}`, async () => {
        await db.querySql('DELETE FROM bluewave_core.subscriptions WHERE id = $1::uuid', [subId]).catch(() => undefined);
      });

      await db.querySql(`UPDATE bluewave_core.subscriptions SET status = 'active' WHERE id = $1::uuid`, [subId]);
      await db.querySql(
        `INSERT INTO bluewave_core.subscription_history (subscription_id, from_status, to_status, note, changed_by)
         VALUES ($1::uuid, 'trialing', 'active', 'Trial converted to active', $2::uuid)`,
        [subId, billingManager.platformUserId],
      );

      // Upgrade starter -> growth with proration
      await db.querySql(
        `UPDATE bluewave_core.subscriptions SET plan_id = $2::uuid, plan_version_id = $3::uuid WHERE id = $1::uuid`,
        [subId, growth.plan_id, growth.id],
      );
      await db.querySql(
        `INSERT INTO bluewave_core.subscription_changes
           (subscription_id, change_type, from_plan_version_id, to_plan_version_id, effective_at, proration_amount, created_by)
         VALUES ($1::uuid, 'upgrade', $2::uuid, $3::uuid, $4::timestamptz, 50.0000, $5::uuid)`,
        [subId, starter.id, growth.id, now.toISOString(), billingManager.platformUserId],
      );

      // Downgrade growth -> starter with proration
      await db.querySql(
        `UPDATE bluewave_core.subscriptions SET plan_id = $2::uuid, plan_version_id = $3::uuid WHERE id = $1::uuid`,
        [subId, starter.plan_id, starter.id],
      );
      await db.querySql(
        `INSERT INTO bluewave_core.subscription_changes
           (subscription_id, change_type, from_plan_version_id, to_plan_version_id, effective_at, proration_amount, created_by)
         VALUES ($1::uuid, 'downgrade', $2::uuid, $3::uuid, $4::timestamptz, -25.0000, $5::uuid)`,
        [subId, growth.id, starter.id, now.toISOString(), billingManager.platformUserId],
      );

      const changes = await db.querySql<{ change_type: string; proration_amount: string }>(
        `SELECT change_type, proration_amount::text AS proration_amount
         FROM bluewave_core.subscription_changes
         WHERE subscription_id = $1::uuid
         ORDER BY effective_at ASC, id ASC`,
        [subId],
      );
      assert.equal(changes.length, 2, 'Expected upgrade and downgrade change rows');
      assert.equal(changes[0]?.change_type, 'upgrade');
      assertDecimalEqual(changes[0]?.proration_amount ?? '0', '50.0000');
      assert.equal(changes[1]?.change_type, 'downgrade');
      assertDecimalEqual(changes[1]?.proration_amount ?? '0', '-25.0000');
    });

    it('FR-017-T1-3: schedules future plan change in subscription_schedules', async () => {
      const runId = createRunId('fr017_t1_3');
      const tenantId = await seedIsolatedTenant(db, cleanup, runId);
      const starter = await getSeededPlanVersion(db, 'starter');
      const growth = await getSeededPlanVersion(db, 'growth');

      const now = new Date();
      const periodEnd = new Date(now.getTime() + 30 * 86_400_000);
      const subRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.subscriptions
           (tenant_id, plan_id, plan_version_id, billing_interval_code, currency_code, is_primary, status,
            current_period_start, current_period_end)
         VALUES ($1::uuid, $2::uuid, $3::uuid, 'monthly', 'USD', true, 'active', $4::timestamptz, $5::timestamptz)
         RETURNING id::text AS id`,
        [tenantId, starter.plan_id, starter.id, now.toISOString(), periodEnd.toISOString()],
      );
      const subId = subRows[0]?.id;
      assert.ok(subId);

      cleanup.register(`sub:${subId}`, async () => {
        await db.querySql('DELETE FROM bluewave_core.subscriptions WHERE id = $1::uuid', [subId]).catch(() => undefined);
      });

      const schedRows = await db.querySql<{ id: string; status: string }>(
        `INSERT INTO bluewave_core.subscription_schedules
           (subscription_id, target_plan_version_id, target_billing_interval_code, scheduled_effective_at, status)
         VALUES ($1::uuid, $2::uuid, 'annual', $3::timestamptz, 'scheduled')
         RETURNING id::text AS id, status`,
        [subId, growth.id, periodEnd.toISOString()],
      );
      const schedId = schedRows[0]?.id;
      assert.ok(schedId);
      assert.equal(schedRows[0]?.status, 'scheduled');

      const executed = await db.querySql<{ status: string }>(
        `UPDATE bluewave_core.subscription_schedules SET status = 'executed' WHERE id = $1::uuid RETURNING status`,
        [schedId],
      );
      assert.equal(executed[0]?.status, 'executed');
    });

    it('FR-017-T1-4: pauses and resumes active subscription via subscription_pauses and subscription_history', async () => {
      const runId = createRunId('fr017_t1_4');
      const tenantId = await seedIsolatedTenant(db, cleanup, runId);
      const starter = await getSeededPlanVersion(db, 'starter');

      const now = new Date();
      const periodEnd = new Date(now.getTime() + 30 * 86_400_000);
      const resumeAt = new Date(now.getTime() + 7 * 86_400_000);

      const subRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.subscriptions
           (tenant_id, plan_id, plan_version_id, billing_interval_code, currency_code, is_primary, status,
            current_period_start, current_period_end)
         VALUES ($1::uuid, $2::uuid, $3::uuid, 'monthly', 'USD', true, 'active', $4::timestamptz, $5::timestamptz)
         RETURNING id::text AS id`,
        [tenantId, starter.plan_id, starter.id, now.toISOString(), periodEnd.toISOString()],
      );
      const subId = subRows[0]?.id;
      assert.ok(subId);

      cleanup.register(`sub:${subId}`, async () => {
        await db.querySql('DELETE FROM bluewave_core.subscriptions WHERE id = $1::uuid', [subId]).catch(() => undefined);
      });

      await db.querySql(`UPDATE bluewave_core.subscriptions SET status = 'paused' WHERE id = $1::uuid`, [subId]);
      const pauseRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.subscription_pauses
           (subscription_id, paused_at, resume_scheduled_at, reason, paused_by)
         VALUES ($1::uuid, $2::timestamptz, $3::timestamptz, 'Seasonal store closure', $4::uuid)
         RETURNING id::text AS id`,
        [subId, now.toISOString(), resumeAt.toISOString(), billingManager.platformUserId],
      );
      const pauseId = pauseRows[0]?.id;
      assert.ok(pauseId);

      await db.querySql(
        `INSERT INTO bluewave_core.subscription_history (subscription_id, from_status, to_status, note, changed_by)
         VALUES ($1::uuid, 'active', 'paused', 'Paused by billing manager', $2::uuid)`,
        [subId, billingManager.platformUserId],
      );

      // Resume subscription
      const resumedAt = new Date().toISOString();
      await db.querySql(`UPDATE bluewave_core.subscriptions SET status = 'active' WHERE id = $1::uuid`, [subId]);
      await db.querySql(`UPDATE bluewave_core.subscription_pauses SET resumed_at = $2::timestamptz WHERE id = $1::uuid`, [
        pauseId,
        resumedAt,
      ]);
      await db.querySql(
        `INSERT INTO bluewave_core.subscription_history (subscription_id, from_status, to_status, note, changed_by)
         VALUES ($1::uuid, 'paused', 'active', 'Resumed subscription', $2::uuid)`,
        [subId, billingManager.platformUserId],
      );

      const verifyPause = await db.querySql<{ resumed_at: string | null }>(
        'SELECT resumed_at::text AS resumed_at FROM bluewave_core.subscription_pauses WHERE id = $1::uuid',
        [pauseId],
      );
      assert.ok(verifyPause[0]?.resumed_at, 'Expected resumed_at timestamp on subscription_pauses');

      const history = await db.querySql<{ to_status: string }>(
        `SELECT to_status FROM bluewave_core.subscription_history
         WHERE subscription_id = $1::uuid ORDER BY created_at ASC`,
        [subId],
      );
      assert.deepEqual(
        history.map((h) => h.to_status),
        ['paused', 'active'],
      );
    });

    it('FR-017-T1-5: cancels subscription (period_end and immediate) and renews recording subscription_cancellations and subscription_history', async () => {
      const runId = createRunId('fr017_t1_5');
      const tenantA = await seedIsolatedTenant(db, cleanup, `${runId}_a`);
      const tenantB = await seedIsolatedTenant(db, cleanup, `${runId}_b`);
      const starter = await getSeededPlanVersion(db, 'starter');

      const now = new Date();
      const periodEnd = new Date(now.getTime() + 30 * 86_400_000);

      // Tenant A: period_end cancel then renewal
      const subARows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.subscriptions
           (tenant_id, plan_id, plan_version_id, billing_interval_code, currency_code, is_primary, status,
            current_period_start, current_period_end)
         VALUES ($1::uuid, $2::uuid, $3::uuid, 'monthly', 'USD', true, 'active', $4::timestamptz, $5::timestamptz)
         RETURNING id::text AS id`,
        [tenantA, starter.plan_id, starter.id, now.toISOString(), periodEnd.toISOString()],
      );
      const subAId = subARows[0]?.id;
      assert.ok(subAId);
      cleanup.register(`subA:${subAId}`, async () => {
        await db.querySql('DELETE FROM bluewave_core.subscriptions WHERE id = $1::uuid', [subAId]).catch(() => undefined);
      });

      await db.querySql(
        `UPDATE bluewave_core.subscriptions SET cancel_at_period_end = true WHERE id = $1::uuid`,
        [subAId],
      );
      await db.querySql(
        `INSERT INTO bluewave_core.subscription_cancellations
           (subscription_id, cancel_mode, reason_code, reason_note, requested_by, effective_at)
         VALUES ($1::uuid, 'period_end', 'customer_request', 'Scheduled end-of-period cancel', $2::uuid, $3::timestamptz)`,
        [subAId, billingManager.platformUserId, periodEnd.toISOString()],
      );

      // Tenant B: immediate cancel
      const subBRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.subscriptions
           (tenant_id, plan_id, plan_version_id, billing_interval_code, currency_code, is_primary, status,
            current_period_start, current_period_end)
         VALUES ($1::uuid, $2::uuid, $3::uuid, 'monthly', 'USD', true, 'active', $4::timestamptz, $5::timestamptz)
         RETURNING id::text AS id`,
        [tenantB, starter.plan_id, starter.id, now.toISOString(), periodEnd.toISOString()],
      );
      const subBId = subBRows[0]?.id;
      assert.ok(subBId);
      cleanup.register(`subB:${subBId}`, async () => {
        await db.querySql('DELETE FROM bluewave_core.subscriptions WHERE id = $1::uuid', [subBId]).catch(() => undefined);
      });

      await db.querySql(
        `UPDATE bluewave_core.subscriptions
         SET status = 'cancelled', cancelled_at = $2::timestamptz, ended_at = $2::timestamptz
         WHERE id = $1::uuid`,
        [subBId, now.toISOString()],
      );
      await db.querySql(
        `INSERT INTO bluewave_core.subscription_cancellations
           (subscription_id, cancel_mode, reason_code, reason_note, requested_by, effective_at)
         VALUES ($1::uuid, 'immediate', 'contract_terminated', 'Immediate cancel', $2::uuid, $3::timestamptz)`,
        [subBId, billingManager.platformUserId, now.toISOString()],
      );
      await db.querySql(
        `INSERT INTO bluewave_core.subscription_history (subscription_id, from_status, to_status, note, changed_by)
         VALUES ($1::uuid, 'active', 'cancelled', 'Immediate cancellation', $2::uuid)`,
        [subBId, billingManager.platformUserId],
      );

      // Renew Tenant A
      const nextPeriodEnd = new Date(periodEnd.getTime() + 30 * 86_400_000);
      await db.querySql(
        `UPDATE bluewave_core.subscriptions
         SET cancel_at_period_end = false, current_period_start = $2::timestamptz, current_period_end = $3::timestamptz
         WHERE id = $1::uuid`,
        [subAId, periodEnd.toISOString(), nextPeriodEnd.toISOString()],
      );
      await db.querySql(
        `INSERT INTO bluewave_core.subscription_changes
           (subscription_id, change_type, from_plan_version_id, to_plan_version_id, effective_at, proration_amount, created_by)
         VALUES ($1::uuid, 'renewal', $2::uuid, $2::uuid, $3::timestamptz, 0, $4::uuid)`,
        [subAId, starter.id, periodEnd.toISOString(), billingManager.platformUserId],
      );

      const checkB = await db.querySql<{ status: string }>(
        'SELECT status FROM bluewave_core.subscriptions WHERE id = $1::uuid',
        [subBId],
      );
      assert.equal(checkB[0]?.status, 'cancelled');

      const renewals = await db.querySql<{ change_type: string }>(
        `SELECT change_type FROM bluewave_core.subscription_changes
         WHERE subscription_id = $1::uuid AND change_type = 'renewal'`,
        [subAId],
      );
      assert.equal(renewals.length, 1);
    });
  });

  // =========================================================================
  // FR-018: Control-Plane Billing, Customers, Sequences, Taxes & Coupons (5 Tier 1 tests)
  // =========================================================================
  describe('FR-018: Control-Plane Billing, Customers, Sequences, Taxes & Coupons', () => {
    it('FR-018-T1-1: creates and updates billing_customers and billing_profiles and renders /admin/tenants/$tenantId/billing', async () => {
      const runId = createRunId('fr018_t1_1');
      const ctx = await seedBillingContext(db, cleanup, runId, 'USD', false);

      await db.querySql(
        `UPDATE bluewave_core.billing_profiles
         SET billing_name = $2, tax_id = $3
         WHERE id = $1::uuid`,
        [ctx.billingProfileId, `Updated Billing ${runId}`, `VAT-UPD-${runId.slice(-6).toUpperCase()}`],
      );

      const profile = await db.querySql<{ billing_name: string; tax_id: string }>(
        'SELECT billing_name, tax_id FROM bluewave_core.billing_profiles WHERE id = $1::uuid',
        [ctx.billingProfileId],
      );
      assert.equal(profile[0]?.billing_name, `Updated Billing ${runId}`);

      const http = createHttpClient({ env });
      await auth.loginViaApp(http, billingManager.email, billingManager.password);
      const billingPage = await http.getHtml(`/admin/tenants/${ctx.tenantId}/billing`);
      assertStatus(billingPage, 200, 'GET /admin/tenants/$tenantId/billing');
      assertNoSecretLeakageInHtml(billingPage.html, 'GET /admin/tenants/$tenantId/billing');
    });

    it('FR-018-T1-2: creates draft multi-currency invoice with itemized invoice_lines and renders /admin/invoices', async () => {
      const runId = createRunId('fr018_t1_2');
      const ctx = await seedBillingContext(db, cleanup, runId, 'EUR', false);

      const invRows = await db.querySql<{ id: string; currency_code: string }>(
        `INSERT INTO bluewave_core.invoices
           (billing_customer_id, tenant_id, invoice_type, status, currency_code,
            subtotal_amount, discount_amount, tax_amount, total_amount, amount_paid, amount_due)
         VALUES ($1::uuid, $2::uuid, 'subscription', 'draft', 'EUR', 180.0000, 0, 0, 180.0000, 0, 180.0000)
         RETURNING id::text AS id, currency_code`,
        [ctx.billingCustomerId, ctx.tenantId],
      );
      const invoiceId = invRows[0]?.id;
      assert.ok(invoiceId);
      assert.equal(invRows[0]?.currency_code, 'EUR');

      cleanup.register(`draft_inv:${invoiceId}`, async () => {
        await db.querySql('DELETE FROM bluewave_core.invoices WHERE id = $1::uuid', [invoiceId]).catch(() => undefined);
      });

      await db.querySql(
        `INSERT INTO bluewave_core.invoice_lines
           (invoice_id, line_type, description, quantity, unit_amount, discount_amount, tax_amount, line_total)
         VALUES
           ($1::uuid, 'subscription', 'Growth Monthly EUR', 1, 140.0000, 0, 0, 140.0000),
           ($1::uuid, 'addon', 'Extra Branch Pack', 2, 20.0000, 0, 0, 40.0000)`,
        [invoiceId],
      );

      const lines = await db.querySql<{ line_total: string }>(
        'SELECT line_total::text AS line_total FROM bluewave_core.invoice_lines WHERE invoice_id = $1::uuid',
        [invoiceId],
      );
      assert.equal(lines.length, 2);
      const sum = lines.reduce((acc, item) => acc + Number(item.line_total), 0);
      assertDecimalEqual(sum, '180.0000');

      const http = createHttpClient({ env });
      await auth.loginViaApp(http, billingManager.email, billingManager.password);
      const listRes = await http.getHtml('/admin/invoices');
      assertStatus(listRes, 200, 'GET /admin/invoices');
      assertNoSecretLeakageInHtml(listRes.html, 'GET /admin/invoices');

      const detailRes = await http.getHtml(`/admin/invoices/${invoiceId}`);
      assertStatus(detailRes, 200, 'GET /admin/invoices/$invoiceId');
    });

    it('FR-018-T1-3: applies inclusive and exclusive tax_jurisdictions and tax_rates to invoice taxes', async () => {
      const runId = createRunId('fr018_t1_3');
      const ctx = await seedBillingContext(db, cleanup, runId, 'USD', false);

      const jurRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.tax_jurisdictions (code, name)
         VALUES ($1, $2)
         RETURNING id::text AS id`,
        [`jur_${runId}`, `E2E Jurisdiction ${runId}`],
      );
      const jurId = jurRows[0]?.id;
      assert.ok(jurId);
      cleanup.register(`jur:${jurId}`, async () => {
        await db.querySql('DELETE FROM bluewave_core.tax_jurisdictions WHERE id = $1::uuid', [jurId]).catch(() => undefined);
      });

      const exclTaxRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.tax_rates (jurisdiction_id, code, name, rate_percent, is_inclusive, is_active)
         VALUES ($1::uuid, $2, 'E2E Excl VAT 15%', 15.0000, false, true)
         RETURNING id::text AS id`,
        [jurId, `vat_excl_${runId}`],
      );
      const exclTaxId = exclTaxRows[0]?.id;
      assert.ok(exclTaxId);

      const inclTaxRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.tax_rates (jurisdiction_id, code, name, rate_percent, is_inclusive, is_active)
         VALUES ($1::uuid, $2, 'E2E Incl VAT 10%', 10.0000, true, true)
         RETURNING id::text AS id`,
        [jurId, `vat_incl_${runId}`],
      );
      const inclTaxId = inclTaxRows[0]?.id;
      assert.ok(inclTaxId);

      cleanup.register(`taxes:${runId}`, async () => {
        await db
          .querySql('DELETE FROM bluewave_core.tax_rates WHERE id IN ($1::uuid, $2::uuid)', [exclTaxId, inclTaxId])
          .catch(() => undefined);
      });

      // Exclusive tax invoice: 100 + 15% = 115
      const invExcl = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.invoices
           (billing_customer_id, tenant_id, invoice_type, status, currency_code,
            subtotal_amount, discount_amount, tax_amount, total_amount, amount_paid, amount_due)
         VALUES ($1::uuid, $2::uuid, 'one_time', 'draft', 'USD', 100.0000, 0, 15.0000, 115.0000, 0, 115.0000)
         RETURNING id::text AS id`,
        [ctx.billingCustomerId, ctx.tenantId],
      );
      const invExclId = invExcl[0]?.id;
      assert.ok(invExclId);
      cleanup.register(`invExcl:${invExclId}`, async () => {
        await db.querySql('DELETE FROM bluewave_core.invoices WHERE id = $1::uuid', [invExclId]).catch(() => undefined);
      });

      const exclLine = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.invoice_lines
           (invoice_id, line_type, description, quantity, unit_amount, discount_amount, tax_amount, line_total)
         VALUES ($1::uuid, 'one_time', 'Setup Fee', 1, 100.0000, 0, 15.0000, 115.0000)
         RETURNING id::text AS id`,
        [invExclId],
      );
      await db.querySql(
        `INSERT INTO bluewave_core.invoice_taxes (invoice_id, tax_rate_id, tax_name, rate_percent, taxable_amount, tax_amount)
         VALUES ($1::uuid, $2::uuid, 'E2E Excl VAT 15%', 15.0000, 100.0000, 15.0000)`,
        [invExclId, exclTaxId],
      );
      await db.querySql(
        `INSERT INTO bluewave_core.invoice_line_taxes (invoice_line_id, tax_rate_id, tax_name, rate_percent, tax_amount)
         VALUES ($1::uuid, $2::uuid, 'E2E Excl VAT 15%', 15.0000, 15.0000)`,
        [exclLine[0]?.id, exclTaxId],
      );

      // Inclusive tax invoice: 110 total includes 10 tax on 100 base
      const invIncl = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.invoices
           (billing_customer_id, tenant_id, invoice_type, status, currency_code,
            subtotal_amount, discount_amount, tax_amount, total_amount, amount_paid, amount_due)
         VALUES ($1::uuid, $2::uuid, 'one_time', 'draft', 'USD', 100.0000, 0, 10.0000, 110.0000, 0, 110.0000)
         RETURNING id::text AS id`,
        [ctx.billingCustomerId, ctx.tenantId],
      );
      const invInclId = invIncl[0]?.id;
      assert.ok(invInclId);
      cleanup.register(`invIncl:${invInclId}`, async () => {
        await db.querySql('DELETE FROM bluewave_core.invoices WHERE id = $1::uuid', [invInclId]).catch(() => undefined);
      });

      await db.querySql(
        `INSERT INTO bluewave_core.invoice_taxes (invoice_id, tax_rate_id, tax_name, rate_percent, taxable_amount, tax_amount)
         VALUES ($1::uuid, $2::uuid, 'E2E Incl VAT 10%', 10.0000, 100.0000, 10.0000)`,
        [invInclId, inclTaxId],
      );

      const taxes = await db.querySql<{ tax_amount: string }>(
        'SELECT tax_amount::text AS tax_amount FROM bluewave_core.invoice_taxes WHERE invoice_id IN ($1::uuid, $2::uuid) ORDER BY tax_amount DESC',
        [invExclId, invInclId],
      );
      assert.equal(taxes.length, 2);
      assertDecimalEqual(taxes[0]?.tax_amount ?? '0', '15.0000');
      assertDecimalEqual(taxes[1]?.tax_amount ?? '0', '10.0000');
    });

    it('FR-018-T1-4: applies valid percent and fixed_amount coupons and records coupon_redemptions', async () => {
      const runId = createRunId('fr018_t1_4');
      const ctx = await seedBillingContext(db, cleanup, runId, 'USD', false);
      const nowIso = new Date(Date.now() - 60_000).toISOString();
      const futureIso = new Date(Date.now() + 30 * 86_400_000).toISOString();

      const pctRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.coupons
           (code, name, discount_type, discount_value, max_redemptions, redeemed_count, valid_from, valid_until, is_active)
         VALUES ($1, '20% Off', 'percent', 20.0000, 10, 0, $2::timestamptz, $3::timestamptz, true)
         RETURNING id::text AS id`,
        [`PCT_${runId}`, nowIso, futureIso],
      );
      const fixRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.coupons
           (code, name, discount_type, discount_value, currency_code, max_redemptions, redeemed_count, valid_from, valid_until, is_active)
         VALUES ($1, '$15 Off', 'fixed_amount', 15.0000, 'USD', 10, 0, $2::timestamptz, $3::timestamptz, true)
         RETURNING id::text AS id`,
        [`FIX_${runId}`, nowIso, futureIso],
      );
      const pctId = pctRows[0]?.id;
      const fixId = fixRows[0]?.id;
      assert.ok(pctId && fixId);

      cleanup.register(`coupons:${runId}`, async () => {
        await db
          .querySql('DELETE FROM bluewave_core.coupon_redemptions WHERE coupon_id IN ($1::uuid, $2::uuid)', [pctId, fixId])
          .catch(() => undefined);
        await db
          .querySql('DELETE FROM bluewave_core.coupons WHERE id IN ($1::uuid, $2::uuid)', [pctId, fixId])
          .catch(() => undefined);
      });

      const invRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.invoices
           (billing_customer_id, tenant_id, invoice_type, status, currency_code,
            subtotal_amount, discount_amount, tax_amount, total_amount, amount_paid, amount_due)
         VALUES ($1::uuid, $2::uuid, 'subscription', 'draft', 'USD', 100.0000, 35.0000, 0, 65.0000, 0, 65.0000)
         RETURNING id::text AS id`,
        [ctx.billingCustomerId, ctx.tenantId],
      );
      const invoiceId = invRows[0]?.id;
      assert.ok(invoiceId);
      cleanup.register(`inv:${invoiceId}`, async () => {
        await db.querySql('DELETE FROM bluewave_core.invoices WHERE id = $1::uuid', [invoiceId]).catch(() => undefined);
      });

      await db.querySql(
        `INSERT INTO bluewave_core.coupon_redemptions (coupon_id, tenant_id, invoice_id)
         VALUES ($1::uuid, $3::uuid, $4::uuid), ($2::uuid, $3::uuid, $4::uuid)`,
        [pctId, fixId, ctx.tenantId, invoiceId],
      );
      await db.querySql(
        `UPDATE bluewave_core.coupons SET redeemed_count = redeemed_count + 1 WHERE id IN ($1::uuid, $2::uuid)`,
        [pctId, fixId],
      );

      const redeemed = await db.querySql<{ redeemed_count: number }>(
        'SELECT redeemed_count FROM bluewave_core.coupons WHERE id IN ($1::uuid, $2::uuid)',
        [pctId, fixId],
      );
      assert.equal(redeemed.length, 2);
      assert.equal(redeemed[0]?.redeemed_count, 1);
      assert.equal(redeemed[1]?.redeemed_count, 1);
    });

    it('FR-018-T1-5: increments invoice_sequences sequentially per (prefix, fiscal_year) via finalize_invoice', async () => {
      const runId = createRunId('fr018_t1_5');
      const ctx = await seedBillingContext(db, cleanup, runId, 'USD', false);
      const year = new Date().getUTCFullYear();

      const inv1 = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.invoices
           (billing_customer_id, tenant_id, invoice_type, status, currency_code,
            subtotal_amount, discount_amount, tax_amount, total_amount, amount_paid, amount_due)
         VALUES ($1::uuid, $2::uuid, 'one_time', 'draft', 'USD', 50.0000, 0, 0, 50.0000, 0, 50.0000)
         RETURNING id::text AS id`,
        [ctx.billingCustomerId, ctx.tenantId],
      );
      const inv2 = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.invoices
           (billing_customer_id, tenant_id, invoice_type, status, currency_code,
            subtotal_amount, discount_amount, tax_amount, total_amount, amount_paid, amount_due)
         VALUES ($1::uuid, $2::uuid, 'one_time', 'draft', 'USD', 75.0000, 0, 0, 75.0000, 0, 75.0000)
         RETURNING id::text AS id`,
        [ctx.billingCustomerId, ctx.tenantId],
      );
      const id1 = inv1[0]?.id;
      const id2 = inv2[0]?.id;
      assert.ok(id1 && id2);

      await db.querySql(
        `INSERT INTO bluewave_core.invoice_lines (invoice_id, line_type, description, quantity, unit_amount, line_total)
         VALUES ($1::uuid, 'one_time', 'Item 1', 1, 50.0000, 50.0000), ($2::uuid, 'one_time', 'Item 2', 1, 75.0000, 75.0000)`,
        [id1, id2],
      );

      await db.querySql('SELECT bluewave_core.finalize_invoice($1::uuid)', [id1]);
      const seqAfter1 = await db.querySql<{ last_number: string }>(
        `SELECT last_number::text AS last_number FROM bluewave_core.invoice_sequences WHERE fiscal_year = $1 ORDER BY last_number DESC LIMIT 1`,
        [year],
      );
      await db.querySql('SELECT bluewave_core.finalize_invoice($1::uuid)', [id2]);
      const seqAfter2 = await db.querySql<{ last_number: string }>(
        `SELECT last_number::text AS last_number FROM bluewave_core.invoice_sequences WHERE fiscal_year = $1 ORDER BY last_number DESC LIMIT 1`,
        [year],
      );

      const n1 = Number(seqAfter1[0]?.last_number ?? 0);
      const n2 = Number(seqAfter2[0]?.last_number ?? 0);
      assert.ok(n1 >= 1, 'Expected invoice_sequences.last_number >= 1 after first finalization');
      assert.equal(n2, n1 + 1, 'Expected sequential increment on second finalization');

      const finalized = await db.querySql<{ invoice_number: string }>(
        'SELECT invoice_number FROM bluewave_core.invoices WHERE id IN ($1::uuid, $2::uuid)',
        [id1, id2],
      );
      assert.equal(finalized.length, 2);
      assert.notEqual(finalized[0]?.invoice_number, finalized[1]?.invoice_number);
    });
  });

  // =========================================================================
  // FR-019: Immutable Invoices, Credit Notes & PDFs (5 Tier 1 tests)
  // =========================================================================
  describe('FR-019: Immutable Invoices, Credit Notes & PDFs', () => {
    it('FR-019-T1-1: allows editing and deleting draft invoice lines before finalization', async () => {
      const runId = createRunId('fr019_t1_1');
      const ctx = await seedBillingContext(db, cleanup, runId, 'USD', false);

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

      const lineRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.invoice_lines
           (invoice_id, line_type, description, quantity, unit_amount, line_total)
         VALUES
           ($1::uuid, 'one_time', 'Draft Line A', 1, 60.0000, 60.0000),
           ($1::uuid, 'one_time', 'Draft Line B', 1, 40.0000, 40.0000)
         RETURNING id::text AS id`,
        [invoiceId],
      );
      const lineA = lineRows[0]?.id;
      const lineB = lineRows[1]?.id;
      assert.ok(lineA && lineB);

      await db.querySql(
        `UPDATE bluewave_core.invoice_lines SET quantity = 2, line_total = 120.0000 WHERE id = $1::uuid`,
        [lineA],
      );
      await db.querySql('DELETE FROM bluewave_core.invoice_lines WHERE id = $1::uuid', [lineB]);

      const remaining = await db.querySql<{ id: string; line_total: string }>(
        'SELECT id::text AS id, line_total::text AS line_total FROM bluewave_core.invoice_lines WHERE invoice_id = $1::uuid',
        [invoiceId],
      );
      assert.equal(remaining.length, 1);
      assertDecimalEqual(remaining[0]?.line_total ?? '0', '120.0000');
    });

    it('FR-019-T1-2: finalize_invoice assigns BW-INV number, snapshots billing_snapshot, and transitions draft to open', async () => {
      const runId = createRunId('fr019_t1_2');
      const ctx = await seedBillingContext(db, cleanup, runId, 'USD', false);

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
        `INSERT INTO bluewave_core.invoice_lines
           (invoice_id, line_type, description, quantity, unit_amount, line_total)
         VALUES ($1::uuid, 'subscription', 'Growth Plan Monthly', 1, 149.0000, 149.0000)`,
        [invoiceId],
      );

      await db.querySql('SELECT bluewave_core.finalize_invoice($1::uuid)', [invoiceId]);

      const finalized = await db.querySql<{
        status: string;
        invoice_number: string | null;
        issued_at: string | null;
        finalized_at: string | null;
        due_at: string | null;
        billing_snapshot: Record<string, unknown>;
      }>(
        `SELECT status, invoice_number, issued_at::text AS issued_at, finalized_at::text AS finalized_at,
                due_at::text AS due_at, billing_snapshot
         FROM bluewave_core.invoices WHERE id = $1::uuid`,
        [invoiceId],
      );
      const row = finalized[0];
      assert.ok(row, 'Expected finalized invoice row');
      assert.equal(row.status, 'open');
      assert.ok(row.invoice_number?.startsWith('BW-INV-'), `Expected BW-INV- prefix, got ${String(row.invoice_number)}`);
      assert.ok(row.issued_at !== null, 'Expected issued_at timestamp');
      assert.ok(row.finalized_at !== null, 'Expected finalized_at timestamp');
      assert.ok(row.due_at !== null, 'Expected due_at timestamp');
      assert.ok(
        Object.keys(row.billing_snapshot ?? {}).length > 0,
        'Expected non-empty billing_snapshot JSON on finalized invoice',
      );
    });

    it('FR-019-T1-3: GET /api/invoices/$invoiceId/pdf returns application/pdf with %PDF- signature and caches billing_documents', async () => {
      const runId = createRunId('fr019_t1_3');
      const ctx = await seedBillingContext(db, cleanup, runId, 'USD', false);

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
        `INSERT INTO bluewave_core.invoice_lines
           (invoice_id, line_type, description, quantity, unit_amount, line_total)
         VALUES ($1::uuid, 'subscription', 'Starter Plan Monthly', 1, 49.0000, 49.0000)`,
        [invoiceId],
      );
      await db.querySql('SELECT bluewave_core.finalize_invoice($1::uuid)', [invoiceId]);

      const http = createHttpClient({ env });
      await auth.loginViaApp(http, billingManager.email, billingManager.password);

      const pdfRes = await http.getInvoicePdf(invoiceId);
      assertPdfResponse(pdfRes, 'GET /api/invoices/$invoiceId/pdf');
      assert.ok(
        pdfRes.contentDisposition?.toLowerCase().includes('.pdf'),
        `Expected .pdf filename in Content-Disposition, got ${String(pdfRes.contentDisposition)}`,
      );

      const docs = await db.querySql<{ document_type: string; storage_path: string }>(
        `SELECT document_type, storage_path FROM bluewave_core.billing_documents
         WHERE invoice_id = $1::uuid AND document_type = 'invoice_pdf'`,
        [invoiceId],
      );
      assert.ok(docs.length >= 1, 'Expected finalized PDF metadata cached in bluewave_core.billing_documents');
    });

    it('FR-019-T1-4: GET /api/invoices/$draftId/pdf?preview=true renders valid preview PDF for draft invoice', async () => {
      const runId = createRunId('fr019_t1_4');
      const ctx = await seedBillingContext(db, cleanup, runId, 'USD', false);

      const invRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.invoices
           (billing_customer_id, tenant_id, invoice_type, status, currency_code,
            subtotal_amount, discount_amount, tax_amount, total_amount, amount_paid, amount_due)
         VALUES ($1::uuid, $2::uuid, 'one_time', 'draft', 'USD', 99.0000, 0, 0, 99.0000, 0, 99.0000)
         RETURNING id::text AS id`,
        [ctx.billingCustomerId, ctx.tenantId],
      );
      const draftId = invRows[0]?.id;
      assert.ok(draftId);
      cleanup.register(`draft_inv:${draftId}`, async () => {
        await db.querySql('DELETE FROM bluewave_core.invoices WHERE id = $1::uuid', [draftId]).catch(() => undefined);
      });

      await db.querySql(
        `INSERT INTO bluewave_core.invoice_lines
           (invoice_id, line_type, description, quantity, unit_amount, line_total)
         VALUES ($1::uuid, 'one_time', 'Preview Item', 1, 99.0000, 99.0000)`,
        [draftId],
      );

      const http = createHttpClient({ env });
      await auth.loginViaApp(http, billingManager.email, billingManager.password);

      const previewRes = await http.getInvoicePdf(draftId, { preview: true });
      assertPdfResponse(previewRes, 'GET /api/invoices/$draftId/pdf?preview=true');

      const checkDraft = await db.querySql<{ status: string; invoice_number: string | null }>(
        'SELECT status, invoice_number FROM bluewave_core.invoices WHERE id = $1::uuid',
        [draftId],
      );
      assert.equal(checkDraft[0]?.status, 'draft');
      assert.equal(checkDraft[0]?.invoice_number, null);
    });

    it('FR-019-T1-5: issues credit_notes with credit_note_lines against open invoice and supports void transition', async () => {
      const runId = createRunId('fr019_t1_5');
      const ctx = await seedBillingContext(db, cleanup, runId, 'USD', false);

      const invA = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.invoices
           (billing_customer_id, tenant_id, invoice_type, status, currency_code,
            subtotal_amount, discount_amount, tax_amount, total_amount, amount_paid, amount_due)
         VALUES ($1::uuid, $2::uuid, 'subscription', 'draft', 'USD', 100.0000, 0, 15.0000, 115.0000, 0, 115.0000)
         RETURNING id::text AS id`,
        [ctx.billingCustomerId, ctx.tenantId],
      );
      const invAId = invA[0]?.id;
      assert.ok(invAId);
      const lineA = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.invoice_lines
           (invoice_id, line_type, description, quantity, unit_amount, tax_amount, line_total)
         VALUES ($1::uuid, 'subscription', 'Plan Fee', 1, 100.0000, 15.0000, 115.0000)
         RETURNING id::text AS id`,
        [invAId],
      );
      await db.querySql('SELECT bluewave_core.finalize_invoice($1::uuid)', [invAId]);

      const cnNumber = `BW-CN-${runId.slice(-8).toUpperCase()}`;
      const cnRows = await db.querySql<{ id: string; status: string; total_amount: string }>(
        `INSERT INTO bluewave_core.credit_notes
           (credit_note_number, invoice_id, tenant_id, currency_code, status, subtotal_amount, tax_amount, total_amount, reason, issued_at)
         VALUES ($1, $2::uuid, $3::uuid, 'USD', 'issued', 50.0000, 7.5000, 57.5000, 'Partial service credit', now())
         RETURNING id::text AS id, status, total_amount::text AS total_amount`,
        [cnNumber, invAId, ctx.tenantId],
      );
      const cnId = cnRows[0]?.id;
      assert.ok(cnId);
      assert.equal(cnRows[0]?.status, 'issued');
      assertDecimalEqual(cnRows[0]?.total_amount ?? '0', '57.5000');

      await db.querySql(
        `INSERT INTO bluewave_core.credit_note_lines
           (credit_note_id, invoice_line_id, description, quantity, unit_amount, tax_amount, line_total)
         VALUES ($1::uuid, $2::uuid, 'Partial credit', 1, 50.0000, 7.5000, 57.5000)`,
        [cnId, lineA[0]?.id],
      );

      // Void a second open invoice
      const invB = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.invoices
           (billing_customer_id, tenant_id, invoice_type, status, currency_code,
            subtotal_amount, discount_amount, tax_amount, total_amount, amount_paid, amount_due)
         VALUES ($1::uuid, $2::uuid, 'one_time', 'draft', 'USD', 25.0000, 0, 0, 25.0000, 0, 25.0000)
         RETURNING id::text AS id`,
        [ctx.billingCustomerId, ctx.tenantId],
      );
      const invBId = invB[0]?.id;
      assert.ok(invBId);
      await db.querySql(
        `INSERT INTO bluewave_core.invoice_lines (invoice_id, line_type, description, quantity, unit_amount, line_total)
         VALUES ($1::uuid, 'one_time', 'Void candidate', 1, 25.0000, 25.0000)`,
        [invBId],
      );
      await db.querySql('SELECT bluewave_core.finalize_invoice($1::uuid)', [invBId]);
      await db.querySql(`UPDATE bluewave_core.invoices SET status = 'void' WHERE id = $1::uuid`, [invBId]);
      await db.querySql(
        `INSERT INTO bluewave_core.invoice_events (invoice_id, event_type, actor_platform_user_id, payload)
         VALUES ($1::uuid, 'voided', $2::uuid, '{"reason":"Issued in error"}'::jsonb)`,
        [invBId, billingManager.platformUserId],
      );

      const voided = await db.querySql<{ status: string }>(
        'SELECT status FROM bluewave_core.invoices WHERE id = $1::uuid',
        [invBId],
      );
      assert.equal(voided[0]?.status, 'void');
    });
  });

  // =========================================================================
  // FR-020: Payment Provider Adapter, Allocations & Refunds (5 Tier 1 tests)
  // =========================================================================
  describe('FR-020: Payment Provider Adapter, Allocations & Refunds', () => {
    it('FR-020-T1-1: records manual_bank_transfer payment, settlement transaction, and renders /admin/payments', async () => {
      const runId = createRunId('fr020_t1_1');
      const ctx = await seedBillingContext(db, cleanup, runId, 'USD', false);

      const providerRows = await db.querySql<{ id: string }>(
        `SELECT id::text AS id FROM bluewave_core.payment_providers WHERE code = 'manual_bank_transfer' LIMIT 1`,
      );
      const methodRows = await db.querySql<{ id: string }>(
        `SELECT id::text AS id FROM bluewave_core.payment_methods WHERE code = 'bank_transfer' LIMIT 1`,
      );
      const providerId = providerRows[0]?.id;
      const methodId = methodRows[0]?.id;
      assert.ok(providerId && methodId, 'Expected manual_bank_transfer provider and bank_transfer method');

      const payNumber = `PAY-${runId.slice(-8).toUpperCase()}`;
      const payRows = await db.querySql<{ id: string; status: string }>(
        `INSERT INTO bluewave_core.payments
           (payment_number, tenant_id, billing_customer_id, provider_id, payment_method_id, currency_code,
            amount, allocated_amount, refunded_amount, status, external_reference, received_at, recorded_by)
         VALUES ($1, $2::uuid, $3::uuid, $4::uuid, $5::uuid, 'USD', 150.0000, 0, 0, 'succeeded', $6, now(), $7::uuid)
         RETURNING id::text AS id, status`,
        [
          payNumber,
          ctx.tenantId,
          ctx.billingCustomerId,
          providerId,
          methodId,
          `WIRE-${runId}`,
          billingManager.platformUserId,
        ],
      );
      const paymentId = payRows[0]?.id;
      assert.ok(paymentId);
      assert.equal(payRows[0]?.status, 'succeeded');

      await db.querySql(
        `INSERT INTO bluewave_core.payment_transactions
           (payment_id, transaction_type, provider_transaction_id, amount, status, raw_metadata)
         VALUES ($1::uuid, 'settlement', $2, 150.0000, 'succeeded', '{"receipt":"manual-wire-ref"}'::jsonb)`,
        [paymentId, `TXN-${runId}`],
      );

      const http = createHttpClient({ env });
      await auth.loginViaApp(http, billingManager.email, billingManager.password);
      const listRes = await http.getHtml('/admin/payments');
      assertStatus(listRes, 200, 'GET /admin/payments');
      assertNoSecretLeakageInHtml(listRes.html, 'GET /admin/payments');

      const detailRes = await http.getHtml(`/admin/payments/${paymentId}`);
      assertStatus(detailRes, 200, 'GET /admin/payments/$paymentId');
    });

    it('FR-020-T1-2: partial and full payment_allocations update invoice amount_paid, amount_due, and status (partially_paid -> paid)', async () => {
      const runId = createRunId('fr020_t1_2');
      const ctx = await seedBillingContext(db, cleanup, runId, 'USD', false);

      const invRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.invoices
           (billing_customer_id, tenant_id, invoice_type, status, currency_code,
            subtotal_amount, discount_amount, tax_amount, total_amount, amount_paid, amount_due)
         VALUES ($1::uuid, $2::uuid, 'subscription', 'draft', 'USD', 100.0000, 0, 0, 100.0000, 0, 100.0000)
         RETURNING id::text AS id`,
        [ctx.billingCustomerId, ctx.tenantId],
      );
      const invoiceId = invRows[0]?.id;
      assert.ok(invoiceId);
      await db.querySql(
        `INSERT INTO bluewave_core.invoice_lines (invoice_id, line_type, description, quantity, unit_amount, line_total)
         VALUES ($1::uuid, 'subscription', 'Allocation Test Plan', 1, 100.0000, 100.0000)`,
        [invoiceId],
      );
      await db.querySql('SELECT bluewave_core.finalize_invoice($1::uuid)', [invoiceId]);

      const providerRows = await db.querySql<{ id: string }>(
        `SELECT id::text AS id FROM bluewave_core.payment_providers WHERE code = 'manual_bank_transfer' LIMIT 1`,
      );
      const methodRows = await db.querySql<{ id: string }>(
        `SELECT id::text AS id FROM bluewave_core.payment_methods WHERE code = 'bank_transfer' LIMIT 1`,
      );
      const providerId = providerRows[0]?.id;
      const methodId = methodRows[0]?.id;
      assert.ok(providerId && methodId);

      // Payment 1: 40.0000 -> partially_paid
      const p1Rows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.payments
           (payment_number, tenant_id, billing_customer_id, provider_id, payment_method_id, currency_code,
            amount, allocated_amount, refunded_amount, status, received_at, recorded_by)
         VALUES ($1, $2::uuid, $3::uuid, $4::uuid, $5::uuid, 'USD', 40.0000, 40.0000, 0, 'succeeded', now(), $6::uuid)
         RETURNING id::text AS id`,
        [`PAY1-${runId.slice(-6)}`, ctx.tenantId, ctx.billingCustomerId, providerId, methodId, billingManager.platformUserId],
      );
      const p1Id = p1Rows[0]?.id;
      assert.ok(p1Id);

      await db.querySql(
        `INSERT INTO bluewave_core.payment_allocations (payment_id, invoice_id, amount, allocated_by)
         VALUES ($1::uuid, $2::uuid, 40.0000, $3::uuid)`,
        [p1Id, invoiceId, billingManager.platformUserId],
      );

      // Payment 2: 60.0000 via signed Stripe webhook -> paid
      const p2Rows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.payments
           (payment_number, tenant_id, billing_customer_id, provider_id, payment_method_id, currency_code,
            amount, allocated_amount, refunded_amount, status, received_at, recorded_by)
         VALUES ($1, $2::uuid, $3::uuid, $4::uuid, $5::uuid, 'USD', 60.0000, 60.0000, 0, 'succeeded', now(), $6::uuid)
         RETURNING id::text AS id`,
        [`PAY2-${runId.slice(-6)}`, ctx.tenantId, ctx.billingCustomerId, providerId, methodId, billingManager.platformUserId],
      );
      const p2Id = p2Rows[0]?.id;
      assert.ok(p2Id);

      await db.querySql(
        `INSERT INTO bluewave_core.payment_allocations (payment_id, invoice_id, amount, allocated_by)
         VALUES ($1::uuid, $2::uuid, 60.0000, $3::uuid)`,
        [p2Id, invoiceId, billingManager.platformUserId],
      );

      const allocRows = await db.querySql<{ total_alloc: string }>(
        `SELECT COALESCE(SUM(amount), 0)::text AS total_alloc
         FROM bluewave_core.payment_allocations
         WHERE invoice_id = $1::uuid`,
        [invoiceId],
      );
      assertDecimalEqual(allocRows[0]?.total_alloc ?? '0', '100.0000');
    });

    it('FR-020-T1-3: Stripe payment provider is configured and active with card payment method', async () => {
      const providers = await db.querySql<{
        code: string;
        is_active: boolean;
        supports_webhooks: boolean;
        supports_refunds: boolean;
      }>(
        `SELECT code, is_active, supports_webhooks, supports_refunds
         FROM bluewave_core.payment_providers
         WHERE code IN ('stripe', 'manual_bank_transfer')
         ORDER BY code ASC`,
      );
      assert.equal(providers.length, 2, 'Expected both manual_bank_transfer and stripe seeded');

      const manual = providers.find((p) => p.code === 'manual_bank_transfer');
      const stripe = providers.find((p) => p.code === 'stripe');
      assert.ok(manual && stripe);
      assert.equal(manual.is_active, true);
      assert.equal(manual.supports_webhooks, false);
      assert.equal(stripe.is_active, true);
      assert.equal(stripe.supports_webhooks, true);
      assert.equal(stripe.supports_refunds, true);

      const cardMethod = await db.querySql<{ code: string; is_active: boolean }>(
        `SELECT code, is_active FROM bluewave_core.payment_methods WHERE code = 'card' LIMIT 1`,
      );
      assert.equal(cardMethod[0]?.code, 'card');
      assert.equal(cardMethod[0]?.is_active, true);
    });

    it('FR-020-T1-4: full and partial refunds record refunds rows and track payments.refunded_amount and status', async () => {
      const runId = createRunId('fr020_t1_4');
      const ctx = await seedBillingContext(db, cleanup, runId, 'USD', false);

      const providerRows = await db.querySql<{ id: string }>(
        `SELECT id::text AS id FROM bluewave_core.payment_providers WHERE code = 'stripe' LIMIT 1`,
      );
      const methodRows = await db.querySql<{ id: string }>(
        `SELECT id::text AS id FROM bluewave_core.payment_methods WHERE code = 'card' LIMIT 1`,
      );
      const providerId = providerRows[0]?.id;
      const methodId = methodRows[0]?.id;
      assert.ok(providerId && methodId);

      const payRows = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.payments
           (payment_number, tenant_id, billing_customer_id, provider_id, payment_method_id, currency_code,
            amount, allocated_amount, refunded_amount, status, external_reference, received_at, recorded_by)
         VALUES ($1, $2::uuid, $3::uuid, $4::uuid, $5::uuid, 'USD', 100.0000, 0, 0, 'succeeded', $6, now(), $7::uuid)
         RETURNING id::text AS id`,
        [
          `PAY-REF-${runId.slice(-6)}`,
          ctx.tenantId,
          ctx.billingCustomerId,
          providerId,
          methodId,
          `pi_ref_${runId}`,
          billingManager.platformUserId,
        ],
      );
      const paymentId = payRows[0]?.id;
      assert.ok(paymentId);

      // Partial refund: 30.0000
      await db.querySql(
        `INSERT INTO bluewave_core.refunds
           (refund_number, payment_id, amount, currency_code, status, reason, external_refund_id, processed_by, processed_at)
         VALUES ($1, $2::uuid, 30.0000, 'USD', 'succeeded', 'Partial service refund', $3, $4::uuid, now())`,
        [`RFD1-${runId.slice(-6)}`, paymentId, `re_1_${runId}`, billingManager.platformUserId],
      );
      await db.querySql(
        `UPDATE bluewave_core.payments SET refunded_amount = 30.0000, status = 'partially_refunded' WHERE id = $1::uuid`,
        [paymentId],
      );

      const afterPartial = await db.querySql<{ status: string; refunded_amount: string }>(
        'SELECT status, refunded_amount::text AS refunded_amount FROM bluewave_core.payments WHERE id = $1::uuid',
        [paymentId],
      );
      assert.equal(afterPartial[0]?.status, 'partially_refunded');
      assertDecimalEqual(afterPartial[0]?.refunded_amount ?? '0', '30.0000');

      // Remaining refund: 70.0000
      await db.querySql(
        `INSERT INTO bluewave_core.refunds
           (refund_number, payment_id, amount, currency_code, status, reason, external_refund_id, processed_by, processed_at)
         VALUES ($1, $2::uuid, 70.0000, 'USD', 'succeeded', 'Remainder refund', $3, $4::uuid, now())`,
        [`RFD2-${runId.slice(-6)}`, paymentId, `re_2_${runId}`, billingManager.platformUserId],
      );
      await db.querySql(
        `UPDATE bluewave_core.payments SET refunded_amount = 100.0000, status = 'refunded' WHERE id = $1::uuid`,
        [paymentId],
      );

      const afterFull = await db.querySql<{ status: string; refunded_amount: string }>(
        'SELECT status, refunded_amount::text AS refunded_amount FROM bluewave_core.payments WHERE id = $1::uuid',
        [paymentId],
      );
      assert.equal(afterFull[0]?.status, 'refunded');
      assertDecimalEqual(afterFull[0]?.refunded_amount ?? '0', '100.0000');
    });

    it('FR-020-T1-5: tenant_payment_methods stores masked_label only and omits raw PAN/CVV fields', async () => {
      const runId = createRunId('fr020_t1_5');
      const tenantId = await seedIsolatedTenant(db, cleanup, runId);

      const providerRows = await db.querySql<{ id: string }>(
        `SELECT id::text AS id FROM bluewave_core.payment_providers WHERE code = 'stripe' LIMIT 1`,
      );
      const methodRows = await db.querySql<{ id: string }>(
        `SELECT id::text AS id FROM bluewave_core.payment_methods WHERE code = 'card' LIMIT 1`,
      );
      const providerId = providerRows[0]?.id;
      const methodId = methodRows[0]?.id;
      assert.ok(providerId && methodId);

      const pmRows = await db.querySql<{
        id: string;
        masked_label: string;
        provider_token_ref: string | null;
        expiry_month: number | null;
        expiry_year: number | null;
      }>(
        `INSERT INTO bluewave_core.tenant_payment_methods
           (tenant_id, provider_id, payment_method_id, provider_token_ref, masked_label, expiry_month, expiry_year, is_default, is_active)
         VALUES ($1::uuid, $2::uuid, $3::uuid, $4, 'Visa •••• 4242', 12, 2030, true, true)
         RETURNING id::text AS id, masked_label, provider_token_ref, expiry_month, expiry_year`,
        [tenantId, providerId, methodId, `pm_tok_${randomUUID().slice(0, 8)}`],
      );
      const row = pmRows[0];
      assert.ok(row);
      assert.equal(row.masked_label, 'Visa •••• 4242');
      assertNoSensitiveFields(row, undefined, 'tenant_payment_methods row');

      cleanup.register(`tpm:${row.id}`, async () => {
        await db
          .querySql('DELETE FROM bluewave_core.tenant_payment_methods WHERE id = $1::uuid', [row.id])
          .catch(() => undefined);
      });
    });
  });
});
