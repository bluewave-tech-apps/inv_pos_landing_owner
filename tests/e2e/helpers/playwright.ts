import { loadE2EEnv } from './env';
import type { E2EEnv } from './env';

export interface ParsedFormInput {
  name: string;
  type: string;
  required: boolean;
  value: string | null;
}

export interface ParsedForm {
  action: string | null;
  method: string;
  inputs: ParsedFormInput[];
}

export interface SsrDomDocument {
  readonly html: string;
  readonly title: string | null;
  readonly lang: string | null;
  readonly dir: string | null;
  meta(nameOrProp: string): string | null;
  headings(level?: 1 | 2 | 3 | 4 | 5 | 6): string[];
  links(): Array<{ href: string; text: string }>;
  forms(): ParsedForm[];
  textContent(): string;
  hasText(needle: string, caseSensitive?: boolean): boolean;
  countOccurrences(pattern: string | RegExp): number;
  hasRtlLogicalClasses(): boolean;
  findSecretLeakage(): string[];
}

export interface BrowserSession {
  readonly available: boolean;
  goto(pathOrUrl: string): Promise<void>;
  content(): Promise<string>;
  url(): string;
  close(): Promise<void>;
  readonly rawPage: unknown;
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&#x27;/gi, "'")
    .replace(/&nbsp;/gi, ' ');
}

const TAG_ATTRS_PATTERN = '(?:[^>"\']|"[^"]*"|\'[^\']*\')*';

function stripNonMarkupSections(fragment: string): string {
  return fragment
    .replace(new RegExp(`<script\\b${TAG_ATTRS_PATTERN}>[\\s\\S]*?<\\/script>`, 'gi'), ' ')
    .replace(new RegExp(`<style\\b${TAG_ATTRS_PATTERN}>[\\s\\S]*?<\\/style>`, 'gi'), ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ');
}

function stripTagsAndNormalize(fragment: string): string {
  const withoutScripts = stripNonMarkupSections(fragment);
  const stripped = withoutScripts.replace(/<(?:[^>"']|"[^"]*"|'[^']*')+>/g, ' ');
  return decodeHtmlEntities(stripped).replace(/\s+/g, ' ').trim();
}

function getAttr(tag: string, attrName: string): string | null {
  const escaped = attrName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`(?:^|\\s)${escaped}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i');
  const match = tag.match(re);
  if (!match) {
    return null;
  }
  const raw = match[1] ?? match[2] ?? match[3] ?? '';
  return decodeHtmlEntities(raw);
}

function hasBoolAttr(tag: string, attrName: string): boolean {
  const escaped = attrName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`(?:^|\\s)${escaped}(?:\\s*=\\s*(?:"[^"]*"|'[^']*'|[^\\s>]+)|\\s|\\/?>|$)`, 'i');
  return re.test(tag);
}

const SECRET_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: 'sb_secret_token_leak', regex: /\bsb_secret_[A-Za-z0-9_-]{8,}/g },
  { label: 'SUPABASE_SERVICE_ROLE_KEY_leak', regex: /\bSUPABASE_SERVICE_ROLE_KEY\b/g },
  { label: 'VITE_SUPABASE_SECRET_KEY_leak', regex: /\bVITE_SUPABASE_SECRET_KEY\b/g },
  { label: 'postgres_connection_string_leak', regex: /\bpostgres(?:ql)?:\/\/[^:\s"']+:[^@\s"']+@/gi },
  { label: 'stripe_live_secret_leak', regex: /\bsk_live_[A-Za-z0-9_-]{12,}/g },
  { label: 'stripe_test_secret_leak', regex: /\bsk_test_[A-Za-z0-9_-]{12,}/g },
  { label: 'stripe_webhook_secret_leak', regex: /\bwhsec_[A-Za-z0-9_-]{12,}/g },
  { label: 'private_key_pem_leak', regex: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/g },
];

export function parseSsrHtml(html: string): SsrDomDocument {
  const htmlTagMatch = html.match(new RegExp(`<html\\b(${TAG_ATTRS_PATTERN})>`, 'i'));
  const htmlTag = htmlTagMatch ? htmlTagMatch[0] : '';
  const lang = htmlTag ? getAttr(htmlTag, 'lang') : null;
  const dir = htmlTag ? getAttr(htmlTag, 'dir') : null;

  const titleMatch = html.match(new RegExp(`<title\\b${TAG_ATTRS_PATTERN}>([\\s\\S]*?)<\\/title>`, 'i'));
  const title = titleMatch ? decodeHtmlEntities(titleMatch[1] ?? '').replace(/\s+/g, ' ').trim() : null;

  const normalizedText = stripTagsAndNormalize(html);

  function meta(nameOrProp: string): string | null {
    const target = nameOrProp.toLowerCase();
    const metaTags = html.match(new RegExp(`<meta\\b${TAG_ATTRS_PATTERN}>`, 'gi')) ?? [];
    for (const tag of metaTags) {
      const name = getAttr(tag, 'name')?.toLowerCase();
      const prop = getAttr(tag, 'property')?.toLowerCase();
      if (name === target || prop === target) {
        return getAttr(tag, 'content');
      }
    }
    return null;
  }

  function headings(level?: 1 | 2 | 3 | 4 | 5 | 6): string[] {
    const pattern = level
      ? `<h${level}\\b${TAG_ATTRS_PATTERN}>([\\s\\S]*?)<\\/h${level}>`
      : `<h([1-6])\\b${TAG_ATTRS_PATTERN}>([\\s\\S]*?)<\\/h\\1>`;
    const re = new RegExp(pattern, 'gi');
    const results: string[] = [];
    let match: RegExpExecArray | null;
    while ((match = re.exec(html)) !== null) {
      const inner = level ? match[1] : match[2];
      const text = stripTagsAndNormalize(inner ?? '');
      if (text) {
        results.push(text);
      }
    }
    return results;
  }

  function links(): Array<{ href: string; text: string }> {
    const re = new RegExp(`<a\\b(${TAG_ATTRS_PATTERN})>([\\s\\S]*?)<\\/a>`, 'gi');
    const out: Array<{ href: string; text: string }> = [];
    let match: RegExpExecArray | null;
    while ((match = re.exec(html)) !== null) {
      const href = getAttr(`<a ${match[1]}>`, 'href');
      if (href !== null) {
        out.push({
          href,
          text: stripTagsAndNormalize(match[2] ?? ''),
        });
      }
    }
    return out;
  }

  function forms(): ParsedForm[] {
    const formRe = new RegExp(`<form\\b(${TAG_ATTRS_PATTERN})>([\\s\\S]*?)<\\/form>`, 'gi');
    const out: ParsedForm[] = [];
    let match: RegExpExecArray | null;
    while ((match = formRe.exec(html)) !== null) {
      const formTag = `<form ${match[1]}>`;
      const action = getAttr(formTag, 'action');
      const method = (getAttr(formTag, 'method') ?? 'get').toLowerCase();
      const body = match[2] ?? '';

      const inputs: ParsedFormInput[] = [];
      const fieldRe = new RegExp(`<(input|textarea|select)\\b(${TAG_ATTRS_PATTERN})>`, 'gi');
      let fieldMatch: RegExpExecArray | null;
      while ((fieldMatch = fieldRe.exec(body)) !== null) {
        const tagName = (fieldMatch[1] ?? 'input').toLowerCase();
        const fullTag = `<${tagName} ${fieldMatch[2] ?? ''}>`;
        const name = getAttr(fullTag, 'name') ?? '';
        const type = tagName === 'input' ? (getAttr(fullTag, 'type') ?? 'text').toLowerCase() : tagName;
        const required = hasBoolAttr(fullTag, 'required');
        const value = getAttr(fullTag, 'value');
        inputs.push({ name, type, required, value });
      }

      out.push({ action, method, inputs });
    }
    return out;
  }

  function textContent(): string {
    return normalizedText;
  }

  function hasText(needle: string, caseSensitive = false): boolean {
    if (!needle) {
      return false;
    }
    if (caseSensitive) {
      return normalizedText.includes(needle);
    }
    return normalizedText.toLowerCase().includes(needle.toLowerCase());
  }

  function countOccurrences(pattern: string | RegExp): number {
    if (typeof pattern === 'string') {
      if (!pattern) {
        return 0;
      }
      let count = 0;
      let idx = 0;
      while ((idx = normalizedText.indexOf(pattern, idx)) !== -1) {
        count += 1;
        idx += pattern.length;
      }
      return count;
    }
    const flags = pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`;
    const globalRe = new RegExp(pattern.source, flags);
    const matches = normalizedText.match(globalRe);
    return matches ? matches.length : 0;
  }

  function hasRtlLogicalClasses(): boolean {
    const cleaned = stripNonMarkupSections(html);
    const classAttrRe = /(?:^|\s)class\s*=\s*(?:"([^"]*)"|'([^']*)')/gi;
    const logicalRe = /(?:^|[\s:])(?:(?:ms|me|ps|pe|start|end|rounded-s|rounded-e|border-s|border-e)-|text-(?:start|end)(?=$|\s))/;
    let match: RegExpExecArray | null;
    while ((match = classAttrRe.exec(cleaned)) !== null) {
      const value = match[1] ?? match[2] ?? '';
      if (logicalRe.test(value)) {
        return true;
      }
    }
    return false;
  }

  function findSecretLeakage(): string[] {
    const findings: string[] = [];
    for (const item of SECRET_PATTERNS) {
      item.regex.lastIndex = 0;
      if (item.regex.test(html)) {
        findings.push(item.label);
      }
    }
    return findings;
  }

  return {
    html,
    title,
    lang,
    dir,
    meta,
    headings,
    links,
    forms,
    textContent,
    hasText,
    countOccurrences,
    hasRtlLogicalClasses,
    findSecretLeakage,
  };
}

export async function isPlaywrightAvailable(): Promise<boolean> {
  try {
    const modName = 'playwright';
    const pw = (await import(modName)) as { chromium?: unknown };
    return Boolean(pw && pw.chromium);
  } catch {
    return false;
  }
}

export async function openBrowserSession(opts?: {
  env?: E2EEnv;
  baseUrl?: string;
}): Promise<BrowserSession> {
  const env = opts?.env ?? loadE2EEnv();
  const baseUrl = (opts?.baseUrl ?? env.baseUrl).replace(/\/+$/, '');

  if (!env.e2eBrowser) {
    return {
      available: false,
      goto: async () => {
        throw new Error('Browser session disabled (set E2E_BROWSER=1 to enable Playwright)');
      },
      content: async () => '',
      url: () => '',
      close: async () => undefined,
      rawPage: null,
    };
  }

  try {
    const modName = 'playwright';
    const pw = (await import(modName)) as {
      chromium: {
        launch: (options: { headless: boolean }) => Promise<{
          newContext: () => Promise<{
            newPage: () => Promise<{
              goto: (url: string, opts?: { waitUntil?: string }) => Promise<unknown>;
              content: () => Promise<string>;
              url: () => string;
            }>;
            close: () => Promise<void>;
          }>;
          close: () => Promise<void>;
        }>;
      };
    };

    const browser = await pw.chromium.launch({ headless: true });
    const context = await browser.newContext();
    const page = await context.newPage();

    return {
      available: true,
      goto: async (pathOrUrl: string) => {
        const target = /^https?:\/\//i.test(pathOrUrl)
          ? pathOrUrl
          : `${baseUrl}${pathOrUrl.startsWith('/') ? pathOrUrl : `/${pathOrUrl}`}`;
        await page.goto(target, { waitUntil: 'networkidle' });
      },
      content: async () => page.content(),
      url: () => page.url(),
      close: async () => {
        await context.close().catch(() => undefined);
        await browser.close().catch(() => undefined);
      },
      rawPage: page,
    };
  } catch {
    return {
      available: false,
      goto: async () => {
        throw new Error('Playwright package is not installed or browser binary unavailable');
      },
      content: async () => '',
      url: () => '',
      close: async () => undefined,
      rawPage: null,
    };
  }
}
