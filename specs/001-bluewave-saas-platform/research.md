# Architectural Research & Technical Decisions: BlueWave Tech SaaS Platform & Control Plane

**Branch**: `001-bluewave-saas-platform`  
**Date**: 2026-11-30  
**Related**: [spec.md](file:///e:/web-projects/web-mobile-work-apps/inventory_marketplace/inv_pos_landing_owner/specs/001-bluewave-saas-platform/spec.md) | [phase0-architecture.md](file:///e:/web-projects/web-mobile-work-apps/inventory_marketplace/inv_pos_landing_owner/specs/001-bluewave-saas-platform/phase0-architecture.md)

---

## 1. TanStack Start Full-Stack SSR Architecture

- **Decision**: Use TanStack Start (`@tanstack/react-start`) on Vite + React 19 + TanStack Router with `@tailwindcss/vite`, placing `tanstackStart()` before `viteReact()` in `vite.config.ts` and `resolve: { tsconfigPaths: true }`. Use `createServerFn` + `createMiddleware` for typed RPC mutations/queries, route `beforeLoad` / `loader` for SSR hydration and route guards, and `createFileRoute` `server.handlers` for HTTP webhook, usage ingestion, PDF download, `robots.txt`, `sitemap.xml`, and health endpoints.
- **Rationale**: Official TanStack Start patterns provide end-to-end type safety across SSR loaders, server functions, and client TanStack Query caches without maintaining a separate Express/Fastify backend. Placing `server.handlers` on file routes handles raw HTTP payloads (Stripe webhook signatures, PDF streams, XML sitemaps) cleanly.
- **Alternatives considered**: Separate Node/Express API server (rejected—doubles deployment surface and loses integrated SSR route loader type inference); Next.js App Router (rejected—specification explicitly mandates TanStack Start + TanStack Router).

---

## 2. Supabase SSR Cookie Session & Server-Only Privileged Client

- **Decision**: Use `@supabase/ssr` Overload 1 (`getAll` / `setAll`) inside `createServerClient<Database, 'bluewave_core'>` wired to `@tanstack/react-start/server`'s `getCookies` and `setCookie` helpers (cookies configured `httpOnly`, `sameSite: 'lax'`, `secure` in production). Maintain a separate server-only service-role client (`createClient` with `SUPABASE_SERVICE_ROLE_KEY`, `persistSession: false`, `autoRefreshToken: false`) restricted to `src/server/` modules and invoked only after `authMiddleware` + `requirePermission` checks (or verified webhook/API-key verification). Remediate `.env` by migrating `VITE_SUPABASE_SECRET_KEY` to `SUPABASE_SERVICE_ROLE_KEY` and adding startup Zod validation that rejects any `VITE_*SECRET*` or `VITE_*SERVICE_ROLE*` variables while accepting `VITE_SUPABASE_KEY` (preserving existing `.env` compatibility alongside `VITE_SUPABASE_ANON_KEY`).
- **Rationale**: Vite inlines all `VITE_*` variables into client JS bundles; keeping `VITE_SUPABASE_SECRET_KEY` would leak root DB credentials to browsers. Using `@supabase/ssr` `getAll`/`setAll` ensures seamless SSR cookie-based authentication without deprecated `get`/`set`/`remove` APIs.
- **Alternatives considered**: Client-only `localStorage` tokens (rejected—breaks SSR route guards and exposes tokens to XSS); direct `pg` queries bypassing Supabase Auth context (rejected—loses Supabase RLS user JWT enforcement).

---

## 3. Dedicated `bluewave_core` Schema & PostgREST Isolation

- **Decision**: Create all control-plane tables (~115 tables), functions, triggers, and read-only views inside a dedicated PostgreSQL schema `bluewave_core` using `uuid` primary keys, leaving all 278 existing `public` operational tables (`public._prisma_migrations`, `companies`, `products`, `roles`, `permissions`, `shipments`, etc.) completely untouched. Expose `bluewave_core` in PostgREST (`PGRST_DB_SCHEMAS=public,graphql_public,bluewave_core`), enable `FORCE ROW LEVEL SECURITY` on every table in `bluewave_core`, revoke all `anon` and `authenticated` privileges on sensitive base tables, and grant `SELECT` to `anon` strictly on three curated views (`v_public_products`, `v_public_plans`, `v_public_customers`). Link operational workspaces loosely via `bluewave_core.tenant_deployments`.
- **Rationale**: Prevents any naming or primary-key (`uuid` vs `bigint`/`smallint`) collision with the existing Prisma-managed Inventory/POS database while keeping both local Docker Supabase (`5433/inventory`) and Cloud Supabase (`eeevwjubovrfdjdosdnp`) 100% safe and non-destructive.
- **Alternatives considered**: Adding tables to `public` with `bw_` prefixes (rejected—violates strict control-plane vs. tenant-data separation and risks Prisma schema drift); deploying a separate PostgreSQL cluster (rejected—spec mandates using the existing Supabase project and `bluewave_core` schema).

---

## 4. Identity Separation & Dual-Layer RBAC

- **Decision**: Enforce two independent authorization gates on every admin route and server action:
  1. **Identity Isolation**: Require a valid Supabase Auth session (`auth.users.id`) **AND** an active matching record in `bluewave_core.platform_users` (`is_active = true`, `status = 'active'`) with at least one assigned `platform_roles` entry. The 92+ existing operational tenant users in `auth.users` lack `platform_users` rows and are immediately routed to `/unauthorized`.
  2. **Dual-Layer Permission Check**: Server middleware (`requirePermission('<module>.<action>')`) validates effective permissions (`platform_role_permissions` merged with `platform_user_permission_overrides`), and PostgreSQL RLS policies independently call `bluewave_core.has_platform_permission('<module>.<action>')`. `registrations.approve` and `registrations.reject` are granted exclusively to `sys_admin` and explicitly withheld from `app_owner`.
- **Rationale**: Defense-in-depth guarantees that even if a frontend UI control is bypassed or an authenticated tenant user obtains a valid JWT, neither server functions nor database queries permit unauthorized access.
- **Alternatives considered**: Storing platform roles solely in `auth.users.app_metadata` (rejected—cannot support dynamic role-permission matrices, per-user overrides, or relational audit trails); frontend-only route guards (rejected—insecure).

---

## 5. Transactional Idempotent Approval & Financial Immutability

- **Decision**:
  - Implement registration approval inside a single PostgreSQL `SECURITY DEFINER` RPC (`bluewave_core.approve_tenant_registration`) that acquires a `SELECT ... FOR UPDATE` row lock on `tenant_registration_requests`, returns the existing provisioned outcome idempotently if already `approved` (`approved_tenant_id IS NOT NULL`), and atomically creates the `tenants` row, `tenant_settings`, `tenant_contacts` (primary owner), `tenant_business_activities`, `tenant_onboarding_steps`, `tenant_deployments`, `billing_customers`, initial `subscriptions` (trial or active per `platform_settings`), `notification_events`, and `platform_audit_logs`.
  - Enforce financial and audit immutability with PostgreSQL `BEFORE UPDATE OR DELETE` triggers (`prevent_finalized_mutation()`) on `platform_audit_logs`, all `*_history` tables, finalized `invoices` (once `status <> 'draft'`, allowing only controlled status/paid-amount updates via server billing transitions while blocking line/price/tax/currency edits), `invoice_lines`, `invoice_line_taxes`, `credit_notes`, `credit_note_lines`, `payments`, `payment_transactions`, `payment_allocations`, and `refunds`.
- **Rationale**: Prevents race-condition duplicate tenants when two admins click approve concurrently and guarantees accounting-grade immutability after invoice finalization.
- **Alternatives considered**: Application-level multi-step inserts without DB row locks (rejected—vulnerable to partial failures and concurrent duplicate creation); soft warnings in UI only for invoice edits (rejected—does not protect financial integrity at DB level).

---

## 6. Centralized Entitlement Resolution

- **Decision**: Implement `resolveTenantEntitlements(tenantId)` in `src/server/entitlements.ts` backed by a consistent DB helper (`bluewave_core.resolve_tenant_entitlements(uuid)`) that evaluates: (1) tenant lifecycle status (`trial`, `active`, `past_due` within grace), (2) active/trialing subscription and pinned `plan_version_id`, (3) `plan_features` and `plan_limits`, (4) active `subscription_items` / `tenant_addons`, and (5) active `tenant_entitlement_overrides` where `revoked_at IS NULL AND starts_at <= now() AND (expires_at IS NULL OR expires_at > now())`. Persist computed snapshots into `tenant_entitlements` for fast read access while keeping live timestamp evaluation for expiration accuracy, and expose read-only entitlement summaries to frontend hooks so UI and server share identical rules.
- **Rationale**: Eliminates duplicated feature checks across modules and ensures expired temporary overrides stop granting access instantaneously without needing a batch cleanup sweep first.
- **Alternatives considered**: Static plan-name `switch` statements in code (rejected—explicitly forbidden by spec); cron-only override revocation (rejected—leaves a window where expired overrides remain active).

---

## 7. Usage Metering & Provider-Independent Payment Abstraction

- **Decision**:
  - **Usage Metering**: Route all billable shipping/order/tracking events through `record_usage_event()` backed by `UNIQUE(tenant_id, metric_id, idempotency_key)` on `bluewave_core.usage_events`. Track included monthly allowances, prepaid `tenant_usage_packages` balances (`tenant_usage_balances` + ledger `tenant_usage_transactions`), threshold alerts (`usage_alerts`), and postpaid `usage_overages` / `usage_aggregations` per billing period.
  - **Payments**: Define a `PaymentProviderAdapter` TypeScript interface in `src/server/payments/adapter.ts` with two launch implementations: `ManualBankTransferAdapter` (offline/manual settlement & reconciliation) and `StripePaymentAdapter` (card checkout/intents, HMAC-SHA256 webhook signature verification, refunds). Persist all incoming webhooks in `payment_webhook_events` with `UNIQUE(provider_id, external_event_id)` before transactional allocation via `payment_allocations`.
- **Rationale**: Guarantees zero double-billing under network retries, decouples subscription state from any single payment processor, and prevents storing raw card data.
- **Alternatives considered**: Direct Stripe SDK calls embedded in subscription handlers (rejected—tightly couples business logic to one gateway); trusting client redirect `?success=true` callbacks (rejected—security vulnerability).

---

## 8. Background Jobs & Automation (`pg_cron` + `pgmq` + Server Workers)

- **Decision**: Use existing PostgreSQL extensions `pg_cron` (1.6.4) and `pgmq` (1.5.1) paired with a `POST /api/jobs/run` server route (secured by a server-only `JOB_RUNNER_SECRET`) and tracked in `bluewave_core.background_jobs` and `bluewave_core.background_job_runs` (with idempotency keys, retry counts, backoff, and failure logs). Covers trial expiration, subscription renewals, invoice generation, payment retries, grace period expiration, tenant suspension, usage aggregation, usage alerts, email notification delivery, registration notifications, and support SLA monitoring.
- **Rationale**: Zero reliance on browser timers; `pg_cron` and `pgmq` are already installed in the existing Supabase database, avoiding external Redis/BullMQ infrastructure dependencies in Phase 1 while keeping execution observable inside `bluewave_core`.
- **Alternatives considered**: Browser `setInterval` polling (rejected—explicitly forbidden); adding Redis + BullMQ workers immediately (rejected—unnecessary operational dependency when `pg_cron`/`pgmq` are built into Postgres).

---

## 9. Invoice PDF Generation & Public Form Protection

- **Decision**:
  - **Invoice PDFs**: Render print-ready invoice HTML templates on the server and generate downloadable PDFs via a lightweight server-side PDF generator (`@react-pdf/renderer` or `pdf-lib` with deterministic layout), archiving finalized PDFs in the private `bluewave-private-docs` Supabase Storage bucket (`billing_documents`) and streaming via `GET /api/invoices/$invoiceId/pdf` with signed/permission-checked access.
  - **Public Form Protection**: Protect `/request-workspace`, `/contact`, and `/auth/*` using a server-side sliding-window rate limiter keyed by IP + email hash, hidden honeypot + submission timing checks, and an optional pluggable CAPTCHA/Turnstile verifier controlled via env config.
- **Rationale**: Keeps PDF generation deterministic in Node.js without spawning heavy headless Chromium containers, and protects public acquisition endpoints from automated spam without blocking legitimate prospects.
- **Alternatives considered**: Puppeteer/Playwright HTML-to-PDF inside the web server container (rejected—heavy memory footprint in Docker/Coolify); unthrottled public forms (rejected—fails security requirement).

---

## 10. Resolution of Specification Clarifications (Default Planning Decisions)

The 3 `[NEEDS CLARIFICATION]` items from [spec.md](file:///e:/web-projects/web-mobile-work-apps/inventory_marketplace/inv_pos_landing_owner/specs/001-bluewave-saas-platform/spec.md) are resolved with the following reversible defaults so planning and modular architecture can proceed cleanly (and remain easily adjustable if overridden before Phase 1 coding):

1. **Q1 — Localization (`FR-001`)**: Launch in **English (`en`)** by default with an **i18n-ready & RTL-compatible architecture** (CSS logical properties `ms-*`/`me-*`/`ps-*`/`pe-*`, `dir` attribute support, `platform_settings.default_locale` / `supported_locales`, and optional `translations jsonb` metadata columns on public products/plans/services) so Arabic (`ar`, RTL) can be enabled cleanly via configuration without schema rewrites.
2. **Q2 — Workspace Provisioning Mode (`FR-010`)**: Support **configurable per-tenant deployment modes** via `bluewave_core.tenant_deployments` (`manual_pending`, `shared_schema`, `dedicated_db`), defaulting on `sys_admin` approval to **atomic control-plane tenant + onboarding workflow (`manual_pending`)** plus an explicit idempotent onboarding action/job to link or provision a `public.companies` workspace when `shared_schema` mode is selected.
3. **Q3 — Launch Payment Gateway & Billing Currency/Tax (`FR-024`)**: Enable **Manual / Bank Transfer** + a **Stripe reference adapter** behind `PaymentProviderAdapter`, with **multi-currency support (`USD` default)** and **configurable VAT/tax rates (`tax_jurisdictions` / `tax_rates`)** managed from `/admin/settings`.
