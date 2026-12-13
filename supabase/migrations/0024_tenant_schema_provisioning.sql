-- 0024_tenant_schema_provisioning.sql
-- Multi-tenant schema-per-tenant provisioning:
--   1. Adds unique, format-checked tenant_schema_name columns to bluewave_core.tenants
--      and bluewave_core.tenant_registration_requests, and adds 'dedicated_schema'
--      to bluewave_core.tenant_deployments.deployment_mode.
--   2. Adds deterministic, collision-safe schema naming (generate_tenant_schema_name).
--   3. Adds 12-stage transactional, idempotent catalog cloner (provision_tenant_schema).
--   4. Updates approve_tenant_registration to provision the tenant schema atomically.
--   5. Adds guarded deprovision_tenant_schema for offboarding / rollback.

-- =============================================================================
-- 1. SCHEMA COLUMNS, CONSTRAINTS & DEPLOYMENT MODE
-- =============================================================================
ALTER TABLE bluewave_core.tenants
  ADD COLUMN IF NOT EXISTS tenant_schema_name text NULL;

COMMENT ON COLUMN bluewave_core.tenants.tenant_schema_name IS
  'Dedicated PostgreSQL schema provisioned for this tenant (strictly 1:1, lowercase, <= 63 chars)';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'uq_tenants_tenant_schema_name'
      AND conrelid = 'bluewave_core.tenants'::regclass
  ) THEN
    ALTER TABLE bluewave_core.tenants
      ADD CONSTRAINT uq_tenants_tenant_schema_name UNIQUE (tenant_schema_name);
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'chk_tenants_tenant_schema_name_format'
      AND conrelid = 'bluewave_core.tenants'::regclass
  ) THEN
    ALTER TABLE bluewave_core.tenants
      ADD CONSTRAINT chk_tenants_tenant_schema_name_format CHECK (
        tenant_schema_name IS NULL
        OR (
          length(tenant_schema_name) <= 63
          AND tenant_schema_name ~ '^tenant_[a-z0-9][a-z0-9_]*$'
        )
      );
  END IF;
END;
$$;

ALTER TABLE bluewave_core.tenant_registration_requests
  ADD COLUMN IF NOT EXISTS tenant_schema_name text NULL;

COMMENT ON COLUMN bluewave_core.tenant_registration_requests.tenant_schema_name IS
  'Assigned dedicated PostgreSQL schema provisioned upon approval of this registration request';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'uq_reg_req_tenant_schema_name'
      AND conrelid = 'bluewave_core.tenant_registration_requests'::regclass
  ) THEN
    ALTER TABLE bluewave_core.tenant_registration_requests
      ADD CONSTRAINT uq_reg_req_tenant_schema_name UNIQUE (tenant_schema_name);
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'chk_reg_req_tenant_schema_name_format'
      AND conrelid = 'bluewave_core.tenant_registration_requests'::regclass
  ) THEN
    ALTER TABLE bluewave_core.tenant_registration_requests
      ADD CONSTRAINT chk_reg_req_tenant_schema_name_format CHECK (
        tenant_schema_name IS NULL
        OR (
          length(tenant_schema_name) <= 63
          AND tenant_schema_name ~ '^tenant_[a-z0-9][a-z0-9_]*$'
        )
      );
  END IF;
END;
$$;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'tenant_deployments_deployment_mode_check'
      AND conrelid = 'bluewave_core.tenant_deployments'::regclass
  ) THEN
    ALTER TABLE bluewave_core.tenant_deployments
      DROP CONSTRAINT tenant_deployments_deployment_mode_check;
  END IF;

  ALTER TABLE bluewave_core.tenant_deployments
    ADD CONSTRAINT tenant_deployments_deployment_mode_check
    CHECK (deployment_mode IN ('manual_pending', 'shared_schema', 'dedicated_schema', 'dedicated_db'));
END;
$$;

ALTER TABLE bluewave_core.tenant_deployments
  ALTER COLUMN deployment_mode SET DEFAULT 'dedicated_schema';

COMMENT ON COLUMN bluewave_core.tenant_deployments.deployment_mode IS
  'Workspace provisioning mode (manual_pending, shared_schema, dedicated_schema, dedicated_db)';

-- =============================================================================
-- 2. DETERMINISTIC, COLLISION-SAFE SCHEMA NAMING
-- =============================================================================
CREATE OR REPLACE FUNCTION bluewave_core.generate_tenant_schema_name(
  p_slug text,
  p_tenant_id uuid
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = bluewave_core, pg_catalog
AS $$
DECLARE
  v_short_id text;
  v_clean_slug text;
  v_base_slug text;
  v_candidate text;
  v_suffix text;
  v_max_slug_len int;
  v_attempt int := 0;
BEGIN
  IF p_tenant_id IS NULL THEN
    RAISE EXCEPTION 'p_tenant_id is required to generate a tenant schema name.'
      USING ERRCODE = '22023';
  END IF;

  v_short_id := lower(substr(replace(p_tenant_id::text, '-', ''), 1, 8));

  -- Normalize slug to safe lowercase ASCII [a-z0-9_] without leading/trailing underscores
  v_clean_slug := lower(COALESCE(p_slug, ''));
  v_clean_slug := regexp_replace(v_clean_slug, '[^a-z0-9]+', '_', 'g');
  v_clean_slug := regexp_replace(v_clean_slug, '_+', '_', 'g');
  v_clean_slug := trim(both '_' FROM v_clean_slug);
  IF v_clean_slug = '' THEN
    v_clean_slug := 'org';
  END IF;

  -- 'tenant_' (7) + slug (<= 42) + '_' (1) + short8 (8) = 58 chars <= 63 byte PG limit
  v_base_slug := left(v_clean_slug, 42);
  v_base_slug := trim(both '_' FROM v_base_slug);
  IF v_base_slug = '' THEN
    v_base_slug := 'org';
  END IF;

  v_candidate := 'tenant_' || v_base_slug || '_' || v_short_id;

  WHILE v_attempt < 100 LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_namespace WHERE nspname = v_candidate)
       AND NOT EXISTS (SELECT 1 FROM bluewave_core.tenants WHERE tenant_schema_name = v_candidate)
       AND NOT EXISTS (SELECT 1 FROM bluewave_core.tenant_registration_requests WHERE tenant_schema_name = v_candidate)
    THEN
      RETURN v_candidate;
    END IF;

    v_attempt := v_attempt + 1;
    v_suffix := '_' || (v_attempt + 1)::text;
    -- Reserve room for 'tenant_' (7) + '_' (1) + short8 (8) + suffix
    v_max_slug_len := 63 - (7 + 1 + 8 + length(v_suffix));
    v_base_slug := trim(both '_' FROM left(v_clean_slug, GREATEST(1, v_max_slug_len)));
    IF v_base_slug = '' THEN
      v_base_slug := 'org';
    END IF;
    v_candidate := 'tenant_' || v_base_slug || '_' || v_short_id || v_suffix;
  END LOOP;

  -- Deterministic UUID fallback (39 chars) if 100 suffixed candidates collided
  v_candidate := 'tenant_' || lower(replace(p_tenant_id::text, '-', ''));
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_namespace WHERE nspname = v_candidate)
     OR EXISTS (SELECT 1 FROM bluewave_core.tenants WHERE tenant_schema_name = v_candidate)
     OR EXISTS (SELECT 1 FROM bluewave_core.tenant_registration_requests WHERE tenant_schema_name = v_candidate)
  THEN
    RAISE EXCEPTION 'Unable to allocate unique schema name for tenant %.', p_tenant_id
      USING ERRCODE = '23505';
  END IF;

  RETURN v_candidate;
END;
$$;

COMMENT ON FUNCTION bluewave_core.generate_tenant_schema_name(text, uuid) IS
  'Generates a deterministic, reserved-word-safe, <=63 char PostgreSQL schema name tenant_<slug>_<short8> with collision resolution';

-- =============================================================================
-- 3. 12-STAGE TRANSACTIONAL, IDEMPOTENT TENANT SCHEMA PROVISIONER
-- =============================================================================
CREATE OR REPLACE FUNCTION bluewave_core.provision_tenant_schema(
  p_tenant_request_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = bluewave_core, public, extensions, pg_catalog
AS $$
DECLARE
  v_req bluewave_core.tenant_registration_requests%ROWTYPE;
  v_tenant bluewave_core.tenants%ROWTYPE;
  v_schema text;
  v_public_oid oid := 'public'::regnamespace;

  -- Counters for observability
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

  -- Loop records & scratch variables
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
  v_pol_roles text;
  v_pol_qual text;
  v_pol_check text;
  v_target_schema text;
  v_fk_src_cols text;
  v_fk_tgt_cols text;
  v_fk_on_update text;
  v_fk_on_delete text;
  v_fk_match text;
  v_seed_tbl text;
  v_seed_count bigint;
  v_seq_name text;
  v_max_id bigint;
  v_enum_vals text;
BEGIN
  -- Prevent premature timeouts when cloning 275 tables, 1,034 FKs, 909 indexes, 632 policies
  PERFORM set_config('statement_timeout', '120000', true);
  PERFORM set_config('lock_timeout', '15000', true);

  IF p_tenant_request_id IS NULL THEN
    RAISE EXCEPTION 'p_tenant_request_id must not be null.' USING ERRCODE = '22023';
  END IF;

  -- Stage 1: Lock registration request & tenant row (concurrent-approval safe)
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

  -- Strict 1:1 schema enforcement
  IF v_tenant.tenant_schema_name IS NOT NULL
     AND v_req.tenant_schema_name IS NOT NULL
     AND v_tenant.tenant_schema_name <> v_req.tenant_schema_name
  THEN
    RAISE EXCEPTION 'Dual schema assignment detected for tenant % (% vs %).',
      v_tenant.id, v_tenant.tenant_schema_name, v_req.tenant_schema_name
      USING ERRCODE = '23505';
  END IF;

  -- Idempotency fast path: already provisioned and schema physically exists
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

  -- Allocate deterministic schema name if not pre-assigned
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

  -- Stage 2: Create schema and pin search_path (<tenant> first, public second for btree_gist)
  EXECUTE format('CREATE SCHEMA %I', v_schema);
  PERFORM set_config(
    'search_path',
    format('%I, public, extensions, auth, pg_temp', v_schema),
    true
  );

  -- Stage 3: Clone all enum types in public (excluding extension-owned types)
  FOR v_rec IN
    SELECT
      t.oid AS type_oid,
      t.typname AS type_name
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

  -- Stage 4: Create serial sequences (deptype = 'a') & standalone sequences (excluding _prisma_migrations)
  -- Identity sequences (deptype = 'i') are created automatically with their table columns in Stage 5.
  FOR v_rec IN
    SELECT
      s.sequencename,
      s.data_type,
      s.start_value,
      s.min_value,
      s.max_value,
      s.increment_by,
      s.cycle,
      s.cache_size
    FROM pg_catalog.pg_sequences s
    JOIN pg_catalog.pg_class sc
      ON sc.relname = s.sequencename
     AND sc.relnamespace = v_public_oid
     AND sc.relkind = 'S'
    LEFT JOIN pg_catalog.pg_depend d
      ON d.objid = sc.oid
     AND d.classid = 'pg_class'::regclass
     AND d.refclassid = 'pg_class'::regclass
     AND d.deptype IN ('a', 'i')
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
      v_schema,
      v_rec.sequencename,
      v_rec.data_type,
      v_rec.increment_by,
      v_rec.min_value,
      v_rec.max_value,
      v_rec.start_value,
      v_rec.cache_size,
      CASE WHEN v_rec.cycle THEN '' ELSE 'NO' END
    );
    v_cnt_sequences := v_cnt_sequences + 1;
  END LOOP;

  -- Stage 5: Create all operational base tables from pg_attribute (NOT LIKE, so enum/seq OIDs bind to tenant schema)
  FOR v_rec IN
    SELECT
      c.oid AS rel_oid,
      c.relname AS table_name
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
        a.attnum,
        a.attname,
        a.atttypid,
        a.atttypmod,
        a.attnotnull,
        a.attidentity,
        a.attgenerated,
        a.attcollation,
        t.typnamespace,
        t.typname,
        t.typtype,
        t.typelem,
        t.typcollation,
        et.typnamespace AS elem_ns,
        et.typname AS elem_name,
        et.typtype AS elem_typtype,
        pg_catalog.pg_get_expr(ad.adbin, ad.adrelid) AS default_expr
      FROM pg_catalog.pg_attribute a
      JOIN pg_catalog.pg_type t ON t.oid = a.atttypid
      LEFT JOIN pg_catalog.pg_type et ON et.oid = t.typelem AND t.typelem <> 0
      LEFT JOIN pg_catalog.pg_attrdef ad ON ad.adrelid = a.attrelid AND ad.adnum = a.attnum
      WHERE a.attrelid = v_rec.rel_oid
        AND a.attnum > 0
        AND NOT a.attisdropped
      ORDER BY a.attnum
    LOOP
      -- Resolve column type, remapping public enum & enum-array types to v_schema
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

      -- Check if column owns a deptype='a' serial sequence
      SELECT sc.relname
      INTO v_owned_seq
      FROM pg_catalog.pg_depend d
      JOIN pg_catalog.pg_class sc ON sc.oid = d.objid AND sc.relkind = 'S'
      WHERE d.refobjid = v_rec.rel_oid
        AND d.refobjsubid = v_col.attnum
        AND d.classid = 'pg_class'::regclass
        AND d.refclassid = 'pg_class'::regclass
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
        v_col_def := v_col_def || format(
          ' DEFAULT nextval(%L::regclass)',
          format('%I.%I', v_schema, v_owned_seq)
        );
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

  -- Bind serial sequences (deptype = 'a') to their newly created tenant table columns
  FOR v_rec IN
    SELECT
      sc.relname AS seq_name,
      tc.relname AS table_name,
      a.attname AS col_name
    FROM pg_catalog.pg_depend d
    JOIN pg_catalog.pg_class sc
      ON sc.oid = d.objid
     AND sc.relnamespace = v_public_oid
     AND sc.relkind = 'S'
    JOIN pg_catalog.pg_class tc
      ON tc.oid = d.refobjid
     AND tc.relnamespace = v_public_oid
     AND tc.relkind = 'r'
     AND tc.relname <> '_prisma_migrations'
    JOIN pg_catalog.pg_attribute a
      ON a.attrelid = tc.oid
     AND a.attnum = d.refobjsubid
    WHERE d.classid = 'pg_class'::regclass
      AND d.refclassid = 'pg_class'::regclass
      AND d.deptype = 'a'
    ORDER BY tc.relname, a.attnum
  LOOP
    EXECUTE format(
      'ALTER SEQUENCE %I.%I OWNED BY %I.%I.%I',
      v_schema, v_rec.seq_name,
      v_schema, v_rec.table_name, v_rec.col_name
    );
  END LOOP;

  -- Stage 6: Add non-FK constraints (PK, UNIQUE, CHECK, EXCLUDE) + future-proof Views / Matviews
  FOR v_rec IN
    SELECT
      c.relname AS table_name,
      con.conname AS constraint_name,
      con.contype,
      pg_catalog.pg_get_constraintdef(con.oid) AS con_def
    FROM pg_catalog.pg_constraint con
    JOIN pg_catalog.pg_class c ON c.oid = con.conrelid
    WHERE c.relnamespace = v_public_oid
      AND c.relkind = 'r'
      AND c.relname <> '_prisma_migrations'
      AND con.contype IN ('p', 'u', 'c', 'x')
      AND NOT EXISTS (
        SELECT 1 FROM pg_catalog.pg_depend d
        WHERE d.objid = c.oid AND d.deptype = 'e'
      )
    ORDER BY
      CASE con.contype WHEN 'p' THEN 1 WHEN 'u' THEN 2 WHEN 'c' THEN 3 WHEN 'x' THEN 4 END,
      c.relname,
      con.conname
  LOOP
    v_sql := regexp_replace(v_rec.con_def, '\m(?:"public"|public)\.', format('%I.', v_schema), 'g');
    EXECUTE format(
      'ALTER TABLE %I.%I ADD CONSTRAINT %I %s',
      v_schema,
      v_rec.table_name,
      v_rec.constraint_name,
      v_sql
    );
    v_cnt_constraints_non_fk := v_cnt_constraints_non_fk + 1;
  END LOOP;

  -- Clone any views / materialized views (currently 0 in public; future-proof)
  FOR v_rec IN
    SELECT
      c.oid AS view_oid,
      c.relname AS view_name,
      c.relkind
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
      EXECUTE format('CREATE OR REPLACE VIEW %I.%I AS %s', v_schema, v_rec.view_name, v_view_def);
    ELSE
      EXECUTE format('CREATE MATERIALIZED VIEW %I.%I AS %s', v_schema, v_rec.view_name, v_view_def);
    END IF;
    v_cnt_views := v_cnt_views + 1;
  END LOOP;

  -- Stage 7: Copy RBAC & reference seed data (OVERRIDING SYSTEM VALUE for GENERATED ALWAYS AS IDENTITY)
  FOREACH v_seed_tbl IN ARRAY ARRAY[
    'modules',
    'screens',
    'permissions',
    'roles',
    'role_permissions',
    'address_types',
    'warehouse_statuses',
    'countries',
    'currencies',
    'branch_types'
  ] LOOP
    IF EXISTS (
      SELECT 1
      FROM pg_catalog.pg_class c
      WHERE c.relnamespace = v_public_oid
        AND c.relname = v_seed_tbl
        AND c.relkind = 'r'
    ) THEN
      EXECUTE format(
        'INSERT INTO %I.%I OVERRIDING SYSTEM VALUE SELECT * FROM public.%I',
        v_schema, v_seed_tbl, v_seed_tbl
      );
      GET DIAGNOSTICS v_seed_count = ROW_COUNT;
      v_cnt_seed_rows := v_cnt_seed_rows + v_seed_count;

      -- Synchronize every serial/identity sequence attached to this seed table
      FOR v_col IN
        SELECT a.attname AS col_name
        FROM pg_catalog.pg_attribute a
        JOIN pg_catalog.pg_class tc
          ON tc.oid = a.attrelid
         AND tc.relnamespace = v_public_oid
         AND tc.relname = v_seed_tbl
        WHERE a.attnum > 0
          AND NOT a.attisdropped
          AND pg_catalog.pg_get_serial_sequence(format('%I.%I', v_schema, v_seed_tbl), a.attname) IS NOT NULL
      LOOP
        v_seq_name := pg_catalog.pg_get_serial_sequence(format('%I.%I', v_schema, v_seed_tbl), v_col.col_name);
        EXECUTE format('SELECT max(%I)::bigint FROM %I.%I', v_col.col_name, v_schema, v_seed_tbl)
        INTO v_max_id;
        IF v_max_id IS NOT NULL THEN
          PERFORM setval(v_seq_name, v_max_id, true);
        END IF;
      END LOOP;
    END IF;
  END LOOP;

  -- Stage 8: Add all Foreign Keys (handles cycles & preserves auth.users cross-schema FKs)
  FOR v_rec IN
    SELECT
      src_tbl.relname AS src_table,
      con.conname AS constraint_name,
      tgt_ns.nspname AS tgt_ns,
      tgt_tbl.relname AS tgt_table,
      con.confupdtype,
      con.confdeltype,
      con.confmatchtype,
      con.condeferrable,
      con.condeferred,
      (
        SELECT string_agg(quote_ident(sa.attname), ', ' ORDER BY sk.ord)
        FROM unnest(con.conkey) WITH ORDINALITY AS sk(attnum, ord)
        JOIN pg_catalog.pg_attribute sa
          ON sa.attrelid = con.conrelid AND sa.attnum = sk.attnum
      ) AS src_cols,
      (
        SELECT string_agg(quote_ident(ta.attname), ', ' ORDER BY tk.ord)
        FROM unnest(con.confkey) WITH ORDINALITY AS tk(attnum, ord)
        JOIN pg_catalog.pg_attribute ta
          ON ta.attrelid = con.confrelid AND ta.attnum = tk.attnum
      ) AS tgt_cols
    FROM pg_catalog.pg_constraint con
    JOIN pg_catalog.pg_class src_tbl ON src_tbl.oid = con.conrelid
    JOIN pg_catalog.pg_class tgt_tbl ON tgt_tbl.oid = con.confrelid
    JOIN pg_catalog.pg_namespace tgt_ns ON tgt_ns.oid = tgt_tbl.relnamespace
    WHERE con.contype = 'f'
      AND src_tbl.relnamespace = v_public_oid
      AND src_tbl.relkind = 'r'
      AND src_tbl.relname <> '_prisma_migrations'
      AND NOT EXISTS (
        SELECT 1 FROM pg_catalog.pg_depend d
        WHERE d.objid = src_tbl.oid AND d.deptype = 'e'
      )
    ORDER BY src_tbl.relname, con.conname
  LOOP
    v_target_schema := CASE WHEN v_rec.tgt_ns = 'public' THEN v_schema ELSE v_rec.tgt_ns END;

    v_fk_match := CASE v_rec.confmatchtype
      WHEN 'f' THEN ' MATCH FULL'
      WHEN 'p' THEN ' MATCH PARTIAL'
      ELSE ''
    END;

    v_fk_on_update := CASE v_rec.confupdtype
      WHEN 'c' THEN ' ON UPDATE CASCADE'
      WHEN 'n' THEN ' ON UPDATE SET NULL'
      WHEN 'd' THEN ' ON UPDATE SET DEFAULT'
      WHEN 'r' THEN ' ON UPDATE RESTRICT'
      ELSE ''
    END;

    v_fk_on_delete := CASE v_rec.confdeltype
      WHEN 'c' THEN ' ON DELETE CASCADE'
      WHEN 'n' THEN ' ON DELETE SET NULL'
      WHEN 'd' THEN ' ON DELETE SET DEFAULT'
      WHEN 'r' THEN ' ON DELETE RESTRICT'
      ELSE ''
    END;

    EXECUTE format(
      'ALTER TABLE %I.%I ADD CONSTRAINT %I FOREIGN KEY (%s) REFERENCES %I.%I (%s)%s%s%s%s',
      v_schema,
      v_rec.src_table,
      v_rec.constraint_name,
      v_rec.src_cols,
      v_target_schema,
      v_rec.tgt_table,
      v_rec.tgt_cols,
      v_fk_match,
      v_fk_on_update,
      v_fk_on_delete,
      CASE
        WHEN v_rec.condeferrable AND v_rec.condeferred THEN ' DEFERRABLE INITIALLY DEFERRED'
        WHEN v_rec.condeferrable THEN ' DEFERRABLE INITIALLY IMMEDIATE'
        ELSE ''
      END
    );
    v_cnt_foreign_keys := v_cnt_foreign_keys + 1;
  END LOOP;

  -- Stage 9: Create all standalone (non-constraint) indexes
  FOR v_rec IN
    SELECT
      ic.relname AS index_name,
      pg_catalog.pg_get_indexdef(ix.indexrelid) AS index_def
    FROM pg_catalog.pg_index ix
    JOIN pg_catalog.pg_class ic ON ic.oid = ix.indexrelid
    JOIN pg_catalog.pg_class tc ON tc.oid = ix.indrelid
    WHERE tc.relnamespace = v_public_oid
      AND tc.relkind = 'r'
      AND tc.relname <> '_prisma_migrations'
      AND NOT EXISTS (
        SELECT 1 FROM pg_catalog.pg_constraint con WHERE con.conindid = ix.indexrelid
      )
      AND NOT EXISTS (
        SELECT 1 FROM pg_catalog.pg_depend d
        WHERE d.objid = tc.oid AND d.deptype = 'e'
      )
    ORDER BY tc.relname, ic.relname
  LOOP
    v_idx_def := regexp_replace(
      v_rec.index_def,
      '\mON (?:"public"|public)\.',
      format('ON %I.', v_schema),
      'i'
    );
    v_idx_def := regexp_replace(v_idx_def, '\m(?:"public"|public)\.', format('%I.', v_schema), 'g');
    EXECUTE v_idx_def;
    v_cnt_indexes := v_cnt_indexes + 1;
  END LOOP;

  -- Stage 10: Clone business functions/procedures (materialized CTE prevents pg_get_functiondef on extension aggregates)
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
    SELECT
      tp.proname,
      pg_catalog.pg_get_functiondef(tp.proc_oid) AS fn_def
    FROM target_procs tp
    ORDER BY tp.proname, tp.proc_oid
  LOOP
    v_fn_def := v_rec.fn_def;
    -- Rewrite SET search_path TO 'public', ... so pinned SECURITY DEFINER functions target tenant schema
    v_fn_def := regexp_replace(
      v_fn_def,
      '(SET search_path TO[^;\n]*)''public''',
      E'\\1' || quote_literal(v_schema),
      'g'
    );
    -- Rewrite qualified public.<object> references in function signature and body
    v_fn_def := regexp_replace(v_fn_def, '\m(?:"public"|public)\.', format('%I.', v_schema), 'g');
    EXECUTE v_fn_def;
    v_cnt_functions := v_cnt_functions + 1;
  END LOOP;

  -- Stage 11A: Clone triggers (including deferrable constraint triggers & WHEN clauses)
  FOR v_rec IN
    SELECT
      c.relname AS table_name,
      tg.tgname AS trigger_name,
      fn_ns.nspname AS fn_schema,
      pg_catalog.pg_get_triggerdef(tg.oid) AS trig_def
    FROM pg_catalog.pg_trigger tg
    JOIN pg_catalog.pg_class c ON c.oid = tg.tgrelid
    JOIN pg_catalog.pg_proc fp ON fp.oid = tg.tgfoid
    JOIN pg_catalog.pg_namespace fn_ns ON fn_ns.oid = fp.pronamespace
    WHERE c.relnamespace = v_public_oid
      AND c.relkind = 'r'
      AND c.relname <> '_prisma_migrations'
      AND NOT tg.tgisinternal
      AND NOT EXISTS (
        SELECT 1 FROM pg_catalog.pg_depend d
        WHERE d.objid = c.oid AND d.deptype = 'e'
      )
    ORDER BY c.relname, tg.tgname
  LOOP
    v_trig_def := regexp_replace(
      v_rec.trig_def,
      '\mON (?:"public"|public)\.',
      format('ON %I.', v_schema),
      'i'
    );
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

  -- Stage 11B: Mirror ENABLE / FORCE ROW LEVEL SECURITY flags
  FOR v_rec IN
    SELECT
      c.relname AS table_name,
      c.relrowsecurity,
      c.relforcerowsecurity
    FROM pg_catalog.pg_class c
    WHERE c.relnamespace = v_public_oid
      AND c.relkind = 'r'
      AND c.relname <> '_prisma_migrations'
      AND (c.relrowsecurity OR c.relforcerowsecurity)
      AND NOT EXISTS (
        SELECT 1 FROM pg_catalog.pg_depend d
        WHERE d.objid = c.oid AND d.deptype = 'e'
      )
    ORDER BY c.relname
  LOOP
    IF v_rec.relrowsecurity THEN
      EXECUTE format('ALTER TABLE %I.%I ENABLE ROW LEVEL SECURITY', v_schema, v_rec.table_name);
    END IF;
    IF v_rec.relforcerowsecurity THEN
      EXECUTE format('ALTER TABLE %I.%I FORCE ROW LEVEL SECURITY', v_schema, v_rec.table_name);
    END IF;
  END LOOP;

  -- Stage 11C: Clone all RLS policies (search_path pinned to <v_schema> so helper calls & enums bind to <v_schema>)
  FOR v_rec IN
    SELECT
      pol.tablename,
      pol.policyname,
      pol.permissive,
      pol.roles,
      pol.cmd,
      pol.qual,
      pol.with_check
    FROM pg_catalog.pg_policies pol
    WHERE pol.schemaname = 'public'
      AND pol.tablename <> '_prisma_migrations'
    ORDER BY pol.tablename, pol.policyname
  LOOP
    SELECT string_agg(
      CASE WHEN r = 'public' THEN 'PUBLIC' ELSE quote_ident(r) END,
      ', '
    )
    INTO v_pol_roles
    FROM unnest(v_rec.roles) AS r;

    v_sql := format(
      'CREATE POLICY %I ON %I.%I AS %s FOR %s TO %s',
      v_rec.policyname,
      v_schema,
      v_rec.tablename,
      v_rec.permissive,
      v_rec.cmd,
      COALESCE(v_pol_roles, 'PUBLIC')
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

  -- Stage 12: Restore search_path, apply least-privilege grants, and persist tenant schema assignment
  PERFORM set_config('search_path', 'bluewave_core, public, extensions, pg_catalog', true);

  EXECUTE format('REVOKE ALL ON SCHEMA %I FROM PUBLIC, anon', v_schema);
  EXECUTE format('GRANT USAGE ON SCHEMA %I TO authenticated, service_role', v_schema);

  EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA %I FROM PUBLIC, anon', v_schema);
  EXECUTE format('REVOKE ALL ON ALL SEQUENCES IN SCHEMA %I FROM PUBLIC, anon', v_schema);
  EXECUTE format('REVOKE ALL ON ALL FUNCTIONS IN SCHEMA %I FROM PUBLIC, anon', v_schema);

  EXECUTE format('GRANT ALL ON ALL TABLES IN SCHEMA %I TO service_role', v_schema);
  EXECUTE format('GRANT ALL ON ALL SEQUENCES IN SCHEMA %I TO service_role', v_schema);
  EXECUTE format('GRANT ALL ON ALL FUNCTIONS IN SCHEMA %I TO service_role', v_schema);

  EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA %I TO authenticated', v_schema);
  EXECUTE format('GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA %I TO authenticated', v_schema);
  EXECUTE format('GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA %I TO authenticated', v_schema);

  EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA %I REVOKE ALL ON TABLES FROM PUBLIC, anon', v_schema);
  EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA %I REVOKE ALL ON SEQUENCES FROM PUBLIC, anon', v_schema);
  EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA %I REVOKE ALL ON FUNCTIONS FROM PUBLIC, anon', v_schema);
  EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA %I GRANT ALL ON TABLES TO service_role', v_schema);
  EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA %I GRANT ALL ON SEQUENCES TO service_role', v_schema);
  EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA %I GRANT ALL ON FUNCTIONS TO service_role', v_schema);
  EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA %I GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO authenticated', v_schema);
  EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA %I GRANT USAGE, SELECT ON SEQUENCES TO authenticated', v_schema);
  EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA %I GRANT EXECUTE ON FUNCTIONS TO authenticated', v_schema);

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

COMMENT ON FUNCTION bluewave_core.provision_tenant_schema(uuid) IS
  'Transactionally and idempotently clones the operational public template schema into a dedicated tenant schema in dependency order';

-- =============================================================================
-- 4. ATOMIC APPROVAL HOOK (UPDATED approve_tenant_registration)
-- =============================================================================
DROP FUNCTION IF EXISTS bluewave_core.approve_tenant_registration(uuid, uuid, text);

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
SET search_path = bluewave_core, public, extensions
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
  -- Allow concurrent approval callers to wait for the in-flight schema clone rather than failing at 8s lock_timeout
  PERFORM set_config('statement_timeout', '120000', true);
  PERFORM set_config('lock_timeout', '60000', true);

  IF v_mode NOT IN ('manual_pending', 'shared_schema', 'dedicated_schema', 'dedicated_db') THEN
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
    SELECT t.tenant_code, t.tenant_schema_name
    INTO v_existing_tenant_code, v_existing_schema_name
    FROM bluewave_core.tenants t
    WHERE t.id = v_req.approved_tenant_id;

    -- Backfill if a legacy approved request has no provisioned schema yet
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
    'provisioning',
    NULL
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

  -- Link tenant before invoking provision_tenant_schema so everything rolls back atomically on failure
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
    'Approved and provisioned tenant ' || v_tenant_code || ' (schema ' || v_schema_name || ', mode ' || v_mode || ')',
    p_actor_platform_user_id
  );

  RETURN QUERY SELECT v_tenant_id, v_tenant_code, v_schema_name, 'approved'::text, false;
END;
$$;

COMMENT ON FUNCTION bluewave_core.approve_tenant_registration(uuid, uuid, text) IS
  'Transactional idempotent sys_admin/app_owner approval RPC provisioning tenant, dedicated tenant schema, contacts, onboarding, deployment, and products';

-- =============================================================================
-- 5. GUARDED DEPROVISIONING / ROLLBACK FUNCTION
-- =============================================================================
CREATE OR REPLACE FUNCTION bluewave_core.deprovision_tenant_schema(
  p_tenant_id uuid,
  p_confirm_schema_name text,
  p_actor_platform_user_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = bluewave_core, pg_catalog
AS $$
DECLARE
  v_tenant bluewave_core.tenants%ROWTYPE;
  v_schema text := trim(COALESCE(p_confirm_schema_name, ''));
BEGIN
  IF p_tenant_id IS NULL THEN
    RAISE EXCEPTION 'p_tenant_id is required.' USING ERRCODE = '22023';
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
  SET
    tenant_schema_name = NULL,
    status = 'archived'
  WHERE id = p_tenant_id;

  UPDATE bluewave_core.tenant_registration_requests
  SET tenant_schema_name = NULL
  WHERE approved_tenant_id = p_tenant_id;

  UPDATE bluewave_core.tenant_deployments
  SET
    provision_status = 'suspended',
    database_ref = NULL,
    last_error = 'Schema ' || v_schema || ' deprovisioned'
  WHERE tenant_id = p_tenant_id;

  INSERT INTO bluewave_core.tenant_status_history (
    tenant_id,
    from_status,
    to_status,
    reason,
    changed_by
  )
  VALUES (
    p_tenant_id,
    v_tenant.status,
    'archived',
    'Deprovisioned and dropped tenant schema ' || v_schema,
    p_actor_platform_user_id
  );

  RETURN jsonb_build_object(
    'status', 'deprovisioned',
    'tenant_id', p_tenant_id,
    'dropped_schema_name', v_schema
  );
END;
$$;

COMMENT ON FUNCTION bluewave_core.deprovision_tenant_schema(uuid, text, uuid) IS
  'Safety-guarded service_role function that drops a tenant schema CASCADE with exact name confirmation and archives the tenant record';

-- =============================================================================
-- 6. FUNCTION PRIVILEGES
-- =============================================================================
REVOKE ALL ON FUNCTION bluewave_core.generate_tenant_schema_name(text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION bluewave_core.generate_tenant_schema_name(text, uuid) TO service_role;

REVOKE ALL ON FUNCTION bluewave_core.provision_tenant_schema(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION bluewave_core.provision_tenant_schema(uuid) TO service_role;

REVOKE ALL ON FUNCTION bluewave_core.deprovision_tenant_schema(uuid, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION bluewave_core.deprovision_tenant_schema(uuid, text, uuid) TO service_role;

REVOKE ALL ON FUNCTION bluewave_core.approve_tenant_registration(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION bluewave_core.approve_tenant_registration(uuid, uuid, text) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
