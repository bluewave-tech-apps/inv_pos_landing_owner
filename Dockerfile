# Production multi-stage Dockerfile for BlueWave Tech Control Plane (TanStack Start + Nitro)
FROM node:24-alpine AS base
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable && corepack prepare pnpm@10.26.1 --activate

FROM base AS deps
WORKDIR /app
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile

FROM base AS build
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .

# Vite inlines VITE_* variables into the client bundle at build time.
# Mark VITE_SUPABASE_URL & VITE_SUPABASE_KEY (or VITE_SUPABASE_ANON_KEY) as Build + Runtime in Coolify.
ARG VITE_SUPABASE_URL
ARG VITE_SUPABASE_KEY
ARG VITE_SUPABASE_ANON_KEY
ARG VITE_FLEETBASE_CONSOLE_URL

RUN pnpm build

FROM node:24-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=4000

RUN apk add --no-cache curl \
  && addgroup --system --gid 1001 nodejs \
  && adduser --system --uid 1001 bluewave
COPY --from=build --chown=bluewave:nodejs /app/.output ./.output
COPY --from=build --chown=bluewave:nodejs /app/package.json ./package.json
COPY --from=build --chown=bluewave:nodejs /app/src/server/billing/fonts ./src/server/billing/fonts

USER bluewave
EXPOSE 4000

HEALTHCHECK --interval=10s --timeout=5s --start-period=15s --retries=3 \
  CMD curl -fsS "http://127.0.0.1:${PORT:-4000}/api/health" || exit 1

CMD ["node", ".output/server/index.mjs"]
