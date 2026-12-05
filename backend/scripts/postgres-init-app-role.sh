#!/bin/sh
# Initialize dedicated non-superuser PostgreSQL application role and database.
# Mounted into /docker-entrypoint-initdb.d/ during first PostgreSQL initialization.
# Reads exclusively from environment variables — no hardcoded secrets.
set -eu

: "${FAMO_APP_DB:?FAMO_APP_DB must be set}"
: "${FAMO_APP_USER:?FAMO_APP_USER must be set}"
: "${FAMO_APP_PASSWORD:?FAMO_APP_PASSWORD must be set}"

psql -v ON_ERROR_STOP=1 \
     --username "$POSTGRES_USER" \
     --dbname "$POSTGRES_DB" \
     -v app_db="$FAMO_APP_DB" \
     -v app_user="$FAMO_APP_USER" \
     -v app_password="$FAMO_APP_PASSWORD" <<'EOSQL'
SELECT format(
    'CREATE ROLE %I WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT PASSWORD %L',
    :'app_user',
    :'app_password'
)
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = :'app_user') \gexec

SELECT format(
    'CREATE DATABASE %I OWNER %I ENCODING ''UTF8'' TEMPLATE template0',
    :'app_db',
    :'app_user'
)
WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = :'app_db') \gexec

SELECT format('ALTER DATABASE %I SET timezone TO ''UTC''', :'app_db') \gexec
SELECT format('REVOKE ALL ON DATABASE %I FROM PUBLIC', :'app_db') \gexec
SELECT format('GRANT CONNECT, TEMPORARY ON DATABASE %I TO %I', :'app_db', :'app_user') \gexec
EOSQL

psql -v ON_ERROR_STOP=1 \
     --username "$POSTGRES_USER" \
     --dbname "$FAMO_APP_DB" \
     -v app_user="$FAMO_APP_USER" <<'EOSQL'
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
SELECT format('GRANT USAGE, CREATE ON SCHEMA public TO %I', :'app_user') \gexec
EOSQL
