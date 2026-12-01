-- 0013_usage_and_metering.sql
-- Built-in shipping & usage-based metering, pricing rules, idempotent events,
-- prepaid packages, threshold alerts, balances, transactions, and overages.

-- 1. usage_metrics
CREATE TABLE IF NOT EXISTS bluewave_core.usage_metrics (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text UNIQUE NOT NULL,
  name text NOT NULL,
  product_id uuid NULL REFERENCES bluewave_core.products(id) ON DELETE SET NULL,
  unit_label text NOT NULL,
  aggregation_method text NOT NULL DEFAULT 'sum' CHECK (aggregation_method IN ('sum', 'count', 'max')),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE bluewave_core.usage_metrics IS 'Metered usage metric definitions including shipping shipments, orders, and tracking requests';
COMMENT ON COLUMN bluewave_core.usage_metrics.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.usage_metrics.code IS 'Unique metric machine identifier (e.g., shipment_created)';
COMMENT ON COLUMN bluewave_core.usage_metrics.name IS 'Human-readable metric name';
COMMENT ON COLUMN bluewave_core.usage_metrics.product_id IS 'Optional associated product UUID';
COMMENT ON COLUMN bluewave_core.usage_metrics.unit_label IS 'Unit label displayed on bills and dashboards';
COMMENT ON COLUMN bluewave_core.usage_metrics.aggregation_method IS 'Aggregation mode (sum, count, max)';
COMMENT ON COLUMN bluewave_core.usage_metrics.is_active IS 'Whether metric ingestion is currently enabled';
COMMENT ON COLUMN bluewave_core.usage_metrics.created_at IS 'Row creation timestamp';
COMMENT ON COLUMN bluewave_core.usage_metrics.updated_at IS 'Row last modification timestamp';

DROP TRIGGER IF EXISTS trg_usage_metrics_updated_at ON bluewave_core.usage_metrics;
CREATE TRIGGER trg_usage_metrics_updated_at
  BEFORE UPDATE ON bluewave_core.usage_metrics
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.set_updated_at();

ALTER TABLE bluewave_core.usage_metrics ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.usage_metrics FORCE ROW LEVEL SECURITY;

-- 2. usage_pricing_rules
CREATE TABLE IF NOT EXISTS bluewave_core.usage_pricing_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  metric_id uuid NOT NULL REFERENCES bluewave_core.usage_metrics(id) ON DELETE CASCADE,
  plan_version_id uuid NULL REFERENCES bluewave_core.plan_versions(id) ON DELETE CASCADE,
  currency_code char(3) NOT NULL REFERENCES bluewave_core.currencies(code) ON DELETE RESTRICT,
  included_quantity numeric(18, 4) NOT NULL DEFAULT 0 CHECK (included_quantity >= 0),
  overage_unit_price numeric(18, 4) NOT NULL DEFAULT 0 CHECK (overage_unit_price >= 0),
  overage_block_size numeric(18, 4) NOT NULL DEFAULT 1 CHECK (overage_block_size > 0),
  enforcement_mode text NOT NULL DEFAULT 'bill_overage' CHECK (
    enforcement_mode IN ('bill_overage', 'block', 'notify_only')
  ),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE bluewave_core.usage_pricing_rules IS 'Included allowances and overage rating rules per usage metric and optional plan version';
COMMENT ON COLUMN bluewave_core.usage_pricing_rules.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.usage_pricing_rules.metric_id IS 'Parent usage_metrics UUID';
COMMENT ON COLUMN bluewave_core.usage_pricing_rules.plan_version_id IS 'Optional plan_versions UUID (NULL means default global rule)';
COMMENT ON COLUMN bluewave_core.usage_pricing_rules.currency_code IS 'ISO 4217 currency code for overage pricing';
COMMENT ON COLUMN bluewave_core.usage_pricing_rules.included_quantity IS 'Included free units per billing period';
COMMENT ON COLUMN bluewave_core.usage_pricing_rules.overage_unit_price IS 'Unit price per overage unit (or block unit)';
COMMENT ON COLUMN bluewave_core.usage_pricing_rules.overage_block_size IS 'Rounding block size for overage billing';
COMMENT ON COLUMN bluewave_core.usage_pricing_rules.enforcement_mode IS 'Quota depletion policy (bill_overage, block, notify_only)';
COMMENT ON COLUMN bluewave_core.usage_pricing_rules.is_active IS 'Whether pricing rule is active';
COMMENT ON COLUMN bluewave_core.usage_pricing_rules.created_at IS 'Row creation timestamp';
COMMENT ON COLUMN bluewave_core.usage_pricing_rules.updated_at IS 'Row last modification timestamp';

CREATE UNIQUE INDEX IF NOT EXISTS uq_usage_pricing_rules_metric_plan_curr
  ON bluewave_core.usage_pricing_rules (metric_id, COALESCE(plan_version_id, '00000000-0000-0000-0000-000000000000'::uuid), currency_code);

DROP TRIGGER IF EXISTS trg_usage_pricing_rules_updated_at ON bluewave_core.usage_pricing_rules;
CREATE TRIGGER trg_usage_pricing_rules_updated_at
  BEFORE UPDATE ON bluewave_core.usage_pricing_rules
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.set_updated_at();

ALTER TABLE bluewave_core.usage_pricing_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.usage_pricing_rules FORCE ROW LEVEL SECURITY;

-- 3. usage_events (append-only idempotent event ingestion ledger)
CREATE TABLE IF NOT EXISTS bluewave_core.usage_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES bluewave_core.tenants(id) ON DELETE RESTRICT,
  product_id uuid NULL REFERENCES bluewave_core.products(id) ON DELETE SET NULL,
  metric_id uuid NOT NULL REFERENCES bluewave_core.usage_metrics(id) ON DELETE RESTRICT,
  idempotency_key text NOT NULL,
  quantity numeric(18, 4) NOT NULL CHECK (quantity > 0),
  occurred_at timestamptz NOT NULL,
  source_system text NOT NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, metric_id, idempotency_key)
);

COMMENT ON TABLE bluewave_core.usage_events IS 'Idempotent immutable log of raw metered usage events';
COMMENT ON COLUMN bluewave_core.usage_events.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.usage_events.tenant_id IS 'Tenant UUID';
COMMENT ON COLUMN bluewave_core.usage_events.product_id IS 'Optional product UUID';
COMMENT ON COLUMN bluewave_core.usage_events.metric_id IS 'Metered usage_metrics UUID';
COMMENT ON COLUMN bluewave_core.usage_events.idempotency_key IS 'Caller-supplied deduplication key unique per tenant and metric';
COMMENT ON COLUMN bluewave_core.usage_events.quantity IS 'Positive consumed unit quantity';
COMMENT ON COLUMN bluewave_core.usage_events.occurred_at IS 'Event timestamp reported by source system';
COMMENT ON COLUMN bluewave_core.usage_events.source_system IS 'Originating system/service identifier';
COMMENT ON COLUMN bluewave_core.usage_events.metadata IS 'Structured metadata payload';
COMMENT ON COLUMN bluewave_core.usage_events.created_at IS 'Server ingestion timestamp';

ALTER TABLE bluewave_core.usage_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.usage_events FORCE ROW LEVEL SECURITY;

-- 4. usage_records
CREATE TABLE IF NOT EXISTS bluewave_core.usage_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  usage_event_id uuid UNIQUE NOT NULL REFERENCES bluewave_core.usage_events(id) ON DELETE CASCADE,
  tenant_id uuid NOT NULL REFERENCES bluewave_core.tenants(id) ON DELETE RESTRICT,
  metric_id uuid NOT NULL REFERENCES bluewave_core.usage_metrics(id) ON DELETE RESTRICT,
  period_start timestamptz NOT NULL,
  period_end timestamptz NOT NULL,
  billable_quantity numeric(18, 4) NOT NULL DEFAULT 0 CHECK (billable_quantity >= 0),
  rated_amount numeric(18, 4) NOT NULL DEFAULT 0 CHECK (rated_amount >= 0),
  currency_code char(3) NOT NULL REFERENCES bluewave_core.currencies(code) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE bluewave_core.usage_records IS 'Rated usage allocation records linked 1:1 with usage_events';
COMMENT ON COLUMN bluewave_core.usage_records.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.usage_records.usage_event_id IS 'Parent usage_events UUID';
COMMENT ON COLUMN bluewave_core.usage_records.tenant_id IS 'Tenant UUID';
COMMENT ON COLUMN bluewave_core.usage_records.metric_id IS 'Usage metric UUID';
COMMENT ON COLUMN bluewave_core.usage_records.period_start IS 'Billing period start timestamp';
COMMENT ON COLUMN bluewave_core.usage_records.period_end IS 'Billing period end timestamp';
COMMENT ON COLUMN bluewave_core.usage_records.billable_quantity IS 'Quantity classified as billable overage';
COMMENT ON COLUMN bluewave_core.usage_records.rated_amount IS 'Rated monetary delta produced by this event';
COMMENT ON COLUMN bluewave_core.usage_records.currency_code IS 'Currency code for rated_amount';
COMMENT ON COLUMN bluewave_core.usage_records.created_at IS 'Row creation timestamp';

ALTER TABLE bluewave_core.usage_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.usage_records FORCE ROW LEVEL SECURITY;

-- 5. usage_aggregations
CREATE TABLE IF NOT EXISTS bluewave_core.usage_aggregations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES bluewave_core.tenants(id) ON DELETE CASCADE,
  metric_id uuid NOT NULL REFERENCES bluewave_core.usage_metrics(id) ON DELETE RESTRICT,
  period_start timestamptz NOT NULL,
  period_end timestamptz NOT NULL,
  total_quantity numeric(18, 4) NOT NULL DEFAULT 0 CHECK (total_quantity >= 0),
  included_quantity numeric(18, 4) NOT NULL DEFAULT 0 CHECK (included_quantity >= 0),
  prepaid_used_quantity numeric(18, 4) NOT NULL DEFAULT 0 CHECK (prepaid_used_quantity >= 0),
  overage_quantity numeric(18, 4) NOT NULL DEFAULT 0 CHECK (overage_quantity >= 0),
  overage_amount numeric(18, 4) NOT NULL DEFAULT 0 CHECK (overage_amount >= 0),
  invoice_id uuid NULL REFERENCES bluewave_core.invoices(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, metric_id, period_start, period_end)
);

COMMENT ON TABLE bluewave_core.usage_aggregations IS 'Period-level usage rollup tracking total, included, prepaid, and overage metrics';
COMMENT ON COLUMN bluewave_core.usage_aggregations.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.usage_aggregations.tenant_id IS 'Tenant UUID';
COMMENT ON COLUMN bluewave_core.usage_aggregations.metric_id IS 'Usage metric UUID';
COMMENT ON COLUMN bluewave_core.usage_aggregations.period_start IS 'Billing period start timestamp';
COMMENT ON COLUMN bluewave_core.usage_aggregations.period_end IS 'Billing period end timestamp';
COMMENT ON COLUMN bluewave_core.usage_aggregations.total_quantity IS 'Total consumed units in period';
COMMENT ON COLUMN bluewave_core.usage_aggregations.included_quantity IS 'Plan-included unit allowance for period';
COMMENT ON COLUMN bluewave_core.usage_aggregations.prepaid_used_quantity IS 'Prepaid package units consumed in period';
COMMENT ON COLUMN bluewave_core.usage_aggregations.overage_quantity IS 'Excess units billed as overage';
COMMENT ON COLUMN bluewave_core.usage_aggregations.overage_amount IS 'Calculated total overage monetary charge';
COMMENT ON COLUMN bluewave_core.usage_aggregations.invoice_id IS 'Invoice UUID once billed';
COMMENT ON COLUMN bluewave_core.usage_aggregations.created_at IS 'Row creation timestamp';
COMMENT ON COLUMN bluewave_core.usage_aggregations.updated_at IS 'Row last modification timestamp';

DROP TRIGGER IF EXISTS trg_usage_aggregations_updated_at ON bluewave_core.usage_aggregations;
CREATE TRIGGER trg_usage_aggregations_updated_at
  BEFORE UPDATE ON bluewave_core.usage_aggregations
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.set_updated_at();

ALTER TABLE bluewave_core.usage_aggregations ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.usage_aggregations FORCE ROW LEVEL SECURITY;

-- 6. usage_limits
CREATE TABLE IF NOT EXISTS bluewave_core.usage_limits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES bluewave_core.tenants(id) ON DELETE CASCADE,
  metric_id uuid NOT NULL REFERENCES bluewave_core.usage_metrics(id) ON DELETE CASCADE,
  hard_limit numeric(18, 4) NULL CHECK (hard_limit IS NULL OR hard_limit >= 0),
  soft_alert_thresholds int[] NOT NULL DEFAULT ARRAY[80, 100],
  enforcement_mode text NOT NULL DEFAULT 'bill_overage' CHECK (
    enforcement_mode IN ('bill_overage', 'block', 'notify_only')
  ),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, metric_id)
);

COMMENT ON TABLE bluewave_core.usage_limits IS 'Per-tenant custom quota caps, soft alert percentage thresholds, and enforcement policy';
COMMENT ON COLUMN bluewave_core.usage_limits.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.usage_limits.tenant_id IS 'Tenant UUID';
COMMENT ON COLUMN bluewave_core.usage_limits.metric_id IS 'Usage metric UUID';
COMMENT ON COLUMN bluewave_core.usage_limits.hard_limit IS 'Optional hard unit ceiling';
COMMENT ON COLUMN bluewave_core.usage_limits.soft_alert_thresholds IS 'Percentage thresholds that trigger usage alerts (e.g. [80, 100])';
COMMENT ON COLUMN bluewave_core.usage_limits.enforcement_mode IS 'Quota enforcement behavior override';
COMMENT ON COLUMN bluewave_core.usage_limits.created_at IS 'Row creation timestamp';
COMMENT ON COLUMN bluewave_core.usage_limits.updated_at IS 'Row last modification timestamp';

DROP TRIGGER IF EXISTS trg_usage_limits_updated_at ON bluewave_core.usage_limits;
CREATE TRIGGER trg_usage_limits_updated_at
  BEFORE UPDATE ON bluewave_core.usage_limits
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.set_updated_at();

ALTER TABLE bluewave_core.usage_limits ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.usage_limits FORCE ROW LEVEL SECURITY;

-- 7. usage_alerts
CREATE TABLE IF NOT EXISTS bluewave_core.usage_alerts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES bluewave_core.tenants(id) ON DELETE CASCADE,
  metric_id uuid NOT NULL REFERENCES bluewave_core.usage_metrics(id) ON DELETE CASCADE,
  threshold_percent int NOT NULL CHECK (threshold_percent > 0 AND threshold_percent <= 1000),
  period_start timestamptz NOT NULL,
  triggered_at timestamptz NOT NULL DEFAULT now(),
  notification_id uuid NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, metric_id, threshold_percent, period_start)
);

COMMENT ON TABLE bluewave_core.usage_alerts IS 'Idempotent threshold crossing alerts per tenant, metric, percentage, and billing period';
COMMENT ON COLUMN bluewave_core.usage_alerts.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.usage_alerts.tenant_id IS 'Tenant UUID';
COMMENT ON COLUMN bluewave_core.usage_alerts.metric_id IS 'Usage metric UUID';
COMMENT ON COLUMN bluewave_core.usage_alerts.threshold_percent IS 'Percentage threshold reached (e.g. 80 or 100)';
COMMENT ON COLUMN bluewave_core.usage_alerts.period_start IS 'Billing period start timestamp';
COMMENT ON COLUMN bluewave_core.usage_alerts.triggered_at IS 'Alert generation timestamp';
COMMENT ON COLUMN bluewave_core.usage_alerts.notification_id IS 'Optional dispatched notification UUID';
COMMENT ON COLUMN bluewave_core.usage_alerts.created_at IS 'Row creation timestamp';

ALTER TABLE bluewave_core.usage_alerts ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.usage_alerts FORCE ROW LEVEL SECURITY;

-- 8. usage_overages
CREATE TABLE IF NOT EXISTS bluewave_core.usage_overages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  aggregation_id uuid UNIQUE NOT NULL REFERENCES bluewave_core.usage_aggregations(id) ON DELETE CASCADE,
  tenant_id uuid NOT NULL REFERENCES bluewave_core.tenants(id) ON DELETE RESTRICT,
  metric_id uuid NOT NULL REFERENCES bluewave_core.usage_metrics(id) ON DELETE RESTRICT,
  overage_quantity numeric(18, 4) NOT NULL DEFAULT 0 CHECK (overage_quantity >= 0),
  unit_price numeric(18, 4) NOT NULL DEFAULT 0 CHECK (unit_price >= 0),
  total_amount numeric(18, 4) NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
  currency_code char(3) NOT NULL REFERENCES bluewave_core.currencies(code) ON DELETE RESTRICT,
  billed_invoice_id uuid NULL REFERENCES bluewave_core.invoices(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE bluewave_core.usage_overages IS 'Accrued postpaid overage charges queued for invoicing';
COMMENT ON COLUMN bluewave_core.usage_overages.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.usage_overages.aggregation_id IS 'Parent usage_aggregations UUID';
COMMENT ON COLUMN bluewave_core.usage_overages.tenant_id IS 'Tenant UUID';
COMMENT ON COLUMN bluewave_core.usage_overages.metric_id IS 'Usage metric UUID';
COMMENT ON COLUMN bluewave_core.usage_overages.overage_quantity IS 'Total overage units accrued';
COMMENT ON COLUMN bluewave_core.usage_overages.unit_price IS 'Applicable overage unit price';
COMMENT ON COLUMN bluewave_core.usage_overages.total_amount IS 'Total monetary charge accrued';
COMMENT ON COLUMN bluewave_core.usage_overages.currency_code IS 'Currency code';
COMMENT ON COLUMN bluewave_core.usage_overages.billed_invoice_id IS 'Invoice UUID once billed onto an invoice';
COMMENT ON COLUMN bluewave_core.usage_overages.created_at IS 'Row creation timestamp';
COMMENT ON COLUMN bluewave_core.usage_overages.updated_at IS 'Row last modification timestamp';

DROP TRIGGER IF EXISTS trg_usage_overages_updated_at ON bluewave_core.usage_overages;
CREATE TRIGGER trg_usage_overages_updated_at
  BEFORE UPDATE ON bluewave_core.usage_overages
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.set_updated_at();

ALTER TABLE bluewave_core.usage_overages ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.usage_overages FORCE ROW LEVEL SECURITY;

-- 9. tenant_usage_packages
CREATE TABLE IF NOT EXISTS bluewave_core.tenant_usage_packages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES bluewave_core.tenants(id) ON DELETE CASCADE,
  metric_id uuid NOT NULL REFERENCES bluewave_core.usage_metrics(id) ON DELETE RESTRICT,
  package_name text NOT NULL,
  purchased_units numeric(18, 4) NOT NULL CHECK (purchased_units > 0),
  remaining_units numeric(18, 4) NOT NULL CHECK (remaining_units >= 0),
  price_paid numeric(18, 4) NOT NULL DEFAULT 0 CHECK (price_paid >= 0),
  currency_code char(3) NOT NULL REFERENCES bluewave_core.currencies(code) ON DELETE RESTRICT,
  expires_at timestamptz NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'depleted', 'expired')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE bluewave_core.tenant_usage_packages IS 'Prepaid usage unit bundles purchased by or granted to tenants';
COMMENT ON COLUMN bluewave_core.tenant_usage_packages.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.tenant_usage_packages.tenant_id IS 'Tenant UUID';
COMMENT ON COLUMN bluewave_core.tenant_usage_packages.metric_id IS 'Usage metric UUID';
COMMENT ON COLUMN bluewave_core.tenant_usage_packages.package_name IS 'Display name of granted/purchased bundle';
COMMENT ON COLUMN bluewave_core.tenant_usage_packages.purchased_units IS 'Initial total units granted';
COMMENT ON COLUMN bluewave_core.tenant_usage_packages.remaining_units IS 'Remaining unconsumed units';
COMMENT ON COLUMN bluewave_core.tenant_usage_packages.price_paid IS 'Package fee paid';
COMMENT ON COLUMN bluewave_core.tenant_usage_packages.currency_code IS 'Currency code';
COMMENT ON COLUMN bluewave_core.tenant_usage_packages.expires_at IS 'Optional expiration timestamp';
COMMENT ON COLUMN bluewave_core.tenant_usage_packages.status IS 'Package status (active, depleted, expired)';
COMMENT ON COLUMN bluewave_core.tenant_usage_packages.created_at IS 'Row creation timestamp';
COMMENT ON COLUMN bluewave_core.tenant_usage_packages.updated_at IS 'Row last modification timestamp';

DROP TRIGGER IF EXISTS trg_tenant_usage_packages_updated_at ON bluewave_core.tenant_usage_packages;
CREATE TRIGGER trg_tenant_usage_packages_updated_at
  BEFORE UPDATE ON bluewave_core.tenant_usage_packages
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.set_updated_at();

ALTER TABLE bluewave_core.tenant_usage_packages ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.tenant_usage_packages FORCE ROW LEVEL SECURITY;

-- 10. tenant_usage_balances
CREATE TABLE IF NOT EXISTS bluewave_core.tenant_usage_balances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES bluewave_core.tenants(id) ON DELETE CASCADE,
  metric_id uuid NOT NULL REFERENCES bluewave_core.usage_metrics(id) ON DELETE RESTRICT,
  period_start timestamptz NOT NULL,
  period_end timestamptz NOT NULL,
  included_remaining numeric(18, 4) NOT NULL DEFAULT 0 CHECK (included_remaining >= 0),
  prepaid_remaining numeric(18, 4) NOT NULL DEFAULT 0 CHECK (prepaid_remaining >= 0),
  overage_accrued numeric(18, 4) NOT NULL DEFAULT 0 CHECK (overage_accrued >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, metric_id, period_start)
);

COMMENT ON TABLE bluewave_core.tenant_usage_balances IS 'Current period remaining included/prepaid units and accrued overages per tenant & metric';
COMMENT ON COLUMN bluewave_core.tenant_usage_balances.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.tenant_usage_balances.tenant_id IS 'Tenant UUID';
COMMENT ON COLUMN bluewave_core.tenant_usage_balances.metric_id IS 'Usage metric UUID';
COMMENT ON COLUMN bluewave_core.tenant_usage_balances.period_start IS 'Billing period start timestamp';
COMMENT ON COLUMN bluewave_core.tenant_usage_balances.period_end IS 'Billing period end timestamp';
COMMENT ON COLUMN bluewave_core.tenant_usage_balances.included_remaining IS 'Remaining plan-included free units for period';
COMMENT ON COLUMN bluewave_core.tenant_usage_balances.prepaid_remaining IS 'Snapshot of remaining active prepaid package units';
COMMENT ON COLUMN bluewave_core.tenant_usage_balances.overage_accrued IS 'Cumulative overage units accrued in period';
COMMENT ON COLUMN bluewave_core.tenant_usage_balances.created_at IS 'Row creation timestamp';
COMMENT ON COLUMN bluewave_core.tenant_usage_balances.updated_at IS 'Row last modification timestamp';

DROP TRIGGER IF EXISTS trg_tenant_usage_balances_updated_at ON bluewave_core.tenant_usage_balances;
CREATE TRIGGER trg_tenant_usage_balances_updated_at
  BEFORE UPDATE ON bluewave_core.tenant_usage_balances
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.set_updated_at();

ALTER TABLE bluewave_core.tenant_usage_balances ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.tenant_usage_balances FORCE ROW LEVEL SECURITY;

-- 11. tenant_usage_transactions
CREATE TABLE IF NOT EXISTS bluewave_core.tenant_usage_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES bluewave_core.tenants(id) ON DELETE CASCADE,
  metric_id uuid NOT NULL REFERENCES bluewave_core.usage_metrics(id) ON DELETE RESTRICT,
  transaction_type text NOT NULL CHECK (
    transaction_type IN ('grant_included', 'grant_package', 'consume', 'overage', 'adjustment', 'expire')
  ),
  units_delta numeric(18, 4) NOT NULL,
  reference_id uuid NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE bluewave_core.tenant_usage_transactions IS 'Immutable usage unit ledger tracking included grants, package grants, consumption, and overages';
COMMENT ON COLUMN bluewave_core.tenant_usage_transactions.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.tenant_usage_transactions.tenant_id IS 'Tenant UUID';
COMMENT ON COLUMN bluewave_core.tenant_usage_transactions.metric_id IS 'Usage metric UUID';
COMMENT ON COLUMN bluewave_core.tenant_usage_transactions.transaction_type IS 'Transaction type (grant_included, grant_package, consume, overage, adjustment, expire)';
COMMENT ON COLUMN bluewave_core.tenant_usage_transactions.units_delta IS 'Signed delta in units';
COMMENT ON COLUMN bluewave_core.tenant_usage_transactions.reference_id IS 'Optional reference UUID (usage_event, package, etc.)';
COMMENT ON COLUMN bluewave_core.tenant_usage_transactions.created_at IS 'Transaction timestamp';

ALTER TABLE bluewave_core.tenant_usage_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.tenant_usage_transactions FORCE ROW LEVEL SECURITY;
