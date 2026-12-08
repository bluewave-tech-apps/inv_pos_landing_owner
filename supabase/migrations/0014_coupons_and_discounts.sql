-- 0014_coupons_and_discounts.sql
-- Promotional coupons and redemption tracking.

-- 1. coupons
CREATE TABLE IF NOT EXISTS bluewave_core.coupons (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  discount_type text NOT NULL CHECK (discount_type IN ('percent', 'fixed_amount')),
  discount_value numeric(18, 4) NOT NULL CHECK (discount_value > 0),
  currency_code char(3) NULL REFERENCES bluewave_core.currencies(code) ON DELETE RESTRICT,
  max_redemptions int NULL CHECK (max_redemptions IS NULL OR max_redemptions > 0),
  redeemed_count int NOT NULL DEFAULT 0 CHECK (redeemed_count >= 0),
  valid_from timestamptz NOT NULL DEFAULT now(),
  valid_until timestamptz NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (discount_type <> 'percent' OR discount_value <= 100)
);

COMMENT ON TABLE bluewave_core.coupons IS 'Promotional discount coupons redeemable on subscriptions and invoices';
COMMENT ON COLUMN bluewave_core.coupons.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.coupons.code IS 'Unique uppercase promotional coupon code';
COMMENT ON COLUMN bluewave_core.coupons.name IS 'Coupon display title';
COMMENT ON COLUMN bluewave_core.coupons.discount_type IS 'Discount mode (percent, fixed_amount)';
COMMENT ON COLUMN bluewave_core.coupons.discount_value IS 'Percent (<=100) or fixed discount value';
COMMENT ON COLUMN bluewave_core.coupons.currency_code IS 'Required currency code for fixed_amount coupons';
COMMENT ON COLUMN bluewave_core.coupons.max_redemptions IS 'Optional global redemption cap';
COMMENT ON COLUMN bluewave_core.coupons.redeemed_count IS 'Current count of completed redemptions';
COMMENT ON COLUMN bluewave_core.coupons.valid_from IS 'Start validity timestamp';
COMMENT ON COLUMN bluewave_core.coupons.valid_until IS 'Optional expiration timestamp';
COMMENT ON COLUMN bluewave_core.coupons.is_active IS 'Whether coupon is redeemable';
COMMENT ON COLUMN bluewave_core.coupons.created_at IS 'Row creation timestamp';
COMMENT ON COLUMN bluewave_core.coupons.updated_at IS 'Row last modification timestamp';

DROP TRIGGER IF EXISTS trg_coupons_updated_at ON bluewave_core.coupons;
CREATE TRIGGER trg_coupons_updated_at
  BEFORE UPDATE ON bluewave_core.coupons
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.set_updated_at();

ALTER TABLE bluewave_core.coupons ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.coupons FORCE ROW LEVEL SECURITY;

-- Add deferred FK from 0009 subscription_discounts.coupon_id -> coupons(id)
DO $$
BEGIN
  IF to_regclass('bluewave_core.subscription_discounts') IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM pg_constraint
       WHERE conname = 'fk_subscription_discounts_coupon_id'
         AND conrelid = 'bluewave_core.subscription_discounts'::regclass
     ) THEN
    ALTER TABLE bluewave_core.subscription_discounts
      ADD CONSTRAINT fk_subscription_discounts_coupon_id
      FOREIGN KEY (coupon_id) REFERENCES bluewave_core.coupons(id) ON DELETE SET NULL;
  END IF;
END;
$$;

-- 2. coupon_redemptions (forward FK to 0011 invoices added in 0011)
CREATE TABLE IF NOT EXISTS bluewave_core.coupon_redemptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  coupon_id uuid NOT NULL REFERENCES bluewave_core.coupons(id) ON DELETE RESTRICT,
  tenant_id uuid NOT NULL REFERENCES bluewave_core.tenants(id) ON DELETE RESTRICT,
  subscription_id uuid NULL REFERENCES bluewave_core.subscriptions(id) ON DELETE SET NULL,
  invoice_id uuid NULL,
  redeemed_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE bluewave_core.coupon_redemptions IS 'Immutable ledger of coupon redemptions by tenants';
COMMENT ON COLUMN bluewave_core.coupon_redemptions.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.coupon_redemptions.coupon_id IS 'Redeemed coupon UUID';
COMMENT ON COLUMN bluewave_core.coupon_redemptions.tenant_id IS 'Redeeming tenant UUID';
COMMENT ON COLUMN bluewave_core.coupon_redemptions.subscription_id IS 'Optional linked subscription UUID';
COMMENT ON COLUMN bluewave_core.coupon_redemptions.invoice_id IS 'Optional linked invoice UUID';
COMMENT ON COLUMN bluewave_core.coupon_redemptions.redeemed_at IS 'Redemption timestamp';
COMMENT ON COLUMN bluewave_core.coupon_redemptions.created_at IS 'Row creation timestamp';

ALTER TABLE bluewave_core.coupon_redemptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.coupon_redemptions FORCE ROW LEVEL SECURITY;

-- Add deferred FK to 0011 invoices(id)
DO $$
BEGIN
  IF to_regclass('bluewave_core.invoices') IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_constraint
      WHERE conname = 'fk_coupon_redemptions_invoice_id'
        AND conrelid = to_regclass('bluewave_core.coupon_redemptions')
    ) THEN
      ALTER TABLE bluewave_core.coupon_redemptions
        ADD CONSTRAINT fk_coupon_redemptions_invoice_id
        FOREIGN KEY (invoice_id) REFERENCES bluewave_core.invoices(id) ON DELETE SET NULL;
    END IF;
  END IF;
END;
$$;
