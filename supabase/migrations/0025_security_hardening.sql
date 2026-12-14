-- 0025_security_hardening.sql
-- Comprehensive security hardening migration:
-- 1. Function/schema default privilege lockdown & SECURITY DEFINER search_path hardening
-- 2. Granular RLS policies & financial/audit immutability triggers
-- 3. Path-scoped private storage bucket policies & SVG restriction on public bucket
-- 4. Public views hardening (v_public_plans & v_public_customers)
-- 5. Provisioning security hardening (view reloptions, search_path rewrite, least-privilege ACLs)
-- 6. Atomic security & financial RPCs (rate_limit_buckets, payment allocation, refund reservation,
--    coupon redemption, usage package granting, role permission replacement, job advisory locks)

-- =============================================================================
-- 1. SCHEMA, TABLE, SEQUENCE & FUNCTION PRIVILEGE LOCKDOWN
-- =============================================================================
REVOKE ALL ON FUNCTION bluewave_core.enqueue_due_background_jobs() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION bluewave_core.enqueue_due_background_jobs() TO service_role;

REVOKE ALL ON FUNCTION bluewave_core.actor_has_platform_permission(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION bluewave_core.actor_has_platform_permission(uuid, text) TO service_role;

-- Defense-in-depth: revoke any accidental PUBLIC/anon function execution in bluewave_core
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA bluewave_core FROM PUBLIC, anon;

-- Ensure 0023 tables match zero-anon base table rule
REVOKE ALL ON TABLE
  bluewave_core.plan_version_products,
  bluewave_core.plan_version_product_modules
FROM PUBLIC, anon;

-- Prevent future objects in bluewave_core from inheriting permissive PUBLIC/anon privileges
ALTER DEFAULT PRIVILEGES IN SCHEMA bluewave_core REVOKE ALL ON TABLES FROM PUBLIC, anon;
ALTER DEFAULT PRIVILEGES IN SCHEMA bluewave_core REVOKE ALL ON SEQUENCES FROM PUBLIC, anon;
ALTER DEFAULT PRIVILEGES IN SCHEMA bluewave_core REVOKE ALL ON FUNCTIONS FROM PUBLIC, anon;

-- Revoke direct INSERT on platform_audit_logs from authenticated (audit writes go through service_role)
REVOKE INSERT, UPDATE, DELETE ON bluewave_core.platform_audit_logs FROM anon, authenticated;

-- Revoke UPDATE/DELETE on immutable financial ledger tables from anon/authenticated
REVOKE UPDATE, DELETE ON
  bluewave_core.payment_allocations,
  bluewave_core.usage_events,
  bluewave_core.tenant_usage_transactions,
  bluewave_core.coupon_redemptions,
  bluewave_core.invoice_line_taxes,
  bluewave_core.invoice_adjustments,
  bluewave_core.credit_note_lines
FROM anon, authenticated;

-- Allow 'refund' transaction_type in payment_transactions CHECK constraint
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'bluewave_core.payment_transactions'::regclass
      AND conname = 'payment_transactions_transaction_type_check'
  ) THEN
    ALTER TABLE bluewave_core.payment_transactions
      DROP CONSTRAINT payment_transactions_transaction_type_check;
  END IF;
  ALTER TABLE bluewave_core.payment_transactions
    ADD CONSTRAINT payment_transactions_transaction_type_check
    CHECK (transaction_type IN ('authorization', 'capture', 'settlement', 'retry', 'failure', 'refund'));
END;
$$;

-- =============================================================================
-- 2. HARDEN SEARCH_PATH ON EXISTING TRIGGER & SECURITY DEFINER FUNCTIONS
-- =============================================================================
ALTER FUNCTION bluewave_core.set_updated_at()
  SET search_path = bluewave_core, pg_catalog, pg_temp;

ALTER FUNCTION bluewave_core.prevent_finalized_mutation()
  SET search_path = bluewave_core, pg_catalog, pg_temp;

ALTER FUNCTION bluewave_core.current_platform_user_id()
  SET search_path = bluewave_core, pg_catalog, extensions, pg_temp;

ALTER FUNCTION bluewave_core.is_active_platform_user()
  SET search_path = bluewave_core, pg_catalog, extensions, pg_temp;

ALTER FUNCTION bluewave_core.has_platform_permission(text)
  SET search_path = bluewave_core, pg_catalog, extensions, pg_temp;

ALTER FUNCTION bluewave_core.actor_has_platform_permission(uuid, text)
  SET search_path = bluewave_core, pg_catalog, extensions, pg_temp;

ALTER FUNCTION bluewave_core.generate_tenant_schema_name(text, uuid)
  SET search_path = bluewave_core, pg_catalog, pg_temp;

ALTER FUNCTION bluewave_core.enqueue_due_background_jobs()
  SET search_path = bluewave_core, pg_catalog, pg_temp;

-- =============================================================================
-- 3. HARDEN CALLER AUTHORIZATION IN SECURITY DEFINER RPCS
-- =============================================================================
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
SET search_path = bluewave_core, pg_catalog, extensions, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  v_tenant_status text;
  v_plan_version_id uuid;
  v_has_subscriptions boolean := (to_regclass('bluewave_core.subscriptions') IS NOT NULL);
BEGIN
  IF auth.role() <> 'service_role'
     AND NOT (
       bluewave_core.has_platform_permission('features.view')
       OR bluewave_core.has_platform_permission('subscriptions.view')
       OR bluewave_core.has_platform_permission('tenants.view')
     ) THEN
    RAISE EXCEPTION 'Insufficient privileges to resolve tenant entitlements.' USING ERRCODE = '42501';
  END IF;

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
REVOKE ALL ON FUNCTION bluewave_core.resolve_tenant_entitlements(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION bluewave_core.resolve_tenant_entitlements(uuid) TO authenticated, service_role;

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
SET search_path = bluewave_core, pg_catalog, extensions, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  v_req bluewave_core.tenant_registration_requests%ROWTYPE;
  v_reason text := trim(COALESCE(p_rejection_reason, ''));
BEGIN
  IF auth.role() <> 'service_role' THEN
    IF p_actor_platform_user_id IS DISTINCT FROM bluewave_core.current_platform_user_id() THEN
      RAISE EXCEPTION 'Actor ID must match authenticated caller.' USING ERRCODE = '42501';
    END IF;
    IF NOT bluewave_core.has_platform_permission('registrations.reject') THEN
      RAISE EXCEPTION 'Permission registrations.reject is required (sys_admin or app_owner).' USING ERRCODE = '42501';
    END IF;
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
REVOKE ALL ON FUNCTION bluewave_core.reject_tenant_registration(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION bluewave_core.reject_tenant_registration(uuid, uuid, text) TO authenticated, service_role;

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
SET search_path = bluewave_core, pg_catalog, extensions, pg_temp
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
  IF auth.role() <> 'service_role' THEN
    IF p_actor_platform_user_id IS DISTINCT FROM bluewave_core.current_platform_user_id() THEN
      RAISE EXCEPTION 'Actor ID must match authenticated caller.' USING ERRCODE = '42501';
    END IF;
    IF NOT bluewave_core.has_platform_permission('invoices.finalize') THEN
      RAISE EXCEPTION 'Permission invoices.finalize is required.' USING ERRCODE = '42501';
    END IF;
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
REVOKE ALL ON FUNCTION bluewave_core.finalize_invoice(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION bluewave_core.finalize_invoice(uuid, uuid) TO authenticated, service_role;

-- =============================================================================
-- 4. PROVISIONING & DEPROVISIONING HARDENING (0024 Stage 6, 10, 12 + Actor Check)
-- =============================================================================
CREATE OR REPLACE FUNCTION bluewave_core.provision_tenant_schema(
  p_tenant_request_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = bluewave_core, pg_catalog, extensions, pg_temp
AS $$
DECLARE
  v_req bluewave_core.tenant_registration_requests%ROWTYPE;
  v_tenant bluewave_core.tenants%ROWTYPE;
  v_schema text;
  v_public_oid oid := 'public'::regnamespace;

  v_cnt_enums int := 0;
  v_cnt_sequences int := 0;
  v_cnt_tables int := 0;
  v_cnt_views int := 0;
  v_cnt_constraints_non_fk int := 0;
  v_cnt_foreign_keys int := 0;
  v_cnt_indexes int := 0;
  v_cnt_functions int := 0;
  v_cnt_triggers int := 0;
  v_cnt_rls_policies int := 0;
  v_cnt_seed_rows bigint := 0;

  v_rec record;
  v_col record;
  v_cols_sql text;
  v_col_type text;
  v_col_def text;
  v_default_expr text;
  v_owned_seq text;
  v_sql text;
  v_fn_def text;
  v_trig_def text;
  v_idx_def text;
  v_view_def text;
  v_view_opts text;
  v_pol_roles text;
  v_pol_qual text;
  v_pol_check text;
  v_target_schema text;
  v_fk_on_update text;
  v_fk_on_delete text;
  v_fk_match text;
  v_seed_tbl text;
  v_seed_count bigint;
  v_seq_name text;
  v_max_id bigint;
  v_enum_vals text;
BEGIN
  PERFORM set_config('statement_timeout', '120000', true);
  PERFORM set_config('lock_timeout', '15000', true);

  IF p_tenant_request_id IS NULL THEN
    RAISE EXCEPTION 'p_tenant_request_id must not be null.' USING ERRCODE = '22023';
  END IF;

  SELECT *
  INTO v_req
  FROM bluewave_core.tenant_registration_requests
  WHERE id = p_tenant_request_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Registration request % was not found.', p_tenant_request_id
      USING ERRCODE = 'P0002';
  END IF;

  IF v_req.status NOT IN ('pending', 'under_review', 'approved') THEN
    RAISE EXCEPTION 'Cannot provision schema for registration request % in status %.',
      p_tenant_request_id, v_req.status
      USING ERRCODE = '22023';
  END IF;

  IF v_req.approved_tenant_id IS NULL THEN
    RAISE EXCEPTION 'Registration request % does not have an approved_tenant_id yet.',
      p_tenant_request_id
      USING ERRCODE = '22023';
  END IF;

  SELECT *
  INTO v_tenant
  FROM bluewave_core.tenants
  WHERE id = v_req.approved_tenant_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Approved tenant % linked to request % was not found.',
      v_req.approved_tenant_id, p_tenant_request_id
      USING ERRCODE = 'P0002';
  END IF;

  IF v_tenant.tenant_schema_name IS NOT NULL
     AND v_req.tenant_schema_name IS NOT NULL
     AND v_tenant.tenant_schema_name <> v_req.tenant_schema_name
  THEN
    RAISE EXCEPTION 'Dual schema assignment detected for tenant % (% vs %).',
      v_tenant.id, v_tenant.tenant_schema_name, v_req.tenant_schema_name
      USING ERRCODE = '23505';
  END IF;

  IF v_tenant.tenant_schema_name IS NOT NULL
     AND EXISTS (SELECT 1 FROM pg_catalog.pg_namespace WHERE nspname = v_tenant.tenant_schema_name)
  THEN
    v_schema := v_tenant.tenant_schema_name;

    IF v_req.tenant_schema_name IS DISTINCT FROM v_schema THEN
      UPDATE bluewave_core.tenant_registration_requests
      SET tenant_schema_name = v_schema
      WHERE id = v_req.id;
    END IF;

    UPDATE bluewave_core.tenant_deployments
    SET
      database_ref = v_schema,
      provision_status = 'active',
      provisioned_at = COALESCE(provisioned_at, now()),
      last_error = NULL
    WHERE tenant_id = v_tenant.id
      AND (database_ref IS DISTINCT FROM v_schema OR provision_status <> 'active');

    RETURN jsonb_build_object(
      'status', 'already_provisioned',
      'tenant_id', v_tenant.id,
      'request_id', v_req.id,
      'tenant_schema_name', v_schema
    );
  END IF;

  v_schema := COALESCE(
    v_tenant.tenant_schema_name,
    v_req.tenant_schema_name,
    bluewave_core.generate_tenant_schema_name(v_tenant.slug, v_tenant.id)
  );

  IF v_schema !~ '^tenant_[a-z0-9][a-z0-9_]*$' OR length(v_schema) > 63 THEN
    RAISE EXCEPTION 'Invalid tenant schema name: %', v_schema USING ERRCODE = '22023';
  END IF;

  IF EXISTS (SELECT 1 FROM pg_catalog.pg_namespace WHERE nspname = v_schema) THEN
    RAISE EXCEPTION 'Target schema % already exists in pg_namespace without tenant assignment.', v_schema
      USING ERRCODE = '23505';
  END IF;

  EXECUTE format('CREATE SCHEMA %I', v_schema);
  PERFORM set_config(
    'search_path',
    format('%I, public, extensions, auth, pg_temp', v_schema),
    true
  );

  FOR v_rec IN
    SELECT t.oid AS type_oid, t.typname AS type_name
    FROM pg_catalog.pg_type t
    WHERE t.typnamespace = v_public_oid
      AND t.typtype = 'e'
      AND NOT EXISTS (
        SELECT 1 FROM pg_catalog.pg_depend d
        WHERE d.objid = t.oid AND d.deptype = 'e'
      )
    ORDER BY t.typname
  LOOP
    SELECT string_agg(quote_literal(e.enumlabel), ', ' ORDER BY e.enumsortorder)
    INTO v_enum_vals
    FROM pg_catalog.pg_enum e
    WHERE e.enumtypid = v_rec.type_oid;

    EXECUTE format(
      'CREATE TYPE %I.%I AS ENUM (%s)',
      v_schema,
      v_rec.type_name,
      COALESCE(v_enum_vals, '')
    );
    v_cnt_enums := v_cnt_enums + 1;
  END LOOP;

  FOR v_rec IN
    SELECT
      s.sequencename, s.data_type, s.start_value, s.min_value,
      s.max_value, s.increment_by, s.cycle, s.cache_size
    FROM pg_catalog.pg_sequences s
    JOIN pg_catalog.pg_class sc
      ON sc.relname = s.sequencename AND sc.relnamespace = v_public_oid AND sc.relkind = 'S'
    LEFT JOIN pg_catalog.pg_depend d
      ON d.objid = sc.oid AND d.classid = 'pg_class'::regclass
      AND d.refclassid = 'pg_class'::regclass AND d.deptype IN ('a', 'i')
    LEFT JOIN pg_catalog.pg_class tc ON tc.oid = d.refobjid
    WHERE s.schemaname = 'public'
      AND COALESCE(d.deptype, 'x') <> 'i'
      AND COALESCE(tc.relname, '') <> '_prisma_migrations'
      AND NOT EXISTS (
        SELECT 1 FROM pg_catalog.pg_depend extd
        WHERE extd.objid = sc.oid AND extd.deptype = 'e'
      )
    ORDER BY s.sequencename
  LOOP
    EXECUTE format(
      'CREATE SEQUENCE %I.%I AS %s INCREMENT BY %s MINVALUE %s MAXVALUE %s START WITH %s CACHE %s %s CYCLE',
      v_schema, v_rec.sequencename, v_rec.data_type, v_rec.increment_by,
      v_rec.min_value, v_rec.max_value, v_rec.start_value, v_rec.cache_size,
      CASE WHEN v_rec.cycle THEN '' ELSE 'NO' END
    );
    v_cnt_sequences := v_cnt_sequences + 1;
  END LOOP;

  FOR v_rec IN
    SELECT c.oid AS rel_oid, c.relname AS table_name
    FROM pg_catalog.pg_class c
    WHERE c.relnamespace = v_public_oid
      AND c.relkind = 'r'
      AND c.relname <> '_prisma_migrations'
      AND NOT EXISTS (
        SELECT 1 FROM pg_catalog.pg_depend d
        WHERE d.objid = c.oid AND d.deptype = 'e'
      )
    ORDER BY c.relname
  LOOP
    v_cols_sql := '';

    FOR v_col IN
      SELECT
        a.attnum, a.attname, a.atttypid, a.atttypmod, a.attnotnull,
        a.attidentity, a.attgenerated, a.attcollation,
        t.typnamespace, t.typname, t.typtype, t.typelem, t.typcollation,
        et.typnamespace AS elem_ns, et.typname AS elem_name, et.typtype AS elem_typtype,
        pg_catalog.pg_get_expr(ad.adbin, ad.adrelid) AS default_expr
      FROM pg_catalog.pg_attribute a
      JOIN pg_catalog.pg_type t ON t.oid = a.atttypid
      LEFT JOIN pg_catalog.pg_type et ON et.oid = t.typelem AND t.typelem <> 0
      LEFT JOIN pg_catalog.pg_attrdef ad ON ad.adrelid = a.attrelid AND ad.adnum = a.attnum
      WHERE a.attrelid = v_rec.rel_oid AND a.attnum > 0 AND NOT a.attisdropped
      ORDER BY a.attnum
    LOOP
      IF v_col.typnamespace = v_public_oid AND v_col.typtype = 'e' THEN
        v_col_type := format('%I.%I', v_schema, v_col.typname);
      ELSIF v_col.typelem <> 0 AND v_col.elem_ns = v_public_oid AND v_col.elem_typtype = 'e' THEN
        v_col_type := format('%I.%I[]', v_schema, v_col.elem_name);
      ELSE
        v_col_type := pg_catalog.format_type(v_col.atttypid, v_col.atttypmod);
      END IF;

      v_col_def := format('%I %s', v_col.attname, v_col_type);

      IF v_col.attcollation <> 0 AND v_col.attcollation <> v_col.typcollation THEN
        SELECT format(' COLLATE %I.%I', cn.nspname, col.collname)
        INTO v_sql
        FROM pg_catalog.pg_collation col
        JOIN pg_catalog.pg_namespace cn ON cn.oid = col.collnamespace
        WHERE col.oid = v_col.attcollation;
        v_col_def := v_col_def || COALESCE(v_sql, '');
      END IF;

      SELECT sc.relname
      INTO v_owned_seq
      FROM pg_catalog.pg_depend d
      JOIN pg_catalog.pg_class sc ON sc.oid = d.objid AND sc.relkind = 'S'
      WHERE d.refobjid = v_rec.rel_oid AND d.refobjsubid = v_col.attnum
        AND d.classid = 'pg_class'::regclass AND d.refclassid = 'pg_class'::regclass
        AND d.deptype = 'a'
      LIMIT 1;

      IF v_col.attidentity = 'a' THEN
        v_col_def := v_col_def || ' GENERATED ALWAYS AS IDENTITY';
      ELSIF v_col.attidentity = 'd' THEN
        v_col_def := v_col_def || ' GENERATED BY DEFAULT AS IDENTITY';
      ELSIF v_col.attgenerated = 's' AND v_col.default_expr IS NOT NULL THEN
        v_default_expr := regexp_replace(v_col.default_expr, '\m(?:"public"|public)\.', format('%I.', v_schema), 'g');
        v_col_def := v_col_def || ' GENERATED ALWAYS AS (' || v_default_expr || ') STORED';
      ELSIF v_owned_seq IS NOT NULL THEN
        v_col_def := v_col_def || format(' DEFAULT nextval(%L::regclass)', format('%I.%I', v_schema, v_owned_seq));
      ELSIF v_col.default_expr IS NOT NULL THEN
        v_default_expr := regexp_replace(v_col.default_expr, '\m(?:"public"|public)\.', format('%I.', v_schema), 'g');
        v_col_def := v_col_def || ' DEFAULT ' || v_default_expr;
      END IF;

      IF v_col.attnotnull THEN
        v_col_def := v_col_def || ' NOT NULL';
      END IF;

      IF v_cols_sql <> '' THEN
        v_cols_sql := v_cols_sql || ', ';
      END IF;
      v_cols_sql := v_cols_sql || v_col_def;
    END LOOP;

    EXECUTE format('CREATE TABLE %I.%I (%s)', v_schema, v_rec.table_name, v_cols_sql);
    v_cnt_tables := v_cnt_tables + 1;
  END LOOP;

  FOR v_rec IN
    SELECT sc.relname AS seq_name, tc.relname AS table_name, a.attname AS col_name
    FROM pg_catalog.pg_depend d
    JOIN pg_catalog.pg_class sc ON sc.oid = d.objid AND sc.relnamespace = v_public_oid AND sc.relkind = 'S'
    JOIN pg_catalog.pg_class tc ON tc.oid = d.refobjid AND tc.relnamespace = v_public_oid AND tc.relkind = 'r' AND tc.relname <> '_prisma_migrations'
    JOIN pg_catalog.pg_attribute a ON a.attrelid = tc.oid AND a.attnum = d.refobjsubid
    WHERE d.classid = 'pg_class'::regclass AND d.refclassid = 'pg_class'::regclass AND d.deptype = 'a'
    ORDER BY tc.relname, a.attnum
  LOOP
    EXECUTE format('ALTER SEQUENCE %I.%I OWNED BY %I.%I.%I', v_schema, v_rec.seq_name, v_schema, v_rec.table_name, v_rec.col_name);
  END LOOP;

  FOR v_rec IN
    SELECT c.relname AS table_name, con.conname AS constraint_name, con.contype,
           pg_catalog.pg_get_constraintdef(con.oid) AS con_def
    FROM pg_catalog.pg_constraint con
    JOIN pg_catalog.pg_class c ON c.oid = con.conrelid
    WHERE c.relnamespace = v_public_oid AND c.relkind = 'r' AND c.relname <> '_prisma_migrations'
      AND con.contype IN ('p', 'u', 'c', 'x')
      AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_depend d WHERE d.objid = c.oid AND d.deptype = 'e')
    ORDER BY CASE con.contype WHEN 'p' THEN 1 WHEN 'u' THEN 2 WHEN 'c' THEN 3 WHEN 'x' THEN 4 END, c.relname, con.conname
  LOOP
    v_sql := regexp_replace(v_rec.con_def, '\m(?:"public"|public)\.', format('%I.', v_schema), 'g');
    EXECUTE format('ALTER TABLE %I.%I ADD CONSTRAINT %I %s', v_schema, v_rec.table_name, v_rec.constraint_name, v_sql);
    v_cnt_constraints_non_fk := v_cnt_constraints_non_fk + 1;
  END LOOP;

  -- Stage 6 (Hardened): Preserve view reloptions (defaulting regular views to security_invoker = true)
  FOR v_rec IN
    SELECT c.oid AS view_oid, c.relname AS view_name, c.relkind, c.reloptions
    FROM pg_catalog.pg_class c
    WHERE c.relnamespace = v_public_oid
      AND c.relkind IN ('v', 'm')
      AND NOT EXISTS (
        SELECT 1 FROM pg_catalog.pg_depend d
        WHERE d.objid = c.oid AND d.deptype = 'e'
      )
    ORDER BY c.relkind, c.relname
  LOOP
    v_view_def := pg_catalog.pg_get_viewdef(v_rec.view_oid, true);
    v_view_def := regexp_replace(v_view_def, '\m(?:"public"|public)\.', format('%I.', v_schema), 'g');
    IF v_rec.relkind = 'v' THEN
      IF v_rec.reloptions IS NOT NULL AND array_length(v_rec.reloptions, 1) > 0 THEN
        v_view_opts := ' WITH (' || array_to_string(v_rec.reloptions, ', ') || ')';
      ELSE
        v_view_opts := ' WITH (security_invoker = true)';
      END IF;
      EXECUTE format('CREATE OR REPLACE VIEW %I.%I%s AS %s', v_schema, v_rec.view_name, v_view_opts, v_view_def);
    ELSE
      EXECUTE format('CREATE MATERIALIZED VIEW %I.%I AS %s', v_schema, v_rec.view_name, v_view_def);
    END IF;
    v_cnt_views := v_cnt_views + 1;
  END LOOP;

  FOREACH v_seed_tbl IN ARRAY ARRAY[
    'modules', 'screens', 'permissions', 'roles', 'role_permissions',
    'address_types', 'warehouse_statuses', 'countries', 'currencies', 'branch_types'
  ] LOOP
    IF EXISTS (
      SELECT 1 FROM pg_catalog.pg_class c
      WHERE c.relnamespace = v_public_oid AND c.relname = v_seed_tbl AND c.relkind = 'r'
    ) THEN
      EXECUTE format('INSERT INTO %I.%I OVERRIDING SYSTEM VALUE SELECT * FROM public.%I', v_schema, v_seed_tbl, v_seed_tbl);
      GET DIAGNOSTICS v_seed_count = ROW_COUNT;
      v_cnt_seed_rows := v_cnt_seed_rows + v_seed_count;

      FOR v_col IN
        SELECT a.attname AS col_name
        FROM pg_catalog.pg_attribute a
        JOIN pg_catalog.pg_class tc ON tc.oid = a.attrelid AND tc.relnamespace = v_public_oid AND tc.relname = v_seed_tbl
        WHERE a.attnum > 0 AND NOT a.attisdropped
          AND pg_catalog.pg_get_serial_sequence(format('%I.%I', v_schema, v_seed_tbl), a.attname) IS NOT NULL
      LOOP
        v_seq_name := pg_catalog.pg_get_serial_sequence(format('%I.%I', v_schema, v_seed_tbl), v_col.col_name);
        EXECUTE format('SELECT max(%I)::bigint FROM %I.%I', v_col.col_name, v_schema, v_seed_tbl) INTO v_max_id;
        IF v_max_id IS NOT NULL THEN
          PERFORM setval(v_seq_name, v_max_id, true);
        END IF;
      END LOOP;
    END IF;
  END LOOP;

  FOR v_rec IN
    SELECT
      src_tbl.relname AS src_table, con.conname AS constraint_name,
      tgt_ns.nspname AS tgt_ns, tgt_tbl.relname AS tgt_table,
      con.confupdtype, con.confdeltype, con.confmatchtype, con.condeferrable, con.condeferred,
      (SELECT string_agg(quote_ident(sa.attname), ', ' ORDER BY sk.ord)
       FROM unnest(con.conkey) WITH ORDINALITY AS sk(attnum, ord)
       JOIN pg_catalog.pg_attribute sa ON sa.attrelid = con.conrelid AND sa.attnum = sk.attnum) AS src_cols,
      (SELECT string_agg(quote_ident(ta.attname), ', ' ORDER BY tk.ord)
       FROM unnest(con.confkey) WITH ORDINALITY AS tk(attnum, ord)
       JOIN pg_catalog.pg_attribute ta ON ta.attrelid = con.confrelid AND ta.attnum = tk.attnum) AS tgt_cols
    FROM pg_catalog.pg_constraint con
    JOIN pg_catalog.pg_class src_tbl ON src_tbl.oid = con.conrelid
    JOIN pg_catalog.pg_class tgt_tbl ON tgt_tbl.oid = con.confrelid
    JOIN pg_catalog.pg_namespace tgt_ns ON tgt_ns.oid = tgt_tbl.relnamespace
    WHERE con.contype = 'f' AND src_tbl.relnamespace = v_public_oid AND src_tbl.relkind = 'r'
      AND src_tbl.relname <> '_prisma_migrations'
      AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_depend d WHERE d.objid = src_tbl.oid AND d.deptype = 'e')
    ORDER BY src_tbl.relname, con.conname
  LOOP
    v_target_schema := CASE WHEN v_rec.tgt_ns = 'public' THEN v_schema ELSE v_rec.tgt_ns END;
    v_fk_match := CASE v_rec.confmatchtype WHEN 'f' THEN ' MATCH FULL' WHEN 'p' THEN ' MATCH PARTIAL' ELSE '' END;
    v_fk_on_update := CASE v_rec.confupdtype WHEN 'c' THEN ' ON UPDATE CASCADE' WHEN 'n' THEN ' ON UPDATE SET NULL' WHEN 'd' THEN ' ON UPDATE SET DEFAULT' WHEN 'r' THEN ' ON UPDATE RESTRICT' ELSE '' END;
    v_fk_on_delete := CASE v_rec.confdeltype WHEN 'c' THEN ' ON DELETE CASCADE' WHEN 'n' THEN ' ON DELETE SET NULL' WHEN 'd' THEN ' ON DELETE SET DEFAULT' WHEN 'r' THEN ' ON DELETE RESTRICT' ELSE '' END;

    EXECUTE format(
      'ALTER TABLE %I.%I ADD CONSTRAINT %I FOREIGN KEY (%s) REFERENCES %I.%I (%s)%s%s%s%s',
      v_schema, v_rec.src_table, v_rec.constraint_name, v_rec.src_cols,
      v_target_schema, v_rec.tgt_table, v_rec.tgt_cols,
      v_fk_match, v_fk_on_update, v_fk_on_delete,
      CASE
        WHEN v_rec.condeferrable AND v_rec.condeferred THEN ' DEFERRABLE INITIALLY DEFERRED'
        WHEN v_rec.condeferrable THEN ' DEFERRABLE INITIALLY IMMEDIATE'
        ELSE ''
      END
    );
    v_cnt_foreign_keys := v_cnt_foreign_keys + 1;
  END LOOP;

  FOR v_rec IN
    SELECT ic.relname AS index_name, pg_catalog.pg_get_indexdef(ix.indexrelid) AS index_def
    FROM pg_catalog.pg_index ix
    JOIN pg_catalog.pg_class ic ON ic.oid = ix.indexrelid
    JOIN pg_catalog.pg_class tc ON tc.oid = ix.indrelid
    WHERE tc.relnamespace = v_public_oid AND tc.relkind = 'r' AND tc.relname <> '_prisma_migrations'
      AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_constraint con WHERE con.conindid = ix.indexrelid)
      AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_depend d WHERE d.objid = tc.oid AND d.deptype = 'e')
    ORDER BY tc.relname, ic.relname
  LOOP
    v_idx_def := regexp_replace(v_rec.index_def, '\mON (?:"public"|public)\.', format('ON %I.', v_schema), 'i');
    v_idx_def := regexp_replace(v_idx_def, '\m(?:"public"|public)\.', format('%I.', v_schema), 'g');
    EXECUTE v_idx_def;
    v_cnt_indexes := v_cnt_indexes + 1;
  END LOOP;

  -- Stage 10 (Hardened): Rewrite quoted or unquoted public in SET search_path
  FOR v_rec IN
    WITH target_procs AS MATERIALIZED (
      SELECT p.oid AS proc_oid, p.proname
      FROM pg_catalog.pg_proc p
      WHERE p.pronamespace = v_public_oid
        AND p.prokind IN ('f', 'p')
        AND p.proname <> 'rls_auto_enable'
        AND NOT EXISTS (
          SELECT 1 FROM pg_catalog.pg_depend d
          WHERE d.objid = p.oid AND d.deptype = 'e'
        )
    )
    SELECT tp.proname, pg_catalog.pg_get_functiondef(tp.proc_oid) AS fn_def
    FROM target_procs tp
    ORDER BY tp.proname, tp.proc_oid
  LOOP
    v_fn_def := v_rec.fn_def;
    v_fn_def := regexp_replace(
      v_fn_def,
      '(SET search_path TO[^;\n]*)(?:''public''|"public"|\mpublic\M)',
      E'\\1' || quote_literal(v_schema),
      'gi'
    );
    v_fn_def := regexp_replace(v_fn_def, '\m(?:"public"|public)\.', format('%I.', v_schema), 'g');
    EXECUTE v_fn_def;
    v_cnt_functions := v_cnt_functions + 1;
  END LOOP;

  FOR v_rec IN
    SELECT c.relname AS table_name, tg.tgname AS trigger_name, fn_ns.nspname AS fn_schema,
           pg_catalog.pg_get_triggerdef(tg.oid) AS trig_def
    FROM pg_catalog.pg_trigger tg
    JOIN pg_catalog.pg_class c ON c.oid = tg.tgrelid
    JOIN pg_catalog.pg_proc fp ON fp.oid = tg.tgfoid
    JOIN pg_catalog.pg_namespace fn_ns ON fn_ns.oid = fp.pronamespace
    WHERE c.relnamespace = v_public_oid AND c.relkind = 'r' AND c.relname <> '_prisma_migrations'
      AND NOT tg.tgisinternal
      AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_depend d WHERE d.objid = c.oid AND d.deptype = 'e')
    ORDER BY c.relname, tg.tgname
  LOOP
    v_trig_def := regexp_replace(v_rec.trig_def, '\mON (?:"public"|public)\.', format('ON %I.', v_schema), 'i');
    IF v_rec.fn_schema = 'public' THEN
      v_trig_def := regexp_replace(
        v_trig_def,
        '\mEXECUTE (FUNCTION|PROCEDURE) (?:(?:"public"|public)\.)?',
        format('EXECUTE FUNCTION %I.', v_schema),
        'i'
      );
    END IF;
    v_trig_def := regexp_replace(v_trig_def, '\m(?:"public"|public)\.', format('%I.', v_schema), 'g');
    EXECUTE v_trig_def;
    v_cnt_triggers := v_cnt_triggers + 1;
  END LOOP;

  FOR v_rec IN
    SELECT c.relname AS table_name, c.relrowsecurity, c.relforcerowsecurity
    FROM pg_catalog.pg_class c
    WHERE c.relnamespace = v_public_oid AND c.relkind = 'r' AND c.relname <> '_prisma_migrations'
      AND (c.relrowsecurity OR c.relforcerowsecurity)
      AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_depend d WHERE d.objid = c.oid AND d.deptype = 'e')
    ORDER BY c.relname
  LOOP
    IF v_rec.relrowsecurity THEN
      EXECUTE format('ALTER TABLE %I.%I ENABLE ROW LEVEL SECURITY', v_schema, v_rec.table_name);
    END IF;
    IF v_rec.relforcerowsecurity THEN
      EXECUTE format('ALTER TABLE %I.%I FORCE ROW LEVEL SECURITY', v_schema, v_rec.table_name);
    END IF;
  END LOOP;

  FOR v_rec IN
    SELECT pol.tablename, pol.policyname, pol.permissive, pol.roles, pol.cmd, pol.qual, pol.with_check
    FROM pg_catalog.pg_policies pol
    WHERE pol.schemaname = 'public' AND pol.tablename <> '_prisma_migrations'
    ORDER BY pol.tablename, pol.policyname
  LOOP
    SELECT string_agg(CASE WHEN r = 'public' THEN 'PUBLIC' ELSE quote_ident(r) END, ', ')
    INTO v_pol_roles
    FROM unnest(v_rec.roles) AS r;

    v_sql := format(
      'CREATE POLICY %I ON %I.%I AS %s FOR %s TO %s',
      v_rec.policyname, v_schema, v_rec.tablename, v_rec.permissive, v_rec.cmd, COALESCE(v_pol_roles, 'PUBLIC')
    );

    IF v_rec.qual IS NOT NULL THEN
      v_pol_qual := regexp_replace(v_rec.qual, '\m(?:"public"|public)\.', format('%I.', v_schema), 'g');
      v_sql := v_sql || ' USING (' || v_pol_qual || ')';
    END IF;

    IF v_rec.with_check IS NOT NULL THEN
      v_pol_check := regexp_replace(v_rec.with_check, '\m(?:"public"|public)\.', format('%I.', v_schema), 'g');
      v_sql := v_sql || ' WITH CHECK (' || v_pol_check || ')';
    END IF;

    EXECUTE v_sql;
    v_cnt_rls_policies := v_cnt_rls_policies + 1;
  END LOOP;

  -- Stage 12 (Hardened): Zero PUBLIC/anon privileges; mirror exact authenticated privileges from public
  PERFORM set_config('search_path', 'bluewave_core, pg_catalog, extensions, pg_temp', true);

  EXECUTE format('REVOKE ALL ON SCHEMA %I FROM PUBLIC, anon', v_schema);
  EXECUTE format('GRANT USAGE ON SCHEMA %I TO authenticated, service_role', v_schema);

  EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA %I FROM PUBLIC, anon, authenticated', v_schema);
  EXECUTE format('REVOKE ALL ON ALL SEQUENCES IN SCHEMA %I FROM PUBLIC, anon, authenticated', v_schema);
  EXECUTE format('REVOKE ALL ON ALL FUNCTIONS IN SCHEMA %I FROM PUBLIC, anon, authenticated', v_schema);

  EXECUTE format('GRANT ALL ON ALL TABLES IN SCHEMA %I TO service_role', v_schema);
  EXECUTE format('GRANT ALL ON ALL SEQUENCES IN SCHEMA %I TO service_role', v_schema);
  EXECUTE format('GRANT ALL ON ALL FUNCTIONS IN SCHEMA %I TO service_role', v_schema);

  -- Mirror exact authenticated table/view privileges from public (never blanket grant)
  FOR v_rec IN
    SELECT
      c.relname AS rel_name,
      pg_catalog.has_table_privilege('authenticated', c.oid, 'SELECT') AS can_select,
      pg_catalog.has_table_privilege('authenticated', c.oid, 'INSERT') AS can_insert,
      pg_catalog.has_table_privilege('authenticated', c.oid, 'UPDATE') AS can_update,
      pg_catalog.has_table_privilege('authenticated', c.oid, 'DELETE') AS can_delete
    FROM pg_catalog.pg_class c
    WHERE c.relnamespace = v_public_oid
      AND c.relkind IN ('r', 'v', 'm')
      AND c.relname <> '_prisma_migrations'
      AND NOT EXISTS (
        SELECT 1 FROM pg_catalog.pg_depend d
        WHERE d.objid = c.oid AND d.deptype = 'e'
      )
  LOOP
    v_sql := '';
    IF v_rec.can_select THEN v_sql := v_sql || 'SELECT'; END IF;
    IF v_rec.can_insert THEN v_sql := CASE WHEN v_sql = '' THEN 'INSERT' ELSE v_sql || ', INSERT' END; END IF;
    IF v_rec.can_update THEN v_sql := CASE WHEN v_sql = '' THEN 'UPDATE' ELSE v_sql || ', UPDATE' END; END IF;
    IF v_rec.can_delete THEN v_sql := CASE WHEN v_sql = '' THEN 'DELETE' ELSE v_sql || ', DELETE' END; END IF;
    IF v_sql <> '' THEN
      EXECUTE format('GRANT %s ON %I.%I TO authenticated', v_sql, v_schema, v_rec.rel_name);
    END IF;
  END LOOP;

  -- Mirror exact authenticated sequence privileges from public
  FOR v_rec IN
    SELECT
      c.relname AS seq_name,
      pg_catalog.has_sequence_privilege('authenticated', c.oid, 'USAGE') AS can_usage,
      pg_catalog.has_sequence_privilege('authenticated', c.oid, 'SELECT') AS can_select
    FROM pg_catalog.pg_class c
    WHERE c.relnamespace = v_public_oid
      AND c.relkind = 'S'
      AND NOT EXISTS (
        SELECT 1 FROM pg_catalog.pg_depend d
        WHERE d.objid = c.oid AND d.deptype = 'e'
      )
  LOOP
    v_sql := '';
    IF v_rec.can_usage THEN v_sql := 'USAGE'; END IF;
    IF v_rec.can_select THEN v_sql := CASE WHEN v_sql = '' THEN 'SELECT' ELSE v_sql || ', SELECT' END; END IF;
    IF v_sql <> '' THEN
      EXECUTE format('GRANT %s ON SEQUENCE %I.%I TO authenticated', v_sql, v_schema, v_rec.seq_name);
    END IF;
  END LOOP;

  -- Mirror exact authenticated function EXECUTE privileges from public (exclude service_role-only helpers)
  FOR v_rec IN
    SELECT
      p.proname AS fn_name,
      regexp_replace(
        pg_catalog.pg_get_function_identity_arguments(p.oid),
        '\m(?:"public"|public)\.',
        format('%I.', v_schema),
        'g'
      ) AS fn_args
    FROM pg_catalog.pg_proc p
    WHERE p.pronamespace = v_public_oid
      AND p.prokind IN ('f', 'p')
      AND p.proname <> 'rls_auto_enable'
      AND pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE')
      AND NOT EXISTS (
        SELECT 1 FROM pg_catalog.pg_depend d
        WHERE d.objid = p.oid AND d.deptype = 'e'
      )
  LOOP
    EXECUTE format('GRANT EXECUTE ON FUNCTION %I.%I(%s) TO authenticated', v_schema, v_rec.fn_name, v_rec.fn_args);
  END LOOP;

  EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA %I REVOKE ALL ON TABLES FROM PUBLIC, anon, authenticated', v_schema);
  EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA %I REVOKE ALL ON SEQUENCES FROM PUBLIC, anon, authenticated', v_schema);
  EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA %I REVOKE ALL ON FUNCTIONS FROM PUBLIC, anon, authenticated', v_schema);
  EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA %I GRANT ALL ON TABLES TO service_role', v_schema);
  EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA %I GRANT ALL ON SEQUENCES TO service_role', v_schema);
  EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA %I GRANT ALL ON FUNCTIONS TO service_role', v_schema);

  UPDATE bluewave_core.tenants
  SET tenant_schema_name = v_schema
  WHERE id = v_tenant.id;

  UPDATE bluewave_core.tenant_registration_requests
  SET tenant_schema_name = v_schema
  WHERE id = v_req.id;

  UPDATE bluewave_core.tenant_deployments
  SET
    database_ref = v_schema,
    provision_status = 'active',
    provisioned_at = now(),
    last_error = NULL
  WHERE tenant_id = v_tenant.id;

  RETURN jsonb_build_object(
    'status', 'provisioned',
    'tenant_id', v_tenant.id,
    'request_id', v_req.id,
    'tenant_schema_name', v_schema,
    'counts', jsonb_build_object(
      'enums', v_cnt_enums,
      'sequences', v_cnt_sequences,
      'tables', v_cnt_tables,
      'views', v_cnt_views,
      'constraints_non_fk', v_cnt_constraints_non_fk,
      'foreign_keys', v_cnt_foreign_keys,
      'indexes', v_cnt_indexes,
      'functions', v_cnt_functions,
      'triggers', v_cnt_triggers,
      'rls_policies', v_cnt_rls_policies,
      'seed_rows', v_cnt_seed_rows
    )
  );
END;
$$;
REVOKE ALL ON FUNCTION bluewave_core.provision_tenant_schema(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION bluewave_core.provision_tenant_schema(uuid) TO service_role;

CREATE OR REPLACE FUNCTION bluewave_core.approve_tenant_registration(
  p_request_id uuid,
  p_actor_platform_user_id uuid,
  p_deployment_mode text DEFAULT 'dedicated_schema'
)
RETURNS TABLE (
  tenant_id uuid,
  tenant_code text,
  tenant_schema_name text,
  request_status text,
  was_already_approved boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = bluewave_core, pg_catalog, extensions, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  v_req bluewave_core.tenant_registration_requests%ROWTYPE;
  v_existing_tenant_code text;
  v_existing_schema_name text;
  v_settings RECORD;
  v_tenant_id uuid;
  v_tenant_code text;
  v_base_slug text;
  v_slug text;
  v_provision_res jsonb;
  v_schema_name text;
  v_mode text := COALESCE(NULLIF(trim(p_deployment_mode), ''), 'dedicated_schema');
BEGIN
  PERFORM set_config('statement_timeout', '120000', true);
  PERFORM set_config('lock_timeout', '60000', true);

  IF v_mode NOT IN ('manual_pending', 'shared_schema', 'dedicated_schema', 'dedicated_db') THEN
    RAISE EXCEPTION 'Invalid deployment mode: %', v_mode USING ERRCODE = '22023';
  END IF;

  IF auth.role() <> 'service_role' THEN
    IF p_actor_platform_user_id IS DISTINCT FROM bluewave_core.current_platform_user_id() THEN
      RAISE EXCEPTION 'Actor ID must match authenticated caller.' USING ERRCODE = '42501';
    END IF;
    IF NOT bluewave_core.has_platform_permission('registrations.approve') THEN
      RAISE EXCEPTION 'Permission registrations.approve is required (sys_admin or app_owner).' USING ERRCODE = '42501';
    END IF;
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
    SELECT t.tenant_code, t.tenant_schema_name
    INTO v_existing_tenant_code, v_existing_schema_name
    FROM bluewave_core.tenants t
    WHERE t.id = v_req.approved_tenant_id;

    IF v_existing_schema_name IS NULL THEN
      v_provision_res := bluewave_core.provision_tenant_schema(p_request_id);
      v_existing_schema_name := v_provision_res ->> 'tenant_schema_name';
    END IF;

    RETURN QUERY SELECT
      v_req.approved_tenant_id,
      v_existing_tenant_code,
      v_existing_schema_name,
      'approved'::text,
      true;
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
    tenant_code, slug, company_name, legal_name, email, phone, country_id,
    timezone, default_currency_code, owner_name, owner_email, status,
    is_public_reference, public_reference_opted_out, registered_at
  )
  VALUES (
    v_tenant_code, v_slug, v_req.company_name, v_req.company_name, lower(v_req.email),
    v_req.phone, v_req.country_id, COALESCE(v_settings.default_timezone, 'UTC'),
    COALESCE(v_settings.default_currency_code, 'USD'), v_req.contact_name, lower(v_req.email),
    'onboarding', false, false, v_req.created_at
  )
  RETURNING id INTO v_tenant_id;

  INSERT INTO bluewave_core.tenant_settings (tenant_id, locale, invoice_email, auto_renew_enabled, allow_marketing_showcase)
  VALUES (v_tenant_id, COALESCE(v_settings.default_locale, 'en'), lower(v_req.email), true, false);

  INSERT INTO bluewave_core.tenant_contacts (tenant_id, full_name, email, phone, role_title, is_primary_owner, is_billing_contact, is_technical_contact)
  VALUES (v_tenant_id, v_req.contact_name, lower(v_req.email), v_req.phone, 'Primary Owner', true, true, true);

  INSERT INTO bluewave_core.tenant_deployments (tenant_id, deployment_mode, provision_status, provisioned_at)
  VALUES (v_tenant_id, v_mode, 'provisioning', NULL);

  INSERT INTO bluewave_core.tenant_business_activities (tenant_id, business_activity_id, is_primary)
  SELECT v_tenant_id, rra.business_activity_id, (row_number() OVER (ORDER BY rra.created_at ASC, rra.business_activity_id ASC) = 1)
  FROM bluewave_core.tenant_registration_request_activities rra
  WHERE rra.request_id = p_request_id
  ON CONFLICT (tenant_id, business_activity_id) DO NOTHING;

  INSERT INTO bluewave_core.tenant_products (tenant_id, product_id, status, enabled_at)
  SELECT v_tenant_id, rrp.product_id, 'enabled', now()
  FROM bluewave_core.tenant_registration_request_products rrp
  WHERE rrp.request_id = p_request_id
  ON CONFLICT (tenant_id, product_id) DO NOTHING;

  INSERT INTO bluewave_core.tenant_onboarding_steps (tenant_id, step_code, title, status, step_order)
  VALUES
    (v_tenant_id, 'company_profile', 'Verify company profile & tax details', 'pending', 1),
    (v_tenant_id, 'products_activation', 'Confirm enabled products & modules', 'pending', 2),
    (v_tenant_id, 'billing_setup', 'Configure subscription plan & billing contacts', 'pending', 3),
    (v_tenant_id, 'workspace_launch', 'Complete deployment & workspace handover', 'pending', 4)
  ON CONFLICT (tenant_id, step_code) DO NOTHING;

  INSERT INTO bluewave_core.tenant_status_history (tenant_id, from_status, to_status, reason, changed_by)
  VALUES (v_tenant_id, NULL, 'onboarding', 'Provisioned via approval of registration request ' || v_req.request_code, p_actor_platform_user_id);

  UPDATE bluewave_core.tenant_registration_requests
  SET approved_tenant_id = v_tenant_id
  WHERE id = p_request_id;

  v_provision_res := bluewave_core.provision_tenant_schema(p_request_id);
  v_schema_name := v_provision_res ->> 'tenant_schema_name';

  UPDATE bluewave_core.tenant_registration_requests
  SET
    status = 'approved',
    reviewed_by = p_actor_platform_user_id,
    reviewed_at = now(),
    approved_tenant_id = v_tenant_id,
    tenant_schema_name = v_schema_name
  WHERE id = p_request_id;

  INSERT INTO bluewave_core.tenant_registration_request_history (request_id, from_status, to_status, note, changed_by)
  VALUES (p_request_id, v_req.status, 'approved', 'Approved and provisioned tenant ' || v_tenant_code || ' (schema ' || v_schema_name || ', mode ' || v_mode || ')', p_actor_platform_user_id);

  RETURN QUERY SELECT v_tenant_id, v_tenant_code, v_schema_name, 'approved'::text, false;
END;
$$;
REVOKE ALL ON FUNCTION bluewave_core.approve_tenant_registration(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION bluewave_core.approve_tenant_registration(uuid, uuid, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION bluewave_core.deprovision_tenant_schema(
  p_tenant_id uuid,
  p_confirm_schema_name text,
  p_actor_platform_user_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = bluewave_core, pg_catalog, pg_temp
AS $$
DECLARE
  v_tenant bluewave_core.tenants%ROWTYPE;
  v_schema text := trim(COALESCE(p_confirm_schema_name, ''));
BEGIN
  IF p_tenant_id IS NULL THEN
    RAISE EXCEPTION 'p_tenant_id is required.' USING ERRCODE = '22023';
  END IF;

  IF p_actor_platform_user_id IS NOT NULL AND NOT bluewave_core.actor_has_platform_permission(p_actor_platform_user_id, 'tenants.delete') THEN
    RAISE EXCEPTION 'Actor lacks active tenants.delete permission.' USING ERRCODE = '42501';
  END IF;

  IF v_schema = '' THEN
    RAISE EXCEPTION 'p_confirm_schema_name confirmation is required.' USING ERRCODE = '22023';
  END IF;

  IF v_schema IN ('public', 'bluewave_core', 'auth', 'storage', 'extensions', 'graphql', 'pgmq', 'vault', 'information_schema')
     OR v_schema LIKE 'pg_%'
     OR v_schema !~ '^tenant_[a-z0-9][a-z0-9_]*$'
  THEN
    RAISE EXCEPTION 'Refusing to drop protected or invalid schema: %', v_schema
      USING ERRCODE = '42501';
  END IF;

  SELECT *
  INTO v_tenant
  FROM bluewave_core.tenants
  WHERE id = p_tenant_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Tenant % was not found.', p_tenant_id USING ERRCODE = 'P0002';
  END IF;

  IF v_tenant.tenant_schema_name IS NULL THEN
    RAISE EXCEPTION 'Tenant % does not have an assigned tenant_schema_name.', p_tenant_id
      USING ERRCODE = '22023';
  END IF;

  IF v_tenant.tenant_schema_name <> v_schema THEN
    RAISE EXCEPTION 'Schema confirmation mismatch for tenant %: expected %, got %.',
      p_tenant_id, v_tenant.tenant_schema_name, v_schema
      USING ERRCODE = '22023';
  END IF;

  EXECUTE format('DROP SCHEMA IF EXISTS %I CASCADE', v_schema);

  UPDATE bluewave_core.tenants
  SET tenant_schema_name = NULL, status = 'archived'
  WHERE id = p_tenant_id;

  UPDATE bluewave_core.tenant_registration_requests
  SET tenant_schema_name = NULL
  WHERE approved_tenant_id = p_tenant_id;

  UPDATE bluewave_core.tenant_deployments
  SET provision_status = 'suspended', database_ref = NULL, last_error = 'Schema ' || v_schema || ' deprovisioned'
  WHERE tenant_id = p_tenant_id;

  INSERT INTO bluewave_core.tenant_status_history (tenant_id, from_status, to_status, reason, changed_by)
  VALUES (p_tenant_id, v_tenant.status, 'archived', 'Deprovisioned and dropped tenant schema ' || v_schema, p_actor_platform_user_id);

  RETURN jsonb_build_object(
    'status', 'deprovisioned',
    'tenant_id', p_tenant_id,
    'dropped_schema_name', v_schema
  );
END;
$$;
REVOKE ALL ON FUNCTION bluewave_core.deprovision_tenant_schema(uuid, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION bluewave_core.deprovision_tenant_schema(uuid, text, uuid) TO service_role;

-- =============================================================================
-- 5. GRANULAR RLS WRITE POLICIES & IMMUTABILITY TRIGGERS
-- =============================================================================

-- 5A. RBAC: prevent non-sys_admin/non-roles.manage from assigning sys_admin or modifying own roles
DROP POLICY IF EXISTS platform_user_roles_write ON bluewave_core.platform_user_roles;
CREATE POLICY platform_user_roles_write ON bluewave_core.platform_user_roles
  FOR ALL TO authenticated
  USING (
    (
      bluewave_core.has_platform_permission('platform_users.manage')
      OR bluewave_core.has_platform_permission('roles.manage')
    )
    AND platform_user_id <> bluewave_core.current_platform_user_id()
    AND (
      bluewave_core.has_platform_permission('roles.manage')
      OR NOT EXISTS (
        SELECT 1 FROM bluewave_core.platform_roles pr
        WHERE pr.id = platform_user_roles.role_id AND pr.code = 'sys_admin'
      )
    )
  )
  WITH CHECK (
    (
      bluewave_core.has_platform_permission('platform_users.manage')
      OR bluewave_core.has_platform_permission('roles.manage')
    )
    AND platform_user_id <> bluewave_core.current_platform_user_id()
    AND (
      bluewave_core.has_platform_permission('roles.manage')
      OR NOT EXISTS (
        SELECT 1 FROM bluewave_core.platform_roles pr
        WHERE pr.id = platform_user_roles.role_id AND pr.code = 'sys_admin'
      )
    )
  );

-- 5B. Audit Logs: disallow forged authenticated INSERTs
DROP POLICY IF EXISTS platform_audit_logs_insert ON bluewave_core.platform_audit_logs;

-- 5C. Notifications & Delivery Logs: scope to recipient or notifications.manage / audit.view
DROP POLICY IF EXISTS p_staff_select ON bluewave_core.notifications;
CREATE POLICY p_staff_select ON bluewave_core.notifications
  FOR SELECT TO authenticated
  USING (
    bluewave_core.has_platform_permission('notifications.manage')
    OR EXISTS (
      SELECT 1 FROM bluewave_core.notification_recipients nr
      WHERE nr.notification_id = notifications.id
        AND nr.recipient_platform_user_id = bluewave_core.current_platform_user_id()
    )
  );

DROP POLICY IF EXISTS p_staff_select ON bluewave_core.notification_events;
CREATE POLICY p_staff_select ON bluewave_core.notification_events
  FOR SELECT TO authenticated
  USING (
    bluewave_core.has_platform_permission('notifications.manage')
    OR bluewave_core.has_platform_permission('audit.view')
  );

DROP POLICY IF EXISTS p_staff_select ON bluewave_core.notification_delivery_logs;
CREATE POLICY p_staff_select ON bluewave_core.notification_delivery_logs
  FOR SELECT TO authenticated
  USING (
    bluewave_core.has_platform_permission('notifications.manage')
    OR bluewave_core.has_platform_permission('audit.view')
  );

-- 5D. Tenants: split INSERT / UPDATE / DELETE permissions accurately
DROP POLICY IF EXISTS tenants_write ON bluewave_core.tenants;
CREATE POLICY tenants_insert ON bluewave_core.tenants
  FOR INSERT TO authenticated
  WITH CHECK (bluewave_core.has_platform_permission('tenants.create'));
CREATE POLICY tenants_update ON bluewave_core.tenants
  FOR UPDATE TO authenticated
  USING (
    bluewave_core.has_platform_permission('tenants.update')
    OR bluewave_core.has_platform_permission('tenants.suspend')
  )
  WITH CHECK (
    bluewave_core.has_platform_permission('tenants.update')
    OR bluewave_core.has_platform_permission('tenants.suspend')
  );
CREATE POLICY tenants_delete ON bluewave_core.tenants
  FOR DELETE TO authenticated
  USING (bluewave_core.has_platform_permission('tenants.delete'));

-- 5E. Plan versions: immutable once created (authenticated INSERT only)
DROP POLICY IF EXISTS plan_versions_write ON bluewave_core.plan_versions;
CREATE POLICY plan_versions_insert ON bluewave_core.plan_versions
  FOR INSERT TO authenticated
  WITH CHECK (
    bluewave_core.has_platform_permission('plans.create')
    OR bluewave_core.has_platform_permission('plans.update')
  );

-- 5F. Payments family: granular per-table command policies
DROP POLICY IF EXISTS refunds_write ON bluewave_core.refunds;
CREATE POLICY refunds_write ON bluewave_core.refunds
  FOR ALL TO authenticated
  USING (bluewave_core.has_platform_permission('payments.refund'))
  WITH CHECK (bluewave_core.has_platform_permission('payments.refund'));

DROP POLICY IF EXISTS payment_allocations_write ON bluewave_core.payment_allocations;
CREATE POLICY payment_allocations_insert ON bluewave_core.payment_allocations
  FOR INSERT TO authenticated
  WITH CHECK (bluewave_core.has_platform_permission('payments.reconcile'));

DROP POLICY IF EXISTS payment_webhook_events_write ON bluewave_core.payment_webhook_events;

DROP POLICY IF EXISTS payments_write ON bluewave_core.payments;
CREATE POLICY payments_insert ON bluewave_core.payments
  FOR INSERT TO authenticated
  WITH CHECK (bluewave_core.has_platform_permission('payments.record'));
CREATE POLICY payments_update ON bluewave_core.payments
  FOR UPDATE TO authenticated
  USING (
    bluewave_core.has_platform_permission('payments.record')
    OR bluewave_core.has_platform_permission('payments.reconcile')
  )
  WITH CHECK (
    bluewave_core.has_platform_permission('payments.record')
    OR bluewave_core.has_platform_permission('payments.reconcile')
  );

DROP POLICY IF EXISTS payment_transactions_write ON bluewave_core.payment_transactions;
CREATE POLICY payment_transactions_insert ON bluewave_core.payment_transactions
  FOR INSERT TO authenticated
  WITH CHECK (
    bluewave_core.has_platform_permission('payments.record')
    OR bluewave_core.has_platform_permission('payments.reconcile')
    OR bluewave_core.has_platform_permission('payments.refund')
  );

-- 5G. Invoices family: granular per-table command policies + child immutability triggers
DROP POLICY IF EXISTS invoices_write ON bluewave_core.invoices;
CREATE POLICY invoices_insert ON bluewave_core.invoices
  FOR INSERT TO authenticated
  WITH CHECK (
    bluewave_core.has_platform_permission('invoices.create')
    OR bluewave_core.has_platform_permission('invoices.manage')
  );
CREATE POLICY invoices_update ON bluewave_core.invoices
  FOR UPDATE TO authenticated
  USING (
    bluewave_core.has_platform_permission('invoices.manage')
    OR bluewave_core.has_platform_permission('invoices.update')
    OR bluewave_core.has_platform_permission('invoices.finalize')
    OR bluewave_core.has_platform_permission('invoices.void')
  )
  WITH CHECK (
    bluewave_core.has_platform_permission('invoices.manage')
    OR bluewave_core.has_platform_permission('invoices.update')
    OR bluewave_core.has_platform_permission('invoices.finalize')
    OR bluewave_core.has_platform_permission('invoices.void')
  );

DROP POLICY IF EXISTS invoice_sequences_write ON bluewave_core.invoice_sequences;

DROP POLICY IF EXISTS credit_notes_write ON bluewave_core.credit_notes;
CREATE POLICY credit_notes_write ON bluewave_core.credit_notes
  FOR ALL TO authenticated
  USING (bluewave_core.has_platform_permission('credit_notes.issue'))
  WITH CHECK (bluewave_core.has_platform_permission('credit_notes.issue'));

DROP POLICY IF EXISTS credit_note_lines_write ON bluewave_core.credit_note_lines;
CREATE POLICY credit_note_lines_insert ON bluewave_core.credit_note_lines
  FOR INSERT TO authenticated
  WITH CHECK (bluewave_core.has_platform_permission('credit_notes.issue'));

DROP POLICY IF EXISTS invoice_adjustments_write ON bluewave_core.invoice_adjustments;
CREATE POLICY invoice_adjustments_insert ON bluewave_core.invoice_adjustments
  FOR INSERT TO authenticated
  WITH CHECK (
    bluewave_core.has_platform_permission('invoices.manage')
    OR bluewave_core.has_platform_permission('invoices.update')
  );

-- Add immutability triggers to child financial tables omitted in 0020
CREATE OR REPLACE FUNCTION bluewave_core.enforce_finalized_invoice_line_tax_immutability()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = bluewave_core, pg_catalog, pg_temp
AS $$
DECLARE
  v_line_id uuid;
  v_finalized_at timestamptz;
BEGIN
  v_line_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.invoice_line_id ELSE NEW.invoice_line_id END;
  SELECT i.finalized_at
  INTO v_finalized_at
  FROM bluewave_core.invoice_lines il
  JOIN bluewave_core.invoices i ON i.id = il.invoice_id
  WHERE il.id = v_line_id;

  IF v_finalized_at IS NOT NULL THEN
    RAISE EXCEPTION 'Cannot % invoice_line_taxes on finalized invoice.', TG_OP USING ERRCODE = '42501';
  END IF;

  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;

DROP TRIGGER IF EXISTS trg_invoice_line_taxes_finalized_immutable ON bluewave_core.invoice_line_taxes;
CREATE TRIGGER trg_invoice_line_taxes_finalized_immutable
  BEFORE INSERT OR UPDATE OR DELETE ON bluewave_core.invoice_line_taxes
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.enforce_finalized_invoice_line_tax_immutability();

DROP TRIGGER IF EXISTS trg_invoice_adjustments_append_only ON bluewave_core.invoice_adjustments;
CREATE TRIGGER trg_invoice_adjustments_append_only
  BEFORE UPDATE OR DELETE ON bluewave_core.invoice_adjustments
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.prevent_finalized_mutation('append_only');

CREATE OR REPLACE FUNCTION bluewave_core.enforce_issued_credit_note_line_immutability()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = bluewave_core, pg_catalog, pg_temp
AS $$
DECLARE
  v_cn_id uuid;
  v_issued_at timestamptz;
BEGIN
  v_cn_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.credit_note_id ELSE NEW.credit_note_id END;
  SELECT cn.issued_at
  INTO v_issued_at
  FROM bluewave_core.credit_notes cn
  WHERE cn.id = v_cn_id;

  IF v_issued_at IS NOT NULL THEN
    RAISE EXCEPTION 'Cannot % credit_note_lines on issued credit note %.', TG_OP, v_cn_id
      USING ERRCODE = '42501';
  END IF;

  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;

DROP TRIGGER IF EXISTS trg_credit_note_lines_immutable ON bluewave_core.credit_note_lines;
CREATE TRIGGER trg_credit_note_lines_immutable
  BEFORE UPDATE OR DELETE ON bluewave_core.credit_note_lines
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.enforce_issued_credit_note_line_immutability();

-- =============================================================================
-- 6. STORAGE BUCKET POLICY & MIME HARDENING
-- =============================================================================
DROP POLICY IF EXISTS bluewave_private_docs_read ON storage.objects;
DROP POLICY IF EXISTS bluewave_private_docs_write ON storage.objects;
DROP POLICY IF EXISTS bluewave_private_docs_select_scoped ON storage.objects;
DROP POLICY IF EXISTS bluewave_private_docs_insert_scoped ON storage.objects;
DROP POLICY IF EXISTS bluewave_private_docs_update_scoped ON storage.objects;
DROP POLICY IF EXISTS bluewave_private_docs_delete_scoped ON storage.objects;

CREATE POLICY bluewave_private_docs_select_scoped ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'bluewave-private-docs'
    AND (
      ((storage.foldername(name))[1] = 'invoices' AND bluewave_core.has_platform_permission('invoices.view'))
      OR ((storage.foldername(name))[1] = 'exports' AND bluewave_core.has_platform_permission('tenants.export'))
      OR ((storage.foldername(name))[1] = 'registrations' AND bluewave_core.has_platform_permission('registrations.view'))
      OR ((storage.foldername(name))[1] = 'support' AND bluewave_core.has_platform_permission('support.view'))
    )
  );

CREATE POLICY bluewave_private_docs_insert_scoped ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'bluewave-private-docs'
    AND (
      ((storage.foldername(name))[1] = 'invoices' AND (bluewave_core.has_platform_permission('invoices.create') OR bluewave_core.has_platform_permission('invoices.finalize')))
      OR ((storage.foldername(name))[1] = 'exports' AND bluewave_core.has_platform_permission('tenants.export'))
      OR ((storage.foldername(name))[1] = 'registrations' AND (bluewave_core.has_platform_permission('registrations.review') OR bluewave_core.has_platform_permission('registrations.approve')))
      OR ((storage.foldername(name))[1] = 'support' AND bluewave_core.has_platform_permission('support.manage'))
    )
  );

CREATE POLICY bluewave_private_docs_update_scoped ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    bucket_id = 'bluewave-private-docs'
    AND (
      ((storage.foldername(name))[1] IN ('invoices', 'exports') AND bluewave_core.has_platform_permission('roles.manage'))
      OR ((storage.foldername(name))[1] = 'registrations' AND (bluewave_core.has_platform_permission('registrations.review') OR bluewave_core.has_platform_permission('registrations.approve')))
      OR ((storage.foldername(name))[1] = 'support' AND bluewave_core.has_platform_permission('support.manage'))
    )
  )
  WITH CHECK (
    bucket_id = 'bluewave-private-docs'
    AND (
      ((storage.foldername(name))[1] IN ('invoices', 'exports') AND bluewave_core.has_platform_permission('roles.manage'))
      OR ((storage.foldername(name))[1] = 'registrations' AND (bluewave_core.has_platform_permission('registrations.review') OR bluewave_core.has_platform_permission('registrations.approve')))
      OR ((storage.foldername(name))[1] = 'support' AND bluewave_core.has_platform_permission('support.manage'))
    )
  );

CREATE POLICY bluewave_private_docs_delete_scoped ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'bluewave-private-docs'
    AND (
      ((storage.foldername(name))[1] IN ('invoices', 'exports', 'registrations') AND bluewave_core.has_platform_permission('roles.manage'))
      OR ((storage.foldername(name))[1] = 'support' AND bluewave_core.has_platform_permission('support.manage'))
    )
  );

-- Disallow SVG XSS vector in public assets bucket
UPDATE storage.buckets
SET allowed_mime_types = ARRAY['image/png', 'image/jpeg', 'image/webp', 'video/mp4']
WHERE id = 'bluewave-public-assets';

-- =============================================================================
-- 7. PUBLIC VIEWS HARDENING (v_public_plans & v_public_customers)
-- =============================================================================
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
  ) AS addons,
  COALESCE(
    (
      SELECT jsonb_agg(
        jsonb_build_object(
          'product_id', p.id,
          'code', p.code,
          'name', p.name,
          'slug', p.slug,
          'product_type', p.product_type,
          'modules', COALESCE(
            (
              SELECT jsonb_agg(
                jsonb_build_object(
                  'id', pm.id,
                  'code', pm.code,
                  'name', pm.name,
                  'is_core', pm.is_core
                )
                ORDER BY pm.display_order ASC, pm.name ASC
              )
              FROM bluewave_core.plan_version_product_modules pvpm
              JOIN bluewave_core.product_modules pm ON pm.id = pvpm.product_module_id
              WHERE pvpm.plan_version_product_id = pvp.id
                AND pvpm.is_enabled = true
            ),
            '[]'::jsonb
          )
        )
        ORDER BY p.display_order ASC, p.name ASC
      )
      FROM bluewave_core.plan_version_products pvp
      JOIN bluewave_core.products p
        ON p.id = pvp.product_id
       AND p.status = 'published'
       AND p.is_public_visible = true
       AND p.deleted_at IS NULL
      WHERE pvp.plan_version_id = pv.id
    ),
    '[]'::jsonb
  ) AS products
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

GRANT SELECT ON bluewave_core.v_public_plans TO anon, authenticated, service_role;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON bluewave_core.v_public_plans FROM anon, authenticated;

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
  AND t.deleted_at IS NULL
  AND EXISTS (
    SELECT 1
    FROM bluewave_core.public_site_settings pss
    WHERE pss.setting_key = 'default'
      AND pss.show_public_customers = true
  );

GRANT SELECT ON bluewave_core.v_public_customers TO anon, authenticated, service_role;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON bluewave_core.v_public_customers FROM anon, authenticated;

-- =============================================================================
-- 8. DISTRIBUTED RATE LIMIT BUCKETS + ATOMIC SECURITY / FINANCIAL RPCS
-- =============================================================================

-- 8A. Distributed Rate Limit Table & RPC
CREATE TABLE IF NOT EXISTS bluewave_core.rate_limit_buckets (
  bucket_key text PRIMARY KEY,
  window_start timestamptz NOT NULL DEFAULT now(),
  hit_count int NOT NULL DEFAULT 1 CHECK (hit_count >= 0),
  expires_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_rate_limit_buckets_expires
  ON bluewave_core.rate_limit_buckets (expires_at);

ALTER TABLE bluewave_core.rate_limit_buckets ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.rate_limit_buckets FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE bluewave_core.rate_limit_buckets FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE bluewave_core.rate_limit_buckets TO service_role;

DROP POLICY IF EXISTS rate_limit_buckets_service_role ON bluewave_core.rate_limit_buckets;
CREATE POLICY rate_limit_buckets_service_role ON bluewave_core.rate_limit_buckets
  FOR ALL TO service_role
  USING (true)
  WITH CHECK (true);

CREATE OR REPLACE FUNCTION bluewave_core.consume_rate_limit(
  p_bucket_key text,
  p_window_ms int,
  p_limit int
)
RETURNS TABLE (
  allowed boolean,
  remaining int,
  retry_after_seconds int
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = bluewave_core, pg_catalog, pg_temp
AS $$
DECLARE
  v_now timestamptz := clock_timestamp();
  v_window interval := make_interval(secs => GREATEST(1, p_window_ms) / 1000.0);
  v_row bluewave_core.rate_limit_buckets%ROWTYPE;
BEGIN
  IF p_bucket_key IS NULL OR length(trim(p_bucket_key)) = 0 OR p_limit <= 0 THEN
    RAISE EXCEPTION 'Invalid rate limit arguments.' USING ERRCODE = '22023';
  END IF;

  -- Opportunistic bounded cleanup of expired entries
  DELETE FROM bluewave_core.rate_limit_buckets
  WHERE expires_at < v_now
    AND bucket_key IN (
      SELECT bucket_key FROM bluewave_core.rate_limit_buckets
      WHERE expires_at < v_now
      LIMIT 64
    );

  INSERT INTO bluewave_core.rate_limit_buckets (
    bucket_key, window_start, hit_count, expires_at, updated_at
  )
  VALUES (
    p_bucket_key, v_now, 1, v_now + v_window, v_now
  )
  ON CONFLICT (bucket_key) DO UPDATE SET
    window_start = CASE
      WHEN bluewave_core.rate_limit_buckets.expires_at <= v_now THEN v_now
      ELSE bluewave_core.rate_limit_buckets.window_start
    END,
    hit_count = CASE
      WHEN bluewave_core.rate_limit_buckets.expires_at <= v_now THEN 1
      ELSE bluewave_core.rate_limit_buckets.hit_count + 1
    END,
    expires_at = CASE
      WHEN bluewave_core.rate_limit_buckets.expires_at <= v_now THEN v_now + v_window
      ELSE bluewave_core.rate_limit_buckets.expires_at
    END,
    updated_at = v_now
  RETURNING * INTO v_row;

  IF v_row.hit_count > p_limit THEN
    RETURN QUERY SELECT
      false,
      0,
      GREATEST(1, CEIL(EXTRACT(EPOCH FROM (v_row.expires_at - v_now)))::int);
  ELSE
    RETURN QUERY SELECT
      true,
      GREATEST(0, p_limit - v_row.hit_count),
      0;
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION bluewave_core.consume_rate_limit(text, int, int) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION bluewave_core.consume_rate_limit(text, int, int) TO service_role;

-- 8B. Atomic Payment Allocation RPC (CRIT-02 + HIGH-12)
CREATE OR REPLACE FUNCTION bluewave_core.allocate_payment_to_invoice_atomic(
  p_payment_id uuid,
  p_invoice_id uuid,
  p_amount numeric,
  p_actor_platform_user_id uuid DEFAULT NULL
)
RETURNS TABLE (
  allocation_id uuid,
  invoice_status text,
  payment_allocated_amount numeric,
  invoice_amount_due numeric
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = bluewave_core, pg_catalog, extensions, pg_temp
AS $$
DECLARE
  v_pay bluewave_core.payments%ROWTYPE;
  v_inv bluewave_core.invoices%ROWTYPE;
  v_available numeric(18, 4);
  v_alloc_id uuid;
  v_new_allocated numeric(18, 4);
  v_new_paid numeric(18, 4);
  v_new_due numeric(18, 4);
  v_new_inv_status text;
  v_now timestamptz := now();
BEGIN
  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Allocation amount must be positive.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_pay
  FROM bluewave_core.payments
  WHERE id = p_payment_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payment % not found.', p_payment_id USING ERRCODE = 'P0002';
  END IF;

  IF v_pay.status <> 'succeeded' THEN
    RAISE EXCEPTION 'Only succeeded payments can be allocated (current status: %).', v_pay.status
      USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_inv
  FROM bluewave_core.invoices
  WHERE id = p_invoice_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invoice % not found.', p_invoice_id USING ERRCODE = 'P0002';
  END IF;

  IF v_pay.tenant_id <> v_inv.tenant_id THEN
    RAISE EXCEPTION 'Payment and invoice belong to different tenants.' USING ERRCODE = '42501';
  END IF;

  IF v_inv.status NOT IN ('open', 'partially_paid', 'overdue') THEN
    RAISE EXCEPTION 'Invoice in status % cannot receive payment allocations.', v_inv.status
      USING ERRCODE = '22023';
  END IF;

  IF v_pay.currency_code <> v_inv.currency_code THEN
    RAISE EXCEPTION 'Currency mismatch (% vs %).', v_pay.currency_code, v_inv.currency_code
      USING ERRCODE = '22023';
  END IF;

  v_available := ROUND(v_pay.amount - v_pay.allocated_amount - v_pay.refunded_amount, 4);
  IF p_amount > v_available + 0.0001 THEN
    RAISE EXCEPTION 'Allocation amount (%) exceeds available payment balance (%).', p_amount, v_available
      USING ERRCODE = '22023';
  END IF;

  IF p_amount > v_inv.amount_due + 0.0001 THEN
    RAISE EXCEPTION 'Allocation amount (%) exceeds invoice amount due (%).', p_amount, v_inv.amount_due
      USING ERRCODE = '22023';
  END IF;

  INSERT INTO bluewave_core.payment_allocations (
    payment_id, invoice_id, amount, allocated_at, allocated_by
  )
  VALUES (
    p_payment_id, p_invoice_id, ROUND(p_amount, 4), v_now, p_actor_platform_user_id
  )
  RETURNING id INTO v_alloc_id;

  v_new_allocated := ROUND(v_pay.allocated_amount + p_amount, 4);
  UPDATE bluewave_core.payments
  SET allocated_amount = v_new_allocated
  WHERE id = p_payment_id;

  v_new_paid := ROUND(v_inv.amount_paid + p_amount, 4);
  v_new_due := GREATEST(0, ROUND(v_inv.amount_due - p_amount, 4));
  v_new_inv_status := CASE WHEN v_new_due <= 0.0001 THEN 'paid' ELSE 'partially_paid' END;

  UPDATE bluewave_core.invoices
  SET
    amount_paid = v_new_paid,
    amount_due = v_new_due,
    status = v_new_inv_status,
    paid_at = CASE WHEN v_new_inv_status = 'paid' THEN COALESCE(v_inv.paid_at, v_now) ELSE v_inv.paid_at END
  WHERE id = p_invoice_id;

  INSERT INTO bluewave_core.invoice_events (
    invoice_id, event_type, actor_platform_user_id, payload
  )
  VALUES (
    p_invoice_id,
    'payment.allocated',
    p_actor_platform_user_id,
    jsonb_build_object('paymentId', p_payment_id, 'amount', ROUND(p_amount, 4))
  );

  RETURN QUERY SELECT v_alloc_id, v_new_inv_status, v_new_allocated, v_new_due;
END;
$$;
REVOKE ALL ON FUNCTION bluewave_core.allocate_payment_to_invoice_atomic(uuid, uuid, numeric, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION bluewave_core.allocate_payment_to_invoice_atomic(uuid, uuid, numeric, uuid) TO service_role;

-- 8C. Atomic Refund Reservation & Finalization RPCs (HIGH-12)
CREATE OR REPLACE FUNCTION bluewave_core.reserve_payment_refund_atomic(
  p_payment_id uuid,
  p_amount numeric,
  p_reason text,
  p_refund_number text,
  p_invoice_id uuid DEFAULT NULL,
  p_actor_platform_user_id uuid DEFAULT NULL
)
RETURNS TABLE (
  refund_id uuid,
  refund_number text,
  currency_code text,
  external_reference text,
  provider_code text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = bluewave_core, pg_catalog, extensions, pg_temp
AS $$
DECLARE
  v_pay bluewave_core.payments%ROWTYPE;
  v_prov_code text;
  v_inv_tenant_id uuid;
  v_pending_sum numeric(18, 4) := 0;
  v_refundable numeric(18, 4);
  v_refund_id uuid;
BEGIN
  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Refund amount must be positive.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_pay
  FROM bluewave_core.payments
  WHERE id = p_payment_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payment % not found.', p_payment_id USING ERRCODE = 'P0002';
  END IF;

  IF v_pay.status NOT IN ('succeeded', 'partially_refunded') THEN
    RAISE EXCEPTION 'Payment in status % cannot be refunded.', v_pay.status
      USING ERRCODE = '22023';
  END IF;

  IF p_invoice_id IS NOT NULL THEN
    SELECT tenant_id INTO v_inv_tenant_id
    FROM bluewave_core.invoices
    WHERE id = p_invoice_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Target invoice % not found.', p_invoice_id USING ERRCODE = 'P0002';
    END IF;

    IF v_inv_tenant_id <> v_pay.tenant_id THEN
      RAISE EXCEPTION 'Target invoice does not belong to the payment tenant.' USING ERRCODE = '42501';
    END IF;
  END IF;

  SELECT COALESCE(SUM(r.amount), 0)
  INTO v_pending_sum
  FROM bluewave_core.refunds r
  WHERE r.payment_id = p_payment_id
    AND r.status = 'pending';

  v_refundable := ROUND(v_pay.amount - v_pay.refunded_amount - v_pending_sum, 4);
  IF p_amount > v_refundable + 0.0001 THEN
    RAISE EXCEPTION 'Refund amount exceeds remaining refundable balance (%).', v_refundable
      USING ERRCODE = '22023';
  END IF;

  SELECT pp.code INTO v_prov_code
  FROM bluewave_core.payment_providers pp
  WHERE pp.id = v_pay.provider_id;

  INSERT INTO bluewave_core.refunds (
    refund_number, payment_id, invoice_id, amount, currency_code,
    status, reason, processed_by, processed_at
  )
  VALUES (
    p_refund_number, p_payment_id, p_invoice_id, ROUND(p_amount, 4), v_pay.currency_code,
    'pending', p_reason, p_actor_platform_user_id, NULL
  )
  RETURNING id INTO v_refund_id;

  RETURN QUERY SELECT
    v_refund_id,
    p_refund_number,
    v_pay.currency_code::text,
    COALESCE(v_pay.external_reference, ''),
    COALESCE(v_prov_code, '');
END;
$$;
REVOKE ALL ON FUNCTION bluewave_core.reserve_payment_refund_atomic(uuid, numeric, text, text, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION bluewave_core.reserve_payment_refund_atomic(uuid, numeric, text, text, uuid, uuid) TO service_role;

CREATE OR REPLACE FUNCTION bluewave_core.finalize_payment_refund_atomic(
  p_refund_id uuid,
  p_status text,
  p_external_refund_id text DEFAULT NULL
)
RETURNS TABLE (
  refund_id uuid,
  refund_status text,
  payment_status text,
  payment_refunded_amount numeric
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = bluewave_core, pg_catalog, pg_temp
AS $$
DECLARE
  v_ref bluewave_core.refunds%ROWTYPE;
  v_pay bluewave_core.payments%ROWTYPE;
  v_total_refunded numeric(18, 4);
  v_next_pay_status text;
  v_now timestamptz := now();
BEGIN
  IF p_status NOT IN ('pending', 'succeeded', 'failed') THEN
    RAISE EXCEPTION 'Invalid refund status: %', p_status USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_ref
  FROM bluewave_core.refunds
  WHERE id = p_refund_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Refund % not found.', p_refund_id USING ERRCODE = 'P0002';
  END IF;

  SELECT * INTO v_pay
  FROM bluewave_core.payments
  WHERE id = v_ref.payment_id
  FOR UPDATE;

  UPDATE bluewave_core.refunds
  SET
    status = p_status,
    external_refund_id = COALESCE(NULLIF(p_external_refund_id, ''), external_refund_id),
    processed_at = CASE WHEN p_status = 'succeeded' THEN COALESCE(processed_at, v_now) ELSE processed_at END
  WHERE id = p_refund_id;

  SELECT COALESCE(SUM(r.amount), 0)
  INTO v_total_refunded
  FROM bluewave_core.refunds r
  WHERE r.payment_id = v_pay.id
    AND r.status = 'succeeded';

  IF v_total_refunded >= v_pay.amount - 0.0001 THEN
    v_next_pay_status := 'refunded';
  ELSIF v_total_refunded > 0 THEN
    v_next_pay_status := 'partially_refunded';
  ELSE
    v_next_pay_status := v_pay.status;
  END IF;

  UPDATE bluewave_core.payments
  SET
    refunded_amount = ROUND(v_total_refunded, 4),
    status = v_next_pay_status
  WHERE id = v_pay.id;

  IF p_status = 'succeeded' AND v_ref.status <> 'succeeded' THEN
    INSERT INTO bluewave_core.payment_transactions (
      payment_id, transaction_type, provider_transaction_id, amount, status, raw_metadata
    )
    VALUES (
      v_pay.id, 'refund', NULLIF(p_external_refund_id, ''), v_ref.amount, 'succeeded',
      jsonb_build_object('refundId', v_ref.id, 'refundNumber', v_ref.refund_number)
    );
  END IF;

  RETURN QUERY SELECT v_ref.id, p_status, v_next_pay_status, ROUND(v_total_refunded, 4);
END;
$$;
REVOKE ALL ON FUNCTION bluewave_core.finalize_payment_refund_atomic(uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION bluewave_core.finalize_payment_refund_atomic(uuid, text, text) TO service_role;

-- 8D. Atomic Coupon Redemption RPC (HIGH-12)
CREATE OR REPLACE FUNCTION bluewave_core.redeem_coupon_atomic(
  p_coupon_id uuid,
  p_tenant_id uuid,
  p_subscription_id uuid DEFAULT NULL,
  p_invoice_id uuid DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = bluewave_core, pg_catalog, extensions, pg_temp
AS $$
DECLARE
  v_cp bluewave_core.coupons%ROWTYPE;
  v_redemption_id uuid;
  v_now timestamptz := now();
BEGIN
  SELECT * INTO v_cp
  FROM bluewave_core.coupons
  WHERE id = p_coupon_id
  FOR UPDATE;

  IF NOT FOUND OR NOT v_cp.is_active THEN
    RAISE EXCEPTION 'Coupon is invalid or inactive.' USING ERRCODE = '22023';
  END IF;

  IF v_cp.valid_from IS NOT NULL AND v_cp.valid_from > v_now THEN
    RAISE EXCEPTION 'Coupon is not yet active.' USING ERRCODE = '22023';
  END IF;

  IF v_cp.valid_until IS NOT NULL AND v_cp.valid_until < v_now THEN
    RAISE EXCEPTION 'Coupon has expired.' USING ERRCODE = '22023';
  END IF;

  IF v_cp.max_redemptions IS NOT NULL AND v_cp.redeemed_count >= v_cp.max_redemptions THEN
    RAISE EXCEPTION 'Coupon has reached maximum redemptions.' USING ERRCODE = '22023';
  END IF;

  UPDATE bluewave_core.coupons
  SET redeemed_count = redeemed_count + 1
  WHERE id = p_coupon_id;

  INSERT INTO bluewave_core.coupon_redemptions (
    coupon_id, tenant_id, subscription_id, invoice_id, redeemed_at
  )
  VALUES (
    p_coupon_id, p_tenant_id, p_subscription_id, p_invoice_id, v_now
  )
  RETURNING id INTO v_redemption_id;

  RETURN v_redemption_id;
END;
$$;
REVOKE ALL ON FUNCTION bluewave_core.redeem_coupon_atomic(uuid, uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION bluewave_core.redeem_coupon_atomic(uuid, uuid, uuid, uuid) TO service_role;

-- 8E. Atomic Usage Package Grant RPC (HIGH-12)
CREATE OR REPLACE FUNCTION bluewave_core.grant_usage_package_atomic(
  p_tenant_id uuid,
  p_metric_id uuid,
  p_package_name text,
  p_purchased_units numeric,
  p_price_paid numeric,
  p_currency_code char(3),
  p_expires_at timestamptz DEFAULT NULL
)
RETURNS TABLE (
  package_id uuid,
  remaining_units numeric
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = bluewave_core, pg_catalog, extensions, pg_temp
AS $$
DECLARE
  v_pkg_id uuid;
  v_bal_id uuid;
BEGIN
  IF p_purchased_units IS NULL OR p_purchased_units <= 0 THEN
    RAISE EXCEPTION 'purchased_units must be positive.' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext(p_tenant_id::text || ':' || p_metric_id::text));

  INSERT INTO bluewave_core.tenant_usage_packages (
    tenant_id, metric_id, package_name, purchased_units, remaining_units,
    price_paid, currency_code, expires_at, status
  )
  VALUES (
    p_tenant_id, p_metric_id, p_package_name, p_purchased_units, p_purchased_units,
    COALESCE(p_price_paid, 0), p_currency_code, p_expires_at, 'active'
  )
  RETURNING id INTO v_pkg_id;

  INSERT INTO bluewave_core.tenant_usage_transactions (
    tenant_id, metric_id, transaction_type, units_delta, reference_id
  )
  VALUES (
    p_tenant_id, p_metric_id, 'grant_package', p_purchased_units, v_pkg_id
  );

  SELECT b.id INTO v_bal_id
  FROM bluewave_core.tenant_usage_balances b
  WHERE b.tenant_id = p_tenant_id
    AND b.metric_id = p_metric_id
  ORDER BY b.period_start DESC
  LIMIT 1
  FOR UPDATE;

  IF v_bal_id IS NOT NULL THEN
    UPDATE bluewave_core.tenant_usage_balances
    SET prepaid_remaining = prepaid_remaining + p_purchased_units
    WHERE id = v_bal_id;
  END IF;

  RETURN QUERY SELECT v_pkg_id, p_purchased_units;
END;
$$;
REVOKE ALL ON FUNCTION bluewave_core.grant_usage_package_atomic(uuid, uuid, text, numeric, numeric, char, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION bluewave_core.grant_usage_package_atomic(uuid, uuid, text, numeric, numeric, char, timestamptz) TO service_role;

-- 8F. Atomic Role Permissions Replacement RPC (CRIT-01 + MED-11)
CREATE OR REPLACE FUNCTION bluewave_core.replace_role_permissions_atomic(
  p_role_id uuid,
  p_permission_ids uuid[]
)
RETURNS int
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = bluewave_core, pg_catalog, pg_temp
AS $$
DECLARE
  v_role bluewave_core.platform_roles%ROWTYPE;
  v_unique_ids uuid[];
  v_valid_count int;
  v_req_code text;
  v_req_id uuid;
BEGIN
  SELECT * INTO v_role
  FROM bluewave_core.platform_roles
  WHERE id = p_role_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Role % not found.', p_role_id USING ERRCODE = 'P0002';
  END IF;

  SELECT COALESCE(array_agg(DISTINCT pid), ARRAY[]::uuid[])
  INTO v_unique_ids
  FROM unnest(COALESCE(p_permission_ids, ARRAY[]::uuid[])) AS pid;

  SELECT count(*)::int INTO v_valid_count
  FROM bluewave_core.platform_permissions pp
  WHERE pp.id = ANY(v_unique_ids);

  IF v_valid_count <> COALESCE(array_length(v_unique_ids, 1), 0) THEN
    RAISE EXCEPTION 'One or more permissionIds do not exist.' USING ERRCODE = '22023';
  END IF;

  IF v_role.code = 'sys_admin' THEN
    FOREACH v_req_code IN ARRAY ARRAY[
      'roles.manage', 'platform_users.manage', 'permissions.override', 'audit.view', 'settings.update'
    ] LOOP
      SELECT pp.id INTO v_req_id
      FROM bluewave_core.platform_permissions pp
      WHERE pp.code = v_req_code;

      IF v_req_id IS NOT NULL AND NOT (v_req_id = ANY(v_unique_ids)) THEN
        RAISE EXCEPTION 'Cannot remove critical permission % from sys_admin role.', v_req_code
          USING ERRCODE = '42501';
      END IF;
    END LOOP;
  END IF;

  DELETE FROM bluewave_core.platform_role_permissions
  WHERE role_id = p_role_id;

  IF COALESCE(array_length(v_unique_ids, 1), 0) > 0 THEN
    INSERT INTO bluewave_core.platform_role_permissions (role_id, permission_id)
    SELECT p_role_id, pid
    FROM unnest(v_unique_ids) AS pid;
  END IF;

  RETURN COALESCE(array_length(v_unique_ids, 1), 0);
END;
$$;
REVOKE ALL ON FUNCTION bluewave_core.replace_role_permissions_atomic(uuid, uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION bluewave_core.replace_role_permissions_atomic(uuid, uuid[]) TO service_role;

-- 8G. Background Job Advisory Lock Helpers (MED-14)
CREATE OR REPLACE FUNCTION bluewave_core.try_acquire_job_lock(p_job_code text)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = bluewave_core, pg_catalog, pg_temp
AS $$
  SELECT pg_try_advisory_lock(hashtext('bluewave_job:' || COALESCE(p_job_code, '')));
$$;
REVOKE ALL ON FUNCTION bluewave_core.try_acquire_job_lock(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION bluewave_core.try_acquire_job_lock(text) TO service_role;

CREATE OR REPLACE FUNCTION bluewave_core.release_job_lock(p_job_code text)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = bluewave_core, pg_catalog, pg_temp
AS $$
  SELECT pg_advisory_unlock(hashtext('bluewave_job:' || COALESCE(p_job_code, '')));
$$;
REVOKE ALL ON FUNCTION bluewave_core.release_job_lock(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION bluewave_core.release_job_lock(text) TO service_role;

DO $$
DECLARE
  v_tbl text;
BEGIN
  FOR v_tbl IN
    SELECT tablename
    FROM pg_tables
    WHERE schemaname = 'bluewave_core'
  LOOP
    EXECUTE format('ALTER TABLE bluewave_core.%I ENABLE ROW LEVEL SECURITY', v_tbl);
    EXECUTE format('ALTER TABLE bluewave_core.%I FORCE ROW LEVEL SECURITY', v_tbl);
  END LOOP;
END
$$;

NOTIFY pgrst, 'reload config';
NOTIFY pgrst, 'reload schema';
