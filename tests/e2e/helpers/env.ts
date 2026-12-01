import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export interface E2EEnv {
  repoRoot: string;
  baseUrl: string;
  supabaseUrl: string;
  supabaseAnonKey: string;
  supabaseServiceRoleKey: string;
  databaseUrl: string;
  directUrl: string;
  jobRunnerSecret: string;
  stripeWebhookSecret: string;
  usageIngestionSecret: string;
  dbContainerName: string;
  schema: 'bluewave_core';
  e2eBrowser: boolean;
  hasUnsafeViteSecretKey: boolean;
  rawKeysPresent: string[];
}

export interface SafeEnvSummary {
  baseUrl: string;
  supabaseUrl: string;
  hasAnonKey: boolean;
  hasServiceRoleKey: boolean;
  hasDatabaseUrl: boolean;
  hasDirectUrl: boolean;
  hasJobRunnerSecret: boolean;
  hasStripeWebhookSecret: boolean;
  hasUsageIngestionSecret: boolean;
  hasUnsafeViteSecretKey: boolean;
  e2eBrowser: boolean;
  dbContainerName: string;
}

export const DEFAULT_E2E_BASE_URL = 'http://localhost:3155';

const KNOWN_TRACKED_KEYS = [
  'E2E_BASE_URL',
  'E2E_PORT',
  'APP_URL',
  'PORT',
  'E2E_SUPABASE_URL',
  'VITE_SUPABASE_URL',
  'SUPABASE_URL',
  'E2E_SUPABASE_ANON_KEY',
  'VITE_SUPABASE_ANON_KEY',
  'VITE_SUPABASE_KEY',
  'SUPABASE_ANON_KEY',
  'E2E_SUPABASE_SERVICE_ROLE_KEY',
  'SUPABASE_SERVICE_ROLE_KEY',
  'VITE_SUPABASE_SECRET_KEY',
  'E2E_DATABASE_URL',
  'DATABASE_URL',
  'E2E_DIRECT_URL',
  'DIRECT_URL',
  'JOB_RUNNER_SECRET',
  'STRIPE_WEBHOOK_SECRET',
  'USAGE_INGESTION_SECRET',
  'E2E_DB_CONTAINER',
  'E2E_BROWSER',
];

function unescapeDoubleQuoted(raw: string): string {
  return raw.replace(/\\([nrt"\\])/g, (_match, ch: string) => {
    switch (ch) {
      case 'n':
        return '\n';
      case 'r':
        return '\r';
      case 't':
        return '\t';
      case '"':
        return '"';
      case '\\':
        return '\\';
      default:
        return `\\${ch}`;
    }
  });
}

export function parseDotEnv(content: string): Record<string, string> {
  const result: Record<string, string> = {};
  let i = 0;

  while (i < content.length) {
    // Skip leading whitespace and blank lines
    while (i < content.length && /[ \t\r\n]/.test(content[i]!)) {
      i += 1;
    }
    if (i >= content.length) {
      break;
    }

    // Comment line
    if (content[i] === '#') {
      while (i < content.length && content[i] !== '\n') {
        i += 1;
      }
      continue;
    }

    // Optional leading "export "
    if (/^export[ \t]+/.test(content.slice(i))) {
      i += 6;
      while (i < content.length && (content[i] === ' ' || content[i] === '\t')) {
        i += 1;
      }
    }

    // Read key up to '=' or newline
    const keyStart = i;
    while (i < content.length && content[i] !== '=' && content[i] !== '\n' && content[i] !== '\r') {
      i += 1;
    }
    if (i >= content.length || content[i] !== '=') {
      while (i < content.length && content[i] !== '\n') {
        i += 1;
      }
      continue;
    }

    const key = content.slice(keyStart, i).trim();
    i += 1; // consume '='

    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) {
      while (i < content.length && content[i] !== '\n') {
        i += 1;
      }
      continue;
    }

    // Skip horizontal whitespace before value
    while (i < content.length && (content[i] === ' ' || content[i] === '\t')) {
      i += 1;
    }

    let val: string;
    const quoteChar = content[i];

    if (quoteChar === '"') {
      i += 1; // consume opening "
      let raw = '';
      while (i < content.length) {
        const ch = content[i]!;
        if (ch === '\\' && i + 1 < content.length) {
          raw += ch + content[i + 1]!;
          i += 2;
          continue;
        }
        if (ch === '"') {
          i += 1; // consume closing "
          break;
        }
        if (ch === '\r' && content[i + 1] === '\n') {
          raw += '\n';
          i += 2;
          continue;
        }
        raw += ch;
        i += 1;
      }
      val = unescapeDoubleQuoted(raw);
      // Skip trailing whitespace and # comment to end of line
      while (i < content.length && content[i] !== '\n') {
        i += 1;
      }
    } else if (quoteChar === "'") {
      i += 1; // consume opening '
      let raw = '';
      while (i < content.length) {
        const ch = content[i]!;
        if (ch === "'") {
          i += 1; // consume closing '
          break;
        }
        if (ch === '\r' && content[i + 1] === '\n') {
          raw += '\n';
          i += 2;
          continue;
        }
        raw += ch;
        i += 1;
      }
      val = raw;
      // Skip trailing whitespace and # comment to end of line
      while (i < content.length && content[i] !== '\n') {
        i += 1;
      }
    } else {
      const valStart = i;
      while (i < content.length && content[i] !== '\n' && content[i] !== '\r') {
        i += 1;
      }
      let raw = content.slice(valStart, i);
      if (raw.startsWith('#')) {
        raw = '';
      } else {
        const commentMatch = raw.match(/\s+#.*$/);
        if (commentMatch && commentMatch.index !== undefined) {
          raw = raw.slice(0, commentMatch.index);
        }
      }
      val = raw.trim();
    }

    result[key] = val;
  }

  return result;
}

function readDotEnvFile(filePath: string): Record<string, string> {
  if (!existsSync(filePath)) {
    return {};
  }
  const content = readFileSync(filePath, 'utf8');
  return parseDotEnv(content);
}

function resolveDefaultRepoRoot(): string {
  const thisDir = fileURLToPath(new URL('.', import.meta.url));
  return resolve(thisDir, '../../..');
}

function nonEmptyTrimmed(val: unknown): string | undefined {
  if (typeof val !== 'string') {
    return undefined;
  }
  const trimmed = val.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function validateE2EPort(rawPort: string): number {
  const trimmed = rawPort.trim();
  if (!/^\d+$/.test(trimmed)) {
    throw new Error(`Invalid E2E_PORT "${rawPort}": expected integer 1..65535`);
  }
  const portNum = Number(trimmed);
  if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) {
    throw new Error(`Invalid E2E_PORT "${rawPort}": expected integer 1..65535`);
  }
  return portNum;
}

function resolveBaseUrlFromLayer(layer: Record<string, string | undefined>): string | undefined {
  const explicitUrl = nonEmptyTrimmed(layer.E2E_BASE_URL);
  if (explicitUrl !== undefined) {
    return explicitUrl;
  }
  const portStr = nonEmptyTrimmed(layer.E2E_PORT);
  if (portStr !== undefined) {
    const portNum = validateE2EPort(portStr);
    return `http://localhost:${portNum}`;
  }
  return undefined;
}

export function loadE2EEnv(overrides?: Partial<E2EEnv>): E2EEnv {
  const repoRoot = overrides?.repoRoot ?? resolveDefaultRepoRoot();
  const dotEnv = readDotEnvFile(resolve(repoRoot, '.env'));
  const dotEnvLocal = readDotEnvFile(resolve(repoRoot, '.env.local'));

  const merged: Record<string, string> = {};
  for (const layer of [dotEnv, dotEnvLocal, process.env]) {
    for (const [k, v] of Object.entries(layer)) {
      if (typeof v === 'string' && v.trim().length > 0) {
        merged[k] = v;
      }
    }
  }

  const keySet = new Set<string>([
    ...Object.keys(dotEnv),
    ...Object.keys(dotEnvLocal),
    ...KNOWN_TRACKED_KEYS.filter((k) => typeof process.env[k] === 'string' && process.env[k]!.trim() !== ''),
  ]);

  const hasUnsafeViteSecretKey = Object.entries(merged).some(
    ([key, val]) => /^VITE_.*(SECRET|SERVICE_ROLE)/i.test(key) && typeof val === 'string' && val.trim().length > 0,
  );

  const e2ePort = nonEmptyTrimmed(merged.E2E_PORT);
  if (e2ePort !== undefined) {
    validateE2EPort(e2ePort);
  }

  const overrideBaseUrl = nonEmptyTrimmed(overrides?.baseUrl);
  const rawBaseUrl =
    overrideBaseUrl ??
    resolveBaseUrlFromLayer(process.env) ??
    resolveBaseUrlFromLayer(dotEnvLocal) ??
    resolveBaseUrlFromLayer(dotEnv) ??
    DEFAULT_E2E_BASE_URL;

  const supabaseUrl = (
    merged.E2E_SUPABASE_URL?.trim() ||
    merged.VITE_SUPABASE_URL?.trim() ||
    merged.SUPABASE_URL?.trim() ||
    'http://127.0.0.1:8001'
  ).replace(/\/+$/, '');

  const supabaseAnonKey =
    merged.E2E_SUPABASE_ANON_KEY?.trim() ||
    merged.VITE_SUPABASE_ANON_KEY?.trim() ||
    merged.VITE_SUPABASE_KEY?.trim() ||
    merged.SUPABASE_ANON_KEY?.trim() ||
    '';

  const supabaseServiceRoleKey =
    merged.E2E_SUPABASE_SERVICE_ROLE_KEY?.trim() ||
    merged.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
    merged.VITE_SUPABASE_SECRET_KEY?.trim() ||
    '';

  const databaseUrl = merged.E2E_DATABASE_URL?.trim() || merged.DATABASE_URL?.trim() || '';
  const directUrl = merged.E2E_DIRECT_URL?.trim() || merged.DIRECT_URL?.trim() || databaseUrl;

  const resolved: E2EEnv = {
    repoRoot,
    baseUrl: rawBaseUrl.replace(/\/+$/, ''),
    supabaseUrl,
    supabaseAnonKey,
    supabaseServiceRoleKey,
    databaseUrl,
    directUrl,
    jobRunnerSecret: merged.JOB_RUNNER_SECRET?.trim() || '',
    stripeWebhookSecret: merged.STRIPE_WEBHOOK_SECRET?.trim() || '',
    usageIngestionSecret: merged.USAGE_INGESTION_SECRET?.trim() || '',
    dbContainerName: merged.E2E_DB_CONTAINER?.trim() || 'supabase-inventory-db',
    schema: 'bluewave_core',
    e2eBrowser: merged.E2E_BROWSER === '1' || merged.E2E_BROWSER === 'true',
    hasUnsafeViteSecretKey,
    rawKeysPresent: Array.from(keySet).sort(),
    ...overrides,
  };

  resolved.baseUrl = resolved.baseUrl.replace(/\/+$/, '');
  resolved.supabaseUrl = resolved.supabaseUrl.replace(/\/+$/, '');

  return resolved;
}

export function toSafeEnvSummary(env: E2EEnv): SafeEnvSummary {
  return {
    baseUrl: env.baseUrl,
    supabaseUrl: env.supabaseUrl,
    hasAnonKey: env.supabaseAnonKey.length > 0,
    hasServiceRoleKey: env.supabaseServiceRoleKey.length > 0,
    hasDatabaseUrl: env.databaseUrl.length > 0,
    hasDirectUrl: env.directUrl.length > 0,
    hasJobRunnerSecret: env.jobRunnerSecret.length > 0,
    hasStripeWebhookSecret: env.stripeWebhookSecret.length > 0,
    hasUsageIngestionSecret: env.usageIngestionSecret.length > 0,
    hasUnsafeViteSecretKey: env.hasUnsafeViteSecretKey,
    e2eBrowser: env.e2eBrowser,
    dbContainerName: env.dbContainerName,
  };
}
