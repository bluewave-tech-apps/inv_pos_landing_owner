-- 0010_entitlements.sql
-- Centralized tenant entitlements, time-bounded overrides, entitlement history, and tenant add-ons.

-- 1. tenant_addons (forward FK to 0009 subscriptions added in 0009/0020 once subscriptions exists)
CREATE TABLE IF NOT EXISTS bluewave_core.tenant_addons (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES bluewave_core.tenants(id) ON DELETE CASCADE,
  subscription_id uuid NULL,
  addon_id uuid NOT NULL REFERENCES bluewave_core.plan_addons(id) ON DELETE RESTRICT,
  quantity numeric(18, 4) NOT NULL DEFAULT 1 CHECK (quantity > 0),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'cancelled', 'expired')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE bluewave_core.tenant_addons IS 'Purchased or granted commercial plan add-ons linked to a tenant';
COMMENT ON COLUMN bluewave_core.tenant_addons.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.tenant_addons.tenant_id IS 'Parent tenant UUID';
COMMENT ON COLUMN bluewave_core.tenant_addons.subscription_id IS 'Optional parent subscription UUID';
COMMENT ON COLUMN bluewave_core.tenant_addons.addon_id IS 'Add-on definition UUID';
COMMENT ON COLUMN bluewave_core.tenant_addons.quantity IS 'Purchased add-on multiplier quantity';
COMMENT ON COLUMN bluewave_core.tenant_addons.status IS 'Add-on lifecycle state (active, cancelled, expired)';
COMMENT ON COLUMN bluewave_core.tenant_addons.created_at IS 'Row creation timestamp';
COMMENT ON COLUMN bluewave_core.tenant_addons.updated_at IS 'Row last modification timestamp';

DROP TRIGGER IF EXISTS trg_tenant_addons_updated_at ON bluewave_core.tenant_addons;
CREATE TRIGGER trg_tenant_addons_updated_at
  BEFORE UPDATE ON bluewave_core.tenant_addons
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.set_updated_at();

ALTER TABLE bluewave_core.tenant_addons ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.tenant_addons FORCE ROW LEVEL SECURITY;

-- Add deferred FK to 0009 subscriptions(id)
DO $$
BEGIN
  IF to_regclass('bluewave_core.subscriptions') IS NOT NULL THEN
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

-- 2. tenant_entitlements (materialized/resolved current entitlement snapshot per tenant & feature)
CREATE TABLE IF NOT EXISTS bluewave_core.tenant_entitlements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES bluewave_core.tenants(id) ON DELETE CASCADE,
  feature_id uuid NOT NULL REFERENCES bluewave_core.features(id) ON DELETE CASCADE,
  feature_code text NOT NULL,
  is_enabled boolean NOT NULL DEFAULT false,
  limit_value numeric(18, 4) NULL,
  is_unlimited boolean NOT NULL DEFAULT false,
  tier_value text NULL,
  source text NOT NULL CHECK (source IN ('plan', 'addon', 'override', 'disabled')),
  resolved_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, feature_id)
);

COMMENT ON TABLE bluewave_core.tenant_entitlements IS 'Resolved per-tenant feature entitlement snapshot synchronized by resolveTenantEntitlements';
COMMENT ON COLUMN bluewave_core.tenant_entitlements.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.tenant_entitlements.tenant_id IS 'Parent tenant UUID';
COMMENT ON COLUMN bluewave_core.tenant_entitlements.feature_id IS 'Feature definition UUID';
COMMENT ON COLUMN bluewave_core.tenant_entitlements.feature_code IS 'Denormalized feature code for fast lookup';
COMMENT ON COLUMN bluewave_core.tenant_entitlements.is_enabled IS 'Effective enabled boolean';
COMMENT ON COLUMN bluewave_core.tenant_entitlements.limit_value IS 'Effective numeric quota limit (NULL when unlimited or non-numeric)';
COMMENT ON COLUMN bluewave_core.tenant_entitlements.is_unlimited IS 'Whether numeric limit is unlimited';
COMMENT ON COLUMN bluewave_core.tenant_entitlements.tier_value IS 'Effective tier value for tiered features';
COMMENT ON COLUMN bluewave_core.tenant_entitlements.source IS 'Precedence source (plan, addon, override, disabled)';
COMMENT ON COLUMN bluewave_core.tenant_entitlements.resolved_at IS 'Timestamp when snapshot was last computed';
COMMENT ON COLUMN bluewave_core.tenant_entitlements.created_at IS 'Row creation timestamp';
COMMENT ON COLUMN bluewave_core.tenant_entitlements.updated_at IS 'Row last modification timestamp';

DROP TRIGGER IF EXISTS trg_tenant_entitlements_updated_at ON bluewave_core.tenant_entitlements;
CREATE TRIGGER trg_tenant_entitlements_updated_at
  BEFORE UPDATE ON bluewave_core.tenant_entitlements
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.set_updated_at();

ALTER TABLE bluewave_core.tenant_entitlements ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.tenant_entitlements FORCE ROW LEVEL SECURITY;

-- 3. tenant_entitlement_overrides
CREATE TABLE IF NOT EXISTS bluewave_core.tenant_entitlement_overrides (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES bluewave_core.tenants(id) ON DELETE CASCADE,
  feature_id uuid NOT NULL REFERENCES bluewave_core.features(id) ON DELETE CASCADE,
  override_is_enabled boolean NULL,
  override_limit_value numeric(18, 4) NULL CHECK (override_limit_value IS NULL OR override_limit_value >= 0),
  override_is_unlimited boolean NULL,
  reason text NOT NULL CHECK (length(trim(reason)) > 0),
  starts_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NULL,
  revoked_at timestamptz NULL,
  granted_by uuid NOT NULL REFERENCES bluewave_core.platform_users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (expires_at IS NULL OR expires_at > starts_at)
);

COMMENT ON TABLE bluewave_core.tenant_entitlement_overrides IS 'Time-bounded or manual entitlement overrides per tenant and feature';
COMMENT ON COLUMN bluewave_core.tenant_entitlement_overrides.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.tenant_entitlement_overrides.tenant_id IS 'Parent tenant UUID';
COMMENT ON COLUMN bluewave_core.tenant_entitlement_overrides.feature_id IS 'Feature definition UUID';
COMMENT ON COLUMN bluewave_core.tenant_entitlement_overrides.override_is_enabled IS 'Optional boolean enable/disable override';
COMMENT ON COLUMN bluewave_core.tenant_entitlement_overrides.override_limit_value IS 'Optional numeric quota override';
COMMENT ON COLUMN bluewave_core.tenant_entitlement_overrides.override_is_unlimited IS 'Optional unlimited flag override';
COMMENT ON COLUMN bluewave_core.tenant_entitlement_overrides.reason IS 'Mandatory audit justification for override';
COMMENT ON COLUMN bluewave_core.tenant_entitlement_overrides.starts_at IS 'Timestamp when override becomes active';
COMMENT ON COLUMN bluewave_core.tenant_entitlement_overrides.expires_at IS 'Optional expiration timestamp for automatic revocation';
COMMENT ON COLUMN bluewave_core.tenant_entitlement_overrides.revoked_at IS 'Manual revocation timestamp';
COMMENT ON COLUMN bluewave_core.tenant_entitlement_overrides.granted_by IS 'Platform user UUID who granted the override';
COMMENT ON COLUMN bluewave_core.tenant_entitlement_overrides.created_at IS 'Row creation timestamp';
COMMENT ON COLUMN bluewave_core.tenant_entitlement_overrides.updated_at IS 'Row last modification timestamp';

DROP TRIGGER IF EXISTS trg_tenant_entitlement_overrides_updated_at ON bluewave_core.tenant_entitlement_overrides;
CREATE TRIGGER trg_tenant_entitlement_overrides_updated_at
  BEFORE UPDATE ON bluewave_core.tenant_entitlement_overrides
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.set_updated_at();

ALTER TABLE bluewave_core.tenant_entitlement_overrides ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.tenant_entitlement_overrides FORCE ROW LEVEL SECURITY;

-- 4. entitlement_history (append-only)
CREATE TABLE IF NOT EXISTS bluewave_core.entitlement_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES bluewave_core.tenants(id) ON DELETE CASCADE,
  feature_id uuid NOT NULL REFERENCES bluewave_core.features(id) ON DELETE CASCADE,
  action text NOT NULL,
  previous_state jsonb NULL,
  new_state jsonb NULL,
  actor_platform_user_id uuid NULL REFERENCES bluewave_core.platform_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE bluewave_core.entitlement_history IS 'Append-only audit trail of entitlement overrides, revocations, and re-resolutions';
COMMENT ON COLUMN bluewave_core.entitlement_history.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.entitlement_history.tenant_id IS 'Parent tenant UUID';
COMMENT ON COLUMN bluewave_core.entitlement_history.feature_id IS 'Feature definition UUID';
COMMENT ON COLUMN bluewave_core.entitlement_history.action IS 'Entitlement change action (override_granted, override_revoked, override_expired, resolved)';
COMMENT ON COLUMN bluewave_core.entitlement_history.previous_state IS 'Previous state JSONB snapshot';
COMMENT ON COLUMN bluewave_core.entitlement_history.new_state IS 'New state JSONB snapshot';
COMMENT ON COLUMN bluewave_core.entitlement_history.actor_platform_user_id IS 'Platform user UUID who initiated the change';
COMMENT ON COLUMN bluewave_core.entitlement_history.created_at IS 'Event timestamp';

DROP TRIGGER IF EXISTS trg_entitlement_history_immutable ON bluewave_core.entitlement_history;
CREATE TRIGGER trg_entitlement_history_immutable
  BEFORE UPDATE OR DELETE ON bluewave_core.entitlement_history
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.prevent_finalized_mutation('append_only');

ALTER TABLE bluewave_core.entitlement_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.entitlement_history FORCE ROW LEVEL SECURITY;
