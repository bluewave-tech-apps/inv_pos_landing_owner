#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { dirname, extname, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const e2eDir = fileURLToPath(new URL('.', import.meta.url));
const repoRoot = resolve(e2eDir, '../..');

const REGISTER_HOOKS_SOURCE = `
import { existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { dirname, extname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (
      (specifier.startsWith('./') || specifier.startsWith('../')) &&
      !extname(specifier) &&
      context.parentURL &&
      context.parentURL.startsWith('file:')
    ) {
      const parentDir = dirname(fileURLToPath(context.parentURL));
      const tsCandidate = resolve(parentDir, specifier + '.ts');
      if (existsSync(tsCandidate)) {
        return nextResolve(pathToFileURL(tsCandidate).href, context);
      }
      const indexCandidate = resolve(parentDir, specifier, 'index.ts');
      if (existsSync(indexCandidate)) {
        return nextResolve(pathToFileURL(indexCandidate).href, context);
      }
    }
    return nextResolve(specifier, context);
  },
});
`;

function registerExtensionlessTsHooks() {
  registerHooks({
    resolve(specifier, context, nextResolve) {
      if (
        (specifier.startsWith('./') || specifier.startsWith('../')) &&
        !extname(specifier) &&
        context.parentURL &&
        context.parentURL.startsWith('file:')
      ) {
        const parentDir = dirname(fileURLToPath(context.parentURL));
        const tsCandidate = resolve(parentDir, `${specifier}.ts`);
        if (existsSync(tsCandidate)) {
          return nextResolve(pathToFileURL(tsCandidate).href, context);
        }
        const indexCandidate = resolve(parentDir, specifier, 'index.ts');
        if (existsSync(indexCandidate)) {
          return nextResolve(pathToFileURL(indexCandidate).href, context);
        }
      }
      return nextResolve(specifier, context);
    },
  });
}

function collectFiles(dir, predicate) {
  if (!existsSync(dir)) {
    return [];
  }
  const results = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const fullPath = resolve(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === '.git' || entry.name === 'dist') {
        continue;
      }
      results.push(...collectFiles(fullPath, predicate));
    } else if (entry.isFile() && predicate(fullPath)) {
      results.push(fullPath);
    }
  }
  return results.sort();
}

function resolveVitestCliPath() {
  const candidates = [
    resolve(repoRoot, 'node_modules/vitest/vitest.mjs'),
    resolve(repoRoot, 'node_modules/.pnpm/node_modules/vitest/vitest.mjs'),
  ];
  for (const c of candidates) {
    if (existsSync(c)) {
      return c;
    }
  }
  return null;
}

function resolveTargetForTier(tier) {
  switch (tier) {
    case 'self':
      return resolve(e2eDir, 'self-check.e2e.test.ts');
    case '1':
      return resolve(e2eDir, 'tier1');
    case '2':
      return resolve(e2eDir, 'tier2');
    case '3':
      return resolve(e2eDir, 'tier3');
    case '4':
      return resolve(e2eDir, 'tier4');
    case 'all':
      return e2eDir;
    default:
      throw new Error(`Invalid --tier="${tier}". Expected one of: self, 1, 2, 3, 4, all`);
  }
}

function extractTestTitles(source) {
  const titles = [];
  const re = /\b(?:itFn|it|test)\s*\(\s*(['"`])((?:\\.|(?!\1).)*)\1/g;
  let match;
  while ((match = re.exec(source)) !== null) {
    titles.push(match[2]);
  }
  return titles;
}

function findPlaceholderCalls(source) {
  const matches = source.match(/\b(?:test|it)\.(?:skip|todo)\s*\(/g);
  return matches ?? [];
}

function discoverTests(tier) {
  const target = resolveTargetForTier(tier);
  if (!existsSync(target)) {
    return [];
  }
  const files = target.endsWith('.ts')
    ? [target]
    : collectFiles(target, (p) => p.endsWith('.test.ts') || p.endsWith('.e2e.test.ts'));

  return files.map((filePath) => {
    const content = readFileSync(filePath, 'utf8');
    return {
      file: relative(repoRoot, filePath).replace(/\\/g, '/'),
      absPath: filePath,
      tests: extractTestTitles(content),
      placeholders: findPlaceholderCalls(content),
    };
  });
}

function validateAllTypeScriptSyntax() {
  const tsFiles = collectFiles(e2eDir, (p) => p.endsWith('.ts'));
  const errors = [];

  for (const filePath of tsFiles) {
    const rel = relative(repoRoot, filePath).replace(/\\/g, '/');
    const source = readFileSync(filePath, 'utf8');

    try {
      stripTypeScriptTypes(source, { mode: 'strip', sourceUrl: rel });
    } catch (err) {
      errors.push(`${rel}: erasable TS strip failed — ${err instanceof Error ? err.message : String(err)}`);
    }

    if (
      /(?:from|import)\s+['"][^'"]*src\//.test(source) ||
      /(?:import|require)\s*\(\s*['"][^'"]*src\//.test(source)
    ) {
      errors.push(`${rel}: forbidden src/ import detected (must stay opaque-box)`);
    }

    const relativeExtImports = source.match(/from\s+['"]\.\.?\/[^'"]+\.(?:ts|tsx|mts)['"]/g);
    if (relativeExtImports) {
      errors.push(`${rel}: relative imports must be extensionless (found ${relativeExtImports.join(', ')})`);
    }

    if (filePath.endsWith('.test.ts')) {
      const placeholders = findPlaceholderCalls(source);
      if (placeholders.length > 0) {
        errors.push(`${rel}: forbidden test placeholders found (${placeholders.join(', ')})`);
      }
    }
  }

  return { fileCount: tsFiles.length, errors };
}

function runSelfCheckWithNodeTest() {
  const selfCheckPath = resolve(e2eDir, 'self-check.e2e.test.ts');
  const dataImportUrl = `data:text/javascript;base64,${Buffer.from(REGISTER_HOOKS_SOURCE, 'utf8').toString('base64')}`;
  const res = spawnSync(
    process.execPath,
    ['--no-warnings', `--import=${dataImportUrl}`, '--test', selfCheckPath],
    {
      cwd: repoRoot,
      stdio: 'inherit',
      env: process.env,
    },
  );
  return res.status ?? 1;
}

function runWithVitest(args) {
  const vitestCli = resolveVitestCliPath();
  if (!vitestCli) {
    return null;
  }
  const configPath = resolve(e2eDir, 'vitest.e2e.config.ts');
  const res = spawnSync(process.execPath, [vitestCli, ...args, '--config', configPath], {
    cwd: repoRoot,
    stdio: 'inherit',
    env: process.env,
  });
  return res.status ?? 1;
}

async function runCheckEnv(allowOffline) {
  registerExtensionlessTsHooks();
  const { loadE2EEnv, toSafeEnvSummary } = await import('./helpers/env.ts');
  const { createHttpClient } = await import('./helpers/http.ts');
  const { createDbClient } = await import('./helpers/db.ts');
  const { isPlaywrightAvailable } = await import('./helpers/playwright.ts');

  const env = loadE2EEnv();
  const safeSummary = toSafeEnvSummary(env);
  const http = createHttpClient({ env });
  const db = createDbClient(env);

  const healthProbe = await http.probeHealth(2000);
  const ssrReachable = healthProbe.isBluewave;
  const healthOk = healthProbe.healthy;

  let kongAuthStatus = 0;
  try {
    const authRes = await fetch(`${env.supabaseUrl}/auth/v1/health`, {
      headers: env.supabaseAnonKey ? { apikey: env.supabaseAnonKey } : {},
    });
    kongAuthStatus = authRes.status;
  } catch {
    kongAuthStatus = 0;
  }

  const postgresReachable = await db.isPostgresReachable();
  const bluewaveCoreReady = postgresReachable ? await db.isBluewaveCoreReady() : false;
  const postgrestPublicExposed = await db.isPostgrestSchemaExposed('public');
  const postgrestBluewaveExposed = await db.isPostgrestSchemaExposed('bluewave_core');

  let publicInvariant = { publicTableCount: -1, prismaMigrationsCount: -1, bluewaveMigrationsInPublic: -1, intact: false };
  if (postgresReachable) {
    try {
      publicInvariant = await db.getPublicSchemaInvariant();
    } catch {
      publicInvariant = { publicTableCount: -1, prismaMigrationsCount: -1, bluewaveMigrationsInPublic: -1, intact: false };
    }
  }

  await db.close();

  const vitestCli = resolveVitestCliPath();
  let pgInstalled = false;
  try {
    await import('pg');
    pgInstalled = true;
  } catch {
    pgInstalled = false;
  }
  const playwrightInstalled = await isPlaywrightAvailable();

  const report = {
    env: safeSummary,
    services: {
      ssrReachable,
      healthOk,
      healthProbe: {
        url: `${env.baseUrl}/api/health`,
        status: healthProbe.status,
        isBluewave: healthProbe.isBluewave,
        schema: healthProbe.payload?.schema ?? null,
        database: healthProbe.payload?.database ?? null,
        service: healthProbe.payload?.service ?? null,
        reason: healthProbe.reason,
      },
      kongAuthReachable: kongAuthStatus >= 200 && kongAuthStatus < 300,
      kongAuthStatus,
      postgresReachable,
      bluewaveCoreReady,
      postgrestPublicExposed,
      postgrestBluewaveExposed,
      publicSchemaInvariant: publicInvariant,
    },
    tooling: {
      nodeVersion: process.version,
      vitestInstalled: Boolean(vitestCli),
      pgInstalled,
      playwrightInstalled,
      sqlFallback: pgInstalled ? 'pg' : `docker exec ${env.dbContainerName} psql`,
    },
  };

  console.log(JSON.stringify(report, null, 2));

  const coreReady =
    ssrReachable &&
    healthOk &&
    postgresReachable &&
    bluewaveCoreReady &&
    postgrestBluewaveExposed &&
    publicInvariant.intact;

  if (coreReady || allowOffline) {
    return 0;
  }
  return 1;
}

function parseCliArgs(argv) {
  let dryRun = false;
  let list = false;
  let checkEnv = false;
  let allowOffline = false;
  let skipExec = false;
  let tier = null;

  for (const arg of argv) {
    if (arg === '--dry-run') {
      dryRun = true;
    } else if (arg === '--list') {
      list = true;
    } else if (arg === '--check-env') {
      checkEnv = true;
    } else if (arg === '--allow-offline') {
      allowOffline = true;
    } else if (arg === '--skip-exec') {
      skipExec = true;
    } else if (arg.startsWith('--tier=')) {
      tier = arg.slice('--tier='.length);
    } else if (arg === '--help' || arg === '-h') {
      console.log(
        [
          'Usage: node tests/e2e/run-e2e.mjs [options]',
          '  --dry-run          Validate erasable TS syntax, discover tests, and run self-check',
          '  --list             List discovered test files and titles',
          '  --check-env        Probe env vars, SSR server, Kong, PostgREST, and Postgres',
          '  --allow-offline    Exit 0 from --check-env even when SSR/DB migrations are not up yet',
          '  --tier=<name>      One of: self | 1 | 2 | 3 | 4 | all',
          '  --skip-exec        Skip self-check execution during --dry-run',
        ].join('\n'),
      );
      process.exit(0);
    } else {
      throw new Error(`Unknown CLI flag: ${arg}`);
    }
  }

  return { dryRun, list, checkEnv, allowOffline, skipExec, tier };
}

async function main() {
  const args = parseCliArgs(process.argv.slice(2));

  if (args.checkEnv) {
    const code = await runCheckEnv(args.allowOffline);
    process.exit(code);
  }

  if (args.list) {
    const tier = args.tier ?? 'all';
    const discovered = discoverTests(tier);
    const vitestPresent = Boolean(resolveVitestCliPath());
    console.log(
      JSON.stringify(
        {
          tier,
          runner: vitestPresent ? 'vitest' : 'node:test',
          filesCount: discovered.length,
          testsCount: discovered.reduce((sum, item) => sum + item.tests.length, 0),
          files: discovered.map((d) => ({
            file: d.file,
            tests: d.tests,
          })),
        },
        null,
        2,
      ),
    );
    process.exit(0);
  }

  if (args.dryRun) {
    const syntax = validateAllTypeScriptSyntax();
    if (syntax.errors.length > 0) {
      console.error('E2E syntax/policy validation failed:');
      for (const err of syntax.errors) {
        console.error(`  - ${err}`);
      }
      process.exit(1);
    }

    const tier = args.tier ?? 'self';
    const discovered = discoverTests(tier);
    console.log(
      `[dry-run] Validated ${syntax.fileCount} TS files (erasable TS + extensionless imports + zero placeholders). Discovered ${discovered.length} test file(s) for tier=${tier}.`,
    );

    if (args.skipExec || process.env.E2E_SKIP_SELF_EXEC === '1') {
      console.log('[dry-run] Skipping self-check execution (E2E_SKIP_SELF_EXEC=1 / --skip-exec).');
      process.exit(0);
    }

    const vitestStatus = runWithVitest(['run', 'tests/e2e/self-check.e2e.test.ts']);
    if (vitestStatus !== null) {
      process.exit(vitestStatus);
    }
    const nodeStatus = runSelfCheckWithNodeTest();
    process.exit(nodeStatus);
  }

  const tier = args.tier ?? 'all';
  const target = resolveTargetForTier(tier);
  const vitestTarget = relative(repoRoot, target).replace(/\\/g, '/');

  if (tier === 'self') {
    const vitestStatus = runWithVitest(['run', vitestTarget]);
    if (vitestStatus !== null) {
      process.exit(vitestStatus);
    }
    process.exit(runSelfCheckWithNodeTest());
  }

  const vitestStatus = runWithVitest(['run', vitestTarget]);
  if (vitestStatus !== null) {
    process.exit(vitestStatus);
  }

  console.error(
    `[run-e2e] Vitest is not installed in node_modules yet (awaiting M1 T001/T004 pnpm install). Use --dry-run, --list, --tier=self, or --check-env --allow-offline.`,
  );
  process.exit(1);
}

main().catch((err) => {
  console.error(`[run-e2e] Fatal error: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
