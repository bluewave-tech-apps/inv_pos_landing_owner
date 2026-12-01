# Phase 0 — Repository Inspection & Architecture Deliverable: BlueWave Tech SaaS Platform & Control Plane

**Branch**: `001-bluewave-saas-platform`  
**Date**: 2026-11-30  
**Status**: Pending Architecture Review & Clarification Sign-Off  
**Related Spec**: [spec.md](file:///e:/web-projects/web-mobile-work-apps/inventory_marketplace/inv_pos_landing_owner/specs/001-bluewave-saas-platform/spec.md)

---

## 1. Repository Inspection Report

### 1.1 Workspace State
- **Root Path**: `e:\web-projects\web-mobile-work-apps\inventory_marketplace\inv_pos_landing_owner`
- **Git Status**: Initialized repository on `master` (branched to `001-bluewave-saas-platform` for Spec-Kit), 1 base commit (`5212269 Initial commit from Specify template`), untracked `.specify/init-options.json`.
- **Application Codebase**: **Greenfield** — there is currently NO `package.json`, NO `tsconfig.json`, NO `src/` directory, NO `supabase/` directory, NO Prisma schema, and NO existing application source code or tests.
- **Existing Directories & Files**:
  - `.specify/` — Spec-Kit `0.5.1.dev0` (`branch_numbering: "sequential"`, PowerShell helper scripts, templates, untouched `.specify/memory/constitution.md`, no `.specify/extensions.yml`).
  - `.agent/skills/speckit-*` — Spec-Kit workflow skills.
  - `design-md/` — Design system reference library (Stripe, Linear, Vercel, Supabase, Raycast, Notion, etc.) usable as UI aesthetic inspiration.
  - `.env`, `.env.example`, `.env.production` — Environment files carried over from the operational Inventory/POS Supabase/Fleetbase environment.

### 1.2 Environment Variable Audit (No Secrets Logged)
| File | Variables Found | Observations & Required Action |
|---|---|---|
| `.env` (Local Dev) | `VITE_SUPABASE_URL="http://localhost:8001"`, `VITE_SUPABASE_KEY`, **`VITE_SUPABASE_SECRET_KEY`**, `VITE_GOOGLE_MAPS_APIKEY`, `DATABASE_URL` (`localhost:5433/inventory`), `DIRECT_URL` (`localhost:5433/inventory`), `PORT=3055`, `NODE_ENV="development"`, `VITE_FLEETBASE_KEY`, `INTEGRATION_ENCRYPTION_KEY` | **CRITICAL SECURITY RISK**: `VITE_SUPABASE_SECRET_KEY` uses the `VITE_` prefix, which exposes the service-role key to Vite client bundles! Must migrate to server-only `SUPABASE_SERVICE_ROLE_KEY` before Phase 1 build. Also uses `VITE_SUPABASE_KEY` instead of `VITE_SUPABASE_ANON_KEY`; env loader must support `VITE_SUPABASE_KEY` (preserving existing `.env`) and optionally accept `VITE_SUPABASE_ANON_KEY`. |
| `.env.example` | `VITE_SUPABASE_URL`, `VITE_SUPABASE_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL`, `DIRECT_URL`, `PORT=3000`, `NODE_ENV`, `INTEGRATION_ENCRYPTION_KEY`, `VITE_FLEETBASE_CONSOLE_URL` | Already uses server-only `SUPABASE_SERVICE_ROLE_KEY`. |
| `.env.production` | `VITE_SUPABASE_URL="https://eeevwjubovrfdjdosdnp.supabase.co"`, `VITE_SUPABASE_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL` (pooler `:6543`), `DIRECT_URL` (`:5432`), `PG_SSL*`, `INTEGRATION_ENCRYPTION_KEY`, `INTEGRATION_ENCRYPTION_KEY_VERSION`, `BANKING_ENCRYPTION_KEY`, `FLEETBASE_HOST`, `FLEETBASE_WEBHOOK_SECRET`, `VITE_FLEETBASE_KEY`, `APP_URL`, `RUN_MIGRATIONS`, `CSP_EXTRA_CONNECT_SRC` | Targets Supabase Cloud project `eeevwjubovrfdjdosdnp` (`inv_pos_local`, `eu-west-1`). Keep `SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL`, `DIRECT_URL`, encryption keys, and `FLEETBASE_WEBHOOK_SECRET` strictly server-only. |

### 1.3 Host Tooling & Technology Stack Alignment
- **Installed on host**: `node`, `pnpm`, `docker` (with running local Supabase + Fleetbase containers). `psql` is not on host PATH, but PostgreSQL 17 is accessible via `docker exec supabase-inventory-db psql -U postgres -d inventory`.
- **Stack Decision & Rule Reconciliation**:
  - **Framework & Routing**: TanStack Start + TanStack Router + strict TypeScript + `pnpm`.
  - **UI & Motion**: shadcn/ui + Tailwind CSS v4 + Lucide React + Framer Motion + Sonner + Recharts + `date-fns`.
  - **State, Forms, Validation & Tables**: Zustand (client UI state only) + TanStack Query (server state) + TanStack Table + React Hook Form + Zod.
  - **Data Access**: Official Supabase SSR / Server Client (`@supabase/ssr` + `@supabase/supabase-js`) with generated TypeScript types from `bluewave_core` + versioned SQL migrations (`supabase/migrations/`), rather than introducing Prisma against `public` where the operational app already owns `public._prisma_migrations`.
  - **Testing**: Vitest (unit, business logic, entitlement, billing, RBAC, and integration/RLS tests).

---

## 2. Current Database Inspection Report

### 2.1 Local Supabase (Docker) & Cloud Supabase (`eeevwjubovrfdjdosdnp`)
- **Local DB Container**: `supabase-inventory-db` (`supabase/postgres:17.6.1.136`) on `localhost:5433`, database `inventory`, alongside `supabase-inventory-kong` (`:8001`), `supabase-inventory-rest` (`postgrest/postgrest:v14.12`), `supabase-inventory-auth` (`gotrue:v2.189.0`), `supabase-inventory-storage`, `supabase-inventory-realtime`, `supabase-inventory-pooler`, `supabase-inventory-edge-functions`, `supabase-inventory-studio`, and local Fleetbase stacks (`fleetbase-app-*` on `:4200`/`:8000` and `fleetbase-prod-*` on `:4280`/`:8088`).
- **Cloud DB**: Project `eeevwjubovrfdjdosdnp` (`inv_pos_local`, region `eu-west-1`, status `ACTIVE_HEALTHY`, Postgres `17.12.0.000`).
- **Existing Schemas**: `public`, `auth`, `storage`, `realtime`, `supabase_functions`, `vault`, `cron`, `net`, `graphql`, `graphql_public`, `extensions`, `_realtime`, `pgmq`. **`bluewave_core` does NOT exist in either local or cloud.**
- **Existing `public` Schema**: Contains **278 operational tables** managed by Prisma (`public._prisma_migrations` has **66 rows locally** and **62 rows on cloud** — a 4-migration drift to note, though our work will not touch `public`).
- **Key Existing `public` Tables & Row Counts (Local)**:
  - `companies` (12 rows, `bigint` PK), `countries` (8 rows, `smallint` PK), `currencies` (8 rows, `smallint` PK), `business_activities` (7 rows, `smallint` PK), `company_business_activities` (3 rows)
  - `roles` (49 rows), `permissions` (625 rows), `role_permissions` (2832 rows), `modules` (28 rows), `screens` (181 rows)
  - `taxes` (1 row), `tax_rates` (2 rows), `app_notifications` (69 rows), `security_audit_logs` (599 rows)
  - `users` (0 rows, `text` PK), `shipments` (0 rows), plus full inventory, POS, purchasing, sales, customer, refund, fulfillment, and sales-channel schemas.
- **Auth & Storage**:
  - `auth.users`: **92 existing users** locally (operational tenant users; 0 on cloud `eeevwjubovrfdjdosdnp` currently).
  - `storage.buckets`: 3 private buckets (`user_images`, `inventory-documents`, `customer-documents`) belonging to the operational app.
- **PostgREST Configuration**: `PGRST_DB_SCHEMAS=public,graphql_public`. `bluewave_core` is NOT exposed yet.
- **Extensions Installed (13)**: `btree_gist`, `hypopg`, `index_advisor`, `pg_cron` (1.6.4), `pg_graphql`, `pg_net` (0.20.3), `pg_stat_statements`, `pgcrypto`, `pgmq` (1.5.1), `plpgsql`, `supabase_vault`, `uuid-ossp`, `wrappers`.

### 2.2 Architectural Boundary Decision
The `public` schema belongs exclusively to the **Tenant Operational Business Data** (Inventory/POS/ERP). Creating `bluewave_core` as a completely isolated **Control Plane** schema with `uuid` primary keys prevents naming collisions with `public.products`, `public.roles`, `public.permissions`, `public.payment_methods`, `public.payment_transactions`, `public.payment_allocations`, `public.countries`, `public.currencies`, `public.business_activities`, `public.taxes`, etc. Cross-plane linking will occur strictly via a dedicated mapping table (`bluewave_core.tenant_deployments`) storing `deployment_mode`, optional `external_company_id` (`bigint`), and optional `database_ref` — never direct foreign keys from `public` operational tables into `bluewave_core` control-plane tables unless explicitly orchestrated during provisioning.

---

## 3. Proposed `bluewave_core` Schema

### 3.1 Global Standards
- **Schema**: `bluewave_core` (zero control-plane tables in `public`).
- **Primary Keys**: `uuid DEFAULT gen_random_uuid()` everywhere in `bluewave_core`.
- **Timestamps**: `timestamptz NOT NULL DEFAULT now()` for `created_at`, `updated_at` (with shared `bluewave_core.set_updated_at()` trigger), and lifecycle timestamps.
- **Money & Quantities**: `numeric(18,4)` for unit prices, taxes, discounts, invoice/payment totals, and usage rates; `char(3)` ISO currency codes + FK to `bluewave_core.currencies`.
- **Immutability**: Database `BEFORE UPDATE OR DELETE` triggers enforcing append-only behavior on `platform_audit_logs`, history tables, and finalized financial tables (`invoices` when `status <> 'draft'`, `invoice_lines`, `invoice_line_taxes`, `credit_notes`, `credit_note_lines`, `payments`, `payment_transactions`, `payment_allocations`, `refunds`).
- **Documentation**: `COMMENT ON TABLE` and `COMMENT ON COLUMN` on every table and column.
- **Storage Buckets**: Create dedicated control-plane buckets (`bluewave-public-assets` [public read, admin write] for product logos/screenshots/tenant public logos; `bluewave-private-docs` [private, signed URLs] for registration attachments, support attachments, billing PDFs, and tenant data exports).

### 3.2 Complete Table Registry (Grouped by Domain)

| Group | Tables (`bluewave_core.*`) | Purpose & Key Design Rules |
|---|---|---|
| **1. Schema & Settings** | `platform_settings` | Typed singleton/keyed configuration (platform name, logo, default currency, timezone, trial days, grace days, retry policy, cancellation policy, invoice due days/prefix, tax defaults, email config, usage billing policy) with check constraints. |
| **2. Geography & Currencies** | `countries`, `currencies`, `currency_rates` | Control-plane reference tables independent of `public` (`id uuid`, `iso2`, `iso3`, `code`, `symbol`, `decimal_places`, `is_active`). |
| **3. Platform Users & RBAC** | `platform_users`, `platform_roles`, `platform_permissions`, `platform_user_roles`, `platform_role_permissions`, `platform_user_permission_overrides`, `platform_modules`, `platform_screens` | `platform_users.auth_user_id` links `1:1` to `auth.users(id)`. Active status + role check isolates internal staff from the 92+ operational `auth.users`. Permissions follow `<module>.<action>`. |
| **4. Tenant Management** | `business_activities`, `tenants`, `tenant_settings`, `tenant_domains`, `tenant_metadata`, `tenant_status_history`, `tenant_onboarding_steps`, `tenant_deletion_requests`, `tenant_data_exports`, `tenant_contacts`, `tenant_business_activities`, `tenant_deployments` | `tenants` stores `tenant_code` (unique), `slug` (unique), `company_name`, `legal_name`, `status` (`pending`, `onboarding`, `trial`, `active`, `past_due`, `suspended`, `cancelled`, `archived`), `is_public_reference`, `public_reference_approved_at`, `public_reference_opted_out`, `owner_auth_user_id`, `country_id`, `default_currency_code`. `tenant_deployments` bridges to shared `public.companies(id)` or future separate DBs. |
| **5. Registration & Onboarding** | `tenant_registration_requests`, `tenant_registration_request_activities`, `tenant_registration_request_products`, `tenant_registration_request_history`, `tenant_registration_attachments` | Statuses: `pending`, `under_review`, `approved`, `rejected`, `cancelled`. `approved_tenant_id` unique nullable FK + transactional idempotency lock (`approve_tenant_registration` RPC) guarantees zero duplicate tenants. Rejection requires non-empty `rejection_reason`. |
| **6. Product Catalog** | `product_categories`, `products`, `product_modules`, `product_features`, `product_media`, `product_screenshots`, `product_versions`, `product_status_history`, `tenant_products`, `tenant_product_modules` | Statuses: `draft`, `published`, `coming_soon`, `maintenance`, `discontinued`. Supports standalone or bundled modules across the 8 initial BlueWave products. `is_public_visible`, `is_featured`, `display_order`. |
| **7. Features & Pricing** | `feature_categories`, `features`, `billing_intervals`, `usage_pricing_rules` (referenced across pricing & usage) | Dynamic catalog of boolean/numeric/metered features; zero hardcoded plan matrices. |
| **8. Plans & Versions** | `plans`, `plan_versions`, `plan_prices`, `plan_features`, `plan_limits`, `plan_addons`, `plan_addon_prices`, `plan_change_history` | Pricing changes create a new `plan_versions` row with `effective_from`, `apply_to_existing_subscribers` boolean, `is_public`, and immutable historical version retention. |
| **9. Subscriptions** | `subscriptions`, `subscription_items`, `subscription_history`, `subscription_changes`, `subscription_schedules`, `subscription_trials`, `subscription_cancellations`, `subscription_pauses`, `subscription_discounts` | Statuses: `incomplete`, `trialing`, `active`, `past_due`, `paused`, `unpaid`, `cancelled`, `expired`. Partial unique index enforces one primary subscription per tenant by default (`WHERE is_primary = true AND status IN ('incomplete','trialing','active','past_due','paused','unpaid')`). |
| **10. Entitlements** | `tenant_entitlements`, `tenant_entitlement_overrides`, `entitlement_history`, `tenant_addons` | Evaluates active subscription + plan version + `subscription_items` + `tenant_addons` + non-expired `tenant_entitlement_overrides` (`starts_at`, `expires_at`). Single server-side function `resolveTenantEntitlements(tenantId)`. |
| **11. Billing & Invoices** | `billing_customers`, `billing_profiles`, `invoice_sequences`, `invoices`, `invoice_lines`, `invoice_taxes`, `invoice_line_taxes`, `invoice_adjustments`, `credit_notes`, `credit_note_lines`, `invoice_events`, `billing_documents` | Invoice types: `subscription`, `renewal`, `addon`, `usage`, `one_time`, `adjustment`. Statuses: `draft`, `open`, `partially_paid`, `paid`, `overdue`, `void`, `uncollectible`. Immutability trigger blocks updates/deletes to finalized financial snapshots. |
| **12. Payments** | `payment_providers`, `payment_provider_accounts`, `payment_methods`, `tenant_payment_methods`, `payments`, `payment_transactions`, `payment_allocations`, `refunds`, `payment_webhook_events` | Provider-agnostic abstraction. `payment_webhook_events` enforces `UNIQUE(provider_id, external_event_id)` for webhook idempotency; `tenant_payment_methods` stores only tokenized/masked last4 metadata—never raw PAN/CVV. |
| **13. Usage & Metering** | `usage_metrics`, `usage_events`, `usage_records`, `usage_aggregations`, `usage_limits`, `usage_alerts`, `usage_overages`, `usage_pricing_rules`, `tenant_usage_balances`, `tenant_usage_packages`, `tenant_usage_transactions` | `usage_events` enforces `UNIQUE(tenant_id, metric_id, idempotency_key)` to guarantee zero duplicate billing on retries. Supports included allowances, prepaid packages, threshold alerts, and overage billing/blocking. |
| **14. Coupons & Discounts** | `coupons`, `coupon_redemptions` | Links to `subscription_discounts` and `invoices` with max-redemption and date-window checks. |
| **15. Tax Configuration** | `tax_jurisdictions`, `tax_rates` | Control-plane tax rules applied at invoice finalization and snapshotted onto `invoice_taxes` / `invoice_line_taxes`. |
| **16. Support & Inquiries** | `support_categories`, `support_priorities`, `support_sla_policies`, `support_tickets`, `support_ticket_messages`, `support_ticket_attachments`, `support_assignments`, `public_inquiries`, `inquiry_history` | Ticket statuses: `open`, `assigned`, `in_progress`, `waiting_for_customer`, `resolved`, `closed`. `support_ticket_messages.is_internal_note` boolean strictly filtered out of customer views/emails. |
| **17. Notifications** | `notification_templates`, `notification_channels`, `notification_events`, `notifications`, `notification_recipients`, `notification_delivery_logs`, `notification_preferences` | In-app Realtime + background email delivery tracking. |
| **18. Audit Logs** | `platform_audit_logs` | Append-only table recording `actor_platform_user_id`, `actor_role_code`, `action`, `module_code`, `entity_type`, `entity_id`, `ip_address`, `correlation_id`, `before_data`, `after_data`, `created_at`. |
| **19. Public Website & Jobs** | `public_site_settings`, `public_services`, `background_jobs`, `background_job_runs` | `public_services` drives the Services landing section; `background_jobs` + `background_job_runs` track idempotent cron/queue runs (`pg_cron` + `pgmq` + server workers). |
| **20. Public Read-Only Views** | `v_public_products`, `v_public_plans`, `v_public_customers` | `SECURITY INVOKER` or tightly column-scoped views exposing ONLY published products, active public plans/prices/features, and explicitly approved non-opted-out customer references (`tenant_code` omitted). |

---

## 4. Complete Modules & Screens Registry

| Module Code | Route | Screen Code | Access / Required Permission(s) | Data Pattern |
|---|---|---|---|---|
| `public` | `/` | `pub_home` | Public (Anon) | SSR Loader via `v_public_*` / server read fn |
| `public` | `/products` | `pub_products` | Public (Anon) | SSR Loader (`published` / `coming_soon` & visible only) |
| `public` | `/products/$slug` | `pub_product_detail` | Public (Anon) | SSR Loader (`v_public_products` + modules/media) |
| `public` | `/pricing` | `pub_pricing` | Public (Anon) | SSR Loader (`v_public_plans`, features, limits, usage rules) |
| `public` | `/services` | `pub_services` | Public (Anon) | SSR Loader (`public_services`) |
| `public` | `/about` | `pub_about` | Public (Anon) | SSR Loader (`public_site_settings`, `v_public_customers`) |
| `public` | `/contact` | `pub_contact` | Public (Anon) | Server Fn (`public_inquiries` + rate limit) |
| `public` | `/request-workspace` | `pub_request_workspace` | Public (Anon) | Server Fn (`tenant_registration_requests` + rate limit) |
| `auth` | `/auth/login` | `auth_login` | Public / Guest | Supabase SSR Auth |
| `auth` | `/auth/forgot-password` | `auth_forgot_password` | Public | Supabase Auth reset email |
| `auth` | `/auth/reset-password` | `auth_reset_password` | Recovery Session | Supabase Auth updateUser |
| `auth` | `/auth/verify-email` | `auth_verify_email` | Public | Supabase OTP / callback verification |
| `auth` | `/unauthorized` | `auth_unauthorized` | Authenticated (Non-Platform or Denied) | Static/Session guard feedback |
| `dashboard` | `/admin/dashboard` | `adm_dashboard` | `dashboard.view` | Server aggregated KPIs + date-range charts |
| `tenants` | `/admin/tenants` | `adm_tenants_list` | `tenants.view` | TanStack Query + TanStack Table |
| `tenants` | `/admin/tenants/$tenantId` | `adm_tenant_detail` | `tenants.view` (+ `tenants.update`, `tenants.suspend`) | Server Loader + Mutations |
| `tenants` | `/admin/tenants/$tenantId/subscription` | `adm_tenant_subscription` | `subscriptions.view` | Server Loader + Subscription actions |
| `tenants` | `/admin/tenants/$tenantId/usage` | `adm_tenant_usage` | `usage.view` | Usage balances, packages, alerts |
| `tenants` | `/admin/tenants/$tenantId/billing` | `adm_tenant_billing` | `invoices.view` | Tenant billing profile, invoices, payments |
| `registrations` | `/admin/registrations` | `adm_registrations_list` | `registrations.view` | Queue table with status filters |
| `registrations` | `/admin/registrations/$requestId` | `adm_registration_detail` | `registrations.view` (`registrations.approve` / `registrations.reject` for `sys_admin` only) | Transactional RPC approval/rejection |
| `products` | `/admin/products` | `adm_products_list` | `products.view` | Product catalog management |
| `products` | `/admin/products/$productId` | `adm_product_detail` | `products.view` / `products.update` | Modules, features, media, versions |
| `plans` | `/admin/plans` | `adm_plans_list` | `plans.view` | Plans & pricing overview |
| `plans` | `/admin/plans/$planId` | `adm_plan_detail` | `plans.view` / `plans.update` | Versioned pricing & feature matrix |
| `features` | `/admin/features` | `adm_features` | `features.view` / `features.manage` | Feature catalog & categories |
| `plans` | `/admin/addons` | `adm_addons` | `plans.view` / `plans.update` | Plan add-ons & pricing |
| `subscriptions` | `/admin/subscriptions` | `adm_subscriptions_list` | `subscriptions.view` | Active/trial/past_due subscriptions |
| `subscriptions` | `/admin/subscriptions/$subscriptionId` | `adm_subscription_detail` | `subscriptions.view` / `subscriptions.manage` | Lifecycle transitions, overrides |
| `invoices` | `/admin/invoices` | `adm_invoices_list` | `invoices.view` | Multi-currency invoice ledger |
| `invoices` | `/admin/invoices/$invoiceId` | `adm_invoice_detail` | `invoices.view` / `invoices.manage` | Immutable lines, taxes, credit notes, PDF |
| `payments` | `/admin/payments` | `adm_payments_list` | `payments.view` | Payments, manual entry, webhook log |
| `payments` | `/admin/payments/$paymentId` | `adm_payment_detail` | `payments.view` / `payments.refund` | Allocations, transactions, refunds |
| `usage` | `/admin/usage` | `adm_usage_overview` | `usage.view` | Shipping & metered consumption |
| `usage` | `/admin/usage/pricing` | `adm_usage_pricing` | `usage.manage` | Metric rates, included tiers, packages |
| `usage` | `/admin/usage/transactions` | `adm_usage_transactions` | `usage.view` | Event/transaction audit ledger |
| `support` | `/admin/support` | `adm_support_list` | `support.view` | SLA-tracked ticket queue |
| `support` | `/admin/support/$ticketId` | `adm_support_detail` | `support.view` / `support.manage` | Replies, internal notes, attachments |
| `inquiries` | `/admin/inquiries` | `adm_inquiries` | `inquiries.view` / `inquiries.manage` | Public sales/demo/contact leads |
| `notifications` | `/admin/notifications` | `adm_notifications` | `notifications.view` | In-app feed, templates, delivery logs |
| `rbac` | `/admin/platform-users` | `adm_platform_users` | `platform_users.view` / `platform_users.manage` | Internal staff directory & role assignment |
| `rbac` | `/admin/roles` | `adm_roles` | `roles.view` / `roles.manage` | Role definitions & permissions matrix |
| `rbac` | `/admin/permissions` | `adm_permissions` | `permissions.view` | Read-only catalog + user overrides |
| `settings` | `/admin/settings` | `adm_settings` | `settings.view` / `settings.update` | Typed platform, billing, email, public settings |
| `audit` | `/admin/audit-logs` | `adm_audit_logs` | `audit.view` | Immutable audit log explorer |
| `reports` | `/admin/reports` | `adm_reports` | `reports.view` | Revenue, MRR/ARR, churn, usage reports |

---

## 5. Complete RBAC Permissions Catalog

Permissions follow `<module>.<action>` and are verified on **both** TanStack Start server middleware/functions and PostgreSQL RLS/SECURITY DEFINER helpers.

| Permission Code | `sys_admin` | `app_owner` | `billing_manager` | `support_agent` | `sales_manager` | `auditor` |
|---|:---:|:---:|:---:|:---:|:---:|:---:|
| `dashboard.view` | Allow | Allow | Allow | Allow | Allow | Allow |
| `tenants.view` | Allow | Allow | Allow | Allow | Allow | Allow |
| `tenants.create` | Allow | — | — | — | — | — |
| `tenants.update` | Allow | Allow | — | — | — | — |
| `tenants.suspend` | Allow | Allow | — | — | — | — |
| `tenants.export` | Allow | — | — | — | — | Allow |
| `tenants.delete` | Allow | — | — | — | — | — |
| `registrations.view` | Allow | Allow | — | — | Allow | Allow |
| **`registrations.approve`** | **Allow** | **DENY** | **DENY** | **DENY** | **DENY** | **DENY** |
| **`registrations.reject`** | **Allow** | **DENY** | **DENY** | **DENY** | **DENY** | **DENY** |
| `products.view` | Allow | Allow | Allow | Allow | Allow | Allow |
| `products.create` / `products.update` | Allow | Allow | — | — | — | — |
| `plans.view` | Allow | Allow | Allow | — | Allow | Allow |
| `plans.create` / `plans.update` | Allow | Allow | — | — | — | — |
| `features.view` | Allow | Allow | — | — | Allow | Allow |
| `features.enable` / `features.disable` / `features.override` | Allow | Allow | — | — | — | — |
| `subscriptions.view` | Allow | Allow | Allow | Allow | Allow | Allow |
| `subscriptions.manage` | Allow | Allow | Allow | — | Allow (trial/quote) | — |
| `invoices.view` | Allow | Allow | Allow | — | — | Allow |
| `invoices.create` / `invoices.finalize` / `invoices.void` / `credit_notes.issue` | Allow | Allow | Allow | — | — | — |
| `payments.view` | Allow | Allow | Allow | — | — | Allow |
| `payments.record` / `payments.reconcile` | Allow | Allow | Allow | — | — | — |
| `payments.refund` | Allow | — | Allow | — | — | — |
| `usage.view` | Allow | Allow | Allow | Allow | Allow | Allow |
| `usage.manage` / `usage.adjust` | Allow | Allow | Allow | — | — | — |
| `support.view` | Allow | Allow | — | Allow | — | Allow |
| `support.manage` / `support.internal_notes` | Allow | Allow | — | Allow | — | — |
| `inquiries.view` | Allow | Allow | — | Allow | Allow | Allow |
| `inquiries.manage` | Allow | Allow | — | Allow | Allow | — |
| `notifications.view` / `notifications.manage` | Allow | Allow | Allow | Allow | Allow | View |
| `platform_users.view` / `roles.view` / `permissions.view` | Allow | View | — | — | — | View |
| `platform_users.manage` / `roles.manage` / `permissions.override` | Allow | — | — | — | — | — |
| `settings.view` / `settings.update` | Allow | View | — | — | — | View |
| `audit.view` | Allow | — | — | — | — | Allow |
| `reports.view` | Allow | Allow | Allow | — | Allow | Allow |

---

## 6. Database ERD & Relationships

```mermaid
erDiagram
    AUTH_USERS ||--o| PLATFORM_USERS : "maps 1:1"
    PLATFORM_USERS ||--o{ PLATFORM_USER_ROLES : "assigned"
    PLATFORM_ROLES ||--o{ PLATFORM_USER_ROLES : "has"
    PLATFORM_ROLES ||--o{ PLATFORM_ROLE_PERMISSIONS : "grants"
    PLATFORM_PERMISSIONS ||--o{ PLATFORM_ROLE_PERMISSIONS : "in"
    PLATFORM_USERS ||--o{ PLATFORM_USER_PERMISSION_OVERRIDES : "overrides"

    TENANT_REGISTRATION_REQUESTS ||--o| TENANTS : "approves into"
    TENANT_REGISTRATION_REQUESTS ||--o{ TENANT_REGISTRATION_REQUEST_ACTIVITIES : "selects"
    TENANT_REGISTRATION_REQUESTS ||--o{ TENANT_REGISTRATION_REQUEST_PRODUCTS : "requests"

    TENANTS ||--|| TENANT_SETTINGS : "has"
    TENANTS ||--o{ TENANT_DOMAINS : "owns"
    TENANTS ||--o{ TENANT_CONTACTS : "has"
    TENANTS ||--o{ TENANT_STATUS_HISTORY : "logs"
    TENANTS ||--o{ TENANT_ONBOARDING_STEPS : "tracks"
    TENANTS ||--o{ TENANT_BUSINESS_ACTIVITIES : "categorized by"
    BUSINESS_ACTIVITIES ||--o{ TENANT_BUSINESS_ACTIVITIES : "assigned to"
    TENANTS ||--o{ TENANT_DEPLOYMENTS : "provisioned to"

    PRODUCT_CATEGORIES ||--o{ PRODUCTS : "groups"
    PRODUCTS ||--o{ PRODUCT_MODULES : "contains"
    PRODUCTS ||--o{ PRODUCT_VERSIONS : "releases"
    TENANTS ||--o{ TENANT_PRODUCTS : "licensed"

    PLANS ||--o{ PLAN_VERSIONS : "versioned as"
    PLAN_VERSIONS ||--o{ PLAN_PRICES : "priced by"
    PLAN_VERSIONS ||--o{ PLAN_FEATURES : "includes"
    PLAN_VERSIONS ||--o{ PLAN_LIMITS : "caps"
    FEATURES ||--o{ PLAN_FEATURES : "configured in"
    PLANS ||--o{ PLAN_ADDONS : "offers"

    TENANTS ||--o{ SUBSCRIPTIONS : "subscribes"
    PLAN_VERSIONS ||--o{ SUBSCRIPTIONS : "governs"
    SUBSCRIPTIONS ||--o{ SUBSCRIPTION_ITEMS : "lines"
    TENANTS ||--o{ TENANT_ENTITLEMENTS : "resolved"
    TENANTS ||--o{ TENANT_ENTITLEMENT_OVERRIDES : "temporary grants"

    TENANTS ||--|| BILLING_CUSTOMERS : "billed as"
    BILLING_CUSTOMERS ||--o{ INVOICES : "receives"
    SUBSCRIPTIONS ||--o{ INVOICES : "generates"
    INVOICES ||--o{ INVOICE_LINES : "itemizes"
    INVOICES ||--o{ CREDIT_NOTES : "credited by"
    INVOICES ||--o{ PAYMENT_ALLOCATIONS : "settled by"
    PAYMENTS ||--o{ PAYMENT_ALLOCATIONS : "applies to"
    PAYMENTS ||--o{ REFUNDS : "refunded via"

    USAGE_METRICS ||--o{ USAGE_EVENTS : "meters"
    TENANTS ||--o{ USAGE_EVENTS : "emits"
    TENANTS ||--o{ TENANT_USAGE_BALANCES : "tracks"
    TENANTS ||--o{ USAGE_AGGREGATIONS : "summarizes"

    TENANTS ||--o{ SUPPORT_TICKETS : "opens"
    SUPPORT_TICKETS ||--o{ SUPPORT_TICKET_MESSAGES : "threads"
    PLATFORM_USERS ||--o{ PLATFORM_AUDIT_LOGS : "audited in"
```

---

## 7. Migration Execution Plan

All migrations will live in `supabase/migrations/` using sequential timestamps (`0001`–`0020`), executed incrementally and non-destructively (never touching `public._prisma_migrations` or existing operational tables):

1. `0001_schema_and_platform_settings.sql` — `CREATE SCHEMA IF NOT EXISTS bluewave_core;`, shared `set_updated_at()` & `prevent_mutation()` trigger functions, `platform_settings`.
2. `0002_countries_and_currencies.sql` — `countries`, `currencies`, `currency_rates`.
3. `0003_platform_users_and_rbac.sql` — `platform_modules`, `platform_screens`, `platform_roles`, `platform_permissions`, `platform_users`, `platform_user_roles`, `platform_role_permissions`, `platform_user_permission_overrides`.
4. `0004_tenant_management.sql` — `business_activities`, `tenants`, `tenant_settings`, `tenant_domains`, `tenant_metadata`, `tenant_status_history`, `tenant_onboarding_steps`, `tenant_deletion_requests`, `tenant_data_exports`, `tenant_contacts`, `tenant_business_activities`, `tenant_deployments`.
5. `0005_registration_and_onboarding.sql` — `tenant_registration_requests`, `tenant_registration_request_activities`, `tenant_registration_request_products`, `tenant_registration_request_history`, `tenant_registration_attachments`.
6. `0006_product_catalog.sql` — `product_categories`, `products`, `product_modules`, `product_features`, `product_media`, `product_screenshots`, `product_versions`, `product_status_history`, `tenant_products`, `tenant_product_modules`.
7. `0007_features_and_pricing_catalog.sql` — `feature_categories`, `features`, `billing_intervals`.
8. `0008_plans_and_plan_versions.sql` — `plans`, `plan_versions`, `plan_prices`, `plan_features`, `plan_limits`, `plan_addons`, `plan_addon_prices`, `plan_change_history`.
9. `0009_subscriptions.sql` — `subscriptions`, `subscription_items`, `subscription_history`, `subscription_changes`, `subscription_schedules`, `subscription_trials`, `subscription_cancellations`, `subscription_pauses`, `subscription_discounts`.
10. `0010_entitlements.sql` — `tenant_entitlements`, `tenant_entitlement_overrides`, `entitlement_history`, `tenant_addons`.
11. `0011_billing_and_invoices.sql` — `billing_customers`, `billing_profiles`, `invoice_sequences`, `invoices`, `invoice_lines`, `invoice_taxes`, `invoice_line_taxes`, `invoice_adjustments`, `credit_notes`, `credit_note_lines`, `invoice_events`, `billing_documents`.
12. `0012_payments.sql` — `payment_providers`, `payment_provider_accounts`, `payment_methods`, `tenant_payment_methods`, `payments`, `payment_transactions`, `payment_allocations`, `refunds`, `payment_webhook_events`.
13. `0013_usage_and_metering.sql` — `usage_metrics`, `usage_pricing_rules`, `usage_events`, `usage_records`, `usage_aggregations`, `usage_limits`, `usage_alerts`, `usage_overages`, `tenant_usage_balances`, `tenant_usage_packages`, `tenant_usage_transactions`.
14. `0014_coupons_and_discounts.sql` — `coupons`, `coupon_redemptions`.
15. `0015_tax_configuration.sql` — `tax_jurisdictions`, `tax_rates`.
16. `0016_support_and_inquiries.sql` — `support_categories`, `support_priorities`, `support_sla_policies`, `support_tickets`, `support_ticket_messages`, `support_ticket_attachments`, `support_assignments`, `public_inquiries`, `inquiry_history`.
17. `0017_notifications.sql` — `notification_templates`, `notification_channels`, `notification_events`, `notifications`, `notification_recipients`, `notification_delivery_logs`, `notification_preferences`.
18. `0018_audit_logs.sql` — `platform_audit_logs` + append-only immutability trigger.
19. `0019_public_site_and_jobs.sql` — `public_site_settings`, `public_services`, `background_jobs`, `background_job_runs`, storage buckets (`bluewave-public-assets`, `bluewave-private-docs`).
20. `0020_indexes_functions_rls_and_grants.sql` — Composite indexes, transactional RPCs (`approve_tenant_registration`, `resolve_tenant_entitlements`, `record_usage_event`, `finalize_invoice`), `has_platform_permission(text)`, RLS enablement on every `bluewave_core` table, zero anon grants on sensitive tables, `v_public_products`, `v_public_plans`, `v_public_customers`, and PostgREST exposure configuration (`ALTER ROLE authenticator SET pgrst.db_schemas` / Docker `PGRST_DB_SCHEMAS` + Cloud API schema setting).
21. **Seed & Typegen**: Idempotent seed SQL (`supabase/seed.sql`) for the 6 roles, permission catalog, modules/screens, 8 products, billing intervals, shipping usage metrics, and default settings, followed by `supabase gen types typescript --schema bluewave_core > src/types/database.types.ts`.

---

## 8. Implementation Phases (Phases 0–10)

- **Phase 0 (Current)**: Repository & DB inspection, specification (`spec.md`), and full architecture deliverable (`phase0-architecture.md`). *Gate*: User approves architecture and answers Q1–Q3.
- **Phase 1 — Foundation**: Initialize TanStack Start, TypeScript strict config, Tailwind v4, shadcn/ui, Zod env validation (fixing `VITE_SUPABASE_SECRET_KEY`), Supabase SSR/server clients, error boundaries, and public/admin layout shells.
- **Phase 2 — Public Website**: Homepage, `/products`, `/products/$slug`, `/pricing`, `/services`, `/about`, `/contact`, `/request-workspace`, SEO/OG metadata, `robots.txt`, `sitemap.xml`, rate-limited public forms.
- **Phase 3 — Admin Auth & RBAC**: Login/forgot/reset/verify screens, server session guard verifying active `platform_users`, permission-gated dynamic sidebar, `/admin/platform-users`, `/admin/roles`, `/admin/permissions`, `/admin/audit-logs`, `/admin/settings`.
- **Phase 4 — Tenant & Registration Management**: Registration queue, `sys_admin`-only transactional approval/rejection RPC, tenant CRUD, business activities, onboarding checklist, status history, public reference privacy controls.
- **Phase 5 — Products, Plans & Entitlements**: Product/module catalog, features/limits, versioned plans/prices, add-ons, centralized `resolveTenantEntitlements(tenantId)` and override management.
- **Phase 6 — Subscriptions & Billing**: Subscription lifecycle, renewals/proration/grace periods, billing profiles, itemized multi-currency invoices, immutability enforcement, credit notes, PDF generation.
- **Phase 7 — Payments & Usage Billing**: Provider-independent payment gateway abstraction, webhook signature verification & deduplication, allocations/refunds, shipping usage metering (`usage_events`), prepaid packages, alerts, and overages.
- **Phase 8 — Support & Notifications**: Public inquiries, support tickets with SLA & internal notes isolation, notification center (Realtime + email delivery queue).
- **Phase 9 — Dashboard & Analytics**: Live DB-computed KPIs (MRR, ARR, churn, revenue, overdue invoices, failed payments, usage revenue), charts, and date-ranged reports.
- **Phase 10 — Production Readiness**: Full Vitest suite (auth, RBAC, idempotency, billing immutability, usage, RLS isolation), security audit, performance tuning, backup & Coolify deployment runbook.

---

## 9. Missing Business Decisions & Architectural Risks

### 9.1 Architectural Risks & Mitigations
1. **`VITE_SUPABASE_SECRET_KEY` Exposure in `.env`**: Vite bundles every `VITE_*` variable into client JS. *Mitigation*: Remove/rename to `SUPABASE_SERVICE_ROLE_KEY` in `.env` and reject any `VITE_*SECRET*` or `VITE_*SERVICE_ROLE*` in startup Zod env validation.
2. **PostgREST Exposure & Anonymous Isolation**: Adding `bluewave_core` to `PGRST_DB_SCHEMAS` makes the schema reachable via REST unless restricted. *Mitigation*: Revoke all `anon` and `authenticated` privileges on `bluewave_core` base tables, enable RLS everywhere (`FORCE ROW LEVEL SECURITY`), and grant `SELECT` to `anon` ONLY on `v_public_products`, `v_public_plans`, and `v_public_customers` (or fetch via server functions).
3. **Shared `auth.users` Pool (92 Existing Users)**: Operational tenant users share the same Supabase Auth instance. *Mitigation*: Admin auth guard MUST verify an active row in `bluewave_core.platform_users` with at least one role; tenant users without this record are immediately rejected at `/unauthorized`.
4. **Local vs. Cloud `public` Migration Drift**: Local `public._prisma_migrations` has 66 rows vs. cloud's 62. *Mitigation*: Keep `bluewave_core` migrations strictly separate in `supabase/migrations/` and bridge to `public.companies` only loosely via `tenant_deployments` without altering `public` tables.
5. **Financial Immutability & Webhook/Usage Replay**: *Mitigation*: DB-level `BEFORE UPDATE OR DELETE` triggers on finalized invoices/payments + `UNIQUE(provider_id, external_event_id)` on webhooks + `UNIQUE(tenant_id, metric_id, idempotency_key)` on usage events.
6. **Background Job Execution**: Browser timers cannot drive renewals or billing. *Mitigation*: Combine PostgreSQL `pg_cron` + `pgmq` (already installed in local Supabase) with idempotent server job handlers tracked in `bluewave_core.background_jobs` / `background_job_runs`.

### 9.2 Missing Business Decisions (Clarifications Needed Before Phase 1 / `/speckit-plan`)
1. **Q1 (Localization — `FR-001`)**: Should the public website and admin portal launch in English only, or bilingual English + Arabic (LTR/RTL) from day one?
2. **Q2 (Tenant Provisioning on Approval — `FR-010`)**: When `sys_admin` approves a registration request, should it auto-provision a `public.companies` workspace immediately in the shared DB, create the control-plane tenant + onboarding steps for async/manual provisioning, or support configurable deployment modes (`shared_schema` vs `dedicated_db`)?
3. **Q3 (Launch Payment Gateway & Billing Currency/Tax — `FR-024`)**: Which primary payment gateway(s) (e.g., Stripe, Paymob/Moyasar/HyperPay, or manual bank transfer only first) and default currency/tax regime (e.g., USD, SAR, EGP, VAT) should be enabled at initial launch?
