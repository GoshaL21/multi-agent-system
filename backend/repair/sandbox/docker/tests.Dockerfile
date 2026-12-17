# syntax=docker/dockerfile:1
# Sandbox-owned test-runner image: Vitest + Playwright (browsers preinstalled).
# PLAYWRIGHT_VERSION is read from the app's package-lock.json by the sandbox.
ARG PLAYWRIGHT_VERSION
FROM mcr.microsoft.com/playwright:v${PLAYWRIGHT_VERSION}-noble AS deps
WORKDIR /app
RUN chown pwuser:pwuser /app
USER pwuser
ENV CI=1 NEXT_TELEMETRY_DISABLED=1
ARG NPM_CI_FLAGS=--ignore-scripts
COPY --chown=pwuser:pwuser package.json package-lock.json ./
RUN npm ci $NPM_CI_FLAGS

FROM deps AS tests
COPY --chown=pwuser:pwuser . .
