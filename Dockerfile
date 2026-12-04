# syntax=docker/dockerfile:1

# --- Stage 1: build the client (React + Vite) ---
FROM node:22-alpine AS client-build
WORKDIR /app/client
COPY client/package*.json ./
RUN npm ci
COPY client/ ./
RUN npm run build

# --- Stage 2: build the server (TypeScript) ---
FROM node:22-alpine AS server-build
WORKDIR /app/server
COPY server/package*.json ./
RUN npm ci
COPY server/ ./
RUN npm run build

# --- Stage 3: production dependencies (better-sqlite3 needs its native build) ---
FROM node:22-alpine AS server-deps
WORKDIR /app/server
COPY server/package*.json ./
RUN npm ci --omit=dev && npm cache clean --force

# --- Stage 4: runtime ---
FROM node:22-alpine AS runtime
LABEL org.opencontainers.image.title="Cairn" \
      org.opencontainers.image.description="Trail markers for all your repos: a self-hosted ticket tracker with Kanban and MCP." \
      org.opencontainers.image.source="https://github.com/WalkeU/cairn" \
      org.opencontainers.image.licenses="MIT"

RUN apk add --no-cache su-exec \
    && rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx

WORKDIR /app
ENV NODE_ENV=production \
    DATA_DIR=/app/data \
    PORT=3000

COPY --from=server-deps /app/server/node_modules ./server/node_modules
COPY server/package.json ./server/
COPY --from=server-build /app/server/dist ./server/dist
COPY --from=client-build /app/client-dist ./client-dist
COPY docker/entrypoint.sh /usr/local/bin/cairn-entrypoint
RUN chmod +x /usr/local/bin/cairn-entrypoint \
    && mkdir -p /app/data && chown node:node /app/data

VOLUME ["/app/data"]
EXPOSE 3000

# No curl/wget in the alpine image: probe /healthz with node's built-in fetch.
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

# The entrypoint fixes /app/data ownership, then runs the app as the "node" user.
ENTRYPOINT ["cairn-entrypoint"]
CMD ["node", "server/dist/index.js"]
