-- 0021_registration_name_and_app_owner_approval.sql
-- Adds first_name / last_name columns to bluewave_core.tenant_registration_requests
-- and grants registrations.approve / registrations.reject to app_owner alongside sys_admin.

-- 1. Add first_name and last_name columns to tenant_registration_requests
ALTER TABLE bluewave_core.tenant_registration_requests
  ADD COLUMN IF NOT EXISTS first_name text NULL,
  ADD COLUMN IF NOT EXISTS last_name text NULL;

COMMENT ON COLUMN bluewave_core.tenant_registration_requests.first_name IS 'Primary applicant contact first name';
COMMENT ON COLUMN bluewave_core.tenant_registration_requests.last_name IS 'Primary applicant contact last name';

UPDATE bluewave_core.tenant_registration_requests
SET
  first_name = COALESCE(NULLIF(split_part(trim(contact_name), ' ', 1), ''), trim(contact_name)),
  last_name = COALESCE(
    NULLIF(trim(substr(trim(contact_name), length(split_part(trim(contact_name), ' ', 1)) + 1)), ''),
    NULLIF(split_part(trim(contact_name), ' ', 1), ''),
    trim(contact_name)
  )
WHERE first_name IS NULL OR last_name IS NULL;

-- 2. Grant registrations.approve and registrations.reject to app_owner
INSERT INTO bluewave_core.platform_role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM bluewave_core.platform_roles r
JOIN bluewave_core.platform_permissions p
  ON p.code IN ('registrations.approve', 'registrations.reject')
WHERE r.code = 'app_owner'
ON CONFLICT (role_id, permission_id) DO NOTHING;

UPDATE bluewave_core.platform_permissions
SET description = 'Approve workspace registration requests (sys_admin or app_owner)'
WHERE code = 'registrations.approve';

UPDATE bluewave_core.platform_permissions
SET description = 'Reject workspace registration requests with reason (sys_admin or app_owner)'
WHERE code = 'registrations.reject';

UPDATE bluewave_core.platform_roles
SET description = 'Commercial and product leadership across catalog, plans, tenants, billing, and registration approvals without audit/RBAC mutation.'
WHERE code = 'app_owner';

-- 3. Update approval & rejection RPC messages (sys_admin or app_owner)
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
    RAISE EXCEPTION 'Permission registrations.approve is required (sys_admin or app_owner).' USING ERRCODE = '42501';
  END IF;

  IF NOT bluewave_core.actor_has_platform_permission(p_actor_platform_user_id, 'registrations.approve') THEN
    RAISE EXCEPTION 'Actor lacks active registrations.approve permission (sys_admin or app_owner).' USING ERRCODE = '42501';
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
    'Provisioned via approval of registration request ' || v_req.request_code,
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
COMMENT ON FUNCTION bluewave_core.approve_tenant_registration(uuid, uuid, text) IS 'Transactional idempotent sys_admin/app_owner approval RPC provisioning tenant, contacts, onboarding, deployment, and products';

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
    RAISE EXCEPTION 'Permission registrations.reject is required (sys_admin or app_owner).' USING ERRCODE = '42501';
  END IF;

  IF NOT bluewave_core.actor_has_platform_permission(p_actor_platform_user_id, 'registrations.reject') THEN
    RAISE EXCEPTION 'Actor lacks active registrations.reject permission (sys_admin or app_owner).' USING ERRCODE = '42501';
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
COMMENT ON FUNCTION bluewave_core.reject_tenant_registration(uuid, uuid, text) IS 'Transactional sys_admin/app_owner rejection RPC requiring non-empty rejection reason';
