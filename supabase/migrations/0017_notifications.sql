-- 0017_notifications.sql
-- Notification templates, channels, events, inbox notifications, recipients,
-- delivery logs, and per-user preferences.

-- 1. notification_channels
CREATE TABLE IF NOT EXISTS bluewave_core.notification_channels (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text UNIQUE NOT NULL CHECK (code IN ('in_app', 'email')),
  name text NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  config jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE bluewave_core.notification_channels IS 'Available notification delivery transports (in_app, email)';
COMMENT ON COLUMN bluewave_core.notification_channels.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.notification_channels.code IS 'Unique channel code';
COMMENT ON COLUMN bluewave_core.notification_channels.name IS 'Channel display name';
COMMENT ON COLUMN bluewave_core.notification_channels.is_active IS 'Whether channel delivery is active';
COMMENT ON COLUMN bluewave_core.notification_channels.config IS 'Non-secret transport configuration';
COMMENT ON COLUMN bluewave_core.notification_channels.created_at IS 'Row creation timestamp';
COMMENT ON COLUMN bluewave_core.notification_channels.updated_at IS 'Row last modification timestamp';

DROP TRIGGER IF EXISTS trg_notification_channels_updated_at ON bluewave_core.notification_channels;
CREATE TRIGGER trg_notification_channels_updated_at
  BEFORE UPDATE ON bluewave_core.notification_channels
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.set_updated_at();

ALTER TABLE bluewave_core.notification_channels ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.notification_channels FORCE ROW LEVEL SECURITY;

-- 2. notification_templates
CREATE TABLE IF NOT EXISTS bluewave_core.notification_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text UNIQUE NOT NULL,
  name text NOT NULL,
  event_type text NOT NULL,
  subject_template text NOT NULL,
  body_template text NOT NULL,
  default_channels text[] NOT NULL DEFAULT ARRAY['in_app']::text[],
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE bluewave_core.notification_templates IS 'Reusable templates for operational alerts, approvals, usage thresholds, and SLA warnings';
COMMENT ON COLUMN bluewave_core.notification_templates.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.notification_templates.code IS 'Unique template code';
COMMENT ON COLUMN bluewave_core.notification_templates.name IS 'Template title';
COMMENT ON COLUMN bluewave_core.notification_templates.event_type IS 'Domain event key mapped to this template';
COMMENT ON COLUMN bluewave_core.notification_templates.subject_template IS 'Subject template with {{var}} tokens';
COMMENT ON COLUMN bluewave_core.notification_templates.body_template IS 'Body template with {{var}} tokens';
COMMENT ON COLUMN bluewave_core.notification_templates.default_channels IS 'Default delivery channel codes';
COMMENT ON COLUMN bluewave_core.notification_templates.is_active IS 'Whether template is enabled';
COMMENT ON COLUMN bluewave_core.notification_templates.created_at IS 'Row creation timestamp';
COMMENT ON COLUMN bluewave_core.notification_templates.updated_at IS 'Row last modification timestamp';

DROP TRIGGER IF EXISTS trg_notification_templates_updated_at ON bluewave_core.notification_templates;
CREATE TRIGGER trg_notification_templates_updated_at
  BEFORE UPDATE ON bluewave_core.notification_templates
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.set_updated_at();

ALTER TABLE bluewave_core.notification_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.notification_templates FORCE ROW LEVEL SECURITY;

-- 3. notification_events
CREATE TABLE IF NOT EXISTS bluewave_core.notification_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_type text NOT NULL,
  entity_type text NULL,
  entity_id uuid NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'dispatched', 'failed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz NULL
);

COMMENT ON TABLE bluewave_core.notification_events IS 'Queued or dispatched system notification trigger events';
COMMENT ON COLUMN bluewave_core.notification_events.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.notification_events.event_type IS 'Domain event code';
COMMENT ON COLUMN bluewave_core.notification_events.entity_type IS 'Related entity type';
COMMENT ON COLUMN bluewave_core.notification_events.entity_id IS 'Related entity UUID';
COMMENT ON COLUMN bluewave_core.notification_events.payload IS 'Event data payload';
COMMENT ON COLUMN bluewave_core.notification_events.status IS 'Dispatch status (pending, dispatched, failed)';
COMMENT ON COLUMN bluewave_core.notification_events.created_at IS 'Event timestamp';
COMMENT ON COLUMN bluewave_core.notification_events.processed_at IS 'Dispatch completion timestamp';

ALTER TABLE bluewave_core.notification_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.notification_events FORCE ROW LEVEL SECURITY;

-- 4. notifications
CREATE TABLE IF NOT EXISTS bluewave_core.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NULL REFERENCES bluewave_core.notification_events(id) ON DELETE SET NULL,
  template_id uuid NULL REFERENCES bluewave_core.notification_templates(id) ON DELETE SET NULL,
  title text NOT NULL,
  body text NOT NULL,
  severity text NOT NULL DEFAULT 'info' CHECK (severity IN ('info', 'success', 'warning', 'critical')),
  action_url text NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE bluewave_core.notifications IS 'Rendered notification messages delivered to internal staff recipients';
COMMENT ON COLUMN bluewave_core.notifications.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.notifications.event_id IS 'Triggering notification_events UUID';
COMMENT ON COLUMN bluewave_core.notifications.template_id IS 'Source notification_templates UUID';
COMMENT ON COLUMN bluewave_core.notifications.title IS 'Rendered notification title';
COMMENT ON COLUMN bluewave_core.notifications.body IS 'Rendered notification message body';
COMMENT ON COLUMN bluewave_core.notifications.severity IS 'Visual severity indicator';
COMMENT ON COLUMN bluewave_core.notifications.action_url IS 'Optional in-app destination route';
COMMENT ON COLUMN bluewave_core.notifications.metadata IS 'Structured metadata';
COMMENT ON COLUMN bluewave_core.notifications.created_at IS 'Creation timestamp';

ALTER TABLE bluewave_core.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.notifications FORCE ROW LEVEL SECURITY;

-- 5. notification_recipients
CREATE TABLE IF NOT EXISTS bluewave_core.notification_recipients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  notification_id uuid NOT NULL REFERENCES bluewave_core.notifications(id) ON DELETE CASCADE,
  recipient_platform_user_id uuid NOT NULL REFERENCES bluewave_core.platform_users(id) ON DELETE CASCADE,
  read_at timestamptz NULL,
  archived_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (notification_id, recipient_platform_user_id)
);

COMMENT ON TABLE bluewave_core.notification_recipients IS 'Per-staff inbox state and read/archive timestamps for notifications';
COMMENT ON COLUMN bluewave_core.notification_recipients.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.notification_recipients.notification_id IS 'Parent notifications UUID';
COMMENT ON COLUMN bluewave_core.notification_recipients.recipient_platform_user_id IS 'Target platform_users UUID';
COMMENT ON COLUMN bluewave_core.notification_recipients.read_at IS 'Timestamp marked read by user';
COMMENT ON COLUMN bluewave_core.notification_recipients.archived_at IS 'Timestamp archived by user';
COMMENT ON COLUMN bluewave_core.notification_recipients.created_at IS 'Delivery timestamp';

ALTER TABLE bluewave_core.notification_recipients ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.notification_recipients FORCE ROW LEVEL SECURITY;

-- 6. notification_delivery_logs
CREATE TABLE IF NOT EXISTS bluewave_core.notification_delivery_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  notification_id uuid NOT NULL REFERENCES bluewave_core.notifications(id) ON DELETE CASCADE,
  channel_code text NOT NULL CHECK (channel_code IN ('in_app', 'email')),
  recipient_address text NOT NULL,
  status text NOT NULL CHECK (status IN ('queued', 'sent', 'failed', 'skipped')),
  provider_message_id text NULL,
  error_message text NULL,
  attempted_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE bluewave_core.notification_delivery_logs IS 'Audit log of in-app and email notification dispatch attempts and outcomes';
COMMENT ON COLUMN bluewave_core.notification_delivery_logs.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.notification_delivery_logs.notification_id IS 'Parent notifications UUID';
COMMENT ON COLUMN bluewave_core.notification_delivery_logs.channel_code IS 'Delivery channel (in_app, email)';
COMMENT ON COLUMN bluewave_core.notification_delivery_logs.recipient_address IS 'Target user ID or email address';
COMMENT ON COLUMN bluewave_core.notification_delivery_logs.status IS 'Delivery status (queued, sent, failed, skipped)';
COMMENT ON COLUMN bluewave_core.notification_delivery_logs.provider_message_id IS 'External mail provider reference ID';
COMMENT ON COLUMN bluewave_core.notification_delivery_logs.error_message IS 'Error detail if delivery failed';
COMMENT ON COLUMN bluewave_core.notification_delivery_logs.attempted_at IS 'Delivery attempt timestamp';

ALTER TABLE bluewave_core.notification_delivery_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.notification_delivery_logs FORCE ROW LEVEL SECURITY;

-- 7. notification_preferences
CREATE TABLE IF NOT EXISTS bluewave_core.notification_preferences (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  platform_user_id uuid NOT NULL REFERENCES bluewave_core.platform_users(id) ON DELETE CASCADE,
  event_type text NOT NULL,
  in_app_enabled boolean NOT NULL DEFAULT true,
  email_enabled boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (platform_user_id, event_type)
);

COMMENT ON TABLE bluewave_core.notification_preferences IS 'Per-staff opt-in/out preferences by event type and delivery channel';
COMMENT ON COLUMN bluewave_core.notification_preferences.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.notification_preferences.platform_user_id IS 'Target platform_users UUID';
COMMENT ON COLUMN bluewave_core.notification_preferences.event_type IS 'Domain event code';
COMMENT ON COLUMN bluewave_core.notification_preferences.in_app_enabled IS 'Whether in-app inbox delivery is enabled';
COMMENT ON COLUMN bluewave_core.notification_preferences.email_enabled IS 'Whether email dispatch is enabled';
COMMENT ON COLUMN bluewave_core.notification_preferences.created_at IS 'Row creation timestamp';
COMMENT ON COLUMN bluewave_core.notification_preferences.updated_at IS 'Row last modification timestamp';

DROP TRIGGER IF EXISTS trg_notification_preferences_updated_at ON bluewave_core.notification_preferences;
CREATE TRIGGER trg_notification_preferences_updated_at
  BEFORE UPDATE ON bluewave_core.notification_preferences
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.set_updated_at();

ALTER TABLE bluewave_core.notification_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.notification_preferences FORCE ROW LEVEL SECURITY;
