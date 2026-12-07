# TEST_READY — BlueWave Tech SaaS Platform & Control Plane (`001-bluewave-saas-platform`)

**Suite Type**: Opaque-Box End-to-End Test Suite (`tests/e2e/`)  
**Status**: Complete (`347` Tier 1–4 tests + `8` Harness Self-Checks = `355` total executable tests)  
**Authoritative Spec**: `TEST_INFRA.md` & `specs/001-bluewave-saas-platform/`

---

## Test Runner

```bash
# 1. Validate TypeScript syntax (erasable TS, extensionless imports, zero src/ imports, zero skip/todo) & self-checks
node tests/e2e/run-e2e.mjs --dry-run

# 2. List all discovered E2E tests across Tiers 1-4 and self-checks
node tests/e2e/run-e2e.mjs --list

# 3. Probe local services (:3155 SSR, :8001 GoTrue/PostgREST, :5433 Postgres, bluewave_core schema)
node tests/e2e/run-e2e.mjs --check-env

# 4. Run full opaque-box E2E suite (requires BlueWave SSR server on :3155 + local Supabase)
node tests/e2e/run-e2e.mjs
# Or directly via standalone Vitest E2E config:
pnpm exec vitest run --config tests/e2e/vitest.e2e.config.ts
```

---

## Coverage Summary

| Tier                               | Scope                                                       | Files                                                   | Planned / Required       | Executable Tests |
| ---------------------------------- | ----------------------------------------------------------- | ------------------------------------------------------- | ------------------------ | ---------------- |
| **Harness Self-Check**             | Env, HTTP, DB, Auth, Playwright, Assertions, Factories, CLI | `1` (`self-check.e2e.test.ts`)                          | `8` self-checks          | **`8`**          |
| **Tier 1**                         | Isolated Feature Happy Paths (`FR-001`–`FR-030` × `5`)      | `7` (`tests/e2e/tier1/*.test.ts`)                       | `150` (`5` per FR)       | **`150`**        |
| **Tier 2**                         | Boundary, Corner & Negative Cases (`FR-001`–`FR-030` × `5`) | `7` (`tests/e2e/tier2/*.test.ts`)                       | `150` (`5` per FR)       | **`150`**        |
| **Tier 3**                         | Cross-Feature Pairwise Combinations (`#1`–`#32`)            | `2` (`tests/e2e/tier3/cross-feature-part{1,2}.test.ts`) | `>= 30` (`32` matrix)    | **`32`**         |
| **Tier 4**                         | Real-World Application Scenarios (`#1`–`#15`)               | `2` (`tests/e2e/tier4/real-world-part{1,2}.test.ts`)    | `>= 15` (`15` scenarios) | **`15`**         |
| **Total (Tiers 1–4)**              | **All `FR-001`–`FR-030` & `SC-001`–`SC-010`**               | **`18` (`tier{1,2,3,4}`)**                              | **`>= 345`**             | **`347`**        |
| **Grand Total (incl. Self-Check)** | **Full `tests/e2e/` Suite**                                 | **`19` test files (`27` `.ts` files)**                  | **`355`**                | **`355`**        |

---

## Feature Checklist (`FR-001`–`FR-030`)

| FR       | Feature / Domain                                                | Tier 1 | Tier 2 | Tier 3 | Tier 4 | Linked SCs         | Test Files                                                                                                                                                                                                                         |
| -------- | --------------------------------------------------------------- | ------ | ------ | ------ | ------ | ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `FR-001` | Public Website & i18n/RTL Readiness                             | 5      | 5      | ✓      | ✓      | `SC-001`           | `tier1/fr-001-004-public.test.ts`, `tier2/fr-001-004-public.test.ts`, `tier3/cross-feature-part2.test.ts`, `tier4/real-world-part1.test.ts`                                                                                        |
| `FR-002` | Public Product Catalog & Built-in Shipping Highlight            | 5      | 5      | ✓      | ✓      | `SC-001`           | `tier1/fr-001-004-public.test.ts`, `tier2/fr-001-004-public.test.ts`, `tier3/cross-feature-part1.test.ts`, `tier4/real-world-part1.test.ts`, `tier4/real-world-part2.test.ts`                                                      |
| `FR-003` | Public Customer References                                      | 5      | 5      | ✓      | ✓      | `SC-006`           | `tier1/fr-001-004-public.test.ts`, `tier2/fr-001-004-public.test.ts`, `tier3/cross-feature-part1.test.ts`, `tier4/real-world-part2.test.ts`                                                                                        |
| `FR-004` | Public Registration & Categorized Inquiries                     | 5      | 5      | ✓      | ✓      | `SC-001`           | `tier1/fr-001-004-public.test.ts`, `tier2/fr-001-004-public.test.ts`, `tier3/cross-feature-part1.test.ts`, `tier3/cross-feature-part2.test.ts`, `tier4/real-world-part1.test.ts`                                                   |
| `FR-005` | Staff Auth & Session Flows                                      | 5      | 5      | ✓      | ✓      | `SC-002`           | `tier1/fr-005-008-028-029-auth-rbac.test.ts`, `tier2/fr-005-008-028-029-auth-rbac.test.ts`, `tier4/real-world-part1.test.ts`                                                                                                       |
| `FR-006` | Identity Separation (`auth.users` vs `platform_users`)          | 5      | 5      | ✓      | ✓      | `SC-002`           | `tier1/fr-005-008-028-029-auth-rbac.test.ts`, `tier2/fr-005-008-028-029-auth-rbac.test.ts`, `tier3/cross-feature-part1.test.ts`, `tier4/real-world-part1.test.ts`, `tier4/real-world-part2.test.ts`                                |
| `FR-007` | Dual-Layer RBAC & Permission Overrides                          | 5      | 5      | ✓      | ✓      | `SC-002`           | `tier1/fr-005-008-028-029-auth-rbac.test.ts`, `tier2/fr-005-008-028-029-auth-rbac.test.ts`, `tier3/cross-feature-part1.test.ts`, `tier4/real-world-part1.test.ts`, `tier4/real-world-part2.test.ts`                                |
| `FR-008` | `sys_admin`-Exclusive Registration Approval AuthZ               | 5      | 5      | ✓      | ✓      | `SC-002`           | `tier1/fr-005-008-028-029-auth-rbac.test.ts`, `tier2/fr-005-008-028-029-auth-rbac.test.ts`, `tier3/cross-feature-part1.test.ts`, `tier4/real-world-part1.test.ts`                                                                  |
| `FR-009` | Registration Lifecycle & Mandatory Rejection Reason             | 5      | 5      | ✓      | ✓      | `SC-003`           | `tier1/fr-009-012-tenants.test.ts`, `tier2/fr-009-012-tenants.test.ts`, `tier4/real-world-part1.test.ts`                                                                                                                           |
| `FR-010` | Transactional Idempotent Tenant Provisioning                    | 5      | 5      | ✓      | ✓      | `SC-003`, `SC-010` | `tier1/fr-009-012-tenants.test.ts`, `tier2/fr-009-012-tenants.test.ts`, `tier3/cross-feature-part1.test.ts`, `tier4/real-world-part1.test.ts`                                                                                      |
| `FR-011` | Tenant Profile, Domains, Contacts, Onboarding & Governance      | 5      | 5      | ✓      | ✓      | `SC-006`, `SC-010` | `tier1/fr-009-012-tenants.test.ts`, `tier2/fr-009-012-tenants.test.ts`, `tier3/cross-feature-part1.test.ts`, `tier3/cross-feature-part2.test.ts`, `tier4/real-world-part2.test.ts`                                                 |
| `FR-012` | Independent 8-State Tenant Lifecycle                            | 5      | 5      | ✓      | ✓      | `SC-010`           | `tier1/fr-009-012-tenants.test.ts`, `tier2/fr-009-012-tenants.test.ts`, `tier3/cross-feature-part1.test.ts`, `tier4/real-world-part1.test.ts`                                                                                      |
| `FR-013` | Product Catalog, Modules, Media & Versions                      | 5      | 5      | ✓      | ✓      | `SC-001`           | `tier1/fr-013-016-catalog-entitlements.test.ts`, `tier2/fr-013-016-catalog-entitlements.test.ts`, `tier3/cross-feature-part1.test.ts`, `tier3/cross-feature-part2.test.ts`, `tier4/real-world-part2.test.ts`                       |
| `FR-014` | Dynamic Plans, Features, Limits & Add-ons                       | 5      | 5      | ✓      | ✓      | `SC-001`, `SC-007` | `tier1/fr-013-016-catalog-entitlements.test.ts`, `tier2/fr-013-016-catalog-entitlements.test.ts`, `tier3/cross-feature-part1.test.ts`, `tier4/real-world-part1.test.ts`                                                            |
| `FR-015` | Non-Retroactive Plan Versioning                                 | 5      | 5      | ✓      | ✓      | `SC-004`, `SC-007` | `tier1/fr-013-016-catalog-entitlements.test.ts`, `tier2/fr-013-016-catalog-entitlements.test.ts`, `tier3/cross-feature-part1.test.ts`, `tier4/real-world-part1.test.ts`                                                            |
| `FR-016` | Centralized Entitlements & Overrides                            | 5      | 5      | ✓      | ✓      | `SC-007`           | `tier1/fr-013-016-catalog-entitlements.test.ts`, `tier2/fr-013-016-catalog-entitlements.test.ts`, `tier3/cross-feature-part1.test.ts`, `tier4/real-world-part1.test.ts`                                                            |
| `FR-017` | Subscription Lifecycle                                          | 5      | 5      | ✓      | ✓      | `SC-010`           | `tier1/fr-017-020-billing.test.ts`, `tier2/fr-017-020-subscriptions-billing.test.ts`, `tier3/cross-feature-part1.test.ts`, `tier3/cross-feature-part2.test.ts`, `tier4/real-world-part2.test.ts`                                   |
| `FR-018` | Control-Plane Billing, Customers, Sequences, Taxes & Coupons    | 5      | 5      | ✓      | ✓      | `SC-004`           | `tier1/fr-017-020-billing.test.ts`, `tier2/fr-017-020-subscriptions-billing.test.ts`, `tier3/cross-feature-part1.test.ts`, `tier3/cross-feature-part2.test.ts`, `tier4/real-world-part1.test.ts`                                   |
| `FR-019` | Immutable Invoices, Credit Notes & PDFs                         | 5      | 5      | ✓      | ✓      | `SC-004`           | `tier1/fr-017-020-billing.test.ts`, `tier2/fr-017-020-subscriptions-billing.test.ts`, `tier3/cross-feature-part1.test.ts`, `tier3/cross-feature-part2.test.ts`, `tier4/real-world-part1.test.ts`, `tier4/real-world-part2.test.ts` |
| `FR-020` | Payment Provider Adapter, Allocations & Refunds                 | 5      | 5      | ✓      | ✓      | `SC-005`           | `tier1/fr-017-020-billing.test.ts`, `tier2/fr-017-020-subscriptions-billing.test.ts`, `tier3/cross-feature-part2.test.ts`, `tier4/real-world-part1.test.ts`                                                                        |
| `FR-021` | Signed Idempotent Payment Webhooks                              | 5      | 5      | ✓      | ✓      | `SC-005`           | `tier1/fr-021-024-webhooks-usage-currency.test.ts`, `tier2/fr-021-024-webhooks-usage-currency.test.ts`, `tier3/cross-feature-part2.test.ts`, `tier4/real-world-part1.test.ts`                                                      |
| `FR-022` | Idempotent Shipping & Usage Event Ingestion                     | 5      | 5      | ✓      | ✓      | `SC-005`           | `tier1/fr-021-024-webhooks-usage-currency.test.ts`, `tier2/fr-021-024-webhooks-usage-currency.test.ts`, `tier3/cross-feature-part2.test.ts`, `tier4/real-world-part1.test.ts`                                                      |
| `FR-023` | Usage Quotas, Prepaid Packages, Alerts & Enforcement            | 5      | 5      | ✓      | ✓      | `SC-005`           | `tier1/fr-021-024-webhooks-usage-currency.test.ts`, `tier2/fr-021-024-webhooks-usage-currency.test.ts`, `tier3/cross-feature-part1.test.ts`, `tier3/cross-feature-part2.test.ts`, `tier4/real-world-part1.test.ts`                 |
| `FR-024` | Launch Payment, Multi-Currency & VAT/Tax Config                 | 5      | 5      | ✓      | ✓      | `SC-004`, `SC-005` | `tier1/fr-021-024-webhooks-usage-currency.test.ts`, `tier2/fr-021-024-webhooks-usage-currency.test.ts`, `tier4/real-world-part1.test.ts`                                                                                           |
| `FR-025` | Support Tickets, Inquiries & SLA Internal-Note Isolation        | 5      | 5      | ✓      | ✓      | `SC-008`           | `tier1/fr-025-027-030-ops.test.ts`, `tier2/fr-025-027-030-ops.test.ts`, `tier3/cross-feature-part2.test.ts`, `tier4/real-world-part1.test.ts`                                                                                      |
| `FR-026` | Centralized Notifications Center & Delivery Logs                | 5      | 5      | ✓      | ✓      | `SC-008`           | `tier1/fr-025-027-030-ops.test.ts`, `tier2/fr-025-027-030-ops.test.ts`, `tier3/cross-feature-part1.test.ts`, `tier3/cross-feature-part2.test.ts`, `tier4/real-world-part2.test.ts`                                                 |
| `FR-027` | Live Executive Dashboard KPIs & Reports                         | 5      | 5      | ✓      | ✓      | `SC-009`           | `tier1/fr-025-027-030-ops.test.ts`, `tier2/fr-025-027-030-ops.test.ts`, `tier3/cross-feature-part2.test.ts`, `tier4/real-world-part2.test.ts`                                                                                      |
| `FR-028` | Immutable Platform Audit Logs                                   | 5      | 5      | ✓      | ✓      | `SC-002`           | `tier1/fr-005-008-028-029-auth-rbac.test.ts`, `tier2/fr-005-008-028-029-auth-rbac.test.ts`, `tier3/cross-feature-part1.test.ts`, `tier4/real-world-part1.test.ts`, `tier4/real-world-part2.test.ts`                                |
| `FR-029` | Typed Platform Settings & Lockout Guard                         | 5      | 5      | ✓      | ✓      | `SC-002`           | `tier1/fr-005-008-028-029-auth-rbac.test.ts`, `tier2/fr-005-008-028-029-auth-rbac.test.ts`, `tier3/cross-feature-part1.test.ts`, `tier3/cross-feature-part2.test.ts`, `tier4/real-world-part2.test.ts`                             |
| `FR-030` | Idempotent Background Jobs (`pg_cron`, `pgmq`, `/api/jobs/run`) | 5      | 5      | ✓      | ✓      | `SC-007`, `SC-010` | `tier1/fr-025-027-030-ops.test.ts`, `tier2/fr-025-027-030-ops.test.ts`, `tier3/cross-feature-part2.test.ts`, `tier4/real-world-part2.test.ts`                                                                                      |

---

## Tier 3 & Tier 4 Suite Inventory

- **Tier 3 (`32` tests)**:
  - `tests/e2e/tier3/cross-feature-part1.test.ts` (`16` tests: `Tier3-01`–`Tier3-16`)
  - `tests/e2e/tier3/cross-feature-part2.test.ts` (`16` tests: `Tier3-17`–`Tier3-32`)
- **Tier 4 (`15` scenarios)**:
  - `tests/e2e/tier4/real-world-part1.test.ts` (`8` scenarios: `Tier4-01`–`Tier4-08`)
  - `tests/e2e/tier4/real-world-part2.test.ts` (`7` scenarios: `Tier4-09`–`Tier4-15`)
