-- 0004_tenant_management.sql
-- Tenant directory, business activities, settings, domains, metadata, status history,
-- onboarding steps, deletion/export requests, contacts, and deployment mappings.

-- 1. business_activities
CREATE TABLE IF NOT EXISTS bluewave_core.business_activities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  description text NULL,
  display_order int NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE bluewave_core.business_activities IS 'Master catalog of tenant business activities and industry classifications';
COMMENT ON COLUMN bluewave_core.business_activities.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.business_activities.code IS 'Unique machine-readable business activity code';
COMMENT ON COLUMN bluewave_core.business_activities.name IS 'Human-readable business activity name';
COMMENT ON COLUMN bluewave_core.business_activities.description IS 'Optional description of business activity';
COMMENT ON COLUMN bluewave_core.business_activities.display_order IS 'Display ordering weight';
COMMENT ON COLUMN bluewave_core.business_activities.is_active IS 'Whether this activity is selectable';
COMMENT ON COLUMN bluewave_core.business_activities.created_at IS 'Row creation timestamp';
COMMENT ON COLUMN bluewave_core.business_activities.updated_at IS 'Row last modification timestamp';

DROP TRIGGER IF EXISTS trg_business_activities_updated_at ON bluewave_core.business_activities;
CREATE TRIGGER trg_business_activities_updated_at
  BEFORE UPDATE ON bluewave_core.business_activities
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.set_updated_at();

ALTER TABLE bluewave_core.business_activities ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.business_activities FORCE ROW LEVEL SECURITY;

-- 2. tenants
CREATE TABLE IF NOT EXISTS bluewave_core.tenants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_code text NOT NULL UNIQUE,
  slug text NOT NULL UNIQUE,
  company_name text NOT NULL,
  legal_name text NOT NULL,
  logo_url text NULL,
  email text NOT NULL,
  phone text NULL,
  country_id uuid NULL REFERENCES bluewave_core.countries(id),
  address_line1 text NULL,
  address_line2 text NULL,
  city text NULL,
  postal_code text NULL,
  tax_registration_number text NULL,
  timezone text NOT NULL DEFAULT 'UTC',
  default_currency_code char(3) NOT NULL DEFAULT 'USD' REFERENCES bluewave_core.currencies(code),
  owner_auth_user_id uuid NULL,
  owner_name text NULL,
  owner_email text NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'onboarding', 'trial', 'active', 'past_due', 'suspended', 'cancelled', 'archived')),
  is_public_reference boolean NOT NULL DEFAULT false,
  public_reference_approved_at timestamptz NULL,
  public_reference_approved_by uuid NULL REFERENCES bluewave_core.platform_users(id) ON DELETE SET NULL,
  public_reference_opted_out boolean NOT NULL DEFAULT false,
  public_website_url text NULL,
  registered_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE bluewave_core.tenants IS 'Master tenant organizations provisioned and governed by BlueWave Tech';
COMMENT ON COLUMN bluewave_core.tenants.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.tenants.tenant_code IS 'Unique human-readable tenant identifier (e.g., BW-T-0001)';
COMMENT ON COLUMN bluewave_core.tenants.slug IS 'URL-safe unique tenant slug';
COMMENT ON COLUMN bluewave_core.tenants.company_name IS 'Display company or brand name';
COMMENT ON COLUMN bluewave_core.tenants.legal_name IS 'Registered legal entity name';
COMMENT ON COLUMN bluewave_core.tenants.logo_url IS 'Optional public brand logo URL';
COMMENT ON COLUMN bluewave_core.tenants.email IS 'Primary tenant contact email';
COMMENT ON COLUMN bluewave_core.tenants.phone IS 'Primary tenant contact phone';
COMMENT ON COLUMN bluewave_core.tenants.country_id IS 'Country reference UUID';
COMMENT ON COLUMN bluewave_core.tenants.address_line1 IS 'Street address line 1';
COMMENT ON COLUMN bluewave_core.tenants.address_line2 IS 'Street address line 2';
COMMENT ON COLUMN bluewave_core.tenants.city IS 'City name';
COMMENT ON COLUMN bluewave_core.tenants.postal_code IS 'Postal or ZIP code';
COMMENT ON COLUMN bluewave_core.tenants.tax_registration_number IS 'VAT or tax registration identifier';
COMMENT ON COLUMN bluewave_core.tenants.timezone IS 'Tenant default IANA timezone';
COMMENT ON COLUMN bluewave_core.tenants.default_currency_code IS 'Tenant default ISO 4217 currency code';
COMMENT ON COLUMN bluewave_core.tenants.owner_auth_user_id IS 'Optional Supabase Auth user UUID of tenant primary owner';
COMMENT ON COLUMN bluewave_core.tenants.owner_name IS 'Primary owner full name';
COMMENT ON COLUMN bluewave_core.tenants.owner_email IS 'Primary owner email address';
COMMENT ON COLUMN bluewave_core.tenants.status IS 'Tenant lifecycle status';
COMMENT ON COLUMN bluewave_core.tenants.is_public_reference IS 'Whether tenant is flagged for public website showcase';
COMMENT ON COLUMN bluewave_core.tenants.public_reference_approved_at IS 'Timestamp when public customer reference was approved';
COMMENT ON COLUMN bluewave_core.tenants.public_reference_approved_by IS 'Platform user UUID who approved public customer reference';
COMMENT ON COLUMN bluewave_core.tenants.public_reference_opted_out IS 'Explicit tenant opt-out override blocking public website display';
COMMENT ON COLUMN bluewave_core.tenants.public_website_url IS 'Optional public website URL shown in customer showcase';
COMMENT ON COLUMN bluewave_core.tenants.registered_at IS 'Timestamp when tenant registered';
COMMENT ON COLUMN bluewave_core.tenants.deleted_at IS 'Soft deletion timestamp';
COMMENT ON COLUMN bluewave_core.tenants.created_at IS 'Row creation timestamp';
COMMENT ON COLUMN bluewave_core.tenants.updated_at IS 'Row last modification timestamp';

DROP TRIGGER IF EXISTS trg_tenants_updated_at ON bluewave_core.tenants;
CREATE TRIGGER trg_tenants_updated_at
  BEFORE UPDATE ON bluewave_core.tenants
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.set_updated_at();

ALTER TABLE bluewave_core.tenants ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.tenants FORCE ROW LEVEL SECURITY;

-- 3. tenant_settings
CREATE TABLE IF NOT EXISTS bluewave_core.tenant_settings (
  tenant_id uuid PRIMARY KEY REFERENCES bluewave_core.tenants(id) ON DELETE CASCADE,
  locale text NOT NULL DEFAULT 'en',
  invoice_email text NULL,
  auto_renew_enabled boolean NOT NULL DEFAULT true,
  overage_policy_override text NULL CHECK (overage_policy_override IS NULL OR overage_policy_override IN ('bill_overage', 'block', 'notify_only')),
  allow_marketing_showcase boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE bluewave_core.tenant_settings IS 'Per-tenant billing, localization, and overage policy configuration';
COMMENT ON COLUMN bluewave_core.tenant_settings.tenant_id IS 'Parent tenant UUID (primary key)';
COMMENT ON COLUMN bluewave_core.tenant_settings.locale IS 'Tenant preferred locale code';
COMMENT ON COLUMN bluewave_core.tenant_settings.invoice_email IS 'Dedicated billing/invoice recipient email';
COMMENT ON COLUMN bluewave_core.tenant_settings.auto_renew_enabled IS 'Whether tenant subscriptions auto-renew by default';
COMMENT ON COLUMN bluewave_core.tenant_settings.overage_policy_override IS 'Optional per-tenant override for usage overage handling';
COMMENT ON COLUMN bluewave_core.tenant_settings.allow_marketing_showcase IS 'Whether tenant consented to marketing showcase';
COMMENT ON COLUMN bluewave_core.tenant_settings.created_at IS 'Row creation timestamp';
COMMENT ON COLUMN bluewave_core.tenant_settings.updated_at IS 'Row last modification timestamp';

DROP TRIGGER IF EXISTS trg_tenant_settings_updated_at ON bluewave_core.tenant_settings;
CREATE TRIGGER trg_tenant_settings_updated_at
  BEFORE UPDATE ON bluewave_core.tenant_settings
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.set_updated_at();

ALTER TABLE bluewave_core.tenant_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.tenant_settings FORCE ROW LEVEL SECURITY;

-- 4. tenant_domains
CREATE TABLE IF NOT EXISTS bluewave_core.tenant_domains (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES bluewave_core.tenants(id) ON DELETE CASCADE,
  domain text NOT NULL UNIQUE,
  is_primary boolean NOT NULL DEFAULT false,
  verification_status text NOT NULL DEFAULT 'pending' CHECK (verification_status IN ('pending', 'verified', 'failed')),
  verified_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE bluewave_core.tenant_domains IS 'Custom and workspace subdomains associated with tenants';
COMMENT ON COLUMN bluewave_core.tenant_domains.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.tenant_domains.tenant_id IS 'Parent tenant UUID';
COMMENT ON COLUMN bluewave_core.tenant_domains.domain IS 'Fully qualified domain or subdomain name';
COMMENT ON COLUMN bluewave_core.tenant_domains.is_primary IS 'Whether this is the tenant primary domain';
COMMENT ON COLUMN bluewave_core.tenant_domains.verification_status IS 'DNS/ownership verification state';
COMMENT ON COLUMN bluewave_core.tenant_domains.verified_at IS 'Timestamp when domain ownership was verified';
COMMENT ON COLUMN bluewave_core.tenant_domains.created_at IS 'Row creation timestamp';
COMMENT ON COLUMN bluewave_core.tenant_domains.updated_at IS 'Row last modification timestamp';

DROP TRIGGER IF EXISTS trg_tenant_domains_updated_at ON bluewave_core.tenant_domains;
CREATE TRIGGER trg_tenant_domains_updated_at
  BEFORE UPDATE ON bluewave_core.tenant_domains
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.set_updated_at();

ALTER TABLE bluewave_core.tenant_domains ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.tenant_domains FORCE ROW LEVEL SECURITY;

-- 5. tenant_metadata
CREATE TABLE IF NOT EXISTS bluewave_core.tenant_metadata (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES bluewave_core.tenants(id) ON DELETE CASCADE,
  meta_key text NOT NULL,
  meta_value jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, meta_key)
);

COMMENT ON TABLE bluewave_core.tenant_metadata IS 'Extensible key-value JSONB metadata attached to tenants';
COMMENT ON COLUMN bluewave_core.tenant_metadata.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.tenant_metadata.tenant_id IS 'Parent tenant UUID';
COMMENT ON COLUMN bluewave_core.tenant_metadata.meta_key IS 'Unique metadata key per tenant';
COMMENT ON COLUMN bluewave_core.tenant_metadata.meta_value IS 'Structured JSONB metadata payload';
COMMENT ON COLUMN bluewave_core.tenant_metadata.created_at IS 'Row creation timestamp';
COMMENT ON COLUMN bluewave_core.tenant_metadata.updated_at IS 'Row last modification timestamp';

DROP TRIGGER IF EXISTS trg_tenant_metadata_updated_at ON bluewave_core.tenant_metadata;
CREATE TRIGGER trg_tenant_metadata_updated_at
  BEFORE UPDATE ON bluewave_core.tenant_metadata
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.set_updated_at();

ALTER TABLE bluewave_core.tenant_metadata ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.tenant_metadata FORCE ROW LEVEL SECURITY;

-- 6. tenant_status_history
CREATE TABLE IF NOT EXISTS bluewave_core.tenant_status_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES bluewave_core.tenants(id) ON DELETE CASCADE,
  from_status text NULL,
  to_status text NOT NULL CHECK (to_status IN ('pending', 'onboarding', 'trial', 'active', 'past_due', 'suspended', 'cancelled', 'archived')),
  reason text NULL,
  changed_by uuid NULL REFERENCES bluewave_core.platform_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE bluewave_core.tenant_status_history IS 'Append-only audit trail of tenant lifecycle status transitions';
COMMENT ON COLUMN bluewave_core.tenant_status_history.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.tenant_status_history.tenant_id IS 'Parent tenant UUID';
COMMENT ON COLUMN bluewave_core.tenant_status_history.from_status IS 'Previous tenant status before transition';
COMMENT ON COLUMN bluewave_core.tenant_status_history.to_status IS 'New tenant status after transition';
COMMENT ON COLUMN bluewave_core.tenant_status_history.reason IS 'Optional reason for status transition';
COMMENT ON COLUMN bluewave_core.tenant_status_history.changed_by IS 'Platform user UUID who initiated status transition';
COMMENT ON COLUMN bluewave_core.tenant_status_history.created_at IS 'Event timestamp';

DROP TRIGGER IF EXISTS trg_tenant_status_history_immutable ON bluewave_core.tenant_status_history;
CREATE TRIGGER trg_tenant_status_history_immutable
  BEFORE UPDATE OR DELETE ON bluewave_core.tenant_status_history
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.prevent_finalized_mutation('append_only');

ALTER TABLE bluewave_core.tenant_status_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.tenant_status_history FORCE ROW LEVEL SECURITY;

-- 7. tenant_onboarding_steps
CREATE TABLE IF NOT EXISTS bluewave_core.tenant_onboarding_steps (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES bluewave_core.tenants(id) ON DELETE CASCADE,
  step_code text NOT NULL,
  title text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'in_progress', 'completed', 'skipped')),
  step_order int NOT NULL DEFAULT 0,
  completed_at timestamptz NULL,
  completed_by uuid NULL REFERENCES bluewave_core.platform_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, step_code)
);

COMMENT ON TABLE bluewave_core.tenant_onboarding_steps IS 'Structured onboarding checklist milestones tracked per tenant';
COMMENT ON COLUMN bluewave_core.tenant_onboarding_steps.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.tenant_onboarding_steps.tenant_id IS 'Parent tenant UUID';
COMMENT ON COLUMN bluewave_core.tenant_onboarding_steps.step_code IS 'Unique onboarding step code within tenant';
COMMENT ON COLUMN bluewave_core.tenant_onboarding_steps.title IS 'Human-readable onboarding step title';
COMMENT ON COLUMN bluewave_core.tenant_onboarding_steps.status IS 'Onboarding step progress state';
COMMENT ON COLUMN bluewave_core.tenant_onboarding_steps.step_order IS 'Display ordering weight';
COMMENT ON COLUMN bluewave_core.tenant_onboarding_steps.completed_at IS 'Timestamp when step was completed';
COMMENT ON COLUMN bluewave_core.tenant_onboarding_steps.completed_by IS 'Platform user UUID who marked step complete';
COMMENT ON COLUMN bluewave_core.tenant_onboarding_steps.created_at IS 'Row creation timestamp';
COMMENT ON COLUMN bluewave_core.tenant_onboarding_steps.updated_at IS 'Row last modification timestamp';

DROP TRIGGER IF EXISTS trg_tenant_onboarding_steps_updated_at ON bluewave_core.tenant_onboarding_steps;
CREATE TRIGGER trg_tenant_onboarding_steps_updated_at
  BEFORE UPDATE ON bluewave_core.tenant_onboarding_steps
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.set_updated_at();

ALTER TABLE bluewave_core.tenant_onboarding_steps ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.tenant_onboarding_steps FORCE ROW LEVEL SECURITY;

-- 8. tenant_deletion_requests
CREATE TABLE IF NOT EXISTS bluewave_core.tenant_deletion_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES bluewave_core.tenants(id) ON DELETE RESTRICT,
  requested_by uuid NULL REFERENCES bluewave_core.platform_users(id) ON DELETE SET NULL,
  reason text NOT NULL CHECK (length(trim(reason)) > 0),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'executed', 'cancelled')),
  scheduled_for timestamptz NULL,
  reviewed_by uuid NULL REFERENCES bluewave_core.platform_users(id) ON DELETE SET NULL,
  reviewed_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE bluewave_core.tenant_deletion_requests IS 'Governed tenant offboarding and deletion approval workflow';
COMMENT ON COLUMN bluewave_core.tenant_deletion_requests.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.tenant_deletion_requests.tenant_id IS 'Target tenant UUID';
COMMENT ON COLUMN bluewave_core.tenant_deletion_requests.requested_by IS 'Platform user UUID requesting deletion';
COMMENT ON COLUMN bluewave_core.tenant_deletion_requests.reason IS 'Mandatory justification for deletion request';
COMMENT ON COLUMN bluewave_core.tenant_deletion_requests.status IS 'Deletion request approval status';
COMMENT ON COLUMN bluewave_core.tenant_deletion_requests.scheduled_for IS 'Scheduled execution timestamp';
COMMENT ON COLUMN bluewave_core.tenant_deletion_requests.reviewed_by IS 'Platform user UUID who approved or rejected request';
COMMENT ON COLUMN bluewave_core.tenant_deletion_requests.reviewed_at IS 'Timestamp when deletion request was reviewed';
COMMENT ON COLUMN bluewave_core.tenant_deletion_requests.created_at IS 'Row creation timestamp';
COMMENT ON COLUMN bluewave_core.tenant_deletion_requests.updated_at IS 'Row last modification timestamp';

DROP TRIGGER IF EXISTS trg_tenant_deletion_requests_updated_at ON bluewave_core.tenant_deletion_requests;
CREATE TRIGGER trg_tenant_deletion_requests_updated_at
  BEFORE UPDATE ON bluewave_core.tenant_deletion_requests
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.set_updated_at();

ALTER TABLE bluewave_core.tenant_deletion_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.tenant_deletion_requests FORCE ROW LEVEL SECURITY;

-- 9. tenant_data_exports
CREATE TABLE IF NOT EXISTS bluewave_core.tenant_data_exports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES bluewave_core.tenants(id) ON DELETE RESTRICT,
  requested_by uuid NULL REFERENCES bluewave_core.platform_users(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'processing', 'completed', 'failed', 'expired')),
  storage_path text NULL,
  expires_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE bluewave_core.tenant_data_exports IS 'Tracked tenant compliance data export jobs and archive references';
COMMENT ON COLUMN bluewave_core.tenant_data_exports.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.tenant_data_exports.tenant_id IS 'Target tenant UUID';
COMMENT ON COLUMN bluewave_core.tenant_data_exports.requested_by IS 'Platform user UUID requesting export';
COMMENT ON COLUMN bluewave_core.tenant_data_exports.status IS 'Export job execution status';
COMMENT ON COLUMN bluewave_core.tenant_data_exports.storage_path IS 'Private storage bucket object path for generated export';
COMMENT ON COLUMN bluewave_core.tenant_data_exports.expires_at IS 'Expiration timestamp for export download';
COMMENT ON COLUMN bluewave_core.tenant_data_exports.created_at IS 'Row creation timestamp';
COMMENT ON COLUMN bluewave_core.tenant_data_exports.updated_at IS 'Row last modification timestamp';

DROP TRIGGER IF EXISTS trg_tenant_data_exports_updated_at ON bluewave_core.tenant_data_exports;
CREATE TRIGGER trg_tenant_data_exports_updated_at
  BEFORE UPDATE ON bluewave_core.tenant_data_exports
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.set_updated_at();

ALTER TABLE bluewave_core.tenant_data_exports ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.tenant_data_exports FORCE ROW LEVEL SECURITY;

-- 10. tenant_contacts
CREATE TABLE IF NOT EXISTS bluewave_core.tenant_contacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES bluewave_core.tenants(id) ON DELETE CASCADE,
  full_name text NOT NULL,
  email text NOT NULL,
  phone text NULL,
  role_title text NULL,
  is_primary_owner boolean NOT NULL DEFAULT false,
  is_billing_contact boolean NOT NULL DEFAULT false,
  is_technical_contact boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE bluewave_core.tenant_contacts IS 'Owner, billing, and technical contacts for a tenant organization';
COMMENT ON COLUMN bluewave_core.tenant_contacts.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.tenant_contacts.tenant_id IS 'Parent tenant UUID';
COMMENT ON COLUMN bluewave_core.tenant_contacts.full_name IS 'Contact full name';
COMMENT ON COLUMN bluewave_core.tenant_contacts.email IS 'Contact email address';
COMMENT ON COLUMN bluewave_core.tenant_contacts.phone IS 'Contact telephone number';
COMMENT ON COLUMN bluewave_core.tenant_contacts.role_title IS 'Job title or organizational role';
COMMENT ON COLUMN bluewave_core.tenant_contacts.is_primary_owner IS 'Whether contact is primary workspace owner';
COMMENT ON COLUMN bluewave_core.tenant_contacts.is_billing_contact IS 'Whether contact receives billing notices';
COMMENT ON COLUMN bluewave_core.tenant_contacts.is_technical_contact IS 'Whether contact is technical/operations point of contact';
COMMENT ON COLUMN bluewave_core.tenant_contacts.created_at IS 'Row creation timestamp';
COMMENT ON COLUMN bluewave_core.tenant_contacts.updated_at IS 'Row last modification timestamp';

DROP TRIGGER IF EXISTS trg_tenant_contacts_updated_at ON bluewave_core.tenant_contacts;
CREATE TRIGGER trg_tenant_contacts_updated_at
  BEFORE UPDATE ON bluewave_core.tenant_contacts
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.set_updated_at();

ALTER TABLE bluewave_core.tenant_contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.tenant_contacts FORCE ROW LEVEL SECURITY;

-- 11. tenant_business_activities
CREATE TABLE IF NOT EXISTS bluewave_core.tenant_business_activities (
  tenant_id uuid NOT NULL REFERENCES bluewave_core.tenants(id) ON DELETE CASCADE,
  business_activity_id uuid NOT NULL REFERENCES bluewave_core.business_activities(id) ON DELETE RESTRICT,
  is_primary boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, business_activity_id)
);

COMMENT ON TABLE bluewave_core.tenant_business_activities IS 'Many-to-many mapping between tenants and business activities';
COMMENT ON COLUMN bluewave_core.tenant_business_activities.tenant_id IS 'Tenant UUID';
COMMENT ON COLUMN bluewave_core.tenant_business_activities.business_activity_id IS 'Business activity UUID';
COMMENT ON COLUMN bluewave_core.tenant_business_activities.is_primary IS 'Whether this is the tenant primary business activity';
COMMENT ON COLUMN bluewave_core.tenant_business_activities.created_at IS 'Row creation timestamp';
COMMENT ON COLUMN bluewave_core.tenant_business_activities.updated_at IS 'Row last modification timestamp';

DROP TRIGGER IF EXISTS trg_tenant_business_activities_updated_at ON bluewave_core.tenant_business_activities;
CREATE TRIGGER trg_tenant_business_activities_updated_at
  BEFORE UPDATE ON bluewave_core.tenant_business_activities
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.set_updated_at();

ALTER TABLE bluewave_core.tenant_business_activities ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.tenant_business_activities FORCE ROW LEVEL SECURITY;

-- 12. tenant_deployments
CREATE TABLE IF NOT EXISTS bluewave_core.tenant_deployments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL UNIQUE REFERENCES bluewave_core.tenants(id) ON DELETE CASCADE,
  deployment_mode text NOT NULL DEFAULT 'manual_pending' CHECK (deployment_mode IN ('manual_pending', 'shared_schema', 'dedicated_db')),
  external_company_id bigint NULL,
  database_ref text NULL,
  provision_status text NOT NULL DEFAULT 'pending' CHECK (provision_status IN ('pending', 'provisioning', 'active', 'failed', 'suspended')),
  provisioned_at timestamptz NULL,
  last_error text NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE bluewave_core.tenant_deployments IS 'Deployment topology and operational workspace linking metadata per tenant';
COMMENT ON COLUMN bluewave_core.tenant_deployments.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.tenant_deployments.tenant_id IS 'Unique tenant UUID';
COMMENT ON COLUMN bluewave_core.tenant_deployments.deployment_mode IS 'Workspace provisioning mode (manual_pending, shared_schema, dedicated_db)';
COMMENT ON COLUMN bluewave_core.tenant_deployments.external_company_id IS 'Optional linked operational company identifier in shared_schema';
COMMENT ON COLUMN bluewave_core.tenant_deployments.database_ref IS 'Optional dedicated database connection or cluster reference';
COMMENT ON COLUMN bluewave_core.tenant_deployments.provision_status IS 'Workspace provisioning lifecycle state';
COMMENT ON COLUMN bluewave_core.tenant_deployments.provisioned_at IS 'Timestamp when workspace provisioning completed';
COMMENT ON COLUMN bluewave_core.tenant_deployments.last_error IS 'Last provisioning error detail if failed';
COMMENT ON COLUMN bluewave_core.tenant_deployments.created_at IS 'Row creation timestamp';
COMMENT ON COLUMN bluewave_core.tenant_deployments.updated_at IS 'Row last modification timestamp';

DROP TRIGGER IF EXISTS trg_tenant_deployments_updated_at ON bluewave_core.tenant_deployments;
CREATE TRIGGER trg_tenant_deployments_updated_at
  BEFORE UPDATE ON bluewave_core.tenant_deployments
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.set_updated_at();

ALTER TABLE bluewave_core.tenant_deployments ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.tenant_deployments FORCE ROW LEVEL SECURITY;
