-- 0005_registration_and_onboarding.sql
-- Creates public workspace registration requests, selected activities/products,
-- append-only status history, and registration attachments inside bluewave_core.

-- 1. tenant_registration_requests
CREATE TABLE IF NOT EXISTS bluewave_core.tenant_registration_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_code text NOT NULL UNIQUE,
  company_name text NOT NULL,
  contact_name text NOT NULL,
  email text NOT NULL,
  phone text NOT NULL,
  country_id uuid NULL REFERENCES bluewave_core.countries(id) ON DELETE RESTRICT,
  desired_plan_id uuid NULL,
  employee_count_range text NULL,
  additional_notes text NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'under_review', 'approved', 'rejected', 'cancelled')),
  rejection_reason text NULL,
  reviewed_by uuid NULL REFERENCES bluewave_core.platform_users(id) ON DELETE SET NULL,
  reviewed_at timestamptz NULL,
  approved_tenant_id uuid NULL UNIQUE REFERENCES bluewave_core.tenants(id) ON DELETE RESTRICT,
  source_ip inet NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_reg_req_rejection_reason CHECK (
    status <> 'rejected'
    OR (rejection_reason IS NOT NULL AND length(trim(rejection_reason)) > 0)
  )
);

ALTER TABLE bluewave_core.tenant_registration_requests
  ADD COLUMN IF NOT EXISTS desired_plan_id uuid NULL;

COMMENT ON TABLE bluewave_core.tenant_registration_requests IS 'Prospective customer workspace registration requests awaiting sys_admin review';
COMMENT ON COLUMN bluewave_core.tenant_registration_requests.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.tenant_registration_requests.request_code IS 'Unique human-readable registration request reference code (e.g. BW-REQ-YYYYMMDD-XXXXXX)';
COMMENT ON COLUMN bluewave_core.tenant_registration_requests.company_name IS 'Prospective organization or brand name';
COMMENT ON COLUMN bluewave_core.tenant_registration_requests.contact_name IS 'Primary applicant contact full name';
COMMENT ON COLUMN bluewave_core.tenant_registration_requests.email IS 'Normalized lowercase applicant business email';
COMMENT ON COLUMN bluewave_core.tenant_registration_requests.phone IS 'Applicant contact phone number';
COMMENT ON COLUMN bluewave_core.tenant_registration_requests.country_id IS 'Reference to active country in bluewave_core.countries';
COMMENT ON COLUMN bluewave_core.tenant_registration_requests.desired_plan_id IS 'Optional preferred public plan UUID selected during registration (deferred FK to plans(id) in 0020)';
COMMENT ON COLUMN bluewave_core.tenant_registration_requests.employee_count_range IS 'Self-reported organization size band';
COMMENT ON COLUMN bluewave_core.tenant_registration_requests.additional_notes IS 'Optional onboarding requirements or plan notes submitted by applicant';
COMMENT ON COLUMN bluewave_core.tenant_registration_requests.status IS 'Workflow review status (pending, under_review, approved, rejected, cancelled)';
COMMENT ON COLUMN bluewave_core.tenant_registration_requests.rejection_reason IS 'Mandatory explanation when request is rejected';
COMMENT ON COLUMN bluewave_core.tenant_registration_requests.reviewed_by IS 'Platform user UUID who reviewed or decided the request';
COMMENT ON COLUMN bluewave_core.tenant_registration_requests.reviewed_at IS 'Timestamp when request was approved or rejected';
COMMENT ON COLUMN bluewave_core.tenant_registration_requests.approved_tenant_id IS 'Provisioned tenant UUID created upon idempotent sys_admin approval';
COMMENT ON COLUMN bluewave_core.tenant_registration_requests.source_ip IS 'Originating client IP address captured at submission';
COMMENT ON COLUMN bluewave_core.tenant_registration_requests.created_at IS 'Submission timestamp';
COMMENT ON COLUMN bluewave_core.tenant_registration_requests.updated_at IS 'Row last modification timestamp';

DROP TRIGGER IF EXISTS trg_tenant_registration_requests_updated_at ON bluewave_core.tenant_registration_requests;
CREATE TRIGGER trg_tenant_registration_requests_updated_at
  BEFORE UPDATE ON bluewave_core.tenant_registration_requests
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.set_updated_at();

ALTER TABLE bluewave_core.tenant_registration_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.tenant_registration_requests FORCE ROW LEVEL SECURITY;
REVOKE ALL ON bluewave_core.tenant_registration_requests FROM anon;

-- 2. tenant_registration_request_activities
CREATE TABLE IF NOT EXISTS bluewave_core.tenant_registration_request_activities (
  request_id uuid NOT NULL REFERENCES bluewave_core.tenant_registration_requests(id) ON DELETE CASCADE,
  business_activity_id uuid NOT NULL REFERENCES bluewave_core.business_activities(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (request_id, business_activity_id)
);

COMMENT ON TABLE bluewave_core.tenant_registration_request_activities IS 'Join table capturing selected business activities for a workspace registration request';
COMMENT ON COLUMN bluewave_core.tenant_registration_request_activities.request_id IS 'Parent registration request UUID';
COMMENT ON COLUMN bluewave_core.tenant_registration_request_activities.business_activity_id IS 'Selected business activity UUID';
COMMENT ON COLUMN bluewave_core.tenant_registration_request_activities.created_at IS 'Row creation timestamp';

ALTER TABLE bluewave_core.tenant_registration_request_activities ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.tenant_registration_request_activities FORCE ROW LEVEL SECURITY;
REVOKE ALL ON bluewave_core.tenant_registration_request_activities FROM anon;

-- 3. tenant_registration_request_products (forward FK to 0006 bluewave_core.products handled defensively)
CREATE TABLE IF NOT EXISTS bluewave_core.tenant_registration_request_products (
  request_id uuid NOT NULL REFERENCES bluewave_core.tenant_registration_requests(id) ON DELETE CASCADE,
  product_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (request_id, product_id)
);

COMMENT ON TABLE bluewave_core.tenant_registration_request_products IS 'Join table capturing selected BlueWave products for a workspace registration request';
COMMENT ON COLUMN bluewave_core.tenant_registration_request_products.request_id IS 'Parent registration request UUID';
COMMENT ON COLUMN bluewave_core.tenant_registration_request_products.product_id IS 'Selected BlueWave product UUID';
COMMENT ON COLUMN bluewave_core.tenant_registration_request_products.created_at IS 'Row creation timestamp';

DO $$
BEGIN
  IF to_regclass('bluewave_core.products') IS NOT NULL
     AND NOT EXISTS (
       SELECT 1
       FROM pg_constraint
       WHERE conname = 'fk_reg_req_products_product_id'
         AND conrelid = 'bluewave_core.tenant_registration_request_products'::regclass
     ) THEN
    ALTER TABLE bluewave_core.tenant_registration_request_products
      ADD CONSTRAINT fk_reg_req_products_product_id
      FOREIGN KEY (product_id) REFERENCES bluewave_core.products(id) ON DELETE RESTRICT;
  END IF;
END;
$$;

ALTER TABLE bluewave_core.tenant_registration_request_products ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.tenant_registration_request_products FORCE ROW LEVEL SECURITY;
REVOKE ALL ON bluewave_core.tenant_registration_request_products FROM anon;

-- 4. tenant_registration_request_history
CREATE TABLE IF NOT EXISTS bluewave_core.tenant_registration_request_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL REFERENCES bluewave_core.tenant_registration_requests(id) ON DELETE CASCADE,
  from_status text NULL CHECK (from_status IS NULL OR from_status IN ('pending', 'under_review', 'approved', 'rejected', 'cancelled')),
  to_status text NOT NULL CHECK (to_status IN ('pending', 'under_review', 'approved', 'rejected', 'cancelled')),
  note text NULL,
  changed_by uuid NULL REFERENCES bluewave_core.platform_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE bluewave_core.tenant_registration_request_history IS 'Append-only audit trail of registration request status transitions';
COMMENT ON COLUMN bluewave_core.tenant_registration_request_history.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.tenant_registration_request_history.request_id IS 'Parent registration request UUID';
COMMENT ON COLUMN bluewave_core.tenant_registration_request_history.from_status IS 'Previous status prior to transition (NULL on initial submission)';
COMMENT ON COLUMN bluewave_core.tenant_registration_request_history.to_status IS 'New status after transition';
COMMENT ON COLUMN bluewave_core.tenant_registration_request_history.note IS 'Optional note or rejection context';
COMMENT ON COLUMN bluewave_core.tenant_registration_request_history.changed_by IS 'Platform user UUID who performed transition (NULL for public intake)';
COMMENT ON COLUMN bluewave_core.tenant_registration_request_history.created_at IS 'Transition timestamp';

DROP TRIGGER IF EXISTS trg_tenant_registration_request_history_immutable ON bluewave_core.tenant_registration_request_history;
CREATE TRIGGER trg_tenant_registration_request_history_immutable
  BEFORE UPDATE OR DELETE ON bluewave_core.tenant_registration_request_history
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.prevent_finalized_mutation('append_only');

ALTER TABLE bluewave_core.tenant_registration_request_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.tenant_registration_request_history FORCE ROW LEVEL SECURITY;
REVOKE ALL ON bluewave_core.tenant_registration_request_history FROM anon;

-- 5. tenant_registration_attachments
CREATE TABLE IF NOT EXISTS bluewave_core.tenant_registration_attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL REFERENCES bluewave_core.tenant_registration_requests(id) ON DELETE CASCADE,
  file_name text NOT NULL,
  mime_type text NOT NULL,
  byte_size bigint NOT NULL CHECK (byte_size > 0),
  storage_path text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE bluewave_core.tenant_registration_attachments IS 'Private supporting documents uploaded for workspace registration requests';
COMMENT ON COLUMN bluewave_core.tenant_registration_attachments.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.tenant_registration_attachments.request_id IS 'Parent registration request UUID';
COMMENT ON COLUMN bluewave_core.tenant_registration_attachments.file_name IS 'Original uploaded filename';
COMMENT ON COLUMN bluewave_core.tenant_registration_attachments.mime_type IS 'Validated MIME content type';
COMMENT ON COLUMN bluewave_core.tenant_registration_attachments.byte_size IS 'File size in bytes';
COMMENT ON COLUMN bluewave_core.tenant_registration_attachments.storage_path IS 'Object path inside bluewave-private-docs storage bucket';
COMMENT ON COLUMN bluewave_core.tenant_registration_attachments.created_at IS 'Row creation timestamp';
COMMENT ON COLUMN bluewave_core.tenant_registration_attachments.updated_at IS 'Row last modification timestamp';

DROP TRIGGER IF EXISTS trg_tenant_registration_attachments_updated_at ON bluewave_core.tenant_registration_attachments;
CREATE TRIGGER trg_tenant_registration_attachments_updated_at
  BEFORE UPDATE ON bluewave_core.tenant_registration_attachments
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.set_updated_at();

ALTER TABLE bluewave_core.tenant_registration_attachments ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.tenant_registration_attachments FORCE ROW LEVEL SECURITY;
REVOKE ALL ON bluewave_core.tenant_registration_attachments FROM anon;
