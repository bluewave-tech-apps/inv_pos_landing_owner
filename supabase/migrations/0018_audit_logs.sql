-- 0018_audit_logs.sql
-- Immutable append-only audit log table for all sensitive control-plane mutations.

CREATE TABLE IF NOT EXISTS bluewave_core.platform_audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_platform_user_id uuid NULL REFERENCES bluewave_core.platform_users(id) ON DELETE SET NULL,
  actor_role_code text NULL,
  action text NOT NULL,
  module_code text NOT NULL,
  entity_type text NOT NULL,
  entity_id text NULL,
  ip_address inet NULL,
  user_agent text NULL,
  correlation_id uuid NULL,
  before_data jsonb NULL,
  after_data jsonb NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE bluewave_core.platform_audit_logs IS 'Append-only immutable audit log for control-plane security, RBAC, tenant, and billing events';
COMMENT ON COLUMN bluewave_core.platform_audit_logs.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.platform_audit_logs.actor_platform_user_id IS 'Internal platform staff actor ID (null for system/cron/webhook actors)';
COMMENT ON COLUMN bluewave_core.platform_audit_logs.actor_role_code IS 'Snapshot of actor primary role code at event time';
COMMENT ON COLUMN bluewave_core.platform_audit_logs.action IS 'Audited action identifier (e.g., registration.approve, settings.update)';
COMMENT ON COLUMN bluewave_core.platform_audit_logs.module_code IS 'Owning module code';
COMMENT ON COLUMN bluewave_core.platform_audit_logs.entity_type IS 'Target entity type/table name';
COMMENT ON COLUMN bluewave_core.platform_audit_logs.entity_id IS 'Target entity identifier';
COMMENT ON COLUMN bluewave_core.platform_audit_logs.ip_address IS 'Client or caller IP address';
COMMENT ON COLUMN bluewave_core.platform_audit_logs.user_agent IS 'Caller User-Agent string';
COMMENT ON COLUMN bluewave_core.platform_audit_logs.correlation_id IS 'Request correlation UUID for tracing';
COMMENT ON COLUMN bluewave_core.platform_audit_logs.before_data IS 'Sanitized pre-mutation state snapshot';
COMMENT ON COLUMN bluewave_core.platform_audit_logs.after_data IS 'Sanitized post-mutation state snapshot';
COMMENT ON COLUMN bluewave_core.platform_audit_logs.metadata IS 'Structured non-secret contextual metadata';
COMMENT ON COLUMN bluewave_core.platform_audit_logs.created_at IS 'Immutable event creation timestamp';

DROP TRIGGER IF EXISTS trg_platform_audit_logs_immutable ON bluewave_core.platform_audit_logs;
CREATE TRIGGER trg_platform_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON bluewave_core.platform_audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.prevent_finalized_mutation('append_only');
