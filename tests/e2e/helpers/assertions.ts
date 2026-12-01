import assert from 'node:assert/strict';
import type { DbClient } from './db';
import type { PdfResponse } from './http';
import { parseSsrHtml } from './playwright';

const DEFAULT_FORBIDDEN_SENSITIVE_KEYS = [
  'password',
  'password_hash',
  'secret',
  'service_role_key',
  'raw_card_number',
  'card_number',
  'cvv',
  'cvc',
  'pan',
  'is_internal_note',
];

function prefixLabel(label?: string): string {
  return label ? `[${label}] ` : '';
}

export function assertStatus(
  res: { status: number },
  expected: number | number[],
  label?: string,
): void {
  const allowed = Array.isArray(expected) ? expected : [expected];
  assert.ok(
    allowed.includes(res.status),
    `${prefixLabel(label)}Expected HTTP status ${allowed.join(' | ')}, received ${res.status}`,
  );
}

export function assertRedirectTo(
  res: { status: number; location: string | null },
  expectedPathPrefix: string,
  label?: string,
): void {
  const redirectStatuses = [301, 302, 303, 307, 308];
  assert.ok(
    redirectStatuses.includes(res.status),
    `${prefixLabel(label)}Expected redirect status (301/302/303/307/308), received ${res.status}`,
  );
  assert.ok(res.location, `${prefixLabel(label)}Expected Location header on redirect response`);

  let pathname = res.location;
  if (/^https?:\/\//i.test(res.location)) {
    pathname = new URL(res.location).pathname;
  }
  assert.ok(
    pathname.startsWith(expectedPathPrefix),
    `${prefixLabel(label)}Expected redirect path to start with "${expectedPathPrefix}", got "${pathname}"`,
  );
}

export function assertUnauthorizedOrForbidden(
  res: { status: number; location?: string | null },
  label?: string,
): void {
  if (res.status === 401 || res.status === 403) {
    return;
  }
  const redirectStatuses = [301, 302, 303, 307, 308];
  if (redirectStatuses.includes(res.status) && res.location) {
    const pathname = /^https?:\/\//i.test(res.location) ? new URL(res.location).pathname : res.location;
    if (pathname.startsWith('/auth/login') || pathname.startsWith('/unauthorized')) {
      return;
    }
  }
  assert.fail(
    `${prefixLabel(label)}Expected 401/403 or redirect to /auth/login or /unauthorized, received status=${res.status} location=${String(res.location ?? null)}`,
  );
}

export function assertPdfResponse(res: PdfResponse, label?: string): void {
  assert.equal(res.status, 200, `${prefixLabel(label)}Expected PDF HTTP 200, got ${res.status}`);
  assert.ok(
    res.contentType?.toLowerCase().includes('application/pdf'),
    `${prefixLabel(label)}Expected Content-Type application/pdf, got ${String(res.contentType)}`,
  );
  assert.equal(res.isPdfHeader, true, `${prefixLabel(label)}Response bytes do not start with %PDF- signature`);
  assert.ok(res.bytes.length > 0, `${prefixLabel(label)}PDF payload must not be empty`);
}

function parseScaledDecimal(raw: string | number, scale: number): bigint {
  if (typeof raw === 'number' && !Number.isFinite(raw)) {
    throw new Error(`Invalid decimal value: "${String(raw)}"`);
  }
  const str = typeof raw === 'number' ? raw.toString() : raw.trim();
  const match = str.match(/^([+-])?(?:(\d+)(?:\.(\d*))?|\.(\d+))(?:[eE]([+-]?\d+))?$/);
  if (!match) {
    throw new Error(`Invalid decimal value: "${str}"`);
  }
  const sign = match[1] === '-' ? -1n : 1n;
  const intPart = match[2] ?? '';
  const fracPart = match[3] ?? match[4] ?? '';
  const exp = match[5] ? Number.parseInt(match[5], 10) : 0;

  const digits = `${intPart}${fracPart}`;
  const decimalPos = intPart.length + exp;

  let normInt: string;
  let normFrac: string;
  if (decimalPos <= 0) {
    normInt = '0';
    normFrac = `${'0'.repeat(-decimalPos)}${digits}`;
  } else if (decimalPos >= digits.length) {
    normInt = `${digits}${'0'.repeat(decimalPos - digits.length)}`;
    normFrac = '';
  } else {
    normInt = digits.slice(0, decimalPos);
    normFrac = digits.slice(decimalPos);
  }

  const paddedFrac = (normFrac + '0'.repeat(scale)).slice(0, scale);
  const remainder = normFrac.slice(scale);
  let scaled = BigInt(`${normInt}${paddedFrac}`);
  if (remainder.length > 0 && Number(remainder[0]) >= 5) {
    scaled += 1n;
  }
  return scaled === 0n ? 0n : sign * scaled;
}

export function assertDecimalEqual(
  actual: string | number,
  expected: string | number,
  scale = 4,
  label?: string,
): void {
  const actualScaled = parseScaledDecimal(actual, scale);
  const expectedScaled = parseScaledDecimal(expected, scale);
  assert.equal(
    actualScaled,
    expectedScaled,
    `${prefixLabel(label)}Expected decimal ${String(expected)} (scale=${scale}), received ${String(actual)}`,
  );
}

export function assertPublicDataOnly(
  textOrItems: string | unknown[],
  forbiddenTokens: string[],
  label?: string,
): void {
  const serialized = typeof textOrItems === 'string' ? textOrItems : JSON.stringify(textOrItems);
  for (const token of forbiddenTokens) {
    if (!token) {
      continue;
    }
    assert.ok(
      !serialized.includes(token),
      `${prefixLabel(label)}Public output leaked forbidden token "${token}"`,
    );
  }
}

function collectSensitiveKeyHits(
  value: unknown,
  forbiddenSet: Set<string>,
  path: string,
  hits: string[],
  visited: WeakSet<object>,
): void {
  if (value === null || value === undefined || typeof value !== 'object') {
    return;
  }
  if (visited.has(value)) {
    return;
  }
  visited.add(value);
  if (Array.isArray(value)) {
    value.forEach((item, idx) => collectSensitiveKeyHits(item, forbiddenSet, `${path}[${idx}]`, hits, visited));
    return;
  }
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    const nextPath = path ? `${path}.${k}` : k;
    if (forbiddenSet.has(k.toLowerCase())) {
      hits.push(nextPath);
    }
    collectSensitiveKeyHits(v, forbiddenSet, nextPath, hits, visited);
  }
}

export function assertNoSensitiveFields(
  payload: unknown,
  forbiddenKeys: string[] = DEFAULT_FORBIDDEN_SENSITIVE_KEYS,
  label?: string,
): void {
  const forbiddenSet = new Set(forbiddenKeys.map((k) => k.toLowerCase()));
  const hits: string[] = [];
  collectSensitiveKeyHits(payload, forbiddenSet, '', hits, new WeakSet<object>());
  assert.equal(
    hits.length,
    0,
    `${prefixLabel(label)}Payload exposed forbidden sensitive field(s): ${hits.join(', ')}`,
  );
}

export function assertNoSecretLeakageInHtml(html: string, label?: string): void {
  const leaks = parseSsrHtml(html).findSecretLeakage();
  assert.equal(
    leaks.length,
    0,
    `${prefixLabel(label)}HTML response leaked secret indicator(s): ${leaks.join(', ')}`,
  );
}

export async function assertAuditLogRecorded(
  db: DbClient,
  filter: { action: string; entityType?: string; entityId?: string; actorId?: string },
): Promise<Record<string, unknown>> {
  const clauses: string[] = ['action = $1'];
  const params: unknown[] = [filter.action];

  if (filter.entityType) {
    params.push(filter.entityType);
    clauses.push(`entity_type = $${params.length}`);
  }
  if (filter.entityId) {
    params.push(filter.entityId);
    clauses.push(`entity_id::text = $${params.length}`);
  }
  if (filter.actorId) {
    params.push(filter.actorId);
    clauses.push(`actor_platform_user_id::text = $${params.length}`);
  }

  const rows = await db.querySql<Record<string, unknown>>(
    `SELECT * FROM bluewave_core.platform_audit_logs
     WHERE ${clauses.join(' AND ')}
     ORDER BY created_at DESC
     LIMIT 1`,
    params,
  );

  const firstRow = rows[0];
  assert.ok(
    firstRow,
    `Expected platform_audit_logs entry matching action=${filter.action}`,
  );
  return firstRow;
}
