-- 0009_subscriptions.sql
-- Subscription lifecycle tables, single primary active subscription constraint, trials,
-- schedules, pauses, cancellations, changes, and history.

-- 1. subscriptions
CREATE TABLE IF NOT EXISTS bluewave_core.subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES bluewave_core.tenants(id) ON DELETE RESTRICT,
  plan_id uuid NOT NULL REFERENCES bluewave_core.plans(id) ON DELETE RESTRICT,
  plan_version_id uuid NOT NULL REFERENCES bluewave_core.plan_versions(id) ON DELETE RESTRICT,
  billing_interval_code text NOT NULL REFERENCES bluewave_core.billing_intervals(code) ON DELETE RESTRICT,
  currency_code char(3) NOT NULL REFERENCES bluewave_core.currencies(code) ON DELETE RESTRICT,
  is_primary boolean NOT NULL DEFAULT true,
  status text NOT NULL CHECK (
    status IN ('incomplete', 'trialing', 'active', 'past_due', 'paused', 'unpaid', 'cancelled', 'expired')
  ),
  current_period_start timestamptz NOT NULL,
  current_period_end timestamptz NOT NULL,
  trial_start_at timestamptz NULL,
  trial_end_at timestamptz NULL,
  grace_until timestamptz NULL,
  cancel_at_period_end boolean NOT NULL DEFAULT false,
  cancelled_at timestamptz NULL,
  ended_at timestamptz NULL,
  proration_behavior text NOT NULL DEFAULT 'create_prorations' CHECK (
    proration_behavior IN ('create_prorations', 'none', 'always_invoice')
  ),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (current_period_end >= current_period_start)
);

COMMENT ON TABLE bluewave_core.subscriptions IS 'Tenant commercial subscriptions pinned to specific immutable plan versions';
COMMENT ON COLUMN bluewave_core.subscriptions.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.subscriptions.tenant_id IS 'Subscribing tenant UUID';
COMMENT ON COLUMN bluewave_core.subscriptions.plan_id IS 'Subscribed plan UUID';
COMMENT ON COLUMN bluewave_core.subscriptions.plan_version_id IS 'Pinned plan_versions UUID preventing retroactive changes';
COMMENT ON COLUMN bluewave_core.subscriptions.billing_interval_code IS 'Recurring billing interval code';
COMMENT ON COLUMN bluewave_core.subscriptions.currency_code IS 'Subscription billing ISO 4217 currency code';
COMMENT ON COLUMN bluewave_core.subscriptions.is_primary IS 'Whether this is the tenant primary subscription';
COMMENT ON COLUMN bluewave_core.subscriptions.status IS 'Subscription lifecycle state';
COMMENT ON COLUMN bluewave_core.subscriptions.current_period_start IS 'Current billing period start timestamp';
COMMENT ON COLUMN bluewave_core.subscriptions.current_period_end IS 'Current billing period end timestamp';
COMMENT ON COLUMN bluewave_core.subscriptions.trial_start_at IS 'Trial period start timestamp';
COMMENT ON COLUMN bluewave_core.subscriptions.trial_end_at IS 'Trial period end timestamp';
COMMENT ON COLUMN bluewave_core.subscriptions.grace_until IS 'Grace period expiration timestamp when past_due';
COMMENT ON COLUMN bluewave_core.subscriptions.cancel_at_period_end IS 'Whether subscription cancels automatically at period end';
COMMENT ON COLUMN bluewave_core.subscriptions.cancelled_at IS 'Timestamp when cancellation was requested or applied';
COMMENT ON COLUMN bluewave_core.subscriptions.ended_at IS 'Timestamp when subscription terminated';
COMMENT ON COLUMN bluewave_core.subscriptions.proration_behavior IS 'Proration strategy on mid-cycle changes';
COMMENT ON COLUMN bluewave_core.subscriptions.created_at IS 'Row creation timestamp';
COMMENT ON COLUMN bluewave_core.subscriptions.updated_at IS 'Row last modification timestamp';

CREATE UNIQUE INDEX IF NOT EXISTS idx_subscriptions_one_primary_active
  ON bluewave_core.subscriptions (tenant_id)
  WHERE is_primary = true AND status IN ('incomplete', 'trialing', 'active', 'past_due', 'paused');

DROP TRIGGER IF EXISTS trg_subscriptions_updated_at ON bluewave_core.subscriptions;
CREATE TRIGGER trg_subscriptions_updated_at
  BEFORE UPDATE ON bluewave_core.subscriptions
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.set_updated_at();

ALTER TABLE bluewave_core.subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.subscriptions FORCE ROW LEVEL SECURITY;

-- Add deferred FK from 0010 tenant_addons.subscription_id -> subscriptions(id)
DO $$
BEGIN
  IF to_regclass('bluewave_core.tenant_addons') IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_constraint
      WHERE conname = 'fk_tenant_addons_subscription_id'
        AND conrelid = to_regclass('bluewave_core.tenant_addons')
    ) THEN
      ALTER TABLE bluewave_core.tenant_addons
        ADD CONSTRAINT fk_tenant_addons_subscription_id
        FOREIGN KEY (subscription_id) REFERENCES bluewave_core.subscriptions(id) ON DELETE SET NULL;
    END IF;
  END IF;
END;
$$;

-- 2. subscription_items
CREATE TABLE IF NOT EXISTS bluewave_core.subscription_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subscription_id uuid NOT NULL REFERENCES bluewave_core.subscriptions(id) ON DELETE CASCADE,
  item_type text NOT NULL CHECK (item_type IN ('plan_base', 'addon', 'usage_package')),
  addon_id uuid NULL REFERENCES bluewave_core.plan_addons(id) ON DELETE RESTRICT,
  quantity numeric(18, 4) NOT NULL DEFAULT 1 CHECK (quantity > 0),
  unit_amount numeric(18, 4) NOT NULL CHECK (unit_amount >= 0),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE bluewave_core.subscription_items IS 'Line items composing a recurring subscription (base plan, add-ons, usage packs)';
COMMENT ON COLUMN bluewave_core.subscription_items.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.subscription_items.subscription_id IS 'Parent subscription UUID';
COMMENT ON COLUMN bluewave_core.subscription_items.item_type IS 'Item type (plan_base, addon, usage_package)';
COMMENT ON COLUMN bluewave_core.subscription_items.addon_id IS 'Optional plan_addons UUID when item_type = addon';
COMMENT ON COLUMN bluewave_core.subscription_items.quantity IS 'Subscribed quantity';
COMMENT ON COLUMN bluewave_core.subscription_items.unit_amount IS 'Unit price amount in subscription currency';
COMMENT ON COLUMN bluewave_core.subscription_items.is_active IS 'Whether item is currently active';
COMMENT ON COLUMN bluewave_core.subscription_items.created_at IS 'Row creation timestamp';
COMMENT ON COLUMN bluewave_core.subscription_items.updated_at IS 'Row last modification timestamp';

DROP TRIGGER IF EXISTS trg_subscription_items_updated_at ON bluewave_core.subscription_items;
CREATE TRIGGER trg_subscription_items_updated_at
  BEFORE UPDATE ON bluewave_core.subscription_items
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.set_updated_at();

ALTER TABLE bluewave_core.subscription_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.subscription_items FORCE ROW LEVEL SECURITY;

-- 3. subscription_history (append-only)
CREATE TABLE IF NOT EXISTS bluewave_core.subscription_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subscription_id uuid NOT NULL REFERENCES bluewave_core.subscriptions(id) ON DELETE CASCADE,
  from_status text NULL,
  to_status text NOT NULL,
  note text NULL,
  changed_by uuid NULL REFERENCES bluewave_core.platform_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE bluewave_core.subscription_history IS 'Append-only audit trail of subscription status transitions';
COMMENT ON COLUMN bluewave_core.subscription_history.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.subscription_history.subscription_id IS 'Parent subscription UUID';
COMMENT ON COLUMN bluewave_core.subscription_history.from_status IS 'Previous subscription status';
COMMENT ON COLUMN bluewave_core.subscription_history.to_status IS 'New subscription status';
COMMENT ON COLUMN bluewave_core.subscription_history.note IS 'Transition context note';
COMMENT ON COLUMN bluewave_core.subscription_history.changed_by IS 'Platform user UUID who performed change';
COMMENT ON COLUMN bluewave_core.subscription_history.created_at IS 'Event timestamp';

DROP TRIGGER IF EXISTS trg_subscription_history_immutable ON bluewave_core.subscription_history;
CREATE TRIGGER trg_subscription_history_immutable
  BEFORE UPDATE OR DELETE ON bluewave_core.subscription_history
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.prevent_finalized_mutation('append_only');

ALTER TABLE bluewave_core.subscription_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.subscription_history FORCE ROW LEVEL SECURITY;

-- 4. subscription_changes
CREATE TABLE IF NOT EXISTS bluewave_core.subscription_changes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subscription_id uuid NOT NULL REFERENCES bluewave_core.subscriptions(id) ON DELETE CASCADE,
  change_type text NOT NULL CHECK (
    change_type IN ('upgrade', 'downgrade', 'interval_change', 'addon_add', 'addon_remove', 'renewal', 'proration')
  ),
  from_plan_version_id uuid NULL REFERENCES bluewave_core.plan_versions(id) ON DELETE SET NULL,
  to_plan_version_id uuid NULL REFERENCES bluewave_core.plan_versions(id) ON DELETE SET NULL,
  effective_at timestamptz NOT NULL,
  proration_amount numeric(18, 4) NOT NULL DEFAULT 0,
  created_by uuid NULL REFERENCES bluewave_core.platform_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE bluewave_core.subscription_changes IS 'Ledger of subscription upgrades, downgrades, interval changes, and prorations';
COMMENT ON COLUMN bluewave_core.subscription_changes.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.subscription_changes.subscription_id IS 'Parent subscription UUID';
COMMENT ON COLUMN bluewave_core.subscription_changes.change_type IS 'Type of commercial subscription change';
COMMENT ON COLUMN bluewave_core.subscription_changes.from_plan_version_id IS 'Prior plan_versions UUID';
COMMENT ON COLUMN bluewave_core.subscription_changes.to_plan_version_id IS 'Target plan_versions UUID';
COMMENT ON COLUMN bluewave_core.subscription_changes.effective_at IS 'Timestamp when change took effect';
COMMENT ON COLUMN bluewave_core.subscription_changes.proration_amount IS 'Computed net proration credit/debit amount';
COMMENT ON COLUMN bluewave_core.subscription_changes.created_by IS 'Platform user UUID';
COMMENT ON COLUMN bluewave_core.subscription_changes.created_at IS 'Row creation timestamp';
COMMENT ON COLUMN bluewave_core.subscription_changes.updated_at IS 'Row last modification timestamp';

DROP TRIGGER IF EXISTS trg_subscription_changes_updated_at ON bluewave_core.subscription_changes;
CREATE TRIGGER trg_subscription_changes_updated_at
  BEFORE UPDATE ON bluewave_core.subscription_changes
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.set_updated_at();

ALTER TABLE bluewave_core.subscription_changes ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.subscription_changes FORCE ROW LEVEL SECURITY;

-- 5. subscription_schedules
CREATE TABLE IF NOT EXISTS bluewave_core.subscription_schedules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subscription_id uuid NOT NULL REFERENCES bluewave_core.subscriptions(id) ON DELETE CASCADE,
  target_plan_version_id uuid NOT NULL REFERENCES bluewave_core.plan_versions(id) ON DELETE RESTRICT,
  target_billing_interval_code text NOT NULL REFERENCES bluewave_core.billing_intervals(code) ON DELETE RESTRICT,
  scheduled_effective_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'executed', 'cancelled')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE bluewave_core.subscription_schedules IS 'Scheduled future plan or interval changes (such as end-of-period downgrades)';
COMMENT ON COLUMN bluewave_core.subscription_schedules.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.subscription_schedules.subscription_id IS 'Parent subscription UUID';
COMMENT ON COLUMN bluewave_core.subscription_schedules.target_plan_version_id IS 'Scheduled target plan_versions UUID';
COMMENT ON COLUMN bluewave_core.subscription_schedules.target_billing_interval_code IS 'Scheduled target billing interval';
COMMENT ON COLUMN bluewave_core.subscription_schedules.scheduled_effective_at IS 'Timestamp when scheduled change executes';
COMMENT ON COLUMN bluewave_core.subscription_schedules.status IS 'Schedule execution status';
COMMENT ON COLUMN bluewave_core.subscription_schedules.created_at IS 'Row creation timestamp';
COMMENT ON COLUMN bluewave_core.subscription_schedules.updated_at IS 'Row last modification timestamp';

DROP TRIGGER IF EXISTS trg_subscription_schedules_updated_at ON bluewave_core.subscription_schedules;
CREATE TRIGGER trg_subscription_schedules_updated_at
  BEFORE UPDATE ON bluewave_core.subscription_schedules
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.set_updated_at();

ALTER TABLE bluewave_core.subscription_schedules ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.subscription_schedules FORCE ROW LEVEL SECURITY;

-- 6. subscription_trials
CREATE TABLE IF NOT EXISTS bluewave_core.subscription_trials (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subscription_id uuid NOT NULL REFERENCES bluewave_core.subscriptions(id) ON DELETE CASCADE,
  trial_starts_at timestamptz NOT NULL,
  trial_ends_at timestamptz NOT NULL,
  converted_at timestamptz NULL,
  expired_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE bluewave_core.subscription_trials IS 'Tracked trial periods and conversion or expiration timestamps';
COMMENT ON COLUMN bluewave_core.subscription_trials.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.subscription_trials.subscription_id IS 'Parent subscription UUID';
COMMENT ON COLUMN bluewave_core.subscription_trials.trial_starts_at IS 'Trial start timestamp';
COMMENT ON COLUMN bluewave_core.subscription_trials.trial_ends_at IS 'Trial expiration timestamp';
COMMENT ON COLUMN bluewave_core.subscription_trials.converted_at IS 'Timestamp when trial converted to paid';
COMMENT ON COLUMN bluewave_core.subscription_trials.expired_at IS 'Timestamp when trial expired';
COMMENT ON COLUMN bluewave_core.subscription_trials.created_at IS 'Row creation timestamp';
COMMENT ON COLUMN bluewave_core.subscription_trials.updated_at IS 'Row last modification timestamp';

DROP TRIGGER IF EXISTS trg_subscription_trials_updated_at ON bluewave_core.subscription_trials;
CREATE TRIGGER trg_subscription_trials_updated_at
  BEFORE UPDATE ON bluewave_core.subscription_trials
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.set_updated_at();

ALTER TABLE bluewave_core.subscription_trials ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.subscription_trials FORCE ROW LEVEL SECURITY;

-- 7. subscription_cancellations
CREATE TABLE IF NOT EXISTS bluewave_core.subscription_cancellations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subscription_id uuid NOT NULL REFERENCES bluewave_core.subscriptions(id) ON DELETE CASCADE,
  cancel_mode text NOT NULL CHECK (cancel_mode IN ('immediate', 'period_end')),
  reason_code text NULL,
  reason_note text NULL,
  requested_by uuid NULL REFERENCES bluewave_core.platform_users(id) ON DELETE SET NULL,
  effective_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE bluewave_core.subscription_cancellations IS 'Recorded subscription cancellation requests and effective dates';
COMMENT ON COLUMN bluewave_core.subscription_cancellations.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.subscription_cancellations.subscription_id IS 'Parent subscription UUID';
COMMENT ON COLUMN bluewave_core.subscription_cancellations.cancel_mode IS 'Cancellation mode (immediate, period_end)';
COMMENT ON COLUMN bluewave_core.subscription_cancellations.reason_code IS 'Structured cancellation reason code';
COMMENT ON COLUMN bluewave_core.subscription_cancellations.reason_note IS 'Optional cancellation explanation';
COMMENT ON COLUMN bluewave_core.subscription_cancellations.requested_by IS 'Platform user UUID';
COMMENT ON COLUMN bluewave_core.subscription_cancellations.effective_at IS 'Effective termination timestamp';
COMMENT ON COLUMN bluewave_core.subscription_cancellations.created_at IS 'Row creation timestamp';
COMMENT ON COLUMN bluewave_core.subscription_cancellations.updated_at IS 'Row last modification timestamp';

DROP TRIGGER IF EXISTS trg_subscription_cancellations_updated_at ON bluewave_core.subscription_cancellations;
CREATE TRIGGER trg_subscription_cancellations_updated_at
  BEFORE UPDATE ON bluewave_core.subscription_cancellations
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.set_updated_at();

ALTER TABLE bluewave_core.subscription_cancellations ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.subscription_cancellations FORCE ROW LEVEL SECURITY;

-- 8. subscription_pauses
CREATE TABLE IF NOT EXISTS bluewave_core.subscription_pauses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subscription_id uuid NOT NULL REFERENCES bluewave_core.subscriptions(id) ON DELETE CASCADE,
  paused_at timestamptz NOT NULL DEFAULT now(),
  resume_scheduled_at timestamptz NULL,
  resumed_at timestamptz NULL,
  reason text NULL,
  paused_by uuid NULL REFERENCES bluewave_core.platform_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE bluewave_core.subscription_pauses IS 'Subscription pause and resume history records';
COMMENT ON COLUMN bluewave_core.subscription_pauses.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.subscription_pauses.subscription_id IS 'Parent subscription UUID';
COMMENT ON COLUMN bluewave_core.subscription_pauses.paused_at IS 'Timestamp when subscription paused';
COMMENT ON COLUMN bluewave_core.subscription_pauses.resume_scheduled_at IS 'Optional scheduled resume timestamp';
COMMENT ON COLUMN bluewave_core.subscription_pauses.resumed_at IS 'Actual resume timestamp';
COMMENT ON COLUMN bluewave_core.subscription_pauses.reason IS 'Reason for pause';
COMMENT ON COLUMN bluewave_core.subscription_pauses.paused_by IS 'Platform user UUID';
COMMENT ON COLUMN bluewave_core.subscription_pauses.created_at IS 'Row creation timestamp';
COMMENT ON COLUMN bluewave_core.subscription_pauses.updated_at IS 'Row last modification timestamp';

DROP TRIGGER IF EXISTS trg_subscription_pauses_updated_at ON bluewave_core.subscription_pauses;
CREATE TRIGGER trg_subscription_pauses_updated_at
  BEFORE UPDATE ON bluewave_core.subscription_pauses
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.set_updated_at();

ALTER TABLE bluewave_core.subscription_pauses ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.subscription_pauses FORCE ROW LEVEL SECURITY;

-- 9. subscription_discounts (forward FK to 0014 coupons added in 0014)
CREATE TABLE IF NOT EXISTS bluewave_core.subscription_discounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subscription_id uuid NOT NULL REFERENCES bluewave_core.subscriptions(id) ON DELETE CASCADE,
  coupon_id uuid NULL,
  discount_type text NOT NULL CHECK (discount_type IN ('percent', 'fixed_amount')),
  discount_value numeric(18, 4) NOT NULL CHECK (discount_value >= 0),
  starts_at timestamptz NOT NULL DEFAULT now(),
  ends_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE bluewave_core.subscription_discounts IS 'Active or historical promotional discounts attached to a subscription';
COMMENT ON COLUMN bluewave_core.subscription_discounts.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.subscription_discounts.subscription_id IS 'Parent subscription UUID';
COMMENT ON COLUMN bluewave_core.subscription_discounts.coupon_id IS 'Optional coupon UUID';
COMMENT ON COLUMN bluewave_core.subscription_discounts.discount_type IS 'Discount type (percent, fixed_amount)';
COMMENT ON COLUMN bluewave_core.subscription_discounts.discount_value IS 'Percentage (0-100) or fixed discount amount';
COMMENT ON COLUMN bluewave_core.subscription_discounts.starts_at IS 'Discount start timestamp';
COMMENT ON COLUMN bluewave_core.subscription_discounts.ends_at IS 'Optional discount end timestamp';
COMMENT ON COLUMN bluewave_core.subscription_discounts.created_at IS 'Row creation timestamp';
COMMENT ON COLUMN bluewave_core.subscription_discounts.updated_at IS 'Row last modification timestamp';

DROP TRIGGER IF EXISTS trg_subscription_discounts_updated_at ON bluewave_core.subscription_discounts;
CREATE TRIGGER trg_subscription_discounts_updated_at
  BEFORE UPDATE ON bluewave_core.subscription_discounts
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.set_updated_at();

ALTER TABLE bluewave_core.subscription_discounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.subscription_discounts FORCE ROW LEVEL SECURITY;
