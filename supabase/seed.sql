-- supabase/seed.sql
-- Strictly idempotent foundation seed for BlueWave Tech Control Plane (bluewave_core).

-- =============================================================================
-- 1. CURRENCIES & EXCHANGE RATES
-- =============================================================================
INSERT INTO bluewave_core.currencies (code, name, symbol, decimal_places, is_active)
VALUES
  ('USD', 'US Dollar', '$', 2, true),
  ('SAR', 'Saudi Riyal', 'SAR', 2, true),
  ('AED', 'UAE Dirham', 'AED', 2, true),
  ('EUR', 'Euro', '€', 2, true),
  ('GBP', 'British Pound', '£', 2, true),
  ('EGP', 'Egyptian Pound', 'EGP', 2, true),
  ('KWD', 'Kuwaiti Dinar', 'KWD', 3, true),
  ('JPY', 'Japanese Yen', '¥', 0, true)
ON CONFLICT (code) DO UPDATE SET
  name = EXCLUDED.name,
  symbol = EXCLUDED.symbol,
  decimal_places = EXCLUDED.decimal_places,
  is_active = EXCLUDED.is_active;

INSERT INTO bluewave_core.currency_rates (base_currency_code, target_currency_code, rate, effective_from, effective_to)
VALUES
  ('USD', 'SAR', 3.75000000, '2026-01-01T00:00:00Z', NULL),
  ('USD', 'AED', 3.67250000, '2026-01-01T00:00:00Z', NULL),
  ('USD', 'EUR', 0.92000000, '2026-01-01T00:00:00Z', NULL),
  ('USD', 'GBP', 0.79000000, '2026-01-01T00:00:00Z', NULL),
  ('USD', 'EGP', 49.50000000, '2026-01-01T00:00:00Z', NULL),
  ('USD', 'KWD', 0.30700000, '2026-01-01T00:00:00Z', NULL),
  ('USD', 'JPY', 152.00000000, '2026-01-01T00:00:00Z', NULL)
ON CONFLICT (base_currency_code, target_currency_code, effective_from) DO UPDATE SET
  rate = EXCLUDED.rate,
  effective_to = EXCLUDED.effective_to;

-- =============================================================================
-- 2. COUNTRIES
-- =============================================================================
INSERT INTO bluewave_core.countries (iso2, iso3, name, phone_code, default_currency_code, is_active)
VALUES
  ('US', 'USA', 'United States', '+1', 'USD', true),
  ('SA', 'SAU', 'Saudi Arabia', '+966', 'SAR', true),
  ('AE', 'ARE', 'United Arab Emirates', '+971', 'AED', true),
  ('EG', 'EGY', 'Egypt', '+20', 'EGP', true),
  ('GB', 'GBR', 'United Kingdom', '+44', 'GBP', true),
  ('DE', 'DEU', 'Germany', '+49', 'EUR', true),
  ('KW', 'KWT', 'Kuwait', '+965', 'KWD', true),
  ('JP', 'JPN', 'Japan', '+81', 'JPY', true),
  ('CA', 'CAN', 'Canada', '+1', 'USD', true),
  ('FR', 'FRA', 'France', '+33', 'EUR', true),
  ('QA', 'QAT', 'Qatar', '+974', 'USD', true),
  ('BH', 'BHR', 'Bahrain', '+973', 'USD', true),
  ('OM', 'OMN', 'Oman', '+968', 'USD', true),
  ('JO', 'JOR', 'Jordan', '+962', 'USD', true)
ON CONFLICT (iso2) DO UPDATE SET
  iso3 = EXCLUDED.iso3,
  name = EXCLUDED.name,
  phone_code = EXCLUDED.phone_code,
  default_currency_code = EXCLUDED.default_currency_code,
  is_active = EXCLUDED.is_active;

-- =============================================================================
-- 3. PLATFORM MODULES (17 MODULES)
-- =============================================================================
INSERT INTO bluewave_core.platform_modules (code, name, display_order)
VALUES
  ('dashboard', 'Executive Dashboard', 10),
  ('registrations', 'Workspace Registrations', 20),
  ('tenants', 'Tenants', 30),
  ('products', 'Products', 40),
  ('plans', 'Plans & Add-ons', 50),
  ('features', 'Features Catalog', 60),
  ('subscriptions', 'Subscriptions', 70),
  ('invoices', 'Invoices & Credit Notes', 80),
  ('payments', 'Payments & Refunds', 90),
  ('usage', 'Shipping & Usage Metering', 100),
  ('support', 'Support Tickets', 110),
  ('inquiries', 'Public Inquiries', 120),
  ('notifications', 'Notifications', 130),
  ('rbac', 'RBAC & Staff', 140),
  ('settings', 'Platform Settings', 150),
  ('audit', 'Audit Logs', 160),
  ('reports', 'Analytics & Reports', 170)
ON CONFLICT (code) DO UPDATE SET
  name = EXCLUDED.name,
  display_order = EXCLUDED.display_order;

-- =============================================================================
-- 4. PLATFORM SCREENS (33 ADMIN SCREENS)
-- =============================================================================
WITH mod AS (
  SELECT id, code FROM bluewave_core.platform_modules
)
INSERT INTO bluewave_core.platform_screens (
  module_id, code, route_path, title, required_permission_code, display_order, is_sidebar_visible
)
SELECT
  mod.id,
  s.code,
  s.route_path,
  s.title,
  s.required_permission_code,
  s.display_order,
  s.is_sidebar_visible
FROM (
  VALUES
    ('dashboard', 'adm_dashboard', '/admin/dashboard', 'Dashboard', 'dashboard.view', 10, true),
    ('tenants', 'adm_tenants_list', '/admin/tenants', 'Tenants', 'tenants.view', 20, true),
    ('tenants', 'adm_tenant_detail', '/admin/tenants/$tenantId', 'Tenant Detail', 'tenants.view', 21, false),
    ('tenants', 'adm_tenant_subscription', '/admin/tenants/$tenantId/subscription', 'Tenant Subscription', 'subscriptions.view', 22, false),
    ('tenants', 'adm_tenant_usage', '/admin/tenants/$tenantId/usage', 'Tenant Usage', 'usage.view', 23, false),
    ('tenants', 'adm_tenant_billing', '/admin/tenants/$tenantId/billing', 'Tenant Billing', 'invoices.view', 24, false),
    ('registrations', 'adm_registrations_list', '/admin/registrations', 'Registrations', 'registrations.view', 30, true),
    ('registrations', 'adm_registration_detail', '/admin/registrations/$requestId', 'Registration Detail', 'registrations.view', 31, false),
    ('products', 'adm_products_list', '/admin/products', 'Products', 'products.view', 40, true),
    ('products', 'adm_product_detail', '/admin/products/$productId', 'Product Detail', 'products.view', 41, false),
    ('plans', 'adm_plans_list', '/admin/plans', 'Plans', 'plans.view', 50, true),
    ('plans', 'adm_plan_detail', '/admin/plans/$planId', 'Plan Detail', 'plans.view', 51, false),
    ('features', 'adm_features', '/admin/features', 'Features', 'features.view', 60, true),
    ('plans', 'adm_addons', '/admin/addons', 'Add-ons', 'plans.view', 65, true),
    ('subscriptions', 'adm_subscriptions_list', '/admin/subscriptions', 'Subscriptions', 'subscriptions.view', 70, true),
    ('subscriptions', 'adm_subscription_detail', '/admin/subscriptions/$subscriptionId', 'Subscription Detail', 'subscriptions.view', 71, false),
    ('invoices', 'adm_invoices_list', '/admin/invoices', 'Invoices', 'invoices.view', 80, true),
    ('invoices', 'adm_invoice_detail', '/admin/invoices/$invoiceId', 'Invoice Detail', 'invoices.view', 81, false),
    ('payments', 'adm_payments_list', '/admin/payments', 'Payments', 'payments.view', 90, true),
    ('payments', 'adm_payment_detail', '/admin/payments/$paymentId', 'Payment Detail', 'payments.view', 91, false),
    ('usage', 'adm_usage_overview', '/admin/usage', 'Usage & Shipping', 'usage.view', 100, true),
    ('usage', 'adm_usage_pricing', '/admin/usage/pricing', 'Usage Pricing', 'usage.manage', 101, true),
    ('usage', 'adm_usage_transactions', '/admin/usage/transactions', 'Usage Ledger', 'usage.view', 102, true),
    ('support', 'adm_support_list', '/admin/support', 'Support Tickets', 'support.view', 110, true),
    ('support', 'adm_support_detail', '/admin/support/$ticketId', 'Ticket Detail', 'support.view', 111, false),
    ('inquiries', 'adm_inquiries', '/admin/inquiries', 'Public Inquiries', 'inquiries.view', 120, true),
    ('notifications', 'adm_notifications', '/admin/notifications', 'Notifications', 'notifications.view', 130, true),
    ('rbac', 'adm_platform_users', '/admin/platform-users', 'Platform Staff', 'platform_users.view', 140, true),
    ('rbac', 'adm_roles', '/admin/roles', 'Roles & Matrix', 'roles.view', 141, true),
    ('rbac', 'adm_permissions', '/admin/permissions', 'Permissions & Overrides', 'permissions.view', 142, true),
    ('settings', 'adm_settings', '/admin/settings', 'Settings', 'settings.view', 150, true),
    ('audit', 'adm_audit_logs', '/admin/audit-logs', 'Audit Logs', 'audit.view', 160, true),
    ('reports', 'adm_reports', '/admin/reports', 'Reports', 'reports.view', 170, true)
) AS s(module_code, code, route_path, title, required_permission_code, display_order, is_sidebar_visible)
JOIN mod ON mod.code = s.module_code
ON CONFLICT (code) DO UPDATE SET
  module_id = EXCLUDED.module_id,
  route_path = EXCLUDED.route_path,
  title = EXCLUDED.title,
  required_permission_code = EXCLUDED.required_permission_code,
  display_order = EXCLUDED.display_order,
  is_sidebar_visible = EXCLUDED.is_sidebar_visible;

-- =============================================================================
-- 5. PLATFORM ROLES (6 ROLES)
-- =============================================================================
INSERT INTO bluewave_core.platform_roles (code, name, description, is_system, is_active)
VALUES
  ('sys_admin', 'System Administrator', 'Full control-plane authority including registration approval/rejection, RBAC, settings, and audit logs.', true, true),
  ('app_owner', 'Application Owner', 'Commercial and product leadership across catalog, plans, tenants, billing, and registration approvals without audit/RBAC mutation.', true, true),
  ('billing_manager', 'Billing Manager', 'Manages subscriptions, finalized invoices, credit notes, payments, refunds, and metered usage billing.', true, true),
  ('support_agent', 'Support Agent', 'Handles tenant support tickets, SLA responses, internal notes, and public inquiry triage.', true, true),
  ('sales_manager', 'Sales Manager', 'Reviews prospects, public inquiries, trials, plans, and sales reporting.', true, true),
  ('auditor', 'Auditor', 'Read-only compliance visibility across tenants, billing, RBAC configuration, settings, and immutable audit logs.', true, true)
ON CONFLICT (code) DO UPDATE SET
  name = EXCLUDED.name,
  description = EXCLUDED.description,
  is_system = EXCLUDED.is_system,
  is_active = EXCLUDED.is_active;

-- =============================================================================
-- 6. PLATFORM PERMISSIONS CATALOG (<module>.<action>)
-- =============================================================================
WITH mod AS (
  SELECT id, code FROM bluewave_core.platform_modules
)
INSERT INTO bluewave_core.platform_permissions (module_id, code, action, description)
SELECT
  mod.id,
  p.code,
  p.action,
  p.description
FROM (
  VALUES
    ('dashboard', 'dashboard.view', 'view', 'View executive KPI dashboard'),
    ('tenants', 'tenants.view', 'view', 'View tenant directory and details'),
    ('tenants', 'tenants.create', 'create', 'Create tenants directly'),
    ('tenants', 'tenants.update', 'update', 'Update tenant profile, activities, and public reference visibility'),
    ('tenants', 'tenants.suspend', 'suspend', 'Suspend, reactivate, or transition tenant status'),
    ('tenants', 'tenants.export', 'export', 'Request and download tenant data exports'),
    ('tenants', 'tenants.delete', 'delete', 'Request or execute tenant deletion'),
    ('registrations', 'registrations.view', 'view', 'View tenant registration requests'),
    ('registrations', 'registrations.approve', 'approve', 'Approve workspace registration requests (sys_admin or app_owner)'),
    ('registrations', 'registrations.reject', 'reject', 'Reject workspace registration requests with reason (sys_admin or app_owner)'),
    ('products', 'products.view', 'view', 'View product catalog and versions'),
    ('products', 'products.create', 'create', 'Create products and modules'),
    ('products', 'products.update', 'update', 'Update products, modules, media, and status'),
    ('plans', 'plans.view', 'view', 'View plans, versions, and add-ons'),
    ('plans', 'plans.create', 'create', 'Create subscription plans'),
    ('plans', 'plans.update', 'update', 'Create plan versions and manage add-ons'),
    ('features', 'features.view', 'view', 'View dynamic feature catalog'),
    ('features', 'features.manage', 'manage', 'Create and update feature definitions'),
    ('features', 'features.enable', 'enable', 'Enable features for tenants'),
    ('features', 'features.disable', 'disable', 'Disable features for tenants'),
    ('features', 'features.override', 'override', 'Grant or revoke time-bounded tenant entitlement overrides'),
    ('subscriptions', 'subscriptions.view', 'view', 'View tenant subscriptions and schedules'),
    ('subscriptions', 'subscriptions.manage', 'manage', 'Create, upgrade, downgrade, pause, resume, or cancel subscriptions'),
    ('invoices', 'invoices.view', 'view', 'View invoices, credit notes, and billing PDFs'),
    ('invoices', 'invoices.manage', 'manage', 'Manage invoice drafts and adjustments'),
    ('invoices', 'invoices.create', 'create', 'Create draft invoices'),
    ('invoices', 'invoices.finalize', 'finalize', 'Finalize draft invoices into immutable open invoices'),
    ('invoices', 'invoices.void', 'void', 'Void eligible open invoices'),
    ('invoices', 'credit_notes.issue', 'issue_credit_note', 'Issue credit notes against finalized invoices'),
    ('payments', 'payments.view', 'view', 'View payments ledger and webhook logs'),
    ('payments', 'payments.record', 'record', 'Record manual payments'),
    ('payments', 'payments.reconcile', 'reconcile', 'Allocate payments to invoices and reconcile webhooks'),
    ('payments', 'payments.refund', 'refund', 'Issue full or partial payment refunds'),
    ('usage', 'usage.view', 'view', 'View shipping and usage metering balances and logs'),
    ('usage', 'usage.manage', 'manage', 'Manage usage pricing rules and prepaid packages'),
    ('usage', 'usage.adjust', 'adjust', 'Record manual usage balance adjustments'),
    ('support', 'support.view', 'view', 'View support ticket queue and public messages'),
    ('support', 'support.manage', 'manage', 'Create, assign, reply, and transition support tickets'),
    ('support', 'support.internal_notes', 'internal_notes', 'View and post internal-only staff notes on tickets'),
    ('inquiries', 'inquiries.view', 'view', 'View public contact and sales inquiries'),
    ('inquiries', 'inquiries.manage', 'manage', 'Triage, assign, and update inquiry statuses'),
    ('notifications', 'notifications.view', 'view', 'View in-app notifications and delivery logs'),
    ('notifications', 'notifications.manage', 'manage', 'Manage notification templates and preferences'),
    ('rbac', 'platform_users.view', 'view_users', 'View internal platform staff directory'),
    ('rbac', 'platform_users.manage', 'manage_users', 'Invite, update, and assign roles to internal staff'),
    ('rbac', 'roles.view', 'view_roles', 'View RBAC roles and role-permission matrix'),
    ('rbac', 'roles.manage', 'manage_roles', 'Modify role definitions and permission grants'),
    ('rbac', 'permissions.view', 'view_permissions', 'View permissions catalog and user overrides'),
    ('rbac', 'permissions.override', 'override_permissions', 'Grant or revoke per-user permission overrides'),
    ('settings', 'settings.view', 'view', 'View platform settings and public site settings'),
    ('settings', 'settings.update', 'update', 'Update platform settings and public site configuration'),
    ('audit', 'audit.view', 'view', 'View immutable platform audit logs'),
    ('reports', 'reports.view', 'view', 'View revenue, MRR/ARR, churn, and usage analytics reports')
) AS p(module_code, code, action, description)
JOIN mod ON mod.code = p.module_code
ON CONFLICT (code) DO UPDATE SET
  module_id = EXCLUDED.module_id,
  action = EXCLUDED.action,
  description = EXCLUDED.description;

-- =============================================================================
-- 7. ROLE-TO-PERMISSION MATRIX (registrations.approve/reject for sys_admin & app_owner)
-- =============================================================================
-- Defensive cleanup ensuring registrations.approve/reject never belong to non-approver system roles
DELETE FROM bluewave_core.platform_role_permissions prp
USING bluewave_core.platform_roles r, bluewave_core.platform_permissions p
WHERE prp.role_id = r.id
  AND prp.permission_id = p.id
  AND r.code NOT IN ('sys_admin', 'app_owner')
  AND p.code IN ('registrations.approve', 'registrations.reject');

-- sys_admin gets ALL permissions
INSERT INTO bluewave_core.platform_role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM bluewave_core.platform_roles r
CROSS JOIN bluewave_core.platform_permissions p
WHERE r.code = 'sys_admin'
ON CONFLICT (role_id, permission_id) DO NOTHING;

-- Granular matrix for remaining 5 roles
WITH mapping(role_code, perm_code) AS (
  VALUES
    -- app_owner (explicitly NO tenants.create/export/delete, payments.refund, platform_users.manage, roles.manage, permissions.override, settings.update, audit.view)
    ('app_owner', 'dashboard.view'),
    ('app_owner', 'tenants.view'),
    ('app_owner', 'tenants.update'),
    ('app_owner', 'tenants.suspend'),
    ('app_owner', 'registrations.view'),
    ('app_owner', 'registrations.approve'),
    ('app_owner', 'registrations.reject'),
    ('app_owner', 'products.view'),
    ('app_owner', 'products.create'),
    ('app_owner', 'products.update'),
    ('app_owner', 'plans.view'),
    ('app_owner', 'plans.create'),
    ('app_owner', 'plans.update'),
    ('app_owner', 'features.view'),
    ('app_owner', 'features.manage'),
    ('app_owner', 'features.enable'),
    ('app_owner', 'features.disable'),
    ('app_owner', 'features.override'),
    ('app_owner', 'subscriptions.view'),
    ('app_owner', 'subscriptions.manage'),
    ('app_owner', 'invoices.view'),
    ('app_owner', 'invoices.manage'),
    ('app_owner', 'invoices.create'),
    ('app_owner', 'invoices.finalize'),
    ('app_owner', 'invoices.void'),
    ('app_owner', 'credit_notes.issue'),
    ('app_owner', 'payments.view'),
    ('app_owner', 'payments.record'),
    ('app_owner', 'payments.reconcile'),
    ('app_owner', 'usage.view'),
    ('app_owner', 'usage.manage'),
    ('app_owner', 'usage.adjust'),
    ('app_owner', 'support.view'),
    ('app_owner', 'support.manage'),
    ('app_owner', 'support.internal_notes'),
    ('app_owner', 'inquiries.view'),
    ('app_owner', 'inquiries.manage'),
    ('app_owner', 'notifications.view'),
    ('app_owner', 'notifications.manage'),
    ('app_owner', 'platform_users.view'),
    ('app_owner', 'roles.view'),
    ('app_owner', 'permissions.view'),
    ('app_owner', 'settings.view'),
    ('app_owner', 'reports.view'),

    -- billing_manager
    ('billing_manager', 'dashboard.view'),
    ('billing_manager', 'tenants.view'),
    ('billing_manager', 'products.view'),
    ('billing_manager', 'plans.view'),
    ('billing_manager', 'subscriptions.view'),
    ('billing_manager', 'subscriptions.manage'),
    ('billing_manager', 'invoices.view'),
    ('billing_manager', 'invoices.manage'),
    ('billing_manager', 'invoices.create'),
    ('billing_manager', 'invoices.finalize'),
    ('billing_manager', 'invoices.void'),
    ('billing_manager', 'credit_notes.issue'),
    ('billing_manager', 'payments.view'),
    ('billing_manager', 'payments.record'),
    ('billing_manager', 'payments.reconcile'),
    ('billing_manager', 'payments.refund'),
    ('billing_manager', 'usage.view'),
    ('billing_manager', 'usage.manage'),
    ('billing_manager', 'usage.adjust'),
    ('billing_manager', 'notifications.view'),
    ('billing_manager', 'notifications.manage'),
    ('billing_manager', 'reports.view'),

    -- support_agent
    ('support_agent', 'dashboard.view'),
    ('support_agent', 'tenants.view'),
    ('support_agent', 'products.view'),
    ('support_agent', 'subscriptions.view'),
    ('support_agent', 'usage.view'),
    ('support_agent', 'support.view'),
    ('support_agent', 'support.manage'),
    ('support_agent', 'support.internal_notes'),
    ('support_agent', 'inquiries.view'),
    ('support_agent', 'inquiries.manage'),
    ('support_agent', 'notifications.view'),
    ('support_agent', 'notifications.manage'),

    -- sales_manager
    ('sales_manager', 'dashboard.view'),
    ('sales_manager', 'tenants.view'),
    ('sales_manager', 'registrations.view'),
    ('sales_manager', 'products.view'),
    ('sales_manager', 'plans.view'),
    ('sales_manager', 'features.view'),
    ('sales_manager', 'subscriptions.view'),
    ('sales_manager', 'subscriptions.manage'),
    ('sales_manager', 'usage.view'),
    ('sales_manager', 'inquiries.view'),
    ('sales_manager', 'inquiries.manage'),
    ('sales_manager', 'notifications.view'),
    ('sales_manager', 'notifications.manage'),
    ('sales_manager', 'reports.view'),

    -- auditor
    ('auditor', 'dashboard.view'),
    ('auditor', 'tenants.view'),
    ('auditor', 'tenants.export'),
    ('auditor', 'registrations.view'),
    ('auditor', 'products.view'),
    ('auditor', 'plans.view'),
    ('auditor', 'features.view'),
    ('auditor', 'subscriptions.view'),
    ('auditor', 'invoices.view'),
    ('auditor', 'payments.view'),
    ('auditor', 'usage.view'),
    ('auditor', 'support.view'),
    ('auditor', 'inquiries.view'),
    ('auditor', 'notifications.view'),
    ('auditor', 'platform_users.view'),
    ('auditor', 'roles.view'),
    ('auditor', 'permissions.view'),
    ('auditor', 'settings.view'),
    ('auditor', 'audit.view'),
    ('auditor', 'reports.view')
)
INSERT INTO bluewave_core.platform_role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM mapping m
JOIN bluewave_core.platform_roles r ON r.code = m.role_code
JOIN bluewave_core.platform_permissions p ON p.code = m.perm_code
ON CONFLICT (role_id, permission_id) DO NOTHING;

-- =============================================================================
-- 8. PLATFORM SETTINGS & PUBLIC SITE SETTINGS
-- =============================================================================
INSERT INTO bluewave_core.platform_settings (
  setting_key,
  platform_name,
  default_currency_code,
  default_timezone,
  default_locale,
  supported_locales,
  default_trial_days,
  grace_period_days,
  payment_retry_max_attempts,
  payment_retry_interval_hours,
  cancellation_policy,
  default_invoice_due_days,
  invoice_number_prefix,
  support_email,
  email_from_name,
  email_from_address,
  usage_overage_policy
)
VALUES (
  'default',
  'BlueWave Tech',
  'USD',
  'UTC',
  'en',
  ARRAY['en', 'ar']::text[],
  14,
  7,
  3,
  24,
  'end_of_period',
  14,
  'BW-INV-',
  'support@bluewavetech.io',
  'BlueWave Tech',
  'noreply@bluewavetech.io',
  'bill_overage'
)
ON CONFLICT (setting_key) DO NOTHING;

INSERT INTO bluewave_core.public_site_settings (
  setting_key,
  brand_name,
  show_public_customers,
  translations
)
VALUES (
  'default',
  'BlueWave Tech',
  true,
  jsonb_build_object(
    'ar', jsonb_build_object(
      'brand_name', 'BlueWave Tech',
      'hero_badge', 'تشغيل متكامل للمؤسسات وشحن مدمج',
      'hero_title', 'شغّل كل فروعك، مخازنك، عياداتك، وأسطول التوصيل من مكان واحد.',
      'hero_subtitle', 'BlueWave Tech بتجمعلك إدارة المخزون والكاشير POS والـ ERP والشحن والتوصيل المدمج مع حساب لحظي للاستهلاك وفوترة أوتوماتيك على قد حجم شغلك.',
      'hero_primary_cta_label', 'اطلب مساحتك دلوقتي',
      'hero_secondary_cta_label', 'استكشف المنتجات',
      'shipping_highlight', jsonb_build_object(
        'title', 'محرك الشحن والتوصيل المدمج',
        'subtitle', 'توزيع أوردرات، ربط مع شركات الشحن، تتبع لايف، ومحاسبة شحنات واضحة مدمجة جوا نظامك.',
        'highlights', jsonb_build_array(
          'توزيع أوتوماتيك للمناديب وتوجيه خطوط السير',
          'متابعة لحظية لطلبات التتبع وحالة التوصيل',
          'رصيد شحنات مشمول في باقتك + حساب شفاف لأي زيادة'
        )
      ),
      'about_title', 'مبنية مخصوص لأصحاب البيزنس متعدد الفروع.',
      'about_summary', 'BlueWave Tech بتشغّل شركات التجزئة والمطاعم والعيادات والأندية والعقارات واللوجستيات في المنطقة ببرامج SaaS مرنة ومترابطة.',
      'seo_title', 'BlueWave Tech | منصة SaaS متكاملة للمخزون والبيع والشحن المدمج',
      'seo_description', 'منصة متكاملة لإدارة المخزون ونقاط البيع POS والـ ERP والعيادات والجيم والعقارات مع نظام شحن وتوصيل مدمج.'
    )
  )
)
ON CONFLICT (setting_key) DO NOTHING;

-- =============================================================================
-- 9. BACKGROUND JOBS DEFINITIONS (11 AUTOMATED JOBS)
-- =============================================================================
INSERT INTO bluewave_core.background_jobs (
  job_key, name, description, cron_expression, queue_name, is_enabled, max_retries
)
VALUES
  ('trial_expiration', 'Trial Expiration Sweep', 'Transitions expired trialing subscriptions into active or expired states.', '*/15 * * * *', 'bluewave_jobs', true, 3),
  ('subscription_renewals', 'Subscription Renewals', 'Renews active subscriptions reaching period end and executes scheduled changes.', '0 * * * *', 'bluewave_jobs', true, 3),
  ('invoice_generation', 'Recurring Invoice Generation', 'Generates draft/open invoices for renewals, schedules, and overages.', '5 * * * *', 'bluewave_jobs', true, 3),
  ('payment_retries', 'Payment Retries & Dunning', 'Retries failed automatic payments per platform retry intervals.', '30 */4 * * *', 'bluewave_jobs', true, 5),
  ('grace_period_expiration', 'Grace Period Expiration', 'Moves past_due subscriptions beyond grace_period_days into unpaid/suspended.', '15 * * * *', 'bluewave_jobs', true, 3),
  ('tenant_suspension', 'Tenant Suspension Sync', 'Suspends tenants whose primary subscription expired past grace policy.', '20 * * * *', 'bluewave_jobs', true, 3),
  ('usage_aggregation', 'Usage & Shipping Aggregation', 'Aggregates metered usage events into period summaries and overages.', '10 * * * *', 'bluewave_jobs', true, 3),
  ('usage_alerts', 'Usage Threshold Alerts', 'Dispatches 80% and 100% consumption threshold alerts.', '*/10 * * * *', 'bluewave_jobs', true, 3),
  ('email_notification_delivery', 'Email Notification Dispatcher', 'Processes queued outbound email notifications and logs delivery status.', '*/2 * * * *', 'bluewave_notifications', true, 5),
  ('registration_notifications', 'Registration Alert Sweep', 'Ensures sys_admin recipients are notified of pending workspace requests.', '*/5 * * * *', 'bluewave_notifications', true, 3),
  ('support_sla_monitoring', 'Support SLA Breach Monitor', 'Flags tickets exceeding first-response or resolution SLA deadlines.', '*/5 * * * *', 'bluewave_jobs', true, 3)
ON CONFLICT (job_key) DO UPDATE SET
  name = EXCLUDED.name,
  description = EXCLUDED.description,
  cron_expression = EXCLUDED.cron_expression,
  queue_name = EXCLUDED.queue_name,
  is_enabled = EXCLUDED.is_enabled,
  max_retries = EXCLUDED.max_retries;

-- =============================================================================
-- 10. BUSINESS ACTIVITIES
-- =============================================================================
INSERT INTO bluewave_core.business_activities (code, name, description, display_order, is_active)
VALUES
  ('retail_wholesale', 'Retail & Wholesale', 'Multi-branch retail stores, supermarkets, and wholesale distributors.', 10, true),
  ('restaurants_cafes', 'Restaurants & Cafes', 'Quick-service dining, cafes, and cloud kitchens.', 20, true),
  ('healthcare_clinics', 'Healthcare & Clinics', 'Outpatient clinics, dental centers, and diagnostic labs.', 30, true),
  ('fitness_wellness', 'Fitness & Wellness', 'Gyms, health clubs, and member training studios.', 40, true),
  ('real_estate_property', 'Real Estate & Property', 'Commercial leasing, residential portfolios, and brokerage agencies.', 50, true),
  ('logistics_delivery', 'Logistics & Last-Mile Delivery', 'Fleet operators, fulfillment hubs, and courier dispatch teams.', 60, true),
  ('manufacturing_distribution', 'Manufacturing & Distribution', 'Light assembly, batch tracking, and regional distribution.', 70, true),
  ('ecommerce_omnichannel', 'E-Commerce & Omnichannel', 'Direct-to-consumer storefronts synchronized with physical inventory.', 80, true)
ON CONFLICT (code) DO UPDATE SET
  name = EXCLUDED.name,
  description = EXCLUDED.description,
  display_order = EXCLUDED.display_order,
  is_active = EXCLUDED.is_active;

-- =============================================================================
-- 11. PRODUCT CATEGORIES & 8 INITIAL PRODUCTS
-- =============================================================================
INSERT INTO bluewave_core.product_categories (code, name, slug, display_order)
VALUES
  ('core-operations', 'Core Operations', 'core-operations', 10),
  ('logistics-shipping', 'Shipping & Logistics', 'logistics-shipping', 20),
  ('vertical-solutions', 'Industry Verticals', 'vertical-solutions', 30)
ON CONFLICT (code) DO UPDATE SET
  name = EXCLUDED.name,
  slug = EXCLUDED.slug,
  display_order = EXCLUDED.display_order;

WITH cats AS (
  SELECT id, code FROM bluewave_core.product_categories
)
INSERT INTO bluewave_core.products (
  category_id, code, name, slug, short_description, detailed_description,
  product_type, status, is_public_visible, is_featured, display_order, docs_url
)
SELECT
  cats.id,
  p.code,
  p.name,
  p.slug,
  p.short_description,
  p.detailed_description,
  p.product_type,
  p.status,
  p.is_public_visible,
  p.is_featured,
  p.display_order,
  p.docs_url
FROM (
  VALUES
    (
      'core-operations',
      'inventory',
      'Inventory Management',
      'inventory',
      'Real-time multi-warehouse stock control, batch/serial tracking, and automated replenishment.',
      'Manage unlimited warehouses, bin locations, barcode receiving, stock transfers, cycle counts, and supplier purchase orders with instant valuation visibility.',
      'core_app',
      'published',
      true,
      true,
      10,
      'https://docs.bluewavetech.io/inventory'
    ),
    (
      'core-operations',
      'pos',
      'Point of Sale (POS)',
      'pos',
      'High-speed omnichannel checkout with offline resilience, shifts, and instant stock sync.',
      'Equip retail counters and pop-up branches with keyboard-first cashier terminals, split payments, tax-compliant receipts, returns, and real-time inventory deduction.',
      'core_app',
      'published',
      true,
      true,
      20,
      'https://docs.bluewavetech.io/pos'
    ),
    (
      'core-operations',
      'erp',
      'Enterprise ERP',
      'erp',
      'Unified procurement, general ledger accounting, multi-branch approvals, and financial reporting.',
      'Connect purchasing, payables, receivables, cost centers, and executive P&L reporting across every subsidiary in one governed multi-currency system.',
      'integrated_suite',
      'published',
      true,
      true,
      30,
      'https://docs.bluewavetech.io/erp'
    ),
    (
      'logistics-shipping',
      'shipping_delivery',
      'Built-In Shipping & Delivery',
      'shipping-delivery',
      'Native dispatch orchestration, driver routing, live tracking, and metered shipment billing.',
      'Embed last-mile delivery and multi-carrier shipping directly inside your orders and inventory workflows. Generate labels, dispatch company fleets, expose live tracking portals, and track included + overage shipments transparently.',
      'shipping_platform',
      'published',
      true,
      true,
      40,
      'https://docs.bluewavetech.io/shipping-delivery'
    ),
    (
      'vertical-solutions',
      'clinic',
      'Clinic Management',
      'clinic',
      'Patient scheduling, EMR workflows, pharmacy stock linkage, and clinic billing.',
      'Streamline multi-practitioner appointment calendars, patient intake records, treatment plans, lab orders, and insurance-ready invoicing.',
      'core_app',
      'published',
      true,
      false,
      50,
      'https://docs.bluewavetech.io/clinic'
    ),
    (
      'vertical-solutions',
      'gym',
      'Gym & Fitness Management',
      'gym',
      'Membership plans, access control check-ins, trainer schedules, and recurring renewals.',
      'Automate recurring member subscriptions, class capacity bookings, trainer commissions, and front-desk retail POS inside one fitness workspace.',
      'core_app',
      'published',
      true,
      false,
      60,
      'https://docs.bluewavetech.io/gym'
    ),
    (
      'vertical-solutions',
      'property',
      'Property Management',
      'property',
      'Lease lifecycle, maintenance work orders, utility metering, and automated rent invoicing.',
      'Centralize multi-building units, tenant contracts, scheduled maintenance SLAs, and automated rent billing with full ledger reconciliation.',
      'core_app',
      'coming_soon',
      true,
      false,
      70,
      NULL
    ),
    (
      'vertical-solutions',
      'real_estate',
      'Real Estate Management',
      'real-estate',
      'Listing pipelines, commission splits, reservation deposits, and developer installment plans.',
      'Manage brokerage sales pipelines, unit reservations, installment schedules, and agent commission payouts from lead to handover.',
      'core_app',
      'coming_soon',
      true,
      false,
      80,
      NULL
    )
) AS p(category_code, code, name, slug, short_description, detailed_description, product_type, status, is_public_visible, is_featured, display_order, docs_url)
JOIN cats ON cats.code = p.category_code
ON CONFLICT (code) DO UPDATE SET
  category_id = EXCLUDED.category_id,
  name = EXCLUDED.name,
  slug = EXCLUDED.slug,
  short_description = EXCLUDED.short_description,
  detailed_description = EXCLUDED.detailed_description,
  product_type = EXCLUDED.product_type,
  status = EXCLUDED.status,
  is_public_visible = EXCLUDED.is_public_visible,
  is_featured = EXCLUDED.is_featured,
  display_order = EXCLUDED.display_order,
  docs_url = EXCLUDED.docs_url;

-- Product modules
WITH prods AS (
  SELECT id, code FROM bluewave_core.products
)
INSERT INTO bluewave_core.product_modules (product_id, code, name, description, is_core, display_order)
SELECT
  prods.id,
  m.code,
  m.name,
  m.description,
  m.is_core,
  m.display_order
FROM (
  VALUES
    ('inventory', 'stock_ledger', 'Multi-Warehouse Stock Ledger', 'Real-time quantities, transfers, and bin tracking across branches.', true, 10),
    ('inventory', 'procurement_po', 'Purchase Orders & Receiving', 'Vendor RFQs, partial receiving, and landed cost allocation.', true, 20),
    ('inventory', 'batch_serial', 'Batch & Expiry Control', 'Lot traceability, FIFO/FEFO picking, and expiry alerts.', false, 30),
    ('pos', 'cashier_terminal', 'Offline-Ready POS Terminal', 'Fast barcode checkout, holds, discounts, and shift Z-reports.', true, 10),
    ('pos', 'omnibranch_sync', 'Branch Price & Tax Sync', 'Centralized price lists and tax rules pushed to all registers.', true, 20),
    ('erp', 'general_ledger', 'General Ledger & Chart of Accounts', 'Automated journal entries from sales, stock, and payouts.', true, 10),
    ('erp', 'ap_ar', 'Payables & Receivables', 'Vendor bills, aging reports, and multi-currency reconciliation.', true, 20),
    ('shipping_delivery', 'dispatch_console', 'Fleet & Carrier Dispatch', 'Auto-assign orders to internal drivers or external courier APIs.', true, 10),
    ('shipping_delivery', 'live_tracking', 'Real-Time Tracking Portal', 'Branded shipment tracking links and milestone webhooks.', true, 20),
    ('shipping_delivery', 'usage_metering_link', 'Metered Shipment Allowances', 'Included monthly shipments plus transparent overage tracking.', true, 30),
    ('clinic', 'patient_emr', 'Patient Scheduling & EMR', 'Doctor calendars, visit notes, and prescription templates.', true, 10),
    ('gym', 'member_billing', 'Memberships & Check-Ins', 'QR access check-ins and recurring membership renewals.', true, 10),
    ('property', 'lease_ledger', 'Leases & Rent Schedules', 'Unit occupancy, contract renewals, and automated rent invoices.', true, 10),
    ('real_estate', 'installment_plans', 'Installments & Commissions', 'Booking deposits, milestone schedules, and broker payouts.', true, 10)
) AS m(product_code, code, name, description, is_core, display_order)
JOIN prods ON prods.code = m.product_code
ON CONFLICT (product_id, code) DO UPDATE SET
  name = EXCLUDED.name,
  description = EXCLUDED.description,
  is_core = EXCLUDED.is_core,
  display_order = EXCLUDED.display_order;

-- Product features (deterministic UUIDs for 100% idempotency)
WITH prods AS (
  SELECT id, code FROM bluewave_core.products
)
INSERT INTO bluewave_core.product_features (id, product_id, title, description, icon_name, is_highlighted, display_order)
SELECT
  f.id::uuid,
  prods.id,
  f.title,
  f.description,
  f.icon_name,
  f.is_highlighted,
  f.display_order
FROM (
  VALUES
    ('10000000-0000-4000-8000-000000000101', 'inventory', 'Real-time warehouse sync', 'Instant stock updates across stores, hubs, and e-commerce channels.', 'Package', true, 10),
    ('10000000-0000-4000-8000-000000000102', 'inventory', 'Automated reorder thresholds', 'Smart low-stock alerts and draft purchase order generation.', 'Layers', true, 20),
    ('10000000-0000-4000-8000-000000000201', 'pos', 'Sub-second barcode checkout', 'Keyboard-optimized register flow with split tenders and receipts.', 'ShoppingCart', true, 10),
    ('10000000-0000-4000-8000-000000000202', 'pos', 'Offline queue resilience', 'Keep ringing up sales during network drops with automatic sync.', 'ShieldCheck', true, 20),
    ('10000000-0000-4000-8000-000000000301', 'erp', 'Multi-currency consolidation', 'Real-time FX valuation and entity-level financial statements.', 'BarChart3', true, 10),
    ('10000000-0000-4000-8000-000000000302', 'erp', 'Role-governed approvals', 'Configurable spend limits and multi-step purchasing sign-off.', 'Workflow', true, 20),
    ('10000000-0000-4000-8000-000000000401', 'shipping_delivery', 'Native order-to-dispatch pipeline', 'Convert confirmed sales orders into trackable shipments in one click.', 'Truck', true, 10),
    ('10000000-0000-4000-8000-000000000402', 'shipping_delivery', 'Live carrier & driver tracking', 'Customer-facing status updates and proof-of-delivery capture.', 'Sparkles', true, 20),
    ('10000000-0000-4000-8000-000000000403', 'shipping_delivery', 'Included allowances & prepaid packs', 'Predictable monthly shipment quotas with 80%/100% consumption alerts.', 'CheckCircle2', true, 30),
    ('10000000-0000-4000-8000-000000000501', 'clinic', 'Unified appointments & EMR', 'Doctor schedules linked directly to clinical notes and pharmacy stock.', 'Stethoscope', true, 10),
    ('10000000-0000-4000-8000-000000000601', 'gym', 'Automated member renewals', 'Recurring dues, freeze rules, and front-desk check-in telemetry.', 'Dumbbell', true, 10),
    ('10000000-0000-4000-8000-000000000701', 'property', 'Lease & work-order automation', 'Tenant portals, preventive maintenance, and scheduled rent billing.', 'Building2', true, 10),
    ('10000000-0000-4000-8000-000000000801', 'real_estate', 'Brokerage & installment tracking', 'Unit inventory, reservation holds, and commission settlement.', 'Home', true, 10)
) AS f(id, product_code, title, description, icon_name, is_highlighted, display_order)
JOIN prods ON prods.code = f.product_code
ON CONFLICT (id) DO UPDATE SET
  product_id = EXCLUDED.product_id,
  title = EXCLUDED.title,
  description = EXCLUDED.description,
  icon_name = EXCLUDED.icon_name,
  is_highlighted = EXCLUDED.is_highlighted,
  display_order = EXCLUDED.display_order;

-- Product versions
WITH prods AS (
  SELECT id, code FROM bluewave_core.products
)
INSERT INTO bluewave_core.product_versions (product_id, version_tag, release_notes, is_current, released_at)
SELECT
  prods.id,
  v.version_tag,
  v.release_notes,
  true,
  '2026-10-01T00:00:00Z'::timestamptz
FROM (
  VALUES
    ('inventory', 'v2.4.0', 'Multi-warehouse transfer wave planning and barcode cycle-count batching.'),
    ('pos', 'v2.2.0', 'Offline IndexedDB queue sync and split tender tax summaries.'),
    ('erp', 'v2.1.0', 'Multi-currency trial balance and automated procurement approval routing.'),
    ('shipping_delivery', 'v1.8.0', 'Built-in fleet routing, tracking webhooks, and prepaid shipment packs.'),
    ('clinic', 'v1.5.0', 'Integrated outpatient EMR templates and pharmacy stock deduction.'),
    ('gym', 'v1.4.0', 'QR gate check-ins and class waitlist auto-promotion.'),
    ('property', 'v0.9.0-beta', 'Early preview of lease lifecycle and maintenance work orders.'),
    ('real_estate', 'v0.8.0-beta', 'Early preview of unit inventory and milestone installment plans.')
) AS v(product_code, version_tag, release_notes)
JOIN prods ON prods.code = v.product_code
ON CONFLICT (product_id, version_tag) DO UPDATE SET
  release_notes = EXCLUDED.release_notes,
  is_current = EXCLUDED.is_current;

-- =============================================================================
-- 12. FEATURE CATEGORIES, FEATURES & BILLING INTERVALS
-- =============================================================================
INSERT INTO bluewave_core.feature_categories (code, name, display_order)
VALUES
  ('workspace_capacity', 'Workspace Capacity', 10),
  ('core_modules', 'Core Applications', 20),
  ('shipping_metering', 'Built-In Shipping & Metering', 30),
  ('platform_governance', 'Governance & Support', 40)
ON CONFLICT (code) DO UPDATE SET
  name = EXCLUDED.name,
  display_order = EXCLUDED.display_order;

INSERT INTO bluewave_core.billing_intervals (code, name, months_count, display_order)
VALUES
  ('free', 'Free', 0, 5),
  ('trial', 'Trial', 0, 8),
  ('monthly', 'Monthly', 1, 10),
  ('quarterly', 'Quarterly', 3, 20),
  ('annual', 'Annual', 12, 30),
  ('custom', 'Custom', 0, 40)
ON CONFLICT (code) DO UPDATE SET
  name = EXCLUDED.name,
  months_count = EXCLUDED.months_count,
  display_order = EXCLUDED.display_order;

WITH fc AS (SELECT id, code FROM bluewave_core.feature_categories),
     pr AS (SELECT id, code FROM bluewave_core.products)
INSERT INTO bluewave_core.features (category_id, product_id, code, name, value_type, default_unit, is_active)
SELECT
  fc.id,
  pr.id,
  ft.code,
  ft.name,
  ft.value_type,
  ft.default_unit,
  true
FROM (
  VALUES
    ('workspace_capacity', NULL, 'max_users', 'Team Seats', 'numeric_limit', 'users'),
    ('workspace_capacity', NULL, 'max_branches', 'Branches & Locations', 'numeric_limit', 'branches'),
    ('workspace_capacity', 'inventory', 'max_warehouses', 'Warehouses', 'numeric_limit', 'warehouses'),
    ('core_modules', 'inventory', 'module.inventory', 'Inventory Management Suite', 'boolean', NULL),
    ('core_modules', 'pos', 'module.pos', 'Point of Sale (POS)', 'boolean', NULL),
    ('core_modules', 'erp', 'module.erp', 'Enterprise ERP & Accounting', 'boolean', NULL),
    ('shipping_metering', 'shipping_delivery', 'shipping.builtin', 'Built-In Shipping & Delivery Engine', 'boolean', NULL),
    ('shipping_metering', 'shipping_delivery', 'shipping.monthly_shipments', 'Included Monthly Shipments', 'metered', 'shipments'),
    ('platform_governance', NULL, 'api.access', 'REST & Webhook API Access', 'boolean', NULL),
    ('platform_governance', NULL, 'custom_domain', 'Custom Workspace Domain', 'boolean', NULL),
    ('platform_governance', NULL, 'multi_currency', 'Multi-Currency Operations', 'boolean', NULL),
    ('platform_governance', NULL, 'priority_support', '24/7 Priority SLA Support', 'boolean', NULL)
) AS ft(category_code, product_code, code, name, value_type, default_unit)
JOIN fc ON fc.code = ft.category_code
LEFT JOIN pr ON pr.code = ft.product_code
ON CONFLICT (code) DO UPDATE SET
  category_id = EXCLUDED.category_id,
  product_id = EXCLUDED.product_id,
  name = EXCLUDED.name,
  value_type = EXCLUDED.value_type,
  default_unit = EXCLUDED.default_unit,
  is_active = EXCLUDED.is_active;

-- =============================================================================
-- 13. PUBLISHED PUBLIC PLANS, VERSIONS, PRICES, FEATURES, LIMITS & ADD-ONS
-- =============================================================================
INSERT INTO bluewave_core.plans (
  code, name, slug, description, pricing_model, is_public, is_featured, trial_days, status, display_order
)
VALUES
  (
    'starter',
    'Starter',
    'starter',
    'Essential Inventory, POS, and built-in shipping allowances for growing single-hub teams.',
    'fixed',
    true,
    false,
    14,
    'published',
    10
  ),
  (
    'growth',
    'Growth',
    'growth',
    'Full Inventory, POS, ERP, and scaled Built-In Shipping & Delivery for multi-branch operators.',
    'hybrid',
    true,
    true,
    14,
    'published',
    20
  ),
  (
    'enterprise',
    'Enterprise',
    'enterprise',
    'Unlimited multi-entity operations, dedicated deployment options, and high-volume shipping metering.',
    'custom_enterprise',
    true,
    false,
    14,
    'published',
    30
  )
ON CONFLICT (code) DO UPDATE SET
  name = EXCLUDED.name,
  slug = EXCLUDED.slug,
  description = EXCLUDED.description,
  pricing_model = EXCLUDED.pricing_model,
  is_public = EXCLUDED.is_public,
  is_featured = EXCLUDED.is_featured,
  trial_days = EXCLUDED.trial_days,
  status = EXCLUDED.status,
  display_order = EXCLUDED.display_order;

WITH pl AS (SELECT id, code FROM bluewave_core.plans)
INSERT INTO bluewave_core.plan_versions (
  plan_id, version_number, effective_from, apply_to_existing_subscribers, is_active
)
SELECT
  pl.id,
  1,
  '2026-01-01T00:00:00Z'::timestamptz,
  false,
  true
FROM pl
WHERE pl.code IN ('starter', 'growth', 'enterprise')
ON CONFLICT (plan_id, version_number) DO UPDATE SET
  is_active = EXCLUDED.is_active,
  effective_from = EXCLUDED.effective_from;

WITH pv AS (
  SELECT pv.id, pl.code AS plan_code
  FROM bluewave_core.plan_versions pv
  JOIN bluewave_core.plans pl ON pl.id = pv.plan_id
  WHERE pv.version_number = 1
)
INSERT INTO bluewave_core.plan_prices (plan_version_id, billing_interval_code, currency_code, unit_amount, is_active)
SELECT
  pv.id,
  pr.interval_code,
  'USD',
  pr.amount,
  true
FROM (
  VALUES
    ('starter', 'monthly', 49.0000),
    ('starter', 'quarterly', 135.0000),
    ('starter', 'annual', 470.0000),
    ('growth', 'monthly', 149.0000),
    ('growth', 'quarterly', 410.0000),
    ('growth', 'annual', 1430.0000),
    ('enterprise', 'monthly', 499.0000),
    ('enterprise', 'quarterly', 1390.0000),
    ('enterprise', 'annual', 4790.0000)
) AS pr(plan_code, interval_code, amount)
JOIN pv ON pv.plan_code = pr.plan_code
ON CONFLICT (plan_version_id, billing_interval_code, currency_code) DO UPDATE SET
  unit_amount = EXCLUDED.unit_amount,
  is_active = EXCLUDED.is_active;

WITH pv AS (
  SELECT pv.id, pl.code AS plan_code
  FROM bluewave_core.plan_versions pv
  JOIN bluewave_core.plans pl ON pl.id = pv.plan_id
  WHERE pv.version_number = 1
),
ft AS (SELECT id, code FROM bluewave_core.features)
INSERT INTO bluewave_core.plan_features (plan_version_id, feature_id, is_enabled, tier_value, display_label)
SELECT
  pv.id,
  ft.id,
  pf.is_enabled,
  pf.tier_value,
  pf.display_label
FROM (
  VALUES
    ('starter', 'module.inventory', true, 'Core', 'Included'),
    ('starter', 'module.pos', true, 'Core', 'Included'),
    ('starter', 'module.erp', false, NULL, 'Add-on / Growth+'),
    ('starter', 'shipping.builtin', true, 'Standard', 'Built-in Dispatch'),
    ('starter', 'api.access', false, NULL, 'Growth+'),
    ('starter', 'custom_domain', false, NULL, 'Growth+'),
    ('starter', 'multi_currency', false, NULL, 'Growth+'),
    ('starter', 'priority_support', false, NULL, 'Enterprise'),

    ('growth', 'module.inventory', true, 'Full', 'Included'),
    ('growth', 'module.pos', true, 'Full', 'Included'),
    ('growth', 'module.erp', true, 'Standard', 'Included'),
    ('growth', 'shipping.builtin', true, 'Pro', 'Fleet + Carrier Sync'),
    ('growth', 'api.access', true, 'Standard', 'REST & Webhooks'),
    ('growth', 'custom_domain', true, NULL, 'Included'),
    ('growth', 'multi_currency', true, NULL, 'Included'),
    ('growth', 'priority_support', false, NULL, 'Enterprise'),

    ('enterprise', 'module.inventory', true, 'Enterprise', 'Included'),
    ('enterprise', 'module.pos', true, 'Enterprise', 'Included'),
    ('enterprise', 'module.erp', true, 'Enterprise', 'Full Multi-Entity'),
    ('enterprise', 'shipping.builtin', true, 'Enterprise', 'Dedicated Orchestration'),
    ('enterprise', 'api.access', true, 'High-Throughput', 'Dedicated Rate Limits'),
    ('enterprise', 'custom_domain', true, NULL, 'Multi-Domain SSL'),
    ('enterprise', 'multi_currency', true, NULL, 'Live FX Consolidation'),
    ('enterprise', 'priority_support', true, '24/7 SLA', 'Dedicated CSM + SLA')
) AS pf(plan_code, feature_code, is_enabled, tier_value, display_label)
JOIN pv ON pv.plan_code = pf.plan_code
JOIN ft ON ft.code = pf.feature_code
ON CONFLICT (plan_version_id, feature_id) DO UPDATE SET
  is_enabled = EXCLUDED.is_enabled,
  tier_value = EXCLUDED.tier_value,
  display_label = EXCLUDED.display_label;

WITH pv AS (
  SELECT pv.id, pl.code AS plan_code
  FROM bluewave_core.plan_versions pv
  JOIN bluewave_core.plans pl ON pl.id = pv.plan_id
  WHERE pv.version_number = 1
),
ft AS (SELECT id, code FROM bluewave_core.features)
INSERT INTO bluewave_core.plan_limits (plan_version_id, feature_id, limit_value, is_unlimited)
SELECT
  pv.id,
  ft.id,
  plim.limit_value,
  plim.is_unlimited
FROM (
  VALUES
    ('starter', 'max_users', 10.0000, false),
    ('starter', 'max_branches', 2.0000, false),
    ('starter', 'max_warehouses', 2.0000, false),
    ('starter', 'shipping.monthly_shipments', 250.0000, false),

    ('growth', 'max_users', 50.0000, false),
    ('growth', 'max_branches', 10.0000, false),
    ('growth', 'max_warehouses', 10.0000, false),
    ('growth', 'shipping.monthly_shipments', 2500.0000, false),

    ('enterprise', 'max_users', NULL::numeric, true),
    ('enterprise', 'max_branches', NULL::numeric, true),
    ('enterprise', 'max_warehouses', NULL::numeric, true),
    ('enterprise', 'shipping.monthly_shipments', 15000.0000, false)
) AS plim(plan_code, feature_code, limit_value, is_unlimited)
JOIN pv ON pv.plan_code = plim.plan_code
JOIN ft ON ft.code = plim.feature_code
ON CONFLICT (plan_version_id, feature_id) DO UPDATE SET
  limit_value = EXCLUDED.limit_value,
  is_unlimited = EXCLUDED.is_unlimited;

WITH ft AS (SELECT id, code FROM bluewave_core.features)
INSERT INTO bluewave_core.plan_addons (plan_id, code, name, description, feature_id, quantity_increment, is_public, is_active)
SELECT
  NULL::uuid,
  a.code,
  a.name,
  a.description,
  ft.id,
  a.quantity_increment,
  true,
  true
FROM (
  VALUES
    ('extra_branch', 'Additional Branch Pack', 'Expand workspace capacity with +1 physical retail store or clinic branch.', 'max_branches', 1.0000),
    ('extra_shipments_pack', '1,000 Built-In Shipments Pack', 'Prepaid bundle of 1,000 built-in shipping & tracking dispatches.', 'shipping.monthly_shipments', 1000.0000),
    ('dedicated_onboarding', 'Dedicated Migration Engineer', 'Hands-on catalog import, chart-of-accounts setup, and staff training.', NULL, NULL::numeric)
) AS a(code, name, description, feature_code, quantity_increment)
LEFT JOIN ft ON ft.code = a.feature_code
ON CONFLICT (code) DO UPDATE SET
  name = EXCLUDED.name,
  description = EXCLUDED.description,
  feature_id = EXCLUDED.feature_id,
  quantity_increment = EXCLUDED.quantity_increment,
  is_public = EXCLUDED.is_public,
  is_active = EXCLUDED.is_active;

WITH ad AS (SELECT id, code FROM bluewave_core.plan_addons)
INSERT INTO bluewave_core.plan_addon_prices (addon_id, billing_interval_code, currency_code, unit_amount)
SELECT
  ad.id,
  ap.interval_code,
  'USD',
  ap.amount
FROM (
  VALUES
    ('extra_branch', 'monthly', 29.0000),
    ('extra_branch', 'quarterly', 80.0000),
    ('extra_branch', 'annual', 290.0000),
    ('extra_shipments_pack', 'monthly', 39.0000),
    ('extra_shipments_pack', 'quarterly', 110.0000),
    ('extra_shipments_pack', 'annual', 390.0000),
    ('dedicated_onboarding', 'monthly', 199.0000),
    ('dedicated_onboarding', 'annual', 199.0000)
) AS ap(addon_code, interval_code, amount)
JOIN ad ON ad.code = ap.addon_code
ON CONFLICT (addon_id, billing_interval_code, currency_code) DO UPDATE SET
  unit_amount = EXCLUDED.unit_amount;

-- =============================================================================
-- 14. PUBLIC SERVICES (VISIBLE ON / AND /services)
-- =============================================================================
INSERT INTO bluewave_core.public_services (
  code, title, slug, short_description, detailed_description, icon_name, deliverables, is_public_visible, is_featured, display_order
)
VALUES
  (
    'implementation_onboarding',
    'Workspace Implementation & Data Migration',
    'implementation-onboarding',
    'Structured migration of SKUs, opening stock balances, chart of accounts, and branch configurations.',
    'Our implementation engineers audit legacy spreadsheets and ERP exports, cleanse SKU taxonomies, import multi-warehouse stock valuations, and validate opening balances prior to go-live.',
    'Layers',
    '["Legacy SKU & customer catalog import", "Opening warehouse valuation reconciliation", "Branch tax & receipt template setup", "Go-live hypercare checklist"]'::jsonb,
    true,
    true,
    10
  ),
  (
    'managed_logistics_setup',
    'Built-In Shipping & Fleet Configuration',
    'managed-logistics-setup',
    'End-to-end carrier orchestration, zone rate tables, driver app rollouts, and tracking webhooks.',
    'Configure delivery zones, SLA dispatch rules, automated label generation, and real-time tracking notifications tailored to your fulfillment network.',
    'Truck',
    '["Delivery zone & hub mapping", "Carrier API & webhook validation", "Fleet driver dispatch workflows", "Shipment quota & alert thresholds"]'::jsonb,
    true,
    true,
    20
  ),
  (
    'custom_erp_integrations',
    'Custom ERP & Accounting Integrations',
    'custom-erp-integrations',
    'Connect external payment gateways, e-commerce storefronts, and tax authorities via governed APIs.',
    'Extend BlueWave Tech into your existing digital ecosystem with idempotent webhooks, scheduled ledger exports, and custom storefront stock synchronization.',
    'Workflow',
    '["Omnichannel storefront stock sync", "Payment gateway & bank reconciliation", "Signed webhook event consumers", "Dedicated API sandbox validation"]'::jsonb,
    true,
    true,
    30
  ),
  (
    'dedicated_training',
    'Multi-Branch Staff Onboarding & Training',
    'dedicated-training',
    'Role-based workshops for cashiers, warehouse managers, dispatchers, and finance controllers.',
    'Accelerate adoption across stores and regional hubs with live virtual or on-site enablement sessions, SOP playbooks, and supervisor certification.',
    'ShieldCheck',
    '["Cashier & POS shift closing workshops", "Warehouse barcode receiving training", "Finance & tax controller walkthroughs", "Recorded team SOP library"]'::jsonb,
    true,
    false,
    40
  )
ON CONFLICT (code) DO UPDATE SET
  title = EXCLUDED.title,
  slug = EXCLUDED.slug,
  short_description = EXCLUDED.short_description,
  detailed_description = EXCLUDED.detailed_description,
  icon_name = EXCLUDED.icon_name,
  deliverables = EXCLUDED.deliverables,
  is_public_visible = EXCLUDED.is_public_visible,
  is_featured = EXCLUDED.is_featured,
  display_order = EXCLUDED.display_order;

-- =============================================================================
-- 15. SAMPLE PUBLIC CUSTOMER REFERENCES & PRIVACY ISOLATION TEST TENANTS
-- =============================================================================
INSERT INTO bluewave_core.tenants (
  tenant_code, slug, company_name, legal_name, email, default_currency_code,
  status, is_public_reference, public_reference_approved_at, public_reference_opted_out, public_website_url
)
VALUES
  (
    'BW-T-1001',
    'apex-retail-group',
    'Apex Retail Group',
    'Apex Retail Trading LLC',
    'ops@apexretail.example.com',
    'USD',
    'active',
    true,
    '2026-06-15T10:00:00Z'::timestamptz,
    false,
    'https://apexretail.example.com'
  ),
  (
    'BW-T-1002',
    'medcare-clinics-network',
    'MedCare Clinics Network',
    'MedCare Healthcare Services LLC',
    'admin@medcare.example.com',
    'USD',
    'active',
    true,
    '2026-07-01T10:00:00Z'::timestamptz,
    false,
    'https://medcare.example.com'
  ),
  (
    'BW-T-1003',
    'swiftroute-logistics',
    'SwiftRoute Logistics',
    'SwiftRoute Last-Mile Express Co.',
    'dispatch@swiftroute.example.com',
    'USD',
    'trial',
    true,
    '2026-08-10T10:00:00Z'::timestamptz,
    false,
    'https://swiftroute.example.com'
  ),
  (
    'BW-T-1004',
    'private-optedout-holdings',
    'Private OptedOut Holdings',
    'Private OptedOut Holdings Corp',
    'privacy@optedout.example.com',
    'USD',
    'active',
    true,
    '2026-08-15T10:00:00Z'::timestamptz,
    true,
    'https://optedout.example.com'
  ),
  (
    'BW-T-1005',
    'unapproved-internal-ventures',
    'Unapproved Internal Ventures',
    'Unapproved Internal Ventures LLC',
    'internal@unapproved.example.com',
    'USD',
    'active',
    false,
    NULL,
    false,
    NULL
  )
ON CONFLICT (tenant_code) DO UPDATE SET
  company_name = EXCLUDED.company_name,
  legal_name = EXCLUDED.legal_name,
  status = EXCLUDED.status,
  is_public_reference = EXCLUDED.is_public_reference,
  public_reference_approved_at = EXCLUDED.public_reference_approved_at,
  public_reference_opted_out = EXCLUDED.public_reference_opted_out,
  public_website_url = EXCLUDED.public_website_url;

WITH t AS (SELECT id, tenant_code FROM bluewave_core.tenants),
     ba AS (SELECT id, code FROM bluewave_core.business_activities)
INSERT INTO bluewave_core.tenant_business_activities (tenant_id, business_activity_id, is_primary)
SELECT t.id, ba.id, true
FROM (
  VALUES
    ('BW-T-1001', 'retail_wholesale'),
    ('BW-T-1002', 'healthcare_clinics'),
    ('BW-T-1003', 'logistics_delivery'),
    ('BW-T-1004', 'manufacturing_distribution'),
    ('BW-T-1005', 'ecommerce_omnichannel')
) AS map(tenant_code, activity_code)
JOIN t ON t.tenant_code = map.tenant_code
JOIN ba ON ba.code = map.activity_code
ON CONFLICT (tenant_id, business_activity_id) DO UPDATE SET
  is_primary = EXCLUDED.is_primary;

-- =============================================================================
-- 16. PAYMENT PROVIDERS, PAYMENT METHODS, TAX JURISDICTIONS/RATES & SAMPLE COUPONS
-- =============================================================================
DO $$
BEGIN
  IF to_regclass('bluewave_core.payment_providers') IS NOT NULL THEN
    INSERT INTO bluewave_core.payment_providers (code, name, is_active, supports_webhooks, supports_refunds)
    VALUES
      ('manual_bank_transfer', 'Manual / Bank Transfer', true, false, true),
      ('stripe', 'Stripe Payments', true, true, true)
    ON CONFLICT (code) DO UPDATE SET
      name = EXCLUDED.name,
      is_active = EXCLUDED.is_active,
      supports_webhooks = EXCLUDED.supports_webhooks,
      supports_refunds = EXCLUDED.supports_refunds;

    INSERT INTO bluewave_core.payment_methods (code, name, is_active)
    VALUES
      ('card', 'Credit / Debit Card', true),
      ('bank_transfer', 'Bank Transfer', true),
      ('cash', 'Cash', true),
      ('wire', 'Wire Transfer', true),
      ('wallet', 'Digital Wallet', true)
    ON CONFLICT (code) DO UPDATE SET
      name = EXCLUDED.name,
      is_active = EXCLUDED.is_active;
  END IF;

  IF to_regclass('bluewave_core.tax_jurisdictions') IS NOT NULL THEN
    INSERT INTO bluewave_core.tax_jurisdictions (code, name)
    VALUES
      ('US-STD', 'United States Standard'),
      ('KSA-VAT', 'Saudi Arabia VAT'),
      ('UAE-VAT', 'United Arab Emirates VAT')
    ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name;

    INSERT INTO bluewave_core.tax_rates (jurisdiction_id, code, name, rate_percent, is_inclusive, is_active)
    SELECT j.id, r.code, r.name, r.rate_percent, r.is_inclusive, true
    FROM (
      VALUES
        ('US-STD', 'TAX-0', 'Zero Tax (0%)', 0.0000, false),
        ('KSA-VAT', 'VAT-15', 'VAT 15%', 15.0000, false),
        ('UAE-VAT', 'VAT-5', 'VAT 5%', 5.0000, false)
    ) AS r(jurisdiction_code, code, name, rate_percent, is_inclusive)
    JOIN bluewave_core.tax_jurisdictions j ON j.code = r.jurisdiction_code
    ON CONFLICT (code) DO UPDATE SET
      name = EXCLUDED.name,
      rate_percent = EXCLUDED.rate_percent,
      is_active = EXCLUDED.is_active;
  END IF;

  IF to_regclass('bluewave_core.coupons') IS NOT NULL THEN
    INSERT INTO bluewave_core.coupons (code, name, discount_type, discount_value, is_active)
    VALUES ('WELCOME20', 'Launch 20% Off', 'percent', 20.0000, true)
    ON CONFLICT (code) DO UPDATE SET
      name = EXCLUDED.name,
      discount_value = EXCLUDED.discount_value,
      is_active = EXCLUDED.is_active;
  END IF;
END;
$$;

-- =============================================================================
-- 17. USAGE METRICS & SHIPPING PRICING RULES
-- =============================================================================
DO $$
DECLARE
  v_ship_prod_id uuid;
BEGIN
  SELECT id INTO v_ship_prod_id FROM bluewave_core.products WHERE code = 'shipping_delivery' LIMIT 1;

  IF to_regclass('bluewave_core.usage_metrics') IS NOT NULL THEN
    INSERT INTO bluewave_core.usage_metrics (code, name, product_id, unit_label, aggregation_method, is_active)
    VALUES
      ('shipment_created', 'Shipments Created', v_ship_prod_id, 'shipments', 'sum', true),
      ('order_created', 'Orders Dispatched', v_ship_prod_id, 'orders', 'sum', true),
      ('tracking_request', 'Tracking API Calls', v_ship_prod_id, 'requests', 'sum', true)
    ON CONFLICT (code) DO UPDATE SET
      name = EXCLUDED.name,
      product_id = EXCLUDED.product_id,
      unit_label = EXCLUDED.unit_label,
      is_active = EXCLUDED.is_active;

    INSERT INTO bluewave_core.usage_pricing_rules (
      metric_id, plan_version_id, currency_code, included_quantity, overage_unit_price, overage_block_size, enforcement_mode, is_active
    )
    SELECT
      m.id,
      NULL,
      'USD',
      d.included_qty,
      d.overage_price,
      1,
      'bill_overage',
      true
    FROM (
      VALUES
        ('shipment_created', 100.0000, 0.4500),
        ('order_created', 500.0000, 0.1500),
        ('tracking_request', 2500.0000, 0.0200)
    ) AS d(code, included_qty, overage_price)
    JOIN bluewave_core.usage_metrics m ON m.code = d.code
    ON CONFLICT (metric_id, COALESCE(plan_version_id, '00000000-0000-0000-0000-000000000000'::uuid), currency_code)
    DO UPDATE SET
      included_quantity = EXCLUDED.included_quantity,
      overage_unit_price = EXCLUDED.overage_unit_price,
      is_active = EXCLUDED.is_active;
  END IF;
END;
$$;

-- =============================================================================
-- 18. SUPPORT CATEGORIES, PRIORITIES, SLA POLICIES & NOTIFICATION SEEDS
-- =============================================================================
DO $$
BEGIN
  IF to_regclass('bluewave_core.support_categories') IS NOT NULL THEN
    INSERT INTO bluewave_core.support_categories (code, name, description, display_order)
    VALUES
      ('onboarding', 'Onboarding & Provisioning', 'Workspace deployment and custom domain activation', 1),
      ('billing', 'Billing & Invoices', 'Subscriptions, invoices, taxes, and payment reconciliation', 2),
      ('technical', 'Technical & Integrations', 'API webhooks, shipping sync, and connector troubleshooting', 3),
      ('feature_request', 'Product Feedback', 'Feature requests and roadmap suggestions', 4)
    ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name, description = EXCLUDED.description;

    INSERT INTO bluewave_core.support_priorities (code, name, severity_rank, color_token)
    VALUES
      ('urgent', 'Urgent', 1, 'danger'),
      ('high', 'High', 2, 'warning'),
      ('normal', 'Normal', 3, 'primary'),
      ('low', 'Low', 4, 'neutral')
    ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name, severity_rank = EXCLUDED.severity_rank;

    INSERT INTO bluewave_core.support_sla_policies (code, name, priority_id, first_response_minutes, resolution_minutes)
    SELECT p.code || '_sla', p.name || ' SLA Policy', p.id, s.first_mins, s.res_mins
    FROM (
      VALUES
        ('urgent', 30, 240),
        ('high', 120, 720),
        ('normal', 480, 2880),
        ('low', 1440, 5760)
    ) AS s(code, first_mins, res_mins)
    JOIN bluewave_core.support_priorities p ON p.code = s.code
    ON CONFLICT (priority_id) DO UPDATE SET
      first_response_minutes = EXCLUDED.first_response_minutes,
      resolution_minutes = EXCLUDED.resolution_minutes;
  END IF;

  IF to_regclass('bluewave_core.notification_channels') IS NOT NULL THEN
    INSERT INTO bluewave_core.notification_channels (code, name, is_active)
    VALUES
      ('in_app', 'In-App Inbox (Realtime)', true),
      ('email', 'Transactional Email', true)
    ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name, is_active = EXCLUDED.is_active;

    INSERT INTO bluewave_core.notification_templates (code, name, event_type, subject_template, body_template, default_channels)
    VALUES
      (
        'registration_submitted',
        'New Workspace Registration Request',
        'registration.submitted',
        'New workspace request: {{companyName}}',
        '{{companyName}} ({{requestCode}}) submitted a new registration request awaiting sys_admin review.',
        ARRAY['in_app', 'email']::text[]
      ),
      (
        'registration_approved',
        'Tenant Workspace Approved',
        'registration.approved',
        'Workspace approved: {{companyName}}',
        'Tenant {{tenantCode}} ({{companyName}}) has been approved and initialized.',
        ARRAY['in_app', 'email']::text[]
      ),
      (
        'usage_threshold_alert',
        'Usage Quota Threshold Crossed',
        'usage.threshold_alert',
        'Usage alert ({{threshold}}%): {{companyName}}',
        '{{companyName}} reached {{threshold}}% of its {{metricCode}} allowance.',
        ARRAY['in_app', 'email']::text[]
      ),
      (
        'support_sla_breach',
        'Support SLA Deadline Alert',
        'support.sla_warning',
        'SLA warning on ticket {{ticketNumber}}',
        'Support ticket {{ticketNumber}} is approaching or has exceeded its SLA deadline.',
        ARRAY['in_app', 'email']::text[]
      )
    ON CONFLICT (code) DO UPDATE SET
      name = EXCLUDED.name,
      subject_template = EXCLUDED.subject_template,
      body_template = EXCLUDED.body_template;
  END IF;
END;
$$;

-- =============================================================================
-- 19. DEFAULT PLATFORM SYSTEM ADMINISTRATOR (IDEMPOTENT BOOTSTRAP)
-- =============================================================================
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
