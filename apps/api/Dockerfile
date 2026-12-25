# Production image for the API: compiled once at build time, no source mounts.
#
#   docker build -t crm-api apps/api
#
# See docker-compose.prod.yml at the repository root for the full stack.

# --- build: install everything, generate the Prisma client, compile ---------
FROM node:22-bookworm-slim AS build

WORKDIR /app

# openssl: required by Prisma's engines.
RUN apt-get update \
    && apt-get install -y --no-install-recommends openssl ca-certificates \
    && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json ./
COPY prisma ./prisma
COPY prisma.config.ts ./
# postinstall runs `prisma generate`, which only needs DATABASE_URL to be set.
RUN DATABASE_URL=postgresql://build:build@localhost:5432/build npm ci

COPY tsconfig.json tsconfig.build.json nest-cli.json ./
COPY src ./src
RUN DATABASE_URL=postgresql://build:build@localhost:5432/build npm run build

# --- runtime ------------------------------------------------------------------
FROM node:22-bookworm-slim AS runtime

WORKDIR /app

ENV NODE_ENV=production \
    PORT=3000 \
    PLAYWRIGHT_BROWSERS_PATH=/ms-playwright \
    UPLOADS_DIR=/var/lib/crm/uploads

RUN apt-get update \
    && apt-get install -y --no-install-recommends openssl ca-certificates \
    && rm -rf /var/lib/apt/lists/*

# node_modules is kept whole: the Prisma CLI (migrations at start-up) and tsx
# (`npm run provision`, `provision:super-admin`) are devDependencies.
COPY --from=build /app/package.json /app/package-lock.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
# The provision and whatsapp scripts run from source, and need the generated
# Prisma client in it.
COPY --from=build /app/src ./src
COPY prisma ./prisma
COPY prisma.config.ts tsconfig.json ./

# Chromium for PDF documents, with the system libraries it needs.
RUN npx playwright install --with-deps chromium \
    && rm -rf /var/lib/apt/lists/* \
    && mkdir -p "$UPLOADS_DIR" \
    && chown -R node:node "$UPLOADS_DIR"

COPY docker/entrypoint.sh /usr/local/bin/entrypoint.sh
RUN chmod +x /usr/local/bin/entrypoint.sh

USER node
EXPOSE 3000
VOLUME ["/var/lib/crm/uploads"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
    CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

ENTRYPOINT ["entrypoint.sh"]
CMD ["node", "dist/src/main"]
