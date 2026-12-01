-- 0007_features_and_pricing_catalog.sql
-- Feature categories, dynamic entitlement features catalog, and billing intervals.

-- 1. feature_categories
CREATE TABLE IF NOT EXISTS bluewave_core.feature_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  display_order int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE bluewave_core.feature_categories IS 'Logical grouping categories for plan and entitlement features';
COMMENT ON COLUMN bluewave_core.feature_categories.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.feature_categories.code IS 'Unique category code';
COMMENT ON COLUMN bluewave_core.feature_categories.name IS 'Category display name';
COMMENT ON COLUMN bluewave_core.feature_categories.display_order IS 'Display ordering weight';
COMMENT ON COLUMN bluewave_core.feature_categories.created_at IS 'Row creation timestamp';
COMMENT ON COLUMN bluewave_core.feature_categories.updated_at IS 'Row last modification timestamp';

DROP TRIGGER IF EXISTS trg_feature_categories_updated_at ON bluewave_core.feature_categories;
CREATE TRIGGER trg_feature_categories_updated_at
  BEFORE UPDATE ON bluewave_core.feature_categories
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.set_updated_at();

ALTER TABLE bluewave_core.feature_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.feature_categories FORCE ROW LEVEL SECURITY;

-- 2. features
CREATE TABLE IF NOT EXISTS bluewave_core.features (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  category_id uuid NULL REFERENCES bluewave_core.feature_categories(id) ON DELETE SET NULL,
  product_id uuid NULL REFERENCES bluewave_core.products(id) ON DELETE SET NULL,
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  value_type text NOT NULL CHECK (value_type IN ('boolean', 'numeric_limit', 'tier', 'metered')),
  default_unit text NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE bluewave_core.features IS 'Dynamic catalog of boolean, numeric limit, tiered, and metered features';
COMMENT ON COLUMN bluewave_core.features.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.features.category_id IS 'Optional feature_categories UUID';
COMMENT ON COLUMN bluewave_core.features.product_id IS 'Optional linked product UUID';
COMMENT ON COLUMN bluewave_core.features.code IS 'Unique machine-readable feature code';
COMMENT ON COLUMN bluewave_core.features.name IS 'Feature display name';
COMMENT ON COLUMN bluewave_core.features.value_type IS 'Entitlement evaluation model (boolean, numeric_limit, tier, metered)';
COMMENT ON COLUMN bluewave_core.features.default_unit IS 'Optional unit label (e.g., users, shipments, branches)';
COMMENT ON COLUMN bluewave_core.features.is_active IS 'Whether feature is active for plans and overrides';
COMMENT ON COLUMN bluewave_core.features.created_at IS 'Row creation timestamp';
COMMENT ON COLUMN bluewave_core.features.updated_at IS 'Row last modification timestamp';

DROP TRIGGER IF EXISTS trg_features_updated_at ON bluewave_core.features;
CREATE TRIGGER trg_features_updated_at
  BEFORE UPDATE ON bluewave_core.features
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.set_updated_at();

ALTER TABLE bluewave_core.features ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.features FORCE ROW LEVEL SECURITY;

-- 3. billing_intervals
CREATE TABLE IF NOT EXISTS bluewave_core.billing_intervals (
  code text PRIMARY KEY CHECK (code IN ('free', 'trial', 'monthly', 'quarterly', 'annual', 'custom')),
  name text NOT NULL,
  months_count int NOT NULL CHECK (months_count >= 0),
  display_order int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE bluewave_core.billing_intervals IS 'Supported subscription billing cadence definitions';
COMMENT ON COLUMN bluewave_core.billing_intervals.code IS 'Primary key interval code (free, trial, monthly, quarterly, annual, custom)';
COMMENT ON COLUMN bluewave_core.billing_intervals.name IS 'Display name for billing interval';
COMMENT ON COLUMN bluewave_core.billing_intervals.months_count IS 'Duration of one billing cycle in months (0 for free/trial/custom)';
COMMENT ON COLUMN bluewave_core.billing_intervals.display_order IS 'Display ordering weight';
COMMENT ON COLUMN bluewave_core.billing_intervals.created_at IS 'Row creation timestamp';
COMMENT ON COLUMN bluewave_core.billing_intervals.updated_at IS 'Row last modification timestamp';

DROP TRIGGER IF EXISTS trg_billing_intervals_updated_at ON bluewave_core.billing_intervals;
CREATE TRIGGER trg_billing_intervals_updated_at
  BEFORE UPDATE ON bluewave_core.billing_intervals
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.set_updated_at();

ALTER TABLE bluewave_core.billing_intervals ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.billing_intervals FORCE ROW LEVEL SECURITY;
