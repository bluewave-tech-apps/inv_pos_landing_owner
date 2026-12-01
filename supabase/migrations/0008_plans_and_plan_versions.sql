-- 0008_plans_and_plan_versions.sql
-- Versioned subscription plans, prices, plan features, plan limits, add-ons, and change history.

-- 1. plans
CREATE TABLE IF NOT EXISTS bluewave_core.plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  slug text NOT NULL UNIQUE,
  description text NULL,
  pricing_model text NOT NULL CHECK (pricing_model IN ('free', 'trial', 'fixed', 'custom_enterprise', 'usage_based', 'hybrid')),
  is_public boolean NOT NULL DEFAULT false,
  is_featured boolean NOT NULL DEFAULT false,
  trial_days int NOT NULL DEFAULT 0 CHECK (trial_days >= 0),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
  display_order int NOT NULL DEFAULT 0,
  translations jsonb NOT NULL DEFAULT '{}'::jsonb,
  deleted_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE bluewave_core.plans IS 'Commercial subscription plans offered to BlueWave Tech tenants';
COMMENT ON COLUMN bluewave_core.plans.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.plans.code IS 'Unique machine-readable plan code';
COMMENT ON COLUMN bluewave_core.plans.name IS 'Plan display name';
COMMENT ON COLUMN bluewave_core.plans.slug IS 'URL-safe unique plan slug';
COMMENT ON COLUMN bluewave_core.plans.description IS 'Plan summary copy for pricing page';
COMMENT ON COLUMN bluewave_core.plans.pricing_model IS 'Commercial pricing model (free, trial, fixed, custom_enterprise, usage_based, hybrid)';
COMMENT ON COLUMN bluewave_core.plans.is_public IS 'Whether plan is displayed on public pricing page';
COMMENT ON COLUMN bluewave_core.plans.is_featured IS 'Highlights plan as recommended tier';
COMMENT ON COLUMN bluewave_core.plans.trial_days IS 'Default trial duration in days';
COMMENT ON COLUMN bluewave_core.plans.status IS 'Plan lifecycle status (draft, published, archived)';
COMMENT ON COLUMN bluewave_core.plans.display_order IS 'Display ordering weight';
COMMENT ON COLUMN bluewave_core.plans.translations IS 'Locale-keyed translation overrides JSONB';
COMMENT ON COLUMN bluewave_core.plans.deleted_at IS 'Soft deletion timestamp';
COMMENT ON COLUMN bluewave_core.plans.created_at IS 'Row creation timestamp';
COMMENT ON COLUMN bluewave_core.plans.updated_at IS 'Row last modification timestamp';

DROP TRIGGER IF EXISTS trg_plans_updated_at ON bluewave_core.plans;
CREATE TRIGGER trg_plans_updated_at
  BEFORE UPDATE ON bluewave_core.plans
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.set_updated_at();

ALTER TABLE bluewave_core.plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.plans FORCE ROW LEVEL SECURITY;

-- 2. plan_versions
CREATE TABLE IF NOT EXISTS bluewave_core.plan_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_id uuid NOT NULL REFERENCES bluewave_core.plans(id) ON DELETE CASCADE,
  version_number int NOT NULL CHECK (version_number >= 1),
  effective_from timestamptz NOT NULL,
  effective_to timestamptz NULL,
  apply_to_existing_subscribers boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid NULL REFERENCES bluewave_core.platform_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (plan_id, version_number),
  CHECK (effective_to IS NULL OR effective_to > effective_from)
);

COMMENT ON TABLE bluewave_core.plan_versions IS 'Immutable-by-convention versioned snapshots of plan pricing, features, and limits';
COMMENT ON COLUMN bluewave_core.plan_versions.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.plan_versions.plan_id IS 'Parent plan UUID';
COMMENT ON COLUMN bluewave_core.plan_versions.version_number IS 'Sequential version number starting at 1';
COMMENT ON COLUMN bluewave_core.plan_versions.effective_from IS 'Timestamp when version takes effect for new subscriptions';
COMMENT ON COLUMN bluewave_core.plan_versions.effective_to IS 'Optional expiration timestamp of this version';
COMMENT ON COLUMN bluewave_core.plan_versions.apply_to_existing_subscribers IS 'Whether existing subscribers inherit this version (default false for grandfathering)';
COMMENT ON COLUMN bluewave_core.plan_versions.is_active IS 'Whether this version is active';
COMMENT ON COLUMN bluewave_core.plan_versions.created_by IS 'Platform user UUID who created this version';
COMMENT ON COLUMN bluewave_core.plan_versions.created_at IS 'Row creation timestamp';
COMMENT ON COLUMN bluewave_core.plan_versions.updated_at IS 'Row last modification timestamp';

DROP TRIGGER IF EXISTS trg_plan_versions_updated_at ON bluewave_core.plan_versions;
CREATE TRIGGER trg_plan_versions_updated_at
  BEFORE UPDATE ON bluewave_core.plan_versions
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.set_updated_at();

ALTER TABLE bluewave_core.plan_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.plan_versions FORCE ROW LEVEL SECURITY;

-- 3. plan_prices
CREATE TABLE IF NOT EXISTS bluewave_core.plan_prices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_version_id uuid NOT NULL REFERENCES bluewave_core.plan_versions(id) ON DELETE CASCADE,
  billing_interval_code text NOT NULL REFERENCES bluewave_core.billing_intervals(code) ON DELETE RESTRICT,
  currency_code char(3) NOT NULL REFERENCES bluewave_core.currencies(code) ON DELETE RESTRICT,
  unit_amount numeric(18, 4) NOT NULL CHECK (unit_amount >= 0),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (plan_version_id, billing_interval_code, currency_code)
);

COMMENT ON TABLE bluewave_core.plan_prices IS 'Multi-currency, multi-interval pricing rows for each plan version';
COMMENT ON COLUMN bluewave_core.plan_prices.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.plan_prices.plan_version_id IS 'Parent plan_versions UUID';
COMMENT ON COLUMN bluewave_core.plan_prices.billing_interval_code IS 'Billing interval code';
COMMENT ON COLUMN bluewave_core.plan_prices.currency_code IS 'ISO 4217 3-letter currency code';
COMMENT ON COLUMN bluewave_core.plan_prices.unit_amount IS 'Price amount per billing cycle';
COMMENT ON COLUMN bluewave_core.plan_prices.is_active IS 'Whether price is currently offered';
COMMENT ON COLUMN bluewave_core.plan_prices.created_at IS 'Row creation timestamp';
COMMENT ON COLUMN bluewave_core.plan_prices.updated_at IS 'Row last modification timestamp';

DROP TRIGGER IF EXISTS trg_plan_prices_updated_at ON bluewave_core.plan_prices;
CREATE TRIGGER trg_plan_prices_updated_at
  BEFORE UPDATE ON bluewave_core.plan_prices
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.set_updated_at();

ALTER TABLE bluewave_core.plan_prices ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.plan_prices FORCE ROW LEVEL SECURITY;

-- 4. plan_features
CREATE TABLE IF NOT EXISTS bluewave_core.plan_features (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_version_id uuid NOT NULL REFERENCES bluewave_core.plan_versions(id) ON DELETE CASCADE,
  feature_id uuid NOT NULL REFERENCES bluewave_core.features(id) ON DELETE RESTRICT,
  is_enabled boolean NOT NULL DEFAULT true,
  tier_value text NULL,
  display_label text NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (plan_version_id, feature_id)
);

COMMENT ON TABLE bluewave_core.plan_features IS 'Boolean and tiered feature entitlements included in a plan version';
COMMENT ON COLUMN bluewave_core.plan_features.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.plan_features.plan_version_id IS 'Parent plan_versions UUID';
COMMENT ON COLUMN bluewave_core.plan_features.feature_id IS 'Feature definition UUID';
COMMENT ON COLUMN bluewave_core.plan_features.is_enabled IS 'Whether feature is enabled on this plan version';
COMMENT ON COLUMN bluewave_core.plan_features.tier_value IS 'Optional tier string for tiered features';
COMMENT ON COLUMN bluewave_core.plan_features.display_label IS 'Optional marketing display label for pricing table';
COMMENT ON COLUMN bluewave_core.plan_features.created_at IS 'Row creation timestamp';
COMMENT ON COLUMN bluewave_core.plan_features.updated_at IS 'Row last modification timestamp';

DROP TRIGGER IF EXISTS trg_plan_features_updated_at ON bluewave_core.plan_features;
CREATE TRIGGER trg_plan_features_updated_at
  BEFORE UPDATE ON bluewave_core.plan_features
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.set_updated_at();

ALTER TABLE bluewave_core.plan_features ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.plan_features FORCE ROW LEVEL SECURITY;

-- 5. plan_limits
CREATE TABLE IF NOT EXISTS bluewave_core.plan_limits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_version_id uuid NOT NULL REFERENCES bluewave_core.plan_versions(id) ON DELETE CASCADE,
  feature_id uuid NOT NULL REFERENCES bluewave_core.features(id) ON DELETE RESTRICT,
  limit_value numeric(18, 4) NULL,
  is_unlimited boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (plan_version_id, feature_id),
  CHECK (
    (is_unlimited = true AND limit_value IS NULL)
    OR (is_unlimited = false AND limit_value IS NOT NULL AND limit_value >= 0)
  )
);

COMMENT ON TABLE bluewave_core.plan_limits IS 'Quantitative quota and allowance limits per plan version';
COMMENT ON COLUMN bluewave_core.plan_limits.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.plan_limits.plan_version_id IS 'Parent plan_versions UUID';
COMMENT ON COLUMN bluewave_core.plan_limits.feature_id IS 'Feature definition UUID';
COMMENT ON COLUMN bluewave_core.plan_limits.limit_value IS 'Numeric quota allowance (NULL when is_unlimited = true)';
COMMENT ON COLUMN bluewave_core.plan_limits.is_unlimited IS 'Whether this feature has unlimited allowance';
COMMENT ON COLUMN bluewave_core.plan_limits.created_at IS 'Row creation timestamp';
COMMENT ON COLUMN bluewave_core.plan_limits.updated_at IS 'Row last modification timestamp';

DROP TRIGGER IF EXISTS trg_plan_limits_updated_at ON bluewave_core.plan_limits;
CREATE TRIGGER trg_plan_limits_updated_at
  BEFORE UPDATE ON bluewave_core.plan_limits
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.set_updated_at();

ALTER TABLE bluewave_core.plan_limits ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.plan_limits FORCE ROW LEVEL SECURITY;

-- 6. plan_addons
CREATE TABLE IF NOT EXISTS bluewave_core.plan_addons (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_id uuid NULL REFERENCES bluewave_core.plans(id) ON DELETE SET NULL,
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  description text NULL,
  feature_id uuid NULL REFERENCES bluewave_core.features(id) ON DELETE SET NULL,
  quantity_increment numeric(18, 4) NULL CHECK (quantity_increment IS NULL OR quantity_increment > 0),
  is_public boolean NOT NULL DEFAULT true,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE bluewave_core.plan_addons IS 'Optional commercial add-ons and capacity expansion packs';
COMMENT ON COLUMN bluewave_core.plan_addons.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.plan_addons.plan_id IS 'Optional specific plan UUID (NULL if available across plans)';
COMMENT ON COLUMN bluewave_core.plan_addons.code IS 'Unique machine-readable add-on code';
COMMENT ON COLUMN bluewave_core.plan_addons.name IS 'Add-on display name';
COMMENT ON COLUMN bluewave_core.plan_addons.description IS 'Add-on description for pricing page and checkout';
COMMENT ON COLUMN bluewave_core.plan_addons.feature_id IS 'Optional linked feature expanded by this add-on';
COMMENT ON COLUMN bluewave_core.plan_addons.quantity_increment IS 'Quota increment granted per purchased unit';
COMMENT ON COLUMN bluewave_core.plan_addons.is_public IS 'Whether add-on is displayed on public pricing page';
COMMENT ON COLUMN bluewave_core.plan_addons.is_active IS 'Whether add-on is currently available for purchase';
COMMENT ON COLUMN bluewave_core.plan_addons.created_at IS 'Row creation timestamp';
COMMENT ON COLUMN bluewave_core.plan_addons.updated_at IS 'Row last modification timestamp';

DROP TRIGGER IF EXISTS trg_plan_addons_updated_at ON bluewave_core.plan_addons;
CREATE TRIGGER trg_plan_addons_updated_at
  BEFORE UPDATE ON bluewave_core.plan_addons
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.set_updated_at();

ALTER TABLE bluewave_core.plan_addons ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.plan_addons FORCE ROW LEVEL SECURITY;

-- 7. plan_addon_prices
CREATE TABLE IF NOT EXISTS bluewave_core.plan_addon_prices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  addon_id uuid NOT NULL REFERENCES bluewave_core.plan_addons(id) ON DELETE CASCADE,
  billing_interval_code text NOT NULL REFERENCES bluewave_core.billing_intervals(code) ON DELETE RESTRICT,
  currency_code char(3) NOT NULL REFERENCES bluewave_core.currencies(code) ON DELETE RESTRICT,
  unit_amount numeric(18, 4) NOT NULL CHECK (unit_amount >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (addon_id, billing_interval_code, currency_code)
);

COMMENT ON TABLE bluewave_core.plan_addon_prices IS 'Multi-currency, multi-interval pricing rows for plan add-ons';
COMMENT ON COLUMN bluewave_core.plan_addon_prices.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.plan_addon_prices.addon_id IS 'Parent plan_addons UUID';
COMMENT ON COLUMN bluewave_core.plan_addon_prices.billing_interval_code IS 'Billing interval code';
COMMENT ON COLUMN bluewave_core.plan_addon_prices.currency_code IS 'ISO 4217 3-letter currency code';
COMMENT ON COLUMN bluewave_core.plan_addon_prices.unit_amount IS 'Price amount per add-on unit';
COMMENT ON COLUMN bluewave_core.plan_addon_prices.created_at IS 'Row creation timestamp';
COMMENT ON COLUMN bluewave_core.plan_addon_prices.updated_at IS 'Row last modification timestamp';

DROP TRIGGER IF EXISTS trg_plan_addon_prices_updated_at ON bluewave_core.plan_addon_prices;
CREATE TRIGGER trg_plan_addon_prices_updated_at
  BEFORE UPDATE ON bluewave_core.plan_addon_prices
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.set_updated_at();

ALTER TABLE bluewave_core.plan_addon_prices ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.plan_addon_prices FORCE ROW LEVEL SECURITY;

-- 8. plan_change_history
CREATE TABLE IF NOT EXISTS bluewave_core.plan_change_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_id uuid NOT NULL REFERENCES bluewave_core.plans(id) ON DELETE CASCADE,
  plan_version_id uuid NULL REFERENCES bluewave_core.plan_versions(id) ON DELETE SET NULL,
  change_summary text NOT NULL,
  changed_by uuid NULL REFERENCES bluewave_core.platform_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE bluewave_core.plan_change_history IS 'Append-only log of subscription plan and version changes';
COMMENT ON COLUMN bluewave_core.plan_change_history.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.plan_change_history.plan_id IS 'Parent plan UUID';
COMMENT ON COLUMN bluewave_core.plan_change_history.plan_version_id IS 'Optional plan_versions UUID associated with change';
COMMENT ON COLUMN bluewave_core.plan_change_history.change_summary IS 'Human-readable summary of plan change';
COMMENT ON COLUMN bluewave_core.plan_change_history.changed_by IS 'Platform user UUID who made the change';
COMMENT ON COLUMN bluewave_core.plan_change_history.created_at IS 'Event timestamp';

DROP TRIGGER IF EXISTS trg_plan_change_history_immutable ON bluewave_core.plan_change_history;
CREATE TRIGGER trg_plan_change_history_immutable
  BEFORE UPDATE OR DELETE ON bluewave_core.plan_change_history
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.prevent_finalized_mutation('append_only');

ALTER TABLE bluewave_core.plan_change_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.plan_change_history FORCE ROW LEVEL SECURITY;
