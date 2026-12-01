# HTTP Server Route Contracts (`server.handlers`)

**Branch**: `001-bluewave-saas-platform`  
**Pattern**: TanStack Start `createFileRoute('/...')({ server: { handlers: { ... } } })`

---

## 1. `POST /api/webhooks/payments/$provider`
- **File**: `src/routes/api/webhooks/payments/$provider.ts`
- **Auth**: Cryptographic provider webhook signature (no user cookie session).
- **Input**: Raw request body (`await request.text()`) + provider signature headers (`stripe-signature`, etc.).
- **Flow**:
  1. Resolve `PaymentProviderAdapter` by `$provider`. Reject unknown/inactive providers with `404`.
  2. Verify signature using `verifyWebhookSignature(rawBody, headers)` BEFORE parsing/mutating. Return `401 Unauthorized` on invalid signature.
  3. Parse normalized event (`externalEventId`, `eventType`, `paymentReference`, `amount`, `currency`, `status`, `sanitizedPayload`).
  4. Insert into `bluewave_core.payment_webhook_events` (`UNIQUE(provider_id, external_event_id)`). If conflict (`23505`), return `200 OK` `{ deduplicated: true }` immediately.
  5. Execute transactional settlement/failure/refund state transition and mark webhook `processed` (or `failed` with error details for retry).

## 2. `POST /api/usage/events`
- **File**: `src/routes/api/usage/events.ts`
- **Auth**: Server-to-server integration token / tenant API secret verified against hashed credentials (never anonymous browser access).
- **Input JSON (Zod)**:
  ```json
  {
    "tenantId": "uuid",
    "productCode": "shipping_delivery",
    "metricCode": "shipment_created",
    "idempotencyKey": "ship_12345_create",
    "quantity": 1,
    "occurredAt": "2026-11-30T19:00:00Z",
    "sourceSystem": "fleetbase-connector",
    "metadata": { "referenceId": "ord_987" }
  }
  ```
- **Responses**:
  - `201 Created`: Recorded and metered (`included` / `prepaid_package` / `overage`).
  - `200 OK`: `{ deduplicated: true, eventId }` when `(tenant_id, metric_id, idempotency_key)` already exists.
  - `429 Too Many Requests` / `402 Payment Required`: When `enforcement_mode = 'block'` and included + prepaid + hard limit exhausted.

## 3. `GET /api/invoices/$invoiceId/pdf`
- **File**: `src/routes/api/invoices/$invoiceId/pdf.ts`
- **Auth**: `authMiddleware` + `requirePermission('invoices.view')`.
- **Behavior**: Looks up cached PDF in `bluewave_core.billing_documents` (`bluewave-private-docs` bucket) for finalized invoices; generates deterministically if missing, streams `application/pdf` with `Content-Disposition: inline; filename="BW-INV-xxxx.pdf"`. Rejects `draft` invoices from official PDF issuance unless `?preview=true`.

## 4. `POST /api/jobs/run`
- **File**: `src/routes/api/jobs/run.ts`
- **Auth**: `Authorization: Bearer <JOB_RUNNER_SECRET>` verified with timing-safe comparison.
- **Input JSON**: `{ jobCode?: 'trial_expiration' | 'subscription_renewals' | 'invoice_generation' | 'payment_retries' | 'grace_expiration' | 'usage_aggregation' | 'notification_delivery' | 'support_sla_check' | 'all' }`
- **Behavior**: Pops queued `pgmq` messages or evaluates due schedules, records `background_job_runs` (`started`, `succeeded`, `failed`), executes idempotently, and returns run summary JSON.

## 5. SEO & Health Endpoints
- `GET /robots.txt` (`src/routes/robots[.]txt.ts`): Allows public routes, disallows `/admin/*` and `/api/*`, references `Sitemap: <APP_URL>/sitemap.xml`.
- `GET /sitemap.xml` (`src/routes/sitemap[.]xml.ts`): Dynamically builds XML sitemap for static public pages + published products (`v_public_products`).
- `GET /api/health` (`src/routes/api/health.ts`): Returns `{ status: 'ok', timestamp }` (plus optional DB readiness check without leaking internal error details).
