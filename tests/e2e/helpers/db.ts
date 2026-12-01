import { spawn } from 'node:child_process';
import { loadE2EEnv } from './env';
import type { E2EEnv } from './env';

export type DbAuthRole = 'anon' | 'authenticated' | 'service_role';

export interface RestQueryOptions {
  role?: DbAuthRole;
  jwt?: string;
  schema?: 'bluewave_core' | 'public';
  headers?: Record<string, string>;
  prefer?: string;
}

export interface RestResponse<T = unknown> {
  status: number;
  ok: boolean;
  data: T | null;
  error: { message?: string; code?: string; details?: string; hint?: string } | null;
  count: number | null;
}

export interface PublicSchemaInvariant {
  publicTableCount: number;
  prismaMigrationsCount: number;
  bluewaveMigrationsInPublic: number;
  intact: boolean;
}

export interface DbClient {
  restSelect<T = Record<string, unknown>>(
    table: string,
    queryString?: string,
    opts?: RestQueryOptions,
  ): Promise<RestResponse<T[]>>;
  restInsert<T = Record<string, unknown>>(
    table: string,
    rows: Record<string, unknown> | Record<string, unknown>[],
    opts?: RestQueryOptions,
  ): Promise<RestResponse<T[]>>;
  restUpdate<T = Record<string, unknown>>(
    table: string,
    filterQuery: string,
    patch: Record<string, unknown>,
    opts?: RestQueryOptions,
  ): Promise<RestResponse<T[]>>;
  restDelete<T = Record<string, unknown>>(
    table: string,
    filterQuery: string,
    opts?: RestQueryOptions,
  ): Promise<RestResponse<T[]>>;
  restRpc<T = unknown>(
    fnName: string,
    params?: Record<string, unknown>,
    opts?: RestQueryOptions,
  ): Promise<RestResponse<T>>;
  querySql<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  execSql(sql: string): Promise<void>;
  queryAsRole<T = Record<string, unknown>>(
    role: 'anon' | 'authenticated',
    authUid: string | null,
    sql: string,
  ): Promise<T[]>;
  isPostgresReachable(): Promise<boolean>;
  isBluewaveCoreReady(): Promise<boolean>;
  isPostgrestSchemaExposed(schema?: string): Promise<boolean>;
  getPublicSchemaInvariant(): Promise<PublicSchemaInvariant>;
  close(): Promise<void>;
}

interface PgClientLike {
  query(sql: string, params?: unknown[]): Promise<{ rows: unknown[] }>;
  release(): void;
}

interface PgPoolLike {
  query(sql: string, params?: unknown[]): Promise<{ rows: unknown[] }>;
  connect(): Promise<PgClientLike>;
  end(): Promise<void>;
}

function formatSqlLiteral(val: unknown): string {
  if (val === null || val === undefined) {
    return 'NULL';
  }
  if (typeof val === 'boolean') {
    return val ? 'TRUE' : 'FALSE';
  }
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) {
      throw new Error('Cannot serialize non-finite number to SQL literal');
    }
    return String(val);
  }
  if (typeof val === 'bigint') {
    return val.toString();
  }
  if (val instanceof Date) {
    if (Number.isNaN(val.getTime())) {
      throw new Error('Cannot serialize invalid Date to SQL literal');
    }
    return `'${val.toISOString()}'::timestamptz`;
  }
  if (typeof val === 'string') {
    return `'${val.replace(/'/g, "''")}'`;
  }
  if (typeof val === 'object') {
    return `'${JSON.stringify(val).replace(/'/g, "''")}'::jsonb`;
  }
  throw new Error(`Unsupported SQL parameter type: ${typeof val}`);
}

export function interpolateSqlParams(sql: string, params: unknown[]): string {
  if (params.length === 0) {
    return sql;
  }

  let out = '';
  let i = 0;
  let inSingleQuote = false;
  let inEscapeString = false;
  let inDoubleQuote = false;
  let inLineComment = false;
  let blockCommentDepth = 0;
  let dollarTag: string | null = null;

  while (i < sql.length) {
    const ch = sql[i]!;
    const next = sql[i + 1];

    if (inLineComment) {
      out += ch;
      if (ch === '\n') {
        inLineComment = false;
      }
      i += 1;
      continue;
    }

    if (blockCommentDepth > 0) {
      if (ch === '/' && next === '*') {
        out += '/*';
        blockCommentDepth += 1;
        i += 2;
        continue;
      }
      if (ch === '*' && next === '/') {
        out += '*/';
        blockCommentDepth -= 1;
        i += 2;
        continue;
      }
      out += ch;
      i += 1;
      continue;
    }

    if (dollarTag !== null) {
      if (sql.startsWith(dollarTag, i)) {
        out += dollarTag;
        i += dollarTag.length;
        dollarTag = null;
        continue;
      }
      out += ch;
      i += 1;
      continue;
    }

    if (inEscapeString) {
      if (ch === '\\' && next !== undefined) {
        out += ch + next;
        i += 2;
        continue;
      }
      if (ch === "'" && next === "'") {
        out += "''";
        i += 2;
        continue;
      }
      out += ch;
      if (ch === "'") {
        inEscapeString = false;
      }
      i += 1;
      continue;
    }

    if (inSingleQuote) {
      out += ch;
      if (ch === "'" && next === "'") {
        out += "'";
        i += 2;
        continue;
      }
      if (ch === "'") {
        inSingleQuote = false;
      }
      i += 1;
      continue;
    }

    if (inDoubleQuote) {
      out += ch;
      if (ch === '"' && next === '"') {
        out += '"';
        i += 2;
        continue;
      }
      if (ch === '"') {
        inDoubleQuote = false;
      }
      i += 1;
      continue;
    }

    if (ch === '-' && next === '-') {
      inLineComment = true;
      out += '--';
      i += 2;
      continue;
    }

    if (ch === '/' && next === '*') {
      blockCommentDepth = 1;
      out += '/*';
      i += 2;
      continue;
    }

    if ((ch === 'E' || ch === 'e') && next === "'" && (i === 0 || !/[A-Za-z0-9_$]/.test(sql[i - 1]!))) {
      inEscapeString = true;
      out += `${ch}'`;
      i += 2;
      continue;
    }

    if (ch === "'") {
      inSingleQuote = true;
      out += ch;
      i += 1;
      continue;
    }

    if (ch === '"') {
      inDoubleQuote = true;
      out += ch;
      i += 1;
      continue;
    }

    if (ch === '$') {
      const paramMatch = sql.slice(i).match(/^\$(\d+)\b/);
      if (paramMatch && paramMatch[1]) {
        const idx = Number.parseInt(paramMatch[1], 10) - 1;
        if (idx < 0 || idx >= params.length) {
          throw new Error(`SQL parameter $${idx + 1} out of bounds (${params.length} provided)`);
        }
        out += formatSqlLiteral(params[idx]);
        i += paramMatch[0].length;
        continue;
      }

      const tagMatch = sql.slice(i).match(/^\$(?:[A-Za-z_][A-Za-z0-9_]*)?\$/);
      if (tagMatch) {
        dollarTag = tagMatch[0];
        out += dollarTag;
        i += dollarTag.length;
        continue;
      }
    }

    out += ch;
    i += 1;
  }

  return out;
}

export function stripTrailingSemicolon(sql: string): string {
  let i = 0;
  let lastNonSemiCodeEnd = 0;
  let inSingleQuote = false;
  let inEscapeString = false;
  let inDoubleQuote = false;
  let inLineComment = false;
  let blockCommentDepth = 0;
  let dollarTag: string | null = null;

  while (i < sql.length) {
    const ch = sql[i]!;
    const next = sql[i + 1];

    if (inLineComment) {
      if (ch === '\n') {
        inLineComment = false;
      }
      i += 1;
      continue;
    }

    if (blockCommentDepth > 0) {
      if (ch === '/' && next === '*') {
        blockCommentDepth += 1;
        i += 2;
        continue;
      }
      if (ch === '*' && next === '/') {
        blockCommentDepth -= 1;
        i += 2;
        continue;
      }
      i += 1;
      continue;
    }

    if (dollarTag !== null) {
      if (sql.startsWith(dollarTag, i)) {
        i += dollarTag.length;
        dollarTag = null;
        lastNonSemiCodeEnd = i;
        continue;
      }
      i += 1;
      continue;
    }

    if (inEscapeString) {
      if (ch === '\\' && next !== undefined) {
        i += 2;
        continue;
      }
      if (ch === "'" && next === "'") {
        i += 2;
        continue;
      }
      i += 1;
      if (ch === "'") {
        inEscapeString = false;
        lastNonSemiCodeEnd = i;
      }
      continue;
    }

    if (inSingleQuote) {
      if (ch === "'" && next === "'") {
        i += 2;
        continue;
      }
      i += 1;
      if (ch === "'") {
        inSingleQuote = false;
        lastNonSemiCodeEnd = i;
      }
      continue;
    }

    if (inDoubleQuote) {
      if (ch === '"' && next === '"') {
        i += 2;
        continue;
      }
      i += 1;
      if (ch === '"') {
        inDoubleQuote = false;
        lastNonSemiCodeEnd = i;
      }
      continue;
    }

    if (ch === '-' && next === '-') {
      inLineComment = true;
      i += 2;
      continue;
    }

    if (ch === '/' && next === '*') {
      blockCommentDepth = 1;
      i += 2;
      continue;
    }

    if ((ch === 'E' || ch === 'e') && next === "'" && (i === 0 || !/[A-Za-z0-9_$]/.test(sql[i - 1]!))) {
      inEscapeString = true;
      i += 2;
      continue;
    }

    if (ch === "'") {
      inSingleQuote = true;
      i += 1;
      continue;
    }

    if (ch === '"') {
      inDoubleQuote = true;
      i += 1;
      continue;
    }

    if (ch === '$') {
      const tagMatch = sql.slice(i).match(/^\$(?:[A-Za-z_][A-Za-z0-9_]*)?\$/);
      if (tagMatch) {
        dollarTag = tagMatch[0];
        i += dollarTag.length;
        continue;
      }
    }

    i += 1;
    if (!/\s/.test(ch) && ch !== ';') {
      lastNonSemiCodeEnd = i;
    }
  }

  return sql.slice(0, lastNonSemiCodeEnd).trim();
}

function stripSqlCommentsAndLiterals(sql: string): string {
  let out = '';
  let i = 0;
  let inSingleQuote = false;
  let inEscapeString = false;
  let inDoubleQuote = false;
  let inLineComment = false;
  let blockCommentDepth = 0;
  let dollarTag: string | null = null;

  while (i < sql.length) {
    const ch = sql[i]!;
    const next = sql[i + 1];

    if (inLineComment) {
      if (ch === '\n') {
        inLineComment = false;
        out += '\n';
      }
      i += 1;
      continue;
    }

    if (blockCommentDepth > 0) {
      if (ch === '/' && next === '*') {
        blockCommentDepth += 1;
        i += 2;
        continue;
      }
      if (ch === '*' && next === '/') {
        blockCommentDepth -= 1;
        i += 2;
        if (blockCommentDepth === 0) {
          out += ' ';
        }
        continue;
      }
      i += 1;
      continue;
    }

    if (dollarTag !== null) {
      if (sql.startsWith(dollarTag, i)) {
        i += dollarTag.length;
        dollarTag = null;
        out += ' ';
        continue;
      }
      i += 1;
      continue;
    }

    if (inEscapeString) {
      if (ch === '\\' && next !== undefined) {
        i += 2;
        continue;
      }
      if (ch === "'" && next === "'") {
        i += 2;
        continue;
      }
      i += 1;
      if (ch === "'") {
        inEscapeString = false;
        out += ' ';
      }
      continue;
    }

    if (inSingleQuote) {
      if (ch === "'" && next === "'") {
        i += 2;
        continue;
      }
      i += 1;
      if (ch === "'") {
        inSingleQuote = false;
        out += ' ';
      }
      continue;
    }

    if (inDoubleQuote) {
      if (ch === '"' && next === '"') {
        i += 2;
        continue;
      }
      i += 1;
      if (ch === '"') {
        inDoubleQuote = false;
        out += ' ';
      }
      continue;
    }

    if (ch === '-' && next === '-') {
      inLineComment = true;
      out += ' ';
      i += 2;
      continue;
    }

    if (ch === '/' && next === '*') {
      blockCommentDepth = 1;
      i += 2;
      continue;
    }

    if ((ch === 'E' || ch === 'e') && next === "'" && (i === 0 || !/[A-Za-z0-9_$]/.test(sql[i - 1]!))) {
      inEscapeString = true;
      i += 2;
      continue;
    }

    if (ch === "'") {
      inSingleQuote = true;
      i += 1;
      continue;
    }

    if (ch === '"') {
      inDoubleQuote = true;
      i += 1;
      continue;
    }

    if (ch === '$') {
      const tagMatch = sql.slice(i).match(/^\$(?:[A-Za-z_][A-Za-z0-9_]*)?\$/);
      if (tagMatch) {
        dollarTag = tagMatch[0];
        i += dollarTag.length;
        continue;
      }
    }

    out += ch;
    i += 1;
  }

  return out;
}

function stripLeadingSqlComments(sql: string): string {
  let i = 0;
  while (i < sql.length) {
    while (i < sql.length && /\s/.test(sql[i]!)) {
      i += 1;
    }
    if (sql[i] === '-' && sql[i + 1] === '-') {
      i += 2;
      while (i < sql.length && sql[i] !== '\n') {
        i += 1;
      }
      continue;
    }
    if (sql[i] === '/' && sql[i + 1] === '*') {
      i += 2;
      let depth = 1;
      while (i < sql.length && depth > 0) {
        if (sql[i] === '/' && sql[i + 1] === '*') {
          depth += 1;
          i += 2;
        } else if (sql[i] === '*' && sql[i + 1] === '/') {
          depth -= 1;
          i += 2;
        } else {
          i += 1;
        }
      }
      continue;
    }
    break;
  }
  return sql.slice(i).trim();
}

function isShowSql(sql: string): boolean {
  return /^show\b/i.test(stripLeadingSqlComments(sql));
}

export function isRowReturningSql(sql: string): boolean {
  const cleaned = stripSqlCommentsAndLiterals(sql).trim();
  return /^(?:select|with|values|table|show)\b/i.test(cleaned) || /\breturning\b/i.test(cleaned);
}

function wrapRowReturningSql(sql: string): string {
  return `WITH _e2e_cte AS (\n${sql}\n)\nSELECT coalesce(json_agg(_e2e_row), '[]'::json)::text FROM _e2e_cte AS _e2e_row;`;
}

function parseCsvRows(csvText: string): Record<string, unknown>[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  let i = 0;

  while (i < csvText.length) {
    const ch = csvText[i]!;
    if (inQuotes) {
      if (ch === '"' && csvText[i + 1] === '"') {
        field += '"';
        i += 2;
        continue;
      }
      if (ch === '"') {
        inQuotes = false;
        i += 1;
        continue;
      }
      field += ch;
      i += 1;
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
      i += 1;
      continue;
    }
    if (ch === ',') {
      row.push(field);
      field = '';
      i += 1;
      continue;
    }
    if (ch === '\r' && csvText[i + 1] === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      i += 2;
      continue;
    }
    if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      i += 1;
      continue;
    }
    field += ch;
    i += 1;
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  const nonEmpty = rows.filter((r) => !(r.length === 1 && r[0] === ''));
  if (nonEmpty.length < 2) {
    return [];
  }
  const headers = nonEmpty[0]!;
  return nonEmpty.slice(1).map((vals) => {
    const obj: Record<string, unknown> = {};
    headers.forEach((h, idx) => {
      obj[h] = vals[idx] ?? '';
    });
    return obj;
  });
}

function parseContentRangeCount(header: string | null): number | null {
  if (!header) {
    return null;
  }
  const slashIdx = header.indexOf('/');
  if (slashIdx === -1) {
    return null;
  }
  const totalPart = header.slice(slashIdx + 1).trim();
  if (totalPart === '*') {
    return null;
  }
  const parsed = Number.parseInt(totalPart, 10);
  return Number.isNaN(parsed) ? null : parsed;
}

async function runPsqlViaDocker(containerName: string, sqlInput: string, timeoutMs = 15_000): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const child = spawn(
      'docker',
      ['exec', '-i', containerName, 'psql', '-U', 'postgres', '-d', 'inventory', '-X', '-q', '-t', '-A', '-v', 'ON_ERROR_STOP=1'],
      { stdio: ['pipe', 'pipe', 'pipe'] },
    );

    let stdout = '';
    let stderr = '';
    let settled = false;

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        child.kill('SIGTERM');
        reject(new Error(`docker exec psql timed out after ${timeoutMs}ms`));
      }
    }, timeoutMs);

    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8');
    });
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
    });
    child.on('error', (err) => {
      clearTimeout(timer);
      if (!settled) {
        settled = true;
        reject(err);
      }
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (!settled) {
        settled = true;
        if (code !== 0) {
          reject(new Error(`psql exited with code ${code}: ${stderr.trim() || stdout.trim()}`));
        } else {
          resolve(stdout.trim());
        }
      }
    });

    child.stdin.write(sqlInput);
    child.stdin.end();
  });
}

export function createDbClient(envOverride?: E2EEnv): DbClient {
  const env = envOverride ?? loadE2EEnv();
  let cachedPool: PgPoolLike | null | undefined;

  async function getPgPool(): Promise<PgPoolLike | null> {
    if (cachedPool !== undefined) {
      return cachedPool;
    }
    const connStr = env.directUrl || env.databaseUrl;
    if (!connStr) {
      cachedPool = null;
      return null;
    }
    try {
      const modName = 'pg';
      const pgMod = (await import(modName)) as {
        Pool?: new (opts: { connectionString: string; max?: number; connectionTimeoutMillis?: number }) => PgPoolLike;
        default?: {
          Pool?: new (opts: { connectionString: string; max?: number; connectionTimeoutMillis?: number }) => PgPoolLike;
        };
      };
      const PoolCtor = pgMod.Pool ?? pgMod.default?.Pool;
      if (!PoolCtor) {
        cachedPool = null;
        return null;
      }
      cachedPool = new PoolCtor({
        connectionString: connStr,
        max: 4,
        connectionTimeoutMillis: 5000,
      });
      return cachedPool;
    } catch {
      cachedPool = null;
      return null;
    }
  }

  function buildRestHeaders(method: string, opts?: RestQueryOptions): Record<string, string> {
    const role = opts?.role ?? 'anon';
    const schema = opts?.schema ?? env.schema;
    let apiKey = env.supabaseAnonKey;
    let bearer = env.supabaseAnonKey;

    if (role === 'service_role') {
      apiKey = env.supabaseServiceRoleKey;
      bearer = env.supabaseServiceRoleKey;
    } else if (role === 'authenticated') {
      if (!opts?.jwt) {
        throw new Error('Authenticated PostgREST queries require opts.jwt (missing JWT)');
      }
      apiKey = env.supabaseAnonKey;
      bearer = opts.jwt;
    }

    const headers: Record<string, string> = {
      apikey: apiKey,
      accept: 'application/json',
      'accept-profile': schema,
      ...(opts?.headers ?? {}),
    };

    if (bearer && (role === 'authenticated' || bearer.split('.').length === 3)) {
      headers.authorization = `Bearer ${bearer}`;
    }

    if (method !== 'GET' && method !== 'HEAD') {
      headers['content-type'] = 'application/json';
      headers['content-profile'] = schema;
    }

    if (opts?.prefer) {
      headers.prefer = opts.prefer;
    }

    return headers;
  }

  async function executeRest<T>(
    method: string,
    path: string,
    body?: unknown,
    opts?: RestQueryOptions,
  ): Promise<RestResponse<T>> {
    const url = `${env.supabaseUrl.replace(/\/+$/, '')}/rest/v1/${path}`;
    const headers = buildRestHeaders(method, opts);

    const res = await fetch(url, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });

    const text = await res.text();
    const count = parseContentRangeCount(res.headers.get('content-range'));

    let parsed: unknown = null;
    if (text.trim().length > 0) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = text;
      }
    }

    if (!res.ok) {
      const errObj =
        parsed && typeof parsed === 'object'
          ? (parsed as { message?: string; code?: string; details?: string; hint?: string })
          : { message: typeof parsed === 'string' ? parsed : res.statusText };
      return {
        status: res.status,
        ok: false,
        data: null,
        error: errObj,
        count,
      };
    }

    return {
      status: res.status,
      ok: true,
      data: parsed as T,
      error: null,
      count,
    };
  }

  async function restSelect<T = Record<string, unknown>>(
    table: string,
    queryString = '',
    opts?: RestQueryOptions,
  ): Promise<RestResponse<T[]>> {
    const suffix = queryString ? (queryString.startsWith('?') ? queryString : `?${queryString}`) : '';
    return executeRest<T[]>('GET', `${table}${suffix}`, undefined, {
      prefer: 'count=exact',
      ...opts,
    });
  }

  async function restInsert<T = Record<string, unknown>>(
    table: string,
    rows: Record<string, unknown> | Record<string, unknown>[],
    opts?: RestQueryOptions,
  ): Promise<RestResponse<T[]>> {
    return executeRest<T[]>('POST', table, rows, {
      prefer: 'return=representation',
      ...opts,
    });
  }

  async function restUpdate<T = Record<string, unknown>>(
    table: string,
    filterQuery: string,
    patch: Record<string, unknown>,
    opts?: RestQueryOptions,
  ): Promise<RestResponse<T[]>> {
    const suffix = filterQuery ? (filterQuery.startsWith('?') ? filterQuery : `?${filterQuery}`) : '';
    return executeRest<T[]>('PATCH', `${table}${suffix}`, patch, {
      prefer: 'return=representation',
      ...opts,
    });
  }

  async function restDelete<T = Record<string, unknown>>(
    table: string,
    filterQuery: string,
    opts?: RestQueryOptions,
  ): Promise<RestResponse<T[]>> {
    const suffix = filterQuery ? (filterQuery.startsWith('?') ? filterQuery : `?${filterQuery}`) : '';
    return executeRest<T[]>('DELETE', `${table}${suffix}`, undefined, {
      prefer: 'return=representation',
      ...opts,
    });
  }

  async function restRpc<T = unknown>(
    fnName: string,
    params: Record<string, unknown> = {},
    opts?: RestQueryOptions,
  ): Promise<RestResponse<T>> {
    return executeRest<T>('POST', `rpc/${fnName}`, params, opts);
  }

  async function querySql<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
    const pool = await getPgPool();
    if (pool) {
      const result = await pool.query(sql, params);
      return result.rows as T[];
    }

    const interpolated = stripTrailingSemicolon(interpolateSqlParams(sql, params));
    if (isShowSql(interpolated)) {
      const showScript = ['\\pset tuples_only off', '\\pset format csv', `${interpolated};`].join('\n');
      const rawCsv = await runPsqlViaDocker(env.dbContainerName, showScript);
      return parseCsvRows(rawCsv) as T[];
    }

    if (isRowReturningSql(interpolated)) {
      const wrapped = wrapRowReturningSql(interpolated);
      const rawOut = await runPsqlViaDocker(env.dbContainerName, wrapped);
      if (!rawOut) {
        return [];
      }
      const lines = rawOut.split(/\r?\n/).filter((l) => l.trim().length > 0);
      const lastLine = lines[lines.length - 1] ?? '[]';
      return JSON.parse(lastLine) as T[];
    }

    await runPsqlViaDocker(env.dbContainerName, `${interpolated};`);
    return [];
  }

  async function execSql(sql: string): Promise<void> {
    const pool = await getPgPool();
    if (pool) {
      await pool.query(sql);
      return;
    }
    await runPsqlViaDocker(env.dbContainerName, sql);
  }

  async function queryAsRole<T = Record<string, unknown>>(
    role: 'anon' | 'authenticated',
    authUid: string | null,
    sql: string,
  ): Promise<T[]> {
    if (authUid !== null && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(authUid)) {
      throw new Error('Invalid UUID supplied to queryAsRole');
    }

    const claims = JSON.stringify({
      sub: authUid,
      role,
      aud: role === 'authenticated' ? 'authenticated' : 'anon',
    });

    const pool = await getPgPool();
    const cleanedSql = stripTrailingSemicolon(sql);

    if (pool) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await client.query(`SET LOCAL ROLE ${role}`);
        await client.query(`SELECT set_config('request.jwt.claims', $1, true)`, [claims]);
        await client.query(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [authUid ?? '']);
        const res = await client.query(cleanedSql);
        await client.query('ROLLBACK');
        return res.rows as T[];
      } catch (err) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw err;
      } finally {
        client.release();
      }
    }

    const escapedClaims = claims.replace(/'/g, "''");
    const escapedUid = (authUid ?? '').replace(/'/g, "''");
    const showMode = isShowSql(cleanedSql);
    const rowReturning = isRowReturningSql(cleanedSql);

    const scriptLines = [
      'BEGIN;',
      `SET LOCAL ROLE ${role};`,
      `DO $$ BEGIN PERFORM set_config('request.jwt.claims', '${escapedClaims}', true); PERFORM set_config('request.jwt.claim.sub', '${escapedUid}', true); END $$;`,
    ];

    if (showMode) {
      scriptLines.push('\\pset tuples_only off', '\\pset format csv', `${cleanedSql};`);
    } else if (rowReturning) {
      scriptLines.push(wrapRowReturningSql(cleanedSql));
    } else {
      scriptLines.push(`${cleanedSql};`);
    }
    scriptLines.push('ROLLBACK;');

    const rawOut = await runPsqlViaDocker(env.dbContainerName, scriptLines.join('\n'));
    if (!rowReturning || !rawOut) {
      return [];
    }
    if (showMode) {
      return parseCsvRows(rawOut) as T[];
    }
    const lines = rawOut.split(/\r?\n/).filter((l) => l.trim().length > 0);
    const jsonLine = lines.find((l) => l.trim().startsWith('['));
    return jsonLine ? (JSON.parse(jsonLine) as T[]) : [];
  }

  async function isPostgresReachable(): Promise<boolean> {
    try {
      const rows = await querySql<{ ok: number }>('SELECT 1 AS ok');
      return rows.length === 1 && Number(rows[0]?.ok) === 1;
    } catch {
      return false;
    }
  }

  async function isBluewaveCoreReady(): Promise<boolean> {
    try {
      const rows = await querySql<{ exists: boolean }>(
        "SELECT EXISTS (SELECT 1 FROM information_schema.schemata WHERE schema_name = 'bluewave_core') AS exists",
      );
      return Boolean(rows[0]?.exists);
    } catch {
      return false;
    }
  }

  async function isPostgrestSchemaExposed(schema = 'bluewave_core'): Promise<boolean> {
    try {
      const probeKey = env.supabaseServiceRoleKey || env.supabaseAnonKey;
      const headers: Record<string, string> = {
        apikey: probeKey,
        'accept-profile': schema,
      };
      if (probeKey && probeKey.split('.').length === 3) {
        headers.authorization = `Bearer ${probeKey}`;
      }
      const res = await fetch(`${env.supabaseUrl.replace(/\/+$/, '')}/rest/v1/`, {
        method: 'GET',
        headers,
      });
      return res.status >= 200 && res.status < 300;
    } catch {
      return false;
    }
  }

  async function getPublicSchemaInvariant(): Promise<PublicSchemaInvariant> {
    const rows = await querySql<{
      public_table_count: number;
      prisma_migrations_count: number;
      bluewave_migrations_in_public: number;
      bluewave_tables_in_public: number;
    }>(
      `SELECT
        (SELECT count(*)::int FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE') AS public_table_count,
        (SELECT count(*)::int FROM public._prisma_migrations) AS prisma_migrations_count,
        (SELECT count(*)::int FROM public._prisma_migrations WHERE migration_name ILIKE '%bluewave%') AS bluewave_migrations_in_public,
        (SELECT count(*)::int FROM information_schema.tables WHERE table_schema = 'public' AND table_name IN (
          'platform_settings',
          'platform_modules',
          'platform_screens',
          'platform_roles',
          'platform_permissions',
          'platform_users',
          'platform_audit_logs',
          'tenant_registration_requests',
          'public_inquiries',
          'public_site_settings',
          'background_jobs'
        )) AS bluewave_tables_in_public`,
    );
    const publicTableCount = Number(rows[0]?.public_table_count ?? -1);
    const prismaMigrationsCount = Number(rows[0]?.prisma_migrations_count ?? -1);
    const bluewaveMigrationsInPublic = Number(rows[0]?.bluewave_migrations_in_public ?? -1);
    const bluewaveTablesInPublic = Number(rows[0]?.bluewave_tables_in_public ?? -1);
    return {
      publicTableCount,
      prismaMigrationsCount,
      bluewaveMigrationsInPublic,
      intact:
        publicTableCount >= 278 &&
        prismaMigrationsCount >= 66 &&
        bluewaveMigrationsInPublic === 0 &&
        bluewaveTablesInPublic === 0,
    };
  }

  async function close(): Promise<void> {
    if (cachedPool) {
      await cachedPool.end();
      cachedPool = undefined;
    }
  }

  return {
    restSelect,
    restInsert,
    restUpdate,
    restDelete,
    restRpc,
    querySql,
    execSql,
    queryAsRole,
    isPostgresReachable,
    isBluewaveCoreReady,
    isPostgrestSchemaExposed,
    getPublicSchemaInvariant,
    close,
  };
}
