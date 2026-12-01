-- 0020_indexes_functions_rls_and_grants.sql
-- Strictly idempotent indexes, RBAC security functions, FORCE ROW LEVEL SECURITY policies,
-- storage policies, role grants, and PostgREST bluewave_core exposure.

-- =============================================================================
-- 1. INDEXES
-- =============================================================================
CREATE INDEX IF NOT EXISTS idx_currency_rates_lookup
  ON bluewave_core.currency_rates (base_currency_code, target_currency_code, effective_from DESC);

CREATE INDEX IF NOT EXISTS idx_platform_screens_module
  ON bluewave_core.platform_screens (module_id, display_order);

CREATE INDEX IF NOT EXISTS idx_platform_users_active
  ON bluewave_core.platform_users (auth_user_id)
  WHERE is_active = true AND status = 'active';

CREATE INDEX IF NOT EXISTS idx_platform_user_roles_user
  ON bluewave_core.platform_user_roles (platform_user_id, role_id);

CREATE INDEX IF NOT EXISTS idx_platform_user_perm_overrides_user
  ON bluewave_core.platform_user_permission_overrides (platform_user_id, permission_id);

CREATE INDEX IF NOT EXISTS idx_platform_audit_logs_created_at
  ON bluewave_core.platform_audit_logs (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_platform_audit_logs_module_action
  ON bluewave_core.platform_audit_logs (module_code, action, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_platform_audit_logs_actor
  ON bluewave_core.platform_audit_logs (actor_platform_user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_platform_audit_logs_entity
  ON bluewave_core.platform_audit_logs (entity_type, entity_id);

CREATE INDEX IF NOT EXISTS idx_platform_audit_logs_correlation
  ON bluewave_core.platform_audit_logs (correlation_id)
  WHERE correlation_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_public_services_visible_order
  ON bluewave_core.public_services (is_public_visible, display_order);

CREATE INDEX IF NOT EXISTS idx_background_job_runs_job_started
  ON bluewave_core.background_job_runs (job_id, started_at DESC);

-- Phase 3 (M2-P3) indexes: tenants, products, features, plans
CREATE INDEX IF NOT EXISTS idx_tenants_status_deleted
  ON bluewave_core.tenants (status, deleted_at);

CREATE INDEX IF NOT EXISTS idx_tenants_public_ref
  ON bluewave_core.tenants (company_name)
  WHERE is_public_reference = true
    AND public_reference_approved_at IS NOT NULL
    AND public_reference_opted_out = false
    AND deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_tenant_domains_tenant
  ON bluewave_core.tenant_domains (tenant_id, is_primary DESC);

CREATE INDEX IF NOT EXISTS idx_tenant_contacts_tenant
  ON bluewave_core.tenant_contacts (tenant_id);

CREATE INDEX IF NOT EXISTS idx_tenant_onboarding_steps_tenant
  ON bluewave_core.tenant_onboarding_steps (tenant_id, step_order);

CREATE INDEX IF NOT EXISTS idx_tenant_status_history_tenant
  ON bluewave_core.tenant_status_history (tenant_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_tenant_business_activities_activity
  ON bluewave_core.tenant_business_activities (business_activity_id);

CREATE INDEX IF NOT EXISTS idx_products_public
  ON bluewave_core.products (display_order, name)
  WHERE is_public_visible = true AND deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_product_modules_product
  ON bluewave_core.product_modules (product_id, display_order);

CREATE INDEX IF NOT EXISTS idx_product_features_product
  ON bluewave_core.product_features (product_id, display_order);

CREATE INDEX IF NOT EXISTS idx_product_media_product
  ON bluewave_core.product_media (product_id, display_order);

CREATE INDEX IF NOT EXISTS idx_product_screenshots_product
  ON bluewave_core.product_screenshots (product_id, display_order);

CREATE UNIQUE INDEX IF NOT EXISTS idx_product_versions_current
  ON bluewave_core.product_versions (product_id)
  WHERE is_current = true;

CREATE INDEX IF NOT EXISTS idx_tenant_products_tenant
  ON bluewave_core.tenant_products (tenant_id, product_id);

CREATE INDEX IF NOT EXISTS idx_features_product_active
  ON bluewave_core.features (product_id, is_active);

CREATE INDEX IF NOT EXISTS idx_plans_public
  ON bluewave_core.plans (display_order, name)
  WHERE is_public = true AND deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_plan_versions_active
  ON bluewave_core.plan_versions (plan_id, effective_from DESC)
  WHERE is_active = true;

CREATE INDEX IF NOT EXISTS idx_plan_prices_version
  ON bluewave_core.plan_prices (plan_version_id, billing_interval_code, currency_code);

CREATE INDEX IF NOT EXISTS idx_plan_features_version
  ON bluewave_core.plan_features (plan_version_id, feature_id);

CREATE INDEX IF NOT EXISTS idx_plan_limits_version
  ON bluewave_core.plan_limits (plan_version_id, feature_id);

CREATE INDEX IF NOT EXISTS idx_plan_addons_public
  ON bluewave_core.plan_addons (plan_id, is_public, is_active);

CREATE INDEX IF NOT EXISTS idx_reg_requests_status_created
  ON bluewave_core.tenant_registration_requests (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_reg_requests_email
  ON bluewave_core.tenant_registration_requests (email);

CREATE INDEX IF NOT EXISTS idx_reg_requests_email_lower
  ON bluewave_core.tenant_registration_requests (lower(email));

CREATE INDEX IF NOT EXISTS idx_reg_req_history_request
  ON bluewave_core.tenant_registration_request_history (request_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_reg_attachments_request
  ON bluewave_core.tenant_registration_attachments (request_id);

CREATE INDEX IF NOT EXISTS idx_public_inquiries_status_created
  ON bluewave_core.public_inquiries (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_public_inquiries_type_created
  ON bluewave_core.public_inquiries (inquiry_type, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_public_inquiries_email
  ON bluewave_core.public_inquiries (lower(email));

CREATE INDEX IF NOT EXISTS idx_inquiry_history_inquiry
  ON bluewave_core.inquiry_history (inquiry_id, created_at DESC);

-- Deferred cross-migration FK: tenant_registration_requests.desired_plan_id -> plans(id)
DO $$
BEGIN
  IF to_regclass('bluewave_core.tenant_registration_requests') IS NOT NULL
     AND to_regclass('bluewave_core.plans') IS NOT NULL
     AND NOT EXISTS (
       SELECT 1
       FROM pg_constraint
       WHERE conname = 'fk_reg_requests_desired_plan_id'
         AND conrelid = 'bluewave_core.tenant_registration_requests'::regclass
     ) THEN
    ALTER TABLE bluewave_core.tenant_registration_requests
      ADD CONSTRAINT fk_reg_requests_desired_plan_id
      FOREIGN KEY (desired_plan_id) REFERENCES bluewave_core.plans(id) ON DELETE SET NULL;
  END IF;
END;
$$;

-- =============================================================================
-- 2. RBAC SECURITY FUNCTIONS
-- =============================================================================
CREATE OR REPLACE FUNCTION bluewave_core.current_platform_user_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = bluewave_core, public, extensions
AS $$
  SELECT pu.id
  FROM bluewave_core.platform_users pu
  WHERE pu.auth_user_id = auth.uid()
    AND pu.is_active = true
    AND pu.status = 'active'
  LIMIT 1;
$$;
COMMENT ON FUNCTION bluewave_core.current_platform_user_id() IS 'Returns active platform_users.id for current authenticated Supabase Auth user, or NULL';

CREATE OR REPLACE FUNCTION bluewave_core.is_active_platform_user()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = bluewave_core, public, extensions
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM bluewave_core.platform_users pu
    JOIN bluewave_core.platform_user_roles pur
      ON pur.platform_user_id = pu.id
    JOIN bluewave_core.platform_roles pr
      ON pr.id = pur.role_id
    WHERE pu.auth_user_id = auth.uid()
      AND pu.is_active = true
      AND pu.status = 'active'
      AND pr.is_active = true
  );
$$;
COMMENT ON FUNCTION bluewave_core.is_active_platform_user() IS 'Returns true only when auth.uid() maps to an active platform_users record with >=1 active role';

CREATE OR REPLACE FUNCTION bluewave_core.has_platform_permission(p_permission_code text)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = bluewave_core, public, extensions
AS $$
DECLARE
  v_platform_user_id uuid;
  v_override_effect text;
BEGIN
  IF p_permission_code IS NULL OR length(trim(p_permission_code)) = 0 THEN
    RETURN false;
  END IF;

  SELECT pu.id
  INTO v_platform_user_id
  FROM bluewave_core.platform_users pu
  WHERE pu.auth_user_id = auth.uid()
    AND pu.is_active = true
    AND pu.status = 'active'
    AND EXISTS (
      SELECT 1
      FROM bluewave_core.platform_user_roles pur
      JOIN bluewave_core.platform_roles pr ON pr.id = pur.role_id
      WHERE pur.platform_user_id = pu.id
        AND pr.is_active = true
    )
  LIMIT 1;

  IF v_platform_user_id IS NULL THEN
    RETURN false;
  END IF;

  -- Per-user explicit active override takes precedence (deny > allow)
  SELECT ov.effect
  INTO v_override_effect
  FROM bluewave_core.platform_user_permission_overrides ov
  JOIN bluewave_core.platform_permissions pp ON pp.id = ov.permission_id
  WHERE ov.platform_user_id = v_platform_user_id
    AND pp.code = p_permission_code
    AND (ov.expires_at IS NULL OR ov.expires_at > now())
  LIMIT 1;

  IF v_override_effect = 'deny' THEN
    RETURN false;
  ELSIF v_override_effect = 'allow' THEN
    RETURN true;
  END IF;

  RETURN EXISTS (
    SELECT 1
    FROM bluewave_core.platform_user_roles pur
    JOIN bluewave_core.platform_roles pr ON pr.id = pur.role_id
    JOIN bluewave_core.platform_role_permissions prp ON prp.role_id = pr.id
    JOIN bluewave_core.platform_permissions pp ON pp.id = prp.permission_id
    WHERE pur.platform_user_id = v_platform_user_id
      AND pr.is_active = true
      AND pp.code = p_permission_code
  );
END;
$$;
COMMENT ON FUNCTION bluewave_core.has_platform_permission(text) IS 'Evaluates active platform_users + active roles + non-expired overrides for a <module>.<action> permission';

REVOKE ALL ON FUNCTION bluewave_core.current_platform_user_id() FROM PUBLIC;
REVOKE ALL ON FUNCTION bluewave_core.is_active_platform_user() FROM PUBLIC;
REVOKE ALL ON FUNCTION bluewave_core.has_platform_permission(text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION bluewave_core.current_platform_user_id() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION bluewave_core.is_active_platform_user() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION bluewave_core.has_platform_permission(text) TO authenticated, service_role;

-- =============================================================================
-- 3. FORCE ROW LEVEL SECURITY & POLICIES (ALL 17 PHASE-2 TABLES)
-- =============================================================================
ALTER TABLE bluewave_core.platform_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.platform_settings FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS platform_settings_select ON bluewave_core.platform_settings;
DROP POLICY IF EXISTS platform_settings_write ON bluewave_core.platform_settings;
CREATE POLICY platform_settings_select ON bluewave_core.platform_settings
  FOR SELECT TO authenticated
  USING (bluewave_core.has_platform_permission('settings.view'));
CREATE POLICY platform_settings_write ON bluewave_core.platform_settings
  FOR ALL TO authenticated
  USING (bluewave_core.has_platform_permission('settings.update'))
  WITH CHECK (bluewave_core.has_platform_permission('settings.update'));

ALTER TABLE bluewave_core.currencies ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.currencies FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS currencies_select ON bluewave_core.currencies;
DROP POLICY IF EXISTS currencies_write ON bluewave_core.currencies;
CREATE POLICY currencies_select ON bluewave_core.currencies
  FOR SELECT TO authenticated
  USING (bluewave_core.is_active_platform_user());
CREATE POLICY currencies_write ON bluewave_core.currencies
  FOR ALL TO authenticated
  USING (bluewave_core.has_platform_permission('settings.update'))
  WITH CHECK (bluewave_core.has_platform_permission('settings.update'));

ALTER TABLE bluewave_core.countries ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.countries FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS countries_select ON bluewave_core.countries;
DROP POLICY IF EXISTS countries_write ON bluewave_core.countries;
CREATE POLICY countries_select ON bluewave_core.countries
  FOR SELECT TO authenticated
  USING (bluewave_core.is_active_platform_user());
CREATE POLICY countries_write ON bluewave_core.countries
  FOR ALL TO authenticated
  USING (bluewave_core.has_platform_permission('settings.update'))
  WITH CHECK (bluewave_core.has_platform_permission('settings.update'));

ALTER TABLE bluewave_core.currency_rates ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.currency_rates FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS currency_rates_select ON bluewave_core.currency_rates;
DROP POLICY IF EXISTS currency_rates_write ON bluewave_core.currency_rates;
CREATE POLICY currency_rates_select ON bluewave_core.currency_rates
  FOR SELECT TO authenticated
  USING (bluewave_core.is_active_platform_user());
CREATE POLICY currency_rates_write ON bluewave_core.currency_rates
  FOR ALL TO authenticated
  USING (bluewave_core.has_platform_permission('settings.update'))
  WITH CHECK (bluewave_core.has_platform_permission('settings.update'));

ALTER TABLE bluewave_core.platform_modules ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.platform_modules FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS platform_modules_select ON bluewave_core.platform_modules;
DROP POLICY IF EXISTS platform_modules_write ON bluewave_core.platform_modules;
CREATE POLICY platform_modules_select ON bluewave_core.platform_modules
  FOR SELECT TO authenticated
  USING (bluewave_core.is_active_platform_user());
CREATE POLICY platform_modules_write ON bluewave_core.platform_modules
  FOR ALL TO authenticated
  USING (bluewave_core.has_platform_permission('roles.manage'))
  WITH CHECK (bluewave_core.has_platform_permission('roles.manage'));

ALTER TABLE bluewave_core.platform_screens ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.platform_screens FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS platform_screens_select ON bluewave_core.platform_screens;
DROP POLICY IF EXISTS platform_screens_write ON bluewave_core.platform_screens;
CREATE POLICY platform_screens_select ON bluewave_core.platform_screens
  FOR SELECT TO authenticated
  USING (bluewave_core.is_active_platform_user());
CREATE POLICY platform_screens_write ON bluewave_core.platform_screens
  FOR ALL TO authenticated
  USING (bluewave_core.has_platform_permission('roles.manage'))
  WITH CHECK (bluewave_core.has_platform_permission('roles.manage'));

ALTER TABLE bluewave_core.platform_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.platform_roles FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS platform_roles_select ON bluewave_core.platform_roles;
DROP POLICY IF EXISTS platform_roles_write ON bluewave_core.platform_roles;
CREATE POLICY platform_roles_select ON bluewave_core.platform_roles
  FOR SELECT TO authenticated
  USING (bluewave_core.is_active_platform_user());
CREATE POLICY platform_roles_write ON bluewave_core.platform_roles
  FOR ALL TO authenticated
  USING (bluewave_core.has_platform_permission('roles.manage'))
  WITH CHECK (bluewave_core.has_platform_permission('roles.manage'));

ALTER TABLE bluewave_core.platform_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.platform_permissions FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS platform_permissions_select ON bluewave_core.platform_permissions;
DROP POLICY IF EXISTS platform_permissions_write ON bluewave_core.platform_permissions;
CREATE POLICY platform_permissions_select ON bluewave_core.platform_permissions
  FOR SELECT TO authenticated
  USING (bluewave_core.is_active_platform_user());
CREATE POLICY platform_permissions_write ON bluewave_core.platform_permissions
  FOR ALL TO authenticated
  USING (bluewave_core.has_platform_permission('roles.manage'))
  WITH CHECK (bluewave_core.has_platform_permission('roles.manage'));

ALTER TABLE bluewave_core.platform_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.platform_users FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS platform_users_select ON bluewave_core.platform_users;
DROP POLICY IF EXISTS platform_users_write ON bluewave_core.platform_users;
CREATE POLICY platform_users_select ON bluewave_core.platform_users
  FOR SELECT TO authenticated
  USING (
    (auth_user_id = auth.uid() AND is_active = true AND status = 'active')
    OR bluewave_core.has_platform_permission('platform_users.view')
  );
CREATE POLICY platform_users_write ON bluewave_core.platform_users
  FOR ALL TO authenticated
  USING (bluewave_core.has_platform_permission('platform_users.manage'))
  WITH CHECK (bluewave_core.has_platform_permission('platform_users.manage'));

ALTER TABLE bluewave_core.platform_user_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.platform_user_roles FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS platform_user_roles_select ON bluewave_core.platform_user_roles;
DROP POLICY IF EXISTS platform_user_roles_write ON bluewave_core.platform_user_roles;
CREATE POLICY platform_user_roles_select ON bluewave_core.platform_user_roles
  FOR SELECT TO authenticated
  USING (
    platform_user_id = bluewave_core.current_platform_user_id()
    OR bluewave_core.has_platform_permission('platform_users.view')
    OR bluewave_core.has_platform_permission('roles.view')
  );
CREATE POLICY platform_user_roles_write ON bluewave_core.platform_user_roles
  FOR ALL TO authenticated
  USING (
    bluewave_core.has_platform_permission('platform_users.manage')
    OR bluewave_core.has_platform_permission('roles.manage')
  )
  WITH CHECK (
    bluewave_core.has_platform_permission('platform_users.manage')
    OR bluewave_core.has_platform_permission('roles.manage')
  );

ALTER TABLE bluewave_core.platform_role_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.platform_role_permissions FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS platform_role_permissions_select ON bluewave_core.platform_role_permissions;
DROP POLICY IF EXISTS platform_role_permissions_write ON bluewave_core.platform_role_permissions;
CREATE POLICY platform_role_permissions_select ON bluewave_core.platform_role_permissions
  FOR SELECT TO authenticated
  USING (bluewave_core.is_active_platform_user());
CREATE POLICY platform_role_permissions_write ON bluewave_core.platform_role_permissions
  FOR ALL TO authenticated
  USING (bluewave_core.has_platform_permission('roles.manage'))
  WITH CHECK (bluewave_core.has_platform_permission('roles.manage'));

ALTER TABLE bluewave_core.platform_user_permission_overrides ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.platform_user_permission_overrides FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS platform_user_overrides_select ON bluewave_core.platform_user_permission_overrides;
DROP POLICY IF EXISTS platform_user_overrides_write ON bluewave_core.platform_user_permission_overrides;
CREATE POLICY platform_user_overrides_select ON bluewave_core.platform_user_permission_overrides
  FOR SELECT TO authenticated
  USING (
    platform_user_id = bluewave_core.current_platform_user_id()
    OR bluewave_core.has_platform_permission('permissions.view')
    OR bluewave_core.has_platform_permission('platform_users.view')
  );
CREATE POLICY platform_user_overrides_write ON bluewave_core.platform_user_permission_overrides
  FOR ALL TO authenticated
  USING (bluewave_core.has_platform_permission('permissions.override'))
  WITH CHECK (bluewave_core.has_platform_permission('permissions.override'));

ALTER TABLE bluewave_core.platform_audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.platform_audit_logs FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS platform_audit_logs_select ON bluewave_core.platform_audit_logs;
DROP POLICY IF EXISTS platform_audit_logs_insert ON bluewave_core.platform_audit_logs;
CREATE POLICY platform_audit_logs_select ON bluewave_core.platform_audit_logs
  FOR SELECT TO authenticated
  USING (bluewave_core.has_platform_permission('audit.view'));
CREATE POLICY platform_audit_logs_insert ON bluewave_core.platform_audit_logs
  FOR INSERT TO authenticated
  WITH CHECK (bluewave_core.is_active_platform_user());

ALTER TABLE bluewave_core.public_site_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.public_site_settings FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS public_site_settings_select ON bluewave_core.public_site_settings;
DROP POLICY IF EXISTS public_site_settings_write ON bluewave_core.public_site_settings;
CREATE POLICY public_site_settings_select ON bluewave_core.public_site_settings
  FOR SELECT TO authenticated
  USING (bluewave_core.is_active_platform_user());
CREATE POLICY public_site_settings_write ON bluewave_core.public_site_settings
  FOR ALL TO authenticated
  USING (bluewave_core.has_platform_permission('settings.update'))
  WITH CHECK (bluewave_core.has_platform_permission('settings.update'));

ALTER TABLE bluewave_core.public_services ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.public_services FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS public_services_select ON bluewave_core.public_services;
DROP POLICY IF EXISTS public_services_write ON bluewave_core.public_services;
CREATE POLICY public_services_select ON bluewave_core.public_services
  FOR SELECT TO authenticated
  USING (bluewave_core.is_active_platform_user());
CREATE POLICY public_services_write ON bluewave_core.public_services
  FOR ALL TO authenticated
  USING (bluewave_core.has_platform_permission('settings.update'))
  WITH CHECK (bluewave_core.has_platform_permission('settings.update'));

ALTER TABLE bluewave_core.background_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.background_jobs FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS background_jobs_select ON bluewave_core.background_jobs;
DROP POLICY IF EXISTS background_jobs_write ON bluewave_core.background_jobs;
CREATE POLICY background_jobs_select ON bluewave_core.background_jobs
  FOR SELECT TO authenticated
  USING (
    bluewave_core.has_platform_permission('settings.view')
    OR bluewave_core.has_platform_permission('audit.view')
  );
CREATE POLICY background_jobs_write ON bluewave_core.background_jobs
  FOR ALL TO authenticated
  USING (bluewave_core.has_platform_permission('settings.update'))
  WITH CHECK (bluewave_core.has_platform_permission('settings.update'));

ALTER TABLE bluewave_core.background_job_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.background_job_runs FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS background_job_runs_select ON bluewave_core.background_job_runs;
DROP POLICY IF EXISTS background_job_runs_write ON bluewave_core.background_job_runs;
CREATE POLICY background_job_runs_select ON bluewave_core.background_job_runs
  FOR SELECT TO authenticated
  USING (
    bluewave_core.has_platform_permission('settings.view')
    OR bluewave_core.has_platform_permission('audit.view')
  );
CREATE POLICY background_job_runs_write ON bluewave_core.background_job_runs
  FOR ALL TO authenticated
  USING (bluewave_core.has_platform_permission('settings.update'))
  WITH CHECK (bluewave_core.has_platform_permission('settings.update'));

-- =============================================================================
-- 3B. FORCE ROW LEVEL SECURITY & POLICIES (PHASE 3: TENANTS, PRODUCTS, PLANS)
-- =============================================================================
ALTER TABLE bluewave_core.business_activities ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.business_activities FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS business_activities_select ON bluewave_core.business_activities;
DROP POLICY IF EXISTS business_activities_write ON bluewave_core.business_activities;
CREATE POLICY business_activities_select ON bluewave_core.business_activities
  FOR SELECT TO authenticated
  USING (bluewave_core.is_active_platform_user());
CREATE POLICY business_activities_write ON bluewave_core.business_activities
  FOR ALL TO authenticated
  USING (
    bluewave_core.has_platform_permission('tenants.update')
    OR bluewave_core.has_platform_permission('settings.update')
  )
  WITH CHECK (
    bluewave_core.has_platform_permission('tenants.update')
    OR bluewave_core.has_platform_permission('settings.update')
  );

ALTER TABLE bluewave_core.tenants ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.tenants FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenants_select ON bluewave_core.tenants;
DROP POLICY IF EXISTS tenants_write ON bluewave_core.tenants;
CREATE POLICY tenants_select ON bluewave_core.tenants
  FOR SELECT TO authenticated
  USING (bluewave_core.has_platform_permission('tenants.view'));
CREATE POLICY tenants_write ON bluewave_core.tenants
  FOR ALL TO authenticated
  USING (
    bluewave_core.has_platform_permission('tenants.update')
    OR bluewave_core.has_platform_permission('tenants.create')
  )
  WITH CHECK (
    bluewave_core.has_platform_permission('tenants.update')
    OR bluewave_core.has_platform_permission('tenants.create')
  );

ALTER TABLE bluewave_core.tenant_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.tenant_settings FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_settings_select ON bluewave_core.tenant_settings;
DROP POLICY IF EXISTS tenant_settings_write ON bluewave_core.tenant_settings;
CREATE POLICY tenant_settings_select ON bluewave_core.tenant_settings
  FOR SELECT TO authenticated
  USING (bluewave_core.has_platform_permission('tenants.view'));
CREATE POLICY tenant_settings_write ON bluewave_core.tenant_settings
  FOR ALL TO authenticated
  USING (
    bluewave_core.has_platform_permission('tenants.update')
    OR bluewave_core.has_platform_permission('tenants.create')
  )
  WITH CHECK (
    bluewave_core.has_platform_permission('tenants.update')
    OR bluewave_core.has_platform_permission('tenants.create')
  );

ALTER TABLE bluewave_core.tenant_domains ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.tenant_domains FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_domains_select ON bluewave_core.tenant_domains;
DROP POLICY IF EXISTS tenant_domains_write ON bluewave_core.tenant_domains;
CREATE POLICY tenant_domains_select ON bluewave_core.tenant_domains
  FOR SELECT TO authenticated
  USING (bluewave_core.has_platform_permission('tenants.view'));
CREATE POLICY tenant_domains_write ON bluewave_core.tenant_domains
  FOR ALL TO authenticated
  USING (
    bluewave_core.has_platform_permission('tenants.update')
    OR bluewave_core.has_platform_permission('tenants.create')
  )
  WITH CHECK (
    bluewave_core.has_platform_permission('tenants.update')
    OR bluewave_core.has_platform_permission('tenants.create')
  );

ALTER TABLE bluewave_core.tenant_metadata ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.tenant_metadata FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_metadata_select ON bluewave_core.tenant_metadata;
DROP POLICY IF EXISTS tenant_metadata_write ON bluewave_core.tenant_metadata;
CREATE POLICY tenant_metadata_select ON bluewave_core.tenant_metadata
  FOR SELECT TO authenticated
  USING (bluewave_core.has_platform_permission('tenants.view'));
CREATE POLICY tenant_metadata_write ON bluewave_core.tenant_metadata
  FOR ALL TO authenticated
  USING (
    bluewave_core.has_platform_permission('tenants.update')
    OR bluewave_core.has_platform_permission('tenants.create')
  )
  WITH CHECK (
    bluewave_core.has_platform_permission('tenants.update')
    OR bluewave_core.has_platform_permission('tenants.create')
  );

ALTER TABLE bluewave_core.tenant_status_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.tenant_status_history FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_status_history_select ON bluewave_core.tenant_status_history;
DROP POLICY IF EXISTS tenant_status_history_insert ON bluewave_core.tenant_status_history;
CREATE POLICY tenant_status_history_select ON bluewave_core.tenant_status_history
  FOR SELECT TO authenticated
  USING (bluewave_core.has_platform_permission('tenants.view'));
CREATE POLICY tenant_status_history_insert ON bluewave_core.tenant_status_history
  FOR INSERT TO authenticated
  WITH CHECK (
    bluewave_core.has_platform_permission('tenants.update')
    OR bluewave_core.has_platform_permission('tenants.suspend')
  );

ALTER TABLE bluewave_core.tenant_onboarding_steps ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.tenant_onboarding_steps FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_onboarding_steps_select ON bluewave_core.tenant_onboarding_steps;
DROP POLICY IF EXISTS tenant_onboarding_steps_write ON bluewave_core.tenant_onboarding_steps;
CREATE POLICY tenant_onboarding_steps_select ON bluewave_core.tenant_onboarding_steps
  FOR SELECT TO authenticated
  USING (bluewave_core.has_platform_permission('tenants.view'));
CREATE POLICY tenant_onboarding_steps_write ON bluewave_core.tenant_onboarding_steps
  FOR ALL TO authenticated
  USING (
    bluewave_core.has_platform_permission('tenants.update')
    OR bluewave_core.has_platform_permission('tenants.create')
  )
  WITH CHECK (
    bluewave_core.has_platform_permission('tenants.update')
    OR bluewave_core.has_platform_permission('tenants.create')
  );

ALTER TABLE bluewave_core.tenant_deletion_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.tenant_deletion_requests FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_deletion_requests_select ON bluewave_core.tenant_deletion_requests;
DROP POLICY IF EXISTS tenant_deletion_requests_write ON bluewave_core.tenant_deletion_requests;
CREATE POLICY tenant_deletion_requests_select ON bluewave_core.tenant_deletion_requests
  FOR SELECT TO authenticated
  USING (bluewave_core.has_platform_permission('tenants.view'));
CREATE POLICY tenant_deletion_requests_write ON bluewave_core.tenant_deletion_requests
  FOR ALL TO authenticated
  USING (bluewave_core.has_platform_permission('tenants.delete'))
  WITH CHECK (bluewave_core.has_platform_permission('tenants.delete'));

ALTER TABLE bluewave_core.tenant_data_exports ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.tenant_data_exports FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_data_exports_select ON bluewave_core.tenant_data_exports;
DROP POLICY IF EXISTS tenant_data_exports_write ON bluewave_core.tenant_data_exports;
CREATE POLICY tenant_data_exports_select ON bluewave_core.tenant_data_exports
  FOR SELECT TO authenticated
  USING (
    bluewave_core.has_platform_permission('tenants.view')
    OR bluewave_core.has_platform_permission('tenants.export')
  );
CREATE POLICY tenant_data_exports_write ON bluewave_core.tenant_data_exports
  FOR ALL TO authenticated
  USING (bluewave_core.has_platform_permission('tenants.export'))
  WITH CHECK (bluewave_core.has_platform_permission('tenants.export'));

ALTER TABLE bluewave_core.tenant_contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.tenant_contacts FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_contacts_select ON bluewave_core.tenant_contacts;
DROP POLICY IF EXISTS tenant_contacts_write ON bluewave_core.tenant_contacts;
CREATE POLICY tenant_contacts_select ON bluewave_core.tenant_contacts
  FOR SELECT TO authenticated
  USING (bluewave_core.has_platform_permission('tenants.view'));
CREATE POLICY tenant_contacts_write ON bluewave_core.tenant_contacts
  FOR ALL TO authenticated
  USING (
    bluewave_core.has_platform_permission('tenants.update')
    OR bluewave_core.has_platform_permission('tenants.create')
  )
  WITH CHECK (
    bluewave_core.has_platform_permission('tenants.update')
    OR bluewave_core.has_platform_permission('tenants.create')
  );

ALTER TABLE bluewave_core.tenant_business_activities ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.tenant_business_activities FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_business_activities_select ON bluewave_core.tenant_business_activities;
DROP POLICY IF EXISTS tenant_business_activities_write ON bluewave_core.tenant_business_activities;
CREATE POLICY tenant_business_activities_select ON bluewave_core.tenant_business_activities
  FOR SELECT TO authenticated
  USING (bluewave_core.has_platform_permission('tenants.view'));
CREATE POLICY tenant_business_activities_write ON bluewave_core.tenant_business_activities
  FOR ALL TO authenticated
  USING (
    bluewave_core.has_platform_permission('tenants.update')
    OR bluewave_core.has_platform_permission('tenants.create')
  )
  WITH CHECK (
    bluewave_core.has_platform_permission('tenants.update')
    OR bluewave_core.has_platform_permission('tenants.create')
  );

ALTER TABLE bluewave_core.tenant_deployments ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.tenant_deployments FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_deployments_select ON bluewave_core.tenant_deployments;
DROP POLICY IF EXISTS tenant_deployments_write ON bluewave_core.tenant_deployments;
CREATE POLICY tenant_deployments_select ON bluewave_core.tenant_deployments
  FOR SELECT TO authenticated
  USING (bluewave_core.has_platform_permission('tenants.view'));
CREATE POLICY tenant_deployments_write ON bluewave_core.tenant_deployments
  FOR ALL TO authenticated
  USING (
    bluewave_core.has_platform_permission('tenants.update')
    OR bluewave_core.has_platform_permission('tenants.create')
  )
  WITH CHECK (
    bluewave_core.has_platform_permission('tenants.update')
    OR bluewave_core.has_platform_permission('tenants.create')
  );

ALTER TABLE bluewave_core.product_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.product_categories FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS product_categories_select ON bluewave_core.product_categories;
DROP POLICY IF EXISTS product_categories_write ON bluewave_core.product_categories;
CREATE POLICY product_categories_select ON bluewave_core.product_categories
  FOR SELECT TO authenticated
  USING (bluewave_core.has_platform_permission('products.view'));
CREATE POLICY product_categories_write ON bluewave_core.product_categories
  FOR ALL TO authenticated
  USING (
    bluewave_core.has_platform_permission('products.create')
    OR bluewave_core.has_platform_permission('products.update')
  )
  WITH CHECK (
    bluewave_core.has_platform_permission('products.create')
    OR bluewave_core.has_platform_permission('products.update')
  );

ALTER TABLE bluewave_core.products ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.products FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS products_select ON bluewave_core.products;
DROP POLICY IF EXISTS products_write ON bluewave_core.products;
CREATE POLICY products_select ON bluewave_core.products
  FOR SELECT TO authenticated
  USING (bluewave_core.has_platform_permission('products.view'));
CREATE POLICY products_write ON bluewave_core.products
  FOR ALL TO authenticated
  USING (
    bluewave_core.has_platform_permission('products.create')
    OR bluewave_core.has_platform_permission('products.update')
  )
  WITH CHECK (
    bluewave_core.has_platform_permission('products.create')
    OR bluewave_core.has_platform_permission('products.update')
  );

ALTER TABLE bluewave_core.product_modules ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.product_modules FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS product_modules_select ON bluewave_core.product_modules;
DROP POLICY IF EXISTS product_modules_write ON bluewave_core.product_modules;
CREATE POLICY product_modules_select ON bluewave_core.product_modules
  FOR SELECT TO authenticated
  USING (bluewave_core.has_platform_permission('products.view'));
CREATE POLICY product_modules_write ON bluewave_core.product_modules
  FOR ALL TO authenticated
  USING (
    bluewave_core.has_platform_permission('products.create')
    OR bluewave_core.has_platform_permission('products.update')
  )
  WITH CHECK (
    bluewave_core.has_platform_permission('products.create')
    OR bluewave_core.has_platform_permission('products.update')
  );

ALTER TABLE bluewave_core.product_features ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.product_features FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS product_features_select ON bluewave_core.product_features;
DROP POLICY IF EXISTS product_features_write ON bluewave_core.product_features;
CREATE POLICY product_features_select ON bluewave_core.product_features
  FOR SELECT TO authenticated
  USING (bluewave_core.has_platform_permission('products.view'));
CREATE POLICY product_features_write ON bluewave_core.product_features
  FOR ALL TO authenticated
  USING (
    bluewave_core.has_platform_permission('products.create')
    OR bluewave_core.has_platform_permission('products.update')
  )
  WITH CHECK (
    bluewave_core.has_platform_permission('products.create')
    OR bluewave_core.has_platform_permission('products.update')
  );

ALTER TABLE bluewave_core.product_media ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.product_media FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS product_media_select ON bluewave_core.product_media;
DROP POLICY IF EXISTS product_media_write ON bluewave_core.product_media;
CREATE POLICY product_media_select ON bluewave_core.product_media
  FOR SELECT TO authenticated
  USING (bluewave_core.has_platform_permission('products.view'));
CREATE POLICY product_media_write ON bluewave_core.product_media
  FOR ALL TO authenticated
  USING (
    bluewave_core.has_platform_permission('products.create')
    OR bluewave_core.has_platform_permission('products.update')
  )
  WITH CHECK (
    bluewave_core.has_platform_permission('products.create')
    OR bluewave_core.has_platform_permission('products.update')
  );

ALTER TABLE bluewave_core.product_screenshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.product_screenshots FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS product_screenshots_select ON bluewave_core.product_screenshots;
DROP POLICY IF EXISTS product_screenshots_write ON bluewave_core.product_screenshots;
CREATE POLICY product_screenshots_select ON bluewave_core.product_screenshots
  FOR SELECT TO authenticated
  USING (bluewave_core.has_platform_permission('products.view'));
CREATE POLICY product_screenshots_write ON bluewave_core.product_screenshots
  FOR ALL TO authenticated
  USING (
    bluewave_core.has_platform_permission('products.create')
    OR bluewave_core.has_platform_permission('products.update')
  )
  WITH CHECK (
    bluewave_core.has_platform_permission('products.create')
    OR bluewave_core.has_platform_permission('products.update')
  );

ALTER TABLE bluewave_core.product_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.product_versions FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS product_versions_select ON bluewave_core.product_versions;
DROP POLICY IF EXISTS product_versions_write ON bluewave_core.product_versions;
CREATE POLICY product_versions_select ON bluewave_core.product_versions
  FOR SELECT TO authenticated
  USING (bluewave_core.has_platform_permission('products.view'));
CREATE POLICY product_versions_write ON bluewave_core.product_versions
  FOR ALL TO authenticated
  USING (
    bluewave_core.has_platform_permission('products.create')
    OR bluewave_core.has_platform_permission('products.update')
  )
  WITH CHECK (
    bluewave_core.has_platform_permission('products.create')
    OR bluewave_core.has_platform_permission('products.update')
  );

ALTER TABLE bluewave_core.product_status_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.product_status_history FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS product_status_history_select ON bluewave_core.product_status_history;
DROP POLICY IF EXISTS product_status_history_insert ON bluewave_core.product_status_history;
CREATE POLICY product_status_history_select ON bluewave_core.product_status_history
  FOR SELECT TO authenticated
  USING (bluewave_core.has_platform_permission('products.view'));
CREATE POLICY product_status_history_insert ON bluewave_core.product_status_history
  FOR INSERT TO authenticated
  WITH CHECK (bluewave_core.has_platform_permission('products.update'));

ALTER TABLE bluewave_core.tenant_products ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.tenant_products FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_products_select ON bluewave_core.tenant_products;
DROP POLICY IF EXISTS tenant_products_write ON bluewave_core.tenant_products;
CREATE POLICY tenant_products_select ON bluewave_core.tenant_products
  FOR SELECT TO authenticated
  USING (
    bluewave_core.has_platform_permission('tenants.view')
    OR bluewave_core.has_platform_permission('products.view')
  );
CREATE POLICY tenant_products_write ON bluewave_core.tenant_products
  FOR ALL TO authenticated
  USING (
    bluewave_core.has_platform_permission('tenants.update')
    OR bluewave_core.has_platform_permission('products.update')
  )
  WITH CHECK (
    bluewave_core.has_platform_permission('tenants.update')
    OR bluewave_core.has_platform_permission('products.update')
  );

ALTER TABLE bluewave_core.tenant_product_modules ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.tenant_product_modules FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_product_modules_select ON bluewave_core.tenant_product_modules;
DROP POLICY IF EXISTS tenant_product_modules_write ON bluewave_core.tenant_product_modules;
CREATE POLICY tenant_product_modules_select ON bluewave_core.tenant_product_modules
  FOR SELECT TO authenticated
  USING (
    bluewave_core.has_platform_permission('tenants.view')
    OR bluewave_core.has_platform_permission('products.view')
  );
CREATE POLICY tenant_product_modules_write ON bluewave_core.tenant_product_modules
  FOR ALL TO authenticated
  USING (
    bluewave_core.has_platform_permission('tenants.update')
    OR bluewave_core.has_platform_permission('products.update')
  )
  WITH CHECK (
    bluewave_core.has_platform_permission('tenants.update')
    OR bluewave_core.has_platform_permission('products.update')
  );

ALTER TABLE bluewave_core.feature_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.feature_categories FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS feature_categories_select ON bluewave_core.feature_categories;
DROP POLICY IF EXISTS feature_categories_write ON bluewave_core.feature_categories;
CREATE POLICY feature_categories_select ON bluewave_core.feature_categories
  FOR SELECT TO authenticated
  USING (
    bluewave_core.has_platform_permission('features.view')
    OR bluewave_core.has_platform_permission('plans.view')
  );
CREATE POLICY feature_categories_write ON bluewave_core.feature_categories
  FOR ALL TO authenticated
  USING (bluewave_core.has_platform_permission('features.manage'))
  WITH CHECK (bluewave_core.has_platform_permission('features.manage'));

ALTER TABLE bluewave_core.features ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.features FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS features_select ON bluewave_core.features;
DROP POLICY IF EXISTS features_write ON bluewave_core.features;
CREATE POLICY features_select ON bluewave_core.features
  FOR SELECT TO authenticated
  USING (
    bluewave_core.has_platform_permission('features.view')
    OR bluewave_core.has_platform_permission('plans.view')
  );
CREATE POLICY features_write ON bluewave_core.features
  FOR ALL TO authenticated
  USING (bluewave_core.has_platform_permission('features.manage'))
  WITH CHECK (bluewave_core.has_platform_permission('features.manage'));

ALTER TABLE bluewave_core.billing_intervals ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.billing_intervals FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS billing_intervals_select ON bluewave_core.billing_intervals;
DROP POLICY IF EXISTS billing_intervals_write ON bluewave_core.billing_intervals;
CREATE POLICY billing_intervals_select ON bluewave_core.billing_intervals
  FOR SELECT TO authenticated
  USING (bluewave_core.is_active_platform_user());
CREATE POLICY billing_intervals_write ON bluewave_core.billing_intervals
  FOR ALL TO authenticated
  USING (
    bluewave_core.has_platform_permission('plans.update')
    OR bluewave_core.has_platform_permission('settings.update')
  )
  WITH CHECK (
    bluewave_core.has_platform_permission('plans.update')
    OR bluewave_core.has_platform_permission('settings.update')
  );

ALTER TABLE bluewave_core.plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.plans FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS plans_select ON bluewave_core.plans;
DROP POLICY IF EXISTS plans_write ON bluewave_core.plans;
CREATE POLICY plans_select ON bluewave_core.plans
  FOR SELECT TO authenticated
  USING (bluewave_core.has_platform_permission('plans.view'));
CREATE POLICY plans_write ON bluewave_core.plans
  FOR ALL TO authenticated
  USING (
    bluewave_core.has_platform_permission('plans.create')
    OR bluewave_core.has_platform_permission('plans.update')
  )
  WITH CHECK (
    bluewave_core.has_platform_permission('plans.create')
    OR bluewave_core.has_platform_permission('plans.update')
  );

ALTER TABLE bluewave_core.plan_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.plan_versions FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS plan_versions_select ON bluewave_core.plan_versions;
DROP POLICY IF EXISTS plan_versions_write ON bluewave_core.plan_versions;
CREATE POLICY plan_versions_select ON bluewave_core.plan_versions
  FOR SELECT TO authenticated
  USING (bluewave_core.has_platform_permission('plans.view'));
CREATE POLICY plan_versions_write ON bluewave_core.plan_versions
  FOR ALL TO authenticated
  USING (
    bluewave_core.has_platform_permission('plans.create')
    OR bluewave_core.has_platform_permission('plans.update')
  )
  WITH CHECK (
    bluewave_core.has_platform_permission('plans.create')
    OR bluewave_core.has_platform_permission('plans.update')
  );

ALTER TABLE bluewave_core.plan_prices ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.plan_prices FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS plan_prices_select ON bluewave_core.plan_prices;
DROP POLICY IF EXISTS plan_prices_write ON bluewave_core.plan_prices;
CREATE POLICY plan_prices_select ON bluewave_core.plan_prices
  FOR SELECT TO authenticated
  USING (bluewave_core.has_platform_permission('plans.view'));
CREATE POLICY plan_prices_write ON bluewave_core.plan_prices
  FOR ALL TO authenticated
  USING (
    bluewave_core.has_platform_permission('plans.create')
    OR bluewave_core.has_platform_permission('plans.update')
  )
  WITH CHECK (
    bluewave_core.has_platform_permission('plans.create')
    OR bluewave_core.has_platform_permission('plans.update')
  );

ALTER TABLE bluewave_core.plan_features ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.plan_features FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS plan_features_select ON bluewave_core.plan_features;
DROP POLICY IF EXISTS plan_features_write ON bluewave_core.plan_features;
CREATE POLICY plan_features_select ON bluewave_core.plan_features
  FOR SELECT TO authenticated
  USING (bluewave_core.has_platform_permission('plans.view'));
CREATE POLICY plan_features_write ON bluewave_core.plan_features
  FOR ALL TO authenticated
  USING (
    bluewave_core.has_platform_permission('plans.create')
    OR bluewave_core.has_platform_permission('plans.update')
  )
  WITH CHECK (
    bluewave_core.has_platform_permission('plans.create')
    OR bluewave_core.has_platform_permission('plans.update')
  );

ALTER TABLE bluewave_core.plan_limits ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.plan_limits FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS plan_limits_select ON bluewave_core.plan_limits;
DROP POLICY IF EXISTS plan_limits_write ON bluewave_core.plan_limits;
CREATE POLICY plan_limits_select ON bluewave_core.plan_limits
  FOR SELECT TO authenticated
  USING (bluewave_core.has_platform_permission('plans.view'));
CREATE POLICY plan_limits_write ON bluewave_core.plan_limits
  FOR ALL TO authenticated
  USING (
    bluewave_core.has_platform_permission('plans.create')
    OR bluewave_core.has_platform_permission('plans.update')
  )
  WITH CHECK (
    bluewave_core.has_platform_permission('plans.create')
    OR bluewave_core.has_platform_permission('plans.update')
  );

ALTER TABLE bluewave_core.plan_addons ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.plan_addons FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS plan_addons_select ON bluewave_core.plan_addons;
DROP POLICY IF EXISTS plan_addons_write ON bluewave_core.plan_addons;
CREATE POLICY plan_addons_select ON bluewave_core.plan_addons
  FOR SELECT TO authenticated
  USING (bluewave_core.has_platform_permission('plans.view'));
CREATE POLICY plan_addons_write ON bluewave_core.plan_addons
  FOR ALL TO authenticated
  USING (
    bluewave_core.has_platform_permission('plans.create')
    OR bluewave_core.has_platform_permission('plans.update')
  )
  WITH CHECK (
    bluewave_core.has_platform_permission('plans.create')
    OR bluewave_core.has_platform_permission('plans.update')
  );

ALTER TABLE bluewave_core.plan_addon_prices ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.plan_addon_prices FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS plan_addon_prices_select ON bluewave_core.plan_addon_prices;
DROP POLICY IF EXISTS plan_addon_prices_write ON bluewave_core.plan_addon_prices;
CREATE POLICY plan_addon_prices_select ON bluewave_core.plan_addon_prices
  FOR SELECT TO authenticated
  USING (bluewave_core.has_platform_permission('plans.view'));
CREATE POLICY plan_addon_prices_write ON bluewave_core.plan_addon_prices
  FOR ALL TO authenticated
  USING (
    bluewave_core.has_platform_permission('plans.create')
    OR bluewave_core.has_platform_permission('plans.update')
  )
  WITH CHECK (
    bluewave_core.has_platform_permission('plans.create')
    OR bluewave_core.has_platform_permission('plans.update')
  );

ALTER TABLE bluewave_core.plan_change_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.plan_change_history FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS plan_change_history_select ON bluewave_core.plan_change_history;
DROP POLICY IF EXISTS plan_change_history_insert ON bluewave_core.plan_change_history;
CREATE POLICY plan_change_history_select ON bluewave_core.plan_change_history
  FOR SELECT TO authenticated
  USING (bluewave_core.has_platform_permission('plans.view'));
CREATE POLICY plan_change_history_insert ON bluewave_core.plan_change_history
  FOR INSERT TO authenticated
  WITH CHECK (
    bluewave_core.has_platform_permission('plans.create')
    OR bluewave_core.has_platform_permission('plans.update')
  );

-- Registration & onboarding policies (0005)
ALTER TABLE bluewave_core.tenant_registration_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.tenant_registration_requests FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS reg_requests_select ON bluewave_core.tenant_registration_requests;
DROP POLICY IF EXISTS reg_requests_insert ON bluewave_core.tenant_registration_requests;
DROP POLICY IF EXISTS reg_requests_update ON bluewave_core.tenant_registration_requests;
DROP POLICY IF EXISTS reg_requests_delete ON bluewave_core.tenant_registration_requests;
CREATE POLICY reg_requests_select ON bluewave_core.tenant_registration_requests
  FOR SELECT TO authenticated
  USING (bluewave_core.has_platform_permission('registrations.view'));
CREATE POLICY reg_requests_insert ON bluewave_core.tenant_registration_requests
  FOR INSERT TO authenticated
  WITH CHECK (bluewave_core.has_platform_permission('registrations.approve'));
CREATE POLICY reg_requests_update ON bluewave_core.tenant_registration_requests
  FOR UPDATE TO authenticated
  USING (
    bluewave_core.has_platform_permission('registrations.approve')
    OR bluewave_core.has_platform_permission('registrations.reject')
  )
  WITH CHECK (
    bluewave_core.has_platform_permission('registrations.approve')
    OR bluewave_core.has_platform_permission('registrations.reject')
  );
CREATE POLICY reg_requests_delete ON bluewave_core.tenant_registration_requests
  FOR DELETE TO authenticated
  USING (bluewave_core.has_platform_permission('registrations.approve'));

ALTER TABLE bluewave_core.tenant_registration_request_activities ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.tenant_registration_request_activities FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS reg_req_activities_select ON bluewave_core.tenant_registration_request_activities;
DROP POLICY IF EXISTS reg_req_activities_write ON bluewave_core.tenant_registration_request_activities;
CREATE POLICY reg_req_activities_select ON bluewave_core.tenant_registration_request_activities
  FOR SELECT TO authenticated
  USING (bluewave_core.has_platform_permission('registrations.view'));
CREATE POLICY reg_req_activities_write ON bluewave_core.tenant_registration_request_activities
  FOR ALL TO authenticated
  USING (
    bluewave_core.has_platform_permission('registrations.approve')
    OR bluewave_core.has_platform_permission('registrations.reject')
  )
  WITH CHECK (
    bluewave_core.has_platform_permission('registrations.approve')
    OR bluewave_core.has_platform_permission('registrations.reject')
  );

ALTER TABLE bluewave_core.tenant_registration_request_products ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.tenant_registration_request_products FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS reg_req_products_select ON bluewave_core.tenant_registration_request_products;
DROP POLICY IF EXISTS reg_req_products_write ON bluewave_core.tenant_registration_request_products;
CREATE POLICY reg_req_products_select ON bluewave_core.tenant_registration_request_products
  FOR SELECT TO authenticated
  USING (bluewave_core.has_platform_permission('registrations.view'));
CREATE POLICY reg_req_products_write ON bluewave_core.tenant_registration_request_products
  FOR ALL TO authenticated
  USING (
    bluewave_core.has_platform_permission('registrations.approve')
    OR bluewave_core.has_platform_permission('registrations.reject')
  )
  WITH CHECK (
    bluewave_core.has_platform_permission('registrations.approve')
    OR bluewave_core.has_platform_permission('registrations.reject')
  );

ALTER TABLE bluewave_core.tenant_registration_request_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.tenant_registration_request_history FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS reg_req_history_select ON bluewave_core.tenant_registration_request_history;
DROP POLICY IF EXISTS reg_req_history_insert ON bluewave_core.tenant_registration_request_history;
CREATE POLICY reg_req_history_select ON bluewave_core.tenant_registration_request_history
  FOR SELECT TO authenticated
  USING (bluewave_core.has_platform_permission('registrations.view'));
CREATE POLICY reg_req_history_insert ON bluewave_core.tenant_registration_request_history
  FOR INSERT TO authenticated
  WITH CHECK (
    bluewave_core.has_platform_permission('registrations.approve')
    OR bluewave_core.has_platform_permission('registrations.reject')
  );

ALTER TABLE bluewave_core.tenant_registration_attachments ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.tenant_registration_attachments FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS reg_attachments_select ON bluewave_core.tenant_registration_attachments;
DROP POLICY IF EXISTS reg_attachments_write ON bluewave_core.tenant_registration_attachments;
CREATE POLICY reg_attachments_select ON bluewave_core.tenant_registration_attachments
  FOR SELECT TO authenticated
  USING (bluewave_core.has_platform_permission('registrations.view'));
CREATE POLICY reg_attachments_write ON bluewave_core.tenant_registration_attachments
  FOR ALL TO authenticated
  USING (
    bluewave_core.has_platform_permission('registrations.approve')
    OR bluewave_core.has_platform_permission('registrations.reject')
  )
  WITH CHECK (
    bluewave_core.has_platform_permission('registrations.approve')
    OR bluewave_core.has_platform_permission('registrations.reject')
  );

-- Public inquiries policies (0016)
ALTER TABLE bluewave_core.public_inquiries ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.public_inquiries FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS public_inquiries_select ON bluewave_core.public_inquiries;
DROP POLICY IF EXISTS public_inquiries_manage ON bluewave_core.public_inquiries;
CREATE POLICY public_inquiries_select ON bluewave_core.public_inquiries
  FOR SELECT TO authenticated
  USING (bluewave_core.has_platform_permission('inquiries.view'));
CREATE POLICY public_inquiries_manage ON bluewave_core.public_inquiries
  FOR ALL TO authenticated
  USING (bluewave_core.has_platform_permission('inquiries.manage'))
  WITH CHECK (bluewave_core.has_platform_permission('inquiries.manage'));

ALTER TABLE bluewave_core.inquiry_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.inquiry_history FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS inquiry_history_select ON bluewave_core.inquiry_history;
DROP POLICY IF EXISTS inquiry_history_insert ON bluewave_core.inquiry_history;
CREATE POLICY inquiry_history_select ON bluewave_core.inquiry_history
  FOR SELECT TO authenticated
  USING (bluewave_core.has_platform_permission('inquiries.view'));
CREATE POLICY inquiry_history_insert ON bluewave_core.inquiry_history
  FOR INSERT TO authenticated
  WITH CHECK (bluewave_core.has_platform_permission('inquiries.manage'));

-- =============================================================================
-- 3C. READ-ONLY PUBLIC CATALOG & CUSTOMER REFERENCE VIEWS
-- =============================================================================
CREATE OR REPLACE VIEW bluewave_core.v_public_products
WITH (security_invoker = false, security_barrier = true) AS
SELECT
  p.id,
  p.code,
  p.name,
  p.slug,
  p.short_description,
  p.detailed_description,
  p.logo_url,
  p.cover_image_url,
  p.product_type,
  p.status,
  p.is_featured,
  p.display_order,
  p.docs_url,
  p.demo_url,
  p.translations,
  p.updated_at,
  CASE
    WHEN pc.id IS NOT NULL THEN jsonb_build_object(
      'id', pc.id,
      'code', pc.code,
      'name', pc.name,
      'slug', pc.slug
    )
    ELSE NULL
  END AS category,
  COALESCE(
    (
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', pf.id,
          'title', pf.title,
          'description', pf.description,
          'icon_name', pf.icon_name,
          'is_highlighted', pf.is_highlighted,
          'display_order', pf.display_order
        )
        ORDER BY pf.display_order ASC, pf.title ASC
      )
      FROM bluewave_core.product_features pf
      WHERE pf.product_id = p.id
    ),
    '[]'::jsonb
  ) AS features,
  COALESCE(
    (
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', pm.id,
          'code', pm.code,
          'name', pm.name,
          'description', pm.description,
          'is_core', pm.is_core,
          'display_order', pm.display_order
        )
        ORDER BY pm.display_order ASC, pm.name ASC
      )
      FROM bluewave_core.product_modules pm
      WHERE pm.product_id = p.id
    ),
    '[]'::jsonb
  ) AS modules,
  COALESCE(
    (
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', ps.id,
          'title', ps.title,
          'caption', ps.caption,
          'image_url', ps.image_url,
          'display_order', ps.display_order
        )
        ORDER BY ps.display_order ASC, ps.title ASC
      )
      FROM bluewave_core.product_screenshots ps
      WHERE ps.product_id = p.id
    ),
    '[]'::jsonb
  ) AS screenshots,
  COALESCE(
    (
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', pmd.id,
          'media_type', pmd.media_type,
          'url', pmd.url,
          'alt_text', pmd.alt_text,
          'display_order', pmd.display_order
        )
        ORDER BY pmd.display_order ASC
      )
      FROM bluewave_core.product_media pmd
      WHERE pmd.product_id = p.id
    ),
    '[]'::jsonb
  ) AS media,
  (
    SELECT jsonb_build_object(
      'id', pv.id,
      'version_tag', pv.version_tag,
      'release_notes', pv.release_notes,
      'released_at', pv.released_at
    )
    FROM bluewave_core.product_versions pv
    WHERE pv.product_id = p.id AND pv.is_current = true
    ORDER BY pv.released_at DESC
    LIMIT 1
  ) AS current_version,
  COALESCE(
    (
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', pv.id,
          'version_tag', pv.version_tag,
          'release_notes', pv.release_notes,
          'is_current', pv.is_current,
          'released_at', pv.released_at
        )
        ORDER BY pv.released_at DESC
      )
      FROM bluewave_core.product_versions pv
      WHERE pv.product_id = p.id
    ),
    '[]'::jsonb
  ) AS versions
FROM bluewave_core.products p
LEFT JOIN bluewave_core.product_categories pc ON pc.id = p.category_id
WHERE p.status IN ('published', 'coming_soon')
  AND p.is_public_visible = true
  AND p.deleted_at IS NULL;

COMMENT ON VIEW bluewave_core.v_public_products IS 'Read-only public view exposing only published/coming_soon publicly visible products and their modules, features, screenshots, media, and versions';

CREATE OR REPLACE VIEW bluewave_core.v_public_plans
WITH (security_invoker = false, security_barrier = true) AS
SELECT
  pl.id,
  pl.code,
  pl.name,
  pl.slug,
  pl.description,
  pl.pricing_model,
  pl.is_featured,
  pl.trial_days,
  pl.display_order,
  pl.translations,
  pv.id AS active_version_id,
  pv.version_number,
  pv.effective_from,
  COALESCE(
    (
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', pp.id,
          'billing_interval_code', pp.billing_interval_code,
          'billing_interval_name', bi.name,
          'months_count', bi.months_count,
          'currency_code', pp.currency_code,
          'unit_amount', pp.unit_amount
        )
        ORDER BY bi.display_order ASC, pp.currency_code ASC
      )
      FROM bluewave_core.plan_prices pp
      JOIN bluewave_core.billing_intervals bi ON bi.code = pp.billing_interval_code
      WHERE pp.plan_version_id = pv.id
        AND pp.is_active = true
    ),
    '[]'::jsonb
  ) AS prices,
  COALESCE(
    (
      SELECT jsonb_agg(
        jsonb_build_object(
          'feature_id', f.id,
          'code', f.code,
          'name', f.name,
          'value_type', f.value_type,
          'is_enabled', pf.is_enabled,
          'tier_value', pf.tier_value,
          'display_label', pf.display_label,
          'category_name', fc.name
        )
        ORDER BY COALESCE(fc.display_order, 9999) ASC, f.name ASC
      )
      FROM bluewave_core.plan_features pf
      JOIN bluewave_core.features f ON f.id = pf.feature_id AND f.is_active = true
      LEFT JOIN bluewave_core.feature_categories fc ON fc.id = f.category_id
      WHERE pf.plan_version_id = pv.id
    ),
    '[]'::jsonb
  ) AS features,
  COALESCE(
    (
      SELECT jsonb_agg(
        jsonb_build_object(
          'feature_id', f.id,
          'code', f.code,
          'name', f.name,
          'limit_value', lmt.limit_value,
          'is_unlimited', lmt.is_unlimited,
          'default_unit', f.default_unit
        )
        ORDER BY f.name ASC
      )
      FROM bluewave_core.plan_limits lmt
      JOIN bluewave_core.features f ON f.id = lmt.feature_id AND f.is_active = true
      WHERE lmt.plan_version_id = pv.id
    ),
    '[]'::jsonb
  ) AS limits,
  COALESCE(
    (
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', pa.id,
          'plan_id', pa.plan_id,
          'code', pa.code,
          'name', pa.name,
          'description', pa.description,
          'quantity_increment', pa.quantity_increment,
          'prices', COALESCE(
            (
              SELECT jsonb_agg(
                jsonb_build_object(
                  'billing_interval_code', pap.billing_interval_code,
                  'currency_code', pap.currency_code,
                  'unit_amount', pap.unit_amount
                )
                ORDER BY pap.billing_interval_code ASC, pap.currency_code ASC
              )
              FROM bluewave_core.plan_addon_prices pap
              WHERE pap.addon_id = pa.id
            ),
            '[]'::jsonb
          )
        )
        ORDER BY pa.name ASC
      )
      FROM bluewave_core.plan_addons pa
      WHERE (pa.plan_id = pl.id OR pa.plan_id IS NULL)
        AND pa.is_public = true
        AND pa.is_active = true
    ),
    '[]'::jsonb
  ) AS addons
FROM bluewave_core.plans pl
JOIN LATERAL (
  SELECT v.*
  FROM bluewave_core.plan_versions v
  WHERE v.plan_id = pl.id
    AND v.is_active = true
    AND v.effective_from <= now()
    AND (v.effective_to IS NULL OR v.effective_to > now())
  ORDER BY v.version_number DESC
  LIMIT 1
) pv ON true
WHERE pl.status = 'published'
  AND pl.is_public = true
  AND pl.deleted_at IS NULL;

COMMENT ON VIEW bluewave_core.v_public_plans IS 'Read-only public view exposing only published public plans with active effective plan version pricing, features, limits, and public add-ons';

CREATE OR REPLACE VIEW bluewave_core.v_public_customers
WITH (security_invoker = false, security_barrier = true) AS
SELECT
  t.id,
  t.company_name,
  t.logo_url,
  t.public_website_url,
  (
    SELECT ba.name
    FROM bluewave_core.tenant_business_activities tba
    JOIN bluewave_core.business_activities ba ON ba.id = tba.business_activity_id
    WHERE tba.tenant_id = t.id
      AND ba.is_active = true
    ORDER BY tba.is_primary DESC, ba.display_order ASC
    LIMIT 1
  ) AS primary_business_activity
FROM bluewave_core.tenants t
WHERE t.is_public_reference = true
  AND t.public_reference_approved_at IS NOT NULL
  AND t.public_reference_opted_out = false
  AND t.status IN ('active', 'trial')
  AND t.deleted_at IS NULL;

COMMENT ON VIEW bluewave_core.v_public_customers IS 'Privacy-scoped read-only view projecting strictly 5 safe fields for approved, non-opted-out active/trial public customer references';

-- =============================================================================
-- 4. CONTROL-PLANE STORAGE BUCKET POLICIES (scoped strictly to bluewave-* buckets)
-- =============================================================================
DROP POLICY IF EXISTS bluewave_public_assets_read ON storage.objects;
DROP POLICY IF EXISTS bluewave_public_assets_write ON storage.objects;
DROP POLICY IF EXISTS bluewave_private_docs_read ON storage.objects;
DROP POLICY IF EXISTS bluewave_private_docs_write ON storage.objects;

CREATE POLICY bluewave_public_assets_read ON storage.objects
  FOR SELECT TO anon, authenticated
  USING (bucket_id = 'bluewave-public-assets');

CREATE POLICY bluewave_public_assets_write ON storage.objects
  FOR ALL TO authenticated
  USING (
    bucket_id = 'bluewave-public-assets'
    AND (
      bluewave_core.has_platform_permission('products.update')
      OR bluewave_core.has_platform_permission('settings.update')
    )
  )
  WITH CHECK (
    bucket_id = 'bluewave-public-assets'
    AND (
      bluewave_core.has_platform_permission('products.update')
      OR bluewave_core.has_platform_permission('settings.update')
    )
  );

CREATE POLICY bluewave_private_docs_read ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'bluewave-private-docs'
    AND (
      bluewave_core.has_platform_permission('tenants.view')
      OR bluewave_core.has_platform_permission('invoices.view')
      OR bluewave_core.has_platform_permission('support.view')
      OR bluewave_core.has_platform_permission('registrations.view')
    )
  );

CREATE POLICY bluewave_private_docs_write ON storage.objects
  FOR ALL TO authenticated
  USING (
    bucket_id = 'bluewave-private-docs'
    AND (
      bluewave_core.has_platform_permission('invoices.create')
      OR bluewave_core.has_platform_permission('support.manage')
      OR bluewave_core.has_platform_permission('tenants.export')
      OR bluewave_core.has_platform_permission('registrations.approve')
    )
  )
  WITH CHECK (
    bucket_id = 'bluewave-private-docs'
    AND (
      bluewave_core.has_platform_permission('invoices.create')
      OR bluewave_core.has_platform_permission('support.manage')
      OR bluewave_core.has_platform_permission('tenants.export')
      OR bluewave_core.has_platform_permission('registrations.approve')
    )
  );

-- =============================================================================
-- 5. SCHEMA & TABLE GRANTS
-- =============================================================================
REVOKE ALL ON SCHEMA bluewave_core FROM PUBLIC;
GRANT USAGE ON SCHEMA bluewave_core TO anon, authenticated, service_role;

REVOKE ALL ON ALL TABLES IN SCHEMA bluewave_core FROM anon;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA bluewave_core FROM anon;

GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA bluewave_core TO authenticated, service_role;
REVOKE UPDATE, DELETE ON
  bluewave_core.platform_audit_logs,
  bluewave_core.tenant_status_history,
  bluewave_core.product_status_history,
  bluewave_core.plan_change_history,
  bluewave_core.tenant_registration_request_history,
  bluewave_core.inquiry_history
FROM anon, authenticated;

GRANT SELECT ON
  bluewave_core.v_public_products,
  bluewave_core.v_public_plans,
  bluewave_core.v_public_customers
TO anon, authenticated;

REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON
  bluewave_core.v_public_products,
  bluewave_core.v_public_plans,
  bluewave_core.v_public_customers
FROM anon, authenticated;

GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA bluewave_core TO authenticated, service_role;

-- =============================================================================
-- 6. POSTGREST EXPOSURE CONFIGURATION
-- =============================================================================
DO $$
BEGIN
  EXECUTE $sql$ALTER ROLE authenticator SET pgrst.db_schemas = 'public, graphql_public, bluewave_core'$sql$;
EXCEPTION
  WHEN insufficient_privilege THEN
    RAISE NOTICE 'Skipping ALTER ROLE authenticator due to insufficient privilege; configure exposed schemas via Supabase API settings.';
END;
$$;

-- =============================================================================
-- 7. TRANSACTIONAL & IDEMPOTENT REGISTRATION APPROVAL / REJECTION RPCS
-- =============================================================================
CREATE OR REPLACE FUNCTION bluewave_core.actor_has_platform_permission(
  p_platform_user_id uuid,
  p_permission_code text
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = bluewave_core, public, extensions
AS $$
DECLARE
  v_active_user_id uuid;
  v_override_effect text;
BEGIN
  IF p_platform_user_id IS NULL OR p_permission_code IS NULL OR length(trim(p_permission_code)) = 0 THEN
    RETURN false;
  END IF;

  SELECT pu.id
  INTO v_active_user_id
  FROM bluewave_core.platform_users pu
  WHERE pu.id = p_platform_user_id
    AND pu.is_active = true
    AND pu.status = 'active'
    AND EXISTS (
      SELECT 1
      FROM bluewave_core.platform_user_roles pur
      JOIN bluewave_core.platform_roles pr ON pr.id = pur.role_id
      WHERE pur.platform_user_id = pu.id
        AND pr.is_active = true
    )
  LIMIT 1;

  IF v_active_user_id IS NULL THEN
    RETURN false;
  END IF;

  SELECT ov.effect
  INTO v_override_effect
  FROM bluewave_core.platform_user_permission_overrides ov
  JOIN bluewave_core.platform_permissions pp ON pp.id = ov.permission_id
  WHERE ov.platform_user_id = v_active_user_id
    AND pp.code = p_permission_code
    AND (ov.expires_at IS NULL OR ov.expires_at > now())
  LIMIT 1;

  IF v_override_effect = 'deny' THEN
    RETURN false;
  ELSIF v_override_effect = 'allow' THEN
    RETURN true;
  END IF;

  RETURN EXISTS (
    SELECT 1
    FROM bluewave_core.platform_user_roles pur
    JOIN bluewave_core.platform_roles pr ON pr.id = pur.role_id
    JOIN bluewave_core.platform_role_permissions prp ON prp.role_id = pr.id
    JOIN bluewave_core.platform_permissions pp ON pp.id = prp.permission_id
    WHERE pur.platform_user_id = v_active_user_id
      AND pr.is_active = true
      AND pp.code = p_permission_code
  );
END;
$$;
COMMENT ON FUNCTION bluewave_core.actor_has_platform_permission(uuid, text) IS 'Evaluates active platform_users + active roles + overrides for an explicit platform_user_id';

CREATE OR REPLACE FUNCTION bluewave_core.approve_tenant_registration(
  p_request_id uuid,
  p_actor_platform_user_id uuid,
  p_deployment_mode text DEFAULT 'manual_pending'
)
RETURNS TABLE (
  tenant_id uuid,
  tenant_code text,
  request_status text,
  was_already_approved boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = bluewave_core, public, extensions
AS $$
#variable_conflict use_column
DECLARE
  v_req bluewave_core.tenant_registration_requests%ROWTYPE;
  v_existing_tenant_code text;
  v_settings RECORD;
  v_tenant_id uuid;
  v_tenant_code text;
  v_base_slug text;
  v_slug text;
  v_mode text := COALESCE(NULLIF(trim(p_deployment_mode), ''), 'manual_pending');
BEGIN
  IF v_mode NOT IN ('manual_pending', 'shared_schema', 'dedicated_db') THEN
    RAISE EXCEPTION 'Invalid deployment mode: %', v_mode USING ERRCODE = '22023';
  END IF;

  IF auth.uid() IS NOT NULL AND NOT bluewave_core.has_platform_permission('registrations.approve') THEN
    RAISE EXCEPTION 'Permission registrations.approve is required (sys_admin only).' USING ERRCODE = '42501';
  END IF;

  IF NOT bluewave_core.actor_has_platform_permission(p_actor_platform_user_id, 'registrations.approve') THEN
    RAISE EXCEPTION 'Actor lacks active registrations.approve permission (sys_admin only).' USING ERRCODE = '42501';
  END IF;

  SELECT *
  INTO v_req
  FROM bluewave_core.tenant_registration_requests
  WHERE id = p_request_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Registration request % was not found.', p_request_id USING ERRCODE = 'P0002';
  END IF;

  IF v_req.status = 'approved' AND v_req.approved_tenant_id IS NOT NULL THEN
    SELECT t.tenant_code
    INTO v_existing_tenant_code
    FROM bluewave_core.tenants t
    WHERE t.id = v_req.approved_tenant_id;

    RETURN QUERY SELECT v_req.approved_tenant_id, v_existing_tenant_code, 'approved'::text, true;
    RETURN;
  END IF;

  IF v_req.status NOT IN ('pending', 'under_review') THEN
    RAISE EXCEPTION 'Registration request % cannot be approved from status %.', p_request_id, v_req.status
      USING ERRCODE = '22023';
  END IF;

  SELECT
    COALESCE(ps.default_currency_code, 'USD') AS default_currency_code,
    COALESCE(ps.default_timezone, 'UTC') AS default_timezone,
    COALESCE(ps.default_locale, 'en') AS default_locale
  INTO v_settings
  FROM bluewave_core.platform_settings ps
  WHERE ps.setting_key = 'default'
  LIMIT 1;

  v_tenant_code := 'BW-T-' || to_char(now(), 'YYYYMMDD') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));
  v_base_slug := trim(both '-' FROM regexp_replace(lower(v_req.company_name), '[^a-z0-9]+', '-', 'g'));
  IF v_base_slug = '' THEN
    v_base_slug := 'tenant';
  END IF;
  v_slug := left(v_base_slug, 48) || '-' || lower(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));

  INSERT INTO bluewave_core.tenants (
    tenant_code,
    slug,
    company_name,
    legal_name,
    email,
    phone,
    country_id,
    timezone,
    default_currency_code,
    owner_name,
    owner_email,
    status,
    is_public_reference,
    public_reference_opted_out,
    registered_at
  )
  VALUES (
    v_tenant_code,
    v_slug,
    v_req.company_name,
    v_req.company_name,
    lower(v_req.email),
    v_req.phone,
    v_req.country_id,
    COALESCE(v_settings.default_timezone, 'UTC'),
    COALESCE(v_settings.default_currency_code, 'USD'),
    v_req.contact_name,
    lower(v_req.email),
    'onboarding',
    false,
    false,
    v_req.created_at
  )
  RETURNING id INTO v_tenant_id;

  INSERT INTO bluewave_core.tenant_settings (
    tenant_id,
    locale,
    invoice_email,
    auto_renew_enabled,
    allow_marketing_showcase
  )
  VALUES (
    v_tenant_id,
    COALESCE(v_settings.default_locale, 'en'),
    lower(v_req.email),
    true,
    false
  );

  INSERT INTO bluewave_core.tenant_contacts (
    tenant_id,
    full_name,
    email,
    phone,
    role_title,
    is_primary_owner,
    is_billing_contact,
    is_technical_contact
  )
  VALUES (
    v_tenant_id,
    v_req.contact_name,
    lower(v_req.email),
    v_req.phone,
    'Primary Owner',
    true,
    true,
    true
  );

  INSERT INTO bluewave_core.tenant_deployments (
    tenant_id,
    deployment_mode,
    provision_status,
    provisioned_at
  )
  VALUES (
    v_tenant_id,
    v_mode,
    CASE WHEN v_mode = 'shared_schema' THEN 'active' ELSE 'pending' END,
    CASE WHEN v_mode = 'shared_schema' THEN now() ELSE NULL END
  );

  INSERT INTO bluewave_core.tenant_business_activities (
    tenant_id,
    business_activity_id,
    is_primary
  )
  SELECT
    v_tenant_id,
    rra.business_activity_id,
    (row_number() OVER (ORDER BY rra.created_at ASC, rra.business_activity_id ASC) = 1)
  FROM bluewave_core.tenant_registration_request_activities rra
  WHERE rra.request_id = p_request_id
  ON CONFLICT (tenant_id, business_activity_id) DO NOTHING;

  INSERT INTO bluewave_core.tenant_products (
    tenant_id,
    product_id,
    status,
    enabled_at
  )
  SELECT
    v_tenant_id,
    rrp.product_id,
    'enabled',
    now()
  FROM bluewave_core.tenant_registration_request_products rrp
  WHERE rrp.request_id = p_request_id
  ON CONFLICT (tenant_id, product_id) DO NOTHING;

  INSERT INTO bluewave_core.tenant_onboarding_steps (
    tenant_id,
    step_code,
    title,
    status,
    step_order
  )
  VALUES
    (v_tenant_id, 'company_profile', 'Verify company profile & tax details', 'pending', 1),
    (v_tenant_id, 'products_activation', 'Confirm enabled products & modules', 'pending', 2),
    (v_tenant_id, 'billing_setup', 'Configure subscription plan & billing contacts', 'pending', 3),
    (v_tenant_id, 'workspace_launch', 'Complete deployment & workspace handover', 'pending', 4)
  ON CONFLICT (tenant_id, step_code) DO NOTHING;

  INSERT INTO bluewave_core.tenant_status_history (
    tenant_id,
    from_status,
    to_status,
    reason,
    changed_by
  )
  VALUES (
    v_tenant_id,
    NULL,
    'onboarding',
    'Provisioned via sys_admin approval of registration request ' || v_req.request_code,
    p_actor_platform_user_id
  );

  UPDATE bluewave_core.tenant_registration_requests
  SET
    status = 'approved',
    reviewed_by = p_actor_platform_user_id,
    reviewed_at = now(),
    approved_tenant_id = v_tenant_id
  WHERE id = p_request_id;

  INSERT INTO bluewave_core.tenant_registration_request_history (
    request_id,
    from_status,
    to_status,
    note,
    changed_by
  )
  VALUES (
    p_request_id,
    v_req.status,
    'approved',
    'Approved and provisioned tenant ' || v_tenant_code || ' (' || v_mode || ')',
    p_actor_platform_user_id
  );

  RETURN QUERY SELECT v_tenant_id, v_tenant_code, 'approved'::text, false;
END;
$$;
COMMENT ON FUNCTION bluewave_core.approve_tenant_registration(uuid, uuid, text) IS 'Transactional idempotent sys_admin-only approval RPC provisioning tenant, contacts, onboarding, deployment, and products';

CREATE OR REPLACE FUNCTION bluewave_core.reject_tenant_registration(
  p_request_id uuid,
  p_actor_platform_user_id uuid,
  p_rejection_reason text
)
RETURNS TABLE (
  request_id uuid,
  request_status text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = bluewave_core, public, extensions
AS $$
#variable_conflict use_column
DECLARE
  v_req bluewave_core.tenant_registration_requests%ROWTYPE;
  v_reason text := trim(COALESCE(p_rejection_reason, ''));
BEGIN
  IF auth.uid() IS NOT NULL AND NOT bluewave_core.has_platform_permission('registrations.reject') THEN
    RAISE EXCEPTION 'Permission registrations.reject is required (sys_admin only).' USING ERRCODE = '42501';
  END IF;

  IF NOT bluewave_core.actor_has_platform_permission(p_actor_platform_user_id, 'registrations.reject') THEN
    RAISE EXCEPTION 'Actor lacks active registrations.reject permission (sys_admin only).' USING ERRCODE = '42501';
  END IF;

  IF length(v_reason) = 0 THEN
    RAISE EXCEPTION 'Rejection reason is required.' USING ERRCODE = '22023';
  END IF;

  SELECT *
  INTO v_req
  FROM bluewave_core.tenant_registration_requests
  WHERE id = p_request_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Registration request % was not found.', p_request_id USING ERRCODE = 'P0002';
  END IF;

  IF v_req.status NOT IN ('pending', 'under_review') THEN
    RAISE EXCEPTION 'Registration request % cannot be rejected from status %.', p_request_id, v_req.status
      USING ERRCODE = '22023';
  END IF;

  UPDATE bluewave_core.tenant_registration_requests
  SET
    status = 'rejected',
    rejection_reason = v_reason,
    reviewed_by = p_actor_platform_user_id,
    reviewed_at = now()
  WHERE id = p_request_id;

  INSERT INTO bluewave_core.tenant_registration_request_history (
    request_id,
    from_status,
    to_status,
    note,
    changed_by
  )
  VALUES (
    p_request_id,
    v_req.status,
    'rejected',
    v_reason,
    p_actor_platform_user_id
  );

  RETURN QUERY SELECT p_request_id, 'rejected'::text;
END;
$$;
COMMENT ON FUNCTION bluewave_core.reject_tenant_registration(uuid, uuid, text) IS 'Transactional sys_admin-only rejection RPC requiring non-empty rejection reason';

REVOKE ALL ON FUNCTION bluewave_core.actor_has_platform_permission(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION bluewave_core.approve_tenant_registration(uuid, uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION bluewave_core.reject_tenant_registration(uuid, uuid, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION bluewave_core.actor_has_platform_permission(uuid, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION bluewave_core.approve_tenant_registration(uuid, uuid, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION bluewave_core.reject_tenant_registration(uuid, uuid, text) TO authenticated, service_role;

-- =============================================================================
-- 8. ENTITLEMENTS INDEXES, RLS POLICIES & resolve_tenant_entitlements() RPC
-- =============================================================================
CREATE INDEX IF NOT EXISTS idx_tenant_addons_tenant_status
  ON bluewave_core.tenant_addons (tenant_id, status);

CREATE INDEX IF NOT EXISTS idx_tenant_entitlements_tenant_code
  ON bluewave_core.tenant_entitlements (tenant_id, feature_code);

CREATE INDEX IF NOT EXISTS idx_tenant_overrides_active
  ON bluewave_core.tenant_entitlement_overrides (tenant_id, feature_id, starts_at, expires_at)
  WHERE revoked_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_entitlement_history_tenant
  ON bluewave_core.entitlement_history (tenant_id, created_at DESC);

ALTER TABLE bluewave_core.tenant_addons ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.tenant_addons FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_addons_select ON bluewave_core.tenant_addons;
DROP POLICY IF EXISTS tenant_addons_write ON bluewave_core.tenant_addons;
CREATE POLICY tenant_addons_select ON bluewave_core.tenant_addons
  FOR SELECT TO authenticated
  USING (
    bluewave_core.has_platform_permission('subscriptions.view')
    OR bluewave_core.has_platform_permission('tenants.view')
  );
CREATE POLICY tenant_addons_write ON bluewave_core.tenant_addons
  FOR ALL TO authenticated
  USING (
    bluewave_core.has_platform_permission('subscriptions.manage')
    OR bluewave_core.has_platform_permission('features.manage')
  )
  WITH CHECK (
    bluewave_core.has_platform_permission('subscriptions.manage')
    OR bluewave_core.has_platform_permission('features.manage')
  );

ALTER TABLE bluewave_core.tenant_entitlements ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.tenant_entitlements FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_entitlements_select ON bluewave_core.tenant_entitlements;
DROP POLICY IF EXISTS tenant_entitlements_write ON bluewave_core.tenant_entitlements;
CREATE POLICY tenant_entitlements_select ON bluewave_core.tenant_entitlements
  FOR SELECT TO authenticated
  USING (
    bluewave_core.has_platform_permission('subscriptions.view')
    OR bluewave_core.has_platform_permission('features.view')
    OR bluewave_core.has_platform_permission('tenants.view')
  );
CREATE POLICY tenant_entitlements_write ON bluewave_core.tenant_entitlements
  FOR ALL TO authenticated
  USING (
    bluewave_core.has_platform_permission('features.override')
    OR bluewave_core.has_platform_permission('subscriptions.manage')
  )
  WITH CHECK (
    bluewave_core.has_platform_permission('features.override')
    OR bluewave_core.has_platform_permission('subscriptions.manage')
  );

ALTER TABLE bluewave_core.tenant_entitlement_overrides ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.tenant_entitlement_overrides FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_overrides_select ON bluewave_core.tenant_entitlement_overrides;
DROP POLICY IF EXISTS tenant_overrides_write ON bluewave_core.tenant_entitlement_overrides;
CREATE POLICY tenant_overrides_select ON bluewave_core.tenant_entitlement_overrides
  FOR SELECT TO authenticated
  USING (
    bluewave_core.has_platform_permission('features.view')
    OR bluewave_core.has_platform_permission('subscriptions.view')
  );
CREATE POLICY tenant_overrides_write ON bluewave_core.tenant_entitlement_overrides
  FOR ALL TO authenticated
  USING (bluewave_core.has_platform_permission('features.override'))
  WITH CHECK (bluewave_core.has_platform_permission('features.override'));

ALTER TABLE bluewave_core.entitlement_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.entitlement_history FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS entitlement_history_select ON bluewave_core.entitlement_history;
DROP POLICY IF EXISTS entitlement_history_insert ON bluewave_core.entitlement_history;
CREATE POLICY entitlement_history_select ON bluewave_core.entitlement_history
  FOR SELECT TO authenticated
  USING (
    bluewave_core.has_platform_permission('features.view')
    OR bluewave_core.has_platform_permission('subscriptions.view')
  );
CREATE POLICY entitlement_history_insert ON bluewave_core.entitlement_history
  FOR INSERT TO authenticated
  WITH CHECK (
    bluewave_core.has_platform_permission('features.override')
    OR bluewave_core.has_platform_permission('subscriptions.manage')
  );

REVOKE ALL ON
  bluewave_core.tenant_addons,
  bluewave_core.tenant_entitlements,
  bluewave_core.tenant_entitlement_overrides,
  bluewave_core.entitlement_history
FROM anon;

GRANT SELECT, INSERT, UPDATE, DELETE ON
  bluewave_core.tenant_addons,
  bluewave_core.tenant_entitlements,
  bluewave_core.tenant_entitlement_overrides,
  bluewave_core.entitlement_history
TO authenticated, service_role;

REVOKE UPDATE, DELETE ON bluewave_core.entitlement_history FROM anon, authenticated;

CREATE OR REPLACE FUNCTION bluewave_core.resolve_tenant_entitlements(p_tenant_id uuid)
RETURNS TABLE (
  feature_id uuid,
  feature_code text,
  value_type text,
  is_enabled boolean,
  limit_value numeric,
  is_unlimited boolean,
  tier_value text,
  source text,
  override_expires_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = bluewave_core, public, extensions
AS $$
#variable_conflict use_column
DECLARE
  v_tenant_status text;
  v_plan_version_id uuid;
  v_has_subscriptions boolean := (to_regclass('bluewave_core.subscriptions') IS NOT NULL);
BEGIN
  SELECT t.status
  INTO v_tenant_status
  FROM bluewave_core.tenants t
  WHERE t.id = p_tenant_id
    AND t.deleted_at IS NULL;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Tenant % not found.', p_tenant_id USING ERRCODE = 'P0002';
  END IF;

  IF v_has_subscriptions AND v_tenant_status IN ('onboarding', 'trial', 'active', 'past_due') THEN
    EXECUTE $q$
      SELECT s.plan_version_id
      FROM bluewave_core.subscriptions s
      WHERE s.tenant_id = $1
        AND s.is_primary = true
        AND (
          s.status IN ('trialing', 'active')
          OR (s.status = 'past_due' AND (s.grace_until IS NULL OR s.grace_until >= now()))
        )
      ORDER BY s.created_at DESC
      LIMIT 1
    $q$
    INTO v_plan_version_id
    USING p_tenant_id;
  END IF;

  RETURN QUERY
  WITH active_overrides AS (
    SELECT DISTINCT ON (ov.feature_id)
      ov.feature_id,
      ov.override_is_enabled,
      ov.override_limit_value,
      ov.override_is_unlimited,
      ov.expires_at
    FROM bluewave_core.tenant_entitlement_overrides ov
    WHERE ov.tenant_id = p_tenant_id
      AND ov.revoked_at IS NULL
      AND ov.starts_at <= now()
      AND (ov.expires_at IS NULL OR ov.expires_at > now())
    ORDER BY ov.feature_id, ov.created_at DESC
  ),
  addon_sums AS (
    SELECT
      pa.feature_id,
      SUM(COALESCE(pa.quantity_increment, 0) * ta.quantity) AS total_increment,
      BOOL_OR(true) AS has_addon
    FROM bluewave_core.tenant_addons ta
    JOIN bluewave_core.plan_addons pa ON pa.id = ta.addon_id
    WHERE ta.tenant_id = p_tenant_id
      AND ta.status = 'active'
      AND pa.is_active = true
      AND pa.feature_id IS NOT NULL
    GROUP BY pa.feature_id
  ),
  computed AS (
    SELECT
      f.id AS f_id,
      f.code AS f_code,
      f.value_type AS f_type,
      CASE
        WHEN v_tenant_status NOT IN ('onboarding', 'trial', 'active', 'past_due') THEN false
        WHEN ao.feature_id IS NOT NULL AND ao.override_is_enabled IS NOT NULL THEN ao.override_is_enabled
        WHEN v_plan_version_id IS NOT NULL AND COALESCE(pf.is_enabled, false) THEN true
        WHEN ads.has_addon THEN true
        ELSE false
      END AS eff_enabled,
      CASE
        WHEN v_tenant_status NOT IN ('onboarding', 'trial', 'active', 'past_due') THEN NULL::numeric
        WHEN ao.feature_id IS NOT NULL AND COALESCE(ao.override_is_unlimited, false) THEN NULL::numeric
        WHEN ao.feature_id IS NOT NULL AND ao.override_limit_value IS NOT NULL THEN ao.override_limit_value
        WHEN v_plan_version_id IS NOT NULL AND COALESCE(pl.is_unlimited, false) THEN NULL::numeric
        WHEN v_plan_version_id IS NOT NULL AND pl.limit_value IS NOT NULL THEN pl.limit_value + COALESCE(ads.total_increment, 0)
        WHEN ads.has_addon AND ads.total_increment > 0 THEN ads.total_increment
        ELSE NULL::numeric
      END AS eff_limit,
      CASE
        WHEN v_tenant_status NOT IN ('onboarding', 'trial', 'active', 'past_due') THEN false
        WHEN ao.feature_id IS NOT NULL AND ao.override_is_unlimited IS NOT NULL THEN ao.override_is_unlimited
        WHEN v_plan_version_id IS NOT NULL THEN COALESCE(pl.is_unlimited, false)
        ELSE false
      END AS eff_unlimited,
      CASE
        WHEN v_tenant_status NOT IN ('onboarding', 'trial', 'active', 'past_due') THEN NULL::text
        WHEN v_plan_version_id IS NOT NULL THEN pf.tier_value
        ELSE NULL::text
      END AS eff_tier,
      CASE
        WHEN v_tenant_status NOT IN ('onboarding', 'trial', 'active', 'past_due') THEN 'disabled'::text
        WHEN ao.feature_id IS NOT NULL THEN 'override'::text
        WHEN ads.has_addon AND (pf.feature_id IS NULL OR NOT COALESCE(pf.is_enabled, false) OR COALESCE(ads.total_increment, 0) > 0) THEN 'addon'::text
        WHEN v_plan_version_id IS NOT NULL AND (pf.feature_id IS NOT NULL OR pl.feature_id IS NOT NULL) THEN 'plan'::text
        ELSE 'disabled'::text
      END AS eff_source,
      ao.expires_at AS eff_override_expires_at
    FROM bluewave_core.features f
    LEFT JOIN bluewave_core.plan_features pf
      ON pf.plan_version_id = v_plan_version_id AND pf.feature_id = f.id
    LEFT JOIN bluewave_core.plan_limits pl
      ON pl.plan_version_id = v_plan_version_id AND pl.feature_id = f.id
    LEFT JOIN addon_sums ads
      ON ads.feature_id = f.id
    LEFT JOIN active_overrides ao
      ON ao.feature_id = f.id
    WHERE f.is_active = true
  )
  SELECT
    c.f_id,
    c.f_code,
    c.f_type,
    c.eff_enabled,
    c.eff_limit,
    c.eff_unlimited,
    c.eff_tier,
    c.eff_source,
    c.eff_override_expires_at
  FROM computed c
  ORDER BY c.f_code;
END;
$$;
COMMENT ON FUNCTION bluewave_core.resolve_tenant_entitlements(uuid) IS 'Resolves effective tenant feature entitlements combining tenant status, plan version, add-ons, and active overrides';

REVOKE ALL ON FUNCTION bluewave_core.resolve_tenant_entitlements(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION bluewave_core.resolve_tenant_entitlements(uuid) TO authenticated, service_role;

-- =============================================================================
-- 9. SUBSCRIPTIONS, BILLING, COUPONS, TAXES & PAYMENTS RLS, TRIGGERS & RPC (PHASE 8)
-- =============================================================================
CREATE INDEX IF NOT EXISTS idx_subscriptions_tenant_status
  ON bluewave_core.subscriptions (tenant_id, status);
CREATE INDEX IF NOT EXISTS idx_subscription_items_sub
  ON bluewave_core.subscription_items (subscription_id);
CREATE INDEX IF NOT EXISTS idx_invoices_tenant_status
  ON bluewave_core.invoices (tenant_id, status, issued_at DESC);
CREATE INDEX IF NOT EXISTS idx_invoices_sub
  ON bluewave_core.invoices (subscription_id);
CREATE INDEX IF NOT EXISTS idx_invoice_lines_invoice
  ON bluewave_core.invoice_lines (invoice_id);
CREATE INDEX IF NOT EXISTS idx_payments_tenant_status
  ON bluewave_core.payments (tenant_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_payment_allocations_invoice
  ON bluewave_core.payment_allocations (invoice_id);
CREATE INDEX IF NOT EXISTS idx_payment_allocations_payment
  ON bluewave_core.payment_allocations (payment_id);

-- RLS for 0009 subscriptions family
DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'subscriptions', 'subscription_items', 'subscription_changes',
    'subscription_schedules', 'subscription_trials', 'subscription_cancellations',
    'subscription_pauses', 'subscription_discounts'
  ] LOOP
    EXECUTE format('ALTER TABLE bluewave_core.%I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('ALTER TABLE bluewave_core.%I FORCE ROW LEVEL SECURITY', tbl);
    EXECUTE format('DROP POLICY IF EXISTS %I_select ON bluewave_core.%I', tbl, tbl);
    EXECUTE format('DROP POLICY IF EXISTS %I_write ON bluewave_core.%I', tbl, tbl);
    EXECUTE format(
      'CREATE POLICY %I_select ON bluewave_core.%I FOR SELECT TO authenticated USING (bluewave_core.has_platform_permission(''subscriptions.view'') OR bluewave_core.has_platform_permission(''tenants.view''))',
      tbl, tbl
    );
    EXECUTE format(
      'CREATE POLICY %I_write ON bluewave_core.%I FOR ALL TO authenticated USING (bluewave_core.has_platform_permission(''subscriptions.manage'')) WITH CHECK (bluewave_core.has_platform_permission(''subscriptions.manage''))',
      tbl, tbl
    );
  END LOOP;
END;
$$;

ALTER TABLE bluewave_core.subscription_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.subscription_history FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS subscription_history_select ON bluewave_core.subscription_history;
DROP POLICY IF EXISTS subscription_history_insert ON bluewave_core.subscription_history;
CREATE POLICY subscription_history_select ON bluewave_core.subscription_history
  FOR SELECT TO authenticated
  USING (bluewave_core.has_platform_permission('subscriptions.view'));
CREATE POLICY subscription_history_insert ON bluewave_core.subscription_history
  FOR INSERT TO authenticated
  WITH CHECK (bluewave_core.has_platform_permission('subscriptions.manage'));

-- RLS for 0014 coupons & 0015 tax configuration
ALTER TABLE bluewave_core.coupons ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.coupons FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS coupons_select ON bluewave_core.coupons;
DROP POLICY IF EXISTS coupons_write ON bluewave_core.coupons;
CREATE POLICY coupons_select ON bluewave_core.coupons
  FOR SELECT TO authenticated
  USING (
    bluewave_core.has_platform_permission('plans.view')
    OR bluewave_core.has_platform_permission('subscriptions.view')
    OR bluewave_core.has_platform_permission('invoices.view')
  );
CREATE POLICY coupons_write ON bluewave_core.coupons
  FOR ALL TO authenticated
  USING (
    bluewave_core.has_platform_permission('plans.update')
    OR bluewave_core.has_platform_permission('invoices.manage')
  )
  WITH CHECK (
    bluewave_core.has_platform_permission('plans.update')
    OR bluewave_core.has_platform_permission('invoices.manage')
  );

ALTER TABLE bluewave_core.coupon_redemptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.coupon_redemptions FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS coupon_redemptions_select ON bluewave_core.coupon_redemptions;
DROP POLICY IF EXISTS coupon_redemptions_insert ON bluewave_core.coupon_redemptions;
CREATE POLICY coupon_redemptions_select ON bluewave_core.coupon_redemptions
  FOR SELECT TO authenticated
  USING (
    bluewave_core.has_platform_permission('subscriptions.view')
    OR bluewave_core.has_platform_permission('invoices.view')
  );
CREATE POLICY coupon_redemptions_insert ON bluewave_core.coupon_redemptions
  FOR INSERT TO authenticated
  WITH CHECK (
    bluewave_core.has_platform_permission('subscriptions.manage')
    OR bluewave_core.has_platform_permission('invoices.create')
  );

DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['tax_jurisdictions', 'tax_rates'] LOOP
    EXECUTE format('ALTER TABLE bluewave_core.%I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('ALTER TABLE bluewave_core.%I FORCE ROW LEVEL SECURITY', tbl);
    EXECUTE format('DROP POLICY IF EXISTS %I_select ON bluewave_core.%I', tbl, tbl);
    EXECUTE format('DROP POLICY IF EXISTS %I_write ON bluewave_core.%I', tbl, tbl);
    EXECUTE format(
      'CREATE POLICY %I_select ON bluewave_core.%I FOR SELECT TO authenticated USING (bluewave_core.is_active_platform_user())',
      tbl, tbl
    );
    EXECUTE format(
      'CREATE POLICY %I_write ON bluewave_core.%I FOR ALL TO authenticated USING (bluewave_core.has_platform_permission(''settings.update'')) WITH CHECK (bluewave_core.has_platform_permission(''settings.update''))',
      tbl, tbl
    );
  END LOOP;
END;
$$;

-- RLS for 0011 billing & invoices
DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'billing_customers', 'billing_profiles', 'invoice_sequences',
    'invoices', 'invoice_lines', 'invoice_taxes', 'invoice_line_taxes',
    'invoice_adjustments', 'credit_notes', 'credit_note_lines',
    'invoice_events', 'billing_documents'
  ] LOOP
    EXECUTE format('ALTER TABLE bluewave_core.%I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('ALTER TABLE bluewave_core.%I FORCE ROW LEVEL SECURITY', tbl);
    EXECUTE format('DROP POLICY IF EXISTS %I_select ON bluewave_core.%I', tbl, tbl);
    EXECUTE format('DROP POLICY IF EXISTS %I_write ON bluewave_core.%I', tbl, tbl);
    EXECUTE format(
      'CREATE POLICY %I_select ON bluewave_core.%I FOR SELECT TO authenticated USING (bluewave_core.has_platform_permission(''invoices.view''))',
      tbl, tbl
    );
    EXECUTE format(
      'CREATE POLICY %I_write ON bluewave_core.%I FOR ALL TO authenticated USING (bluewave_core.has_platform_permission(''invoices.manage'') OR bluewave_core.has_platform_permission(''invoices.create'') OR bluewave_core.has_platform_permission(''invoices.finalize'') OR bluewave_core.has_platform_permission(''credit_notes.issue'')) WITH CHECK (bluewave_core.has_platform_permission(''invoices.manage'') OR bluewave_core.has_platform_permission(''invoices.create'') OR bluewave_core.has_platform_permission(''invoices.finalize'') OR bluewave_core.has_platform_permission(''credit_notes.issue''))',
      tbl, tbl
    );
  END LOOP;
END;
$$;

-- RLS for 0012 payments
DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'payment_providers', 'payment_provider_accounts', 'payment_methods',
    'tenant_payment_methods', 'payments', 'payment_transactions',
    'payment_allocations', 'refunds', 'payment_webhook_events'
  ] LOOP
    EXECUTE format('ALTER TABLE bluewave_core.%I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('ALTER TABLE bluewave_core.%I FORCE ROW LEVEL SECURITY', tbl);
    EXECUTE format('DROP POLICY IF EXISTS %I_select ON bluewave_core.%I', tbl, tbl);
    EXECUTE format('DROP POLICY IF EXISTS %I_write ON bluewave_core.%I', tbl, tbl);
    EXECUTE format(
      'CREATE POLICY %I_select ON bluewave_core.%I FOR SELECT TO authenticated USING (bluewave_core.has_platform_permission(''payments.view''))',
      tbl, tbl
    );
    EXECUTE format(
      'CREATE POLICY %I_write ON bluewave_core.%I FOR ALL TO authenticated USING (bluewave_core.has_platform_permission(''payments.record'') OR bluewave_core.has_platform_permission(''payments.reconcile'') OR bluewave_core.has_platform_permission(''payments.refund'')) WITH CHECK (bluewave_core.has_platform_permission(''payments.record'') OR bluewave_core.has_platform_permission(''payments.reconcile'') OR bluewave_core.has_platform_permission(''payments.refund''))',
      tbl, tbl
    );
  END LOOP;
END;
$$;

REVOKE ALL ON
  bluewave_core.subscriptions, bluewave_core.subscription_items, bluewave_core.subscription_history,
  bluewave_core.subscription_changes, bluewave_core.subscription_schedules, bluewave_core.subscription_trials,
  bluewave_core.subscription_cancellations, bluewave_core.subscription_pauses, bluewave_core.subscription_discounts,
  bluewave_core.coupons, bluewave_core.coupon_redemptions, bluewave_core.tax_jurisdictions, bluewave_core.tax_rates,
  bluewave_core.billing_customers, bluewave_core.billing_profiles, bluewave_core.invoice_sequences,
  bluewave_core.invoices, bluewave_core.invoice_lines, bluewave_core.invoice_taxes,
  bluewave_core.invoice_line_taxes, bluewave_core.invoice_adjustments, bluewave_core.credit_notes,
  bluewave_core.credit_note_lines, bluewave_core.invoice_events, bluewave_core.billing_documents,
  bluewave_core.payment_providers, bluewave_core.payment_provider_accounts, bluewave_core.payment_methods,
  bluewave_core.tenant_payment_methods, bluewave_core.payments, bluewave_core.payment_transactions,
  bluewave_core.payment_allocations, bluewave_core.refunds, bluewave_core.payment_webhook_events
FROM anon;

GRANT SELECT, INSERT, UPDATE, DELETE ON
  bluewave_core.subscriptions, bluewave_core.subscription_items, bluewave_core.subscription_history,
  bluewave_core.subscription_changes, bluewave_core.subscription_schedules, bluewave_core.subscription_trials,
  bluewave_core.subscription_cancellations, bluewave_core.subscription_pauses, bluewave_core.subscription_discounts,
  bluewave_core.coupons, bluewave_core.coupon_redemptions, bluewave_core.tax_jurisdictions, bluewave_core.tax_rates,
  bluewave_core.billing_customers, bluewave_core.billing_profiles, bluewave_core.invoice_sequences,
  bluewave_core.invoices, bluewave_core.invoice_lines, bluewave_core.invoice_taxes,
  bluewave_core.invoice_line_taxes, bluewave_core.invoice_adjustments, bluewave_core.credit_notes,
  bluewave_core.credit_note_lines, bluewave_core.invoice_events, bluewave_core.billing_documents,
  bluewave_core.payment_providers, bluewave_core.payment_provider_accounts, bluewave_core.payment_methods,
  bluewave_core.tenant_payment_methods, bluewave_core.payments, bluewave_core.payment_transactions,
  bluewave_core.payment_allocations, bluewave_core.refunds, bluewave_core.payment_webhook_events
TO authenticated, service_role;

REVOKE UPDATE, DELETE ON
  bluewave_core.subscription_history,
  bluewave_core.invoice_events,
  bluewave_core.payment_transactions
FROM anon, authenticated;

-- Immutability trigger functions (T073)
CREATE OR REPLACE FUNCTION bluewave_core.enforce_finalized_invoice_immutability()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = bluewave_core, public
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.finalized_at IS NOT NULL THEN
      RAISE EXCEPTION 'Finalized invoice % cannot be deleted.', OLD.id USING ERRCODE = '42501';
    END IF;
    RETURN OLD;
  END IF;

  IF OLD.finalized_at IS NOT NULL THEN
    -- Only payment settlement / overdue / void transitions are permitted after finalization
    IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
       OR NEW.billing_customer_id IS DISTINCT FROM OLD.billing_customer_id
       OR NEW.invoice_number IS DISTINCT FROM OLD.invoice_number
       OR NEW.invoice_type IS DISTINCT FROM OLD.invoice_type
       OR NEW.currency_code IS DISTINCT FROM OLD.currency_code
       OR NEW.subtotal_amount IS DISTINCT FROM OLD.subtotal_amount
       OR NEW.discount_amount IS DISTINCT FROM OLD.discount_amount
       OR NEW.tax_amount IS DISTINCT FROM OLD.tax_amount
       OR NEW.total_amount IS DISTINCT FROM OLD.total_amount
       OR NEW.issued_at IS DISTINCT FROM OLD.issued_at
       OR NEW.finalized_at IS DISTINCT FROM OLD.finalized_at
       OR NEW.billing_snapshot IS DISTINCT FROM OLD.billing_snapshot THEN
      RAISE EXCEPTION 'Finalized invoice % financial fields and snapshot are immutable.', OLD.id
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_invoices_finalized_immutable ON bluewave_core.invoices;
CREATE TRIGGER trg_invoices_finalized_immutable
  BEFORE UPDATE OR DELETE ON bluewave_core.invoices
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.enforce_finalized_invoice_immutability();

CREATE OR REPLACE FUNCTION bluewave_core.enforce_finalized_invoice_line_immutability()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = bluewave_core, public
AS $$
DECLARE
  v_invoice_id uuid;
  v_finalized_at timestamptz;
BEGIN
  v_invoice_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.invoice_id ELSE NEW.invoice_id END;
  SELECT finalized_at INTO v_finalized_at
  FROM bluewave_core.invoices
  WHERE id = v_invoice_id;

  IF v_finalized_at IS NOT NULL THEN
    RAISE EXCEPTION 'Cannot % % on finalized invoice %.', TG_OP, TG_TABLE_NAME, v_invoice_id
      USING ERRCODE = '42501';
  END IF;

  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;

DROP TRIGGER IF EXISTS trg_invoice_lines_finalized_immutable ON bluewave_core.invoice_lines;
CREATE TRIGGER trg_invoice_lines_finalized_immutable
  BEFORE INSERT OR UPDATE OR DELETE ON bluewave_core.invoice_lines
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.enforce_finalized_invoice_line_immutability();

DROP TRIGGER IF EXISTS trg_invoice_taxes_finalized_immutable ON bluewave_core.invoice_taxes;
CREATE TRIGGER trg_invoice_taxes_finalized_immutable
  BEFORE INSERT OR UPDATE OR DELETE ON bluewave_core.invoice_taxes
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.enforce_finalized_invoice_line_immutability();

CREATE OR REPLACE FUNCTION bluewave_core.enforce_credit_note_immutability()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = bluewave_core, public
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.issued_at IS NOT NULL THEN
      RAISE EXCEPTION 'Issued credit note % cannot be deleted.', OLD.id USING ERRCODE = '42501';
    END IF;
    RETURN OLD;
  END IF;

  IF OLD.issued_at IS NOT NULL THEN
    IF NEW.credit_note_number IS DISTINCT FROM OLD.credit_note_number
       OR NEW.invoice_id IS DISTINCT FROM OLD.invoice_id
       OR NEW.subtotal_amount IS DISTINCT FROM OLD.subtotal_amount
       OR NEW.tax_amount IS DISTINCT FROM OLD.tax_amount
       OR NEW.total_amount IS DISTINCT FROM OLD.total_amount
       OR NEW.reason IS DISTINCT FROM OLD.reason
       OR NEW.issued_at IS DISTINCT FROM OLD.issued_at THEN
      RAISE EXCEPTION 'Issued credit note % amounts and reason are immutable.', OLD.id
        USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_credit_notes_immutable ON bluewave_core.credit_notes;
CREATE TRIGGER trg_credit_notes_immutable
  BEFORE UPDATE OR DELETE ON bluewave_core.credit_notes
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.enforce_credit_note_immutability();

CREATE OR REPLACE FUNCTION bluewave_core.enforce_settled_payment_immutability()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = bluewave_core, public
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status IN ('succeeded', 'partially_refunded', 'refunded') THEN
      RAISE EXCEPTION 'Settled payment % cannot be deleted.', OLD.id USING ERRCODE = '42501';
    END IF;
    RETURN OLD;
  END IF;

  IF OLD.status IN ('succeeded', 'partially_refunded', 'refunded') THEN
    IF NEW.payment_number IS DISTINCT FROM OLD.payment_number
       OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
       OR NEW.currency_code IS DISTINCT FROM OLD.currency_code
       OR NEW.amount IS DISTINCT FROM OLD.amount THEN
      RAISE EXCEPTION 'Settled payment % core amount and currency are immutable.', OLD.id
        USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_payments_settled_immutable ON bluewave_core.payments;
CREATE TRIGGER trg_payments_settled_immutable
  BEFORE UPDATE OR DELETE ON bluewave_core.payments
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.enforce_settled_payment_immutability();

-- finalize_invoice(uuid, uuid) RPC (T073)
CREATE OR REPLACE FUNCTION bluewave_core.finalize_invoice(
  p_invoice_id uuid,
  p_actor_platform_user_id uuid
)
RETURNS TABLE (
  invoice_id uuid,
  invoice_number text,
  status text,
  total_amount numeric,
  was_already_finalized boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = bluewave_core, public, extensions
AS $$
#variable_conflict use_column
DECLARE
  v_inv bluewave_core.invoices%ROWTYPE;
  v_subtotal numeric(18, 4) := 0;
  v_discount numeric(18, 4) := 0;
  v_tax numeric(18, 4) := 0;
  v_total numeric(18, 4) := 0;
  v_prefix text := 'BW-INV-';
  v_due_days int := 14;
  v_year int := extract(year FROM now())::int;
  v_next_num bigint;
  v_inv_number text;
  v_snapshot jsonb;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT bluewave_core.has_platform_permission('invoices.finalize') THEN
    RAISE EXCEPTION 'Permission invoices.finalize is required.' USING ERRCODE = '42501';
  END IF;

  IF NOT bluewave_core.actor_has_platform_permission(p_actor_platform_user_id, 'invoices.finalize') THEN
    RAISE EXCEPTION 'Actor lacks active invoices.finalize permission.' USING ERRCODE = '42501';
  END IF;

  SELECT *
  INTO v_inv
  FROM bluewave_core.invoices
  WHERE id = p_invoice_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invoice % not found.', p_invoice_id USING ERRCODE = 'P0002';
  END IF;

  IF v_inv.finalized_at IS NOT NULL THEN
    RETURN QUERY SELECT v_inv.id, v_inv.invoice_number, v_inv.status, v_inv.total_amount, true;
    RETURN;
  END IF;

  IF v_inv.status <> 'draft' THEN
    RAISE EXCEPTION 'Only draft invoices can be finalized (current status: %).', v_inv.status
      USING ERRCODE = '22023';
  END IF;

  SELECT
    COALESCE(SUM(CASE WHEN il.line_total >= 0 THEN il.quantity * il.unit_amount ELSE 0 END), 0),
    COALESCE(SUM(il.discount_amount + CASE WHEN il.line_type = 'discount' THEN ABS(il.line_total) ELSE 0 END), 0)
  INTO v_subtotal, v_discount
  FROM bluewave_core.invoice_lines il
  WHERE il.invoice_id = p_invoice_id;

  SELECT COALESCE(SUM(it.tax_amount), 0)
  INTO v_tax
  FROM bluewave_core.invoice_taxes it
  WHERE it.invoice_id = p_invoice_id;

  IF v_tax = 0 THEN
    SELECT COALESCE(SUM(il.tax_amount), 0)
    INTO v_tax
    FROM bluewave_core.invoice_lines il
    WHERE il.invoice_id = p_invoice_id;
  END IF;

  v_total := GREATEST(0, v_subtotal - v_discount + v_tax);

  SELECT
    COALESCE(ps.invoice_number_prefix, 'BW-INV-'),
    COALESCE(ps.default_invoice_due_days, 14)
  INTO v_prefix, v_due_days
  FROM bluewave_core.platform_settings ps
  WHERE ps.setting_key = 'default'
  LIMIT 1;

  INSERT INTO bluewave_core.invoice_sequences (prefix, fiscal_year, last_number)
  VALUES (v_prefix, v_year, 0)
  ON CONFLICT (prefix, fiscal_year) DO NOTHING;

  UPDATE bluewave_core.invoice_sequences
  SET last_number = last_number + 1
  WHERE prefix = v_prefix AND fiscal_year = v_year
  RETURNING last_number INTO v_next_num;

  v_inv_number := v_prefix || v_year::text || '-' || lpad(v_next_num::text, 5, '0');

  SELECT jsonb_build_object(
    'tenantCode', t.tenant_code,
    'companyName', t.company_name,
    'legalName', t.legal_name,
    'taxRegistrationNumber', t.tax_registration_number,
    'billingName', COALESCE(bp.billing_name, t.legal_name),
    'billingEmail', COALESCE(bp.billing_email, t.email),
    'billingAddress', COALESCE(bp.billing_address, '{}'::jsonb),
    'taxId', COALESCE(bp.tax_id, t.tax_registration_number)
  )
  INTO v_snapshot
  FROM bluewave_core.tenants t
  LEFT JOIN bluewave_core.billing_customers bc ON bc.id = v_inv.billing_customer_id
  LEFT JOIN bluewave_core.billing_profiles bp ON bp.billing_customer_id = bc.id
  WHERE t.id = v_inv.tenant_id;

  UPDATE bluewave_core.invoices
  SET
    invoice_number = v_inv_number,
    status = 'open',
    subtotal_amount = v_subtotal,
    discount_amount = v_discount,
    tax_amount = v_tax,
    total_amount = v_total,
    amount_due = GREATEST(0, v_total - amount_paid),
    issued_at = COALESCE(issued_at, now()),
    due_at = COALESCE(due_at, now() + make_interval(days => v_due_days)),
    finalized_at = now(),
    billing_snapshot = COALESCE(v_snapshot, '{}'::jsonb)
  WHERE id = p_invoice_id;

  INSERT INTO bluewave_core.invoice_events (
    invoice_id,
    event_type,
    actor_platform_user_id,
    payload
  )
  VALUES (
    p_invoice_id,
    'invoice.finalized',
    p_actor_platform_user_id,
    jsonb_build_object('invoiceNumber', v_inv_number, 'totalAmount', v_total)
  );

  RETURN QUERY SELECT p_invoice_id, v_inv_number, 'open'::text, v_total, false;
END;
$$;
COMMENT ON FUNCTION bluewave_core.finalize_invoice(uuid, uuid) IS 'Atomically calculates invoice totals, snapshots billing profile, assigns gapless sequential invoice_number, and locks invoice for immutability';

REVOKE ALL ON FUNCTION bluewave_core.finalize_invoice(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION bluewave_core.finalize_invoice(uuid, uuid) TO authenticated, service_role;

-- =============================================================================
-- 10. SHIPPING & USAGE METERING INDEXES, RLS, GRANTS & RECORD_USAGE_EVENT() RPC
-- =============================================================================

CREATE INDEX IF NOT EXISTS idx_usage_events_tenant_metric_occurred
  ON bluewave_core.usage_events (tenant_id, metric_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_usage_records_tenant_period
  ON bluewave_core.usage_records (tenant_id, period_start DESC);
CREATE INDEX IF NOT EXISTS idx_usage_aggregations_tenant_period
  ON bluewave_core.usage_aggregations (tenant_id, period_start DESC);
CREATE INDEX IF NOT EXISTS idx_usage_overages_unbilled
  ON bluewave_core.usage_overages (tenant_id, billed_invoice_id)
  WHERE billed_invoice_id IS NULL;
CREATE INDEX IF NOT EXISTS idx_tenant_usage_packages_active_fifo
  ON bluewave_core.tenant_usage_packages (tenant_id, metric_id, expires_at ASC NULLS LAST, created_at ASC)
  WHERE status = 'active' AND remaining_units > 0;
CREATE INDEX IF NOT EXISTS idx_tenant_usage_transactions_tenant_created
  ON bluewave_core.tenant_usage_transactions (tenant_id, created_at DESC);

REVOKE ALL ON
  bluewave_core.usage_metrics,
  bluewave_core.usage_pricing_rules,
  bluewave_core.usage_events,
  bluewave_core.usage_records,
  bluewave_core.usage_aggregations,
  bluewave_core.usage_limits,
  bluewave_core.usage_alerts,
  bluewave_core.usage_overages,
  bluewave_core.tenant_usage_packages,
  bluewave_core.tenant_usage_balances,
  bluewave_core.tenant_usage_transactions
FROM anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON
  bluewave_core.usage_metrics,
  bluewave_core.usage_pricing_rules,
  bluewave_core.usage_events,
  bluewave_core.usage_records,
  bluewave_core.usage_aggregations,
  bluewave_core.usage_limits,
  bluewave_core.usage_alerts,
  bluewave_core.usage_overages,
  bluewave_core.tenant_usage_packages,
  bluewave_core.tenant_usage_balances,
  bluewave_core.tenant_usage_transactions
TO service_role;

GRANT SELECT ON
  bluewave_core.usage_metrics,
  bluewave_core.usage_pricing_rules,
  bluewave_core.usage_events,
  bluewave_core.usage_records,
  bluewave_core.usage_aggregations,
  bluewave_core.usage_limits,
  bluewave_core.usage_alerts,
  bluewave_core.usage_overages,
  bluewave_core.tenant_usage_packages,
  bluewave_core.tenant_usage_balances,
  bluewave_core.tenant_usage_transactions
TO authenticated;

DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'usage_metrics',
    'usage_pricing_rules',
    'usage_events',
    'usage_records',
    'usage_aggregations',
    'usage_limits',
    'usage_alerts',
    'usage_overages',
    'tenant_usage_packages',
    'tenant_usage_balances',
    'tenant_usage_transactions'
  ] LOOP
    EXECUTE format('DROP POLICY IF EXISTS p_service_role_all ON bluewave_core.%I', tbl);
    EXECUTE format('CREATE POLICY p_service_role_all ON bluewave_core.%I FOR ALL TO service_role USING (true) WITH CHECK (true)', tbl);
  END LOOP;

  FOREACH tbl IN ARRAY ARRAY[
    'usage_metrics',
    'usage_pricing_rules',
    'usage_events',
    'usage_records',
    'usage_aggregations',
    'usage_limits',
    'usage_alerts',
    'usage_overages',
    'tenant_usage_packages',
    'tenant_usage_balances',
    'tenant_usage_transactions'
  ] LOOP
    EXECUTE format('DROP POLICY IF EXISTS p_staff_select ON bluewave_core.%I', tbl);
    EXECUTE format(
      'CREATE POLICY p_staff_select ON bluewave_core.%I FOR SELECT TO authenticated USING (bluewave_core.has_platform_permission(''usage.view''))',
      tbl
    );
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION bluewave_core.record_usage_event(
  p_tenant_id uuid,
  p_metric_code text,
  p_idempotency_key text,
  p_quantity numeric,
  p_occurred_at timestamptz DEFAULT now(),
  p_source_system text DEFAULT 'shipping-engine',
  p_product_id uuid DEFAULT NULL,
  p_metadata jsonb DEFAULT '{}'::jsonb
)
RETURNS TABLE (
  event_id uuid,
  deduplicated boolean,
  allocation_source text,
  billable_quantity numeric,
  rated_amount numeric,
  included_remaining numeric,
  prepaid_remaining numeric,
  overage_accrued numeric,
  triggered_thresholds int[]
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = bluewave_core, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  v_tenant RECORD;
  v_metric RECORD;
  v_sub RECORD;
  v_rule RECORD;
  v_limit RECORD;
  v_existing RECORD;
  v_period_start timestamptz;
  v_period_end timestamptz;
  v_currency char(3) := 'USD';
  v_included_qty numeric(18,4) := 0;
  v_unit_price numeric(18,4) := 0;
  v_block_size numeric(18,4) := 1;
  v_enforcement text := 'bill_overage';
  v_thresholds int[] := ARRAY[80, 100];
  v_hard_limit numeric(18,4) := NULL;
  v_bal RECORD;
  v_agg RECORD;
  v_prepaid_total numeric(18,4) := 0;
  v_from_included numeric(18,4) := 0;
  v_rem numeric(18,4) := 0;
  v_from_prepaid numeric(18,4) := 0;
  v_take numeric(18,4) := 0;
  v_pkg RECORD;
  v_overage_qty numeric(18,4) := 0;
  v_new_event_id uuid;
  v_new_total_qty numeric(18,4);
  v_new_prepaid_used numeric(18,4);
  v_new_total_overage numeric(18,4);
  v_new_overage_amount numeric(18,4);
  v_rated_delta numeric(18,4);
  v_pct numeric;
  v_th int;
  v_ins_alert_id uuid;
  v_new_alerts int[] := ARRAY[]::int[];
  v_source text := 'included';
  v_den numeric(18,4);
  v_cur_bal RECORD;
BEGIN
  IF p_quantity IS NULL OR p_quantity <= 0 THEN
    RAISE EXCEPTION 'Usage quantity must be strictly positive' USING ERRCODE = '22023';
  END IF;

  SELECT t.id, t.status, t.default_currency_code, t.deleted_at
  INTO v_tenant
  FROM bluewave_core.tenants t
  WHERE t.id = p_tenant_id;

  IF NOT FOUND OR v_tenant.deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'Tenant % not found', p_tenant_id USING ERRCODE = 'P0002';
  END IF;

  IF v_tenant.status IN ('suspended', 'cancelled', 'archived') THEN
    RAISE EXCEPTION 'Tenant % is % and cannot ingest metered usage', p_tenant_id, v_tenant.status USING ERRCODE = '42501';
  END IF;

  v_currency := COALESCE(v_tenant.default_currency_code, 'USD');

  SELECT m.id, m.product_id, m.is_active
  INTO v_metric
  FROM bluewave_core.usage_metrics m
  WHERE m.code = p_metric_code;

  IF NOT FOUND OR NOT v_metric.is_active THEN
    RAISE EXCEPTION 'Usage metric % not found or inactive', p_metric_code USING ERRCODE = 'P0002';
  END IF;

  -- Serialize concurrent writes per tenant + metric to prevent balance races
  PERFORM pg_advisory_xact_lock(hashtext(p_tenant_id::text || ':' || v_metric.id::text));

  -- Check strict idempotency
  SELECT ue.id
  INTO v_existing
  FROM bluewave_core.usage_events ue
  WHERE ue.tenant_id = p_tenant_id
    AND ue.metric_id = v_metric.id
    AND ue.idempotency_key = p_idempotency_key;

  IF FOUND THEN
    SELECT b.included_remaining, b.prepaid_remaining, b.overage_accrued
    INTO v_cur_bal
    FROM bluewave_core.tenant_usage_balances b
    WHERE b.tenant_id = p_tenant_id AND b.metric_id = v_metric.id
    ORDER BY b.period_start DESC
    LIMIT 1;

    RETURN QUERY SELECT
      v_existing.id,
      true,
      'deduplicated'::text,
      0::numeric,
      0::numeric,
      COALESCE(v_cur_bal.included_remaining, 0),
      COALESCE(v_cur_bal.prepaid_remaining, 0),
      COALESCE(v_cur_bal.overage_accrued, 0),
      ARRAY[]::int[];
    RETURN;
  END IF;

  -- Determine billing period from primary active/trialing/past_due subscription or calendar month
  SELECT s.plan_version_id, s.currency_code, s.current_period_start, s.current_period_end
  INTO v_sub
  FROM bluewave_core.subscriptions s
  WHERE s.tenant_id = p_tenant_id
    AND s.is_primary = true
    AND s.status IN ('trialing', 'active', 'past_due')
  ORDER BY s.created_at DESC
  LIMIT 1;

  IF FOUND THEN
    v_period_start := v_sub.current_period_start;
    v_period_end := v_sub.current_period_end;
    v_currency := COALESCE(v_sub.currency_code, v_currency);
  ELSE
    v_period_start := date_trunc('month', COALESCE(p_occurred_at, now()));
    v_period_end := v_period_start + interval '1 month';
  END IF;

  -- Resolve pricing rule (plan-version specific first, then global default)
  SELECT upr.included_quantity, upr.overage_unit_price, upr.overage_block_size, upr.enforcement_mode
  INTO v_rule
  FROM bluewave_core.usage_pricing_rules upr
  WHERE upr.metric_id = v_metric.id
    AND upr.is_active = true
    AND (upr.plan_version_id IS NOT DISTINCT FROM v_sub.plan_version_id OR upr.plan_version_id IS NULL)
    AND upr.currency_code = v_currency
  ORDER BY (upr.plan_version_id IS NOT NULL) DESC
  LIMIT 1;

  IF NOT FOUND THEN
    SELECT upr.included_quantity, upr.overage_unit_price, upr.overage_block_size, upr.enforcement_mode
    INTO v_rule
    FROM bluewave_core.usage_pricing_rules upr
    WHERE upr.metric_id = v_metric.id
      AND upr.is_active = true
      AND upr.plan_version_id IS NULL
    ORDER BY (upr.currency_code = 'USD') DESC
    LIMIT 1;
  END IF;

  IF FOUND THEN
    v_included_qty := v_rule.included_quantity;
    v_unit_price := v_rule.overage_unit_price;
    v_block_size := GREATEST(1, v_rule.overage_block_size);
    v_enforcement := v_rule.enforcement_mode;
  END IF;

  -- Tenant-level override in usage_limits
  SELECT ul.hard_limit, ul.soft_alert_thresholds, ul.enforcement_mode
  INTO v_limit
  FROM bluewave_core.usage_limits ul
  WHERE ul.tenant_id = p_tenant_id AND ul.metric_id = v_metric.id;

  IF FOUND THEN
    v_hard_limit := v_limit.hard_limit;
    IF array_length(v_limit.soft_alert_thresholds, 1) > 0 THEN
      v_thresholds := v_limit.soft_alert_thresholds;
    END IF;
    v_enforcement := v_limit.enforcement_mode;
  END IF;

  -- Calculate active prepaid units before consuming
  UPDATE bluewave_core.tenant_usage_packages
  SET status = 'expired'
  WHERE tenant_id = p_tenant_id
    AND metric_id = v_metric.id
    AND status = 'active'
    AND expires_at IS NOT NULL
    AND expires_at <= now();

  SELECT COALESCE(SUM(remaining_units), 0)
  INTO v_prepaid_total
  FROM bluewave_core.tenant_usage_packages
  WHERE tenant_id = p_tenant_id
    AND metric_id = v_metric.id
    AND status = 'active'
    AND remaining_units > 0;

  -- Initialize balance & aggregation rows if new period
  INSERT INTO bluewave_core.tenant_usage_balances (
    tenant_id, metric_id, period_start, period_end,
    included_remaining, prepaid_remaining, overage_accrued
  )
  VALUES (
    p_tenant_id, v_metric.id, v_period_start, v_period_end,
    v_included_qty, v_prepaid_total, 0
  )
  ON CONFLICT (tenant_id, metric_id, period_start) DO NOTHING;

  IF FOUND AND v_included_qty > 0 THEN
    INSERT INTO bluewave_core.tenant_usage_transactions (
      tenant_id, metric_id, transaction_type, units_delta, reference_id
    )
    VALUES (p_tenant_id, v_metric.id, 'grant_included', v_included_qty, NULL);
  END IF;

  INSERT INTO bluewave_core.usage_aggregations (
    tenant_id, metric_id, period_start, period_end,
    total_quantity, included_quantity, prepaid_used_quantity, overage_quantity, overage_amount
  )
  VALUES (
    p_tenant_id, v_metric.id, v_period_start, v_period_end,
    0, v_included_qty, 0, 0, 0
  )
  ON CONFLICT (tenant_id, metric_id, period_start, period_end) DO NOTHING;

  SELECT * INTO v_bal
  FROM bluewave_core.tenant_usage_balances b
  WHERE b.tenant_id = p_tenant_id AND b.metric_id = v_metric.id AND b.period_start = v_period_start
  FOR UPDATE;

  SELECT * INTO v_agg
  FROM bluewave_core.usage_aggregations a
  WHERE a.tenant_id = p_tenant_id AND a.metric_id = v_metric.id AND a.period_start = v_period_start AND a.period_end = v_period_end
  FOR UPDATE;

  -- Check blocking policy BEFORE mutating any state or recording usage_events
  IF v_enforcement = 'block' THEN
    IF (v_bal.included_remaining + v_prepaid_total) < p_quantity
       OR (v_hard_limit IS NOT NULL AND (v_agg.total_quantity + p_quantity) > v_hard_limit) THEN
      RAISE EXCEPTION 'Usage quota exhausted for metric % (enforcement_mode=block)', p_metric_code
        USING ERRCODE = 'BW429';
    END IF;
  END IF;

  -- Step 1: Consume from included balance
  v_from_included := LEAST(v_bal.included_remaining, p_quantity);
  v_rem := p_quantity - v_from_included;

  -- Step 2: Consume FIFO from active prepaid packages
  IF v_rem > 0 THEN
    FOR v_pkg IN
      SELECT id, remaining_units
      FROM bluewave_core.tenant_usage_packages
      WHERE tenant_id = p_tenant_id
        AND metric_id = v_metric.id
        AND status = 'active'
        AND remaining_units > 0
      ORDER BY expires_at ASC NULLS LAST, created_at ASC
      FOR UPDATE
    LOOP
      EXIT WHEN v_rem <= 0;
      v_take := LEAST(v_pkg.remaining_units, v_rem);
      UPDATE bluewave_core.tenant_usage_packages
      SET
        remaining_units = remaining_units - v_take,
        status = CASE WHEN remaining_units - v_take <= 0 THEN 'depleted' ELSE 'active' END
      WHERE id = v_pkg.id;

      v_from_prepaid := v_from_prepaid + v_take;
      v_rem := v_rem - v_take;
    END LOOP;
  END IF;

  -- Step 3: Remaining quantity becomes overage (or recorded without charge if notify_only)
  v_overage_qty := GREATEST(0, v_rem);

  IF v_overage_qty > 0 THEN
    v_source := 'overage';
  ELSIF v_from_prepaid > 0 THEN
    v_source := 'prepaid_package';
  ELSE
    v_source := 'included';
  END IF;

  v_new_total_qty := v_agg.total_quantity + p_quantity;
  v_new_prepaid_used := v_agg.prepaid_used_quantity + v_from_prepaid;
  v_new_total_overage := v_agg.overage_quantity + v_overage_qty;

  IF v_enforcement = 'notify_only' THEN
    v_new_overage_amount := 0;
  ELSE
    v_new_overage_amount := CEIL(v_new_total_overage / v_block_size) * v_block_size * v_unit_price;
  END IF;
  v_rated_delta := GREATEST(0, v_new_overage_amount - v_agg.overage_amount);

  -- Record immutable usage_event & usage_record
  INSERT INTO bluewave_core.usage_events (
    tenant_id, product_id, metric_id, idempotency_key, quantity, occurred_at, source_system, metadata
  )
  VALUES (
    p_tenant_id,
    COALESCE(p_product_id, v_metric.product_id),
    v_metric.id,
    p_idempotency_key,
    p_quantity,
    COALESCE(p_occurred_at, now()),
    p_source_system,
    COALESCE(p_metadata, '{}'::jsonb)
  )
  RETURNING id INTO v_new_event_id;

  INSERT INTO bluewave_core.usage_records (
    usage_event_id, tenant_id, metric_id, period_start, period_end,
    billable_quantity, rated_amount, currency_code
  )
  VALUES (
    v_new_event_id, p_tenant_id, v_metric.id, v_period_start, v_period_end,
    v_overage_qty, v_rated_delta, v_currency
  );

  -- Update period rollup & balances
  v_prepaid_total := GREATEST(0, v_prepaid_total - v_from_prepaid);

  UPDATE bluewave_core.tenant_usage_balances
  SET
    included_remaining = included_remaining - v_from_included,
    prepaid_remaining = v_prepaid_total,
    overage_accrued = v_new_total_overage
  WHERE id = v_bal.id;

  UPDATE bluewave_core.usage_aggregations
  SET
    total_quantity = v_new_total_qty,
    prepaid_used_quantity = v_new_prepaid_used,
    overage_quantity = v_new_total_overage,
    overage_amount = v_new_overage_amount
  WHERE id = v_agg.id;

  IF (v_from_included + v_from_prepaid) > 0 THEN
    INSERT INTO bluewave_core.tenant_usage_transactions (
      tenant_id, metric_id, transaction_type, units_delta, reference_id
    )
    VALUES (p_tenant_id, v_metric.id, 'consume', -(v_from_included + v_from_prepaid), v_new_event_id);
  END IF;

  IF v_overage_qty > 0 THEN
    INSERT INTO bluewave_core.tenant_usage_transactions (
      tenant_id, metric_id, transaction_type, units_delta, reference_id
    )
    VALUES (p_tenant_id, v_metric.id, 'overage', v_overage_qty, v_new_event_id);

    INSERT INTO bluewave_core.usage_overages (
      aggregation_id, tenant_id, metric_id, overage_quantity, unit_price, total_amount, currency_code
    )
    VALUES (
      v_agg.id, p_tenant_id, v_metric.id, v_new_total_overage, v_unit_price, v_new_overage_amount, v_currency
    )
    ON CONFLICT (aggregation_id) DO UPDATE SET
      overage_quantity = EXCLUDED.overage_quantity,
      unit_price = EXCLUDED.unit_price,
      total_amount = EXCLUDED.total_amount;
  END IF;

  -- Evaluate soft alert thresholds against included quota (if > 0)
  v_den := NULLIF(v_included_qty, 0);
  IF v_den IS NOT NULL THEN
    v_pct := (v_new_total_qty / v_den) * 100;
    FOREACH v_th IN ARRAY v_thresholds LOOP
      IF v_pct >= v_th THEN
        v_ins_alert_id := NULL;
        INSERT INTO bluewave_core.usage_alerts (tenant_id, metric_id, threshold_percent, period_start)
        VALUES (p_tenant_id, v_metric.id, v_th, v_period_start)
        ON CONFLICT (tenant_id, metric_id, threshold_percent, period_start) DO NOTHING
        RETURNING id INTO v_ins_alert_id;

        IF v_ins_alert_id IS NOT NULL THEN
          v_new_alerts := array_append(v_new_alerts, v_th);
        END IF;
      END IF;
    END LOOP;
  END IF;

  RETURN QUERY SELECT
    v_new_event_id,
    false,
    v_source,
    v_overage_qty,
    v_rated_delta,
    v_bal.included_remaining - v_from_included,
    v_prepaid_total,
    v_new_total_overage,
    v_new_alerts;
END;
$$;
COMMENT ON FUNCTION bluewave_core.record_usage_event(uuid, text, text, numeric, timestamptz, text, uuid, jsonb)
  IS 'Atomically records idempotent metered shipping/usage events, consumes included quota then FIFO prepaid packages, accrues overages, enforces block caps, and emits threshold alerts';

REVOKE ALL ON FUNCTION bluewave_core.record_usage_event(uuid, text, text, numeric, timestamptz, text, uuid, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION bluewave_core.record_usage_event(uuid, text, text, numeric, timestamptz, text, uuid, jsonb) TO service_role;

-- =============================================================================
-- 11. SUPPORT SLA TICKETING & NOTIFICATIONS INDEXES, RLS & GRANTS
-- =============================================================================

CREATE INDEX IF NOT EXISTS idx_support_tickets_status_due
  ON bluewave_core.support_tickets (status, resolution_due_at ASC);
CREATE INDEX IF NOT EXISTS idx_support_tickets_assigned
  ON bluewave_core.support_tickets (assigned_to, status);
CREATE INDEX IF NOT EXISTS idx_support_ticket_messages_ticket_created
  ON bluewave_core.support_ticket_messages (ticket_id, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_notification_recipients_user_unread
  ON bluewave_core.notification_recipients (recipient_platform_user_id, read_at, created_at DESC);

REVOKE ALL ON
  bluewave_core.support_categories,
  bluewave_core.support_priorities,
  bluewave_core.support_sla_policies,
  bluewave_core.support_tickets,
  bluewave_core.support_ticket_messages,
  bluewave_core.support_ticket_attachments,
  bluewave_core.support_assignments,
  bluewave_core.notification_channels,
  bluewave_core.notification_templates,
  bluewave_core.notification_events,
  bluewave_core.notifications,
  bluewave_core.notification_recipients,
  bluewave_core.notification_delivery_logs,
  bluewave_core.notification_preferences
FROM anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON
  bluewave_core.support_categories,
  bluewave_core.support_priorities,
  bluewave_core.support_sla_policies,
  bluewave_core.support_tickets,
  bluewave_core.support_ticket_messages,
  bluewave_core.support_ticket_attachments,
  bluewave_core.support_assignments,
  bluewave_core.notification_channels,
  bluewave_core.notification_templates,
  bluewave_core.notification_events,
  bluewave_core.notifications,
  bluewave_core.notification_recipients,
  bluewave_core.notification_delivery_logs,
  bluewave_core.notification_preferences
TO service_role;

GRANT SELECT ON
  bluewave_core.support_categories,
  bluewave_core.support_priorities,
  bluewave_core.support_sla_policies,
  bluewave_core.support_tickets,
  bluewave_core.support_ticket_messages,
  bluewave_core.support_ticket_attachments,
  bluewave_core.support_assignments,
  bluewave_core.notification_channels,
  bluewave_core.notification_templates,
  bluewave_core.notification_events,
  bluewave_core.notifications,
  bluewave_core.notification_recipients,
  bluewave_core.notification_delivery_logs,
  bluewave_core.notification_preferences
TO authenticated;

GRANT UPDATE (read_at, archived_at) ON bluewave_core.notification_recipients TO authenticated;

DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'support_categories',
    'support_priorities',
    'support_sla_policies',
    'support_tickets',
    'support_ticket_messages',
    'support_ticket_attachments',
    'support_assignments',
    'notification_channels',
    'notification_templates',
    'notification_events',
    'notifications',
    'notification_recipients',
    'notification_delivery_logs',
    'notification_preferences'
  ] LOOP
    EXECUTE format('DROP POLICY IF EXISTS p_service_role_all ON bluewave_core.%I', tbl);
    EXECUTE format('CREATE POLICY p_service_role_all ON bluewave_core.%I FOR ALL TO service_role USING (true) WITH CHECK (true)', tbl);
  END LOOP;

  FOREACH tbl IN ARRAY ARRAY[
    'support_categories',
    'support_priorities',
    'support_sla_policies',
    'support_tickets',
    'support_ticket_attachments',
    'support_assignments'
  ] LOOP
    EXECUTE format('DROP POLICY IF EXISTS p_staff_select ON bluewave_core.%I', tbl);
    EXECUTE format(
      'CREATE POLICY p_staff_select ON bluewave_core.%I FOR SELECT TO authenticated USING (bluewave_core.has_platform_permission(''support.view''))',
      tbl
    );
  END LOOP;

  DROP POLICY IF EXISTS p_staff_select ON bluewave_core.support_ticket_messages;
  CREATE POLICY p_staff_select ON bluewave_core.support_ticket_messages
    FOR SELECT TO authenticated
    USING (
      bluewave_core.has_platform_permission('support.view')
      AND (
        is_internal_note = false
        OR bluewave_core.has_platform_permission('support.internal_notes')
      )
    );

  FOREACH tbl IN ARRAY ARRAY[
    'notification_channels',
    'notification_templates',
    'notification_events',
    'notifications',
    'notification_delivery_logs'
  ] LOOP
    EXECUTE format('DROP POLICY IF EXISTS p_staff_select ON bluewave_core.%I', tbl);
    EXECUTE format(
      'CREATE POLICY p_staff_select ON bluewave_core.%I FOR SELECT TO authenticated USING (bluewave_core.has_platform_permission(''notifications.view''))',
      tbl
    );
  END LOOP;

  DROP POLICY IF EXISTS p_staff_select_own ON bluewave_core.notification_recipients;
  CREATE POLICY p_staff_select_own ON bluewave_core.notification_recipients
    FOR SELECT TO authenticated
    USING (
      bluewave_core.has_platform_permission('notifications.view')
      AND recipient_platform_user_id = bluewave_core.current_platform_user_id()
    );

  DROP POLICY IF EXISTS p_staff_update_own ON bluewave_core.notification_recipients;
  CREATE POLICY p_staff_update_own ON bluewave_core.notification_recipients
    FOR UPDATE TO authenticated
    USING (
      bluewave_core.has_platform_permission('notifications.view')
      AND recipient_platform_user_id = bluewave_core.current_platform_user_id()
    )
    WITH CHECK (recipient_platform_user_id = bluewave_core.current_platform_user_id());

  DROP POLICY IF EXISTS p_staff_select_own ON bluewave_core.notification_preferences;
  CREATE POLICY p_staff_select_own ON bluewave_core.notification_preferences
    FOR SELECT TO authenticated
    USING (
      bluewave_core.has_platform_permission('notifications.view')
      AND platform_user_id = bluewave_core.current_platform_user_id()
    );
END;
$$;

-- =============================================================================
-- 12. PGMQ QUEUES & PG_CRON SCHEDULES (IDEMPOTENT / EXTENSION-GUARDED)
-- =============================================================================

CREATE OR REPLACE FUNCTION bluewave_core.enqueue_due_background_jobs()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = bluewave_core, pg_temp
AS $$
DECLARE
  v_job RECORD;
  v_has_pgmq boolean;
BEGIN
  SELECT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pgmq') INTO v_has_pgmq;
  FOR v_job IN
    SELECT id, job_key, queue_name
    FROM bluewave_core.background_jobs
    WHERE is_enabled = true
  LOOP
    IF v_has_pgmq THEN
      PERFORM pgmq.send(
        v_job.queue_name,
        jsonb_build_object(
          'jobKey', v_job.job_key,
          'jobId', v_job.id,
          'scheduledAt', now()
        )
      );
    END IF;
  END LOOP;
END;
$$;
COMMENT ON FUNCTION bluewave_core.enqueue_due_background_jobs() IS 'Queues enabled BlueWave control-plane automation jobs onto pgmq queues';

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pgmq') THEN
    IF NOT EXISTS (SELECT 1 FROM pgmq.list_queues() WHERE queue_name = 'bluewave_jobs') THEN
      PERFORM pgmq.create('bluewave_jobs');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pgmq.list_queues() WHERE queue_name = 'bluewave_notifications') THEN
      PERFORM pgmq.create('bluewave_notifications');
    END IF;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.schedule(
      'bluewave_enqueue_jobs_5min',
      '*/5 * * * *',
      'SELECT bluewave_core.enqueue_due_background_jobs();'
    );
  END IF;
EXCEPTION
  WHEN OTHERS THEN
    RAISE NOTICE 'Optional pgmq/pg_cron registration skipped cleanly: %', SQLERRM;
END;
$$;

NOTIFY pgrst, 'reload config';
NOTIFY pgrst, 'reload schema';
