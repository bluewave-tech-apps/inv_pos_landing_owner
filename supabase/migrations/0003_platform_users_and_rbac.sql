-- 0003_platform_users_and_rbac.sql
-- Internal platform staff accounts, modules, screens, roles, permissions, and overrides.

CREATE TABLE IF NOT EXISTS bluewave_core.platform_modules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  display_order int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE bluewave_core.platform_modules IS 'Control-plane functional modules for navigation and permission grouping';
COMMENT ON COLUMN bluewave_core.platform_modules.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.platform_modules.code IS 'Unique module identifier (e.g., dashboard, registrations)';
COMMENT ON COLUMN bluewave_core.platform_modules.name IS 'Human-readable module name';
COMMENT ON COLUMN bluewave_core.platform_modules.display_order IS 'Sidebar ordering weight';
COMMENT ON COLUMN bluewave_core.platform_modules.created_at IS 'Row creation timestamp';
COMMENT ON COLUMN bluewave_core.platform_modules.updated_at IS 'Row last modification timestamp';

DROP TRIGGER IF EXISTS trg_platform_modules_updated_at ON bluewave_core.platform_modules;
CREATE TRIGGER trg_platform_modules_updated_at
  BEFORE UPDATE ON bluewave_core.platform_modules
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.set_updated_at();

CREATE TABLE IF NOT EXISTS bluewave_core.platform_screens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  module_id uuid NOT NULL REFERENCES bluewave_core.platform_modules(id) ON DELETE CASCADE,
  code text NOT NULL UNIQUE,
  route_path text NOT NULL,
  title text NOT NULL,
  required_permission_code text NULL,
  display_order int NOT NULL DEFAULT 0,
  is_sidebar_visible boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE bluewave_core.platform_screens IS 'Admin portal screen registry driving permission-filtered navigation';
COMMENT ON COLUMN bluewave_core.platform_screens.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.platform_screens.module_id IS 'Parent platform_modules ID';
COMMENT ON COLUMN bluewave_core.platform_screens.code IS 'Unique screen code (e.g., adm_dashboard)';
COMMENT ON COLUMN bluewave_core.platform_screens.route_path IS 'TanStack Router route path pattern';
COMMENT ON COLUMN bluewave_core.platform_screens.title IS 'Navigation label / screen title';
COMMENT ON COLUMN bluewave_core.platform_screens.required_permission_code IS 'Permission code required to access and display the screen';
COMMENT ON COLUMN bluewave_core.platform_screens.display_order IS 'Navigation display ordering weight';
COMMENT ON COLUMN bluewave_core.platform_screens.is_sidebar_visible IS 'Whether screen appears in primary admin sidebar';
COMMENT ON COLUMN bluewave_core.platform_screens.created_at IS 'Row creation timestamp';
COMMENT ON COLUMN bluewave_core.platform_screens.updated_at IS 'Row last modification timestamp';

DROP TRIGGER IF EXISTS trg_platform_screens_updated_at ON bluewave_core.platform_screens;
CREATE TRIGGER trg_platform_screens_updated_at
  BEFORE UPDATE ON bluewave_core.platform_screens
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.set_updated_at();

CREATE TABLE IF NOT EXISTS bluewave_core.platform_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  description text NULL,
  is_system boolean NOT NULL DEFAULT true,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE bluewave_core.platform_roles IS 'Internal platform staff RBAC roles';
COMMENT ON COLUMN bluewave_core.platform_roles.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.platform_roles.code IS 'Unique role identifier (sys_admin, app_owner, billing_manager, support_agent, sales_manager, auditor)';
COMMENT ON COLUMN bluewave_core.platform_roles.name IS 'Display name for the role';
COMMENT ON COLUMN bluewave_core.platform_roles.description IS 'Role responsibility summary';
COMMENT ON COLUMN bluewave_core.platform_roles.is_system IS 'Whether role is a built-in system role';
COMMENT ON COLUMN bluewave_core.platform_roles.is_active IS 'Whether role grants permissions when assigned';
COMMENT ON COLUMN bluewave_core.platform_roles.created_at IS 'Row creation timestamp';
COMMENT ON COLUMN bluewave_core.platform_roles.updated_at IS 'Row last modification timestamp';

DROP TRIGGER IF EXISTS trg_platform_roles_updated_at ON bluewave_core.platform_roles;
CREATE TRIGGER trg_platform_roles_updated_at
  BEFORE UPDATE ON bluewave_core.platform_roles
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.set_updated_at();

CREATE TABLE IF NOT EXISTS bluewave_core.platform_permissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  module_id uuid NOT NULL REFERENCES bluewave_core.platform_modules(id) ON DELETE CASCADE,
  code text NOT NULL UNIQUE,
  action text NOT NULL,
  description text NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE bluewave_core.platform_permissions IS 'Granular <module>.<action> RBAC permissions catalog';
COMMENT ON COLUMN bluewave_core.platform_permissions.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.platform_permissions.module_id IS 'Owning platform_modules ID';
COMMENT ON COLUMN bluewave_core.platform_permissions.code IS 'Unique permission string (<module>.<action>)';
COMMENT ON COLUMN bluewave_core.platform_permissions.action IS 'Action verb within module';
COMMENT ON COLUMN bluewave_core.platform_permissions.description IS 'Description of authorized operation';
COMMENT ON COLUMN bluewave_core.platform_permissions.created_at IS 'Row creation timestamp';
COMMENT ON COLUMN bluewave_core.platform_permissions.updated_at IS 'Row last modification timestamp';

DROP TRIGGER IF EXISTS trg_platform_permissions_updated_at ON bluewave_core.platform_permissions;
CREATE TRIGGER trg_platform_permissions_updated_at
  BEFORE UPDATE ON bluewave_core.platform_permissions
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.set_updated_at();

CREATE TABLE IF NOT EXISTS bluewave_core.platform_users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  auth_user_id uuid NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE RESTRICT,
  email text NOT NULL UNIQUE,
  full_name text NOT NULL,
  avatar_url text NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('invited', 'active', 'suspended', 'deactivated')),
  is_active boolean NOT NULL DEFAULT true,
  last_login_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE bluewave_core.platform_users IS 'Internal BlueWave control-plane staff isolated 1:1 from external operational auth.users';
COMMENT ON COLUMN bluewave_core.platform_users.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.platform_users.auth_user_id IS 'Unique 1:1 link to Supabase auth.users(id)';
COMMENT ON COLUMN bluewave_core.platform_users.email IS 'Staff email address';
COMMENT ON COLUMN bluewave_core.platform_users.full_name IS 'Staff display name';
COMMENT ON COLUMN bluewave_core.platform_users.avatar_url IS 'Optional staff avatar image URL';
COMMENT ON COLUMN bluewave_core.platform_users.status IS 'Staff lifecycle status (invited, active, suspended, deactivated)';
COMMENT ON COLUMN bluewave_core.platform_users.is_active IS 'Boolean kill-switch for portal access';
COMMENT ON COLUMN bluewave_core.platform_users.last_login_at IS 'Last verified control-plane session timestamp';
COMMENT ON COLUMN bluewave_core.platform_users.created_at IS 'Row creation timestamp';
COMMENT ON COLUMN bluewave_core.platform_users.updated_at IS 'Row last modification timestamp';

DROP TRIGGER IF EXISTS trg_platform_users_updated_at ON bluewave_core.platform_users;
CREATE TRIGGER trg_platform_users_updated_at
  BEFORE UPDATE ON bluewave_core.platform_users
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.set_updated_at();

CREATE TABLE IF NOT EXISTS bluewave_core.platform_user_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  platform_user_id uuid NOT NULL REFERENCES bluewave_core.platform_users(id) ON DELETE CASCADE,
  role_id uuid NOT NULL REFERENCES bluewave_core.platform_roles(id) ON DELETE CASCADE,
  assigned_by uuid NULL REFERENCES bluewave_core.platform_users(id) ON DELETE SET NULL,
  assigned_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (platform_user_id, role_id)
);

COMMENT ON TABLE bluewave_core.platform_user_roles IS 'Assignments mapping internal platform users to platform roles';
COMMENT ON COLUMN bluewave_core.platform_user_roles.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.platform_user_roles.platform_user_id IS 'Target platform user ID';
COMMENT ON COLUMN bluewave_core.platform_user_roles.role_id IS 'Assigned platform role ID';
COMMENT ON COLUMN bluewave_core.platform_user_roles.assigned_by IS 'Assigning administrator platform user ID';
COMMENT ON COLUMN bluewave_core.platform_user_roles.assigned_at IS 'Role assignment timestamp';

CREATE TABLE IF NOT EXISTS bluewave_core.platform_role_permissions (
  role_id uuid NOT NULL REFERENCES bluewave_core.platform_roles(id) ON DELETE CASCADE,
  permission_id uuid NOT NULL REFERENCES bluewave_core.platform_permissions(id) ON DELETE CASCADE,
  PRIMARY KEY (role_id, permission_id)
);

COMMENT ON TABLE bluewave_core.platform_role_permissions IS 'Role-to-permission RBAC matrix';
COMMENT ON COLUMN bluewave_core.platform_role_permissions.role_id IS 'Platform role ID';
COMMENT ON COLUMN bluewave_core.platform_role_permissions.permission_id IS 'Platform permission ID';

CREATE TABLE IF NOT EXISTS bluewave_core.platform_user_permission_overrides (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  platform_user_id uuid NOT NULL REFERENCES bluewave_core.platform_users(id) ON DELETE CASCADE,
  permission_id uuid NOT NULL REFERENCES bluewave_core.platform_permissions(id) ON DELETE CASCADE,
  effect text NOT NULL CHECK (effect IN ('allow', 'deny')),
  reason text NOT NULL CHECK (length(trim(reason)) > 0),
  expires_at timestamptz NULL,
  granted_by uuid NULL REFERENCES bluewave_core.platform_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (platform_user_id, permission_id)
);

COMMENT ON TABLE bluewave_core.platform_user_permission_overrides IS 'Per-user explicit allow/deny RBAC permission overrides with optional expiry';
COMMENT ON COLUMN bluewave_core.platform_user_permission_overrides.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.platform_user_permission_overrides.platform_user_id IS 'Target platform user ID';
COMMENT ON COLUMN bluewave_core.platform_user_permission_overrides.permission_id IS 'Target platform permission ID';
COMMENT ON COLUMN bluewave_core.platform_user_permission_overrides.effect IS 'Override effect: allow or deny';
COMMENT ON COLUMN bluewave_core.platform_user_permission_overrides.reason IS 'Mandatory justification for override';
COMMENT ON COLUMN bluewave_core.platform_user_permission_overrides.expires_at IS 'Optional expiration timestamp after which override stops applying';
COMMENT ON COLUMN bluewave_core.platform_user_permission_overrides.granted_by IS 'Administrator platform user ID who granted override';
COMMENT ON COLUMN bluewave_core.platform_user_permission_overrides.created_at IS 'Row creation timestamp';
COMMENT ON COLUMN bluewave_core.platform_user_permission_overrides.updated_at IS 'Row last modification timestamp';

DROP TRIGGER IF EXISTS trg_platform_user_permission_overrides_updated_at ON bluewave_core.platform_user_permission_overrides;
CREATE TRIGGER trg_platform_user_permission_overrides_updated_at
  BEFORE UPDATE ON bluewave_core.platform_user_permission_overrides
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.set_updated_at();

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'fk_platform_settings_updated_by'
      AND conrelid = 'bluewave_core.platform_settings'::regclass
  ) THEN
    ALTER TABLE bluewave_core.platform_settings
      ADD CONSTRAINT fk_platform_settings_updated_by
      FOREIGN KEY (updated_by)
      REFERENCES bluewave_core.platform_users(id)
      ON DELETE SET NULL;
  END IF;
END;
$$;
