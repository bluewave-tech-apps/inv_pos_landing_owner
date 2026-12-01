-- 0016_support_and_inquiries.sql
-- Phase 4 (T039): Creates categorized public_inquiries and append-only inquiry_history.
-- Support ticketing tables (support_categories, support_priorities, support_sla_policies,
-- support_tickets, support_ticket_messages, support_ticket_attachments, support_assignments)
-- will be added idempotently in M5 (T088).

-- 1. public_inquiries
CREATE TABLE IF NOT EXISTS bluewave_core.public_inquiries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  inquiry_code text NOT NULL UNIQUE,
  inquiry_type text NOT NULL,
  full_name text NOT NULL,
  email text NOT NULL,
  phone text NULL,
  company_name text NULL,
  subject text NOT NULL,
  message text NOT NULL,
  status text NOT NULL DEFAULT 'new' CHECK (
    status IN ('new', 'in_review', 'responded', 'qualified', 'closed', 'spam')
  ),
  assigned_to uuid NULL REFERENCES bluewave_core.platform_users(id) ON DELETE SET NULL,
  source_ip inet NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_public_inquiries_type CHECK (
    inquiry_type IN ('general', 'sales', 'product', 'pricing', 'demo', 'partnership', 'technical', 'custom_development')
  )
);

-- Idempotently ensure inquiry_type CHECK constraint includes all 8 canonical categories (including 'sales')
DO $$
DECLARE
  v_conname text;
BEGIN
  FOR v_conname IN
    SELECT c.conname
    FROM pg_constraint c
    WHERE c.conrelid = 'bluewave_core.public_inquiries'::regclass
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) ILIKE '%inquiry_type%'
      AND (
        c.conname <> 'chk_public_inquiries_type'
        OR pg_get_constraintdef(c.oid) NOT ILIKE '%sales%'
      )
  LOOP
    EXECUTE format('ALTER TABLE bluewave_core.public_inquiries DROP CONSTRAINT IF EXISTS %I', v_conname);
  END LOOP;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'bluewave_core.public_inquiries'::regclass
      AND conname = 'chk_public_inquiries_type'
  ) THEN
    ALTER TABLE bluewave_core.public_inquiries
      ADD CONSTRAINT chk_public_inquiries_type CHECK (
        inquiry_type IN ('general', 'sales', 'product', 'pricing', 'demo', 'partnership', 'technical', 'custom_development')
      );
  END IF;
END;
$$;

COMMENT ON TABLE bluewave_core.public_inquiries IS 'Categorized public inquiries submitted from the website contact and sales forms';
COMMENT ON COLUMN bluewave_core.public_inquiries.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.public_inquiries.inquiry_code IS 'Unique human-readable inquiry reference code (e.g. BW-INQ-YYYYMMDD-XXXXXX)';
COMMENT ON COLUMN bluewave_core.public_inquiries.inquiry_type IS 'Categorized inquiry channel (general, sales, product, pricing, demo, partnership, technical, custom_development)';
COMMENT ON COLUMN bluewave_core.public_inquiries.full_name IS 'Submitter full name';
COMMENT ON COLUMN bluewave_core.public_inquiries.email IS 'Normalized lowercase submitter email address';
COMMENT ON COLUMN bluewave_core.public_inquiries.phone IS 'Optional contact phone number';
COMMENT ON COLUMN bluewave_core.public_inquiries.company_name IS 'Optional company or brand name';
COMMENT ON COLUMN bluewave_core.public_inquiries.subject IS 'Short inquiry subject line';
COMMENT ON COLUMN bluewave_core.public_inquiries.message IS 'Full inquiry message body';
COMMENT ON COLUMN bluewave_core.public_inquiries.status IS 'Triage status (new, in_review, responded, qualified, closed, spam)';
COMMENT ON COLUMN bluewave_core.public_inquiries.assigned_to IS 'Assigned platform staff user UUID';
COMMENT ON COLUMN bluewave_core.public_inquiries.source_ip IS 'Originating client IP address captured at submission';
COMMENT ON COLUMN bluewave_core.public_inquiries.created_at IS 'Submission timestamp';
COMMENT ON COLUMN bluewave_core.public_inquiries.updated_at IS 'Row last modification timestamp';

DROP TRIGGER IF EXISTS trg_public_inquiries_updated_at ON bluewave_core.public_inquiries;
CREATE TRIGGER trg_public_inquiries_updated_at
  BEFORE UPDATE ON bluewave_core.public_inquiries
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.set_updated_at();

ALTER TABLE bluewave_core.public_inquiries ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.public_inquiries FORCE ROW LEVEL SECURITY;
REVOKE ALL ON bluewave_core.public_inquiries FROM anon;

-- 2. inquiry_history
CREATE TABLE IF NOT EXISTS bluewave_core.inquiry_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  inquiry_id uuid NOT NULL REFERENCES bluewave_core.public_inquiries(id) ON DELETE CASCADE,
  from_status text NULL CHECK (
    from_status IS NULL OR from_status IN ('new', 'in_review', 'responded', 'qualified', 'closed', 'spam')
  ),
  to_status text NOT NULL CHECK (
    to_status IN ('new', 'in_review', 'responded', 'qualified', 'closed', 'spam')
  ),
  note text NULL,
  changed_by uuid NULL REFERENCES bluewave_core.platform_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE bluewave_core.inquiry_history IS 'Append-only audit trail of public inquiry triage status transitions';
COMMENT ON COLUMN bluewave_core.inquiry_history.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.inquiry_history.inquiry_id IS 'Parent public inquiry UUID';
COMMENT ON COLUMN bluewave_core.inquiry_history.from_status IS 'Previous triage status (NULL on initial intake)';
COMMENT ON COLUMN bluewave_core.inquiry_history.to_status IS 'New triage status';
COMMENT ON COLUMN bluewave_core.inquiry_history.note IS 'Optional internal triage note';
COMMENT ON COLUMN bluewave_core.inquiry_history.changed_by IS 'Platform user UUID who updated status (NULL for public intake)';
COMMENT ON COLUMN bluewave_core.inquiry_history.created_at IS 'Transition timestamp';

DROP TRIGGER IF EXISTS trg_inquiry_history_immutable ON bluewave_core.inquiry_history;
CREATE TRIGGER trg_inquiry_history_immutable
  BEFORE UPDATE OR DELETE ON bluewave_core.inquiry_history
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.prevent_finalized_mutation('append_only');

ALTER TABLE bluewave_core.inquiry_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.inquiry_history FORCE ROW LEVEL SECURITY;
REVOKE ALL ON bluewave_core.inquiry_history FROM anon;

-- Idempotent RLS policies (guarded for clean 0001..0020 replay before 0020 defines has_platform_permission)
DO $$
BEGIN
  IF to_regprocedure('bluewave_core.has_platform_permission(text)') IS NOT NULL THEN
    DROP POLICY IF EXISTS public_inquiries_select ON bluewave_core.public_inquiries;
    DROP POLICY IF EXISTS public_inquiries_manage ON bluewave_core.public_inquiries;
    CREATE POLICY public_inquiries_select ON bluewave_core.public_inquiries
      FOR SELECT TO authenticated
      USING (bluewave_core.has_platform_permission('inquiries.view'));
    CREATE POLICY public_inquiries_manage ON bluewave_core.public_inquiries
      FOR ALL TO authenticated
      USING (bluewave_core.has_platform_permission('inquiries.manage'))
      WITH CHECK (bluewave_core.has_platform_permission('inquiries.manage'));

    DROP POLICY IF EXISTS inquiry_history_select ON bluewave_core.inquiry_history;
    DROP POLICY IF EXISTS inquiry_history_insert ON bluewave_core.inquiry_history;
    CREATE POLICY inquiry_history_select ON bluewave_core.inquiry_history
      FOR SELECT TO authenticated
      USING (bluewave_core.has_platform_permission('inquiries.view'));
    CREATE POLICY inquiry_history_insert ON bluewave_core.inquiry_history
      FOR INSERT TO authenticated
      WITH CHECK (bluewave_core.has_platform_permission('inquiries.manage'));
  END IF;
END;
$$;

-- =============================================================================
-- 3. SUPPORT CATEGORIES, PRIORITIES, SLA POLICIES & TICKETING (T088)
-- =============================================================================

CREATE TABLE IF NOT EXISTS bluewave_core.support_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text UNIQUE NOT NULL,
  name text NOT NULL,
  description text NULL,
  is_active boolean NOT NULL DEFAULT true,
  display_order int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE bluewave_core.support_categories IS 'Categorized operational support ticket topics';
COMMENT ON COLUMN bluewave_core.support_categories.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.support_categories.code IS 'Unique category machine code';
COMMENT ON COLUMN bluewave_core.support_categories.name IS 'Category display title';
COMMENT ON COLUMN bluewave_core.support_categories.description IS 'Optional description';
COMMENT ON COLUMN bluewave_core.support_categories.is_active IS 'Whether category is selectable';
COMMENT ON COLUMN bluewave_core.support_categories.display_order IS 'Sorting order';
COMMENT ON COLUMN bluewave_core.support_categories.created_at IS 'Row creation timestamp';
COMMENT ON COLUMN bluewave_core.support_categories.updated_at IS 'Row last modification timestamp';

DROP TRIGGER IF EXISTS trg_support_categories_updated_at ON bluewave_core.support_categories;
CREATE TRIGGER trg_support_categories_updated_at
  BEFORE UPDATE ON bluewave_core.support_categories
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.set_updated_at();

ALTER TABLE bluewave_core.support_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.support_categories FORCE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS bluewave_core.support_priorities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text UNIQUE NOT NULL,
  name text NOT NULL,
  severity_rank int NOT NULL DEFAULT 3 CHECK (severity_rank BETWEEN 1 AND 10),
  color_token text NOT NULL DEFAULT 'neutral',
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE bluewave_core.support_priorities IS 'Support ticket severity priorities linked to SLA policies';
COMMENT ON COLUMN bluewave_core.support_priorities.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.support_priorities.code IS 'Priority code (low, normal, high, urgent)';
COMMENT ON COLUMN bluewave_core.support_priorities.name IS 'Priority label';
COMMENT ON COLUMN bluewave_core.support_priorities.severity_rank IS 'Numeric severity ordering (1 = highest)';
COMMENT ON COLUMN bluewave_core.support_priorities.color_token IS 'UI semantic tone';
COMMENT ON COLUMN bluewave_core.support_priorities.is_active IS 'Whether priority is active';
COMMENT ON COLUMN bluewave_core.support_priorities.created_at IS 'Row creation timestamp';
COMMENT ON COLUMN bluewave_core.support_priorities.updated_at IS 'Row last modification timestamp';

DROP TRIGGER IF EXISTS trg_support_priorities_updated_at ON bluewave_core.support_priorities;
CREATE TRIGGER trg_support_priorities_updated_at
  BEFORE UPDATE ON bluewave_core.support_priorities
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.set_updated_at();

ALTER TABLE bluewave_core.support_priorities ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.support_priorities FORCE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS bluewave_core.support_sla_policies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text UNIQUE NOT NULL,
  name text NOT NULL,
  priority_id uuid NOT NULL REFERENCES bluewave_core.support_priorities(id) ON DELETE CASCADE,
  first_response_minutes int NOT NULL CHECK (first_response_minutes > 0),
  resolution_minutes int NOT NULL CHECK (resolution_minutes >= first_response_minutes),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (priority_id)
);

COMMENT ON TABLE bluewave_core.support_sla_policies IS 'SLA first-response and resolution targets per ticket priority';
COMMENT ON COLUMN bluewave_core.support_sla_policies.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.support_sla_policies.code IS 'Unique SLA policy code';
COMMENT ON COLUMN bluewave_core.support_sla_policies.name IS 'Policy display title';
COMMENT ON COLUMN bluewave_core.support_sla_policies.priority_id IS 'Target support_priorities UUID';
COMMENT ON COLUMN bluewave_core.support_sla_policies.first_response_minutes IS 'Minutes allowed for initial staff reply';
COMMENT ON COLUMN bluewave_core.support_sla_policies.resolution_minutes IS 'Minutes allowed until resolution';
COMMENT ON COLUMN bluewave_core.support_sla_policies.is_active IS 'Whether policy is enforced';
COMMENT ON COLUMN bluewave_core.support_sla_policies.created_at IS 'Row creation timestamp';
COMMENT ON COLUMN bluewave_core.support_sla_policies.updated_at IS 'Row last modification timestamp';

DROP TRIGGER IF EXISTS trg_support_sla_policies_updated_at ON bluewave_core.support_sla_policies;
CREATE TRIGGER trg_support_sla_policies_updated_at
  BEFORE UPDATE ON bluewave_core.support_sla_policies
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.set_updated_at();

ALTER TABLE bluewave_core.support_sla_policies ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.support_sla_policies FORCE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS bluewave_core.support_tickets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_number text UNIQUE NOT NULL,
  tenant_id uuid NULL REFERENCES bluewave_core.tenants(id) ON DELETE SET NULL,
  category_id uuid NOT NULL REFERENCES bluewave_core.support_categories(id) ON DELETE RESTRICT,
  priority_id uuid NOT NULL REFERENCES bluewave_core.support_priorities(id) ON DELETE RESTRICT,
  sla_policy_id uuid NULL REFERENCES bluewave_core.support_sla_policies(id) ON DELETE SET NULL,
  subject text NOT NULL,
  requester_name text NOT NULL,
  requester_email text NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK (
    status IN ('open', 'assigned', 'in_progress', 'waiting_for_customer', 'resolved', 'closed')
  ),
  assigned_to uuid NULL REFERENCES bluewave_core.platform_users(id) ON DELETE SET NULL,
  first_response_due_at timestamptz NULL,
  resolution_due_at timestamptz NULL,
  first_responded_at timestamptz NULL,
  resolved_at timestamptz NULL,
  closed_at timestamptz NULL,
  sla_breached boolean NOT NULL DEFAULT false,
  created_by uuid NULL REFERENCES bluewave_core.platform_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE bluewave_core.support_tickets IS 'Tenant and operational support tickets with SLA deadlines and assignment state';
COMMENT ON COLUMN bluewave_core.support_tickets.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.support_tickets.ticket_number IS 'Human-readable sequential or coded ticket identifier';
COMMENT ON COLUMN bluewave_core.support_tickets.tenant_id IS 'Optional originating tenant UUID';
COMMENT ON COLUMN bluewave_core.support_tickets.category_id IS 'Support category UUID';
COMMENT ON COLUMN bluewave_core.support_tickets.priority_id IS 'Support priority UUID';
COMMENT ON COLUMN bluewave_core.support_tickets.sla_policy_id IS 'Matched SLA policy UUID';
COMMENT ON COLUMN bluewave_core.support_tickets.subject IS 'Ticket summary subject line';
COMMENT ON COLUMN bluewave_core.support_tickets.requester_name IS 'Requester display name';
COMMENT ON COLUMN bluewave_core.support_tickets.requester_email IS 'Requester email address';
COMMENT ON COLUMN bluewave_core.support_tickets.status IS 'Ticket lifecycle status';
COMMENT ON COLUMN bluewave_core.support_tickets.assigned_to IS 'Currently assigned platform staff UUID';
COMMENT ON COLUMN bluewave_core.support_tickets.first_response_due_at IS 'SLA deadline for first public staff reply';
COMMENT ON COLUMN bluewave_core.support_tickets.resolution_due_at IS 'SLA deadline for ticket resolution';
COMMENT ON COLUMN bluewave_core.support_tickets.first_responded_at IS 'Timestamp when first non-internal reply was sent';
COMMENT ON COLUMN bluewave_core.support_tickets.resolved_at IS 'Timestamp when resolved';
COMMENT ON COLUMN bluewave_core.support_tickets.closed_at IS 'Timestamp when closed';
COMMENT ON COLUMN bluewave_core.support_tickets.sla_breached IS 'Whether any SLA target deadline was breached';
COMMENT ON COLUMN bluewave_core.support_tickets.created_by IS 'Staff creator UUID if created internally';
COMMENT ON COLUMN bluewave_core.support_tickets.created_at IS 'Row creation timestamp';
COMMENT ON COLUMN bluewave_core.support_tickets.updated_at IS 'Row last modification timestamp';

DROP TRIGGER IF EXISTS trg_support_tickets_updated_at ON bluewave_core.support_tickets;
CREATE TRIGGER trg_support_tickets_updated_at
  BEFORE UPDATE ON bluewave_core.support_tickets
  FOR EACH ROW
  EXECUTE FUNCTION bluewave_core.set_updated_at();

ALTER TABLE bluewave_core.support_tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.support_tickets FORCE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS bluewave_core.support_ticket_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id uuid NOT NULL REFERENCES bluewave_core.support_tickets(id) ON DELETE CASCADE,
  author_type text NOT NULL CHECK (author_type IN ('staff', 'customer', 'system')),
  author_platform_user_id uuid NULL REFERENCES bluewave_core.platform_users(id) ON DELETE SET NULL,
  author_name text NOT NULL,
  body text NOT NULL,
  is_internal_note boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE bluewave_core.support_ticket_messages IS 'Support ticket conversation messages with strict staff-only is_internal_note isolation';
COMMENT ON COLUMN bluewave_core.support_ticket_messages.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.support_ticket_messages.ticket_id IS 'Parent support_tickets UUID';
COMMENT ON COLUMN bluewave_core.support_ticket_messages.author_type IS 'Author kind (staff, customer, system)';
COMMENT ON COLUMN bluewave_core.support_ticket_messages.author_platform_user_id IS 'Optional staff author UUID';
COMMENT ON COLUMN bluewave_core.support_ticket_messages.author_name IS 'Display name of author';
COMMENT ON COLUMN bluewave_core.support_ticket_messages.body IS 'Message content';
COMMENT ON COLUMN bluewave_core.support_ticket_messages.is_internal_note IS 'When true, restricted exclusively to internal staff';
COMMENT ON COLUMN bluewave_core.support_ticket_messages.created_at IS 'Message timestamp';

ALTER TABLE bluewave_core.support_ticket_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.support_ticket_messages FORCE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS bluewave_core.support_ticket_attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id uuid NOT NULL REFERENCES bluewave_core.support_tickets(id) ON DELETE CASCADE,
  message_id uuid NULL REFERENCES bluewave_core.support_ticket_messages(id) ON DELETE SET NULL,
  file_name text NOT NULL,
  mime_type text NOT NULL,
  byte_size bigint NOT NULL CHECK (byte_size >= 0),
  storage_path text NOT NULL,
  uploaded_by uuid NULL REFERENCES bluewave_core.platform_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE bluewave_core.support_ticket_attachments IS 'Private file attachments attached to support tickets';
COMMENT ON COLUMN bluewave_core.support_ticket_attachments.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.support_ticket_attachments.ticket_id IS 'Parent support_tickets UUID';
COMMENT ON COLUMN bluewave_core.support_ticket_attachments.message_id IS 'Optional linked message UUID';
COMMENT ON COLUMN bluewave_core.support_ticket_attachments.file_name IS 'Original filename';
COMMENT ON COLUMN bluewave_core.support_ticket_attachments.mime_type IS 'File MIME content type';
COMMENT ON COLUMN bluewave_core.support_ticket_attachments.byte_size IS 'File size in bytes';
COMMENT ON COLUMN bluewave_core.support_ticket_attachments.storage_path IS 'Private storage object path';
COMMENT ON COLUMN bluewave_core.support_ticket_attachments.uploaded_by IS 'Platform user UUID';
COMMENT ON COLUMN bluewave_core.support_ticket_attachments.created_at IS 'Upload timestamp';

ALTER TABLE bluewave_core.support_ticket_attachments ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.support_ticket_attachments FORCE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS bluewave_core.support_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id uuid NOT NULL REFERENCES bluewave_core.support_tickets(id) ON DELETE CASCADE,
  from_platform_user_id uuid NULL REFERENCES bluewave_core.platform_users(id) ON DELETE SET NULL,
  to_platform_user_id uuid NULL REFERENCES bluewave_core.platform_users(id) ON DELETE SET NULL,
  assigned_by uuid NULL REFERENCES bluewave_core.platform_users(id) ON DELETE SET NULL,
  note text NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE bluewave_core.support_assignments IS 'Audit log of support ticket ownership transfers';
COMMENT ON COLUMN bluewave_core.support_assignments.id IS 'Primary key UUID';
COMMENT ON COLUMN bluewave_core.support_assignments.ticket_id IS 'Parent support_tickets UUID';
COMMENT ON COLUMN bluewave_core.support_assignments.from_platform_user_id IS 'Previous assignee UUID';
COMMENT ON COLUMN bluewave_core.support_assignments.to_platform_user_id IS 'New assignee UUID';
COMMENT ON COLUMN bluewave_core.support_assignments.assigned_by IS 'Actor platform user UUID';
COMMENT ON COLUMN bluewave_core.support_assignments.note IS 'Optional handoff note';
COMMENT ON COLUMN bluewave_core.support_assignments.created_at IS 'Assignment timestamp';

ALTER TABLE bluewave_core.support_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE bluewave_core.support_assignments FORCE ROW LEVEL SECURITY;
