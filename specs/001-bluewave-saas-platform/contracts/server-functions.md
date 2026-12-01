# Server Functions & Middleware Contracts (`createServerFn`)

**Branch**: `001-bluewave-saas-platform`  
**Framework**: TanStack Start (`createServerFn`, `createMiddleware`) + Zod + Supabase SSR

---

## 1. Middleware Pipeline

| Middleware | File | Behavior |
|---|---|---|
| `requestContextMiddleware` | `src/server/middleware/request-context.ts` | Generates `correlationId` (`crypto.randomUUID()`), extracts client IP & User-Agent safely, initializes request-scoped Supabase SSR client (`createServerClient<Database, 'bluewave_core'>`). |
| `authMiddleware` | `src/server/middleware/auth.ts` | Calls `supabase.auth.getUser()`. Verifies matching `bluewave_core.platform_users` row (`is_active = true AND status = 'active'`) + loads assigned `platform_roles` and effective permission set. Rejects operational `auth.users` without a `platform_users` record with `403 FORBIDDEN`. |
| `requirePermission(code)` | `src/server/middleware/rbac.ts` | Composes `authMiddleware`, checks `effectivePermissions.has(code)`, throws typed `AuthorizationError` (`403`) on missing permission before any DB mutation runs. |
| `rateLimitMiddleware(bucket)` | `src/server/middleware/rate-limit.ts` | Enforces sliding-window throttling on public registration, public inquiry, and login/password-reset endpoints. |

---

## 2. Public & Authentication Server Functions

| Server Function | Method | Permission | Zod Input | Output / Side Effects |
|---|---|---|---|---|
| `getPublicLandingData` | `GET` | Public | `{ locale?: string }` | Returns published featured products, shipping highlight config, published public plans + prices/features, public services, and approved non-opted-out customer references (`v_public_*`) + public reference count. |
| `getPublicProductBySlug` | `GET` | Public | `{ slug: z.string().min(1) }` | Returns published/coming_soon product detail, modules, features, screenshots, and current version; throws `404` for drafts/unpublished. |
| `getPublicPricingCatalog` | `GET` | Public | `{ currency?: string, interval?: string }` | Returns published plans, active plan version features/limits, add-ons, and shipping usage pricing rules. |
| `submitWorkspaceRegistration` | `POST` | Public + RateLimit | `{ companyName, contactName, email, phone, countryId, activityIds: uuid[], productIds: uuid[], employeeCountRange?, additionalNotes?, honeypot? }` | Validates fields, creates `tenant_registration_requests` (`pending`), activity & product links, history row, and `notification_events` for `sys_admin`. Returns `{ requestCode, status: 'pending' }`. |
| `submitPublicInquiry` | `POST` | Public + RateLimit | `{ inquiryType, fullName, email, phone?, companyName?, subject, message, honeypot? }` | Persists `public_inquiries` + `inquiry_history`, triggers notification event. Returns `{ inquiryId }`. |
| `getCurrentPlatformSession` | `GET` | Authenticated | `void` | Returns `{ authUser, platformUser, roles, permissions, sidebarScreens }` or `null` / `{ unauthorizedReason: 'NOT_PLATFORM_STAFF' }`. |

---

## 3. Admin Control-Plane Server Functions

| Domain | Server Function | Method | Required Permission | Key Behavior & Audit |
|---|---|---|---|---|
| **Registrations** | `listRegistrationRequests` | `GET` | `registrations.view` | Paginated, filterable queue (`pending`, `under_review`, `approved`, `rejected`, `cancelled`). |
| **Registrations** | `approveRegistrationRequest` | `POST` | `registrations.approve` (`sys_admin` ONLY) | Calls `bluewave_core.approve_tenant_registration(requestId, actorId, deploymentMode?)`. Idempotent; emits `platform_audit_logs` + approval notification. |
| **Registrations** | `rejectRegistrationRequest` | `POST` | `registrations.reject` (`sys_admin` ONLY) | Requires non-empty `rejectionReason`. Transitions to `rejected`, records history + audit log. |
| **Tenants** | `listTenants` / `getTenantDetail` | `GET` | `tenants.view` | Search, status/activity filters, tenant profile, contacts, domains, onboarding steps, deployment mapping. |
| **Tenants** | `updateTenantProfile` / `changeTenantStatus` | `POST` | `tenants.update` / `tenants.suspend` | Updates profile, public reference opt-in/out, business activities, or lifecycle status with `tenant_status_history` + audit log. |
| **Products** | `upsertProduct` / `upsertProductModule` / `changeProductStatus` | `POST` | `products.create` / `products.update` | Manages catalog, modules, media, versions, and `product_status_history` + audit log. |
| **Plans & Features** | `upsertFeature` / `createPlan` / `createPlanVersion` / `upsertPlanAddon` | `POST` | `features.manage` / `plans.create` / `plans.update` | Creates immutable `plan_versions` with `effectiveFrom` and `applyToExistingSubscribers` flag; records `plan_change_history` + audit log. |
| **Entitlements** | `getTenantEntitlements` / `grantEntitlementOverride` / `revokeEntitlementOverride` | `GET` / `POST` | `subscriptions.view` / `features.override` | Calls `resolveTenantEntitlements(tenantId)`; writes `tenant_entitlement_overrides`, `entitlement_history`, and `platform_audit_logs`. |
| **Subscriptions** | `createSubscription` / `changeSubscriptionPlan` / `pauseOrResumeSubscription` / `cancelSubscription` | `POST` | `subscriptions.manage` | Enforces single primary subscription, proration/schedule rules, `subscription_history`, and triggers invoice generation when applicable. |
| **Invoices** | `createDraftInvoice` / `finalizeInvoice` / `voidInvoice` / `issueCreditNote` | `POST` | `invoices.create` / `invoices.finalize` / `credit_notes.issue` | Draft edits allowed; `finalizeInvoice` computes taxes, snapshots billing profile, assigns `invoice_number`, and locks record via DB trigger. |
| **Payments** | `recordManualPayment` / `allocatePaymentToInvoices` / `refundPayment` | `POST` | `payments.record` / `payments.refund` | Updates `payment_allocations` transactionally, transitions invoice `paid_at`/`status`, executes `PaymentProviderAdapter.refundPayment`, logs audit. |
| **Usage** | `listUsageSummary` / `upsertUsagePricingRule` / `grantUsagePackage` | `GET` / `POST` | `usage.view` / `usage.manage` | Reads `usage_aggregations` & `tenant_usage_balances`; manages shipping/order/tracking pricing rules and prepaid packages. |
| **Support & Inquiries** | `listTickets` / `replyToTicket` / `assignTicket` / `updateInquiryStatus` | `GET` / `POST` | `support.view` / `support.manage` / `inquiries.manage` | Separates `isInternalNote` messages from customer replies; tracks SLA timers and assignments. |
| **Notifications** | `listMyNotifications` / `markNotificationRead` / `upsertNotificationTemplate` | `GET` / `POST` | `notifications.view` / `notifications.manage` | In-app notification inbox + template management. |
| **RBAC & Settings** | `inviteOrUpdatePlatformUser` / `updateRolePermissions` / `setUserPermissionOverride` / `updatePlatformSettings` | `POST` | `platform_users.manage` / `roles.manage` / `settings.update` | Validates typed settings with Zod; prevents self-lockout for last active `sys_admin`; emits audit logs. |
| **Dashboard & Reports** | `getDashboardMetrics` / `getAnalyticsReport` | `GET` | `dashboard.view` / `reports.view` | Executes DB aggregations for MRR, ARR, active/trial subscriptions, churn, overdue invoices, failed payments, and usage revenue by date range. |
