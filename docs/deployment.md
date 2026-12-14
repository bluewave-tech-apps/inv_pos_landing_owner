# BlueWave Tech Control Plane — Coolify Deployment, Backup & Rollback Runbook

## 1. Prerequisites & Architecture Isolation

- **Application**: TanStack Start SSR/SSG (`Node 24 + Nitro`) binding `HOST=0.0.0.0` and listening on `PORT=4000` (exposed on port `4000` to match the Coolify Traefik reverse proxy).
- **Database Isolation**: All platform control-plane tables, views, functions, RLS policies, and triggers live strictly inside `bluewave_core` on PostgreSQL (`Supabase`). Existing operational `public` tables and `public._prisma_migrations` are never altered.
- **Background Jobs**: Scheduled via `pg_cron` / `pgmq` in PostgreSQL or external Coolify Cron triggering `POST /api/jobs/run` with `Authorization: Bearer <JOB_RUNNER_SECRET>`.

## 2. Coolify Environment Variables (Build + Runtime vs Runtime Only)

`src/server/env.ts` validates required server configuration at runtime and rejects startup if required keys are missing or if any `VITE_*SECRET*` / `VITE_*SERVICE_ROLE*` variable is exposed to the client.

### Build + Runtime (Passed as Docker Build `ARG`s and Runtime Env)

Vite statically inlines `VITE_*` variables into the client bundle during `pnpm build`. Mark these as **Build + Runtime** in Coolify:

```bash
VITE_SUPABASE_URL=http://supabasekong-rulbwcoscncgpuq6ghnsoriu.79.72.6.5.sslip.io
VITE_SUPABASE_KEY=<anon-jwt>
```

> **Note on HTTPS Mixed Content**: When `APP_URL` is `https://` while `VITE_SUPABASE_URL` is `http://`, browsers will block client-side Supabase Realtime WebSocket (`ws://`) connections on HTTPS pages until Supabase Kong is switched to `https://` in Coolify (at which point update `VITE_SUPABASE_URL` and redeploy). Server-side SSR and API routes are unaffected.

### Runtime Only (Server Secrets & Pool Tuning)

Mark all server secrets and database settings as **Runtime Only** in Coolify:

```bash
NODE_ENV=production
HOST=0.0.0.0
PORT=4000
SHUTDOWN_TIMEOUT_MS=15000
APP_URL=https://f2tuz14xnam9c27bi04tixvj.79.72.6.5.sslip.io

SUPABASE_SERVICE_ROLE_KEY=<server-only-service-role-jwt>
DATABASE_URL=postgresql://postgres:<pw>@<db-host>:6543/postgres?pgbouncer=true
DIRECT_URL=postgresql://postgres:<pw>@<db-host>:15432/postgres

PG_SSL=no-verify
PG_SSL_REJECT_UNAUTHORIZED=false
PG_POOL_MAX=10
PG_IDLE_TIMEOUT_MS=30000
PG_CONNECTION_TIMEOUT_MS=5000

JOB_RUNNER_SECRET=<64-char hex secret>
USAGE_INGEST_SECRET=<64-char hex secret>
STRIPE_SECRET_KEY=<optional sk_live_...>
STRIPE_WEBHOOK_SECRET=<optional whsec_...>
RESEND_API_KEY=<optional re_...>
```

## 3. Coolify Deployment Steps

1. Connect the repository branch (`prod`) to Coolify with **Build Pack** set to `Dockerfile` (root `Dockerfile`).
2. Configure **Ports Exposes**: `4000`.
3. Configure **Healthcheck**:
   - **Path**: `/api/health`
   - **Port**: `4000`
   - **Method**: `GET` (expects HTTP `200` with `{"status":"ok","database":"connected","schema":"bluewave_core"}`).
4. Ensure self-hosted Supabase PostgREST includes `bluewave_core` in `PGRST_DB_SCHEMAS`.
5. When shipping new `bluewave_core` SQL migrations (`0001` through `0024`), apply them before rolling traffic using the repository push script:
   ```bash
   node scripts/push-bluewave-schema.mjs --env-file=.env.production --seed=foundation
   ```
   (Use `--seed=none` if foundation seed data is already applied.)
6. Configure a Coolify Scheduled Task (every 5 minutes) calling `POST https://<your-domain>/api/jobs/run` with header `Authorization: Bearer $JOB_RUNNER_SECRET` and JSON `{"jobCode":"all"}`.

## 4. Backup & Disaster Recovery

- Schedule automated daily logical backups restricted to `bluewave_core` (plus full cluster snapshots via managed Supabase/Docker volume backup):
  ```bash
  pg_dump "$DIRECT_URL" --schema=bluewave_core --format=custom --file="bluewave_core_$(date +%F).dump"
  ```
- Verify restore integrity into a staging database prior to cutover using `pg_restore --schema=bluewave_core`.

## 5. Rollback Procedure

1. In Coolify, click **Redeploy** on the previous verified image digest / commit tag.
2. Confirm `/api/health` returns `{ "status": "ok" }` on port `4000` with zero failed startup env assertions.
3. Because `bluewave_core` migrations use additive `IF NOT EXISTS` and versioned snapshots (`plan_versions`, `billing_snapshot`), rolling back the application container does not corrupt existing operational data or finalized invoice records.
