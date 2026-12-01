# Tasks: BlueWave Tech SaaS Platform & Control Plane

**Input**: Design documents from `specs/001-bluewave-saas-platform/`  
**Prerequisites**: [plan.md](file:///e:/web-projects/web-mobile-work-apps/inventory_marketplace/inv_pos_landing_owner/specs/001-bluewave-saas-platform/plan.md), [spec.md](file:///e:/web-projects/web-mobile-work-apps/inventory_marketplace/inv_pos_landing_owner/specs/001-bluewave-saas-platform/spec.md), [research.md](file:///e:/web-projects/web-mobile-work-apps/inventory_marketplace/inv_pos_landing_owner/specs/001-bluewave-saas-platform/research.md), [data-model.md](file:///e:/web-projects/web-mobile-work-apps/inventory_marketplace/inv_pos_landing_owner/specs/001-bluewave-saas-platform/data-model.md), [quickstart.md](file:///e:/web-projects/web-mobile-work-apps/inventory_marketplace/inv_pos_landing_owner/specs/001-bluewave-saas-platform/quickstart.md), and `contracts/`

**Tests**: Included per user story and security gate because automated verification of RBAC, idempotency, invoice immutability, usage metering, and RLS isolation is explicitly required by the specification.

**Organization**: Tasks are grouped by Setup, Foundational infrastructure, and User Stories 1–8 (`P1`→`P4`) so each story can be implemented and verified independently.

## Format: `[ID] [P?] [Story?] Description with file path`

- **[P]**: Can run in parallel (different files, no dependencies on incomplete tasks)
- **[Story]**: User story label (`[US1]`–`[US8]`) applied exclusively to User Story phases

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Initialize TanStack Start, TypeScript, Tailwind CSS v4, shadcn/ui, Vitest, and remediate environment variable security.

- [X] T001 Initialize pnpm workspace manifest with TanStack Start, React 19, Supabase SSR, Zod, React Hook Form, TanStack Query/Table, Zustand, Recharts, Framer Motion, Lucide React, date-fns, Sonner, and Vitest in package.json
- [X] T002 [P] Configure Vite with @tailwindcss/vite, tanstackStart() before viteReact(), and tsconfigPaths in vite.config.ts
- [X] T003 [P] Configure strict TypeScript compiler options and path aliases in tsconfig.json
- [X] T004 [P] Configure Vitest test runner and environment setup in vitest.config.ts
- [X] T005 [P] Configure ESLint and Prettier formatting rules in eslint.config.js
- [X] T006 Remediate client-exposed service-role key by renaming VITE_SUPABASE_SECRET_KEY to server-only SUPABASE_SERVICE_ROLE_KEY in .env and .env.example
- [X] T007 [P] Configure Tailwind CSS v4 theme tokens, RTL-ready logical utilities, and shadcn/ui design variables in src/styles/app.css
- [X] T008 [P] Scaffold shadcn/ui atomic UI primitives (button, input, textarea, select, checkbox, badge, card, dialog, sheet, dropdown-menu, table, tabs, skeleton, tooltip, sonner) in src/components/ui/

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Core `bluewave_core` schema foundation, RBAC & audit tables, PostgREST exposure, Supabase SSR/service clients, auth/RBAC middleware, shared router shell, and reusable UI blocks.

**⚠️ CRITICAL**: No user story work can begin until this phase is complete.

- [X] T009 Create bluewave_core schema, set_updated_at(), prevent_finalized_mutation(), and platform_settings table in supabase/migrations/0001_schema_and_platform_settings.sql
- [X] T010 Create countries, currencies, and currency_rates tables in supabase/migrations/0002_countries_and_currencies.sql
- [X] T011 Create platform_modules, platform_screens, platform_roles, platform_permissions, platform_users, platform_user_roles, platform_role_permissions, and platform_user_permission_overrides in supabase/migrations/0003_platform_users_and_rbac.sql
- [X] T012 [P] Create append-only platform_audit_logs table and immutability trigger in supabase/migrations/0018_audit_logs.sql
- [X] T013 [P] Create public_site_settings, public_services, background_jobs, background_job_runs, and storage buckets (bluewave-public-assets, bluewave-private-docs) in supabase/migrations/0019_public_site_and_jobs.sql
- [X] T014 Create foundational has_platform_permission(), RLS policies, schema/table grants, and PostgREST bluewave_core exposure configuration in supabase/migrations/0020_indexes_functions_rls_and_grants.sql
- [X] T015 Create idempotent foundation seed for countries, currencies, 6 platform roles, full permission catalog, modules, screens, and default platform_settings in supabase/seed.sql
- [X] T016 Generate strict bluewave_core database TypeScript definitions in src/types/database.types.ts and shared domain DTOs in src/types/domain.ts
- [X] T017 Implement startup Zod environment validation rejecting any VITE_*SECRET* or VITE_*SERVICE_ROLE* variables in src/server/env.ts
- [X] T018 [P] Implement Supabase SSR client (getAll/setAll cookies) and server-only service-role client in src/server/supabase.ts
- [X] T019 [P] Implement browser-safe Supabase client (anon/publishable key only) in src/lib/supabase-browser.ts
- [X] T020 Implement requestContextMiddleware, authMiddleware (verifying active platform_users), requirePermission(code), and rateLimitMiddleware in src/server/middleware/request-context.ts, src/server/middleware/auth.ts, src/server/middleware/rbac.ts, and src/server/middleware/rate-limit.ts
- [X] T021 [P] Implement append-only audit log writer helper in src/server/audit.ts
- [X] T022 [P] Implement permission constants, currency/date formatters, and UI preference Zustand store in src/lib/permissions.ts, src/lib/format.ts, and src/stores/ui-store.ts
- [X] T023 Implement TanStack Router + Query client integration, root HTML shell, error boundary, and Toaster in src/router.tsx and src/routes/__root.tsx
- [X] T024 [P] Implement reusable UI blocks (DataTable with search/sort/pagination/column-visibility, ConfirmDialog, StatusBadge, StatCard) in src/components/blocks/
- [X] T025 [P] Implement health check HTTP server route in src/routes/api/health.ts

**Checkpoint**: Foundation ready — user story implementation can now begin in priority order.

---

## Phase 3: User Story 1 - Public Website Showcase, Shipping Highlight, Pricing & Customer References (Priority: P1) 🎯 MVP

**Goal**: Deliver the SSR public website introducing BlueWave Tech, showcasing published products, prominently highlighting built-in shipping & delivery, comparing published pricing plans, presenting services, and displaying only approved, non-opted-out public customer references.

**Independent Test**: Visit `/`, `/products`, `/products/$slug`, `/pricing`, `/services`, and `/about` as an unauthenticated visitor; verify only `published`/`coming_soon` visible products, `published` public plans, and `is_public_reference = true` non-opted-out customer references appear, with zero private tenant data or draft items exposed.

### Tests for User Story 1

- [X] T026 [P] [US1] Write public data exposure and privacy restriction tests (draft products/plans excluded, unapproved/opted-out tenants excluded, anon base table access denied) in tests/security/public-exposure.test.ts

### Implementation for User Story 1

- [X] T027 [P] [US1] Create business_activities, tenants (including public_reference flags), tenant_settings, tenant_domains, tenant_metadata, tenant_status_history, tenant_onboarding_steps, tenant_deletion_requests, tenant_data_exports, tenant_contacts, tenant_business_activities, and tenant_deployments in supabase/migrations/0004_tenant_management.sql
- [X] T028 [P] [US1] Create product_categories, products, product_modules, product_features, product_media, product_screenshots, product_versions, product_status_history, tenant_products, and tenant_product_modules in supabase/migrations/0006_product_catalog.sql
- [X] T029 [P] [US1] Create feature_categories, features, billing_intervals, plans, plan_versions, plan_prices, plan_features, plan_limits, plan_addons, plan_addon_prices, and plan_change_history in supabase/migrations/0007_features_and_pricing_catalog.sql and supabase/migrations/0008_plans_and_plan_versions.sql
- [X] T030 [US1] Add read-only views v_public_products, v_public_plans, and v_public_customers with anon SELECT grants in supabase/migrations/0020_indexes_functions_rls_and_grants.sql and seed 8 initial products, public services, and sample published plans in supabase/seed.sql
- [X] T031 [US1] Implement public catalog server functions (getPublicLandingData, getPublicProductBySlug, getPublicPricingCatalog, getPublicServicesAndAbout) in src/server/functions/public.ts
- [X] T032 [US1] Build public layout shell with responsive Header (logo, nav links, Login, Request Workspace CTA) and Footer in src/routes/_public.tsx and src/components/blocks/public-shell.tsx
- [X] T033 [P] [US1] Build homepage sections (Hero, Featured Products, Prominent Shipping & Delivery Highlight, Pricing Comparison, Approved Public Customers, Services, Other Vertical Products, Inquiry CTA) with Framer Motion in src/routes/_public/index.tsx and src/features/public/landing-sections.tsx
- [X] T034 [P] [US1] Build product catalog and product detail SSR routes with SEO/Open Graph meta tags in src/routes/_public/products/index.tsx and src/routes/_public/products/$slug.tsx
- [X] T035 [P] [US1] Build pricing comparison (monthly/quarterly/annual toggle + add-ons + usage preview), services, and about SSR pages in src/routes/_public/pricing.tsx, src/routes/_public/services.tsx, and src/routes/_public/about.tsx
- [X] T036 [P] [US1] Implement dynamic robots.txt and sitemap.xml HTTP routes in src/routes/robots[.]txt.ts and src/routes/sitemap[.]xml.ts

**Checkpoint**: Public showcase website is live, data-driven from `bluewave_core`, SEO-ready, and independently testable.

---

## Phase 4: User Story 2 - Public Workspace Registration Request & General Inquiry Submission (Priority: P1)

**Goal**: Enable prospective visitors to submit validated, spam-protected workspace registration requests and categorized sales/demo/technical inquiries into `bluewave_core` for administrator triage.

**Independent Test**: Submit valid, invalid, and rate-limited payloads to `/request-workspace` and `/contact`; verify confirmation codes, field validation errors, spam/rate-limit rejection, and persisted `pending` registration and inquiry records.

### Tests for User Story 2

- [X] T037 [P] [US2] Write integration tests for workspace registration validation, inquiry persistence, honeypot spam rejection, and rate limiting in tests/integration/public-forms.test.ts

### Implementation for User Story 2

- [X] T038 [P] [US2] Create tenant_registration_requests, tenant_registration_request_activities, tenant_registration_request_products, tenant_registration_request_history, and tenant_registration_attachments in supabase/migrations/0005_registration_and_onboarding.sql
- [X] T039 [P] [US2] Create public_inquiries and inquiry_history tables with RLS policies in supabase/migrations/0016_support_and_inquiries.sql
- [X] T040 [US2] Define Zod validation schemas for workspace registration and public inquiry forms in src/features/public/schemas.ts
- [X] T041 [US2] Implement submitWorkspaceRegistration and submitPublicInquiry server functions with rate limiting and notification event emission in src/server/functions/public-forms.ts
- [X] T042 [P] [US2] Build /request-workspace multi-product & multi-activity React Hook Form page in src/routes/_public/request-workspace.tsx
- [X] T043 [P] [US2] Build /contact inquiry form page and connect homepage inquiry section in src/routes/_public/contact.tsx and src/features/public/inquiry-form.tsx

**Checkpoint**: Visitors can submit workspace registration requests and inquiries with full server validation and spam protection.

---

## Phase 5: User Story 3 - Internal Platform Authentication & Role-Based Administration Access (Priority: P1)

**Goal**: Secure the internal administration portal with Supabase Auth SSR sessions, strict exclusion of external tenant users, dynamic permission-aware sidebar navigation, and RBAC/settings/audit administration screens.

**Independent Test**: Verify anonymous users redirect to `/auth/login`, operational `auth.users` without `platform_users` land on `/unauthorized`, `app_owner` lacks `registrations.approve` and `audit.view`, and `sys_admin` can manage platform users, roles, permissions, settings, and view audit logs.

### Tests for User Story 3

- [X] T044 [P] [US3] Write security tests verifying anonymous rejection, operational user admin exclusion, app_owner registration-approval denial, and sys_admin RBAC enforcement in tests/security/auth-rbac.test.ts

### Implementation for User Story 3

- [X] T045 [US3] Implement auth and RBAC server functions (getCurrentPlatformSession, listPlatformUsers, inviteOrUpdatePlatformUser, listRolesAndPermissions, updateRolePermissions, setUserPermissionOverride, getPlatformSettings, updatePlatformSettings, listAuditLogs) in src/server/functions/auth.ts and src/server/functions/rbac.ts
- [X] T046 [P] [US3] Build authentication screens (login, forgot-password, reset-password, verify-email, unauthorized) in src/routes/_auth/auth.login.tsx, src/routes/_auth/auth.forgot-password.tsx, src/routes/_auth/auth.reset-password.tsx, src/routes/_auth/auth.verify-email.tsx, and src/routes/_auth/unauthorized.tsx
- [X] T047 [US3] Build protected admin layout shell with beforeLoad session/platform_user guard, collapsible permission-driven sidebar, header account menu, breadcrumbs, and session-expiration handler in src/routes/_admin.tsx, src/routes/_admin/admin.index.tsx, and src/components/blocks/admin-shell.tsx
- [X] T048 [P] [US3] Build platform user management screen in src/routes/_admin/admin.platform-users.tsx
- [X] T049 [P] [US3] Build roles and permissions matrix/override screens in src/routes/_admin/admin.roles.tsx and src/routes/_admin/admin.permissions.tsx
- [X] T050 [P] [US3] Build typed platform settings configuration screen in src/routes/_admin/admin.settings.tsx
- [X] T051 [P] [US3] Build immutable audit log explorer screen in src/routes/_admin/admin.audit-logs.tsx

**Checkpoint**: Internal admin authentication, role isolation, RBAC administration, settings, and audit logging are operational.

---

## Phase 6: User Story 4 - Tenant Registration Review, Approval Workflow & Tenant Lifecycle Management (Priority: P2)

**Goal**: Enable `sys_admin`-only transactional and idempotent approval/rejection of tenant registration requests, plus comprehensive tenant management (profiles, business activities, domains, contacts, onboarding steps, deployment mappings, public reference opt-in/out, and deletion/export requests).

**Independent Test**: Approve a pending registration request twice concurrently/sequentially as `sys_admin` (confirming exactly one tenant, owner contact, onboarding checklist, and initial trial/subscription are created), verify `app_owner` cannot approve/reject, verify rejection requires a reason, and verify tenant status transitions append `tenant_status_history`.

### Tests for User Story 4

- [X] T052 [P] [US4] Write integration tests for transactional idempotent approval, duplicate tenant prevention, mandatory rejection reason, app_owner denial, status history, and public reference opt-out in tests/integration/tenant-approval.test.ts

### Implementation for User Story 4

- [X] T053 [US4] Implement approve_tenant_registration and reject_tenant_registration SECURITY DEFINER RPCs with FOR UPDATE idempotency locking in supabase/migrations/0020_indexes_functions_rls_and_grants.sql
- [X] T054 [US4] Implement registration review server functions (listRegistrationRequests, getRegistrationDetail, markRegistrationUnderReview, approveRegistrationRequest, rejectRegistrationRequest) in src/server/functions/registrations.ts
- [X] T055 [US4] Implement tenant lifecycle server functions (listTenants, getTenantDetail, createTenant, updateTenantProfile, changeTenantStatus, manageBusinessActivities, updateOnboardingStep, togglePublicReference, requestTenantDeletionOrExport) in src/server/functions/tenants.ts
- [X] T056 [P] [US4] Build registration requests queue and review detail pages (with sys_admin-only approve/reject controls) in src/routes/_admin/admin.registrations.index.tsx and src/routes/_admin/admin.registrations.$requestId.tsx
- [X] T057 [P] [US4] Build tenants directory data table page in src/routes/_admin/admin.tenants.index.tsx
- [X] T058 [US4] Build tenant detail workspace (profile, business activities, domains, contacts, onboarding steps, status history, deployment mode, public reference privacy toggle, deletion/export tabs) in src/routes/_admin/admin.tenants.$tenantId.tsx and src/features/tenants/tenant-detail-tabs.tsx

**Checkpoint**: End-to-end registration intake → `sys_admin` idempotent approval → tenant lifecycle governance is complete.

---

## Phase 7: User Story 5 - Product Catalog, Versioned Plans, Pricing & Centralized Entitlements (Priority: P2)

**Goal**: Provide admin management for products, modules, screenshots, versions, dynamic features, versioned subscription plans, and add-ons, powered by the single centralized `resolveTenantEntitlements(tenantId)` engine with auto-expiring overrides.

**Independent Test**: Create a product with modules, publish a plan with feature limits, create a new plan version preserving the prior version, grant a tenant a time-bounded entitlement override, and verify `resolveTenantEntitlements(tenantId)` grants access before expiration and automatically revokes it after expiration.

### Tests for User Story 5

- [X] T059 [P] [US5] Write unit and integration tests for resolveTenantEntitlements (plan baseline, additive add-ons, active override, expired override auto-revocation, numeric limit checks, suspended tenant block) in tests/unit/entitlements.test.ts

### Implementation for User Story 5

- [X] T060 [US5] Create tenant_entitlements, tenant_entitlement_overrides, entitlement_history, and tenant_addons tables in supabase/migrations/0010_entitlements.sql and resolve_tenant_entitlements(uuid) SQL helper in supabase/migrations/0020_indexes_functions_rls_and_grants.sql
- [X] T061 [US5] Implement centralized resolveTenantEntitlements(tenantId) and checkTenantLimit(tenantId, featureCode, delta) engine in src/server/entitlements.ts
- [X] T062 [P] [US5] Implement product catalog management server functions (listProductsAdmin, getProductAdmin, upsertProduct, upsertProductModule, manageProductMediaAndVersions, changeProductStatus) in src/server/functions/products.ts
- [X] T063 [P] [US5] Implement dynamic features, versioned plans, and add-ons server functions (listFeatures, upsertFeature, listPlansAdmin, getPlanDetailAdmin, createPlan, createPlanVersion, upsertPlanAddon) in src/server/functions/plans.ts
- [X] T064 [US5] Implement tenant entitlement & override server functions (getTenantEntitlements, grantEntitlementOverride, revokeEntitlementOverride, listEntitlementHistory) in src/server/functions/entitlements.ts
- [X] T065 [P] [US5] Build admin products list and product detail/modules/versions editor pages in src/routes/_admin/admin.products.index.tsx and src/routes/_admin/admin.products.$productId.tsx
- [X] T066 [P] [US5] Build admin features, add-ons, plans list, and versioned plan matrix editor pages in src/routes/_admin/admin.features.tsx, src/routes/_admin/admin.addons.tsx, src/routes/_admin/admin.plans.index.tsx, and src/routes/_admin/admin.plans.$planId.tsx
- [X] T067 [US5] Integrate tenant resolved entitlements viewer and temporary override drawer into src/features/entitlements/tenant-entitlements-panel.tsx

**Checkpoint**: Dynamic catalog, non-retroactive plan versioning, and single-source-of-truth entitlement resolution are operational.

---

## Phase 8: User Story 6 - Subscription Lifecycle, Immutable Billing & Multi-Provider Payments (Priority: P3)

**Goal**: Implement full subscription lifecycle management, BlueWave-to-tenant itemized multi-currency invoicing with taxes, coupons, credit notes, PDF generation, strict post-finalization immutability, and a provider-independent payment and webhook reconciliation layer.

**Independent Test**: Activate a trial, upgrade the subscription, generate and finalize an invoice with tax and coupon discount, verify post-finalization line edits fail at DB level, record partial and full payments (and replay a signed webhook verifying deduplication), issue a credit note and refund, and download the invoice PDF.

### Tests for User Story 6

- [X] T068 [P] [US6] Write integration tests for subscription transitions, proration, invoice finalization immutability, tax/discount math, credit notes, partial payment allocations, refunds, and duplicate webhook protection in tests/integration/subscriptions-billing-payments.test.ts

### Implementation for User Story 6

- [X] T069 [P] [US6] Create subscriptions, subscription_items, subscription_history, subscription_changes, subscription_schedules, subscription_trials, subscription_cancellations, subscription_pauses, and subscription_discounts in supabase/migrations/0009_subscriptions.sql
- [X] T070 [P] [US6] Create coupons, coupon_redemptions, tax_jurisdictions, and tax_rates tables in supabase/migrations/0014_coupons_and_discounts.sql and supabase/migrations/0015_tax_configuration.sql
- [X] T071 [US6] Create billing_customers, billing_profiles, invoice_sequences, invoices, invoice_lines, invoice_taxes, invoice_line_taxes, invoice_adjustments, credit_notes, credit_note_lines, invoice_events, and billing_documents in supabase/migrations/0011_billing_and_invoices.sql
- [X] T072 [US6] Create payment_providers, payment_provider_accounts, payment_methods, tenant_payment_methods, payments, payment_transactions, payment_allocations, refunds, and payment_webhook_events in supabase/migrations/0012_payments.sql
- [X] T073 [US6] Add finalize_invoice(uuid) RPC and immutability triggers for finalized invoices, invoice lines, credit notes, and payments in supabase/migrations/0020_indexes_functions_rls_and_grants.sql
- [X] T074 [US6] Implement subscription lifecycle, proration, billing calculation, tax/discount engine, and invoice PDF generator in src/server/billing/invoice-calculator.ts and src/server/billing/pdf-generator.ts
- [X] T075 [US6] Implement PaymentProviderAdapter interface, ManualBankTransferAdapter, and StripePaymentAdapter in src/server/payments/adapter.ts, src/server/payments/manual.ts, and src/server/payments/stripe.ts
- [X] T076 [US6] Implement subscriptions, invoices, and payments server functions in src/server/functions/subscriptions.ts, src/server/functions/invoices.ts, and src/server/functions/payments.ts
- [X] T077 [P] [US6] Implement payment webhook HTTP route with signature verification and idempotency and invoice PDF download HTTP route in src/routes/api/webhooks.payments.$provider.ts and src/routes/api/invoices.$invoiceId.pdf.ts
- [X] T078 [P] [US6] Build subscriptions list, detail, and tenant subscription management routes in src/routes/_admin/admin.subscriptions.index.tsx, src/routes/_admin/admin.subscriptions.$subscriptionId.tsx, and src/routes/_admin/admin.tenants.$tenantId.subscription.tsx
- [X] T079 [P] [US6] Build invoices list, immutable invoice detail/credit-note/PDF page, and tenant billing page in src/routes/_admin/admin.invoices.index.tsx, src/routes/_admin/admin.invoices.$invoiceId.tsx, and src/routes/_admin/admin.tenants.$tenantId.billing.tsx
- [X] T080 [P] [US6] Build payments ledger, manual payment/allocation/refund detail page in src/routes/_admin/admin.payments.index.tsx and src/routes/_admin/admin.payments.$paymentId.tsx

**Checkpoint**: Recurring subscription lifecycle, immutable invoicing, credit notes, PDFs, and provider-agnostic payments are complete.

---

## Phase 9: User Story 7 - Built-In Shipping & Usage-Based Metering, Packages & Overage Billing (Priority: P3)

**Goal**: Meter built-in shipping events (shipment creation, order creation, tracking requests) and configurable metrics with strict idempotency, included plan allowances, prepaid usage packages, threshold alerts, and postpaid overage billing.

**Independent Test**: Submit identical usage events with the same `idempotencyKey` multiple times (verifying single billing), deplete included allowance and prepaid package units, verify alert records at 80%/100% thresholds, and confirm period aggregation + overage billing calculations.

### Tests for User Story 7

- [X] T081 [P] [US7] Write integration tests for duplicate usage event deduplication, included quota consumption, prepaid package deduction, threshold alert generation, blocking mode, and overage billing in tests/integration/usage-metering.test.ts

### Implementation for User Story 7

- [X] T082 [US7] Create usage_metrics, usage_pricing_rules, usage_events, usage_records, usage_aggregations, usage_limits, usage_alerts, usage_overages, tenant_usage_balances, tenant_usage_packages, and tenant_usage_transactions in supabase/migrations/0013_usage_and_metering.sql and record_usage_event() RPC in supabase/migrations/0020_indexes_functions_rls_and_grants.sql
- [X] T083 [US7] Implement server-side usage metering, prepaid package deduction, threshold alert dispatcher, and overage billing engine in src/server/usage/metering-engine.ts
- [X] T084 [US7] Implement usage ingestion HTTP endpoint POST /api/usage/events in src/routes/api/usage.events.ts
- [X] T085 [US7] Implement usage & pricing server functions (getUsageOverview, listUsageTransactions, upsertUsagePricingRule, purchaseOrGrantUsagePackage, getTenantUsageSummary) in src/server/functions/usage.ts
- [X] T086 [P] [US7] Build admin usage overview, shipping pricing rules, usage transactions ledger, and tenant usage pages in src/routes/_admin/admin.usage.index.tsx, src/routes/_admin/admin.usage.pricing.tsx, src/routes/_admin/admin.usage.transactions.tsx, and src/routes/_admin/admin.tenants.$tenantId.usage.tsx

**Checkpoint**: Built-in shipping and metered usage billing is auditable, idempotent, and integrated with invoicing.

---

## Phase 10: User Story 8 - Support Ticketing, Public Inquiries, Notification Center & Executive Analytics (Priority: P4)

**Goal**: Complete operational support ticketing (with SLA tracking and internal-note isolation), public inquiry triage, real-time/email notification center, and live database-driven executive KPI dashboard & reports.

**Independent Test**: Create a support ticket containing both an internal note and customer reply (verifying internal notes never appear in customer payloads), trigger a notification event verifying Realtime + delivery log creation, and verify `/admin/dashboard` KPIs (MRR, ARR, churn, overdue invoices, usage revenue) match live database records across date ranges.

### Tests for User Story 8

- [X] T087 [P] [US8] Write integration tests verifying support internal-note isolation, SLA deadline calculation, notification delivery logging, and live dashboard MRR/ARR/churn SQL reconciliation in tests/integration/support-analytics.test.ts

### Implementation for User Story 8

- [X] T088 [P] [US8] Create support_categories, support_priorities, support_sla_policies, support_tickets, support_ticket_messages, support_ticket_attachments, and support_assignments in supabase/migrations/0016_support_and_inquiries.sql
- [X] T089 [P] [US8] Create notification_templates, notification_channels, notification_events, notifications, notification_recipients, notification_delivery_logs, and notification_preferences in supabase/migrations/0017_notifications.sql
- [X] T090 [US8] Implement support & inquiry server functions (listTickets, getTicketDetail, createTicket, replyToTicket, assignTicket, listInquiries, updateInquiryStatus) enforcing internal note filtering in src/server/functions/support.ts and src/server/functions/inquiries.ts
- [X] T091 [US8] Implement notification center server functions, email dispatch adapter, and Supabase Realtime in-app subscriber hook in src/server/functions/notifications.ts, src/server/notifications/dispatcher.ts, and src/features/notifications/use-realtime-notifications.ts
- [X] T092 [US8] Implement executive dashboard & reporting server aggregation queries (MRR, ARR, active/trial subscriptions, tenant growth, churn, outstanding invoices, failed payments, usage revenue) in src/server/functions/analytics.ts
- [X] T093 [P] [US8] Build support ticket queue and ticket thread/SLA/internal-notes workspace in src/routes/_admin/admin.support.index.tsx and src/routes/_admin/admin.support.$ticketId.tsx
- [X] T094 [P] [US8] Build public inquiries triage and notification center screens in src/routes/_admin/admin.inquiries.tsx and src/routes/_admin/admin.notifications.tsx
- [X] T095 [US8] Build executive dashboard (KPI cards, Recharts revenue/growth/usage charts, expiring trials, pending approvals, failed payments, date range filter) and reports page in src/routes/_admin/admin.dashboard.tsx and src/routes/_admin/admin.reports.tsx

**Checkpoint**: All 14 modules are complete with live analytics, support SLA tracking, and real-time notifications.

---

## Phase 11: Polish, Background Jobs & Production Readiness

**Purpose**: Automated background job orchestration, end-to-end RLS & security verification, performance/accessibility polish, and deployment documentation.

- [X] T096 Implement idempotent background job handlers (trial expiration, subscription renewals, invoice generation, payment retries, grace expiration, tenant suspension, usage aggregation/alerts, email notification delivery, registration notifications, support SLA monitor) in src/server/jobs/runners.ts
- [X] T097 Implement authenticated job runner HTTP route POST /api/jobs/run in src/routes/api/jobs.run.ts and configure pg_cron + pgmq schedules in supabase/migrations/0020_indexes_functions_rls_and_grants.sql
- [X] T098 [P] Write comprehensive PostgreSQL RLS isolation and privilege boundary security test suite across all bluewave_core tables in tests/security/rls-isolation.test.ts
- [X] T099 [P] Create production multi-stage Dockerfile and Coolify deployment, backup, and rollback runbook in Dockerfile and docs/deployment.md
- [X] T100 Run full verification suite (pnpm typecheck, pnpm lint, pnpm test, pnpm test:integration) and validate quickstart.md end-to-end

---

## Dependencies & Execution Order

### Phase Dependencies

- **Phase 1 (Setup)**: No dependencies — starts immediately.
- **Phase 2 (Foundational)**: Depends on Phase 1 — **BLOCKS all User Stories (Phases 3–10)**.
- **Phases 3–5 (P1 User Stories — US1, US2, US3)**: Depend on Phase 2; can proceed sequentially (`US1 → US2 → US3`) or in parallel across separate engineers once `0004`–`0008` schema migrations land.
- **Phases 6–7 (P2 User Stories — US4, US5)**: Depend on Phase 2 (and share tenant/product/plan tables initialized in US1/US2).
- **Phases 8–9 (P3 User Stories — US6, US7)**: US6 depends on US4 & US5 (tenants + plan versions); US7 depends on US5 & US6 (usage metrics + invoices for overage billing).
- **Phase 10 (P4 User Story — US8)**: Support/inquiries/notifications depend on Phase 2 + US2/US4; Executive Analytics (`admin.dashboard.tsx`) depends on US4, US6, US7 tables existing so all KPIs compute from live data.
- **Phase 11 (Polish & Production Readiness)**: Depends on completion of desired user stories.

### Within Each User Story

- Write tests FIRST and verify they fail before implementation.
- Migrations & SQL RPCs → Server engines/adapters → Server functions & HTTP routes → UI routes & components → Verify tests pass.

---

## Parallel Execution Examples

### Parallel Example: User Story 1 (Public Showcase)
```text
T026 [US1] Security test for public data exposure (tests/security/public-exposure.test.ts)
T027 [US1] Migration 0004 tenant management tables (supabase/migrations/0004_tenant_management.sql)
T028 [US1] Migration 0006 product catalog tables (supabase/migrations/0006_product_catalog.sql)
T029 [US1] Migrations 0007-0008 plans & features (supabase/migrations/0007_*.sql, 0008_*.sql)
```

### Parallel Example: User Story 6 (Subscriptions, Billing & Payments)
```text
T069 [US6] Migration 0009 subscriptions (supabase/migrations/0009_subscriptions.sql)
T070 [US6] Migrations 0014-0015 coupons & taxes (supabase/migrations/0014_*.sql, 0015_*.sql)
T077 [US6] Webhook & PDF HTTP routes (src/routes/api/webhooks.payments.$provider.ts, src/routes/api/invoices.$invoiceId.pdf.ts)
```

---

## Implementation Strategy

### MVP First (Public Website + Auth/RBAC + Registration Intake)
1. Complete **Phase 1 (Setup)** and **Phase 2 (Foundational)**.
2. Complete **Phase 3 (US1)** + **Phase 4 (US2)** → Live data-driven public landing page, product showcase, pricing, shipping highlight, and workspace registration/inquiry intake.
3. Complete **Phase 5 (US3)** → Secure admin authentication, RBAC management, settings, and audit logs.
4. **STOP and VALIDATE**: Run `tests/security/public-exposure.test.ts`, `tests/integration/public-forms.test.ts`, and `tests/security/auth-rbac.test.ts`.

### Incremental Delivery (Control Plane Operations)
5. **US4 (P2)** → `sys_admin` idempotent registration approval + tenant lifecycle.
6. **US5 (P2)** → Product/plan versioning + centralized `resolveTenantEntitlements`.
7. **US6 (P3)** → Subscriptions, immutable invoices, credit notes, PDFs, payments & webhooks.
8. **US7 (P3)** → Built-in shipping usage metering, packages, alerts & overages.
9. **US8 (P4)** → Support SLA ticketing, inquiries, Realtime notifications, executive KPI dashboard.
10. **Phase 11** → Background jobs (`pg_cron`/`pgmq`), full RLS security suite, Docker/Coolify runbook.
