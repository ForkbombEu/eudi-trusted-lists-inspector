# EUDI Trust Inspector — production image for the Fastify API and web UI.
# Build: docker build --build-arg BUILD_REVISION="$(git rev-parse HEAD)" -t eudi-trust-inspector .
#        (Coolify: Advanced > Source commit availability > "Available during build" supplies SOURCE_COMMIT.)
# Run:   docker run --rm -p 3000:3000 eudi-trust-inspector

ARG NODE_VERSION=24.13.0

FROM node:${NODE_VERSION}-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json ./
COPY src ./src
# Deployed revision embedded in dist/build-revision.json; both empty means unavailable.
# Declared after `npm ci` so a new commit only invalidates the build layer.
# No `=` default: Coolify injects `ARG SOURCE_COMMIT=<sha>` after FROM, and an
# empty default here would reset that value before the build reads it.
ARG BUILD_REVISION
ARG SOURCE_COMMIT
RUN npm run build

FROM node:${NODE_VERSION}-bookworm-slim AS runtime
# xmlsec1 verifies XML signatures; xmllint (libxml2-utils) validates XML Schema.
RUN apt-get update \
  && apt-get install -y --no-install-recommends xmlsec1 libxml2-utils ca-certificates \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NODE_ENV=production \
  HOST=0.0.0.0 \
  PORT=3000 \
  DATA_DIR=/app/data
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /app/dist ./dist
COPY openapi ./openapi
COPY schemas ./schemas
# Saved audit runs; mount persistent storage here so shared run links survive redeployments.
RUN mkdir -p /app/data && chown node:node /app/data
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/healthz').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "dist/api/server.js"]
