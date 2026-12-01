-- 0002_countries_and_currencies.sql
-- Control-plane reference tables for currencies, countries, and exchange rates.

CREATE TABLE IF NOT EXISTS bluewave_core.currencies (
  code char(3) PRIMARY KEY CHECK (code ~ '^[A-Z]{3}$'),
  name text NOT NULL,
  symbol text NOT NULL,
  decimal_places smallint NOT NULL DEFAULT 2 CHECK (decimal_places BETWEEN 0 AND 4),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE bluewave_core.currencies IS 'ISO 4217 currency catalog for multi-currency plans, invoices, and payments';
COMMENT ON COLUMN bluewave_core.currencies.code IS 'Uppercase 3-letter ISO 4217 currency code';
COMMENT ON COLUMN bluewave_core.currencies.name IS 'Human-readable currency name';
COMMENT ON COLUMN bluewave_core.currencies.symbol IS 'Currency display symbol';
COMMENT ON COLUMN bluewave_core.currencies.decimal_places IS 'Minor unit precision (0-4)';
COMMENT ON COLUMN bluewave_core.currencies.is_active IS 'Whether currency is selectable for billing';
COMMENT ON COLUMN bluewave_core.currencies.created_at IS 'Row creation timestamp';
COMMENT ON COLUMN bluewave_core.currencies.updated_at IS 'Row last modification timestamp';

DROP TRIGGER IF EXISTS trg_currencies_updated_at ON bluewave_core.currencies;
CREATE TRIGGER trg_currencies_updated_at
  BEFORE UPDATE ON bluewave_core.currencies
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.set_updated_at();

CREATE TABLE IF NOT EXISTS bluewave_core.countries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  iso2 char(2) NOT NULL UNIQUE CHECK (iso2 ~ '^[A-Z]{2}$'),
  iso3 char(3) NOT NULL UNIQUE CHECK (iso3 ~ '^[A-Z]{3}$'),
  name text NOT NULL,
  phone_code text NULL,
  default_currency_code char(3) NULL REFERENCES bluewave_core.currencies(code),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE bluewave_core.countries IS 'Control-plane country catalog for registration, tenants, and tax jurisdictions';
COMMENT ON COLUMN bluewave_core.countries.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.countries.iso2 IS 'ISO 3166-1 alpha-2 country code';
COMMENT ON COLUMN bluewave_core.countries.iso3 IS 'ISO 3166-1 alpha-3 country code';
COMMENT ON COLUMN bluewave_core.countries.name IS 'Country display name';
COMMENT ON COLUMN bluewave_core.countries.phone_code IS 'International dialing prefix (e.g., +1)';
COMMENT ON COLUMN bluewave_core.countries.default_currency_code IS 'Default currency code for the country';
COMMENT ON COLUMN bluewave_core.countries.is_active IS 'Whether country is selectable in forms';
COMMENT ON COLUMN bluewave_core.countries.created_at IS 'Row creation timestamp';
COMMENT ON COLUMN bluewave_core.countries.updated_at IS 'Row last modification timestamp';

DROP TRIGGER IF EXISTS trg_countries_updated_at ON bluewave_core.countries;
CREATE TRIGGER trg_countries_updated_at
  BEFORE UPDATE ON bluewave_core.countries
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.set_updated_at();

CREATE TABLE IF NOT EXISTS bluewave_core.currency_rates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  base_currency_code char(3) NOT NULL REFERENCES bluewave_core.currencies(code),
  target_currency_code char(3) NOT NULL REFERENCES bluewave_core.currencies(code),
  rate numeric(18,8) NOT NULL CHECK (rate > 0),
  effective_from timestamptz NOT NULL,
  effective_to timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (base_currency_code, target_currency_code, effective_from),
  CHECK (base_currency_code <> target_currency_code),
  CHECK (effective_to IS NULL OR effective_to > effective_from)
);

COMMENT ON TABLE bluewave_core.currency_rates IS 'Time-windowed currency conversion rates for multi-currency reporting and billing';
COMMENT ON COLUMN bluewave_core.currency_rates.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.currency_rates.base_currency_code IS 'Source currency ISO code';
COMMENT ON COLUMN bluewave_core.currency_rates.target_currency_code IS 'Target currency ISO code';
COMMENT ON COLUMN bluewave_core.currency_rates.rate IS 'Multiplicative conversion rate from base to target';
COMMENT ON COLUMN bluewave_core.currency_rates.effective_from IS 'Start of rate validity window';
COMMENT ON COLUMN bluewave_core.currency_rates.effective_to IS 'Optional end of rate validity window';
COMMENT ON COLUMN bluewave_core.currency_rates.created_at IS 'Row creation timestamp';
COMMENT ON COLUMN bluewave_core.currency_rates.updated_at IS 'Row last modification timestamp';

DROP TRIGGER IF EXISTS trg_currency_rates_updated_at ON bluewave_core.currency_rates;
CREATE TRIGGER trg_currency_rates_updated_at
  BEFORE UPDATE ON bluewave_core.currency_rates
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.set_updated_at();

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'fk_platform_settings_default_currency'
      AND conrelid = 'bluewave_core.platform_settings'::regclass
  ) THEN
    ALTER TABLE bluewave_core.platform_settings
      ADD CONSTRAINT fk_platform_settings_default_currency
      FOREIGN KEY (default_currency_code)
      REFERENCES bluewave_core.currencies(code);
  END IF;
END;
$$;
