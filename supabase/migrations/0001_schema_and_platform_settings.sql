-- 0001_schema_and_platform_settings.sql
-- Creates isolated bluewave_core schema, shared trigger helpers, and platform_settings singleton table.
-- Never touches existing public schema operational tables or public._prisma_migrations.

CREATE SCHEMA IF NOT EXISTS bluewave_core;
COMMENT ON SCHEMA bluewave_core IS 'BlueWave Tech SaaS Platform & Control Plane isolated schema';

CREATE OR REPLACE FUNCTION bluewave_core.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;
COMMENT ON FUNCTION bluewave_core.set_updated_at() IS 'Trigger helper setting updated_at to current UTC timestamp on row update';

CREATE OR REPLACE FUNCTION bluewave_core.prevent_finalized_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_mode text := COALESCE(TG_ARGV[0], 'append_only');
  v_old_status text;
BEGIN
  IF v_mode = 'append_only' THEN
    RAISE EXCEPTION 'Table %.% is immutable/append-only and cannot be modified or deleted',
      TG_TABLE_SCHEMA, TG_TABLE_NAME
      USING ERRCODE = '42501';
  ELSIF v_mode = 'status_draft_only' THEN
    v_old_status := COALESCE(to_jsonb(OLD)->>'status', '');
    IF TG_OP = 'DELETE' OR v_old_status <> 'draft' THEN
      RAISE EXCEPTION 'Finalized record in %.% (status=%) cannot be modified or deleted',
        TG_TABLE_SCHEMA, TG_TABLE_NAME, v_old_status
        USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'Unsupported immutability trigger mode: %', v_mode
    USING ERRCODE = '22023';
END;
$$;
COMMENT ON FUNCTION bluewave_core.prevent_finalized_mutation() IS 'Immutability guard blocking UPDATE/DELETE on append-only audit/history tables or finalized financial records';

CREATE TABLE IF NOT EXISTS bluewave_core.platform_settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  setting_key text NOT NULL UNIQUE DEFAULT 'default',
  platform_name text NOT NULL DEFAULT 'BlueWave Tech',
  logo_url text NULL,
  default_currency_code char(3) NOT NULL DEFAULT 'USD',
  default_timezone text NOT NULL DEFAULT 'UTC',
  default_locale text NOT NULL DEFAULT 'en',
  supported_locales text[] NOT NULL DEFAULT ARRAY['en']::text[],
  default_trial_days int NOT NULL DEFAULT 14 CHECK (default_trial_days >= 0),
  grace_period_days int NOT NULL DEFAULT 7 CHECK (grace_period_days >= 0),
  payment_retry_max_attempts int NOT NULL DEFAULT 3 CHECK (payment_retry_max_attempts >= 0),
  payment_retry_interval_hours int NOT NULL DEFAULT 24 CHECK (payment_retry_interval_hours >= 1),
  cancellation_policy text NOT NULL DEFAULT 'end_of_period' CHECK (cancellation_policy IN ('end_of_period', 'immediate', 'configurable')),
  default_invoice_due_days int NOT NULL DEFAULT 14 CHECK (default_invoice_due_days >= 0),
  invoice_number_prefix text NOT NULL DEFAULT 'BW-INV-',
  default_tax_rate_id uuid NULL,
  support_email text NOT NULL DEFAULT 'support@bluewavetech.io',
  support_phone text NULL,
  email_from_name text NOT NULL DEFAULT 'BlueWave Tech',
  email_from_address text NOT NULL DEFAULT 'noreply@bluewavetech.io',
  usage_overage_policy text NOT NULL DEFAULT 'bill_overage' CHECK (usage_overage_policy IN ('bill_overage', 'block', 'notify_only')),
  updated_by uuid NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE bluewave_core.platform_settings IS 'Typed singleton control-plane settings for billing, trials, locale, email, and usage policy';
COMMENT ON COLUMN bluewave_core.platform_settings.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.platform_settings.setting_key IS 'Unique configuration key (default singleton row)';
COMMENT ON COLUMN bluewave_core.platform_settings.platform_name IS 'Display name of the SaaS platform';
COMMENT ON COLUMN bluewave_core.platform_settings.logo_url IS 'Optional URL to platform brand logo';
COMMENT ON COLUMN bluewave_core.platform_settings.default_currency_code IS 'Default ISO 4217 3-letter currency code (FK added in 0002)';
COMMENT ON COLUMN bluewave_core.platform_settings.default_timezone IS 'Default IANA timezone for billing & reporting';
COMMENT ON COLUMN bluewave_core.platform_settings.default_locale IS 'Default launch locale code (e.g., en)';
COMMENT ON COLUMN bluewave_core.platform_settings.supported_locales IS 'Enabled locale codes (e.g., {en} or {en,ar})';
COMMENT ON COLUMN bluewave_core.platform_settings.default_trial_days IS 'Default trial duration in days';
COMMENT ON COLUMN bluewave_core.platform_settings.grace_period_days IS 'Days before past_due subscription transitions to suspended/unpaid';
COMMENT ON COLUMN bluewave_core.platform_settings.payment_retry_max_attempts IS 'Maximum automatic payment retry attempts';
COMMENT ON COLUMN bluewave_core.platform_settings.payment_retry_interval_hours IS 'Hours between automatic payment retries';
COMMENT ON COLUMN bluewave_core.platform_settings.cancellation_policy IS 'Default subscription cancellation timing policy';
COMMENT ON COLUMN bluewave_core.platform_settings.default_invoice_due_days IS 'Default net payment days for issued invoices';
COMMENT ON COLUMN bluewave_core.platform_settings.invoice_number_prefix IS 'Sequential invoice numbering prefix';
COMMENT ON COLUMN bluewave_core.platform_settings.default_tax_rate_id IS 'Optional default VAT/tax rate ID (linked in 0015/0020)';
COMMENT ON COLUMN bluewave_core.platform_settings.support_email IS 'Public support contact email address';
COMMENT ON COLUMN bluewave_core.platform_settings.support_phone IS 'Optional public support telephone number';
COMMENT ON COLUMN bluewave_core.platform_settings.email_from_name IS 'Sender display name for platform emails';
COMMENT ON COLUMN bluewave_core.platform_settings.email_from_address IS 'Sender email address for platform notifications';
COMMENT ON COLUMN bluewave_core.platform_settings.usage_overage_policy IS 'Default platform overage enforcement policy';
COMMENT ON COLUMN bluewave_core.platform_settings.updated_by IS 'Platform user UUID who last updated settings (FK added in 0003)';
COMMENT ON COLUMN bluewave_core.platform_settings.created_at IS 'Row creation timestamp';
COMMENT ON COLUMN bluewave_core.platform_settings.updated_at IS 'Row last modification timestamp';

DROP TRIGGER IF EXISTS trg_platform_settings_updated_at ON bluewave_core.platform_settings;
CREATE TRIGGER trg_platform_settings_updated_at
  BEFORE UPDATE ON bluewave_core.platform_settings
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.set_updated_at();
