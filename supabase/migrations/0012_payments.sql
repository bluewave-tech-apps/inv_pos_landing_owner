-- 0012_payments.sql
-- Provider-independent payment gateways, payment methods, payments, transactions,
-- invoice allocations, refunds, and deduplicated webhook events.

-- 1. payment_providers
CREATE TABLE IF NOT EXISTS bluewave_core.payment_providers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  supports_webhooks boolean NOT NULL DEFAULT false,
  supports_refunds boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE bluewave_core.payment_providers IS 'Registered payment providers (manual_bank_transfer, stripe, future gateways)';
COMMENT ON COLUMN bluewave_core.payment_providers.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.payment_providers.code IS 'Unique provider adapter code';
COMMENT ON COLUMN bluewave_core.payment_providers.name IS 'Provider display name';
COMMENT ON COLUMN bluewave_core.payment_providers.is_active IS 'Whether provider is enabled';
COMMENT ON COLUMN bluewave_core.payment_providers.supports_webhooks IS 'Whether provider delivers signed webhooks';
COMMENT ON COLUMN bluewave_core.payment_providers.supports_refunds IS 'Whether provider supports refunds';
COMMENT ON COLUMN bluewave_core.payment_providers.created_at IS 'Row creation timestamp';
COMMENT ON COLUMN bluewave_core.payment_providers.updated_at IS 'Row last modification timestamp';

DROP TRIGGER IF EXISTS trg_payment_providers_updated_at ON bluewave_core.payment_providers;
CREATE TRIGGER trg_payment_providers_updated_at
  BEFORE UPDATE ON bluewave_core.payment_providers
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.set_updated_at();

ALTER TABLE bluewave_core.payment_providers ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.payment_providers FORCE ROW LEVEL SECURITY;

-- 2. payment_provider_accounts
CREATE TABLE IF NOT EXISTS bluewave_core.payment_provider_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_id uuid NOT NULL REFERENCES bluewave_core.payment_providers(id) ON DELETE CASCADE,
  account_label text NOT NULL,
  environment text NOT NULL CHECK (environment IN ('sandbox', 'production')),
  public_config jsonb NOT NULL DEFAULT '{}'::jsonb,
  is_default boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE bluewave_core.payment_provider_accounts IS 'Configured non-secret provider account settings';
COMMENT ON COLUMN bluewave_core.payment_provider_accounts.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.payment_provider_accounts.provider_id IS 'Parent payment_providers UUID';
COMMENT ON COLUMN bluewave_core.payment_provider_accounts.account_label IS 'Human-readable account label';
COMMENT ON COLUMN bluewave_core.payment_provider_accounts.environment IS 'Deployment environment (sandbox, production)';
COMMENT ON COLUMN bluewave_core.payment_provider_accounts.public_config IS 'Non-secret JSONB config';
COMMENT ON COLUMN bluewave_core.payment_provider_accounts.is_default IS 'Whether this is the default account for the provider';
COMMENT ON COLUMN bluewave_core.payment_provider_accounts.is_active IS 'Whether account is active';
COMMENT ON COLUMN bluewave_core.payment_provider_accounts.created_at IS 'Row creation timestamp';
COMMENT ON COLUMN bluewave_core.payment_provider_accounts.updated_at IS 'Row last modification timestamp';

DROP TRIGGER IF EXISTS trg_payment_provider_accounts_updated_at ON bluewave_core.payment_provider_accounts;
CREATE TRIGGER trg_payment_provider_accounts_updated_at
  BEFORE UPDATE ON bluewave_core.payment_provider_accounts
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.set_updated_at();

ALTER TABLE bluewave_core.payment_provider_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.payment_provider_accounts FORCE ROW LEVEL SECURITY;

-- 3. payment_methods
CREATE TABLE IF NOT EXISTS bluewave_core.payment_methods (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE bluewave_core.payment_methods IS 'Supported payment method classifications (card, bank_transfer, cash, wire, wallet)';
COMMENT ON COLUMN bluewave_core.payment_methods.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.payment_methods.code IS 'Unique payment method code';
COMMENT ON COLUMN bluewave_core.payment_methods.name IS 'Payment method display name';
COMMENT ON COLUMN bluewave_core.payment_methods.is_active IS 'Whether method is active';
COMMENT ON COLUMN bluewave_core.payment_methods.created_at IS 'Row creation timestamp';
COMMENT ON COLUMN bluewave_core.payment_methods.updated_at IS 'Row last modification timestamp';

DROP TRIGGER IF EXISTS trg_payment_methods_updated_at ON bluewave_core.payment_methods;
CREATE TRIGGER trg_payment_methods_updated_at
  BEFORE UPDATE ON bluewave_core.payment_methods
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.set_updated_at();

ALTER TABLE bluewave_core.payment_methods ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.payment_methods FORCE ROW LEVEL SECURITY;

-- 4. tenant_payment_methods (zero raw PAN/CVV columns)
CREATE TABLE IF NOT EXISTS bluewave_core.tenant_payment_methods (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES bluewave_core.tenants(id) ON DELETE CASCADE,
  provider_id uuid NOT NULL REFERENCES bluewave_core.payment_providers(id) ON DELETE RESTRICT,
  payment_method_id uuid NOT NULL REFERENCES bluewave_core.payment_methods(id) ON DELETE RESTRICT,
  provider_token_ref text NULL,
  masked_label text NOT NULL,
  expiry_month smallint NULL CHECK (expiry_month IS NULL OR (expiry_month BETWEEN 1 AND 12)),
  expiry_year smallint NULL,
  is_default boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE bluewave_core.tenant_payment_methods IS 'Tokenized masked payment method references per tenant (zero raw PAN/CVV)';
COMMENT ON COLUMN bluewave_core.tenant_payment_methods.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.tenant_payment_methods.tenant_id IS 'Tenant UUID';
COMMENT ON COLUMN bluewave_core.tenant_payment_methods.provider_id IS 'Payment provider UUID';
COMMENT ON COLUMN bluewave_core.tenant_payment_methods.payment_method_id IS 'Payment method type UUID';
COMMENT ON COLUMN bluewave_core.tenant_payment_methods.provider_token_ref IS 'Provider payment method token reference';
COMMENT ON COLUMN bluewave_core.tenant_payment_methods.masked_label IS 'Masked display label (e.g., Visa •••• 4242)';
COMMENT ON COLUMN bluewave_core.tenant_payment_methods.expiry_month IS 'Card expiry month (1-12)';
COMMENT ON COLUMN bluewave_core.tenant_payment_methods.expiry_year IS 'Card expiry year';
COMMENT ON COLUMN bluewave_core.tenant_payment_methods.is_default IS 'Whether this is the tenant default method';
COMMENT ON COLUMN bluewave_core.tenant_payment_methods.is_active IS 'Whether method is active';
COMMENT ON COLUMN bluewave_core.tenant_payment_methods.created_at IS 'Row creation timestamp';
COMMENT ON COLUMN bluewave_core.tenant_payment_methods.updated_at IS 'Row last modification timestamp';

DROP TRIGGER IF EXISTS trg_tenant_payment_methods_updated_at ON bluewave_core.tenant_payment_methods;
CREATE TRIGGER trg_tenant_payment_methods_updated_at
  BEFORE UPDATE ON bluewave_core.tenant_payment_methods
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.set_updated_at();

ALTER TABLE bluewave_core.tenant_payment_methods ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.tenant_payment_methods FORCE ROW LEVEL SECURITY;

-- 5. payments
CREATE TABLE IF NOT EXISTS bluewave_core.payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_number text NOT NULL UNIQUE,
  tenant_id uuid NOT NULL REFERENCES bluewave_core.tenants(id) ON DELETE RESTRICT,
  billing_customer_id uuid NOT NULL REFERENCES bluewave_core.billing_customers(id) ON DELETE RESTRICT,
  provider_id uuid NOT NULL REFERENCES bluewave_core.payment_providers(id) ON DELETE RESTRICT,
  payment_method_id uuid NOT NULL REFERENCES bluewave_core.payment_methods(id) ON DELETE RESTRICT,
  currency_code char(3) NOT NULL REFERENCES bluewave_core.currencies(code) ON DELETE RESTRICT,
  amount numeric(18, 4) NOT NULL CHECK (amount > 0),
  allocated_amount numeric(18, 4) NOT NULL DEFAULT 0 CHECK (allocated_amount >= 0),
  refunded_amount numeric(18, 4) NOT NULL DEFAULT 0 CHECK (refunded_amount >= 0),
  status text NOT NULL CHECK (
    status IN ('pending', 'processing', 'succeeded', 'failed', 'partially_refunded', 'refunded', 'cancelled')
  ),
  external_reference text NULL,
  received_at timestamptz NULL,
  recorded_by uuid NULL REFERENCES bluewave_core.platform_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE bluewave_core.payments IS 'Payment ledger records settled manually or via payment provider webhooks';
COMMENT ON COLUMN bluewave_core.payments.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.payments.payment_number IS 'Unique sequential or generated payment number';
COMMENT ON COLUMN bluewave_core.payments.tenant_id IS 'Paying tenant UUID';
COMMENT ON COLUMN bluewave_core.payments.billing_customer_id IS 'Billing customer UUID';
COMMENT ON COLUMN bluewave_core.payments.provider_id IS 'Payment provider UUID';
COMMENT ON COLUMN bluewave_core.payments.payment_method_id IS 'Payment method UUID';
COMMENT ON COLUMN bluewave_core.payments.currency_code IS 'ISO 4217 currency code';
COMMENT ON COLUMN bluewave_core.payments.amount IS 'Gross payment amount';
COMMENT ON COLUMN bluewave_core.payments.allocated_amount IS 'Total amount allocated across invoices';
COMMENT ON COLUMN bluewave_core.payments.refunded_amount IS 'Total amount refunded';
COMMENT ON COLUMN bluewave_core.payments.status IS 'Normalized payment lifecycle status';
COMMENT ON COLUMN bluewave_core.payments.external_reference IS 'External gateway payment intent or bank transfer reference';
COMMENT ON COLUMN bluewave_core.payments.received_at IS 'Timestamp when payment was received/settled';
COMMENT ON COLUMN bluewave_core.payments.recorded_by IS 'Platform user UUID if recorded manually';
COMMENT ON COLUMN bluewave_core.payments.created_at IS 'Row creation timestamp';
COMMENT ON COLUMN bluewave_core.payments.updated_at IS 'Row last modification timestamp';

DROP TRIGGER IF EXISTS trg_payments_updated_at ON bluewave_core.payments;
CREATE TRIGGER trg_payments_updated_at
  BEFORE UPDATE ON bluewave_core.payments
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.set_updated_at();

ALTER TABLE bluewave_core.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.payments FORCE ROW LEVEL SECURITY;

-- 6. payment_transactions (append-only)
CREATE TABLE IF NOT EXISTS bluewave_core.payment_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id uuid NOT NULL REFERENCES bluewave_core.payments(id) ON DELETE CASCADE,
  transaction_type text NOT NULL CHECK (
    transaction_type IN ('authorization', 'capture', 'settlement', 'retry', 'failure')
  ),
  provider_transaction_id text NULL,
  amount numeric(18, 4) NOT NULL,
  status text NOT NULL,
  failure_code text NULL,
  failure_message text NULL,
  raw_metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE bluewave_core.payment_transactions IS 'Append-only gateway transaction attempt log per payment';
COMMENT ON COLUMN bluewave_core.payment_transactions.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.payment_transactions.payment_id IS 'Parent payment UUID';
COMMENT ON COLUMN bluewave_core.payment_transactions.transaction_type IS 'Transaction phase';
COMMENT ON COLUMN bluewave_core.payment_transactions.provider_transaction_id IS 'Provider transaction identifier';
COMMENT ON COLUMN bluewave_core.payment_transactions.amount IS 'Transaction amount';
COMMENT ON COLUMN bluewave_core.payment_transactions.status IS 'Transaction outcome status';
COMMENT ON COLUMN bluewave_core.payment_transactions.failure_code IS 'Optional gateway failure code';
COMMENT ON COLUMN bluewave_core.payment_transactions.failure_message IS 'Optional gateway failure message';
COMMENT ON COLUMN bluewave_core.payment_transactions.raw_metadata IS 'Sanitized provider metadata JSONB';
COMMENT ON COLUMN bluewave_core.payment_transactions.created_at IS 'Event timestamp';

DROP TRIGGER IF EXISTS trg_payment_transactions_immutable ON bluewave_core.payment_transactions;
CREATE TRIGGER trg_payment_transactions_immutable
  BEFORE UPDATE OR DELETE ON bluewave_core.payment_transactions
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.prevent_finalized_mutation('append_only');

ALTER TABLE bluewave_core.payment_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.payment_transactions FORCE ROW LEVEL SECURITY;

-- 7. payment_allocations
CREATE TABLE IF NOT EXISTS bluewave_core.payment_allocations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id uuid NOT NULL REFERENCES bluewave_core.payments(id) ON DELETE RESTRICT,
  invoice_id uuid NOT NULL REFERENCES bluewave_core.invoices(id) ON DELETE RESTRICT,
  amount numeric(18, 4) NOT NULL CHECK (amount > 0),
  allocated_at timestamptz NOT NULL DEFAULT now(),
  allocated_by uuid NULL REFERENCES bluewave_core.platform_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE bluewave_core.payment_allocations IS 'Partial or full allocations of payments onto finalized invoices';
COMMENT ON COLUMN bluewave_core.payment_allocations.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.payment_allocations.payment_id IS 'Parent payment UUID';
COMMENT ON COLUMN bluewave_core.payment_allocations.invoice_id IS 'Target invoice UUID';
COMMENT ON COLUMN bluewave_core.payment_allocations.amount IS 'Allocated settlement amount';
COMMENT ON COLUMN bluewave_core.payment_allocations.allocated_at IS 'Allocation timestamp';
COMMENT ON COLUMN bluewave_core.payment_allocations.allocated_by IS 'Platform user UUID';
COMMENT ON COLUMN bluewave_core.payment_allocations.created_at IS 'Row creation timestamp';

ALTER TABLE bluewave_core.payment_allocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.payment_allocations FORCE ROW LEVEL SECURITY;

-- 8. refunds
CREATE TABLE IF NOT EXISTS bluewave_core.refunds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  refund_number text NOT NULL UNIQUE,
  payment_id uuid NOT NULL REFERENCES bluewave_core.payments(id) ON DELETE RESTRICT,
  invoice_id uuid NULL REFERENCES bluewave_core.invoices(id) ON DELETE SET NULL,
  amount numeric(18, 4) NOT NULL CHECK (amount > 0),
  currency_code char(3) NOT NULL REFERENCES bluewave_core.currencies(code) ON DELETE RESTRICT,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'succeeded', 'failed')),
  reason text NOT NULL CHECK (length(trim(reason)) > 0),
  external_refund_id text NULL,
  processed_by uuid NULL REFERENCES bluewave_core.platform_users(id) ON DELETE SET NULL,
  processed_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE bluewave_core.refunds IS 'Full or partial payment refunds with provider tracking';
COMMENT ON COLUMN bluewave_core.refunds.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.refunds.refund_number IS 'Unique refund reference number';
COMMENT ON COLUMN bluewave_core.refunds.payment_id IS 'Original payment UUID';
COMMENT ON COLUMN bluewave_core.refunds.invoice_id IS 'Optional associated invoice UUID';
COMMENT ON COLUMN bluewave_core.refunds.amount IS 'Refunded amount';
COMMENT ON COLUMN bluewave_core.refunds.currency_code IS 'ISO 4217 currency code';
COMMENT ON COLUMN bluewave_core.refunds.status IS 'Refund processing status';
COMMENT ON COLUMN bluewave_core.refunds.reason IS 'Mandatory refund reason';
COMMENT ON COLUMN bluewave_core.refunds.external_refund_id IS 'External provider refund ID';
COMMENT ON COLUMN bluewave_core.refunds.processed_by IS 'Platform user UUID';
COMMENT ON COLUMN bluewave_core.refunds.processed_at IS 'Timestamp when refund settled';
COMMENT ON COLUMN bluewave_core.refunds.created_at IS 'Row creation timestamp';
COMMENT ON COLUMN bluewave_core.refunds.updated_at IS 'Row last modification timestamp';

DROP TRIGGER IF EXISTS trg_refunds_updated_at ON bluewave_core.refunds;
CREATE TRIGGER trg_refunds_updated_at
  BEFORE UPDATE ON bluewave_core.refunds
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.set_updated_at();

ALTER TABLE bluewave_core.refunds ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.refunds FORCE ROW LEVEL SECURITY;

-- 9. payment_webhook_events
CREATE TABLE IF NOT EXISTS bluewave_core.payment_webhook_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_id uuid NOT NULL REFERENCES bluewave_core.payment_providers(id) ON DELETE RESTRICT,
  external_event_id text NOT NULL,
  event_type text NOT NULL,
  signature_verified boolean NOT NULL DEFAULT false,
  processing_status text NOT NULL DEFAULT 'received' CHECK (
    processing_status IN ('received', 'processed', 'ignored', 'failed')
  ),
  retry_count int NOT NULL DEFAULT 0 CHECK (retry_count >= 0),
  error_message text NULL,
  sanitized_payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  processed_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider_id, external_event_id)
);

COMMENT ON TABLE bluewave_core.payment_webhook_events IS 'Idempotency-protected log of verified payment provider webhooks';
COMMENT ON COLUMN bluewave_core.payment_webhook_events.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.payment_webhook_events.provider_id IS 'Payment provider UUID';
COMMENT ON COLUMN bluewave_core.payment_webhook_events.external_event_id IS 'Unique provider event identifier for deduplication';
COMMENT ON COLUMN bluewave_core.payment_webhook_events.event_type IS 'Normalized or raw provider event type';
COMMENT ON COLUMN bluewave_core.payment_webhook_events.signature_verified IS 'Whether cryptographic webhook signature passed';
COMMENT ON COLUMN bluewave_core.payment_webhook_events.processing_status IS 'Webhook processing state';
COMMENT ON COLUMN bluewave_core.payment_webhook_events.retry_count IS 'Number of retries attempted';
COMMENT ON COLUMN bluewave_core.payment_webhook_events.error_message IS 'Last failure reason if processing failed';
COMMENT ON COLUMN bluewave_core.payment_webhook_events.sanitized_payload IS 'Sanitized webhook payload JSONB';
COMMENT ON COLUMN bluewave_core.payment_webhook_events.processed_at IS 'Timestamp when processed';
COMMENT ON COLUMN bluewave_core.payment_webhook_events.created_at IS 'Row creation timestamp';
COMMENT ON COLUMN bluewave_core.payment_webhook_events.updated_at IS 'Row last modification timestamp';

DROP TRIGGER IF EXISTS trg_payment_webhook_events_updated_at ON bluewave_core.payment_webhook_events;
CREATE TRIGGER trg_payment_webhook_events_updated_at
  BEFORE UPDATE ON bluewave_core.payment_webhook_events
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.set_updated_at();

ALTER TABLE bluewave_core.payment_webhook_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.payment_webhook_events FORCE ROW LEVEL SECURITY;
