# syntax=docker/dockerfile:1

# Pinned Python 3.13 slim base image (Python 3.13.18) for reproducible builds
FROM python:3.13-slim@sha256:168d3a5d10f2152f8e8d77b6843ac82c22a846cfefeef7afdf9aa630404e82a7 AS base

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    VIRTUAL_ENV=/opt/venv \
    PATH="/opt/venv/bin:$PATH"

WORKDIR /app

# Create isolated virtual environment, dedicated non-root user, and private document storage dir
RUN python -m venv /opt/venv \
    && groupadd --gid 10001 --system famo \
    && useradd --uid 10001 --gid 10001 --system --no-create-home --shell /usr/sbin/nologin famo \
    && mkdir -p /var/lib/famo/documents \
    && chown -R famo:famo /var/lib/famo

# ------------------------------------------------------------------------------
# Runtime stage: contains strictly production/runtime dependencies + migrations
# ------------------------------------------------------------------------------
FROM base AS runtime

COPY requirements.lock ./
RUN pip install --no-cache-dir --no-deps -r requirements.lock

COPY --chown=famo:famo alembic.ini ./
COPY --chown=famo:famo migrations ./migrations
COPY --chown=famo:famo app ./app

USER famo
EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/health', timeout=3)" || exit 1

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]

# ------------------------------------------------------------------------------
# Dev/Test stage: adds test dependencies (pytest, httpx) without polluting runtime
# ------------------------------------------------------------------------------
FROM runtime AS dev

USER root
COPY requirements-dev.lock pyproject.toml ./
RUN pip install --no-cache-dir --no-deps -r requirements-dev.lock

COPY --chown=famo:famo tests ./tests

USER famo
CMD ["pytest", "-v"]

# Test installation bootstrap is readable regardless of source archive permissions.
FROM postgres:16@sha256:ce81150802644ddfac1db4da9e63be6f2a3818aa6ee98a7a28838aeea65dc37a AS test-postgres
COPY --chmod=0755 scripts/postgres-init-app-role.sh /docker-entrypoint-initdb.d/01-init-app-role.sh
