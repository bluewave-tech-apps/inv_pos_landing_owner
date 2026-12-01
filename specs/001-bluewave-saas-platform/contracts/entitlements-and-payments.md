# Entitlements & Payment Provider Contracts

**Branch**: `001-bluewave-saas-platform`  
**Modules**: `src/server/entitlements.ts`, `src/server/payments/adapter.ts`

---

## 1. Centralized Entitlement Resolver Contract

```ts
export type EntitlementSource = 'plan' | 'addon' | 'override' | 'disabled';

export interface ResolvedFeatureEntitlement {
  featureId: string;
  featureCode: string;
  valueType: 'boolean' | 'numeric_limit' | 'tier' | 'metered';
  isEnabled: boolean;
  limitValue: number | null; // null when isUnlimited === true or not numeric
  isUnlimited: boolean;
  tierValue: string | null;
  source: EntitlementSource;
  overrideExpiresAt: string | null;
}

export interface ResolvedTenantEntitlements {
  tenantId: string;
  tenantStatus: string;
  subscriptionId: string | null;
  subscriptionStatus: string | null;
  planId: string | null;
  planVersionId: string | null;
  inGracePeriod: boolean;
  resolvedAt: string;
  features: Record<string, ResolvedFeatureEntitlement>;
}

export interface LimitCheckResult {
  allowed: boolean;
  featureCode: string;
  currentUsage: number;
  limitValue: number | null;
  isUnlimited: boolean;
  reason?: 'TENANT_SUSPENDED' | 'SUBSCRIPTION_INACTIVE' | 'FEATURE_DISABLED' | 'LIMIT_EXCEEDED';
}
```

### Resolution Precedence (`resolveTenantEntitlements(tenantId)`)
1. Verify tenant exists and `status IN ('onboarding','trial','active','past_due')`. (`suspended`, `cancelled`, `archived` yield all paid features disabled.)
2. Load primary `subscriptions` row where `status IN ('trialing','active','past_due')` (with `past_due` permitted only while `now() <= grace_until`).
3. Load base `plan_features` + `plan_limits` for `subscriptions.plan_version_id`.
4. Merge active `tenant_addons` / `subscription_items` (`item_type = 'addon'`) additively (enabling features or adding `quantity_increment * quantity` to numeric limits).
5. Apply active `tenant_entitlement_overrides` where `revoked_at IS NULL AND starts_at <= now() AND (expires_at IS NULL OR expires_at > now())` (highest precedence).
6. Sync snapshot to `bluewave_core.tenant_entitlements` and return `ResolvedTenantEntitlements`. Both server guards and client UI capability hooks consume this single contract.

---

## 2. Payment Provider Abstraction Contract

```ts
export type NormalizedPaymentStatus =
  | 'pending'
  | 'processing'
  | 'succeeded'
  | 'failed'
  | 'partially_refunded'
  | 'refunded'
  | 'cancelled';

export interface CreatePaymentIntentInput {
  tenantId: string;
  invoiceId: string;
  amount: string; // Decimal string e.g. "149.0000"
  currencyCode: string;
  billingEmail: string;
  idempotencyKey: string;
  metadata?: Record<string, string>;
}

export interface CreatePaymentIntentResult {
  providerCode: string;
  externalReference: string;
  clientActionUrl?: string;
  status: NormalizedPaymentStatus;
}

export interface RefundPaymentInput {
  paymentId: string;
  externalReference: string;
  amount: string;
  currencyCode: string;
  reason: string;
  idempotencyKey: string;
}

export interface VerifiedWebhookEvent {
  externalEventId: string;
  eventType: string;
  externalPaymentReference: string | null;
  status: NormalizedPaymentStatus | null;
  amount: string | null;
  currencyCode: string | null;
  sanitizedPayload: Record<string, unknown>;
}

export interface PaymentProviderAdapter {
  readonly providerCode: string;
  createCheckoutOrIntent(input: CreatePaymentIntentInput): Promise<CreatePaymentIntentResult>;
  refundPayment(input: RefundPaymentInput): Promise<{ externalRefundId: string; status: 'pending' | 'succeeded' | 'failed' }>;
  verifyWebhookSignature(rawBody: string, headers: Headers): Promise<boolean>;
  parseWebhookEvent(rawBody: string): Promise<VerifiedWebhookEvent>;
}
```

### Launch Adapters
- **`ManualBankTransferAdapter`** (`providerCode = 'manual_bank_transfer'`): Records pending/settled bank transfers and manual receipts via `recordManualPayment`; `verifyWebhookSignature` returns `false` (no external webhooks).
- **`StripePaymentAdapter`** (`providerCode = 'stripe'`): Uses server-only `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` (optional until live credentials configured), verifies `stripe-signature` header via HMAC-SHA256 timestamp check, and maps `payment_intent.succeeded`, `payment_intent.payment_failed`, `charge.refunded`, and `invoice.paid` into `VerifiedWebhookEvent`.
