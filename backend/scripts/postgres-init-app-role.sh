#!/bin/sh
# Initialize dedicated PostgreSQL database and non-superuser roles on first volume bootstrap.
# Separates three privilege levels:
#   1. POSTGRES_USER (admin/superuser): used only by PostgreSQL bootstrap inside the db container.
#   2. FAMO_MIGRATE_USER (optional, non-superuser): owns the app database/schema for Alembic DDL.
#   3. FAMO_APP_USER (non-superuser): runtime role with least-privilege DML access (no schema CREATE
#      when FAMO_MIGRATE_USER is distinct).
# Reads exclusively from environment variables — no hardcoded secrets.
set -eu

: "${FAMO_APP_DB:?FAMO_APP_DB must be set}"
: "${FAMO_APP_USER:?FAMO_APP_USER must be set}"
: "${FAMO_APP_PASSWORD:?FAMO_APP_PASSWORD must be set}"

MIGRATE_USER="${FAMO_MIGRATE_USER:-$FAMO_APP_USER}"
MIGRATE_PASSWORD="${FAMO_MIGRATE_PASSWORD:-$FAMO_APP_PASSWORD}"

psql -v ON_ERROR_STOP=1 \
     --username "$POSTGRES_USER" \
     --dbname "$POSTGRES_DB" \
     -v app_db="$FAMO_APP_DB" \
     -v migrate_user="$MIGRATE_USER" \
     -v migrate_password="$MIGRATE_PASSWORD" \
     -v app_user="$FAMO_APP_USER" \
     -v app_password="$FAMO_APP_PASSWORD" <<'EOSQL'
SELECT format(
    'CREATE ROLE %I WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT PASSWORD %L',
    :'migrate_user',
    :'migrate_password'
)
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = :'migrate_user') \gexec

SELECT format(
    'CREATE ROLE %I WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT PASSWORD %L',
    :'app_user',
    :'app_password'
)
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = :'app_user') \gexec

SELECT format(
    'CREATE DATABASE %I OWNER %I ENCODING ''UTF8'' TEMPLATE template0',
    :'app_db',
    :'migrate_user'
)
WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = :'app_db') \gexec

SELECT format('ALTER DATABASE %I SET timezone TO ''UTC''', :'app_db') \gexec
SELECT format('REVOKE ALL ON DATABASE %I FROM PUBLIC', :'app_db') \gexec
SELECT format('GRANT CONNECT, TEMPORARY ON DATABASE %I TO %I', :'app_db', :'migrate_user') \gexec
SELECT format('GRANT CONNECT, TEMPORARY ON DATABASE %I TO %I', :'app_db', :'app_user') \gexec
EOSQL

if [ "$MIGRATE_USER" = "$FAMO_APP_USER" ]; then
  psql -v ON_ERROR_STOP=1 \
       --username "$POSTGRES_USER" \
       --dbname "$FAMO_APP_DB" \
       -v app_user="$FAMO_APP_USER" <<'EOSQL'
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
SELECT format('ALTER SCHEMA public OWNER TO %I', :'app_user') \gexec
SELECT format('GRANT USAGE, CREATE ON SCHEMA public TO %I', :'app_user') \gexec
EOSQL
else
  psql -v ON_ERROR_STOP=1 \
       --username "$POSTGRES_USER" \
       --dbname "$FAMO_APP_DB" \
       -v migrate_user="$MIGRATE_USER" \
       -v app_user="$FAMO_APP_USER" <<'EOSQL'
REVOKE ALL ON SCHEMA public FROM PUBLIC;
SELECT format('ALTER SCHEMA public OWNER TO %I', :'migrate_user') \gexec
SELECT format('GRANT USAGE, CREATE ON SCHEMA public TO %I', :'migrate_user') \gexec
SELECT format('GRANT USAGE ON SCHEMA public TO %I', :'app_user') \gexec
SELECT format(
    'ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO %I',
    :'migrate_user',
    :'app_user'
) \gexec
SELECT format(
    'ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO %I',
    :'migrate_user',
    :'app_user'
) \gexec
EOSQL
fi
