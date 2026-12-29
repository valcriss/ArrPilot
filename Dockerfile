# Local foundation only, with no published port or production configuration.
FROM node:24.22.3-alpine3.24@sha256:116b800c3754b440ee0aa3ed2f20f5bf3d99a554bfd9adeea09ea8017f6e85f5 AS base

FROM base AS volume-owner
# The official base is immutable; refresh signed stable-branch security
# packages before compiling native addons. Scan the actual final images.
RUN apk upgrade --no-cache && apk add --no-cache ca-certificates openssl
# The nested directory is copied when Docker initializes a new named volume.
RUN addgroup -g 10001 arrpilot \
    && adduser -D -H -u 10001 -G arrpilot -s /sbin/nologin arrpilot \
    && install -d -o 10001 -g 10001 -m 0700 /var/lib/arrpilot/data /var/lib/arrpilot-archive/data /var/lib/arrpilot-transfer/data

FROM volume-owner AS toolchain
ENV CI=true \
    npm_config_build_from_source=true \
    npm_config_nodedir=/usr/local
# Compile the pinned SQLite addon with this image's own Node headers on each CPU.
RUN apk add --no-cache g++ make python3
WORKDIR /workspace
COPY .node-version package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN test "$(node --version)" = "v$(cat .node-version)" \
    && npm install --global "$(node -p "require('./package.json').packageManager")"
# Keep all importers so the exact shared lockfile can be checked.
COPY apps/server/package.json apps/server/package.json
COPY apps/web/package.json apps/web/package.json
COPY apps/mcp-apps/package.json apps/mcp-apps/package.json
COPY packages/core/package.json packages/core/package.json
COPY packages/database/package.json packages/database/package.json
COPY packages/maintenance/package.json packages/maintenance/package.json
COPY packages/security/package.json packages/security/package.json
COPY packages/ui/package.json packages/ui/package.json

FROM toolchain AS dependencies
# Prisma's optional CLI/TypeScript peers are build-time only for this runtime.
RUN pnpm --filter @arrpilot/server... install --prod --no-optional --frozen-lockfile

# Keep just the server/database dependency closure for offline maintenance,
# including the pinned Prisma CLI, but not the root test/build toolchain.
FROM toolchain AS maintenance-dependencies
RUN pnpm --filter @arrpilot/server... --filter @arrpilot/maintenance install --prod --no-optional --frozen-lockfile \
    && CHECKPOINT_DISABLE=1 node packages/maintenance/node_modules/prisma/build/index.js --version \
    && test -x "$(find node_modules/.pnpm -type f -name 'schema-engine-linux-musl*' -print -quit)"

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
COPY apps/mcp-apps/ apps/mcp-apps/
COPY packages/core/ packages/core/
COPY packages/ui/ packages/ui/
RUN pnpm --filter @arrpilot/web... --filter @arrpilot/mcp-apps... install --frozen-lockfile --prod=false \
    && pnpm --filter @arrpilot/core build \
    && NODE_ENV=production pnpm --filter @arrpilot/web build \
    && NODE_ENV=production pnpm --filter @arrpilot/mcp-apps build

# Neither final image installs packages. Remove the globally bundled package
# managers entirely; do not strip package inventories or suppress scan findings.
FROM volume-owner AS execution-base
RUN rm -rf /usr/local/lib/node_modules /opt/yarn-* \
    && rm -f /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /usr/local/bin/yarn /usr/local/bin/yarnpkg

# Explicit offline first run on a disposable volume, with Prisma CLI only here.
FROM execution-base AS local-init
WORKDIR /workspace
COPY --from=maintenance-dependencies /workspace/node_modules ./node_modules
COPY --from=maintenance-dependencies /workspace/apps/server/node_modules ./apps/server/node_modules
COPY --from=maintenance-dependencies /workspace/packages/database/node_modules ./packages/database/node_modules
COPY --from=maintenance-dependencies /workspace/packages/maintenance/node_modules ./packages/maintenance/node_modules
# Preserve the database module’s normal Prisma resolution path for its offline CLI.
RUN ln -s ../../maintenance/node_modules/prisma ./packages/database/node_modules/prisma
COPY --from=build /workspace/apps/server/package.json ./apps/server/package.json
COPY --from=build /workspace/apps/server/dist ./apps/server/dist
COPY --from=build /workspace/packages/core/package.json ./packages/core/package.json
COPY --from=build /workspace/packages/core/dist ./packages/core/dist
COPY --from=build /workspace/packages/database/package.json ./packages/database/package.json
COPY --from=build /workspace/packages/database/dist ./packages/database/dist
COPY --from=build /workspace/packages/database/src ./packages/database/src
COPY --from=build /workspace/packages/database/tools ./packages/database/tools
COPY --from=build /workspace/packages/database/prisma ./packages/database/prisma
COPY --from=build /workspace/packages/database/prisma.config.ts ./packages/database/prisma.config.ts
COPY --from=build /workspace/packages/security/package.json ./packages/security/package.json
COPY --from=build /workspace/packages/security/src ./packages/security/src
# Empty mount points for separate, read-only key volumes or key files.
RUN install -d -m 0755 /run/arrpilot-recovery/data /run/arrpilot-archive-key/data \
    && install -d -o 10001 -g 10001 -m 0700 /var/lib/arrpilot-backup-journal/data \
    && install -d -o 10001 -g 10001 -m 0700 /var/lib/arrpilot-monitoring-receipts/data
USER 10001:10001
CMD ["node", "/workspace/packages/database/tools/initialize-local-image.mjs"]

FROM execution-base AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY --from=dependencies /workspace/node_modules ./node_modules
COPY --from=dependencies /workspace/apps/server/node_modules ./apps/server/node_modules
COPY --from=dependencies /workspace/packages/database/node_modules ./packages/database/node_modules
COPY --from=build /workspace/apps/server/package.json ./apps/server/package.json
COPY --from=build /workspace/apps/server/dist ./apps/server/dist
COPY --from=web-build /workspace/apps/web/dist ./apps/web/dist
COPY --from=web-build /workspace/apps/mcp-apps/dist ./apps/mcp-apps/dist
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
