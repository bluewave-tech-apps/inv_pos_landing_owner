-- supabase/seed.dev.sql
-- Local/development-only bootstrap platform sys_admin fixture.
-- NEVER run in staging or production; provision production sys_admin accounts out-of-band via invite/MFA.

DO $$
DECLARE
  v_email CONSTANT text := 'admin@bluewavetech.io';
  v_password CONSTANT text := 'BlueWaveAdmin!2026';
  v_full_name CONSTANT text := 'Platform System Administrator';
  v_auth_user_id uuid;
  v_platform_user_id uuid;
  v_sys_admin_role_id uuid;
BEGIN
  SELECT id
  INTO v_auth_user_id
  FROM auth.users
  WHERE lower(email) = v_email
    AND deleted_at IS NULL
    AND is_sso_user = false
  LIMIT 1;

  IF v_auth_user_id IS NULL THEN
    v_auth_user_id := gen_random_uuid();

    INSERT INTO auth.users (
      id,
      instance_id,
      aud,
      role,
      email,
      encrypted_password,
      email_confirmed_at,
      confirmation_token,
      recovery_token,
      email_change_token_new,
      email_change,
      raw_app_meta_data,
      raw_user_meta_data,
      is_sso_user,
      is_anonymous,
      created_at,
      updated_at
    )
    VALUES (
      v_auth_user_id,
      '00000000-0000-0000-0000-000000000000'::uuid,
      'authenticated',
      'authenticated',
      v_email,
      extensions.crypt(v_password, extensions.gen_salt('bf')),
      now(),
      '',
      '',
      '',
      '',
      '{"provider":"email","providers":["email"]}'::jsonb,
      jsonb_build_object('full_name', v_full_name),
      false,
      false,
      now(),
      now()
    );
  END IF;

  INSERT INTO auth.identities (
    id,
    user_id,
    provider_id,
    provider,
    identity_data,
    created_at,
    updated_at
  )
  VALUES (
    gen_random_uuid(),
    v_auth_user_id,
    v_auth_user_id::text,
    'email',
    jsonb_build_object(
      'sub', v_auth_user_id::text,
      'email', v_email,
      'email_verified', true,
      'phone_verified', false
    ),
    now(),
    now()
  )
  ON CONFLICT (provider_id, provider) DO NOTHING;

  SELECT id
  INTO v_platform_user_id
  FROM bluewave_core.platform_users
  WHERE auth_user_id = v_auth_user_id
     OR lower(email) = v_email
  LIMIT 1;

  IF v_platform_user_id IS NULL THEN
    INSERT INTO bluewave_core.platform_users (
      auth_user_id,
      email,
      full_name,
      status,
      is_active
    )
    VALUES (
      v_auth_user_id,
      v_email,
      v_full_name,
      'active',
      true
    )
    RETURNING id INTO v_platform_user_id;
  ELSE
    UPDATE bluewave_core.platform_users
    SET
      auth_user_id = v_auth_user_id,
      status = 'active',
      is_active = true
    WHERE id = v_platform_user_id;
  END IF;

  SELECT id
  INTO v_sys_admin_role_id
  FROM bluewave_core.platform_roles
  WHERE code = 'sys_admin'
  LIMIT 1;

  IF v_sys_admin_role_id IS NOT NULL THEN
    INSERT INTO bluewave_core.platform_user_roles (
      platform_user_id,
      role_id
    )
    VALUES (
      v_platform_user_id,
      v_sys_admin_role_id
    )
    ON CONFLICT (platform_user_id, role_id) DO NOTHING;
  END IF;
END;
$$;
