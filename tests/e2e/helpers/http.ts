import { createHmac } from 'node:crypto';
import { loadE2EEnv } from './env';
import type { E2EEnv } from './env';

export interface HttpRequestOptions {
  headers?: Record<string, string>;
  timeoutMs?: number;
  followRedirects?: boolean;
  signal?: AbortSignal;
}

export interface HttpResponse<T = unknown> {
  status: number;
  ok: boolean;
  headers: Headers;
  text: string;
  location: string | null;
  setCookies: string[];
  durationMs: number;
  json: () => T;
}

export interface HtmlResponse extends HttpResponse<never> {
  html: string;
  redirectedTo: string | null;
}

export interface PdfResponse {
  status: number;
  headers: Headers;
  contentType: string | null;
  contentDisposition: string | null;
  bytes: Uint8Array;
  isPdfHeader: boolean;
}

export interface HealthCheckPayload {
  status: string;
  timestamp?: string;
  database?: string;
  schema?: string;
  service?: string;
  [key: string]: unknown;
}

export interface HealthProbeResult {
  reachable: boolean;
  isBluewave: boolean;
  healthy: boolean;
  status: number | null;
  payload: HealthCheckPayload | null;
  reason: string | null;
}

export function isBluewaveHealthPayload(
  payload: unknown,
): payload is HealthCheckPayload & { schema: 'bluewave_core' } {
  return (
    typeof payload === 'object' &&
    payload !== null &&
    !Array.isArray(payload) &&
    (payload as Record<string, unknown>).schema === 'bluewave_core'
  );
}

export function isBluewaveHealthyPayload(payload: unknown): boolean {
  return (
    isBluewaveHealthPayload(payload) &&
    payload.status === 'ok' &&
    payload.database === 'connected'
  );
}

export interface HttpClient {
  readonly baseUrl: string;
  getCookies(): Record<string, string>;
  setCookie(name: string, value: string): void;
  clearCookies(): void;
  getCookieHeader(): string;
  request<T = unknown>(pathOrUrl: string, init?: RequestInit & HttpRequestOptions): Promise<HttpResponse<T>>;
  get<T = unknown>(path: string, opts?: HttpRequestOptions): Promise<HttpResponse<T>>;
  post<T = unknown>(path: string, body?: unknown, opts?: HttpRequestOptions): Promise<HttpResponse<T>>;
  put<T = unknown>(path: string, body?: unknown, opts?: HttpRequestOptions): Promise<HttpResponse<T>>;
  patch<T = unknown>(path: string, body?: unknown, opts?: HttpRequestOptions): Promise<HttpResponse<T>>;
  delete<T = unknown>(path: string, opts?: HttpRequestOptions): Promise<HttpResponse<T>>;
  getHtml(path: string, opts?: HttpRequestOptions): Promise<HtmlResponse>;
  postJson<T = unknown>(path: string, body: unknown, opts?: HttpRequestOptions): Promise<HttpResponse<T>>;
  postForm<T = unknown>(path: string, fields: Record<string, string | string[]>, opts?: HttpRequestOptions): Promise<HttpResponse<T>>;
  postSignedStripeWebhook<T = unknown>(
    provider: string,
    rawBody: string,
    secret: string,
    timestampSec?: number,
  ): Promise<HttpResponse<T>>;
  postUsageEvent<T = unknown>(payload: Record<string, unknown>, secretOrToken?: string): Promise<HttpResponse<T>>;
  getInvoicePdf(invoiceId: string, opts?: { preview?: boolean } & HttpRequestOptions): Promise<PdfResponse>;
  runBackgroundJob<T = unknown>(jobCode?: string, secret?: string): Promise<HttpResponse<T>>;
  checkHealth(timeoutMs?: number): Promise<HttpResponse<HealthCheckPayload>>;
  probeHealth(timeoutMs?: number): Promise<HealthProbeResult>;
  isServerReachable(timeoutMs?: number): Promise<boolean>;
}

export function buildStripeSignatureHeader(rawBody: string, secret: string, timestampSec?: number): string {
  const timestamp = timestampSec ?? Math.floor(Date.now() / 1000);
  const signedPayload = `${timestamp}.${rawBody}`;
  const digest = createHmac('sha256', secret).update(signedPayload, 'utf8').digest('hex');
  return `t=${timestamp},v1=${digest}`;
}

function extractSetCookies(headers: Headers): string[] {
  const maybeGetSetCookie = (headers as Headers & { getSetCookie?: () => string[] }).getSetCookie;
  if (typeof maybeGetSetCookie === 'function') {
    return maybeGetSetCookie.call(headers);
  }
  const combined = headers.get('set-cookie');
  if (!combined) {
    return [];
  }
  return combined.split(/,(?=\s*[A-Za-z0-9_.-]+=)/);
}

function applySetCookiesToJar(jar: Map<string, string>, setCookies: string[]): void {
  for (const rawCookie of setCookies) {
    const parts = rawCookie.split(';').map((p) => p.trim());
    const first = parts[0];
    if (!first) {
      continue;
    }
    const eqIdx = first.indexOf('=');
    if (eqIdx <= 0) {
      continue;
    }
    const name = first.slice(0, eqIdx).trim();
    const value = first.slice(eqIdx + 1).trim();

    let expired = value === '';
    for (const attr of parts.slice(1)) {
      const lower = attr.toLowerCase();
      if (lower === 'max-age=0' || lower.startsWith('max-age=-')) {
        expired = true;
      } else if (lower.startsWith('expires=')) {
        const expDate = Date.parse(attr.slice(8).trim());
        if (!Number.isNaN(expDate) && expDate <= Date.now()) {
          expired = true;
        }
      }
    }

    if (expired) {
      jar.delete(name);
    } else {
      jar.set(name, value);
    }
  }
}

function resolveTargetUrl(baseUrl: string, pathOrUrl: string): string {
  if (/^https?:\/\//i.test(pathOrUrl)) {
    return pathOrUrl;
  }
  const normalizedBase = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
  const normalizedPath = pathOrUrl.startsWith('/') ? pathOrUrl.slice(1) : pathOrUrl;
  return new URL(normalizedPath, normalizedBase).toString();
}

function hasHeaderCaseInsensitive(headers: Record<string, string>, targetKey: string): boolean {
  const lower = targetKey.toLowerCase();
  return Object.keys(headers).some((k) => k.toLowerCase() === lower);
}

function serializeBody(
  body: unknown,
  headers: Record<string, string>,
): BodyInit | undefined {
  if (body === undefined || body === null) {
    return undefined;
  }
  if (typeof body === 'string' || body instanceof URLSearchParams || body instanceof Uint8Array) {
    return body as BodyInit;
  }
  if (!hasHeaderCaseInsensitive(headers, 'content-type')) {
    headers['content-type'] = 'application/json';
  }
  return JSON.stringify(body);
}

export function createHttpClient(options?: {
  baseUrl?: string;
  defaultHeaders?: Record<string, string>;
  timeoutMs?: number;
  env?: E2EEnv;
}): HttpClient {
  const env = options?.env ?? loadE2EEnv();
  const baseUrl = (options?.baseUrl ?? env.baseUrl).replace(/\/+$/, '');
  const defaultTimeoutMs = options?.timeoutMs ?? 15_000;
  const defaultHeaders = options?.defaultHeaders ?? {};
  const cookieJar = new Map<string, string>();

  function getCookies(): Record<string, string> {
    const out: Record<string, string> = {};
    for (const [k, v] of cookieJar.entries()) {
      out[k] = v;
    }
    return out;
  }

  function setCookie(name: string, value: string): void {
    cookieJar.set(name, value);
  }

  function clearCookies(): void {
    cookieJar.clear();
  }

  function getCookieHeader(): string {
    return Array.from(cookieJar.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');
  }

  async function executeWithTimeout<R>(
    pathOrUrl: string,
    init: (RequestInit & HttpRequestOptions) | undefined,
    consume: (response: Response, durationMs: number) => Promise<R>,
  ): Promise<R> {
    const targetUrl = resolveTargetUrl(baseUrl, pathOrUrl);
    const mergedHeaders: Record<string, string> = {
      ...defaultHeaders,
      ...(init?.headers ? (init.headers as Record<string, string>) : {}),
    };

    const cookieHeader = getCookieHeader();
    if (cookieHeader && !hasHeaderCaseInsensitive(mergedHeaders, 'cookie')) {
      mergedHeaders.cookie = cookieHeader;
    }

    const timeoutMs = init?.timeoutMs ?? defaultTimeoutMs;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    const onExternalAbort = (): void => controller.abort();
    if (init?.signal) {
      if (init.signal.aborted) {
        controller.abort();
      } else {
        init.signal.addEventListener('abort', onExternalAbort, { once: true });
      }
    }

    const start = performance.now();
    try {
      const response = await fetch(targetUrl, {
        ...init,
        headers: mergedHeaders,
        redirect: init?.followRedirects ? 'follow' : 'manual',
        signal: controller.signal,
      });
      const durationMs = Math.round(performance.now() - start);
      return await consume(response, durationMs);
    } finally {
      clearTimeout(timer);
      if (init?.signal) {
        init.signal.removeEventListener('abort', onExternalAbort);
      }
    }
  }

  async function request<T = unknown>(
    pathOrUrl: string,
    init?: RequestInit & HttpRequestOptions,
  ): Promise<HttpResponse<T>> {
    return executeWithTimeout(pathOrUrl, init, async (response, durationMs) => {
      const setCookies = extractSetCookies(response.headers);
      applySetCookiesToJar(cookieJar, setCookies);
      const text = await response.text();
      const location = response.headers.get('location');

      return {
        status: response.status,
        ok: response.ok,
        headers: response.headers,
        text,
        location,
        setCookies,
        durationMs,
        json: () => JSON.parse(text) as T,
      };
    });
  }

  async function get<T = unknown>(path: string, opts?: HttpRequestOptions): Promise<HttpResponse<T>> {
    return request<T>(path, { ...opts, method: 'GET' });
  }

  async function post<T = unknown>(path: string, body?: unknown, opts?: HttpRequestOptions): Promise<HttpResponse<T>> {
    const headers: Record<string, string> = { ...(opts?.headers ?? {}) };
    const serialized = serializeBody(body, headers);
    return request<T>(path, { ...opts, method: 'POST', headers, body: serialized });
  }

  async function put<T = unknown>(path: string, body?: unknown, opts?: HttpRequestOptions): Promise<HttpResponse<T>> {
    const headers: Record<string, string> = { ...(opts?.headers ?? {}) };
    const serialized = serializeBody(body, headers);
    return request<T>(path, { ...opts, method: 'PUT', headers, body: serialized });
  }

  async function patch<T = unknown>(path: string, body?: unknown, opts?: HttpRequestOptions): Promise<HttpResponse<T>> {
    const headers: Record<string, string> = { ...(opts?.headers ?? {}) };
    const serialized = serializeBody(body, headers);
    return request<T>(path, { ...opts, method: 'PATCH', headers, body: serialized });
  }

  async function del<T = unknown>(path: string, opts?: HttpRequestOptions): Promise<HttpResponse<T>> {
    return request<T>(path, { ...opts, method: 'DELETE' });
  }

  async function getHtml(path: string, opts?: HttpRequestOptions): Promise<HtmlResponse> {
    const res = await get<never>(path, {
      ...opts,
      headers: {
        accept: 'text/html,application/xhtml+xml,*/*',
        ...(opts?.headers ?? {}),
      },
    });
    return {
      ...res,
      html: res.text,
      redirectedTo: res.location,
    };
  }

  async function postJson<T = unknown>(
    path: string,
    body: unknown,
    opts?: HttpRequestOptions,
  ): Promise<HttpResponse<T>> {
    return request<T>(path, {
      ...opts,
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json',
        ...(opts?.headers ?? {}),
      },
      body: JSON.stringify(body),
    });
  }

  async function postForm<T = unknown>(
    path: string,
    fields: Record<string, string | string[]>,
    opts?: HttpRequestOptions,
  ): Promise<HttpResponse<T>> {
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(fields)) {
      if (Array.isArray(v)) {
        for (const item of v) {
          params.append(k, item);
        }
      } else {
        params.append(k, v);
      }
    }
    return request<T>(path, {
      ...opts,
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        ...(opts?.headers ?? {}),
      },
      body: params.toString(),
    });
  }

  async function postSignedStripeWebhook<T = unknown>(
    provider: string,
    rawBody: string,
    secret: string,
    timestampSec?: number,
  ): Promise<HttpResponse<T>> {
    const signature = buildStripeSignatureHeader(rawBody, secret, timestampSec);
    return request<T>(`/api/webhooks/payments/${encodeURIComponent(provider)}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'stripe-signature': signature,
      },
      body: rawBody,
    });
  }

  async function postUsageEvent<T = unknown>(
    payload: Record<string, unknown>,
    secretOrToken?: string,
  ): Promise<HttpResponse<T>> {
    const token = secretOrToken ?? env.usageIngestionSecret;
    const headers: Record<string, string> = {
      'content-type': 'application/json',
      accept: 'application/json',
    };
    if (token) {
      headers.authorization = `Bearer ${token}`;
      headers['x-api-key'] = token;
    }
    return request<T>('/api/usage/events', {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
  }

  async function getInvoicePdf(
    invoiceId: string,
    opts?: { preview?: boolean } & HttpRequestOptions,
  ): Promise<PdfResponse> {
    const query = opts?.preview ? '?preview=true' : '';
    const path = `/api/invoices/${encodeURIComponent(invoiceId)}/pdf${query}`;
    return executeWithTimeout(
      path,
      {
        ...opts,
        method: 'GET',
        headers: {
          accept: 'application/pdf,*/*',
          ...(opts?.headers ?? {}),
        },
      },
      async (response) => {
        const setCookies = extractSetCookies(response.headers);
        applySetCookiesToJar(cookieJar, setCookies);
        const bytes = new Uint8Array(await response.arrayBuffer());
        const isPdfHeader =
          bytes.length >= 5 &&
          bytes[0] === 0x25 &&
          bytes[1] === 0x50 &&
          bytes[2] === 0x44 &&
          bytes[3] === 0x46 &&
          bytes[4] === 0x2d;

        return {
          status: response.status,
          headers: response.headers,
          contentType: response.headers.get('content-type'),
          contentDisposition: response.headers.get('content-disposition'),
          bytes,
          isPdfHeader,
        };
      },
    );
  }

  async function runBackgroundJob<T = unknown>(jobCode?: string, secret?: string): Promise<HttpResponse<T>> {
    const runnerSecret = secret ?? env.jobRunnerSecret;
    const headers: Record<string, string> = {
      'content-type': 'application/json',
      accept: 'application/json',
    };
    if (runnerSecret) {
      headers.authorization = `Bearer ${runnerSecret}`;
    }
    const body = jobCode ? { jobCode } : {};
    return request<T>('/api/jobs/run', {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    });
  }

  async function checkHealth(timeoutMs = 3000): Promise<HttpResponse<HealthCheckPayload>> {
    return get<HealthCheckPayload>('/api/health', { timeoutMs });
  }

  async function probeHealth(timeoutMs = 2000): Promise<HealthProbeResult> {
    let res: HttpResponse<HealthCheckPayload>;
    try {
      res = await checkHealth(timeoutMs);
    } catch {
      return {
        reachable: false,
        isBluewave: false,
        healthy: false,
        status: null,
        payload: null,
        reason: 'connection_error',
      };
    }

    let parsed: unknown = null;
    let isJsonObject = false;
    try {
      parsed = res.json();
      if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
        isJsonObject = true;
      }
    } catch {
      isJsonObject = false;
    }

    if (!isJsonObject) {
      return {
        reachable: res.status > 0,
        isBluewave: false,
        healthy: false,
        status: res.status,
        payload: null,
        reason: 'non_json_response',
      };
    }

    const payload = parsed as HealthCheckPayload;

    if (!isBluewaveHealthPayload(payload)) {
      const serviceName =
        typeof payload.service === 'string' && payload.service.trim().length > 0
          ? payload.service.trim()
          : null;
      const reason = serviceName
        ? `foreign_service:${serviceName}`
        : res.status !== 200 && res.status !== 503
          ? `unexpected_status:${res.status}`
          : 'missing_bluewave_schema';

      return {
        reachable: res.status > 0,
        isBluewave: false,
        healthy: false,
        status: res.status,
        payload,
        reason,
      };
    }

    if (res.status !== 200 && res.status !== 503) {
      return {
        reachable: true,
        isBluewave: false,
        healthy: false,
        status: res.status,
        payload,
        reason: `unexpected_status:${res.status}`,
      };
    }

    const healthy = res.status === 200 && isBluewaveHealthyPayload(payload);
    return {
      reachable: true,
      isBluewave: true,
      healthy,
      status: res.status,
      payload,
      reason: healthy ? null : 'database_degraded',
    };
  }

  async function isServerReachable(timeoutMs = 2000): Promise<boolean> {
    return (await probeHealth(timeoutMs)).isBluewave;
  }

  return {
    baseUrl,
    getCookies,
    setCookie,
    clearCookies,
    getCookieHeader,
    request,
    get,
    post,
    put,
    patch,
    delete: del,
    getHtml,
    postJson,
    postForm,
    postSignedStripeWebhook,
    postUsageEvent,
    getInvoicePdf,
    runBackgroundJob,
    checkHealth,
    probeHealth,
    isServerReachable,
  };
}
