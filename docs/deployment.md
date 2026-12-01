# BlueWave Tech Control Plane — Coolify Deployment, Backup & Rollback Runbook

## 1. Prerequisites & Architecture Isolation

- **Application**: TanStack Start SSR/SSG (`Node 22 + Nitro`) listening on `PORT=3055`.
- **Database Isolation**: All platform control-plane tables, views, functions, RLS policies, and triggers live strictly inside `bluewave_core` on PostgreSQL (`Supabase`). Existing operational `public` tables and `public._prisma_migrations` are never altered.
- **Background Jobs**: Scheduled via `pg_cron` / `pgmq` in PostgreSQL or external Coolify Cron triggering `POST /api/jobs/run` with `Authorization: Bearer <JOB_RUNNER_SECRET>`.

## 2. Environment Variables (Coolify Secrets)

Required server-only environment variables (`src/server/env.ts` rejects startup if missing or if any `VITE_*SECRET*` / `VITE_*SERVICE_ROLE*` key is leaked):

```bash
NODE_ENV=production
PORT=3055
APP_URL=https://control.bluewave.tech
VITE_SUPABASE_URL=https://api.supabase.yourdomain.com
VITE_SUPABASE_ANON_KEY=<anon-jwt>
SUPABASE_SERVICE_ROLE_KEY=<server-only-service-role-jwt>
DATABASE_URL=postgresql://postgres:<pw>@db:5432/postgres?schema=bluewave_core
DIRECT_URL=postgresql://postgres:<pw>@db:5432/postgres
JOB_RUNNER_SECRET=<32+ char cryptographically random hex>
USAGE_INGEST_SECRET=<32+ char cryptographically random hex>
STRIPE_SECRET_KEY=<optional sk_live_...>
STRIPE_WEBHOOK_SECRET=<whsec_...>
RESEND_API_KEY=<optional re_...>
```

## 3. Coolify Deployment Steps

1. Connect the repository branch to Coolify using the root `Dockerfile`.
2. Configure **Healthcheck Path**: `/api/health` (`GET`, expects HTTP `200`).
3. Apply database migrations **in order** before rolling traffic (`0001` through `0020`, followed by `supabase/seed.sql` for idempotent catalog/RBAC/metric defaults):
   ```bash
   for f in supabase/migrations/00*.sql; do psql "$DIRECT_URL" -v ON_ERROR_STOP=1 -f "$f"; done
   psql "$DIRECT_URL" -v ON_ERROR_STOP=1 -f supabase/seed.sql
   ```
4. Configure Coolify Scheduled Task (every 5 minutes) calling `POST https://control.bluewave.tech/api/jobs/run` with header `Authorization: Bearer $JOB_RUNNER_SECRET` and JSON `{"jobCode":"all"}`.

## 4. Backup & Disaster Recovery

- Schedule automated daily logical backups restricted to `bluewave_core` (plus full cluster snapshots via managed Supabase/Docker volume backup):
  ```bash
  pg_dump "$DIRECT_URL" --schema=bluewave_core --format=custom --file="bluewave_core_$(date +%F).dump"
  ```
- Verify restore integrity into a staging database prior to cutover using `pg_restore --schema=bluewave_core`.

## 5. Rollback Procedure

1. In Coolify, click **Redeploy** on the previous verified image digest / commit tag.
2. Confirm `/api/health` returns `{ "status": "ok" }` with zero failed startup env assertions.
3. Because `bluewave_core` migrations use additive `IF NOT EXISTS` and versioned snapshots (`plan_versions`, `billing_snapshot`), rolling back the application container does not corrupt existing operational data or finalized invoice records.
