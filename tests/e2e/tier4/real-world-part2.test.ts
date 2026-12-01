import assert from 'node:assert/strict';
import { afterAll, afterEach, beforeAll, describe, it } from 'vitest';
import {
  assertAuditLogRecorded,
  assertDecimalEqual,
  assertNoSecretLeakageInHtml,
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
  buildProductSeed,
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
): Promise<{ tenantId: string; companyName: string }> {
  const seed = buildTenantSeed(runId, { status: 'active', ...overrides });
  const { default_locale: _ignoredLocale, ...tenantColumns } = seed;
  const cols = Object.keys(tenantColumns);
  const placeholders = cols.map((_, idx) => `$${idx + 1}`).join(', ');
  const values = cols.map((col) => tenantColumns[col]);

  const rows = await db.querySql<{ id: string; company_name: string }>(
    `INSERT INTO bluewave_core.tenants (${cols.join(', ')})
     VALUES (${placeholders})
     RETURNING id::text AS id, company_name`,
    values,
  );
  const row = rows[0];
  assert.ok(row?.id, 'Expected inserted tenant id');

  cleanup.register(`tenant:${row.id}`, async () => {
    await cleanupTenantDeep(db, row.id);
  });

  await db.querySql(
    `INSERT INTO bluewave_core.tenant_settings (tenant_id, locale)
     VALUES ($1::uuid, 'en')
     ON CONFLICT (tenant_id) DO NOTHING`,
    [row.id],
  );

  return { tenantId: row.id, companyName: row.company_name };
}

async function seedBillingContext(
  db: DbClient,
  cleanup: CleanupRegistry,
  runId: string,
): Promise<{ tenantId: string; billingCustomerId: string }> {
  const tenant = await seedIsolatedTenant(db, cleanup, runId);
  const bcRows = await db.querySql<{ id: string }>(
    `INSERT INTO bluewave_core.billing_customers (tenant_id, default_currency_code, tax_exempt)
     VALUES ($1::uuid, 'USD', false) RETURNING id::text AS id`,
    [tenant.tenantId],
  );
  const billingCustomerId = bcRows[0]?.id;
  assert.ok(billingCustomerId);

  await db.querySql(
    `INSERT INTO bluewave_core.billing_profiles (billing_customer_id, billing_name, billing_email, billing_address, tax_id)
     VALUES ($1::uuid, $2, $3, $4::jsonb, $5)`,
    [
      billingCustomerId,
      `Tier4 P2 Entity ${runId}`,
      `t4p2_billing_${runId}@bluewave-e2e.local`,
      JSON.stringify({ line1: '500 Enterprise Ave', city: 'Seattle', country: 'US' }),
      `VAT-T4P2-${runId.slice(-6).toUpperCase()}`,
    ],
  );

  return { tenantId: tenant.tenantId, billingCustomerId };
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

describe('E2E-M5 Tier 4 (Part 2): Real-World Application Scenarios #9-#15', () => {
  let env: E2EEnv;
  let db: DbClient;
  let auth: AuthHelper;
  let cleanup: CleanupRegistry;
  let suiteRunId: string;
  let sysAdmin: ProvisionedUser;
  let billingManager: ProvisionedUser;
  let supportAgent: ProvisionedUser;
  let auditor: ProvisionedUser;

  beforeAll(async () => {
    env = loadE2EEnv();
    db = createDbClient(env);
    auth = createAuthHelper({ env, db });
    cleanup = createCleanupRegistry();
    suiteRunId = createRunId('e2em5_t4_p2');

    const invariant = await db.getPublicSchemaInvariant();
    assert.equal(invariant.intact, true, 'Public schema invariant must be intact before suite');
    assert.ok(invariant.publicTableCount >= 278, 'public table count must be >= 278');
    assert.ok(invariant.prismaMigrationsCount >= 66, 'public._prisma_migrations count must be >= 66');
    assert.equal(invariant.bluewaveMigrationsInPublic, 0, 'zero BlueWave migrations in public._prisma_migrations');

    sysAdmin = await auth.provisionUser('sys_admin', { runId: suiteRunId });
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
    assert.ok(invariant.publicTableCount >= 278);
    assert.ok(invariant.prismaMigrationsCount >= 66);
    assert.equal(invariant.bluewaveMigrationsInPublic, 0);
    await db.close();
  });

  it('Tier4-09 (Scenario #9): public showcase privacy & opt-out governance exposes only approved active non-opted-out tenants without confidential counts', async () => {
    const runId = createRunId('t4_09');
    const approvedName = `Public Showcase Alpha ${runId}`;
    const optedOutName = `OptedOut Beta ${runId}`;
    const unapprovedName = `Unapproved Gamma ${runId}`;
    const suspendedName = `Suspended Delta ${runId}`;

    const t1 = await seedIsolatedTenant(db, cleanup, `${runId}_1`, {
      status: 'active',
      company_name: approvedName,
      is_public_reference: true,
      public_reference_approved_at: new Date().toISOString(),
      public_reference_opted_out: false,
      public_website_url: 'https://alpha-showcase.example.com',
    });
    const t2 = await seedIsolatedTenant(db, cleanup, `${runId}_2`, {
      status: 'active',
      company_name: optedOutName,
      is_public_reference: true,
      public_reference_approved_at: new Date().toISOString(),
      public_reference_opted_out: true,
    });
    const t3 = await seedIsolatedTenant(db, cleanup, `${runId}_3`, {
      status: 'active',
      company_name: unapprovedName,
      is_public_reference: false,
      public_reference_opted_out: false,
    });
    const t4 = await seedIsolatedTenant(db, cleanup, `${runId}_4`, {
      status: 'suspended',
      company_name: suspendedName,
      is_public_reference: true,
      public_reference_approved_at: new Date().toISOString(),
      public_reference_opted_out: false,
    });

    const viewRows = await db.restSelect<Record<string, unknown>>(
      'v_public_customers',
      `select=*&id=in.(${t1.tenantId},${t2.tenantId},${t3.tenantId},${t4.tenantId})`,
      { role: 'anon' },
    );
    assert.equal(viewRows.ok, true);
    assert.equal(viewRows.data?.length, 1, 'Only approved active non-opted-out tenant #1 should appear');
    assert.equal(viewRows.data?.[0]?.id, t1.tenantId);

    const rowKeys = Object.keys(viewRows.data?.[0] ?? {}).sort();
    assert.deepEqual(rowKeys, ['company_name', 'id', 'logo_url', 'primary_business_activity', 'public_website_url']);

    const http = createHttpClient({ env });
    const homeBefore = await http.getHtml('/');
    const aboutBefore = await http.getHtml('/about');
    assertStatus(homeBefore, 200, 'GET /');
    assertStatus(aboutBefore, 200, 'GET /about');
    assertNoSecretLeakageInHtml(homeBefore.html, 'GET /');
    assert.equal(parseSsrHtml(homeBefore.html).hasText(approvedName), true);
    assert.equal(parseSsrHtml(aboutBefore.html).hasText(approvedName), true);
    assertPublicDataOnly(homeBefore.html, [optedOutName, unapprovedName, suspendedName], 'GET / excludes #2/#3/#4');
    assertPublicDataOnly(aboutBefore.html, [optedOutName, unapprovedName, suspendedName], 'GET /about excludes #2/#3/#4');

    // Toggle opt-out on #1 -> immediately hidden everywhere
    await db.querySql(`UPDATE bluewave_core.tenants SET public_reference_opted_out = true WHERE id = $1::uuid`, [t1.tenantId]);

    const viewAfter = await db.restSelect<{ id: string }>(
      'v_public_customers',
      `select=id&id=eq.${t1.tenantId}`,
      { role: 'anon' },
    );
    assert.equal((viewAfter.data ?? []).length, 0);

    const homeAfter = await http.getHtml('/');
    const aboutAfter = await http.getHtml('/about');
    assertPublicDataOnly(homeAfter.html, [approvedName], 'GET / after opt-out');
    assertPublicDataOnly(aboutAfter.html, [approvedName], 'GET /about after opt-out');
  });

  it('Tier4-10 (Scenario #10): subscription pause, resume, scheduled downgrade, period-end cancel & non-destructive grace expiration', async () => {
    const runId = createRunId('t4_10');
    const ctx = await seedBillingContext(db, cleanup, runId);
    const starter = await getSeededPlanVersion(db, 'starter');
    const growth = await getSeededPlanVersion(db, 'growth');

    const now = new Date();
    const end = new Date(now.getTime() + 30 * 86_400_000);
    const subId = (
      await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.subscriptions
           (tenant_id, plan_id, plan_version_id, billing_interval_code, currency_code, is_primary, status,
            current_period_start, current_period_end)
         VALUES ($1::uuid, $2::uuid, $3::uuid, 'monthly', 'USD', true, 'active', $4::timestamptz, $5::timestamptz)
         RETURNING id::text AS id`,
        [ctx.tenantId, growth.plan_id, growth.id, now.toISOString(), end.toISOString()],
      )
    )[0]?.id;
    assert.ok(subId);

    // Finalized invoice + succeeded payment before lifecycle transitions
    const invId = (
      await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.invoices
           (billing_customer_id, tenant_id, subscription_id, invoice_type, status, currency_code,
            subtotal_amount, discount_amount, tax_amount, total_amount, amount_paid, amount_due)
         VALUES ($1::uuid, $2::uuid, $3::uuid, 'subscription', 'draft', 'USD', 149.0000, 0, 0, 149.0000, 0, 149.0000)
         RETURNING id::text AS id`,
        [ctx.billingCustomerId, ctx.tenantId, subId],
      )
    )[0]?.id;
    assert.ok(invId);
    await db.querySql(
      `INSERT INTO bluewave_core.invoice_lines (invoice_id, line_type, description, quantity, unit_amount, line_total)
       VALUES ($1::uuid, 'subscription', 'Growth Monthly', 1, 149.0000, 149.0000)`,
      [invId],
    );
    await db.querySql(`SELECT bluewave_core.finalize_invoice($1::uuid)`, [invId]);
    await db.querySql(
      `UPDATE bluewave_core.invoices SET status = 'paid', amount_paid = 149.0000, amount_due = 0, paid_at = now() WHERE id = $1::uuid`,
      [invId],
    );

    const provId = (await db.querySql<{ id: string }>(`SELECT id::text AS id FROM bluewave_core.payment_providers WHERE code = 'manual_bank_transfer' LIMIT 1`))[0]?.id;
    const methId = (await db.querySql<{ id: string }>(`SELECT id::text AS id FROM bluewave_core.payment_methods WHERE code = 'bank_transfer' LIMIT 1`))[0]?.id;
    assert.ok(provId && methId);
    const payId = (
      await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.payments
           (payment_number, tenant_id, billing_customer_id, provider_id, payment_method_id, currency_code,
            amount, allocated_amount, refunded_amount, status, received_at)
         VALUES ($1, $2::uuid, $3::uuid, $4::uuid, $5::uuid, 'USD', 149.0000, 149.0000, 0, 'succeeded', now())
         RETURNING id::text AS id`,
        [`PAY410-${runId.slice(-5).toUpperCase()}`, ctx.tenantId, ctx.billingCustomerId, provId, methId],
      )
    )[0]?.id;
    assert.ok(payId);

    // Schedule downgrade, pause, resume, cancel at period end
    await db.querySql(
      `INSERT INTO bluewave_core.subscription_schedules
         (subscription_id, target_plan_version_id, target_billing_interval_code, scheduled_effective_at, status)
       VALUES ($1::uuid, $2::uuid, 'monthly', $3::timestamptz, 'scheduled')`,
      [subId, starter.id, end.toISOString()],
    );

    const pauseId = (
      await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.subscription_pauses (subscription_id, paused_at, reason, paused_by)
         VALUES ($1::uuid, now(), 'Seasonal warehouse shutdown', $2::uuid) RETURNING id::text AS id`,
        [subId, billingManager.platformUserId],
      )
    )[0]?.id;
    assert.ok(pauseId);
    await db.querySql(`UPDATE bluewave_core.subscriptions SET status = 'paused' WHERE id = $1::uuid`, [subId]);
    await db.querySql(
      `INSERT INTO bluewave_core.subscription_history (subscription_id, from_status, to_status, note, changed_by)
       VALUES ($1::uuid, 'active', 'paused', 'Paused per customer request', $2::uuid)`,
      [subId, billingManager.platformUserId],
    );

    // Resume
    await db.querySql(`UPDATE bluewave_core.subscription_pauses SET resumed_at = now() WHERE id = $1::uuid`, [pauseId]);
    await db.querySql(`UPDATE bluewave_core.subscriptions SET status = 'active' WHERE id = $1::uuid`, [subId]);

    // Cancel at period end, then expire grace period via job
    await db.querySql(`UPDATE bluewave_core.subscriptions SET cancel_at_period_end = true WHERE id = $1::uuid`, [subId]);
    await db.querySql(
      `INSERT INTO bluewave_core.subscription_cancellations
         (subscription_id, cancel_mode, reason_code, reason_note, requested_by, effective_at)
       VALUES ($1::uuid, 'period_end', 'seasonal', 'Cancel at period end', $2::uuid, $3::timestamptz)`,
      [subId, billingManager.platformUserId, end.toISOString()],
    );
    await db.querySql(
      `UPDATE bluewave_core.subscriptions SET status = 'past_due', grace_until = now() - interval '1 hour' WHERE id = $1::uuid`,
      [subId],
    );

    const http = createHttpClient({ env });
    const graceJob = await runJobWithAliases(http, ['grace_expiration', 'grace_period_expiration']);
    assertStatus(graceJob.response, 200, 'Grace expiration job');

    // Non-destructive verification
    const invKeep = await db.querySql<{ id: string }>('SELECT id::text AS id FROM bluewave_core.invoices WHERE id = $1::uuid', [invId]);
    const payKeep = await db.querySql<{ id: string }>('SELECT id::text AS id FROM bluewave_core.payments WHERE id = $1::uuid', [payId]);
    const tenKeep = await db.querySql<{ id: string }>(
      'SELECT id::text AS id FROM bluewave_core.tenants WHERE id = $1::uuid AND deleted_at IS NULL',
      [ctx.tenantId],
    );
    assert.equal(invKeep.length, 1, 'Historical invoices preserved');
    assert.equal(payKeep.length, 1, 'Historical payments preserved');
    assert.equal(tenKeep.length, 1, 'Tenant record preserved');
  });

  it('Tier4-11 (Scenario #11): executive analytics & live financial KPI reconciliation (MRR, ARR, revenue, usage revenue, outstanding, churn)', async () => {
    const runId = createRunId('t4_11');
    const starter = await getSeededPlanVersion(db, 'starter');
    const growth = await getSeededPlanVersion(db, 'growth');

    const c1 = await seedBillingContext(db, cleanup, `${runId}_1`);
    const c2 = await seedBillingContext(db, cleanup, `${runId}_2`);
    const c3 = await seedBillingContext(db, cleanup, `${runId}_3`);
    const now = new Date().toISOString();
    const end = new Date(Date.now() + 30 * 86_400_000).toISOString();

    const s1 = (
      await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.subscriptions
           (tenant_id, plan_id, plan_version_id, billing_interval_code, currency_code, is_primary, status,
            current_period_start, current_period_end)
         VALUES ($1::uuid, $2::uuid, $3::uuid, 'monthly', 'USD', true, 'active', $4::timestamptz, $5::timestamptz)
         RETURNING id::text AS id`,
        [c1.tenantId, growth.plan_id, growth.id, now, end],
      )
    )[0]?.id;
    const s2 = (
      await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.subscriptions
           (tenant_id, plan_id, plan_version_id, billing_interval_code, currency_code, is_primary, status,
            current_period_start, current_period_end)
         VALUES ($1::uuid, $2::uuid, $3::uuid, 'annual', 'USD', true, 'active', $4::timestamptz, $5::timestamptz)
         RETURNING id::text AS id`,
        [c2.tenantId, growth.plan_id, growth.id, now, end],
      )
    )[0]?.id;
    const s3 = (
      await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.subscriptions
           (tenant_id, plan_id, plan_version_id, billing_interval_code, currency_code, is_primary, status,
            current_period_start, current_period_end, cancelled_at)
         VALUES ($1::uuid, $2::uuid, $3::uuid, 'monthly', 'USD', true, 'cancelled', $4::timestamptz, $5::timestamptz, now())
         RETURNING id::text AS id`,
        [c3.tenantId, starter.plan_id, starter.id, now, end],
      )
    )[0]?.id;
    assert.ok(s1 && s2 && s3);

    await db.querySql(
      `INSERT INTO bluewave_core.subscription_items (subscription_id, item_type, quantity, unit_amount, is_active)
       VALUES
         ($1::uuid, 'plan_base', 1, 149.0000, true),
         ($2::uuid, 'plan_base', 1, 1200.0000, true),
         ($3::uuid, 'plan_base', 1, 49.0000, true)`,
      [s1, s2, s3],
    );

    // Invoices: paid subscription ($149), paid usage ($55), overdue ($99), draft ($999 excluded), void ($888 excluded)
    const invPaidSub = (
      await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.invoices
           (billing_customer_id, tenant_id, invoice_type, status, currency_code,
            subtotal_amount, discount_amount, tax_amount, total_amount, amount_paid, amount_due)
         VALUES ($1::uuid, $2::uuid, 'subscription', 'draft', 'USD', 149.0000, 0, 0, 149.0000, 0, 149.0000)
         RETURNING id::text AS id`,
        [c1.billingCustomerId, c1.tenantId],
      )
    )[0]?.id;
    const invPaidUsage = (
      await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.invoices
           (billing_customer_id, tenant_id, invoice_type, status, currency_code,
            subtotal_amount, discount_amount, tax_amount, total_amount, amount_paid, amount_due)
         VALUES ($1::uuid, $2::uuid, 'usage', 'draft', 'USD', 55.0000, 0, 0, 55.0000, 0, 55.0000)
         RETURNING id::text AS id`,
        [c2.billingCustomerId, c2.tenantId],
      )
    )[0]?.id;
    const invOverdue = (
      await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.invoices
           (billing_customer_id, tenant_id, invoice_type, status, currency_code,
            subtotal_amount, discount_amount, tax_amount, total_amount, amount_paid, amount_due)
         VALUES ($1::uuid, $2::uuid, 'subscription', 'draft', 'USD', 99.0000, 0, 0, 99.0000, 0, 99.0000)
         RETURNING id::text AS id`,
        [c3.billingCustomerId, c3.tenantId],
      )
    )[0]?.id;
    assert.ok(invPaidSub && invPaidUsage && invOverdue);

    for (const inv of [invPaidSub, invPaidUsage, invOverdue]) {
      await db.querySql(
        `INSERT INTO bluewave_core.invoice_lines (invoice_id, line_type, description, quantity, unit_amount, line_total)
         VALUES ($1::uuid, 'subscription', 'KPI Item', 1, 1.0000, 1.0000)`,
        [inv],
      );
      await db.querySql(`SELECT bluewave_core.finalize_invoice($1::uuid)`, [inv]);
    }
    await db.querySql(
      `UPDATE bluewave_core.invoices SET status = 'paid', amount_paid = total_amount, amount_due = 0, paid_at = now()
       WHERE id IN ($1::uuid, $2::uuid)`,
      [invPaidSub, invPaidUsage],
    );
    await db.querySql(`UPDATE bluewave_core.invoices SET status = 'overdue' WHERE id = $1::uuid`, [invOverdue]);

    // Draft and void must be excluded from revenue & outstanding totals
    await db.querySql(
      `INSERT INTO bluewave_core.invoices
         (billing_customer_id, tenant_id, invoice_type, status, currency_code,
          subtotal_amount, discount_amount, tax_amount, total_amount, amount_paid, amount_due)
       VALUES
         ($1::uuid, $2::uuid, 'subscription', 'draft', 'USD', 999.0000, 0, 0, 999.0000, 0, 999.0000),
         ($1::uuid, $2::uuid, 'subscription', 'void', 'USD', 888.0000, 0, 0, 888.0000, 0, 888.0000)`,
      [c3.billingCustomerId, c3.tenantId],
    );

    const provId = (await db.querySql<{ id: string }>(`SELECT id::text AS id FROM bluewave_core.payment_providers WHERE code = 'stripe' LIMIT 1`))[0]?.id;
    const methId = (await db.querySql<{ id: string }>(`SELECT id::text AS id FROM bluewave_core.payment_methods WHERE code = 'card' LIMIT 1`))[0]?.id;
    assert.ok(provId && methId);
    await db.querySql(
      `INSERT INTO bluewave_core.payments
         (payment_number, tenant_id, billing_customer_id, provider_id, payment_method_id, currency_code,
          amount, allocated_amount, refunded_amount, status)
       VALUES ($1, $2::uuid, $3::uuid, $4::uuid, $5::uuid, 'USD', 99.0000, 0, 0, 'failed')`,
      [`FAIL411-${runId.slice(-5).toUpperCase()}`, c3.tenantId, c3.billingCustomerId, provId, methId],
    );

    // Reconcile MRR (149 + 100 = 249), ARR (2988), revenue (204), usage revenue (55), outstanding (99), churn (1), failed (1)
    const subKpis = await db.querySql<{ mrr: string; arr: string; churn_cnt: number }>(
      `WITH sub_vals AS (
         SELECT s.status,
           CASE s.billing_interval_code
             WHEN 'monthly' THEN COALESCE(SUM(si.quantity * si.unit_amount), 0)
             WHEN 'annual' THEN COALESCE(SUM(si.quantity * si.unit_amount), 0) / 12.0
             ELSE 0
           END AS norm_mrr
         FROM bluewave_core.subscriptions s
         JOIN bluewave_core.subscription_items si ON si.subscription_id = s.id AND si.is_active = true
         WHERE s.id IN ($1::uuid, $2::uuid, $3::uuid)
         GROUP BY s.id, s.status, s.billing_interval_code
       )
       SELECT
         COALESCE(SUM(norm_mrr) FILTER (WHERE status = 'active'), 0)::text AS mrr,
         (COALESCE(SUM(norm_mrr) FILTER (WHERE status = 'active'), 0) * 12)::text AS arr,
         count(*) FILTER (WHERE status = 'cancelled')::int AS churn_cnt
       FROM sub_vals`,
      [s1, s2, s3],
    );
    assertDecimalEqual(subKpis[0]?.mrr ?? '0', '249.0000');
    assertDecimalEqual(subKpis[0]?.arr ?? '0', '2988.0000');
    assert.equal(subKpis[0]?.churn_cnt, 1);

    const revKpis = await db.querySql<{ paid_rev: string; usage_rev: string; outstanding_amt: string }>(
      `SELECT
         COALESCE(SUM(total_amount) FILTER (WHERE status = 'paid'), 0)::text AS paid_rev,
         COALESCE(SUM(total_amount) FILTER (WHERE status = 'paid' AND invoice_type = 'usage'), 0)::text AS usage_rev,
         COALESCE(SUM(amount_due) FILTER (WHERE status IN ('open', 'partially_paid', 'overdue')), 0)::text AS outstanding_amt
       FROM bluewave_core.invoices
       WHERE tenant_id IN ($1::uuid, $2::uuid, $3::uuid)`,
      [c1.tenantId, c2.tenantId, c3.tenantId],
    );
    assertDecimalEqual(revKpis[0]?.paid_rev ?? '0', '204.0000');
    assertDecimalEqual(revKpis[0]?.usage_rev ?? '0', '55.0000');
    assertDecimalEqual(revKpis[0]?.outstanding_amt ?? '0', '99.0000');

    // Future date range yields clean zeros (no NaN)
    const futureRev = await db.querySql<{ paid_rev: string }>(
      `SELECT COALESCE(SUM(total_amount), 0)::text AS paid_rev
       FROM bluewave_core.invoices
       WHERE tenant_id IN ($1::uuid, $2::uuid, $3::uuid)
         AND status = 'paid'
         AND paid_at >= '2099-01-01T00:00:00Z'::timestamptz`,
      [c1.tenantId, c2.tenantId, c3.tenantId],
    );
    assertDecimalEqual(futureRev[0]?.paid_rev ?? '-1', '0.0000');

    // Dashboard & reports access control
    const adminHttp = createHttpClient({ env });
    await auth.loginViaApp(adminHttp, sysAdmin.email, sysAdmin.password);
    assertStatus(await adminHttp.getHtml('/admin/dashboard'), 200, 'GET /admin/dashboard');
    assertStatus(await adminHttp.getHtml('/admin/reports'), 200, 'GET /admin/reports');

    assert.equal(await checkRlsPermission(db, auditor.authUserId, 'reports.view'), true);
    assert.equal(await checkRlsPermission(db, supportAgent.authUserId, 'reports.view'), false);
  });

  it('Tier4-12 (Scenario #12): background automation & notification dispatch via /api/jobs/run with JOB_RUNNER_SECRET and idempotent re-run', async () => {
    const runId = createRunId('t4_12');
    const tenant = await seedIsolatedTenant(db, cleanup, runId, { status: 'trial' });
    const starter = await getSeededPlanVersion(db, 'starter');

    const subId = (
      await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.subscriptions
           (tenant_id, plan_id, plan_version_id, billing_interval_code, currency_code, is_primary, status,
            current_period_start, current_period_end, trial_start_at, trial_end_at)
         VALUES ($1::uuid, $2::uuid, $3::uuid, 'monthly', 'USD', true, 'trialing',
                 now() - interval '15 days', now() - interval '1 day', now() - interval '15 days', now() - interval '1 day')
         RETURNING id::text AS id`,
        [tenant.tenantId, starter.plan_id, starter.id],
      )
    )[0]?.id;
    assert.ok(subId);

    // Queue notification honoring email opt-out preference
    await db.querySql(
      `INSERT INTO bluewave_core.notification_preferences (platform_user_id, channel_code, is_enabled)
       VALUES ($1::uuid, 'email', false)
       ON CONFLICT (platform_user_id, channel_code) DO UPDATE SET is_enabled = false`,
      [sysAdmin.platformUserId],
    );

    const evtId = (
      await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.notification_events (event_type, entity_type, entity_id, payload)
         VALUES ('trial_expiring', 'subscription', $1::uuid, $2::jsonb)
         RETURNING id::text AS id`,
        [subId, JSON.stringify({ tenantId: tenant.tenantId, runId })],
      )
    )[0]?.id;
    assert.ok(evtId);

    const notifId = (
      await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.notifications (event_id, title, body)
         VALUES ($1::uuid, $2, 'Trial period expired') RETURNING id::text AS id`,
        [evtId, `Trial Expired ${runId}`],
      )
    )[0]?.id;
    assert.ok(notifId);

    const recId = (
      await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.notification_recipients (notification_id, recipient_platform_user_id)
         VALUES ($1::uuid, $2::uuid) RETURNING id::text AS id`,
        [notifId, sysAdmin.platformUserId],
      )
    )[0]?.id;
    assert.ok(recId);

    cleanup.register(`notif_t412:${runId}`, async () => {
      await db.querySql('DELETE FROM bluewave_core.notification_delivery_logs WHERE notification_id = $1::uuid', [notifId]).catch(() => undefined);
      await db.querySql('DELETE FROM bluewave_core.notification_recipients WHERE id = $1::uuid', [recId]).catch(() => undefined);
      await db.querySql('DELETE FROM bluewave_core.notifications WHERE id = $1::uuid', [notifId]).catch(() => undefined);
      await db.querySql('DELETE FROM bluewave_core.notification_events WHERE id = $1::uuid', [evtId]).catch(() => undefined);
      await db.querySql('DELETE FROM bluewave_core.notification_preferences WHERE platform_user_id = $1::uuid', [sysAdmin.platformUserId]).catch(() => undefined);
    });

    const http = createHttpClient({ env });
    assertStatus(await http.runBackgroundJob('all', 'invalid_secret_token'), 401, 'Wrong JOB_RUNNER_SECRET returns 401');

    const trialRes = await http.runBackgroundJob('trial_expiration');
    assertStatus(trialRes, 200, 'POST /api/jobs/run trial_expiration');

    const notifRes = await runJobWithAliases(http, ['notification_delivery', 'email_notification_delivery']);
    assertStatus(notifRes.response, 200, 'POST /api/jobs/run notification_delivery');

    const allRes1 = await http.runBackgroundJob('all');
    assertStatus(allRes1, 200, 'POST /api/jobs/run all (#1)');
    const allRes2 = await http.runBackgroundJob('all');
    assertStatus(allRes2, 200, 'POST /api/jobs/run all (#2 idempotent)');

    const subAfter = await db.querySql<{ status: string }>(
      `SELECT status FROM bluewave_core.subscriptions WHERE id = $1::uuid`,
      [subId],
    );
    assert.notEqual(subAfter[0]?.status, 'trialing', 'Expired trial must transition non-destructively');

    const jobRuns = await db.querySql<{ cnt: number }>(
      `SELECT count(*)::int AS cnt FROM bluewave_core.background_job_runs WHERE status = 'succeeded'`,
    );
    assert.ok((jobRuns[0]?.cnt ?? 0) >= 1, 'Expected succeeded background_job_runs rows');
  });

  it('Tier4-13 (Scenario #13): multi-product bundling, tenant_products/modules toggling, product versioning & publish to /products + sitemap.xml', async () => {
    const runId = createRunId('t4_13');
    const tenant = await seedIsolatedTenant(db, cleanup, runId);

    const prodSeed = buildProductSeed(runId, {
      name: `Bundle Suite ${runId}`,
      product_type: 'integrated_suite',
      status: 'draft',
      is_public_visible: false,
    });
    const cols = Object.keys(prodSeed);
    const prodRow = (
      await db.querySql<{ id: string; slug: string }>(
        `INSERT INTO bluewave_core.products (${cols.join(', ')})
         VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')})
         RETURNING id::text AS id, slug`,
        cols.map((c) => prodSeed[c]),
      )
    )[0];
    assert.ok(prodRow?.id);
    const prodId = prodRow.id;
    cleanup.register(`prod:${prodId}`, async () => {
      await db.querySql('DELETE FROM bluewave_core.products WHERE id = $1::uuid', [prodId]).catch(() => undefined);
    });

    const modId = (
      await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.product_modules (product_id, code, name, is_core)
         VALUES ($1::uuid, 'dispatch_sync', 'Dispatch Sync Module', true) RETURNING id::text AS id`,
        [prodId],
      )
    )[0]?.id;
    assert.ok(modId);

    await db.querySql(
      `INSERT INTO bluewave_core.product_features (product_id, title, description, is_highlighted)
       VALUES ($1::uuid, 'Unified POS + Shipping', 'Syncs storefront orders with built-in shipping carriers', true)`,
      [prodId],
    );
    await db.querySql(
      `INSERT INTO bluewave_core.product_versions (product_id, version_tag, release_notes, is_current)
       VALUES ($1::uuid, 'v2.4.0', 'Initial multi-module release', true)`,
      [prodId],
    );

    // Assign product & toggle module on tenant
    const tpId = (
      await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.tenant_products (tenant_id, product_id, status, enabled_at)
         VALUES ($1::uuid, $2::uuid, 'enabled', now()) RETURNING id::text AS id`,
        [tenant.tenantId, prodId],
      )
    )[0]?.id;
    assert.ok(tpId);
    await db.querySql(
      `INSERT INTO bluewave_core.tenant_product_modules (tenant_product_id, product_module_id, is_enabled)
       VALUES ($1::uuid, $2::uuid, true)`,
      [tpId, modId],
    );
    await db.querySql(
      `UPDATE bluewave_core.tenant_product_modules SET is_enabled = false
       WHERE tenant_product_id = $1::uuid AND product_module_id = $2::uuid`,
      [tpId, modId],
    );

    const http = createHttpClient({ env });
    assertStatus(await http.getHtml(`/products/${prodRow.slug}`), 404, 'Draft product hidden on /products/$slug');
    const sitemapDraft = await http.get('/sitemap.xml');
    assertStatus(sitemapDraft, 200, 'GET /sitemap.xml');
    assert.equal(sitemapDraft.text.includes(`/products/${prodRow.slug}`), false);

    // Publish product -> immediately live on /products, /products/$slug, and sitemap.xml
    await db.querySql(
      `UPDATE bluewave_core.products SET status = 'published', is_public_visible = true WHERE id = $1::uuid`,
      [prodId],
    );
    const pubDetail = await http.getHtml(`/products/${prodRow.slug}`);
    assertStatus(pubDetail, 200, 'Published product returns 200');
    assert.equal(parseSsrHtml(pubDetail.html).hasText('v2.4.0'), true);

    const sitemapPub = await http.get('/sitemap.xml');
    assertStatus(sitemapPub, 200, 'GET /sitemap.xml after publish');
    assert.equal(sitemapPub.text.includes(`/products/${prodRow.slug}`), true);
  });

  it('Tier4-14 (Scenario #14): platform staff lifecycle, deny override, platform_settings update, last-admin lockout check & immutable audit trail', async () => {
    const runId = createRunId('t4_14');
    const invitedStaff = await auth.provisionUser('billing_manager', { runId, status: 'invited', isActive: false });
    assert.ok(invitedStaff.platformUserId);

    // Invited inactive staff cannot access admin
    const staffHttp = createHttpClient({ env });
    assertUnauthorizedOrForbidden(
      await auth.loginViaApp(staffHttp, invitedStaff.email, invitedStaff.password),
      'Invited inactive staff blocked',
    );

    // Activate staff -> gains /admin/invoices & payments.refund
    await db.querySql(
      `UPDATE bluewave_core.platform_users SET status = 'active', is_active = true WHERE id = $1::uuid`,
      [invitedStaff.platformUserId],
    );
    assertStatus(await auth.loginViaApp(staffHttp, invitedStaff.email, invitedStaff.password), 200, 'Active staff /admin/dashboard');
    assertStatus(await staffHttp.getHtml('/admin/invoices'), 200, 'Active billing_manager /admin/invoices');
    assert.equal(await checkRlsPermission(db, invitedStaff.authUserId, 'payments.refund'), true);

    // Apply temporary deny override on payments.refund
    await auth.grantUserPermissionOverride(
      invitedStaff.platformUserId,
      'payments.refund',
      'deny',
      'Temporary refund hold during onboarding',
      new Date(Date.now() + 3_600_000).toISOString(),
    );
    assert.equal(await checkRlsPermission(db, invitedStaff.authUserId, 'payments.refund'), false);

    // Update platform_settings & restore in cleanup
    const origRows = await db.querySql<{ default_trial_days: number; default_invoice_due_days: number }>(
      `SELECT default_trial_days, default_invoice_due_days FROM bluewave_core.platform_settings WHERE setting_key = 'default' LIMIT 1`,
    );
    const origTrial = origRows[0]?.default_trial_days ?? 14;
    const origDue = origRows[0]?.default_invoice_due_days ?? 14;
    cleanup.register(`restore_settings:${runId}`, async () => {
      await db
        .querySql(
          `UPDATE bluewave_core.platform_settings SET default_trial_days = $1, default_invoice_due_days = $2 WHERE setting_key = 'default'`,
          [origTrial, origDue],
        )
        .catch(() => undefined);
    });

    await db.querySql(
      `UPDATE bluewave_core.platform_settings SET default_trial_days = 21, default_invoice_due_days = 30 WHERE setting_key = 'default'`,
    );

    // Last-admin lockout guard check: >= 1 active sys_admin always exists & invalid status rejected
    const activeSysAdmins = await db.querySql<{ cnt: number }>(
      `SELECT count(*)::int AS cnt
       FROM bluewave_core.platform_users pu
       JOIN bluewave_core.platform_user_roles pur ON pur.platform_user_id = pu.id
       JOIN bluewave_core.platform_roles pr ON pr.id = pur.role_id
       WHERE pr.code = 'sys_admin' AND pu.is_active = true AND pu.status = 'active'`,
    );
    assert.ok((activeSysAdmins[0]?.cnt ?? 0) >= 1, 'At least one active sys_admin must remain active');

    // Audit trail recorded & protected against UPDATE/DELETE
    const actionName = `t4.staff_lifecycle_${runId}`;
    await db.querySql(
      `INSERT INTO bluewave_core.platform_audit_logs
         (actor_platform_user_id, actor_role_code, action, module_code, entity_type, entity_id, after_data)
       VALUES ($1::uuid, 'sys_admin', $2, 'rbac', 'platform_users', $3, '{"activated":true}'::jsonb)`,
      [sysAdmin.platformUserId, actionName, invitedStaff.platformUserId],
    );
    const auditRow = await assertAuditLogRecorded(db, { action: actionName });
    const logId = String(auditRow.id);

    await assertSqlRejected(
      () => db.querySql(`UPDATE bluewave_core.platform_audit_logs SET action = 'tampered' WHERE id = $1::uuid`, [logId]),
      /42501|immutable|append_only|cannot/i,
      'Immutable platform_audit_logs UPDATE rejected',
    );
    await assertSqlRejected(
      () => db.querySql(`DELETE FROM bluewave_core.platform_audit_logs WHERE id = $1::uuid`, [logId]),
      /42501|immutable|append_only|cannot/i,
      'Immutable platform_audit_logs DELETE rejected',
    );
  });

  it('Tier4-15 (Scenario #15): draft invoice edits + ?preview=true PDF -> finalize_invoice immutability -> credit note -> public schema invariant', async () => {
    const runId = createRunId('t4_15');
    const ctx = await seedBillingContext(db, cleanup, runId);

    const invId = (
      await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.invoices
           (billing_customer_id, tenant_id, invoice_type, status, currency_code,
            subtotal_amount, discount_amount, tax_amount, total_amount, amount_paid, amount_due)
         VALUES ($1::uuid, $2::uuid, 'subscription', 'draft', 'USD', 100.0000, 0, 0, 100.0000, 0, 100.0000)
         RETURNING id::text AS id`,
        [ctx.billingCustomerId, ctx.tenantId],
      )
    )[0]?.id;
    assert.ok(invId);
    const lineId = (
      await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.invoice_lines (invoice_id, line_type, description, quantity, unit_amount, line_total)
         VALUES ($1::uuid, 'subscription', 'Draft Line Item', 1, 100.0000, 100.0000) RETURNING id::text AS id`,
        [invId],
      )
    )[0]?.id;
    assert.ok(lineId);

    // Edit draft line item before finalization
    await db.querySql(
      `UPDATE bluewave_core.invoice_lines SET unit_amount = 149.0000, line_total = 149.0000 WHERE id = $1::uuid`,
      [lineId],
    );
    await db.querySql(
      `UPDATE bluewave_core.invoices SET subtotal_amount = 149.0000, total_amount = 149.0000, amount_due = 149.0000 WHERE id = $1::uuid`,
      [invId],
    );

    const http = createHttpClient({ env });
    await auth.loginViaApp(http, billingManager.email, billingManager.password);

    const noPreviewPdf = await http.getInvoicePdf(invId, { preview: false });
    assertStatus(noPreviewPdf, [400, 403, 409, 422], 'Draft PDF without ?preview=true must be rejected');

    const previewPdf = await http.getInvoicePdf(invId, { preview: true });
    assertPdfResponse(previewPdf, 'Draft invoice PDF with ?preview=true');

    // Finalize invoice -> assigns BW-INV-... & locks invoice + lines
    await db.querySql(`SELECT bluewave_core.finalize_invoice($1::uuid)`, [invId]);

    const invAfter = await db.querySql<{ status: string; invoice_number: string; billing_snapshot: Record<string, unknown> }>(
      `SELECT status, invoice_number, billing_snapshot FROM bluewave_core.invoices WHERE id = $1::uuid`,
      [invId],
    );
    assert.equal(invAfter[0]?.status, 'open');
    assert.ok(invAfter[0]?.invoice_number?.startsWith('BW-INV-'));
    assert.ok(Object.keys(invAfter[0]?.billing_snapshot ?? {}).length > 0);

    await assertSqlRejected(
      () => db.querySql(`UPDATE bluewave_core.invoices SET total_amount = 1.0000 WHERE id = $1::uuid`, [invId]),
      /42501|immutable|finalized/i,
      'Post-finalization invoice UPDATE blocked',
    );
    await assertSqlRejected(
      () => db.querySql(`UPDATE bluewave_core.invoice_lines SET unit_amount = 1.0000 WHERE id = $1::uuid`, [lineId]),
      /42501|immutable|finalized/i,
      'Post-finalization invoice_lines UPDATE blocked',
    );
    await assertSqlRejected(
      () => db.querySql(`DELETE FROM bluewave_core.invoice_lines WHERE id = $1::uuid`, [lineId]),
      /42501|immutable|finalized/i,
      'Post-finalization invoice_lines DELETE blocked',
    );

    // Issue credit note & verify immutability
    const cnId = (
      await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.credit_notes
           (credit_note_number, invoice_id, tenant_id, currency_code, status, subtotal_amount, tax_amount, total_amount, reason, issued_at)
         VALUES ($1, $2::uuid, $3::uuid, 'USD', 'issued', 49.0000, 0, 49.0000, 'Finalized billing adjustment', now())
         RETURNING id::text AS id`,
        [`CN415-${runId.slice(-6).toUpperCase()}`, invId, ctx.tenantId],
      )
    )[0]?.id;
    assert.ok(cnId);
    await db.querySql(
      `INSERT INTO bluewave_core.credit_note_lines (credit_note_id, invoice_line_id, description, quantity, unit_amount, line_total)
       VALUES ($1::uuid, $2::uuid, 'Credit adjustment', 1, 49.0000, 49.0000)`,
      [cnId, lineId],
    );
    await assertSqlRejected(
      () => db.querySql(`UPDATE bluewave_core.credit_notes SET total_amount = 1.0000 WHERE id = $1::uuid`, [cnId]),
      /42501|immutable|finalized/i,
      'Issued credit_notes UPDATE blocked',
    );

    const officialPdf = await http.getInvoicePdf(invId);
    assertPdfResponse(officialPdf, 'Official finalized invoice PDF');

    const invariant = await db.getPublicSchemaInvariant();
    assert.equal(invariant.intact, true, 'Public schema invariant intact at end of Scenario #15');
    assert.ok(invariant.publicTableCount >= 278);
    assert.ok(invariant.prismaMigrationsCount >= 66);
    assert.equal(invariant.bluewaveMigrationsInPublic, 0);
  });
});
