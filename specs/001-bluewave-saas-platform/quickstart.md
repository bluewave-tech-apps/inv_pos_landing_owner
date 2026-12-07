# Developer Quickstart: BlueWave Tech SaaS Platform & Control Plane

**Branch**: `001-bluewave-saas-platform`  
**Target Stack**: TanStack Start · TypeScript · Tailwind CSS v4 · shadcn/ui · Supabase SSR · `bluewave_core`

---

## 1. Prerequisites

- **Node.js**: `22+`
- **Package Manager**: `pnpm` (`corepack enable` or existing global install)
- **Docker**: Local Supabase stack running (`supabase-inventory-db` on `:5433`, `supabase-inventory-kong` on `:8001`, `supabase-inventory-rest`)

Verify local database connectivity (non-destructive read check):

```powershell
docker exec supabase-inventory-db psql -U postgres -d inventory -c "SELECT version();"
```

---

## 2. Environment Variable Security Remediation

Before building or running Phase 1+, ensure `.env` does **NOT** expose the Supabase service-role key via a `VITE_` prefix:

1. In local `.env`, rename `VITE_SUPABASE_SECRET_KEY="..."` to `SUPABASE_SERVICE_ROLE_KEY="..."`.
2. Keep `VITE_SUPABASE_URL="http://localhost:8001"` and `VITE_SUPABASE_KEY="..."` (publishable/anon key) intact so existing local setups continue working.
3. Add server-only secrets as needed in `.env` (never prefixed with `VITE_`):
   - `SUPABASE_SERVICE_ROLE_KEY`
   - `JOB_RUNNER_SECRET`
   - `STRIPE_SECRET_KEY` / `STRIPE_WEBHOOK_SECRET` (optional until live Stripe testing)
   - `SMTP_HOST` / `RESEND_API_KEY` (optional for live email dispatch)
4. Startup validation (`src/server/env.ts`) rejects boot if any `VITE_*SECRET*` or `VITE_*SERVICE_ROLE*` key exists.

---

## 3. Expose `bluewave_core` to PostgREST

- **Local Docker Supabase**: Update `PGRST_DB_SCHEMAS` for `supabase-inventory-rest` to `public,graphql_public,bluewave_core` (and restart `supabase-inventory-rest`), OR configure `ALTER ROLE authenticator SET pgrst.db_schemas = 'public, graphql_public, bluewave_core'; NOTIFY pgrst, 'reload config';` after creating `bluewave_core`.
- **Supabase Cloud (`eeevwjubovrfdjdosdnp`)**: In Supabase Dashboard → **Settings → API → Exposed schemas**, add `bluewave_core`.

---

## 4. Database Migrations & Seed (Phase 1+ Execution)

Apply migrations sequentially (`0001` through `0020`) without modifying `public`:

```powershell
# Apply all bluewave_core migrations locally in deterministic order
Get-ChildItem supabase/migrations/*.sql | Sort-Object Name | ForEach-Object {
  Get-Content $_.FullName -Raw | docker exec -i supabase-inventory-db psql -U postgres -d inventory -v ON_ERROR_STOP=1
}

# Run idempotent foundation seed
Get-Content supabase/seed.sql -Raw | docker exec -i supabase-inventory-db psql -U postgres -d inventory -v ON_ERROR_STOP=1
```

Generate strict TypeScript types directly from the live `bluewave_core` schema:

```powershell
pnpm db:types
# Executes: supabase gen types typescript --db-url "$DIRECT_URL" --schema bluewave_core > src/types/database.types.ts
```

---

## 5. Bootstrap Initial `sys_admin` User

After creating or selecting an Auth user in `auth.users` for platform administration:

1. Insert the staff record into `bluewave_core.platform_users` (`auth_user_id`, `email`, `full_name`, `status = 'active'`, `is_active = true`).
2. Assign the `sys_admin` role in `bluewave_core.platform_user_roles`.
3. Operational tenant users in `auth.users` without a `platform_users` row remain blocked from `/admin/*`.

---

## 6. Run & Verify

```powershell
pnpm install
pnpm dev            # Starts TanStack Start dev server (PORT=3055 or 3000)
pnpm typecheck      # tsc --noEmit
pnpm lint           # Biome lint, formatting & import checks
pnpm test           # Vitest unit & business logic suite
pnpm test:integration # Vitest RBAC, idempotency, billing & RLS verification
```
