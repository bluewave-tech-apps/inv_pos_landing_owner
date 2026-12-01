# Feature Specification: BlueWave Tech SaaS Platform & Control Plane

**Feature Branch**: `001-bluewave-saas-platform`  
**Created**: 2026-11-30  
**Status**: Draft  
**Input**: User description: "BlueWave Tech SaaS Platform & Control Plane — public product website and secure internal SaaS control plane managing tenants, onboarding, products, plans, entitlements, subscriptions, billing, payments, usage-based shipping pricing, support, notifications, and analytics."

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Public Website Showcase, Shipping Highlight, Pricing & Customer References (Priority: P1)

A prospective business visitor arrives on the BlueWave Tech public website to learn about the company's software suite (Inventory Management, POS, ERP, Built-in Shipping & Delivery, and vertical solutions such as Clinic, Gym, Property, and Real Estate Management), review published subscription plans and usage-based shipping capabilities, browse BlueWave services, and verify credibility through approved customer references.

**Why this priority**: The public website is the primary acquisition channel and entry point for prospects, communicating product value, built-in shipping capabilities, and transparent pricing without requiring sign-in.

**Independent Test**: Can be fully tested by visiting the public homepage, product catalog, product detail pages, pricing comparison, services, and about pages as an unauthenticated visitor and verifying that only published products, published plans, and explicitly approved public customer references appear.

**Acceptance Scenarios**:

1. **Given** an unauthenticated visitor opens the BlueWave Tech website, **When** they browse the homepage, product catalog, and product detail pages, **Then** they see only products marked as published and publicly visible (including statuses such as available or coming soon), with accurate descriptions, key features, and a prominent highlight of the built-in shipping and delivery capabilities.
2. **Given** an unauthenticated visitor navigates to the pricing section or page, **When** they toggle between billing intervals (such as monthly and annual), **Then** they see only active, published plans, included features, usage limits, available add-ons, and trial eligibility derived from live platform catalog records, with no draft or internal-only plans exposed.
3. **Given** tenants exist in the platform, **When** the public customers section renders, **Then** only tenants explicitly approved as public customer references (and not opted out) are displayed alongside an accurate public reference count, and no private tenant details or confidential total tenant counts are revealed.

---

### User Story 2 - Public Workspace Registration Request & General Inquiry Submission (Priority: P1)

A prospective customer who wants to adopt one or more BlueWave Tech applications submits a workspace registration request with company details, business activities, and requested products, or submits a general sales/demo/technical inquiry through the contact form.

**Why this priority**: Converting website visitors into qualified onboarding requests and sales leads is essential to SaaS growth and initiates the controlled tenant onboarding pipeline.

**Independent Test**: Can be tested independently by submitting both a workspace registration form and a public contact inquiry as a visitor and verifying validation feedback, confirmation, spam/rate-limit protection, and creation of pending review records for internal staff.

**Acceptance Scenarios**:

1. **Given** a visitor completes the workspace registration form with valid company name, contact person, email, phone, country, business activity, and requested application(s), **When** they submit the request, **Then** the system validates all required inputs, creates a registration request in `pending` status, displays a confirmation reference, and notifies authorized platform administrators.
2. **Given** a visitor submits incomplete, invalid, or automated spam submissions on the registration or contact inquiry form, **When** the submission is processed, **Then** the system rejects invalid inputs with clear field-level messages and enforces rate limits without creating duplicate or spam records.
3. **Given** a visitor submits a public inquiry (general question, product, pricing, demo, partnership, technical, or custom development), **When** submission succeeds, **Then** an inquiry record is persisted with status tracking for sales or support follow-up.

---

### User Story 3 - Internal Platform Authentication & Role-Based Administration Access (Priority: P1)

Internal BlueWave Tech staff members (`sys_admin`, `app_owner`, `billing_manager`, `support_agent`, `sales_manager`, `auditor`) sign in to the internal administration portal, see navigation and actions tailored strictly to their assigned roles and permissions, and are protected by server-enforced authorization boundaries that completely exclude external tenant customer accounts.

**Why this priority**: Strict identity separation and least-privilege access control protect sensitive financial, tenant, and operational control-plane records from unauthorized access.

**Independent Test**: Can be tested independently by attempting admin portal access as an unauthenticated visitor, an authenticated tenant customer without an internal platform role, an `app_owner` attempting a restricted registration approval, and a `sys_admin` performing permitted operations.

**Acceptance Scenarios**:

1. **Given** an unauthenticated user or an authenticated external tenant customer without an active internal platform staff profile attempts to access any administration route or perform an administrative action, **When** the request is evaluated, **Then** access is denied and the user is redirected to login or shown an unauthorized screen without exposing any administrative data.
2. **Given** an authenticated `app_owner` views pending tenant registration requests, **When** they inspect a request or attempt to trigger approval or rejection directly, **Then** approval/rejection controls are withheld in the interface and any direct server-side attempt is rejected as unauthorized unless explicitly permitted by an approved policy override.
3. **Given** a platform staff member forgets or needs to reset their password or their session expires, **When** they complete password recovery, email verification, or re-authentication, **Then** their session is securely restored and all administrative actions are recorded in the audit log.

---

### User Story 4 - Tenant Registration Review, Approval Workflow & Tenant Lifecycle Management (Priority: P2)

A `sys_admin` reviews incoming workspace registration requests, approves qualified requests (atomically provisioning the tenant record, owner relationship, onboarding checklist, and initial trial/subscription) or rejects unqualified requests with a mandatory reason, while authorized administrators manage tenant profiles, business activities, domains, contacts, and lifecycle statuses.

**Why this priority**: Controlled, idempotent tenant onboarding and lifecycle governance are the core operational foundation of a multi-application SaaS control plane.

**Independent Test**: Can be tested independently by taking a pending registration request through `under_review` to `approved` (verifying idempotency on repeat attempts) and `rejected` (requiring a reason), and updating a tenant's status and business activities while verifying audit and status history records.

**Acceptance Scenarios**:

1. **Given** a registration request is in `pending` or `under_review` status, **When** a `sys_admin` approves it, **Then** the system atomically transitions the request to `approved`, creates exactly one tenant record with a unique tenant code and slug, records the initial tenant owner contact, creates onboarding steps, assigns the default trial or initial subscription, sends an approval notification, and logs the complete action in the audit trail.
2. **Given** an approved registration request is accidentally submitted for approval a second time, **When** the duplicate approval request executes, **Then** the system prevents creating a duplicate tenant or duplicate subscription and returns the existing provisioned outcome cleanly.
3. **Given** a `sys_admin` rejects a registration request, **When** no rejection reason is provided, **Then** the system blocks the rejection; when a reason is provided, the request transitions to `rejected` with the reason and history recorded.
4. **Given** a tenant exists in the control plane, **When** an authorized administrator updates the tenant's lifecycle status (such as `trial`, `active`, `past_due`, `suspended`, `cancelled`, `archived`) or assigns multiple business activities, **Then** the tenant status remains independent of subscription status, a status history entry is appended, and tenant deletion or data export requests are tracked safely.

---

### User Story 5 - Product Catalog, Versioned Plans, Pricing & Centralized Entitlements (Priority: P2)

Platform operators (`sys_admin` and `app_owner`) configure the central product and application catalog (including modules, media, versions, and visibility), define dynamic features, limits, add-ons, and versioned pricing plans, and control tenant access via a single centralized entitlement resolution process supporting time-bounded overrides.

**Why this priority**: Multi-product packaging, non-retroactive pricing versions, and centralized entitlement calculation prevent hardcoded feature flags and ensure consistent enforcement across all BlueWave applications.

**Independent Test**: Can be tested independently by creating a product with modules, publishing a plan with feature limits, creating a new plan version with updated pricing, granting a tenant an expiring feature override, and verifying the single entitlement resolver output before and after expiration.

**Acceptance Scenarios**:

1. **Given** a product or plan is updated in the catalog, **When** a plan's price or feature set changes, **Then** a new plan version with effective dates is created while preserving historical versions and ensuring existing finalized invoices are never altered.
2. **Given** a tenant has an active or trialing subscription with included plan features, purchased add-ons, and a temporary override, **When** the centralized entitlement resolver evaluates tenant access before the override's expiration date, **Then** the temporary feature is granted; once the override expires or is disabled, access automatically reverts to the plan and add-on baseline without manual intervention.
3. **Given** a tenant approaches or exceeds a plan limit (such as user count or branch count), **When** entitlement validation runs, **Then** the limit is enforced consistently using the centralized entitlement rules and every override change is recorded in entitlement history and audit logs.

---

### User Story 6 - Subscription Lifecycle, Immutable Billing & Multi-Provider Payments (Priority: P3)

Authorized staff manage tenant subscriptions (trials, activations, upgrades, downgrades, add-ons, pauses, renewals, cancellations, and grace periods), issue itemized multi-currency invoices with taxes, discounts, and credit notes, and reconcile payments, partial allocations, refunds, and verified payment gateway notifications across a provider-independent payment layer.

**Why this priority**: Accurate recurring revenue operations, immutable financial documents, and reliable payment reconciliation are essential for commercial SaaS integrity.

**Independent Test**: Can be tested independently by starting a trial subscription, upgrading or renewing it to generate an open invoice with line items, taxes, and discounts, finalizing the invoice, recording a partial or full payment (or verified gateway notification), issuing a credit note or refund, and confirming finalized invoices reject edits.

**Acceptance Scenarios**:

1. **Given** a tenant has an active subscription, **When** the subscription is upgraded, downgraded, paused, resumed, renewed, or scheduled for cancellation at period end, **Then** the lifecycle transition, proration or effective date rules, and full change history are recorded while keeping subscription state independent from payment gateway status.
2. **Given** an invoice is finalized (transitioned from `draft` to `open` or later states), **When** any user attempts to modify its historical line items, prices, taxes, discounts, or currency snapshots, **Then** the system rejects the mutation; corrections must be issued through adjustments or credit notes.
3. **Given** an external payment provider sends a settlement notification, **When** the notification arrives, **Then** the system verifies its signature, rejects or deduplicates repeat deliveries, records raw metadata safely, allocates payment amounts across open invoices transactionally, and supports full or partial refunds and retry tracking without storing sensitive card details.
4. **Given** a subscription expires or enters `past_due` / `unpaid` after the configurable grace period, **When** automated lifecycle checks run, **Then** the tenant's operational data is preserved intact and historical invoices remain viewable even after cancellation.

---

### User Story 7 - Built-In Shipping & Usage-Based Metering, Packages & Overage Billing (Priority: P3)

BlueWave Tech meters billable usage events—especially built-in shipping activities such as shipment creation, order creation, and tracking requests—against included plan allowances and optional prepaid usage packages, sends threshold alerts, and calculates postpaid overage charges without double-billing duplicate events.

**Why this priority**: Built-in shipping and usage-based billing represent a core competitive differentiator and direct variable revenue stream requiring strict idempotency.

**Independent Test**: Can be tested independently by configuring a metric with included monthly allowance and overage pricing rules, recording usage events with unique idempotency keys (including duplicate retries), verifying alerts at configured thresholds, and generating period usage aggregations and overage billing lines.

**Acceptance Scenarios**:

1. **Given** an application submits a billable usage event (such as a shipment creation or tracking request) with an idempotency key, **When** the same event is submitted multiple times due to network retries, **Then** the system records and bills the event exactly once and preserves full source and timestamp traceability.
2. **Given** a tenant has 500 included monthly shipments and crosses configured alert thresholds (e.g., 80% and 100%), **When** usage is aggregated, **Then** threshold alerts and notifications are triggered and subsequent usage either consumes a prepaid usage package balance, accrues postpaid overage charges, or enforces a configured block policy.

---

### User Story 8 - Support Ticketing, Public Inquiries, Notification Center & Executive Analytics (Priority: P4)

Support and sales teams manage public inquiries and tenant support tickets with assignments, SLA tracking, customer replies, and internal-only notes; users receive real-time in-app and email notifications for billing, trial, approval, and ticket events; and leadership monitors real-time KPIs (MRR, ARR, active tenants, churn, outstanding invoices, failed payments, and usage revenue) on the executive dashboard.

**Why this priority**: Operational responsiveness, proactive alerting, and accurate financial visibility complete the internal SaaS control plane once core onboarding and billing workflows are operational.

**Independent Test**: Can be tested independently by creating a tenant ticket with an internal note and a public reply (verifying customers cannot view internal notes), triggering a notification event, and verifying dashboard KPI totals match actual tenant, subscription, invoice, payment, and usage records for a selected date range.

**Acceptance Scenarios**:

1. **Given** a support ticket contains both customer-facing replies and internal staff notes, **When** external tenant communications or summaries are generated, **Then** internal notes are strictly excluded from external visibility while SLA timers and assignment history are tracked internally.
2. **Given** platform activity occurs (pending registration, trial expiring soon, failed payment, usage threshold reached, or support reply), **When** notification events are processed, **Then** targeted recipients receive in-app and/or email notifications according to preferences with delivery logs recorded.
3. **Given** an authorized administrator opens the executive dashboard and selects a date range, **When** KPI cards and trend charts load, **Then** all metrics (total/active tenants, pending registrations, active/trial subscriptions, MRR, ARR, outstanding invoices, failed payments, monthly revenue, churn, and usage revenue) are computed directly from live database records.

---

### Edge Cases

- **Duplicate Approval Execution**: What happens if two `sys_admin` users approve the same registration request simultaneously or click approve twice? The approval workflow executes transactionally with idempotency protection so only one tenant, owner link, onboarding workflow, and initial subscription are created.
- **Tenant Customer Admin Access Attempt**: What happens when a user who already has a valid login for a tenant's operational application tries to sign in to the internal administration portal? Authentication succeeds only if they also hold an active internal platform staff profile and role; otherwise they are blocked at both route and server levels.
- **Unauthorized Approval by `app_owner`**: What happens when an `app_owner` tries to approve or reject a tenant registration request? Both the interface and backend permission verification reject the action because `registrations.approve` and `registrations.reject` belong exclusively to `sys_admin` unless explicitly granted by an authorized policy.
- **Expired Entitlement Override**: What happens when a temporary feature override passes its expiration timestamp while a tenant session is active? The centralized entitlement resolver treats expired overrides as inactive immediately upon evaluation and logs/retains historical audit records.
- **Plan Versioning Impact**: What happens when an administrator raises a plan's price or removes a feature? A new plan version is created with an effective date; existing subscribers follow the configured grandfathering/migration policy, and finalized historical invoices retain their original snapshot values.
- **Immutable Financial Records**: What happens if an administrator or process attempts to edit or delete a finalized (`open`, `paid`, `partially_paid`, `overdue`) invoice or payment record? The system blocks direct modification and requires credit notes, adjustments, or refund transactions for corrections.
- **Webhook & Usage Event Replay**: What happens when a payment provider or integrated application replays the same webhook or usage event? Signature/authenticity validation and unique idempotency keys ensure duplicate events are acknowledged safely without double-recording payments or double-billing usage.
- **Grace Period & Non-Destructive Expiration**: What happens when a renewal payment fails or a trial expires? The subscription enters `past_due` or `expired` according to platform retry and grace-period settings, notifications are sent, tenant status updates cleanly, and no tenant operational data or historical invoices are deleted.
- **Public Customer Reference Privacy**: What happens when a tenant opts out of public showcase or has not been explicitly approved as a public reference? They are excluded from the public website and public reference counts immediately.
- **Internal Support Note Isolation**: What happens when an agent adds an internal troubleshooting note to a support ticket? The note is visible only to authorized internal staff and never included in customer-facing views or outbound email notifications.

## Requirements *(mandatory)*

### Functional Requirements

#### Public Website & Acquisition
- **FR-001**: System MUST provide a public-facing website (home, products, product detail, pricing, services, about, contact, and workspace registration) accessible without authentication, supporting [NEEDS CLARIFICATION: Should the public website and administration portal launch in English only or bilingual English and Arabic (LTR/RTL) from initial release?].
- **FR-002**: Public product and pricing pages MUST display only records marked as published and publicly visible, prominently highlighting BlueWave Tech's built-in shipping and delivery capabilities alongside Inventory, POS, ERP, and vertical applications.
- **FR-003**: Public customer reference displays MUST include only tenants explicitly marked and approved as public references who have not opted out, and MUST NOT expose private tenant details or confidential overall tenant counts.
- **FR-004**: System MUST allow unauthenticated visitors to submit workspace registration requests (company name, contact person, email, phone, country, business activity, requested application, optional employee count, and additional notes) and categorized public inquiries with server-side validation, spam protection, and rate limiting.

#### Authentication & Platform RBAC
- **FR-005**: System MUST support internal authentication flows including login, forgot password, reset password, email verification, unauthorized access handling, and session expiration handling.
- **FR-006**: System MUST enforce strict separation between external tenant customer accounts and internal BlueWave platform staff; having valid user credentials alone MUST NOT grant access to the administration portal without an active internal staff assignment and role.
- **FR-007**: System MUST support six built-in platform roles (`sys_admin`, `app_owner`, `billing_manager`, `support_agent`, `sales_manager`, `auditor`), granular `<module>.<action>` permissions, and user-level permission overrides enforced independently on the server and data layer for every privileged operation.
- **FR-008**: System MUST restrict `registrations.approve` and `registrations.reject` exclusively to `sys_admin` (denying `app_owner` by default unless explicitly granted by a future authorized policy).

#### Tenant Registration, Onboarding & Management
- **FR-009**: Registration requests MUST support statuses `pending`, `under_review`, `approved`, `rejected`, and `cancelled`, require a reason for rejection, and record full status transition history and optional attachments.
- **FR-010**: Approving a registration request MUST execute transactionally and idempotently (preventing duplicate tenant creation on repeated processing), creating the tenant, initial owner contact, onboarding steps, initial trial or subscription per platform settings, approval notification, and audit log, with workspace provisioning behavior defined as [NEEDS CLARIFICATION: When a registration request is approved, should the platform immediately auto-provision an operational workspace in the shared environment, create only the control-plane tenant + onboarding workflow for manual/async provisioning, or support configurable deployment modes per tenant?].
- **FR-011**: System MUST manage tenant profiles (unique tenant code, company name, legal name, slug, logo, email, phone, country, address, tax registration number, timezone, default currency, account owner, registration date), custom domains, metadata, contacts, onboarding steps, deletion requests, data export requests, and multiple business activities per tenant from an admin-managed activity catalog.
- **FR-012**: System MUST maintain tenant status (`pending`, `onboarding`, `trial`, `active`, `past_due`, `suspended`, `cancelled`, `archived`) separately from subscription status and record an immutable tenant status history on every transition.

#### Product Catalog, Plans, Pricing & Entitlements
- **FR-013**: System MUST manage a central product and application catalog (initially supporting Inventory Management, POS, ERP, Built-in Shipping & Delivery, Clinic, Gym, Property, and Real Estate Management) with categories, configurable modules, features, media, screenshots, versions, statuses (`draft`, `published`, `coming_soon`, `maintenance`, `discontinued`), and tenant product/module assignments, allowing integrated applications such as Inventory, POS, and ERP to be bundled or offered independently.
- **FR-014**: System MUST support configurable features, feature categories, quantitative limits, add-ons, and dynamic subscription plans across free, trial, fixed monthly, quarterly, annual, custom enterprise, add-on, usage-based, and hybrid pricing models without hardcoding plan capabilities.
- **FR-015**: Updating plan pricing or features MUST create a new versioned plan record with effective dates, preserving historical versions, never altering finalized historical invoices, and explicitly defining whether changes apply to new subscribers only or existing subscribers.
- **FR-016**: System MUST provide a single centralized entitlement resolution capability (`resolveTenantEntitlements`) evaluating subscription status, plan version, included features, purchased add-ons, and time-bounded tenant overrides (with automatic expiration and full audit history) and apply those identical rules across server enforcement and interface visibility.

#### Subscriptions, Billing, Invoicing & Payments
- **FR-017**: System MUST manage full subscription lifecycles (`incomplete`, `trialing`, `active`, `past_due`, `paused`, `unpaid`, `cancelled`, `expired`) including trial activation, upgrades, downgrades, add-on changes, renewals, pauses, resumes, immediate or period-end cancellations, billing interval changes, configurable proration, grace periods, and non-destructive expiration preserving historical invoices and tenant data.
- **FR-018**: System MUST separate BlueWave-to-tenant control-plane billing from tenant-to-customer operational invoicing and maintain billing customers, billing profiles, sequential invoice numbering, itemized multi-currency invoice lines, discounts/coupons, tax calculations, and billing documents across subscription, renewal, add-on, usage, one-time, and adjustment invoice types.
- **FR-019**: System MUST support invoice statuses (`draft`, `open`, `partially_paid`, `paid`, `overdue`, `void`, `uncollectible`), printable/downloadable invoice documents, partial payments, and credit notes, and MUST enforce strict immutability of price, description, tax, discount, and currency snapshots once an invoice is finalized.
- **FR-020**: System MUST implement a provider-independent payment layer supporting automatic and manual payments, bank transfers, card payments, payment allocations across invoices, full and partial refunds, and failed payment retry tracking without storing sensitive card data.
- **FR-021**: All incoming payment provider notifications/webhooks MUST verify cryptographic signatures, deduplicate repeat events, store sanitized event metadata, update payment states transactionally, and log failures for retry, without trusting client-side payment success signals.
- **FR-024**: Initial commercial billing configuration MUST support [NEEDS CLARIFICATION: Which primary payment gateway(s) and default billing currency/tax regime should be enabled at initial launch alongside manual/bank-transfer payments?].

#### Shipping & Usage-Based Pricing
- **FR-022**: System MUST meter billable usage events (including shipment creation, order creation, tracking requests, and configurable metrics) using unique idempotency keys so duplicate events are never double-billed.
- **FR-023**: System MUST support included monthly allowances, optional prepaid usage packages, postpaid overage pricing rules, configurable threshold alerts, configurable limit enforcement (block or overage billing), period aggregations, and financially traceable usage transactions.

#### Support, Notifications, Audit, Settings & Background Automation
- **FR-025**: System MUST manage public inquiries and tenant support tickets (`open`, `assigned`, `in_progress`, `waiting_for_customer`, `resolved`, `closed`) with categories, priorities, staff assignments, SLA policy tracking, file attachments, customer replies, and strictly internal staff notes hidden from external customers.
- **FR-026**: System MUST provide a centralized notification center supporting templates, multi-channel delivery (in-app real-time updates and email), user preferences, delivery logs, and automated alerts for registration approvals, trial expirations, payment alerts, subscription reminders, usage thresholds, and ticket updates.
- **FR-027**: System MUST compute administration dashboard KPIs (total/active tenants, pending registrations, active/trial subscriptions, MRR, ARR, outstanding invoices, failed payments, monthly revenue, new customers, churn, usage revenue) and date-ranged analytics directly from live persisted records.
- **FR-028**: System MUST record an immutable, tamper-protected audit trail for privileged and business-critical actions capturing actor identity, role, action, module, entity type and ID, timestamp, IP address when available, before/after state changes, and request correlation ID.
- **FR-029**: System MUST provide typed, validated platform settings for platform identity, default currency/timezone, trial duration, grace period, payment retry policy, cancellation policy, invoice due days/numbering, taxes, public website configuration, support contacts, email settings, and usage billing policies.
- **FR-030**: System MUST support reliable, idempotent server-side background processing with failure logging and retry tracking for trial expirations, subscription renewals, invoice generation, payment retries, grace-period expirations, tenant suspensions, usage aggregations/alerts, notification delivery, registration notifications, and support SLA monitoring.

### Key Entities

- **Tenant**: Represents an onboarded customer organization in the control plane, carrying identity, tax/country/currency settings, lifecycle status, public reference opt-in flag, contacts, business activities, domains, and onboarding progress.
- **Tenant Registration Request**: Represents a prospective customer's application for a workspace, capturing requested products, business activities, review history, rejection reason if declined, and approval linkage to the resulting tenant.
- **Platform User, Role & Permission**: Represents internal BlueWave staff members, their assigned roles (`sys_admin`, `app_owner`, `billing_manager`, `support_agent`, `sales_manager`, `auditor`), module/screen access, and fine-grained permission overrides.
- **Product & Module**: Represents a BlueWave software application (Inventory, POS, ERP, Shipping, Clinic, Gym, Property, Real Estate) and its composable functional modules, versions, media, and publication status.
- **Plan, Plan Version & Feature**: Represents sellable commercial packages, time-versioned pricing and intervals, configurable feature flags, quantitative limits, and add-ons.
- **Entitlement & Override**: Represents the resolved runtime capabilities and limits granted to a tenant from its active subscription, plan version, add-ons, and time-bounded administrative overrides.
- **Subscription**: Represents a tenant's commercial agreement lifecycle, billing cadence, trial dates, scheduled plan changes, pauses, cancellations, and discounts.
- **Invoice & Credit Note**: Represents immutable BlueWave-issued financial bills, line snapshots, taxes, adjustments, and credit notes tied to a tenant billing profile.
- **Payment, Allocation & Refund**: Represents payment attempts, provider-agnostic gateway transactions, invoice allocations, refunds, and verified webhook event logs.
- **Usage Metric, Package & Event**: Represents metered usage definitions (shipments, orders, tracking calls), deduplicated usage events, prepaid balances, threshold alerts, and overage billing records.
- **Support Ticket & Public Inquiry**: Represents pre-sales inquiries and post-onboarding tenant support cases, messages, internal notes, attachments, assignments, and SLA tracking.
- **Notification, Audit Log & Platform Setting**: Represents multi-channel alerts and delivery records, immutable compliance trails, and typed system-wide operational policies.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Prospective visitors can locate published products, compare active pricing plans, and submit a complete workspace registration request or inquiry in under 3 minutes without encountering unpublished plans or private tenant data.
- **SC-002**: 100% of unauthorized access attempts to administration routes or privileged actions (by unauthenticated users, external tenant users, or roles lacking the required permission—including `app_owner` attempting registration approval/rejection) are blocked at both interface and server layers.
- **SC-003**: 100% of registration approvals execute atomically and idempotently, resulting in zero duplicate tenants or duplicate initial subscriptions even under concurrent or repeated approval submissions.
- **SC-004**: 100% of finalized invoices preserve exact historical line-item, price, tax, discount, and currency snapshots with zero unauthorized post-finalization edits permitted.
- **SC-005**: 100% of replayed payment provider notifications and duplicate billable usage events (with matching idempotency keys) are deduplicated with zero double-payments or double-billed usage charges.
- **SC-006**: Public customer reference sections expose 0% of non-approved or opted-out tenants and disclose zero confidential tenant records.
- **SC-007**: Temporary feature overrides expire automatically at their scheduled end time with zero manual intervention, and 100% of entitlement checks resolve through a single consistent policy evaluation path.
- **SC-008**: Internal support notes appear in 0% of external customer ticket views or outbound customer notifications.
- **SC-009**: Executive dashboard KPIs (MRR, ARR, tenant counts, subscription counts, overdue invoices, failed payments, and usage revenue) reconcile 100% against underlying persisted records for any selected date range.
- **SC-010**: Automated lifecycle expirations and suspensions preserve 100% of historical tenant records and billing invoices without destructive data loss.

## Assumptions

- **Single Primary Subscription Default**: By default, each tenant holds one primary active or trialing subscription covering one or more bundled products/modules, with optional add-ons and usage packages; multi-subscription expansion remains structurally supported.
- **Non-Destructive Lifecycle Retention**: Expired, cancelled, suspended, or archived tenants retain their financial, audit, and operational history in accordance with standard SaaS accounting and compliance practices; deletion requests initiate controlled review workflows rather than immediate hard deletes.
- **Spam & Rate Limiting Baseline**: Public forms (workspace registration, contact inquiry, and authentication endpoints) apply standard request rate limiting and server-side bot/spam mitigation prior to persistence.
- **Existing Operational System Boundary**: Existing operational business domains (such as tenant-level inventory, POS, sales, purchasing, warehouses, and operational shipments) remain isolated from the new BlueWave SaaS control plane and link only via explicit deployment/tenant mappings when provisioned.
- **Background Processing Reliability**: Scheduled and asynchronous jobs (renewals, trial expiration, invoice generation, payment retries, usage aggregation, alerts, email delivery, and SLA checks) execute on reliable server-side schedules/queues rather than client-side browser timers.
- **SLA & Notification Defaults**: Default trial duration, invoice payment due days, payment retry intervals, grace period duration, and support SLA response targets are stored in typed platform settings with sensible initial defaults configurable by `sys_admin`.
