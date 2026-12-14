import fs from 'node:fs'
import path from 'node:path'
import { Client } from 'pg'

const ALLOWED_SEEDS = new Set(['none', 'foundation', 'full'])
const FALLBACK_NETWORK_CODES = new Set([
  'ENOTFOUND',
  'EAI_AGAIN',
  'ENETUNREACH',
  'EHOSTUNREACH',
])
const REQUIRED_EXTENSIONS = ['btree_gist', 'pgcrypto', 'uuid-ossp', 'pgmq', 'pg_cron']
const SECTION_15_REGEX =
  /-- =+\r?\n-- 15\. SAMPLE PUBLIC CUSTOMER REFERENCES[\s\S]*?(?=-- =+\r?\n-- 16\.)/
const SECTION_19_REGEX =
  /-- =+\r?\n-- 19\. DEFAULT PLATFORM SYSTEM ADMINISTRATOR[\s\S]*$/

function parseCliArgs(argv) {
  let envFile = null
  let seed = 'none'
  let dryRun = false

  for (const arg of argv) {
    if (arg.startsWith('--env-file=')) {
      envFile = arg.slice('--env-file='.length).trim()
    } else if (arg.startsWith('--seed=')) {
      seed = arg.slice('--seed='.length).trim()
    } else if (arg === '--dry-run') {
      dryRun = true
    } else {
      throw new Error(`Unknown CLI argument: ${arg}`)
    }
  }

  if (!envFile) {
    throw new Error('Missing required flag: --env-file=<path> (e.g., --env-file=tests/.env.production)')
  }
  if (!ALLOWED_SEEDS.has(seed)) {
    throw new Error(`Invalid --seed=${seed}. Expected one of: none, foundation, full`)
  }

  return {
    envFile: path.resolve(process.cwd(), envFile),
    seed,
    dryRun,
  }
}

function parseEnvFile(filePath) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Environment file not found: ${filePath}`)
  }

  const parsed = {}
  const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/)

  for (const rawLine of lines) {
    const line = rawLine.trim()
    if (!line || line.startsWith('#')) continue
    const match = rawLine.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/)
    if (!match) continue

    let value = match[2].trim()
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1)
    }
    parsed[match[1]] = value
  }

  return parsed
}

function deriveSessionPoolerUrl(databaseUrl) {
  const url = new URL(databaseUrl)
  if (url.hostname.endsWith('.pooler.supabase.com') && url.port === '6543') {
    url.port = '5432'
    url.searchParams.delete('pgbouncer')
  }
  return url.toString()
}

function formatSafeEndpoint(connectionString) {
  const url = new URL(connectionString)
  const dbName = url.pathname.replace(/^\//, '') || 'postgres'
  return `${url.hostname}:${url.port || '5432'}/${dbName}`
}

function buildSslConfig(connectionString, env) {
  const { hostname } = new URL(connectionString)
  if (hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1') {
    return false
  }
  const caPath = env.PGSSLROOTCERT ?? process.env.PGSSLROOTCERT
  const ca = caPath && fs.existsSync(caPath) ? fs.readFileSync(caPath, 'utf8') : undefined
  if (env.PGSSL_INSECURE_ALLOW_SELF_SIGNED === 'true') {
    console.warn('WARNING: PGSSL_INSECURE_ALLOW_SELF_SIGNED=true disables TLS certificate verification.')
    return { rejectUnauthorized: false, ...(ca ? { ca } : {}) }
  }
  return { rejectUnauthorized: true, ...(ca ? { ca } : {}) }
}

async function openClient(connectionString, env) {
  const client = new Client({
    connectionString,
    ssl: buildSslConfig(connectionString, env),
    connectionTimeoutMillis: 10000,
  })
  client.on('notice', (notice) => {
    console.log(`[PG NOTICE] ${notice.message}`)
  })
  await client.connect()
  return client
}

async function connectSessionClient(env) {
  const directUrl = env.DIRECT_URL
  const databaseUrl = env.DATABASE_URL

  if (!directUrl && !databaseUrl) {
    throw new Error('Neither DIRECT_URL nor DATABASE_URL is defined in env file')
  }

  if (directUrl) {
    try {
      const client = await openClient(directUrl, env)
      console.log(`Connected via DIRECT_URL (${formatSafeEndpoint(directUrl)})`)
      return client
    } catch (error) {
      if (!FALLBACK_NETWORK_CODES.has(error?.code) || !databaseUrl) {
        throw error
      }
      console.log(
        `DIRECT_URL unreachable (${error.code} on ${formatSafeEndpoint(directUrl)}); falling back to Supavisor Session Pooler...`,
      )
    }
  }

  const sessionUrl = deriveSessionPoolerUrl(databaseUrl)
  const client = await openClient(sessionUrl, env)
  console.log(`Connected via Session Pooler (${formatSafeEndpoint(sessionUrl)})`)
  return client
}

function buildSeedSql(seedPath, seedMode) {
  const rawSeed = fs.readFileSync(seedPath, 'utf8')
  if (seedMode === 'full') {
    const devSeedPath = path.resolve(path.dirname(seedPath), 'seed.dev.sql')
    if (fs.existsSync(devSeedPath)) {
      return `${rawSeed}\n\n${fs.readFileSync(devSeedPath, 'utf8')}`
    }
    return rawSeed
  }

  if (!SECTION_15_REGEX.test(rawSeed)) {
    throw new Error('Could not locate Section 15 marker in supabase/seed.sql for foundation strip')
  }

  return rawSeed
    .replace(SECTION_15_REGEX, '-- [Section 15 omitted by --seed=foundation]\n\n')
    .replace(SECTION_19_REGEX, '-- [Section 19 omitted by --seed=foundation]\n')
}

async function inspectDatabaseState(client) {
  const infoRes = await client.query(
    "SELECT version(), current_database(), current_user, current_setting('statement_timeout') AS statement_timeout",
  )
  const pubRes = await client.query(
    "SELECT count(*)::int AS cnt FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'",
  )
  const bwTablesRes = await client.query(
    "SELECT table_type, count(*)::int AS cnt FROM information_schema.tables WHERE table_schema = 'bluewave_core' GROUP BY table_type",
  )
  const bwFuncsRes = await client.query(
    "SELECT count(*)::int AS cnt FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'bluewave_core'",
  )
  const bwPoliciesRes = await client.query(
    "SELECT count(*)::int AS cnt FROM pg_policies WHERE schemaname = 'bluewave_core'",
  )
  const extRes = await client.query(
    'SELECT extname FROM pg_extension WHERE extname = ANY($1::text[]) ORDER BY extname',
    [REQUIRED_EXTENSIONS],
  )

  const bwCounts = { tables: 0, views: 0 }
  for (const row of bwTablesRes.rows) {
    if (row.table_type === 'BASE TABLE') bwCounts.tables = row.cnt
    if (row.table_type === 'VIEW') bwCounts.views = row.cnt
  }

  const installedExts = extRes.rows.map((r) => r.extname)
  const missingExts = REQUIRED_EXTENSIONS.filter((ext) => !installedExts.includes(ext))

  return {
    ...infoRes.rows[0],
    publicTables: pubRes.rows[0].cnt,
    bluewaveTables: bwCounts.tables,
    bluewaveViews: bwCounts.views,
    bluewaveFunctions: bwFuncsRes.rows[0].cnt,
    bluewavePolicies: bwPoliciesRes.rows[0].cnt,
    installedExts,
    missingExts,
  }
}

async function executeSqlFileInTx(client, label, sql) {
  const startedAt = Date.now()
  await client.query('BEGIN')
  try {
    await client.query(sql)
    await client.query('COMMIT')
    const elapsedMs = Date.now() - startedAt
    console.log(`  [OK] ${label} (${elapsedMs}ms)`)
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {})
    console.error(`  [FAIL] ${label}`)
    console.error(
      JSON.stringify(
        {
          code: error?.code ?? null,
          message: error?.message ?? String(error),
          detail: error?.detail ?? null,
          where: error?.where ?? null,
          position: error?.position ?? null,
        },
        null,
        2,
      ),
    )
    throw error
  }
}

async function main() {
  const { envFile, seed, dryRun } = parseCliArgs(process.argv.slice(2))
  const env = parseEnvFile(envFile)

  const migrationsDir = path.resolve(process.cwd(), 'supabase/migrations')
  const seedPath = path.resolve(process.cwd(), 'supabase/seed.sql')
  const migrationFiles = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort()

  if (migrationFiles.length === 0) {
    throw new Error(`No .sql migration files found in ${migrationsDir}`)
  }

  const client = await connectSessionClient(env)
  try {
    const preflight = await inspectDatabaseState(client)
    console.log('Pre-flight check:')
    console.log(`  PG version: ${preflight.version}`)
    console.log(
      `  Database: ${preflight.current_database} | User: ${preflight.current_user} | statement_timeout: ${preflight.statement_timeout}`,
    )
    console.log(`  public base tables: ${preflight.publicTables}`)
    console.log(
      `  bluewave_core: ${preflight.bluewaveTables} tables, ${preflight.bluewaveViews} views, ${preflight.bluewaveFunctions} functions, ${preflight.bluewavePolicies} policies`,
    )
    console.log(`  Installed required extensions: ${preflight.installedExts.join(', ')}`)
    if (preflight.missingExts.length > 0) {
      throw new Error(`Missing required extensions: ${preflight.missingExts.join(', ')}`)
    }

    console.log(`Planned migrations (${migrationFiles.length}):`)
    for (const file of migrationFiles) {
      console.log(`  - ${file}`)
    }
    console.log(`Seed mode: ${seed}`)
    if (seed !== 'none') {
      console.log('  - Post-seed pass: 0022_i18n_arabic_egyptian_translations.sql')
    }

    if (dryRun) {
      console.log('Dry-run complete. No changes were executed.')
      return
    }

    console.log('Executing migrations...')
    for (const file of migrationFiles) {
      const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8')
      await executeSqlFileInTx(client, file, sql)
    }

    if (seed !== 'none') {
      console.log(`Executing seed (--seed=${seed})...`)
      const seedSql = buildSeedSql(seedPath, seed)
      await executeSqlFileInTx(client, `supabase/seed.sql (${seed})`, seedSql)

      const i18nFile = '0022_i18n_arabic_egyptian_translations.sql'
      const i18nSql = fs.readFileSync(path.join(migrationsDir, i18nFile), 'utf8')
      await executeSqlFileInTx(client, `${i18nFile} (post-seed i18n pass)`, i18nSql)
    }

    await client.query("NOTIFY pgrst, 'reload config'; NOTIFY pgrst, 'reload schema';")
    console.log('Sent PostgREST config & schema reload notifications.')

    const postflight = await inspectDatabaseState(client)
    console.log('Post-flight summary:')
    console.log(`  public base tables: ${postflight.publicTables} (baseline: ${preflight.publicTables})`)
    console.log(
      `  bluewave_core: ${postflight.bluewaveTables} tables, ${postflight.bluewaveViews} views, ${postflight.bluewaveFunctions} functions, ${postflight.bluewavePolicies} policies`,
    )
  } finally {
    await client.end().catch(() => {})
  }
}

main().catch((error) => {
  console.error('Schema push aborted:', error?.message ?? error)
  process.exit(1)
})
