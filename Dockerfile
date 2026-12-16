# Local foundation only, with no published port or production configuration.
FROM node:24.22.3-bookworm-slim@sha256:873f586f3794f52281bd039bf02c048a0be08fde619338f9941bad1eb6b34530 AS base

FROM base AS volume-owner
# The nested directory is copied when Docker initializes a new named volume.
RUN groupadd --gid 10001 arrpilot \
    && useradd --uid 10001 --gid 10001 --no-create-home --shell /usr/sbin/nologin arrpilot \
    && install -d -o 10001 -g 10001 -m 0700 /var/lib/arrpilot/data /var/lib/arrpilot-archive/data /var/lib/arrpilot-transfer/data

FROM volume-owner AS toolchain
ENV CI=true \
    npm_config_build_from_source=true \
    npm_config_nodedir=/usr/local
# Compile the pinned SQLite addon with this image's own Node headers on each CPU.
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates g++ make openssl python3 \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /workspace
COPY .node-version package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN test "$(node --version)" = "v$(cat .node-version)" \
    && npm install --global "$(node -p "require('./package.json').packageManager")"
# Keep all importers so the exact shared lockfile can be checked.
COPY apps/server/package.json apps/server/package.json
COPY apps/web/package.json apps/web/package.json
COPY packages/core/package.json packages/core/package.json
COPY packages/database/package.json packages/database/package.json
COPY packages/security/package.json packages/security/package.json
COPY packages/ui/package.json packages/ui/package.json

FROM toolchain AS dependencies
# Prisma's optional CLI/TypeScript peers are build-time only for this runtime.
RUN pnpm --filter @arrpilot/server... install --prod --no-optional --frozen-lockfile

FROM toolchain AS build
COPY tsconfig.base.json ./
COPY apps/server/ apps/server/
COPY packages/core/ packages/core/
COPY packages/database/ packages/database/
COPY packages/security/ packages/security/
RUN pnpm install --frozen-lockfile --prod=false \
    && pnpm --filter @arrpilot/server... build

# Bundle the interface independently. Neither the initializer nor the final
# image receives the Web build dependencies or a Web server entrypoint.
FROM toolchain AS web-build
COPY tsconfig.base.json ./
COPY apps/web/ apps/web/
COPY packages/core/ packages/core/
COPY packages/ui/ packages/ui/
RUN pnpm --filter @arrpilot/web... install --frozen-lockfile --prod=false \
    && pnpm --filter @arrpilot/core build \
    && NODE_ENV=production pnpm --filter @arrpilot/web build

# Explicit offline first run on a disposable volume, with Prisma CLI only here.
FROM build AS local-init
# Empty mount points for separate, read-only key volumes or key files.
RUN install -d -m 0755 /run/arrpilot-recovery/data /run/arrpilot-archive-key/data \
    && install -d -o 10001 -g 10001 -m 0700 /var/lib/arrpilot-backup-journal/data \
    && install -d -o 10001 -g 10001 -m 0700 /var/lib/arrpilot-monitoring-receipts/data
USER 10001:10001
CMD ["node", "/workspace/packages/database/tools/initialize-local-image.mjs"]

FROM volume-owner AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY --from=dependencies /workspace/node_modules ./node_modules
COPY --from=dependencies /workspace/apps/server/node_modules ./apps/server/node_modules
COPY --from=dependencies /workspace/packages/database/node_modules ./packages/database/node_modules
COPY --from=build /workspace/apps/server/package.json ./apps/server/package.json
COPY --from=build /workspace/apps/server/dist ./apps/server/dist
COPY --from=web-build /workspace/apps/web/dist ./apps/web/dist
COPY --from=build /workspace/packages/core/package.json ./packages/core/package.json
COPY --from=build /workspace/packages/core/dist ./packages/core/dist
COPY --from=build /workspace/packages/database/package.json ./packages/database/package.json
COPY --from=build /workspace/packages/database/dist ./packages/database/dist
COPY --from=build /workspace/packages/database/prisma/migrations ./packages/database/prisma/migrations
COPY --from=build /workspace/packages/security/package.json ./packages/security/package.json
COPY --from=build /workspace/packages/security/src ./packages/security/src
COPY docker/local-healthcheck.mjs ./docker/local-healthcheck.mjs
COPY docker/local-readiness-probe.mjs ./docker/local-readiness-probe.mjs
USER 10001:10001
STOPSIGNAL SIGTERM
HEALTHCHECK --interval=10s --timeout=3s --start-period=10s --retries=3 CMD ["node", "/app/docker/local-healthcheck.mjs"]
CMD ["node", "/app/apps/server/dist/main.js"]
