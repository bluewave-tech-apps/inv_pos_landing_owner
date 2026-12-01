-- 0019_public_site_and_jobs.sql
-- Public website settings/services, background job definitions/runs, and control-plane storage buckets.

CREATE TABLE IF NOT EXISTS bluewave_core.public_site_settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  setting_key text NOT NULL UNIQUE DEFAULT 'default',
  brand_name text NOT NULL DEFAULT 'BlueWave Tech',
  hero_badge text NOT NULL DEFAULT 'Enterprise Operations & Built-In Shipping',
  hero_title text NOT NULL DEFAULT 'Run every store, warehouse, clinic, and delivery fleet from one control plane.',
  hero_subtitle text NOT NULL DEFAULT 'BlueWave Tech unifies Inventory, POS, ERP, and built-in shipping & logistics with real-time metering, automated billing, and multi-tenant scale.',
  hero_primary_cta_label text NOT NULL DEFAULT 'Request Workspace',
  hero_secondary_cta_label text NOT NULL DEFAULT 'Explore Products',
  shipping_highlight jsonb NOT NULL DEFAULT '{"title":"Built-In Shipping & Delivery Engine","subtitle":"Dispatch, carrier orchestration, live tracking, and metered shipment billing natively embedded.","highlights":["Automated dispatch & fleet routing","Real-time tracking requests","Included allowances + transparent overage metering"]}'::jsonb,
  about_title text NOT NULL DEFAULT 'Built for ambitious multi-branch operators.',
  about_summary text NOT NULL DEFAULT 'BlueWave Tech powers retail, hospitality, healthcare, property, and logistics businesses across the region with modular SaaS software.',
  contact_email text NOT NULL DEFAULT 'hello@bluewavetech.io',
  contact_phone text NULL,
  office_address text NULL,
  social_links jsonb NOT NULL DEFAULT '{}'::jsonb,
  seo_title text NOT NULL DEFAULT 'BlueWave Tech | Modular SaaS Platform & Built-In Shipping',
  seo_description text NOT NULL DEFAULT 'Enterprise Inventory, POS, ERP, Clinic, Gym, Property, and Built-In Shipping & Delivery SaaS platform.',
  show_public_customers boolean NOT NULL DEFAULT true,
  translations jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_by uuid NULL REFERENCES bluewave_core.platform_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE bluewave_core.public_site_settings IS 'Singleton CMS configuration for the unauthenticated BlueWave Tech public website';
COMMENT ON COLUMN bluewave_core.public_site_settings.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.public_site_settings.setting_key IS 'Unique key (default singleton row)';
COMMENT ON COLUMN bluewave_core.public_site_settings.brand_name IS 'Public brand name';
COMMENT ON COLUMN bluewave_core.public_site_settings.hero_badge IS 'Homepage hero badge copy';
COMMENT ON COLUMN bluewave_core.public_site_settings.hero_title IS 'Homepage hero primary headline';
COMMENT ON COLUMN bluewave_core.public_site_settings.hero_subtitle IS 'Homepage hero supporting copy';
COMMENT ON COLUMN bluewave_core.public_site_settings.hero_primary_cta_label IS 'Primary CTA button label';
COMMENT ON COLUMN bluewave_core.public_site_settings.hero_secondary_cta_label IS 'Secondary CTA button label';
COMMENT ON COLUMN bluewave_core.public_site_settings.shipping_highlight IS 'Structured JSONB config for built-in shipping highlight block';
COMMENT ON COLUMN bluewave_core.public_site_settings.about_title IS 'About section/page headline';
COMMENT ON COLUMN bluewave_core.public_site_settings.about_summary IS 'About section/page overview';
COMMENT ON COLUMN bluewave_core.public_site_settings.contact_email IS 'Public contact email';
COMMENT ON COLUMN bluewave_core.public_site_settings.contact_phone IS 'Public contact phone';
COMMENT ON COLUMN bluewave_core.public_site_settings.office_address IS 'Public office address';
COMMENT ON COLUMN bluewave_core.public_site_settings.social_links IS 'Social profile URLs JSONB';
COMMENT ON COLUMN bluewave_core.public_site_settings.seo_title IS 'Default SEO title';
COMMENT ON COLUMN bluewave_core.public_site_settings.seo_description IS 'Default SEO meta description';
COMMENT ON COLUMN bluewave_core.public_site_settings.show_public_customers IS 'Global toggle controlling approved customer showcase section';
COMMENT ON COLUMN bluewave_core.public_site_settings.translations IS 'Locale-keyed translation overrides (e.g., ar)';
COMMENT ON COLUMN bluewave_core.public_site_settings.updated_by IS 'Platform user UUID who last edited public settings';
COMMENT ON COLUMN bluewave_core.public_site_settings.created_at IS 'Row creation timestamp';
COMMENT ON COLUMN bluewave_core.public_site_settings.updated_at IS 'Row last modification timestamp';

DROP TRIGGER IF EXISTS trg_public_site_settings_updated_at ON bluewave_core.public_site_settings;
CREATE TRIGGER trg_public_site_settings_updated_at
  BEFORE UPDATE ON bluewave_core.public_site_settings
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.set_updated_at();

CREATE TABLE IF NOT EXISTS bluewave_core.public_services (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  title text NOT NULL,
  slug text NOT NULL UNIQUE,
  short_description text NOT NULL,
  detailed_description text NULL,
  icon_name text NOT NULL DEFAULT 'Layers',
  deliverables jsonb NOT NULL DEFAULT '[]'::jsonb,
  is_public_visible boolean NOT NULL DEFAULT true,
  is_featured boolean NOT NULL DEFAULT false,
  display_order int NOT NULL DEFAULT 0,
  translations jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE bluewave_core.public_services IS 'Enterprise onboarding, integration, migration, and managed services shown on public website';
COMMENT ON COLUMN bluewave_core.public_services.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.public_services.code IS 'Unique service code';
COMMENT ON COLUMN bluewave_core.public_services.title IS 'Service title';
COMMENT ON COLUMN bluewave_core.public_services.slug IS 'URL-safe service slug';
COMMENT ON COLUMN bluewave_core.public_services.short_description IS 'Concise card summary';
COMMENT ON COLUMN bluewave_core.public_services.detailed_description IS 'Detailed service description';
COMMENT ON COLUMN bluewave_core.public_services.icon_name IS 'Lucide icon name for UI rendering';
COMMENT ON COLUMN bluewave_core.public_services.deliverables IS 'JSON array of service deliverables';
COMMENT ON COLUMN bluewave_core.public_services.is_public_visible IS 'Controls visibility on public /services and homepage';
COMMENT ON COLUMN bluewave_core.public_services.is_featured IS 'Highlights service on homepage';
COMMENT ON COLUMN bluewave_core.public_services.display_order IS 'Display ordering weight';
COMMENT ON COLUMN bluewave_core.public_services.translations IS 'Locale-keyed translation overrides';
COMMENT ON COLUMN bluewave_core.public_services.created_at IS 'Row creation timestamp';
COMMENT ON COLUMN bluewave_core.public_services.updated_at IS 'Row last modification timestamp';

DROP TRIGGER IF EXISTS trg_public_services_updated_at ON bluewave_core.public_services;
CREATE TRIGGER trg_public_services_updated_at
  BEFORE UPDATE ON bluewave_core.public_services
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.set_updated_at();

CREATE TABLE IF NOT EXISTS bluewave_core.background_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_key text NOT NULL UNIQUE,
  name text NOT NULL,
  description text NULL,
  cron_expression text NOT NULL,
  queue_name text NOT NULL DEFAULT 'bluewave_jobs',
  is_enabled boolean NOT NULL DEFAULT true,
  max_retries int NOT NULL DEFAULT 3 CHECK (max_retries >= 0),
  last_run_at timestamptz NULL,
  last_status text NULL CHECK (last_status IS NULL OR last_status IN ('started', 'succeeded', 'failed')),
  next_run_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE bluewave_core.background_jobs IS 'Registry of scheduled/queued platform automation jobs executed via pg_cron/pgmq and /api/jobs/run';
COMMENT ON COLUMN bluewave_core.background_jobs.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.background_jobs.job_key IS 'Unique job handler key';
COMMENT ON COLUMN bluewave_core.background_jobs.name IS 'Human-readable job name';
COMMENT ON COLUMN bluewave_core.background_jobs.description IS 'Job operational purpose';
COMMENT ON COLUMN bluewave_core.background_jobs.cron_expression IS 'Standard 5-field cron schedule';
COMMENT ON COLUMN bluewave_core.background_jobs.queue_name IS 'pgmq queue name';
COMMENT ON COLUMN bluewave_core.background_jobs.is_enabled IS 'Whether job execution is active';
COMMENT ON COLUMN bluewave_core.background_jobs.max_retries IS 'Maximum retry attempts on failure';
COMMENT ON COLUMN bluewave_core.background_jobs.last_run_at IS 'Timestamp of most recent execution';
COMMENT ON COLUMN bluewave_core.background_jobs.last_status IS 'Status of most recent execution';
COMMENT ON COLUMN bluewave_core.background_jobs.next_run_at IS 'Estimated next scheduled execution timestamp';
COMMENT ON COLUMN bluewave_core.background_jobs.created_at IS 'Row creation timestamp';
COMMENT ON COLUMN bluewave_core.background_jobs.updated_at IS 'Row last modification timestamp';

DROP TRIGGER IF EXISTS trg_background_jobs_updated_at ON bluewave_core.background_jobs;
CREATE TRIGGER trg_background_jobs_updated_at
  BEFORE UPDATE ON bluewave_core.background_jobs
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.set_updated_at();

CREATE TABLE IF NOT EXISTS bluewave_core.background_job_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id uuid NOT NULL REFERENCES bluewave_core.background_jobs(id) ON DELETE CASCADE,
  idempotency_key text NOT NULL,
  status text NOT NULL CHECK (status IN ('started', 'succeeded', 'failed')),
  attempt_number int NOT NULL DEFAULT 1 CHECK (attempt_number >= 1),
  items_processed int NOT NULL DEFAULT 0 CHECK (items_processed >= 0),
  items_failed int NOT NULL DEFAULT 0 CHECK (items_failed >= 0),
  error_message text NULL,
  result_summary jsonb NOT NULL DEFAULT '{}'::jsonb,
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz NULL,
  duration_ms int NULL CHECK (duration_ms IS NULL OR duration_ms >= 0),
  UNIQUE (job_id, idempotency_key)
);

COMMENT ON TABLE bluewave_core.background_job_runs IS 'Idempotent execution log for background_jobs runs';
COMMENT ON COLUMN bluewave_core.background_job_runs.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.background_job_runs.job_id IS 'Parent background_jobs ID';
COMMENT ON COLUMN bluewave_core.background_job_runs.idempotency_key IS 'Deterministic execution key preventing duplicate batch effects';
COMMENT ON COLUMN bluewave_core.background_job_runs.status IS 'Run outcome status';
COMMENT ON COLUMN bluewave_core.background_job_runs.attempt_number IS 'Attempt counter';
COMMENT ON COLUMN bluewave_core.background_job_runs.items_processed IS 'Count of successfully processed items';
COMMENT ON COLUMN bluewave_core.background_job_runs.items_failed IS 'Count of failed items';
COMMENT ON COLUMN bluewave_core.background_job_runs.error_message IS 'Sanitized failure message if run failed';
COMMENT ON COLUMN bluewave_core.background_job_runs.result_summary IS 'JSONB structured execution metrics';
COMMENT ON COLUMN bluewave_core.background_job_runs.started_at IS 'Execution start timestamp';
COMMENT ON COLUMN bluewave_core.background_job_runs.finished_at IS 'Execution completion timestamp';
COMMENT ON COLUMN bluewave_core.background_job_runs.duration_ms IS 'Execution elapsed duration in milliseconds';

-- Control-plane Storage Buckets (existing operational buckets untouched)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  (
    'bluewave-public-assets',
    'bluewave-public-assets',
    true,
    10485760,
    ARRAY['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml', 'video/mp4']
  ),
  (
    'bluewave-private-docs',
    'bluewave-private-docs',
    false,
    26214400,
    ARRAY['application/pdf', 'image/png', 'image/jpeg', 'text/csv', 'application/zip', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document']
  )
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;
