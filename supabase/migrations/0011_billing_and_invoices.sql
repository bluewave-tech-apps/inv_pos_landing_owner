-- 0011_billing_and_invoices.sql
-- Billing customers, billing profiles, sequential invoice numbering, invoices, lines, taxes,
-- adjustments, credit notes, immutable events, and PDF document metadata.

-- 1. billing_customers
CREATE TABLE IF NOT EXISTS bluewave_core.billing_customers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL UNIQUE REFERENCES bluewave_core.tenants(id) ON DELETE RESTRICT,
  default_currency_code char(3) NOT NULL DEFAULT 'USD' REFERENCES bluewave_core.currencies(code) ON DELETE RESTRICT,
  tax_exempt boolean NOT NULL DEFAULT false,
  external_provider_customer_ids jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE bluewave_core.billing_customers IS 'Tenant billing accounts and external payment provider customer mappings';
COMMENT ON COLUMN bluewave_core.billing_customers.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.billing_customers.tenant_id IS 'Unique parent tenant UUID';
COMMENT ON COLUMN bluewave_core.billing_customers.default_currency_code IS 'Default invoicing currency code';
COMMENT ON COLUMN bluewave_core.billing_customers.tax_exempt IS 'Whether tenant is exempt from tax charges';
COMMENT ON COLUMN bluewave_core.billing_customers.external_provider_customer_ids IS 'Map of provider_code -> external customer ID';
COMMENT ON COLUMN bluewave_core.billing_customers.created_at IS 'Row creation timestamp';
COMMENT ON COLUMN bluewave_core.billing_customers.updated_at IS 'Row last modification timestamp';

DROP TRIGGER IF EXISTS trg_billing_customers_updated_at ON bluewave_core.billing_customers;
CREATE TRIGGER trg_billing_customers_updated_at
  BEFORE UPDATE ON bluewave_core.billing_customers
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.set_updated_at();

ALTER TABLE bluewave_core.billing_customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.billing_customers FORCE ROW LEVEL SECURITY;

-- 2. billing_profiles
CREATE TABLE IF NOT EXISTS bluewave_core.billing_profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  billing_customer_id uuid NOT NULL UNIQUE REFERENCES bluewave_core.billing_customers(id) ON DELETE CASCADE,
  billing_name text NOT NULL,
  billing_email text NOT NULL,
  billing_address jsonb NOT NULL DEFAULT '{}'::jsonb,
  tax_id text NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE bluewave_core.billing_profiles IS 'Legal billing contact, address, and tax registration details for invoices';
COMMENT ON COLUMN bluewave_core.billing_profiles.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.billing_profiles.billing_customer_id IS 'Parent billing_customers UUID';
COMMENT ON COLUMN bluewave_core.billing_profiles.billing_name IS 'Legal recipient name printed on invoices';
COMMENT ON COLUMN bluewave_core.billing_profiles.billing_email IS 'Recipient email for invoice delivery';
COMMENT ON COLUMN bluewave_core.billing_profiles.billing_address IS 'Structured address snapshot JSONB';
COMMENT ON COLUMN bluewave_core.billing_profiles.tax_id IS 'Optional VAT/Tax ID printed on invoices';
COMMENT ON COLUMN bluewave_core.billing_profiles.created_at IS 'Row creation timestamp';
COMMENT ON COLUMN bluewave_core.billing_profiles.updated_at IS 'Row last modification timestamp';

DROP TRIGGER IF EXISTS trg_billing_profiles_updated_at ON bluewave_core.billing_profiles;
CREATE TRIGGER trg_billing_profiles_updated_at
  BEFORE UPDATE ON bluewave_core.billing_profiles
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.set_updated_at();

ALTER TABLE bluewave_core.billing_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.billing_profiles FORCE ROW LEVEL SECURITY;

-- 3. invoice_sequences
CREATE TABLE IF NOT EXISTS bluewave_core.invoice_sequences (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  prefix text NOT NULL,
  fiscal_year int NOT NULL,
  last_number bigint NOT NULL DEFAULT 0 CHECK (last_number >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (prefix, fiscal_year)
);

COMMENT ON TABLE bluewave_core.invoice_sequences IS 'Gapless sequential invoice numbering counters per prefix and fiscal year';
COMMENT ON COLUMN bluewave_core.invoice_sequences.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.invoice_sequences.prefix IS 'Invoice number prefix (e.g., BW-INV-)';
COMMENT ON COLUMN bluewave_core.invoice_sequences.fiscal_year IS 'Four-digit fiscal year';
COMMENT ON COLUMN bluewave_core.invoice_sequences.last_number IS 'Last issued sequence number';
COMMENT ON COLUMN bluewave_core.invoice_sequences.created_at IS 'Row creation timestamp';
COMMENT ON COLUMN bluewave_core.invoice_sequences.updated_at IS 'Row last modification timestamp';

DROP TRIGGER IF EXISTS trg_invoice_sequences_updated_at ON bluewave_core.invoice_sequences;
CREATE TRIGGER trg_invoice_sequences_updated_at
  BEFORE UPDATE ON bluewave_core.invoice_sequences
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.set_updated_at();

ALTER TABLE bluewave_core.invoice_sequences ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.invoice_sequences FORCE ROW LEVEL SECURITY;

-- 4. invoices
CREATE TABLE IF NOT EXISTS bluewave_core.invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  billing_customer_id uuid NOT NULL REFERENCES bluewave_core.billing_customers(id) ON DELETE RESTRICT,
  tenant_id uuid NOT NULL REFERENCES bluewave_core.tenants(id) ON DELETE RESTRICT,
  subscription_id uuid NULL REFERENCES bluewave_core.subscriptions(id) ON DELETE SET NULL,
  invoice_number text NULL UNIQUE,
  invoice_type text NOT NULL CHECK (
    invoice_type IN ('subscription', 'renewal', 'addon', 'usage', 'one_time', 'adjustment')
  ),
  status text NOT NULL DEFAULT 'draft' CHECK (
    status IN ('draft', 'open', 'partially_paid', 'paid', 'overdue', 'void', 'uncollectible')
  ),
  currency_code char(3) NOT NULL REFERENCES bluewave_core.currencies(code) ON DELETE RESTRICT,
  subtotal_amount numeric(18, 4) NOT NULL DEFAULT 0 CHECK (subtotal_amount >= 0),
  discount_amount numeric(18, 4) NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
  tax_amount numeric(18, 4) NOT NULL DEFAULT 0 CHECK (tax_amount >= 0),
  total_amount numeric(18, 4) NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
  amount_paid numeric(18, 4) NOT NULL DEFAULT 0 CHECK (amount_paid >= 0),
  amount_due numeric(18, 4) NOT NULL DEFAULT 0 CHECK (amount_due >= 0),
  issued_at timestamptz NULL,
  due_at timestamptz NULL,
  finalized_at timestamptz NULL,
  paid_at timestamptz NULL,
  billing_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE bluewave_core.invoices IS 'BlueWave-to-tenant commercial invoices (immutable financial core after finalization)';
COMMENT ON COLUMN bluewave_core.invoices.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.invoices.billing_customer_id IS 'Parent billing_customers UUID';
COMMENT ON COLUMN bluewave_core.invoices.tenant_id IS 'Billed tenant UUID';
COMMENT ON COLUMN bluewave_core.invoices.subscription_id IS 'Optional parent subscription UUID';
COMMENT ON COLUMN bluewave_core.invoices.invoice_number IS 'Sequential legal invoice number assigned upon finalization';
COMMENT ON COLUMN bluewave_core.invoices.invoice_type IS 'Invoice category (subscription, renewal, addon, usage, one_time, adjustment)';
COMMENT ON COLUMN bluewave_core.invoices.status IS 'Invoice lifecycle status';
COMMENT ON COLUMN bluewave_core.invoices.currency_code IS 'ISO 4217 3-letter currency code';
COMMENT ON COLUMN bluewave_core.invoices.subtotal_amount IS 'Pre-discount, pre-tax subtotal';
COMMENT ON COLUMN bluewave_core.invoices.discount_amount IS 'Total discount applied';
COMMENT ON COLUMN bluewave_core.invoices.tax_amount IS 'Total tax computed';
COMMENT ON COLUMN bluewave_core.invoices.total_amount IS 'Net payable total (subtotal - discount + tax)';
COMMENT ON COLUMN bluewave_core.invoices.amount_paid IS 'Total settled payments allocated';
COMMENT ON COLUMN bluewave_core.invoices.amount_due IS 'Remaining balance due';
COMMENT ON COLUMN bluewave_core.invoices.issued_at IS 'Timestamp when invoice was issued';
COMMENT ON COLUMN bluewave_core.invoices.due_at IS 'Payment due date';
COMMENT ON COLUMN bluewave_core.invoices.finalized_at IS 'Timestamp when invoice was finalized and locked';
COMMENT ON COLUMN bluewave_core.invoices.paid_at IS 'Timestamp when invoice reached paid status';
COMMENT ON COLUMN bluewave_core.invoices.billing_snapshot IS 'Immutable legal billing profile snapshot captured at finalization';
COMMENT ON COLUMN bluewave_core.invoices.created_at IS 'Row creation timestamp';
COMMENT ON COLUMN bluewave_core.invoices.updated_at IS 'Row last modification timestamp';

DROP TRIGGER IF EXISTS trg_invoices_updated_at ON bluewave_core.invoices;
CREATE TRIGGER trg_invoices_updated_at
  BEFORE UPDATE ON bluewave_core.invoices
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.set_updated_at();

ALTER TABLE bluewave_core.invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.invoices FORCE ROW LEVEL SECURITY;

-- Add deferred FK from 0014 coupon_redemptions.invoice_id -> invoices(id)
DO $$
BEGIN
  IF to_regclass('bluewave_core.coupon_redemptions') IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM pg_constraint
       WHERE conname = 'fk_coupon_redemptions_invoice_id'
         AND conrelid = 'bluewave_core.coupon_redemptions'::regclass
     ) THEN
    ALTER TABLE bluewave_core.coupon_redemptions
      ADD CONSTRAINT fk_coupon_redemptions_invoice_id
      FOREIGN KEY (invoice_id) REFERENCES bluewave_core.invoices(id) ON DELETE SET NULL;
  END IF;
END;
$$;

-- 5. invoice_lines
CREATE TABLE IF NOT EXISTS bluewave_core.invoice_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id uuid NOT NULL REFERENCES bluewave_core.invoices(id) ON DELETE CASCADE,
  line_type text NOT NULL CHECK (
    line_type IN ('subscription', 'addon', 'usage', 'one_time', 'discount', 'proration', 'adjustment')
  ),
  description text NOT NULL,
  quantity numeric(18, 4) NOT NULL DEFAULT 1,
  unit_amount numeric(18, 4) NOT NULL DEFAULT 0,
  discount_amount numeric(18, 4) NOT NULL DEFAULT 0,
  tax_amount numeric(18, 4) NOT NULL DEFAULT 0,
  line_total numeric(18, 4) NOT NULL DEFAULT 0,
  period_start timestamptz NULL,
  period_end timestamptz NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE bluewave_core.invoice_lines IS 'Itemized invoice line items (locked against edits after invoice finalization)';
COMMENT ON COLUMN bluewave_core.invoice_lines.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.invoice_lines.invoice_id IS 'Parent invoice UUID';
COMMENT ON COLUMN bluewave_core.invoice_lines.line_type IS 'Line item classification';
COMMENT ON COLUMN bluewave_core.invoice_lines.description IS 'Human-readable line description';
COMMENT ON COLUMN bluewave_core.invoice_lines.quantity IS 'Line quantity';
COMMENT ON COLUMN bluewave_core.invoice_lines.unit_amount IS 'Unit price amount';
COMMENT ON COLUMN bluewave_core.invoice_lines.discount_amount IS 'Line discount amount';
COMMENT ON COLUMN bluewave_core.invoice_lines.tax_amount IS 'Line tax amount';
COMMENT ON COLUMN bluewave_core.invoice_lines.line_total IS 'Net line total';
COMMENT ON COLUMN bluewave_core.invoice_lines.period_start IS 'Optional service period start';
COMMENT ON COLUMN bluewave_core.invoice_lines.period_end IS 'Optional service period end';
COMMENT ON COLUMN bluewave_core.invoice_lines.metadata IS 'Structured line metadata JSONB';
COMMENT ON COLUMN bluewave_core.invoice_lines.created_at IS 'Row creation timestamp';
COMMENT ON COLUMN bluewave_core.invoice_lines.updated_at IS 'Row last modification timestamp';

DROP TRIGGER IF EXISTS trg_invoice_lines_updated_at ON bluewave_core.invoice_lines;
CREATE TRIGGER trg_invoice_lines_updated_at
  BEFORE UPDATE ON bluewave_core.invoice_lines
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.set_updated_at();

ALTER TABLE bluewave_core.invoice_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.invoice_lines FORCE ROW LEVEL SECURITY;

-- 6. invoice_taxes
CREATE TABLE IF NOT EXISTS bluewave_core.invoice_taxes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id uuid NOT NULL REFERENCES bluewave_core.invoices(id) ON DELETE CASCADE,
  tax_rate_id uuid NULL REFERENCES bluewave_core.tax_rates(id) ON DELETE SET NULL,
  tax_name text NOT NULL,
  rate_percent numeric(7, 4) NOT NULL,
  taxable_amount numeric(18, 4) NOT NULL,
  tax_amount numeric(18, 4) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE bluewave_core.invoice_taxes IS 'Invoice-level tax breakdown lines';
COMMENT ON COLUMN bluewave_core.invoice_taxes.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.invoice_taxes.invoice_id IS 'Parent invoice UUID';
COMMENT ON COLUMN bluewave_core.invoice_taxes.tax_rate_id IS 'Optional tax_rates UUID';
COMMENT ON COLUMN bluewave_core.invoice_taxes.tax_name IS 'Snapshot tax name';
COMMENT ON COLUMN bluewave_core.invoice_taxes.rate_percent IS 'Snapshot tax percentage';
COMMENT ON COLUMN bluewave_core.invoice_taxes.taxable_amount IS 'Taxable base amount';
COMMENT ON COLUMN bluewave_core.invoice_taxes.tax_amount IS 'Computed tax amount';
COMMENT ON COLUMN bluewave_core.invoice_taxes.created_at IS 'Row creation timestamp';

ALTER TABLE bluewave_core.invoice_taxes ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.invoice_taxes FORCE ROW LEVEL SECURITY;

-- 7. invoice_line_taxes
CREATE TABLE IF NOT EXISTS bluewave_core.invoice_line_taxes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_line_id uuid NOT NULL REFERENCES bluewave_core.invoice_lines(id) ON DELETE CASCADE,
  tax_rate_id uuid NULL REFERENCES bluewave_core.tax_rates(id) ON DELETE SET NULL,
  tax_name text NOT NULL,
  rate_percent numeric(7, 4) NOT NULL,
  tax_amount numeric(18, 4) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE bluewave_core.invoice_line_taxes IS 'Per-line tax calculation breakdown';
COMMENT ON COLUMN bluewave_core.invoice_line_taxes.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.invoice_line_taxes.invoice_line_id IS 'Parent invoice_lines UUID';
COMMENT ON COLUMN bluewave_core.invoice_line_taxes.tax_rate_id IS 'Optional tax_rates UUID';
COMMENT ON COLUMN bluewave_core.invoice_line_taxes.tax_name IS 'Snapshot tax name';
COMMENT ON COLUMN bluewave_core.invoice_line_taxes.rate_percent IS 'Snapshot tax percentage';
COMMENT ON COLUMN bluewave_core.invoice_line_taxes.tax_amount IS 'Computed line tax amount';
COMMENT ON COLUMN bluewave_core.invoice_line_taxes.created_at IS 'Row creation timestamp';

ALTER TABLE bluewave_core.invoice_line_taxes ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.invoice_line_taxes FORCE ROW LEVEL SECURITY;

-- 8. invoice_adjustments
CREATE TABLE IF NOT EXISTS bluewave_core.invoice_adjustments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id uuid NOT NULL REFERENCES bluewave_core.invoices(id) ON DELETE RESTRICT,
  adjustment_type text NOT NULL CHECK (adjustment_type IN ('debit', 'credit', 'write_off')),
  amount numeric(18, 4) NOT NULL CHECK (amount > 0),
  reason text NOT NULL CHECK (length(trim(reason)) > 0),
  created_by uuid NULL REFERENCES bluewave_core.platform_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE bluewave_core.invoice_adjustments IS 'Explicit post-issuance invoice adjustment ledger entries';
COMMENT ON COLUMN bluewave_core.invoice_adjustments.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.invoice_adjustments.invoice_id IS 'Parent invoice UUID';
COMMENT ON COLUMN bluewave_core.invoice_adjustments.adjustment_type IS 'Adjustment type (debit, credit, write_off)';
COMMENT ON COLUMN bluewave_core.invoice_adjustments.amount IS 'Adjustment amount';
COMMENT ON COLUMN bluewave_core.invoice_adjustments.reason IS 'Mandatory explanation';
COMMENT ON COLUMN bluewave_core.invoice_adjustments.created_by IS 'Platform user UUID';
COMMENT ON COLUMN bluewave_core.invoice_adjustments.created_at IS 'Row creation timestamp';

ALTER TABLE bluewave_core.invoice_adjustments ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.invoice_adjustments FORCE ROW LEVEL SECURITY;

-- 9. credit_notes
CREATE TABLE IF NOT EXISTS bluewave_core.credit_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  credit_note_number text NOT NULL UNIQUE,
  invoice_id uuid NOT NULL REFERENCES bluewave_core.invoices(id) ON DELETE RESTRICT,
  tenant_id uuid NOT NULL REFERENCES bluewave_core.tenants(id) ON DELETE RESTRICT,
  currency_code char(3) NOT NULL REFERENCES bluewave_core.currencies(code) ON DELETE RESTRICT,
  status text NOT NULL DEFAULT 'issued' CHECK (status IN ('draft', 'issued', 'applied', 'void')),
  subtotal_amount numeric(18, 4) NOT NULL CHECK (subtotal_amount >= 0),
  tax_amount numeric(18, 4) NOT NULL DEFAULT 0 CHECK (tax_amount >= 0),
  total_amount numeric(18, 4) NOT NULL CHECK (total_amount >= 0),
  reason text NOT NULL CHECK (length(trim(reason)) > 0),
  issued_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE bluewave_core.credit_notes IS 'Formal credit notes correcting finalized invoices';
COMMENT ON COLUMN bluewave_core.credit_notes.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.credit_notes.credit_note_number IS 'Unique sequential credit note number';
COMMENT ON COLUMN bluewave_core.credit_notes.invoice_id IS 'Target finalized invoice UUID';
COMMENT ON COLUMN bluewave_core.credit_notes.tenant_id IS 'Tenant UUID';
COMMENT ON COLUMN bluewave_core.credit_notes.currency_code IS 'ISO 4217 currency code';
COMMENT ON COLUMN bluewave_core.credit_notes.status IS 'Credit note lifecycle status';
COMMENT ON COLUMN bluewave_core.credit_notes.subtotal_amount IS 'Credit subtotal';
COMMENT ON COLUMN bluewave_core.credit_notes.tax_amount IS 'Credited tax';
COMMENT ON COLUMN bluewave_core.credit_notes.total_amount IS 'Total credit amount';
COMMENT ON COLUMN bluewave_core.credit_notes.reason IS 'Mandatory credit note justification';
COMMENT ON COLUMN bluewave_core.credit_notes.issued_at IS 'Timestamp when issued';
COMMENT ON COLUMN bluewave_core.credit_notes.created_at IS 'Row creation timestamp';
COMMENT ON COLUMN bluewave_core.credit_notes.updated_at IS 'Row last modification timestamp';

DROP TRIGGER IF EXISTS trg_credit_notes_updated_at ON bluewave_core.credit_notes;
CREATE TRIGGER trg_credit_notes_updated_at
  BEFORE UPDATE ON bluewave_core.credit_notes
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.set_updated_at();

ALTER TABLE bluewave_core.credit_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.credit_notes FORCE ROW LEVEL SECURITY;

-- 10. credit_note_lines
CREATE TABLE IF NOT EXISTS bluewave_core.credit_note_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  credit_note_id uuid NOT NULL REFERENCES bluewave_core.credit_notes(id) ON DELETE CASCADE,
  invoice_line_id uuid NULL REFERENCES bluewave_core.invoice_lines(id) ON DELETE SET NULL,
  description text NOT NULL,
  quantity numeric(18, 4) NOT NULL DEFAULT 1,
  unit_amount numeric(18, 4) NOT NULL DEFAULT 0,
  tax_amount numeric(18, 4) NOT NULL DEFAULT 0,
  line_total numeric(18, 4) NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE bluewave_core.credit_note_lines IS 'Itemized line items on a credit note';
COMMENT ON COLUMN bluewave_core.credit_note_lines.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.credit_note_lines.credit_note_id IS 'Parent credit_notes UUID';
COMMENT ON COLUMN bluewave_core.credit_note_lines.invoice_line_id IS 'Optional referenced invoice_lines UUID';
COMMENT ON COLUMN bluewave_core.credit_note_lines.description IS 'Credit line description';
COMMENT ON COLUMN bluewave_core.credit_note_lines.quantity IS 'Credited quantity';
COMMENT ON COLUMN bluewave_core.credit_note_lines.unit_amount IS 'Credited unit amount';
COMMENT ON COLUMN bluewave_core.credit_note_lines.tax_amount IS 'Credited tax amount';
COMMENT ON COLUMN bluewave_core.credit_note_lines.line_total IS 'Credited line total';
COMMENT ON COLUMN bluewave_core.credit_note_lines.created_at IS 'Row creation timestamp';

ALTER TABLE bluewave_core.credit_note_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.credit_note_lines FORCE ROW LEVEL SECURITY;

-- 11. invoice_events (append-only)
CREATE TABLE IF NOT EXISTS bluewave_core.invoice_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id uuid NOT NULL REFERENCES bluewave_core.invoices(id) ON DELETE CASCADE,
  event_type text NOT NULL,
  actor_platform_user_id uuid NULL REFERENCES bluewave_core.platform_users(id) ON DELETE SET NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE bluewave_core.invoice_events IS 'Append-only audit trail of invoice lifecycle events';
COMMENT ON COLUMN bluewave_core.invoice_events.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.invoice_events.invoice_id IS 'Parent invoice UUID';
COMMENT ON COLUMN bluewave_core.invoice_events.event_type IS 'Lifecycle event type';
COMMENT ON COLUMN bluewave_core.invoice_events.actor_platform_user_id IS 'Actor platform user UUID';
COMMENT ON COLUMN bluewave_core.invoice_events.payload IS 'Structured event payload JSONB';
COMMENT ON COLUMN bluewave_core.invoice_events.created_at IS 'Event timestamp';

DROP TRIGGER IF EXISTS trg_invoice_events_immutable ON bluewave_core.invoice_events;
CREATE TRIGGER trg_invoice_events_immutable
  BEFORE UPDATE OR DELETE ON bluewave_core.invoice_events
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.prevent_finalized_mutation('append_only');

ALTER TABLE bluewave_core.invoice_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.invoice_events FORCE ROW LEVEL SECURITY;

-- 12. billing_documents
CREATE TABLE IF NOT EXISTS bluewave_core.billing_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES bluewave_core.tenants(id) ON DELETE RESTRICT,
  invoice_id uuid NULL REFERENCES bluewave_core.invoices(id) ON DELETE CASCADE,
  credit_note_id uuid NULL REFERENCES bluewave_core.credit_notes(id) ON DELETE CASCADE,
  document_type text NOT NULL CHECK (document_type IN ('invoice_pdf', 'credit_note_pdf', 'receipt_pdf')),
  storage_path text NOT NULL,
  generated_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE bluewave_core.billing_documents IS 'Generated PDF artifact metadata stored in bluewave-private-docs bucket';
COMMENT ON COLUMN bluewave_core.billing_documents.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.billing_documents.tenant_id IS 'Tenant UUID';
COMMENT ON COLUMN bluewave_core.billing_documents.invoice_id IS 'Optional invoice UUID';
COMMENT ON COLUMN bluewave_core.billing_documents.credit_note_id IS 'Optional credit note UUID';
COMMENT ON COLUMN bluewave_core.billing_documents.document_type IS 'Document classification';
COMMENT ON COLUMN bluewave_core.billing_documents.storage_path IS 'Storage path inside bluewave-private-docs';
COMMENT ON COLUMN bluewave_core.billing_documents.generated_at IS 'PDF generation timestamp';
COMMENT ON COLUMN bluewave_core.billing_documents.created_at IS 'Row creation timestamp';

ALTER TABLE bluewave_core.billing_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.billing_documents FORCE ROW LEVEL SECURITY;
