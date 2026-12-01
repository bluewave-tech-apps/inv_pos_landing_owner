# Production multi-stage Dockerfile for BlueWave Tech Control Plane (TanStack Start + Nitro)
FROM node:22-alpine AS base
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
RUN corepack enable

FROM base AS deps
WORKDIR /app
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile

FROM base AS build
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN pnpm build

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3055

RUN addgroup --system --gid 1001 nodejs && adduser --system --uid 1001 bluewave
COPY --from=build /app/.output ./.output
COPY --from=build /app/package.json ./package.json

USER bluewave
EXPOSE 3055

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3055/api/health || exit 1

CMD ["node", ".output/server/index.mjs"]
