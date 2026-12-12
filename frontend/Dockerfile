# syntax=docker/dockerfile:1

# Pinned Node.js 24 Alpine base image (Node v24.23.0, npm 11.21.3) for reproducible builds
FROM node:24-alpine@sha256:da569d43a16b0fb87cfd57abdbf55e8bf7175a19683ebca4328bbddb68061a4c AS base

WORKDIR /app
RUN chown node:node /app

# ------------------------------------------------------------------------------
# Dependencies stage: deterministic installation via npm ci under non-root user
# ------------------------------------------------------------------------------
FROM base AS deps

USER node
COPY --chown=node:node package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

# ------------------------------------------------------------------------------
# Development & test stage: runs Vite dev server / Vitest / tsc / eslint non-root
# ------------------------------------------------------------------------------
FROM deps AS dev

USER node
COPY --chown=node:node index.html tsconfig.json tsconfig.app.json tsconfig.node.json vite.config.ts eslint.config.js ./
COPY --chown=node:node public ./public
COPY --chown=node:node src ./src

EXPOSE 5173
CMD ["npm", "run", "dev"]

# ------------------------------------------------------------------------------
# Production build stage: compiles optimized static bundle into /app/dist
# ------------------------------------------------------------------------------
FROM dev AS build

USER node
RUN npm run build

# Isolated HTTPS frontend for the VPS loopback trial.
FROM nginx:1.30.0-alpine@sha256:0272e4604ed93c1792f03695a033a6e8546840f86e0de20a884bb17d2c924883 AS test-runtime
COPY --from=build /app/dist /usr/share/nginx/html
COPY nginx.test.conf /etc/nginx/conf.d/default.conf
EXPOSE 8443
