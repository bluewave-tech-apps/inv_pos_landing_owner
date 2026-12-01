import { randomBytes, randomUUID } from 'node:crypto';

export interface CleanupRegistry {
  register(label: string, fn: () => Promise<void> | void): void;
  runAll(): Promise<{ executed: number; errors: Array<{ label: string; error: unknown }> }>;
  size(): number;
}

export function createRunId(prefix = 'e2e'): string {
  const timePart = Date.now().toString(36);
  const randPart = randomBytes(4).toString('hex');
  return `${prefix}_${timePart}_${randPart}`;
}

export function createCleanupRegistry(): CleanupRegistry {
  const entries: Array<{ label: string; fn: () => Promise<void> | void }> = [];

  function register(label: string, fn: () => Promise<void> | void): void {
    entries.push({ label, fn });
  }

  async function runAll(): Promise<{ executed: number; errors: Array<{ label: string; error: unknown }> }> {
    const errors: Array<{ label: string; error: unknown }> = [];
    let executed = 0;

    while (entries.length > 0) {
      const entry = entries.pop()!;
      try {
        await entry.fn();
      } catch (error) {
        errors.push({ label: entry.label, error });
      }
      executed += 1;
    }

    return { executed, errors };
  }

  function size(): number {
    return entries.length;
  }

  return {
    register,
    runAll,
    size,
  };
}

export function buildRegistrationPayload(
  runId: string,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  const suffix = randomBytes(3).toString('hex');
  return {
    companyName: `BlueWave E2E Logistics ${runId} ${suffix}`,
    contactName: `E2E Owner ${suffix}`,
    email: `${runId}_reg_${suffix}@bluewave-e2e.local`,
    phone: '+1-555-010-2040',
    countryId: overrides.countryId ?? randomUUID(),
    activityIds: overrides.activityIds ?? [randomUUID()],
    productIds: overrides.productIds ?? [randomUUID()],
    employeeCountRange: '11-50',
    additionalNotes: `E2E registration test run ${runId}`,
    honeypot: '',
    ...overrides,
  };
}

export function buildInquiryPayload(
  runId: string,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  const suffix = randomBytes(3).toString('hex');
  return {
    inquiryType: 'sales',
    fullName: `E2E Prospect ${suffix}`,
    email: `${runId}_inq_${suffix}@bluewave-e2e.local`,
    phone: '+1-555-019-8800',
    companyName: `Prospect Co ${runId}`,
    subject: `E2E Inquiry ${runId} ${suffix}`,
    message: `Automated E2E inquiry verification payload for run ${runId}.`,
    honeypot: '',
    ...overrides,
  };
}

export function buildTenantSeed(
  runId: string,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  const suffix = randomBytes(3).toString('hex');
  const slugBase = `${runId}-${suffix}`.toLowerCase().replace(/[^a-z0-9-]+/g, '-');
  return {
    tenant_code: `BW-${slugBase.slice(0, 24).toUpperCase()}`,
    slug: slugBase,
    company_name: `E2E Tenant ${runId} ${suffix}`,
    legal_name: `E2E Tenant ${runId} ${suffix} LLC`,
    email: `${runId}_tenant_${suffix}@bluewave-e2e.local`,
    status: 'trial',
    default_currency_code: 'USD',
    default_locale: 'en',
    timezone: 'UTC',
    is_public_reference: false,
    public_reference_opted_out: false,
    ...overrides,
  };
}

export function buildProductSeed(
  runId: string,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  const suffix = randomBytes(3).toString('hex');
  const code = `${runId}_prod_${suffix}`.toLowerCase().replace(/[^a-z0-9_]+/g, '_');
  const slug = code.replace(/_/g, '-');
  return {
    code,
    slug,
    name: `E2E Product ${runId} ${suffix}`,
    product_type: 'core_app',
    status: 'published',
    is_public_visible: true,
    is_featured: false,
    short_description: `Automated E2E test product for ${runId}`,
    ...overrides,
  };
}

export function buildPlanSeed(
  runId: string,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  const suffix = randomBytes(3).toString('hex');
  const code = `${runId}_plan_${suffix}`.toLowerCase().replace(/[^a-z0-9_]+/g, '_');
  const slug = code.replace(/_/g, '-');
  return {
    code,
    slug,
    name: `E2E Plan ${runId} ${suffix}`,
    pricing_model: 'hybrid',
    status: 'published',
    is_public: true,
    trial_days: 14,
    ...overrides,
  };
}

export function buildUsageEventPayload(
  runId: string,
  tenantId: string,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  const suffix = randomBytes(3).toString('hex');
  return {
    tenantId,
    productCode: 'shipping_delivery',
    metricCode: 'shipment_created',
    idempotencyKey: `${runId}_ship_${suffix}`,
    quantity: 1,
    occurredAt: new Date().toISOString(),
    sourceSystem: 'e2e-harness',
    metadata: {
      runId,
      referenceId: `ord_${suffix}`,
    },
    ...overrides,
  };
}

export function buildStripeWebhookPayload(
  runId: string,
  eventType: string,
  dataObject: Record<string, unknown>,
): string {
  const suffix = randomBytes(4).toString('hex');
  return JSON.stringify({
    id: `evt_${runId}_${suffix}`,
    object: 'event',
    api_version: '2024-06-20',
    created: Math.floor(Date.now() / 1000),
    type: eventType,
    data: {
      object: dataObject,
    },
  });
}

export function buildSupportTicketSeed(
  runId: string,
  tenantId: string,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  const suffix = randomBytes(3).toString('hex');
  return {
    tenant_id: tenantId,
    ticket_number: `TKT-${runId.slice(-6).toUpperCase()}-${suffix.toUpperCase()}`,
    subject: `E2E Support Ticket ${runId} ${suffix}`,
    description: `Automated E2E support ticket created for run ${runId}`,
    status: 'open',
    ...overrides,
  };
}
