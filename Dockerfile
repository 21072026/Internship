# Node major: the one the tests run on (scripts/test/node-version.test.mjs keeps
# the two equal). It is also the largest lever on server CPU we have measured:
# the same build answers 2 to 2.7 times the requests on 24 that it did on 20
# (#4353), and 20 has had no security fixes since 2026-04-30. Debian is
# named so a base-image move is a deliberate change (Prisma's engine links
# against its OpenSSL).
# ---- dependencies ----
FROM node:24-bookworm-slim AS deps
WORKDIR /app
COPY package*.json ./
# --ignore-scripts skips the postinstall `prisma generate` which needs
# prisma/schema.prisma — not available in this layer. The builder stage
# runs `prisma generate` explicitly once all source files are present.
RUN npm ci --ignore-scripts

# ---- builder ----
FROM node:24-bookworm-slim AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .

# Generate Prisma client (no DB connection needed at this stage)
RUN npx prisma generate

# Deployment flavour ('preview' | 'production'). NEXT_PUBLIC_* is inlined at
# build time, so it must be present here (not just at runtime). Preview builds
# pass 'preview' to get the green accent; production defaults to 'production'.
ARG NEXT_PUBLIC_APP_ENV=production

# Release stamps (#1457): which commit added each pending release fragment, and
# when. next.config.js turns them into one dated, sha-stamped release per
# pending change. .dockerignore excludes .git, so the build cannot read them
# itself — build-image.yml computes them on the runner. Empty is valid (a hand
# rolled `docker build`): the versions are still derived, just undated.
ARG RELEASE_STAMPS=""

# Browser error reporter (#1600): "1" attaches the listeners that post to our
# own /api/telemetry/errors relay. Inlined at build time; empty = off. The DSN
# itself is a runtime secret and never a build arg.
ARG NEXT_PUBLIC_ERROR_TRACKING=""
# Core Web Vitals sample rate (#1593), 0..1; empty = off. Inlined at build time.
ARG NEXT_PUBLIC_WEB_VITALS_SAMPLE_RATE=""

# Provide dummy env vars so Next.js can analyse routes without a live DB.
# Real secrets are injected at runtime via `docker run -e`.
ENV NEXT_TELEMETRY_DISABLED=1 \
    NEXT_PUBLIC_APP_ENV=$NEXT_PUBLIC_APP_ENV \
    RELEASE_STAMPS=$RELEASE_STAMPS \
    NEXT_PUBLIC_ERROR_TRACKING=$NEXT_PUBLIC_ERROR_TRACKING \
    NEXT_PUBLIC_WEB_VITALS_SAMPLE_RATE=$NEXT_PUBLIC_WEB_VITALS_SAMPLE_RATE \
    DATABASE_URL="mysql://build:build@127.0.0.1:3306/build" \
    NEXTAUTH_SECRET="build-placeholder" \
    NEXTAUTH_URL="http://localhost:3000"

# Build-only heap ceiling; the runtime stage keeps its own default. Lint and tsc
# run in one worker here and reach ~5 GB, so 4 GiB failed a preview deploy.
# `1` skips lint and tsc inside `next build` (next.config.js). Topic images only.
ARG NEXT_SKIP_BUILD_CHECKS=""
RUN NODE_OPTIONS=--max-old-space-size=7168 NEXT_SKIP_BUILD_CHECKS=$NEXT_SKIP_BUILD_CHECKS npm run build

# ---- runner ----
FROM node:24-bookworm-slim AS runner
WORKDIR /app
# Commit SHA baked in at build time (CI passes --build-arg GIT_SHA), surfaced
# in the UI footer so a running deployment can be traced back to its commit.
ARG GIT_SHA=dev
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    GIT_SHA=$GIT_SHA

# OpenSSL is required by the Prisma schema engine (used at runtime for `prisma db push`)
RUN apt-get update -y && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*

COPY --from=builder /app/public ./public
COPY --from=builder /app/.next ./.next
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/package.json ./package.json
# Prisma schema + engine needed for `prisma db push` and runtime queries
COPY --from=builder /app/prisma ./prisma
# The deploy's data migrations that live under scripts/ (#1540): the registry
# (prisma/backfills/registry.mjs) runs them from THIS image, and before this
# line they were not in it — `node scripts/backfill-requisitions.mjs` failed
# with MODULE_NOT_FOUND on every deploy, hidden by `|| true` (#1385).
# scripts/test/backfill-registry.test.mjs fails if a registered script is
# missing here.
COPY --from=builder /app/scripts/backfill-requisitions.mjs /app/scripts/requisition-backfill-lib.mjs /app/scripts/backfill-applications.mjs /app/scripts/applications-backfill-lib.mjs /app/scripts/backfill-company-memberships.mjs ./scripts/

EXPOSE 3000
CMD ["npm", "start"]
