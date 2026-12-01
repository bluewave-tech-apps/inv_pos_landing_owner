import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHmac } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  assertDecimalEqual,
  assertNoSecretLeakageInHtml,
  assertNoSensitiveFields,
  assertPdfResponse,
  assertPublicDataOnly,
  assertRedirectTo,
  assertStatus,
  assertUnauthorizedOrForbidden,
} from './helpers/assertions';
import { createAuthHelper } from './helpers/auth';
import {
  createDbClient,
  interpolateSqlParams,
  isRowReturningSql,
  stripTrailingSemicolon,
} from './helpers/db';
import { DEFAULT_E2E_BASE_URL, loadE2EEnv, parseDotEnv, toSafeEnvSummary } from './helpers/env';
import {
  buildStripeSignatureHeader,
  createHttpClient,
  isBluewaveHealthPayload,
  isBluewaveHealthyPayload,
} from './helpers/http';
import { parseSsrHtml } from './helpers/playwright';
import {
  buildInquiryPayload,
  buildPlanSeed,
  buildProductSeed,
  buildRegistrationPayload,
  buildStripeWebhookPayload,
  buildSupportTicketSeed,
  buildTenantSeed,
  buildUsageEventPayload,
  createCleanupRegistry,
  createRunId,
} from './fixtures/factories';

type SuiteFn = (name: string, fn: () => void) => void;
type TestFn = (name: string, fn: () => Promise<void> | void) => void;

let describeFn: SuiteFn;
let itFn: TestFn;

if (process.env.VITEST) {
  const vitestMod = await import('vitest');
  describeFn = vitestMod.describe as SuiteFn;
  itFn = vitestMod.it as TestFn;
} else {
  const nodeTestMod = await import('node:test');
  describeFn = nodeTestMod.describe as SuiteFn;
  itFn = nodeTestMod.it as TestFn;
}

const thisDir = fileURLToPath(new URL('.', import.meta.url));
const runnerPath = resolve(thisDir, 'run-e2e.mjs');

async function spawnAsync(
  command: string,
  args: string[],
  envOverrides?: NodeJS.ProcessEnv,
): Promise<{ status: number | null; stdout: string; stderr: string }> {
  return new Promise((resolvePromise, rejectPromise) => {
    const child = spawn(command, args, {
      env: envOverrides ?? process.env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk: string) => {
      stderr += chunk;
    });
    child.on('error', rejectPromise);
    child.on('close', (code) => {
      resolvePromise({ status: code, stdout, stderr });
    });
  });
}

describeFn('E2E-M1 Opaque-Box Harness Self-Check', () => {
  itFn('env.ts parses dotenv syntax, honors overrides, and omits secrets in safe summary', () => {
    const parsed = parseDotEnv(`
      # comment
      export VITE_SUPABASE_URL="http://127.0.0.1:8001"
      VITE_SUPABASE_KEY='anon-key-placeholder'
      SUPABASE_SERVICE_ROLE_KEY=srv_dummy_value # trailing comment
      FOO="bar" # trailing comment after quote
      MULTILINE="line1
line2
line3"
      AFTER=ok
      ESC="foo\\\\nbar"
    `);
    assert.equal(parsed.VITE_SUPABASE_URL, 'http://127.0.0.1:8001');
    assert.equal(parsed.VITE_SUPABASE_KEY, 'anon-key-placeholder');
    assert.equal(parsed.SUPABASE_SERVICE_ROLE_KEY, 'srv_dummy_value');
    assert.equal(parsed.FOO, 'bar');
    assert.equal(parsed.MULTILINE, 'line1\nline2\nline3');
    assert.equal(parsed.AFTER, 'ok');
    assert.equal(parsed.ESC, 'foo\\nbar');

    const env = loadE2EEnv({
      baseUrl: 'http://localhost:4123',
      supabaseServiceRoleKey: 'dummy_service_secret_for_unit_test',
      jobRunnerSecret: 'dummy_job_secret_for_unit_test',
    });
    assert.equal(env.baseUrl, 'http://localhost:4123');
    assert.equal(env.schema, 'bluewave_core');

    const summary = toSafeEnvSummary(env);
    const serialized = JSON.stringify(summary);
    assert.equal(summary.hasServiceRoleKey, true);
    assert.equal(summary.hasJobRunnerSecret, true);
    assert.ok(!serialized.includes('dummy_service_secret_for_unit_test'));
    assert.ok(!serialized.includes('dummy_job_secret_for_unit_test'));
  });

  itFn('http.ts manages cookie jar, builds valid Stripe HMAC signature, and handles offline ports gracefully', async () => {
    const client = createHttpClient({ baseUrl: 'http://127.0.0.1:59999', timeoutMs: 300 });
    client.setCookie('sb-test-token', 'abc123');
    assert.equal(client.getCookies()['sb-test-token'], 'abc123');
    assert.equal(client.getCookieHeader(), 'sb-test-token=abc123');
    client.clearCookies();
    assert.deepEqual(client.getCookies(), {});

    const body = '{"id":"evt_123"}';
    const secret = 'whsec_test_signing_key';
    const ts = 1732999999;
    const header = buildStripeSignatureHeader(body, secret, ts);
    const expectedHmac = createHmac('sha256', secret).update(`${ts}.${body}`, 'utf8').digest('hex');
    assert.equal(header, `t=${ts},v1=${expectedHmac}`);

    const reachable = await client.isServerReachable(250);
    assert.equal(reachable, false);

    // Verify timeoutMs covers response body reading, not only headers
    let openSockets: Array<{ destroy: () => void }> = [];
    const server = createServer((_req, res) => {
      res.writeHead(200, { 'content-type': 'text/plain' });
      res.write('partial-chunk-');
    });
    server.on('connection', (socket) => {
      openSockets.push(socket);
    });
    await new Promise<void>((resolveReady) => server.listen(0, '127.0.0.1', resolveReady));
    try {
      const addr = server.address();
      assert.ok(addr && typeof addr === 'object');
      const slowClient = createHttpClient({ baseUrl: `http://127.0.0.1:${addr.port}`, timeoutMs: 250 });
      const started = Date.now();
      await assert.rejects(() => slowClient.get('/hang-body', { timeoutMs: 250 }));
      const elapsed = Date.now() - started;
      assert.ok(elapsed < 1500, `Expected body timeout to abort promptly, took ${elapsed}ms`);
    } finally {
      for (const s of openSockets) {
        s.destroy();
      }
      openSockets = [];
      await new Promise<void>((resolveClose) => server.close(() => resolveClose()));
    }
  });

  itFn('playwright.ts parseSsrHtml extracts metadata, forms, RTL logical classes, and detects secret leaks', () => {
    const html = `<!doctype html>
      <html lang="en" dir="ltr">
        <head>
          <title>BlueWave Tech | Pricing</title>
          <meta name="description" content="Enterprise SaaS platform" />
          <meta property="og:title" content="BlueWave Tech" />
        </head>
        <body>
          <main class="ps-6 pe-4 ms-auto">
            <h1>Built-in Shipping &amp; Delivery</h1>
            <h2>Transparent Plans</h2>
            <a href="/request-workspace">Request Workspace</a>
            <form action="/contact" method="post">
              <input name="email" type="email" required />
              <input name="honeypot" type="text" value="" />
            </form>
          </main>
        </body>
      </html>`;

    const doc = parseSsrHtml(html);
    assert.equal(doc.lang, 'en');
    assert.equal(doc.dir, 'ltr');
    assert.equal(doc.title, 'BlueWave Tech | Pricing');
    assert.equal(doc.meta('description'), 'Enterprise SaaS platform');
    assert.equal(doc.meta('og:title'), 'BlueWave Tech');
    assert.deepEqual(doc.headings(1), ['Built-in Shipping & Delivery']);
    assert.equal(doc.links().length, 1);
    assert.equal(doc.links()[0]?.href, '/request-workspace');
    assert.equal(doc.forms().length, 1);
    assert.equal(doc.forms()[0]?.method, 'post');
    assert.equal(doc.forms()[0]?.inputs.length, 2);
    assert.equal(doc.hasText('built-in shipping'), true);
    assert.equal(doc.hasRtlLogicalClasses(), true);
    assert.deepEqual(doc.findSecretLeakage(), []);

    const leakyHtml = '<div>sb_secret_abcdefghijklmnop SUPABASE_SERVICE_ROLE_KEY whsec_test_signing_key_12345 sk_live_test_key_12345</div>';
    const leaks = parseSsrHtml(leakyHtml).findSecretLeakage();
    assert.ok(leaks.includes('sb_secret_token_leak'));
    assert.ok(leaks.includes('SUPABASE_SERVICE_ROLE_KEY_leak'));
    assert.ok(leaks.includes('stripe_webhook_secret_leak'));
    assert.ok(leaks.includes('stripe_live_secret_leak'));

    const quotedGtHtml = `<!doctype html>
      <html lang="en" data-expr="a > b">
        <head>
          <meta name="description" content="Price > 10 &amp; Fast" />
        </head>
        <body>
          <div class="bg-start-blue flex-end-row" title="x > y">Body > Text</div>
        </body>
      </html>`;
    const quotedDoc = parseSsrHtml(quotedGtHtml);
    assert.equal(quotedDoc.lang, 'en');
    assert.equal(quotedDoc.meta('description'), 'Price > 10 & Fast');
    assert.equal(quotedDoc.hasText('Body > Text'), true);
    assert.equal(quotedDoc.hasRtlLogicalClasses(), false);
    assert.equal(parseSsrHtml('<div class="md:ms-4">RTL</div>').hasRtlLogicalClasses(), true);
    assert.equal(parseSsrHtml('<div data-class="ms-4">x</div>').hasRtlLogicalClasses(), false);
    assert.equal(
      parseSsrHtml('<html><body><div>hi</div><script>var s = \'<div class="ms-4"></div>\';</script></body></html>').hasRtlLogicalClasses(),
      false,
    );
    assert.equal(
      parseSsrHtml('<html><head><style>.a[class="ms-4"]{}</style></head><body><!-- <div class="ms-4"></div> --><div>plain</div></body></html>').hasRtlLogicalClasses(),
      false,
    );
  });

  itFn('factories.ts creates unique runIds, executes LIFO cleanups resiliently, and builds run-scoped payloads', async () => {
    const id1 = createRunId();
    const id2 = createRunId();
    assert.notEqual(id1, id2);
    assert.ok(id1.startsWith('e2e_'));

    const order: string[] = [];
    const registry = createCleanupRegistry();
    registry.register('first', () => {
      order.push('first');
    });
    registry.register('failing', () => {
      order.push('failing');
      throw new Error('simulated cleanup failure');
    });
    registry.register('last', () => {
      order.push('last');
    });
    assert.equal(registry.size(), 3);

    const outcome = await registry.runAll();
    assert.deepEqual(order, ['last', 'failing', 'first']);
    assert.equal(outcome.executed, 3);
    assert.equal(outcome.errors.length, 1);
    assert.equal(outcome.errors[0]?.label, 'failing');
    assert.equal(registry.size(), 0);

    const reg = buildRegistrationPayload(id1);
    const inq = buildInquiryPayload(id1);
    const tenant = buildTenantSeed(id1);
    const product = buildProductSeed(id1);
    const plan = buildPlanSeed(id1);
    const usage = buildUsageEventPayload(id1, '00000000-0000-4000-8000-000000000001');
    const webhook = JSON.parse(buildStripeWebhookPayload(id1, 'payment_intent.succeeded', { id: 'pi_1' })) as {
      id: string;
      type: string;
    };
    const ticket = buildSupportTicketSeed(id1, '00000000-0000-4000-8000-000000000001');

    assert.ok(String(reg.email).includes(id1));
    assert.ok(String(inq.email).includes(id1));
    assert.ok(String(tenant.company_name).includes(id1));
    assert.equal(typeof tenant.legal_name, 'string');
    assert.ok(String(tenant.legal_name).trim().length > 0);
    assert.equal(typeof tenant.email, 'string');
    assert.ok(String(tenant.email).includes('@'));
    assert.ok(String(tenant.slug).includes(id1.toLowerCase().replace(/_/g, '-')));
    assert.ok(String(product.code).includes(id1.toLowerCase()));
    assert.ok(String(plan.code).includes(id1.toLowerCase()));
    assert.ok(String(usage.idempotencyKey).includes(id1));
    assert.ok(webhook.id.includes(id1));
    assert.equal(webhook.type, 'payment_intent.succeeded');
    assert.ok(String(ticket.subject).includes(id1));
  });

  itFn('assertions.ts validates status, redirects, decimals, PDFs, and sensitive field guards', () => {
    assertStatus({ status: 201 }, [200, 201]);
    assertRedirectTo({ status: 302, location: 'http://localhost:3000/auth/login?next=/admin' }, '/auth/login');
    assertUnauthorizedOrForbidden({ status: 403 });
    assertUnauthorizedOrForbidden({ status: 307, location: '/unauthorized' });

    assertDecimalEqual('149.0000', 149);
    assertDecimalEqual('49.99', '49.9900');
    assertDecimalEqual('.5', '0.5000');
    assertDecimalEqual(1e-7, '0.0000001', 7);
    assertDecimalEqual('1.5e2', '150.0000');
    assert.throws(() => assertDecimalEqual('149.0000', '149.0100'));

    assertPublicDataOnly([{ company_name: 'Acme Logistics' }], ['SecretCorp']);
    assert.throws(() => assertPublicDataOnly([{ company_name: 'SecretCorp' }], ['SecretCorp']));

    assertNoSensitiveFields({ id: '1', name: 'Safe' });
    assert.throws(() => assertNoSensitiveFields({ id: '1', nested: { cvv: '123' } }));

    const circularSafe: Record<string, unknown> = { id: '1', name: 'CircularSafe' };
    circularSafe.self = circularSafe;
    assertNoSensitiveFields(circularSafe);

    const circularLeaky: Record<string, unknown> = { id: '1', cvv: '999' };
    circularLeaky.self = circularLeaky;
    assert.throws(() => assertNoSensitiveFields(circularLeaky));

    assertNoSecretLeakageInHtml('<html><body>Public page</body></html>');
    assert.throws(() => assertNoSecretLeakageInHtml('<div>sb_secret_1234567890</div>'));

    assertPdfResponse({
      status: 200,
      headers: new Headers(),
      contentType: 'application/pdf',
      contentDisposition: 'inline; filename="BW-INV-0001.pdf"',
      bytes: new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34]),
      isPdfHeader: true,
    });
  });

  itFn('db.ts interpolates SQL parameters safely and checks Postgres + public schema invariant when reachable', async () => {
    const interpolated = interpolateSqlParams(
      "SELECT $1::text AS a, $2::int AS b, '$1' AS literal_dollar",
      ["O'Brien", 42],
    );
    assert.equal(interpolated, "SELECT 'O''Brien'::text AS a, 42::int AS b, '$1' AS literal_dollar");

    const commentInterpolated = interpolateSqlParams(
      "-- don't break $1\n/* nested /* don't $1 */ */\nSELECT E'it\\'s' AS a, $1::text AS b",
      ['ok'],
    );
    assert.equal(
      commentInterpolated,
      "-- don't break $1\n/* nested /* don't $1 */ */\nSELECT E'it\\'s' AS a, 'ok'::text AS b",
    );

    assert.equal(stripTrailingSemicolon('SELECT 1 AS ok; -- trailing comment'), 'SELECT 1 AS ok');
    assert.equal(stripTrailingSemicolon("SELECT 'a;b' AS s; /* block */"), "SELECT 'a;b' AS s");
    assert.equal(isRowReturningSql("SET LOCAL statement_timeout = '5000'; -- returning"), false);
    assert.equal(isRowReturningSql("UPDATE t SET note = 'returning'"), false);
    assert.equal(isRowReturningSql("DO $$ BEGIN RAISE NOTICE 'returning'; END $$;"), false);
    assert.equal(isRowReturningSql("INSERT INTO t VALUES ('returning') RETURNING id"), true);

    const db = createDbClient();
    const auth = createAuthHelper({ db });
    try {
      await assert.rejects(
        () => db.restSelect('platform_roles', 'select=code&limit=1', { role: 'authenticated' }),
        /missing JWT/i,
      );

      const reachable = await db.isPostgresReachable();
      assert.equal(typeof reachable, 'boolean');
      if (reachable) {
        const invariant = await db.getPublicSchemaInvariant();
        assert.ok(invariant.publicTableCount >= 278);
        assert.ok(invariant.prismaMigrationsCount >= 66);
        assert.equal(invariant.bluewaveMigrationsInPublic, 0);
        assert.equal(invariant.intact, true);

        const paramRows = await db.querySql<{ val: string; num: number }>(
          'SELECT $1::text AS val, $2::int AS num',
          ['bluewave_e2e', 7],
        );
        assert.equal(paramRows[0]?.val, 'bluewave_e2e');
        assert.equal(Number(paramRows[0]?.num), 7);

        const commentedRows = await db.querySql<{ ok: number }>(
          '-- leading comment\n/* block comment */\nSELECT 1 AS ok',
        );
        assert.equal(Number(commentedRows[0]?.ok), 1);

        const trailingCommentRows = await db.querySql<{ ok: number }>('SELECT 1 AS ok; -- trailing comment');
        assert.equal(Number(trailingCommentRows[0]?.ok), 1);

        const setTimeoutRows = await db.querySql("SET LOCAL statement_timeout = '5000'; -- returning");
        assert.deepEqual(setTimeoutRows, []);

        const showRows = await db.querySql<{ server_version: string }>('SHOW server_version');
        assert.ok(String(showRows[0]?.server_version ?? '').length > 0);

        const coreReady = await db.isBluewaveCoreReady();
        if (coreReady) {
          const runId = createRunId('selfchk');
          const provisioned = await auth.provisionUser('sys_admin', { runId });
          assert.ok(provisioned.platformUserId);
          assert.ok(provisioned.accessToken.split('.').length === 3);

          const updated = await db.querySql<{ full_name: string }>(
            `UPDATE bluewave_core.platform_users
             SET full_name = $1
             WHERE id = $2::uuid
             RETURNING full_name`,
            [`Updated ${runId}`, provisioned.platformUserId],
          );
          assert.equal(updated[0]?.full_name, `Updated ${runId}`);
        }
      }
    } finally {
      await auth.cleanupAll();
      await db.close();
    }
  });

  itFn('run-e2e.mjs CLI --list, --check-env --allow-offline, and recursion-safe --dry-run exit 0 without leaking secrets', () => {
    const listRes = spawnSync(process.execPath, [runnerPath, '--list', '--tier=self'], {
      encoding: 'utf8',
    });
    assert.equal(listRes.status, 0, listRes.stderr);
    const listJson = JSON.parse(listRes.stdout) as { filesCount: number };
    assert.ok(listJson.filesCount >= 1);

    const checkEnvRes = spawnSync(process.execPath, [runnerPath, '--check-env', '--allow-offline'], {
      encoding: 'utf8',
    });
    assert.equal(checkEnvRes.status, 0, checkEnvRes.stderr);
    const checkJson = JSON.parse(checkEnvRes.stdout) as {
      env: Record<string, unknown>;
      services: Record<string, unknown>;
    };
    assert.equal(typeof checkJson.env.hasAnonKey, 'boolean');
    assert.equal(typeof checkJson.services.postgresReachable, 'boolean');
    assert.ok(!checkEnvRes.stdout.includes('sb_secret_'));

    const dryRunRes = spawnSync(process.execPath, [runnerPath, '--dry-run'], {
      encoding: 'utf8',
      env: { ...process.env, E2E_SKIP_SELF_EXEC: '1' },
    });
    assert.equal(dryRunRes.status, 0, dryRunRes.stderr);
    assert.ok(dryRunRes.stdout.includes('[dry-run] Validated'));
  });

  itFn('http.ts and env.ts guard against :3055 foreign-service collisions and validate schema === bluewave_core', async () => {
    const prevBaseUrl = process.env.E2E_BASE_URL;
    const prevPort = process.env.E2E_PORT;
    try {
      delete process.env.E2E_BASE_URL;
      delete process.env.E2E_PORT;
      const defaultEnv = loadE2EEnv();
      assert.equal(DEFAULT_E2E_BASE_URL, 'http://localhost:3155');
      assert.equal(defaultEnv.baseUrl, 'http://localhost:3155');

      process.env.E2E_PORT = '4311';
      assert.equal(loadE2EEnv().baseUrl, 'http://localhost:4311');
      delete process.env.E2E_PORT;

      process.env.E2E_BASE_URL = 'http://localhost:4321///';
      assert.equal(loadE2EEnv().baseUrl, 'http://localhost:4321');

      assert.equal(loadE2EEnv({ baseUrl: 'http://localhost:4999/' }).baseUrl, 'http://localhost:4999');

      // Source precedence & E2E_PORT validation regression checks
      const tempEnvDir = mkdtempSync(join(tmpdir(), 'bluewave-e2e-env-'));
      try {
        writeFileSync(join(tempEnvDir, '.env'), 'E2E_BASE_URL=http://localhost:4555\n', 'utf8');

        // process.env.E2E_PORT beats .env E2E_BASE_URL
        delete process.env.E2E_BASE_URL;
        process.env.E2E_PORT = '4444';
        assert.equal(loadE2EEnv({ repoRoot: tempEnvDir }).baseUrl, 'http://localhost:4444');

        // Empty process.env.E2E_BASE_URL does NOT clobber .env E2E_BASE_URL
        delete process.env.E2E_PORT;
        process.env.E2E_BASE_URL = '';
        assert.equal(loadE2EEnv({ repoRoot: tempEnvDir }).baseUrl, 'http://localhost:4555');

        // .env.local E2E_PORT beats .env E2E_BASE_URL
        writeFileSync(join(tempEnvDir, '.env.local'), 'E2E_PORT=4557\n', 'utf8');
        assert.equal(loadE2EEnv({ repoRoot: tempEnvDir }).baseUrl, 'http://localhost:4557');

        // Whitespace-only E2E_PORT is ignored
        rmSync(join(tempEnvDir, '.env'), { force: true });
        rmSync(join(tempEnvDir, '.env.local'), { force: true });
        delete process.env.E2E_BASE_URL;
        process.env.E2E_PORT = '   ';
        assert.equal(loadE2EEnv({ repoRoot: tempEnvDir }).baseUrl, 'http://localhost:3155');

        // Invalid non-empty E2E_PORT throws descriptively
        for (const badPort of ['abc', '0', '99999', '-1', '3155abc']) {
          process.env.E2E_PORT = badPort;
          assert.throws(() => loadE2EEnv({ repoRoot: tempEnvDir }), /Invalid E2E_PORT/);
        }
      } finally {
        rmSync(tempEnvDir, { recursive: true, force: true });
      }
    } finally {
      if (prevBaseUrl === undefined) {
        delete process.env.E2E_BASE_URL;
      } else {
        process.env.E2E_BASE_URL = prevBaseUrl;
      }
      if (prevPort === undefined) {
        delete process.env.E2E_PORT;
      } else {
        process.env.E2E_PORT = prevPort;
      }
    }

    let mode: 'foreign' | 'html' | 'healthy' | 'degraded' = 'foreign';
    let openSockets: Array<{ destroy: () => void }> = [];
    const server = createServer((req, res) => {
      if (req.url === '/api/health') {
        if (mode === 'foreign') {
          res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
          res.end(
            JSON.stringify({
              status: 'ok',
              timestamp: '2026-11-30T21:27:41.938Z',
              service: 'inv-pos-supabase-local',
            }),
          );
          return;
        }
        if (mode === 'html') {
          res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
          res.end('<html><body>OK</body></html>');
          return;
        }
        if (mode === 'healthy') {
          res.writeHead(200, { 'content-type': 'application/json' });
          res.end(
            JSON.stringify({
              status: 'ok',
              timestamp: '2026-11-30T21:27:41.938Z',
              database: 'connected',
              schema: 'bluewave_core',
            }),
          );
          return;
        }
        res.writeHead(503, { 'content-type': 'application/json' });
        res.end(
          JSON.stringify({
            status: 'degraded',
            timestamp: '2026-11-30T21:27:41.938Z',
            database: 'error',
            schema: 'bluewave_core',
          }),
        );
        return;
      }
      res.writeHead(404, { 'content-type': 'text/plain' });
      res.end('Not Found');
    });
    server.on('connection', (socket) => {
      openSockets.push(socket);
    });

    await new Promise<void>((resolveReady) => server.listen(0, '127.0.0.1', resolveReady));
    try {
      const addr = server.address();
      assert.ok(addr && typeof addr === 'object');
      const mockBaseUrl = `http://127.0.0.1:${addr.port}`;
      const client = createHttpClient({ baseUrl: mockBaseUrl, timeoutMs: 2000 });

      // 1. Foreign service on /api/health (e.g., inv-pos-supabase-local on :3055)
      mode = 'foreign';
      const foreignRes = await client.checkHealth(1500);
      assert.equal(foreignRes.status, 200);
      const foreignJson = foreignRes.json();
      assert.equal(isBluewaveHealthPayload(foreignJson), false);
      assert.equal(isBluewaveHealthyPayload(foreignJson), false);
      assert.equal(await client.isServerReachable(1500), false);
      const foreignProbe = await client.probeHealth(1500);
      assert.equal(foreignProbe.reachable, true);
      assert.equal(foreignProbe.isBluewave, false);
      assert.equal(foreignProbe.healthy, false);
      assert.equal(foreignProbe.status, 200);
      assert.equal(foreignProbe.reason, 'foreign_service:inv-pos-supabase-local');

      const cliForeign = await spawnAsync(process.execPath, [runnerPath, '--check-env', '--allow-offline'], {
        ...process.env,
        E2E_BASE_URL: mockBaseUrl,
      });
      assert.equal(cliForeign.status, 0, cliForeign.stderr);
      const cliForeignJson = JSON.parse(cliForeign.stdout) as {
        env: { baseUrl: string };
        services: {
          ssrReachable: boolean;
          healthOk: boolean;
          healthProbe: { isBluewave: boolean; service: string | null; reason: string | null };
        };
      };
      assert.equal(cliForeignJson.env.baseUrl, mockBaseUrl);
      assert.equal(cliForeignJson.services.ssrReachable, false);
      assert.equal(cliForeignJson.services.healthOk, false);
      assert.equal(cliForeignJson.services.healthProbe.isBluewave, false);
      assert.equal(cliForeignJson.services.healthProbe.service, 'inv-pos-supabase-local');
      assert.equal(cliForeignJson.services.healthProbe.reason, 'foreign_service:inv-pos-supabase-local');

      // 2. Non-JSON 200 HTML response
      mode = 'html';
      assert.equal(await client.isServerReachable(1500), false);
      const htmlProbe = await client.probeHealth(1500);
      assert.equal(htmlProbe.reachable, true);
      assert.equal(htmlProbe.isBluewave, false);
      assert.equal(htmlProbe.healthy, false);
      assert.equal(htmlProbe.reason, 'non_json_response');

      // 3. BlueWave healthy 200 response
      mode = 'healthy';
      const healthyRes = await client.checkHealth(1500);
      assert.equal(healthyRes.status, 200);
      const healthyJson = healthyRes.json();
      assert.equal(isBluewaveHealthPayload(healthyJson), true);
      assert.equal(isBluewaveHealthyPayload(healthyJson), true);
      assert.equal(await client.isServerReachable(1500), true);
      const healthyProbe = await client.probeHealth(1500);
      assert.equal(healthyProbe.reachable, true);
      assert.equal(healthyProbe.isBluewave, true);
      assert.equal(healthyProbe.healthy, true);
      assert.equal(healthyProbe.status, 200);
      assert.equal(healthyProbe.reason, null);

      const cliHealthy = await spawnAsync(process.execPath, [runnerPath, '--check-env', '--allow-offline'], {
        ...process.env,
        E2E_BASE_URL: mockBaseUrl,
      });
      assert.equal(cliHealthy.status, 0, cliHealthy.stderr);
      const cliHealthyJson = JSON.parse(cliHealthy.stdout) as {
        services: {
          ssrReachable: boolean;
          healthOk: boolean;
          healthProbe: { isBluewave: boolean; schema: string | null; database: string | null };
        };
      };
      assert.equal(cliHealthyJson.services.ssrReachable, true);
      assert.equal(cliHealthyJson.services.healthOk, true);
      assert.equal(cliHealthyJson.services.healthProbe.isBluewave, true);
      assert.equal(cliHealthyJson.services.healthProbe.schema, 'bluewave_core');
      assert.equal(cliHealthyJson.services.healthProbe.database, 'connected');

      // 4. BlueWave degraded 503 response
      mode = 'degraded';
      const degradedRes = await client.checkHealth(1500);
      assert.equal(degradedRes.status, 503);
      const degradedJson = degradedRes.json();
      assert.equal(isBluewaveHealthPayload(degradedJson), true);
      assert.equal(isBluewaveHealthyPayload(degradedJson), false);
      assert.equal(await client.isServerReachable(1500), true);
      const degradedProbe = await client.probeHealth(1500);
      assert.equal(degradedProbe.reachable, true);
      assert.equal(degradedProbe.isBluewave, true);
      assert.equal(degradedProbe.healthy, false);
      assert.equal(degradedProbe.status, 503);
      assert.equal(degradedProbe.reason, 'database_degraded');
    } finally {
      for (const s of openSockets) {
        s.destroy();
      }
      openSockets = [];
      await new Promise<void>((resolveClose) => server.close(() => resolveClose()));
    }
  });
});
