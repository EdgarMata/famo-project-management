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

FROM python:3.13-slim@sha256:168d3a5d10f2152f8e8d77b6843ac82c22a846cfefeef7afdf9aa630404e82a7 AS lacoste-vendor
COPY scripts/vendor_lacoste.py /tmp/vendor_lacoste.py
RUN python /tmp/vendor_lacoste.py /vendor

FROM deps AS frontend-source
COPY --chown=node:node index.html tsconfig.json tsconfig.app.json tsconfig.node.json vite.config.ts eslint.config.js ./
COPY --chown=node:node public ./public
COPY --chown=node:node src ./src

# ------------------------------------------------------------------------------
# Development & test stage: serve the same pinned browser assets as nginx
# ------------------------------------------------------------------------------
FROM frontend-source AS dev
COPY --chown=node:node --from=lacoste-vendor /vendor /app/vendor/lacoste

EXPOSE 5173
CMD ["npm", "run", "dev"]

# ------------------------------------------------------------------------------
# Production build stage: compiles optimized static bundle into /app/dist
# ------------------------------------------------------------------------------
FROM frontend-source AS build
RUN npm run build

# Isolated HTTPS frontend for the VPS loopback trial.
FROM nginx:1.30.9-alpine@sha256:f4d899d80aace5e118306956588eb256be0a1bcac97058d98e4788cd1c9082d5 AS test-runtime
RUN sed -i '/^types {/a\    application/manifest+json webmanifest;' /etc/nginx/mime.types
COPY --chown=nginx:nginx --from=build /app/dist /usr/share/nginx/html
COPY --chown=nginx:nginx --from=lacoste-vendor /vendor /usr/share/nginx/html/vendor/lacoste
COPY nginx.test.conf /etc/nginx/conf.d/default.conf
EXPOSE 8443
