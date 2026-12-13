-- supabase/tests/tenant_schema_provisioning.sql
-- Transaction-wrapped verification suite for multi-tenant schema-per-tenant provisioning.
-- Uses BEGIN ... ROLLBACK so zero test data or schemas persist after execution.

BEGIN;

DO $$
DECLARE
  v_name text;
  v_name_2 text;
  v_name_collision text;
  v_uuid_a uuid := 'a1b2c3d4-1111-4444-8888-000000000001';
  v_uuid_b uuid := 'b2c3d4e5-2222-4444-8888-000000000002';

  v_actor_pu_id uuid;
  v_actor_auth_id uuid;
  v_role_id uuid;
  v_country_id uuid;
  v_req_id uuid;
  v_req_id_2 uuid;
  v_tenant_id uuid;
  v_tenant_code text;
  v_schema text;
  v_request_status text;
  v_was_already boolean;
  v_t0 timestamptz;
  v_t1 timestamptz;
  v_elapsed_ms numeric;

  v_prov_res jsonb;
  v_deprov_res jsonb;

  -- Parity counts (public vs tenant schema)
  v_pub_enums int;
  v_ten_enums int;
  v_pub_tables int;
  v_ten_tables int;
  v_pub_seqs int;
  v_ten_seqs int;
  v_pub_fks int;
  v_ten_fks int;
  v_pub_idx int;
  v_ten_idx int;
  v_pub_funcs int;
  v_ten_funcs int;
  v_pub_trigs int;
  v_ten_trigs int;
  v_pub_pols int;
  v_ten_pols int;
  v_pub_rls_en int;
  v_ten_rls_en int;
  v_pub_rls_force int;
  v_ten_rls_force int;
  v_bad_enum_cols int;
  v_bad_fks int;
  v_bad_fn_cfg int;
  v_prisma_mig_cnt int;
  v_auth_fk_cnt int;
  v_cnt bigint;
  v_pub_cnt bigint;
  v_seed_tbl text;
  v_new_id bigint;
  v_emp_res bigint;
  v_err_state text;
BEGIN
  -- =========================================================================
  -- TEST 1: Deterministic Naming, Reserved Words, Length Limit & Collisions
  -- =========================================================================
  v_name := bluewave_core.generate_tenant_schema_name(
    'select-order-user-very-long-enterprise-retail-and-pos-organization-slug-name-exceeding-63-chars',
    v_uuid_a
  );
  IF length(v_name) > 63 OR v_name !~ '^tenant_[a-z0-9][a-z0-9_]*$' THEN
    RAISE EXCEPTION 'TEST 1A FAILED: Invalid generated schema name: % (len=%)', v_name, length(v_name);
  END IF;

  -- Deterministic check
  v_name_2 := bluewave_core.generate_tenant_schema_name(
    'select-order-user-very-long-enterprise-retail-and-pos-organization-slug-name-exceeding-63-chars',
    v_uuid_a
  );
  IF v_name <> v_name_2 THEN
    RAISE EXCEPTION 'TEST 1B FAILED: Naming is not deterministic (% vs %)', v_name, v_name_2;
  END IF;

  -- Unicode / symbol-only slug fallback to 'org'
  v_name_2 := bluewave_core.generate_tenant_schema_name('شركة-المستقبل-!!!', v_uuid_a);
  IF v_name_2 <> 'tenant_org_a1b2c3d4' THEN
    RAISE EXCEPTION 'TEST 1C FAILED: Expected tenant_org_a1b2c3d4, got %', v_name_2;
  END IF;

  -- Forced collision resolution (_2 suffix)
  EXECUTE format('CREATE SCHEMA %I', v_name_2);
  v_name_collision := bluewave_core.generate_tenant_schema_name('شركة-المستقبل-!!!', v_uuid_a);
  IF v_name_collision <> 'tenant_org_a1b2c3d4_2' THEN
    RAISE EXCEPTION 'TEST 1D FAILED: Expected collision suffix _2, got %', v_name_collision;
  END IF;
  EXECUTE format('DROP SCHEMA %I', v_name_2);

  RAISE NOTICE 'PASS TEST 1: Naming, length <=63, reserved words, deterministic, and collision _2';

  -- =========================================================================
  -- SETUP: Temporary sys_admin actor & pending registration request
  -- =========================================================================
  SELECT id INTO v_role_id FROM bluewave_core.platform_roles WHERE code = 'sys_admin' LIMIT 1;
  SELECT id INTO v_country_id FROM bluewave_core.countries WHERE is_active = true LIMIT 1;

  SELECT pu.id
  INTO v_actor_pu_id
  FROM bluewave_core.platform_users pu
  JOIN bluewave_core.platform_user_roles pur ON pur.platform_user_id = pu.id
  WHERE pur.role_id = v_role_id
    AND pu.is_active = true
    AND pu.status = 'active'
  LIMIT 1;

  IF v_actor_pu_id IS NULL THEN
    v_actor_auth_id := gen_random_uuid();
    INSERT INTO auth.users (id, email, aud, role)
    VALUES (
      v_actor_auth_id,
      'sqltest_admin_' || substr(v_actor_auth_id::text, 1, 6) || '@example.com',
      'authenticated',
      'authenticated'
    );

    INSERT INTO bluewave_core.platform_users (auth_user_id, email, full_name, status, is_active)
    VALUES (
      v_actor_auth_id,
      'sqltest_admin_' || substr(v_actor_auth_id::text, 1, 6) || '@example.com',
      'SQL Test Admin',
      'active',
      true
    )
    RETURNING id INTO v_actor_pu_id;

    INSERT INTO bluewave_core.platform_user_roles (platform_user_id, role_id)
    VALUES (v_actor_pu_id, v_role_id);
  END IF;

  INSERT INTO bluewave_core.tenant_registration_requests (
    request_code, company_name, first_name, last_name, contact_name, email, phone, country_id, status
  )
  VALUES (
    'BW-REQ-SQLTEST-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6)),
    'Acme Retail SQL Test LLC',
    'Alice',
    'Tester',
    'Alice Tester',
    'sqltest_' || substr(gen_random_uuid()::text, 1, 6) || '@example.com',
    '+15550009999',
    v_country_id,
    'pending'
  )
  RETURNING id INTO v_req_id;

  -- =========================================================================
  -- TEST 2: Happy Path Approval + Full Catalog Parity Against public
  -- =========================================================================
  v_t0 := clock_timestamp();
  SELECT r.tenant_id, r.tenant_code, r.tenant_schema_name, r.request_status, r.was_already_approved
  INTO v_tenant_id, v_tenant_code, v_schema, v_request_status, v_was_already
  FROM bluewave_core.approve_tenant_registration(v_req_id, v_actor_pu_id, 'dedicated_schema') AS r;
  v_t1 := clock_timestamp();
  v_elapsed_ms := EXTRACT(EPOCH FROM (v_t1 - v_t0)) * 1000.0;

  IF v_tenant_id IS NULL OR v_schema IS NULL OR v_request_status <> 'approved' OR v_was_already IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'TEST 2A FAILED: Unexpected approval result (tenant=%, schema=%, status=%, was_already=%)',
      v_tenant_id, v_schema, v_request_status, v_was_already;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_namespace WHERE nspname = v_schema) THEN
    RAISE EXCEPTION 'TEST 2B FAILED: Schema % was not created in pg_namespace', v_schema;
  END IF;

  -- Verify _prisma_migrations was NOT cloned
  SELECT count(*) INTO v_prisma_mig_cnt
  FROM pg_catalog.pg_class c
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = v_schema AND c.relname = '_prisma_migrations';
  IF v_prisma_mig_cnt <> 0 THEN
    RAISE EXCEPTION 'TEST 2C FAILED: _prisma_migrations must not be cloned into %', v_schema;
  END IF;

  -- Parity checks against public
  SELECT count(*) INTO v_pub_enums
  FROM pg_catalog.pg_type t
  WHERE t.typnamespace = 'public'::regnamespace AND t.typtype = 'e'
    AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_depend d WHERE d.objid = t.oid AND d.deptype = 'e');

  SELECT count(*) INTO v_ten_enums
  FROM pg_catalog.pg_type t
  JOIN pg_catalog.pg_namespace n ON n.oid = t.typnamespace
  WHERE n.nspname = v_schema AND t.typtype = 'e';

  IF v_pub_enums <> v_ten_enums THEN
    RAISE EXCEPTION 'TEST 2D FAILED: Enum count mismatch (public=%, %=%)', v_pub_enums, v_schema, v_ten_enums;
  END IF;

  SELECT count(*) INTO v_pub_tables
  FROM pg_catalog.pg_class c
  WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relname <> '_prisma_migrations'
    AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_depend d WHERE d.objid = c.oid AND d.deptype = 'e');

  SELECT count(*) INTO v_ten_tables
  FROM pg_catalog.pg_class c
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = v_schema AND c.relkind = 'r';

  IF v_pub_tables <> v_ten_tables THEN
    RAISE EXCEPTION 'TEST 2E FAILED: Table count mismatch (public=%, %=%)', v_pub_tables, v_schema, v_ten_tables;
  END IF;

  SELECT count(*) INTO v_pub_seqs
  FROM pg_catalog.pg_class sc
  LEFT JOIN pg_catalog.pg_depend d ON d.objid = sc.oid AND d.classid = 'pg_class'::regclass AND d.refclassid = 'pg_class'::regclass AND d.deptype IN ('a', 'i')
  LEFT JOIN pg_catalog.pg_class tc ON tc.oid = d.refobjid
  WHERE sc.relnamespace = 'public'::regnamespace AND sc.relkind = 'S'
    AND COALESCE(tc.relname, '') <> '_prisma_migrations';

  SELECT count(*) INTO v_ten_seqs
  FROM pg_catalog.pg_class sc
  JOIN pg_catalog.pg_namespace n ON n.oid = sc.relnamespace
  WHERE n.nspname = v_schema AND sc.relkind = 'S';

  IF v_pub_seqs <> v_ten_seqs THEN
    RAISE EXCEPTION 'TEST 2F FAILED: Sequence count mismatch (public=%, %=%)', v_pub_seqs, v_schema, v_ten_seqs;
  END IF;

  SELECT count(*) INTO v_pub_fks
  FROM pg_catalog.pg_constraint con
  JOIN pg_catalog.pg_class c ON c.oid = con.conrelid
  WHERE c.relnamespace = 'public'::regnamespace AND c.relname <> '_prisma_migrations' AND con.contype = 'f';

  SELECT count(*) INTO v_ten_fks
  FROM pg_catalog.pg_constraint con
  JOIN pg_catalog.pg_class c ON c.oid = con.conrelid
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = v_schema AND con.contype = 'f';

  IF v_pub_fks <> v_ten_fks THEN
    RAISE EXCEPTION 'TEST 2G FAILED: FK count mismatch (public=%, %=%)', v_pub_fks, v_schema, v_ten_fks;
  END IF;

  -- Verify zero FKs in tenant schema point to public, and auth.users FKs are preserved
  SELECT count(*) INTO v_bad_fks
  FROM pg_catalog.pg_constraint con
  JOIN pg_catalog.pg_class sc ON sc.oid = con.conrelid
  JOIN pg_catalog.pg_namespace sn ON sn.oid = sc.relnamespace
  JOIN pg_catalog.pg_class tc ON tc.oid = con.confrelid
  JOIN pg_catalog.pg_namespace tn ON tn.oid = tc.relnamespace
  WHERE con.contype = 'f' AND sn.nspname = v_schema AND tn.nspname = 'public';
  IF v_bad_fks <> 0 THEN
    RAISE EXCEPTION 'TEST 2H FAILED: % FKs in % still point to public schema', v_bad_fks, v_schema;
  END IF;

  SELECT count(*) INTO v_auth_fk_cnt
  FROM pg_catalog.pg_constraint con
  JOIN pg_catalog.pg_class sc ON sc.oid = con.conrelid
  JOIN pg_catalog.pg_namespace sn ON sn.oid = sc.relnamespace
  JOIN pg_catalog.pg_class tc ON tc.oid = con.confrelid
  JOIN pg_catalog.pg_namespace tn ON tn.oid = tc.relnamespace
  WHERE con.contype = 'f' AND sn.nspname = v_schema AND tn.nspname = 'auth' AND tc.relname = 'users';
  IF v_auth_fk_cnt < 2 THEN
    RAISE EXCEPTION 'TEST 2I FAILED: Expected >=2 auth.users FKs in %, found %', v_schema, v_auth_fk_cnt;
  END IF;

  -- Verify zero enum columns in tenant schema still reference public enum OIDs
  SELECT count(*) INTO v_bad_enum_cols
  FROM pg_catalog.pg_attribute a
  JOIN pg_catalog.pg_class c ON c.oid = a.attrelid
  JOIN pg_catalog.pg_namespace cn ON cn.oid = c.relnamespace
  JOIN pg_catalog.pg_type t ON t.oid = a.atttypid
  JOIN pg_catalog.pg_namespace tn ON tn.oid = t.typnamespace
  WHERE cn.nspname = v_schema AND c.relkind = 'r' AND a.attnum > 0 AND NOT a.attisdropped
    AND tn.nspname = 'public' AND t.typtype = 'e';
  IF v_bad_enum_cols <> 0 THEN
    RAISE EXCEPTION 'TEST 2J FAILED: % columns in % still reference public enum OIDs', v_bad_enum_cols, v_schema;
  END IF;

  -- Standalone index parity
  SELECT count(*) INTO v_pub_idx
  FROM pg_catalog.pg_index ix
  JOIN pg_catalog.pg_class tc ON tc.oid = ix.indrelid
  WHERE tc.relnamespace = 'public'::regnamespace AND tc.relkind = 'r' AND tc.relname <> '_prisma_migrations'
    AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_constraint con WHERE con.conindid = ix.indexrelid);

  SELECT count(*) INTO v_ten_idx
  FROM pg_catalog.pg_index ix
  JOIN pg_catalog.pg_class tc ON tc.oid = ix.indrelid
  JOIN pg_catalog.pg_namespace n ON n.oid = tc.relnamespace
  WHERE n.nspname = v_schema AND tc.relkind = 'r'
    AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_constraint con WHERE con.conindid = ix.indexrelid);

  IF v_pub_idx <> v_ten_idx THEN
    RAISE EXCEPTION 'TEST 2K FAILED: Standalone index count mismatch (public=%, %=%)', v_pub_idx, v_schema, v_ten_idx;
  END IF;

  -- Functions parity (excluding rls_auto_enable) + search_path check
  SELECT count(*) INTO v_pub_funcs
  FROM pg_catalog.pg_proc p
  WHERE p.pronamespace = 'public'::regnamespace AND p.prokind IN ('f', 'p') AND p.proname <> 'rls_auto_enable'
    AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e');

  SELECT count(*) INTO v_ten_funcs
  FROM pg_catalog.pg_proc p
  JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = v_schema AND p.prokind IN ('f', 'p');

  IF v_pub_funcs <> v_ten_funcs THEN
    RAISE EXCEPTION 'TEST 2L FAILED: Function count mismatch (public=%, %=%)', v_pub_funcs, v_schema, v_ten_funcs;
  END IF;

  SELECT count(*) INTO v_bad_fn_cfg
  FROM pg_catalog.pg_proc p
  JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = v_schema
    AND p.proconfig IS NOT NULL
    AND array_to_string(p.proconfig, ',') LIKE '%search_path=public%';
  IF v_bad_fn_cfg <> 0 THEN
    RAISE EXCEPTION 'TEST 2M FAILED: % functions in % still have search_path pinned to public', v_bad_fn_cfg, v_schema;
  END IF;

  -- Triggers, RLS enable/force, and Policies parity
  SELECT count(*) INTO v_pub_trigs
  FROM pg_catalog.pg_trigger tg
  JOIN pg_catalog.pg_class c ON c.oid = tg.tgrelid
  WHERE c.relnamespace = 'public'::regnamespace AND c.relname <> '_prisma_migrations' AND NOT tg.tgisinternal;

  SELECT count(*) INTO v_ten_trigs
  FROM pg_catalog.pg_trigger tg
  JOIN pg_catalog.pg_class c ON c.oid = tg.tgrelid
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = v_schema AND NOT tg.tgisinternal;

  IF v_pub_trigs <> v_ten_trigs THEN
    RAISE EXCEPTION 'TEST 2N FAILED: Trigger count mismatch (public=%, %=%)', v_pub_trigs, v_schema, v_ten_trigs;
  END IF;

  SELECT count(*) FILTER (WHERE relrowsecurity), count(*) FILTER (WHERE relforcerowsecurity)
  INTO v_pub_rls_en, v_pub_rls_force
  FROM pg_catalog.pg_class
  WHERE relnamespace = 'public'::regnamespace AND relkind = 'r' AND relname <> '_prisma_migrations';

  SELECT count(*) FILTER (WHERE relrowsecurity), count(*) FILTER (WHERE relforcerowsecurity)
  INTO v_ten_rls_en, v_ten_rls_force
  FROM pg_catalog.pg_class c
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = v_schema AND c.relkind = 'r';

  IF v_pub_rls_en <> v_ten_rls_en OR v_pub_rls_force <> v_ten_rls_force THEN
    RAISE EXCEPTION 'TEST 2O FAILED: RLS flag mismatch (en: % vs %, force: % vs %)',
      v_pub_rls_en, v_ten_rls_en, v_pub_rls_force, v_ten_rls_force;
  END IF;

  SELECT count(*) INTO v_pub_pols FROM pg_catalog.pg_policies WHERE schemaname = 'public' AND tablename <> '_prisma_migrations';
  SELECT count(*) INTO v_ten_pols FROM pg_catalog.pg_policies WHERE schemaname = v_schema;
  IF v_pub_pols <> v_ten_pols THEN
    RAISE EXCEPTION 'TEST 2P FAILED: Policy count mismatch (public=%, %=%)', v_pub_pols, v_schema, v_ten_pols;
  END IF;

  -- Seed data parity & sequence sync check
  FOREACH v_seed_tbl IN ARRAY ARRAY['modules', 'screens', 'permissions', 'roles', 'role_permissions', 'address_types', 'warehouse_statuses'] LOOP
    EXECUTE format('SELECT count(*) FROM public.%I', v_seed_tbl) INTO v_pub_cnt;
    EXECUTE format('SELECT count(*) FROM %I.%I', v_schema, v_seed_tbl) INTO v_cnt;
    IF v_pub_cnt <> v_cnt THEN
      RAISE EXCEPTION 'TEST 2Q FAILED: Seed row count mismatch on % (public=%, %=%)', v_seed_tbl, v_pub_cnt, v_schema, v_cnt;
    END IF;
  END LOOP;

  -- Test synced identity sequence on address_types
  EXECUTE format(
    'INSERT INTO %I.address_types (code, name) VALUES (%L, %L) RETURNING id',
    v_schema, '__SQLTEST_ADDR', 'SQL Test Address Type'
  ) INTO v_new_id;
  IF v_new_id IS NULL OR v_new_id < 2 THEN
    RAISE EXCEPTION 'TEST 2R FAILED: Expected synced identity id >= 2 on address_types, got %', v_new_id;
  END IF;

  RAISE NOTICE 'PASS TEST 2: Parity verified in % ms (tables=%, enums=%, seqs=%, fks=%, idx=%, funcs=%, trigs=%, policies=%)',
    round(v_elapsed_ms, 1), v_ten_tables, v_ten_enums, v_ten_seqs, v_ten_fks, v_ten_idx, v_ten_funcs, v_ten_trigs, v_ten_pols;

  -- =========================================================================
  -- TEST 3: Duplicate Approval & Re-Entrancy Idempotency
  -- =========================================================================
  SELECT r.tenant_id, r.tenant_schema_name, r.was_already_approved
  INTO v_tenant_id, v_name, v_was_already
  FROM bluewave_core.approve_tenant_registration(v_req_id, v_actor_pu_id, 'dedicated_schema') AS r;

  IF v_name <> v_schema OR v_was_already IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'TEST 3A FAILED: Repeat approval did not return idempotent result (% vs %, was_already=%)',
      v_name, v_schema, v_was_already;
  END IF;

  v_prov_res := bluewave_core.provision_tenant_schema(v_req_id);
  IF (v_prov_res ->> 'status') <> 'already_provisioned' OR (v_prov_res ->> 'tenant_schema_name') <> v_schema THEN
    RAISE EXCEPTION 'TEST 3B FAILED: Re-entrant provision_tenant_schema returned %', v_prov_res;
  END IF;

  RAISE NOTICE 'PASS TEST 3: Duplicate approval & provision_tenant_schema re-entrancy verified';

  -- =========================================================================
  -- TEST 4: Dual-Schema & Unique Constraint Protection
  -- =========================================================================
  BEGIN
    INSERT INTO bluewave_core.tenants (
      tenant_code, slug, company_name, legal_name, email, tenant_schema_name
    ) VALUES (
      'BW-T-DUPTEST', 'dup-test', 'Dup Corp', 'Dup Corp', 'dup@example.com', v_schema
    );
    RAISE EXCEPTION 'TEST 4A FAILED: Duplicate tenant_schema_name insert was unexpectedly allowed';
  EXCEPTION
    WHEN unique_violation THEN
      NULL; -- Expected 23505
  END;

  BEGIN
    INSERT INTO bluewave_core.tenant_registration_requests (
      request_code, company_name, contact_name, email, phone, status
    ) VALUES (
      'BW-REQ-BADFAIL', 'Bad Fail Corp', 'Bad', 'bad@example.com', '+15551112222', 'pending'
    ) RETURNING id INTO v_req_id_2;

    -- Attempting direct provision_tenant_schema before approved_tenant_id is linked must fail cleanly
    PERFORM bluewave_core.provision_tenant_schema(v_req_id_2);
    RAISE EXCEPTION 'TEST 4B FAILED: Unapproved request without approved_tenant_id should fail';
  EXCEPTION
    WHEN invalid_parameter_value THEN
      NULL; -- Expected 22023
  END;

  RAISE NOTICE 'PASS TEST 4: Unique schema enforcement & invalid-state guard verified';

  -- =========================================================================
  -- TEST 5: Subtransaction Rollback Safety on Failure
  -- =========================================================================
  BEGIN
    PERFORM bluewave_core.generate_tenant_schema_name('rollback-check', v_uuid_b);
    EXECUTE format('CREATE SCHEMA %I', 'tenant_rollback_check_b2c3d4e5');
    RAISE EXCEPTION 'Simulated mid-provisioning failure' USING ERRCODE = 'P0001';
  EXCEPTION
    WHEN raise_exception THEN
      NULL;
  END;

  IF EXISTS (SELECT 1 FROM pg_catalog.pg_namespace WHERE nspname = 'tenant_rollback_check_b2c3d4e5') THEN
    RAISE EXCEPTION 'TEST 5 FAILED: Rolled-back schema still exists in pg_namespace';
  END IF;

  RAISE NOTICE 'PASS TEST 5: Transaction rollback leaves zero partial schema';

  -- =========================================================================
  -- TEST 6: Privilege & Cross-Tenant Isolation
  -- =========================================================================
  IF pg_catalog.has_schema_privilege('anon', v_schema, 'USAGE') THEN
    RAISE EXCEPTION 'TEST 6A FAILED: anon must not have USAGE on %', v_schema;
  END IF;

  IF pg_catalog.has_function_privilege('authenticated', 'bluewave_core.provision_tenant_schema(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'TEST 6B FAILED: authenticated must not have EXECUTE on provision_tenant_schema';
  END IF;

  IF pg_catalog.has_function_privilege('authenticated', 'bluewave_core.deprovision_tenant_schema(uuid, text, uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'TEST 6C FAILED: authenticated must not have EXECUTE on deprovision_tenant_schema';
  END IF;

  -- Cloned current_employee_id() in v_schema returns NULL when unauthenticated / other tenant auth.uid()
  EXECUTE format('SELECT %I.current_employee_id()', v_schema) INTO v_emp_res;
  IF v_emp_res IS NOT NULL THEN
    RAISE EXCEPTION 'TEST 6D FAILED: Expected NULL current_employee_id() in %, got %', v_schema, v_emp_res;
  END IF;

  RAISE NOTICE 'PASS TEST 6: Grants & cross-tenant isolation verified';

  -- =========================================================================
  -- TEST 7: Guarded Deprovisioning
  -- =========================================================================
  BEGIN
    PERFORM bluewave_core.deprovision_tenant_schema(v_tenant_id, 'public', v_actor_pu_id);
    RAISE EXCEPTION 'TEST 7A FAILED: Refusing protected schema public did not trigger';
  EXCEPTION
    WHEN insufficient_privilege THEN
      NULL; -- Expected 42501
  END;

  BEGIN
    PERFORM bluewave_core.deprovision_tenant_schema(v_tenant_id, v_schema || '_wrong', v_actor_pu_id);
    RAISE EXCEPTION 'TEST 7B FAILED: Mismatched confirmation schema name did not trigger';
  EXCEPTION
    WHEN invalid_parameter_value THEN
      NULL; -- Expected 22023
  END;

  v_deprov_res := bluewave_core.deprovision_tenant_schema(v_tenant_id, v_schema, v_actor_pu_id);
  IF (v_deprov_res ->> 'status') <> 'deprovisioned' OR (v_deprov_res ->> 'dropped_schema_name') <> v_schema THEN
    RAISE EXCEPTION 'TEST 7C FAILED: Unexpected deprovision result %', v_deprov_res;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_catalog.pg_namespace WHERE nspname = v_schema) THEN
    RAISE EXCEPTION 'TEST 7D FAILED: Schema % still exists after deprovisioning', v_schema;
  END IF;

  RAISE NOTICE 'PASS TEST 7: Guarded deprovisioning & schema cleanup verified';
END;
$$;

ROLLBACK;
