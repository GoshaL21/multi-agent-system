# syntax=docker/dockerfile:1
# Sandbox-owned server image for the fixed profile (Next.js + npm), spec §4.
# Build context = the run workspace. Dependencies are installed in their own
# layer keyed on package.json + package-lock.json, so a source-only change
# reuses it and only the build layers run again.
FROM node:22-alpine AS deps
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
ARG NPM_CI_FLAGS=--ignore-scripts
COPY package.json package-lock.json ./
RUN npm ci $NPM_CI_FLAGS

FROM deps AS app
COPY . .
# Only `npm ci` has network access; the build (app code, possibly agent-written)
# runs without network (D-014.15).
RUN --network=none --mount=type=cache,target=/app/.next/cache npm run build
ENV NODE_ENV=production HOSTNAME=0.0.0.0 PORT=3000
USER node
EXPOSE 3000
CMD ["node", "node_modules/next/dist/bin/next", "start", "-H", "0.0.0.0", "-p", "3000"]
