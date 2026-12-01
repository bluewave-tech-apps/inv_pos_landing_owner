# Implementation Plan: BlueWave Tech SaaS Platform & Control Plane

**Branch**: `001-bluewave-saas-platform` | **Date**: 2026-11-30 | **Spec**: [spec.md](file:///e:/web-projects/web-mobile-work-apps/inventory_marketplace/inv_pos_landing_owner/specs/001-bluewave-saas-platform/spec.md)  
**Input**: Feature specification from `/specs/001-bluewave-saas-platform/spec.md` and Phase 0 inspection from `/specs/001-bluewave-saas-platform/phase0-architecture.md`.

## Summary

Build **BlueWave Tech Apps**, a modular TanStack Start full-stack SaaS platform and centralized control plane comprising:
1. A data-driven, SEO-optimized **Public Website** showcasing BlueWave Tech products (Inventory, POS, ERP, Built-in Shipping & Delivery, Clinic, Gym, Property, Real Estate), dynamic versioned pricing plans, services, approved public customer references, contact inquiries, and workspace registration requests.
2. A permission-governed **Internal Administration Portal** for `sys_admin`, `app_owner`, `billing_manager`, `support_agent`, `sales_manager`, and `auditor` roles backed by an isolated `bluewave_core` PostgreSQL schema inside the existing Supabase project, strict RLS, centralized entitlement resolution (`resolveTenantEntitlements`), immutable invoicing/credit notes, provider-independent payments, idempotent shipping usage metering, support SLA tracking, real-time/email notifications, and live DB-computed KPI analytics.

## Technical Context

**Language/Version**: TypeScript 5.x (strict) on Node.js 22+  
**Primary Dependencies**: TanStack Start, TanStack Router, TanStack Query, TanStack Table, React 19, Tailwind CSS v4, shadcn/ui, @supabase/supabase-js, @supabase/ssr, Zustand, React Hook Form, Zod, Lucide React, Framer Motion, Recharts, Sonner, date-fns  
**Storage**: Supabase PostgreSQL 17 (isolated bluewave_core schema) + Supabase Storage (bluewave-public-assets, bluewave-private-docs)  
**Testing**: Vitest (unit, business logic, RBAC, entitlement, billing, usage, and RLS integration tests)  
**Target Platform**: Node.js SSR web server (Coolify / Docker) + modern desktop/mobile web browsers  
**Project Type**: Full-stack multi-module SaaS web application (Public Website + Internal Admin Control Plane)  
**Performance Goals**: SSR public landing LCP < 2.0s, zero CLS, admin data tables & KPI queries p95 < 400ms  
**Constraints**: Zero secret keys in client bundle; strict separation from 278 existing public operational tables; dual-layer server + Postgres RLS authorization; immutable financial & audit records; idempotent approvals, webhooks, and usage events  
**Scale/Scope**: 14 functional modules, ~115 bluewave_core tables + 3 public views, 45+ routes/screens, 6 RBAC roles

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

Note: `.specify/memory/constitution.md` is currently an unratified template. Therefore, governance gates are evaluated against the **Mandatory Development Rules**, **Security & Data Isolation**, **Database Standards**, and **Definition of Done** in the feature mandate plus global project rules:

| Gate | Pre-Design | Post-Design | Verification |
|---|---|---|---|
| **Repository & DB Non-Destructive Isolation** | PASS | PASS | Zero changes to existing 278 `public` tables or `public._prisma_migrations`; all control-plane tables isolated in `bluewave_core` with `tenant_deployments` bridge. |
| **Credential & Bundle Hygiene** | PASS | PASS | Identified `.env` `VITE_SUPABASE_SECRET_KEY` risk; plan mandates migrating to server-only `SUPABASE_SERVICE_ROLE_KEY` and startup Zod validation rejecting `VITE_*SECRET*`. |
| **Dual-Layer Auth & RBAC** | PASS | PASS | Server middleware (`authMiddleware` + `requirePermission`) + Postgres `has_platform_permission()` + `platform_users` isolation blocking 92+ operational `auth.users` from `/admin/*`. `registrations.approve`/`reject` locked to `sys_admin`. |
| **No Hardcoded Plans / Mock Data** | PASS | PASS | Dynamic `plans`, `plan_versions`, `features`, `resolveTenantEntitlements`, and live SQL KPI aggregations; zero mocked business logic. |
| **Financial & Usage Idempotency / Immutability** | PASS | PASS | DB `BEFORE UPDATE OR DELETE` triggers on finalized invoices/payments/audit logs; `UNIQUE` idempotency keys on `usage_events` and `payment_webhook_events`; `SELECT ... FOR UPDATE` in `approve_tenant_registration`. |
| **Package & Stack Compliance** | PASS | PASS | `pnpm`, `Vitest`, `shadcn/ui`, Tailwind v4, Zustand (UI state only), TanStack Query/Table/Router/Start, RHF + Zod, Lucide React, Framer Motion, Recharts, `date-fns`. |

## Project Structure

### Documentation (this feature)

```text
specs/001-bluewave-saas-platform/
├── spec.md                              # Stakeholder feature specification
├── phase0-architecture.md               # Repository/DB inspection + 9-part Phase 0 architecture
├── research.md                          # Phase 0 architectural & technical decisions
├── data-model.md                        # Complete bluewave_core schema, state machines & RLS
├── quickstart.md                        # Local & production setup, migrations, typegen & tests
├── checklists/
│   └── requirements.md                  # Spec validation checklist
├── contracts/
│   ├── server-functions.md              # TanStack Start createServerFn & middleware contracts
│   ├── http-routes.md                   # Webhook, usage, PDF, job runner, robots & sitemap routes
│   └── entitlements-and-payments.md     # Entitlement resolver & PaymentProviderAdapter contracts
└── plan.md                              # This implementation plan
```

### Source Code (repository root)

```text
supabase/
├── migrations/                          # 0001..0020 incremental SQL migrations for bluewave_core
└── seed.sql                             # Idempotent seed (roles, permissions, products, metrics, settings)

src/
├── router.tsx                           # TanStack Router + Query integration
├── styles/
│   └── app.css                          # Tailwind CSS v4 + shadcn/ui theme tokens (RTL-ready logical props)
├── routes/
│   ├── __root.tsx                       # Root HTML shell, HeadContent, ErrorBoundary, Toaster
│   ├── _public.tsx                      # Public website layout (Header + Footer)
│   ├── _public/
│   │   ├── index.tsx                    # / (Hero, Featured Products, Shipping Highlight, Pricing, Customers, Services, Contact)
│   │   ├── products/
│   │   │   ├── index.tsx                # /products
│   │   │   └── $slug.tsx                # /products/$slug
│   │   ├── pricing.tsx                  # /pricing
│   │   ├── services.tsx                 # /services
│   │   ├── about.tsx                    # /about
│   │   ├── contact.tsx                  # /contact
│   │   └── request-workspace.tsx        # /request-workspace
│   ├── _auth/
│   │   ├── auth.login.tsx               # /auth/login
│   │   ├── auth.forgot-password.tsx     # /auth/forgot-password
│   │   ├── auth.reset-password.tsx      # /auth/reset-password
│   │   ├── auth.verify-email.tsx        # /auth/verify-email
│   │   └── unauthorized.tsx             # /unauthorized
│   ├── _admin.tsx                       # Protected Admin Portal shell (beforeLoad auth + dynamic sidebar)
│   ├── _admin/
│   │   ├── admin.index.tsx              # Redirect -> /admin/dashboard
│   │   ├── admin.dashboard.tsx          # /admin/dashboard
│   │   ├── admin.tenants.index.tsx      # /admin/tenants
│   │   ├── admin.tenants.$tenantId.tsx  # /admin/tenants/$tenantId (+ sub-routes subscription, usage, billing)
│   │   ├── admin.registrations.index.tsx
│   │   ├── admin.registrations.$requestId.tsx
│   │   ├── admin.products.index.tsx
│   │   ├── admin.products.$productId.tsx
│   │   ├── admin.plans.index.tsx
│   │   ├── admin.plans.$planId.tsx
│   │   ├── admin.features.tsx
│   │   ├── admin.addons.tsx
│   │   ├── admin.subscriptions.index.tsx
│   │   ├── admin.subscriptions.$subscriptionId.tsx
│   │   ├── admin.invoices.index.tsx
│   │   ├── admin.invoices.$invoiceId.tsx
│   │   ├── admin.payments.index.tsx
│   │   ├── admin.payments.$paymentId.tsx
│   │   ├── admin.usage.index.tsx
│   │   ├── admin.usage.pricing.tsx
│   │   ├── admin.usage.transactions.tsx
│   │   ├── admin.support.index.tsx
│   │   ├── admin.support.$ticketId.tsx
│   │   ├── admin.inquiries.tsx
│   │   ├── admin.notifications.tsx
│   │   ├── admin.platform-users.tsx
│   │   ├── admin.roles.tsx
│   │   ├── admin.permissions.tsx
│   │   ├── admin.settings.tsx
│   │   ├── admin.audit-logs.tsx
│   │   └── admin.reports.tsx
│   ├── api/
│   │   ├── webhooks.payments.$provider.ts
│   │   ├── usage.events.ts
│   │   ├── invoices.$invoiceId.pdf.ts
│   │   ├── jobs.run.ts
│   │   └── health.ts
│   ├── robots[.]txt.ts
│   └── sitemap[.]xml.ts
├── components/
│   ├── ui/                              # shadcn/ui atomic primitives
│   └── blocks/                          # Reusable header, footer, data-table, stat-card, status-badge, confirm-dialog
├── features/                            # Domain UI + hooks + Zod schemas (public, auth, tenants, registrations, products, plans, entitlements, subscriptions, billing, payments, usage, support, notifications, rbac, analytics)
├── server/
│   ├── env.ts                           # Strict Zod env validation (rejects VITE_*SECRET*)
│   ├── supabase.ts                      # createServerSupabaseClient (@supabase/ssr) + createServiceSupabaseClient
│   ├── middleware/                      # request-context, auth, rbac, rate-limit
│   ├── audit.ts                         # Append-only platform_audit_logs helper
│   ├── entitlements.ts                  # resolveTenantEntitlements + checkTenantLimit
│   ├── billing/                         # Invoice builder, tax/discount calc, PDF renderer, credit notes
│   ├── payments/                        # PaymentProviderAdapter, ManualBankTransferAdapter, StripePaymentAdapter
│   ├── usage/                           # Idempotent usage ingestion, package deduction, overage rating
│   ├── jobs/                            # Idempotent background job handlers (pg_cron/pgmq + /api/jobs/run)
│   └── functions/                       # Domain createServerFn modules
├── lib/
│   ├── supabase-browser.ts              # Browser-safe createBrowserClient (anon/publishable key only)
│   ├── permissions.ts                   # Permission code constants & client visibility helpers
│   └── format.ts                        # Currency, date, locale formatting helpers
├── stores/
│   └── ui-store.ts                      # Zustand store strictly for sidebar collapse, theme, UI preferences
└── types/
    ├── database.types.ts                # Generated from bluewave_core
    └── domain.ts                        # Shared DTOs & strict TypeScript domain types

tests/
├── unit/                                # Entitlements, pricing/proration, taxes, discounts, usage overage, adapters
├── integration/                         # Registration approval idempotency, invoice immutability, webhook replay, jobs
└── security/                            # RBAC enforcement, app_owner denial, RLS isolation, public view leakage
```

**Structure Decision**: Single unified TanStack Start TypeScript repository separating atomic UI (`components/ui`), reusable blocks (`components/blocks`), domain feature modules (`features/*`), strictly server-only security/business logic (`server/*`), and incremental SQL migrations (`supabase/migrations/`).

## Phased Delivery Roadmap (Ready for `/speckit-tasks`)

1. **Phase 1 — Project Initialization & Foundation**: Scaffold `package.json` (`pnpm`), `vite.config.ts`, `tsconfig.json` (strict), Tailwind v4 + shadcn/ui, `.env` security fix + `env.ts` Zod guard, Supabase SSR/service-role/browser clients, `0001`–`0003` + `0018`–`0020` core schema/RBAC/audit migrations, type generation, base `_public` / `_auth` / `_admin` layouts, and error boundaries.
2. **Phase 2 — Public Website**: `0004`–`0008` + `0019`–`0020` public view/catalog migrations & seed data; SSR landing page (Hero, Featured Products, Shipping Highlight, Pricing, Approved Customers, Services, Other Products, Contact, Footer), `/products`, `/products/$slug`, `/pricing`, `/services`, `/about`, `/contact`, `/request-workspace`, `robots.txt`, `sitemap.xml`, and rate-limited form handlers.
3. **Phase 3 — Admin Authentication & RBAC**: Auth screens (`/auth/*`, `/unauthorized`), `authMiddleware` (`platform_users` verification), `requirePermission` guard, dynamic permission-filtered sidebar, `/admin/platform-users`, `/admin/roles`, `/admin/permissions`, `/admin/settings`, `/admin/audit-logs`.
4. **Phase 4 — Tenant Registration & Management**: `/admin/registrations` + `/admin/registrations/$requestId` (`sys_admin`-only transactional `approve_tenant_registration` & `reject_tenant_registration`), `/admin/tenants` + detail pages, business activities catalog, onboarding steps, status history, domains, public reference controls, deletion/export request workflows.
5. **Phase 5 — Products, Plans & Entitlements**: Product/module/media/version CRUD, dynamic feature/limit catalog, versioned plans/prices/add-ons, `resolveTenantEntitlements(tenantId)`, and time-bounded override UI + audit trail.
6. **Phase 6 — Subscriptions & Billing**: Subscription lifecycle transitions (trials, upgrades, downgrades, pauses, resumes, cancellations, proration, grace periods), billing profiles, sequential multi-currency invoices, taxes, coupons, immutability triggers, credit notes, and `/api/invoices/$invoiceId/pdf`.
7. **Phase 7 — Payments & Shipping Usage Billing**: `PaymentProviderAdapter` (Manual/Bank Transfer + Stripe), `/api/webhooks/payments/$provider` signature verification & deduplication, allocations, refunds, `/api/usage/events` idempotent ingestion, prepaid packages, threshold alerts, overage billing, and `/admin/usage/*`.
8. **Phase 8 — Support, Inquiries & Notifications**: Public inquiry triage (`/admin/inquiries`), tenant support tickets (`/admin/support/*`) with SLA timers and strict internal-note isolation, notification center (`/admin/notifications`), Supabase Realtime in-app feed, and background email dispatch.
9. **Phase 9 — Executive Dashboard & Analytics**: Live DB-calculated KPIs (MRR, ARR, active/trial subscriptions, total/active tenants, pending registrations, outstanding invoices, failed payments, churn, usage revenue), Recharts visualizations, date-range filters, and `/admin/reports`.
10. **Phase 10 — Automated Background Jobs & Production Readiness**: Complete `pg_cron` + `pgmq` + `/api/jobs/run` schedules, full Vitest unit/integration/security/RLS test suite, Coolify Docker deployment manifest & backup/runbook documentation.

## Complexity Tracking

| Architectural Pattern | Why Needed | Simpler Alternative Rejected Because |
|---|---|---|
| Isolated `bluewave_core` PostgreSQL schema + `tenant_deployments` bridge | Avoids colliding with 278 existing Prisma-managed operational tables in `public` while supporting shared or dedicated tenant deployments. | Putting tables in `public` mixes control-plane billing/RBAC with tenant operational data and risks Prisma migration conflicts. |
| Dual-layer RBAC (`requirePermission` middleware + Postgres `has_platform_permission()` RLS) | Guarantees 92+ operational `auth.users` and unauthorized staff cannot bypass route checks at either API or DB layer. | Frontend-only route guards or service-role-only queries without RLS leave single-point-of-failure security gaps. |
| Versioned `plan_versions` + immutable finalized `invoices` triggers | Protects historical accounting snapshots when pricing or tax rules evolve. | Mutable plan/invoice rows silently corrupt past financial records. |
| Provider-independent `PaymentProviderAdapter` + `payment_webhook_events` deduplication | Decouples subscriptions from a single gateway and prevents duplicate settlement on webhook retries. | Hardcoding Stripe logic directly inside subscription mutations blocks multi-gateway support. |
