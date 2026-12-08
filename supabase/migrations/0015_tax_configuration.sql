-- 0015_tax_configuration.sql
-- Configurable tax jurisdictions and VAT/GST/sales tax rates.

-- 1. tax_jurisdictions
CREATE TABLE IF NOT EXISTS bluewave_core.tax_jurisdictions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  country_id uuid NULL REFERENCES bluewave_core.countries(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE bluewave_core.tax_jurisdictions IS 'Configured tax jurisdictions (e.g., US-Standard, KSA-VAT, UAE-VAT)';
COMMENT ON COLUMN bluewave_core.tax_jurisdictions.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.tax_jurisdictions.code IS 'Unique tax jurisdiction code';
COMMENT ON COLUMN bluewave_core.tax_jurisdictions.name IS 'Human-readable jurisdiction name';
COMMENT ON COLUMN bluewave_core.tax_jurisdictions.country_id IS 'Optional country UUID';
COMMENT ON COLUMN bluewave_core.tax_jurisdictions.created_at IS 'Row creation timestamp';
COMMENT ON COLUMN bluewave_core.tax_jurisdictions.updated_at IS 'Row last modification timestamp';

DROP TRIGGER IF EXISTS trg_tax_jurisdictions_updated_at ON bluewave_core.tax_jurisdictions;
CREATE TRIGGER trg_tax_jurisdictions_updated_at
  BEFORE UPDATE ON bluewave_core.tax_jurisdictions
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.set_updated_at();

ALTER TABLE bluewave_core.tax_jurisdictions ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.tax_jurisdictions FORCE ROW LEVEL SECURITY;

-- 2. tax_rates
CREATE TABLE IF NOT EXISTS bluewave_core.tax_rates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  jurisdiction_id uuid NOT NULL REFERENCES bluewave_core.tax_jurisdictions(id) ON DELETE RESTRICT,
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  rate_percent numeric(7, 4) NOT NULL CHECK (rate_percent >= 0 AND rate_percent <= 100),
  is_inclusive boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE bluewave_core.tax_rates IS 'Configurable VAT/sales tax rate rules per jurisdiction';
COMMENT ON COLUMN bluewave_core.tax_rates.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.tax_rates.jurisdiction_id IS 'Parent tax_jurisdictions UUID';
COMMENT ON COLUMN bluewave_core.tax_rates.code IS 'Unique tax rate code';
COMMENT ON COLUMN bluewave_core.tax_rates.name IS 'Tax display name printed on invoices';
COMMENT ON COLUMN bluewave_core.tax_rates.rate_percent IS 'Tax percentage (0.0000 - 100.0000)';
COMMENT ON COLUMN bluewave_core.tax_rates.is_inclusive IS 'Whether tax is inclusive or additive';
COMMENT ON COLUMN bluewave_core.tax_rates.is_active IS 'Whether tax rate is currently active';
COMMENT ON COLUMN bluewave_core.tax_rates.created_at IS 'Row creation timestamp';
COMMENT ON COLUMN bluewave_core.tax_rates.updated_at IS 'Row last modification timestamp';

DROP TRIGGER IF EXISTS trg_tax_rates_updated_at ON bluewave_core.tax_rates;
CREATE TRIGGER trg_tax_rates_updated_at
  BEFORE UPDATE ON bluewave_core.tax_rates
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.set_updated_at();

ALTER TABLE bluewave_core.tax_rates ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.tax_rates FORCE ROW LEVEL SECURITY;

-- Add deferred FK from 0001 platform_settings.default_tax_rate_id -> tax_rates(id)
DO $$
BEGIN
  IF to_regclass('bluewave_core.platform_settings') IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM pg_constraint
       WHERE conname = 'fk_platform_settings_default_tax_rate'
         AND conrelid = 'bluewave_core.platform_settings'::regclass
     ) THEN
    ALTER TABLE bluewave_core.platform_settings
      ADD CONSTRAINT fk_platform_settings_default_tax_rate
      FOREIGN KEY (default_tax_rate_id) REFERENCES bluewave_core.tax_rates(id) ON DELETE SET NULL;
  END IF;
END;
$$;

-- Add deferred FK from 0011 invoice_taxes.tax_rate_id -> tax_rates(id)
DO $$
BEGIN
  IF to_regclass('bluewave_core.invoice_taxes') IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_constraint
      WHERE conname = 'invoice_taxes_tax_rate_id_fkey'
        AND conrelid = to_regclass('bluewave_core.invoice_taxes')
    ) THEN
      ALTER TABLE bluewave_core.invoice_taxes
        ADD CONSTRAINT invoice_taxes_tax_rate_id_fkey
        FOREIGN KEY (tax_rate_id) REFERENCES bluewave_core.tax_rates(id) ON DELETE SET NULL;
    END IF;
  END IF;
END;
$$;

-- Add deferred FK from 0011 invoice_line_taxes.tax_rate_id -> tax_rates(id)
DO $$
BEGIN
  IF to_regclass('bluewave_core.invoice_line_taxes') IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_constraint
      WHERE conname = 'invoice_line_taxes_tax_rate_id_fkey'
        AND conrelid = to_regclass('bluewave_core.invoice_line_taxes')
    ) THEN
      ALTER TABLE bluewave_core.invoice_line_taxes
        ADD CONSTRAINT invoice_line_taxes_tax_rate_id_fkey
        FOREIGN KEY (tax_rate_id) REFERENCES bluewave_core.tax_rates(id) ON DELETE SET NULL;
    END IF;
  END IF;
END;
$$;
