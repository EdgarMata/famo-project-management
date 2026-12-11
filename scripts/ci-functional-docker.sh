#!/usr/bin/env bash
# Runs on an ephemeral Linux runner. All Docker resources are specific to this run.
set -Eeuo pipefail

root="$(mktemp -d)"
project="famo-functional-ci-${GITHUB_RUN_ID:-$$}-${GITHUB_RUN_ATTEMPT:-0}"
proxy="${project}-proxy"
restored="${project}-restored"
compose=(docker compose -p "$project" -f compose.functional.yaml)

export FAMO_PUBLIC_ORIGIN=https://famo.example.test
export FAMO_PROXY_NETWORK="${project}-network"
export FAMO_ADMIN_USERNAME=synthetic-admin
export FAMO_ADMIN_HASH_PATH="$root/admin.hash"
export FAMO_PROXY_IP
password=synthetic-functional-ci-password

cleanup() {
  if [[ -n "${FAMO_PROXY_IP:-}" ]]; then "${compose[@]}" down -v || true; fi
  docker rm -f "$proxy" >/dev/null 2>&1 || true
  docker network rm "$FAMO_PROXY_NETWORK" >/dev/null 2>&1 || true
  docker volume rm "$restored" >/dev/null 2>&1 || true
}
trap cleanup EXIT

passed() {
  printf 'PASS: %s\n' "$1"
  if [[ -n "${GITHUB_STEP_SUMMARY:-}" ]]; then
    printf -- '- PASS: %s\n' "$1" >> "$GITHUB_STEP_SUMMARY"
  fi
}

openssl req -x509 -nodes -newkey rsa:2048 -days 1 -subj '/CN=famo.example.test' \
  -addext 'subjectAltName=DNS:famo.example.test' -keyout "$root/tls.key" -out "$root/tls.crt"
cat > "$root/proxy.conf" <<'NGINX'
server {
  listen 443 ssl;
  server_name famo.example.test;
  ssl_certificate /etc/nginx/fixture.crt;
  ssl_certificate_key /etc/nginx/fixture.key;
  client_max_body_size 20m;
  resolver 127.0.0.11 valid=1s ipv6=off;
  location / {
    set $app famo-functional-app:8000;
    proxy_pass http://$app;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
  }
}
NGINX

docker network create "$FAMO_PROXY_NETWORK"
docker run -d --name "$proxy" --network "$FAMO_PROXY_NETWORK" \
  --mount "type=bind,source=$root/proxy.conf,target=/etc/nginx/conf.d/default.conf,readonly" \
  --mount "type=bind,source=$root/tls.crt,target=/etc/nginx/fixture.crt,readonly" \
  --mount "type=bind,source=$root/tls.key,target=/etc/nginx/fixture.key,readonly" \
  nginx:1.30-alpine@sha256:f0727776f9401cbf050049551a438f4a5343b007220b14c9432af54a0bb9a849
FAMO_PROXY_IP=$(docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}' "$proxy")

touch "$FAMO_ADMIN_HASH_PATH"
"${compose[@]}" config -q
"${compose[@]}" build
platform=$(docker image inspect -f '{{.Os}}/{{.Architecture}}' famo-functional:local)
test "$platform" = "linux/${FAMO_CI_ARCH:?Set the expected image architecture}"
passed "Private image built for $platform"
docker run --rm --network none --entrypoint python famo-functional:local \
  -c 'from backend.private_auth import HASHER; import sys; print(HASHER.hash(sys.argv[1]))' \
  "$password" > "$FAMO_ADMIN_HASH_PATH"
sudo chgrp 10001 "$FAMO_ADMIN_HASH_PATH"
chmod 0440 "$FAMO_ADMIN_HASH_PATH"
"${compose[@]}" up -d --wait --wait-timeout 60

app=$("${compose[@]}" ps -q app)
docker inspect -f '{{json .HostConfig.PortBindings}}' "$app" |
  python3 -c 'import json, sys; assert not json.load(sys.stdin)'
app_ip=$(docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}' "$app")
test "$(curl -sS --noproxy '*' -o /dev/null -w '%{http_code}' \
  -H 'Host: famo.example.test' -H 'X-Forwarded-Proto: https' "http://$app_ip:8000/login")" = 403

https=(curl -sS --noproxy '*' --cacert "$root/tls.crt" --resolve "famo.example.test:443:$FAMO_PROXY_IP")
status() {
  "${https[@]}" -o /dev/null -w '%{http_code}' "$@"
}
test "$(status "$FAMO_PUBLIC_ORIGIN/")" = 303
test "$(status "$FAMO_PUBLIC_ORIGIN/api/snapshot")" = 401
test "$(status "$FAMO_PUBLIC_ORIGIN/health")" = 404
passed 'Internal healthcheck, no published port, direct access blocked and HTTPS proxy restricted'

jar="$root/session.cookies"
login=$("${https[@]}" -f --cookie-jar "$jar" "$FAMO_PUBLIC_ORIGIN/login")
login_csrf=$(sed -n 's/.*name="csrf" value="\([^"]*\)".*/\1/p' <<< "$login")
test -n "$login_csrf"
test "$(status --cookie "$jar" --cookie-jar "$jar" -H "Origin: $FAMO_PUBLIC_ORIGIN" \
  --data-urlencode "csrf=$login_csrf" --data-urlencode "username=$FAMO_ADMIN_USERNAME" \
  --data-urlencode "password=$password" "$FAMO_PUBLIC_ORIGIN/login")" = 303

html=$("${https[@]}" -f --cookie "$jar" "$FAMO_PUBLIC_ORIGIN/")
csrf=$(sed -n 's/.*name="famo-csrf" content="\([^"]*\)".*/\1/p' <<< "$html")
test -n "$csrf"
test "$(status --cookie "$jar" "$FAMO_PUBLIC_ORIGIN/vendor/pdf.min.mjs")" = 200
test "$(status --cookie "$jar" -H "Origin: $FAMO_PUBLIC_ORIGIN" -X PUT \
  --data '{}' "$FAMO_PUBLIC_ORIGIN/api/docs/artigos/fixture")" = 403
passed 'HTTPS login, authenticated asset and CSRF rejection'

write_headers=(--cookie "$jar" -H "Origin: $FAMO_PUBLIC_ORIGIN" -H "X-CSRF-Token: $csrf")
"${https[@]}" -f "${write_headers[@]}" -X PUT --data '{"ref":"FIXTURE"}' \
  "$FAMO_PUBLIC_ORIGIN/api/docs/artigos/fixture" > /dev/null
printf '%%PDF-1.7\nSynthetic fixture\n' > "$root/fixture.pdf"
"${https[@]}" -f "${write_headers[@]}" -X PUT --data-binary "@$root/fixture.pdf" \
  "$FAMO_PUBLIC_ORIGIN/api/assets/fixture" > /dev/null

"${compose[@]}" up -d --force-recreate --wait --wait-timeout 60 app
# Wait for Nginx's DNS cache to resolve the recreated container.
"${https[@]}" -f --retry 5 --retry-delay 1 --cookie "$jar" "$FAMO_PUBLIC_ORIGIN/api/snapshot" |
  python3 -c 'import json, sys; assert json.load(sys.stdin)["collections"]["artigos"][0]["id"] == "fixture"'
"${https[@]}" -f --cookie "$jar" -o "$root/download.pdf" "$FAMO_PUBLIC_ORIGIN/_blob/fixture"
cmp "$root/fixture.pdf" "$root/download.pdf"
test "$(status "${write_headers[@]}" -X POST "$FAMO_PUBLIC_ORIGIN/api/logout")" = 204
test "$(status --cookie "$jar" "$FAMO_PUBLIC_ORIGIN/_blob/fixture")" = 401
passed 'SQLite record, attachment and session survived container recreation; logout revoked session'

"${compose[@]}" stop app
docker run --rm --network none \
  --mount "type=volume,source=${project}_data,target=/var/lib/famo,readonly" \
  --entrypoint tar famo-functional:local -C /var/lib/famo -czf - . > "$root/backup.tgz"
docker volume create "$restored"
docker run --rm -i --network none --user 0:0 \
  --mount "type=volume,source=$restored,target=/var/lib/famo" \
  --entrypoint tar famo-functional:local -C /var/lib/famo -xzf - < "$root/backup.tgz"
docker run --rm --network none \
  --mount "type=volume,source=$restored,target=/var/lib/famo,readonly" \
  --entrypoint python famo-functional:local -c '
from contextlib import closing
from hashlib import sha256
from pathlib import Path
import sqlite3
with closing(sqlite3.connect("file:/var/lib/famo/app.sqlite3?mode=ro", uri=True)) as conn:
    assert conn.execute("PRAGMA integrity_check").fetchone()[0] == "ok"
    assert conn.execute("SELECT id FROM documents WHERE collection = ?", ("artigos",)).fetchone()[0] == "fixture"
expected = sha256(b"%PDF-1.7\nSynthetic fixture\n").hexdigest()
asset = Path("/var/lib/famo/assets") / sha256(b"fixture").hexdigest()
assert sha256(asset.read_bytes()).hexdigest() == expected
'
passed 'Offline backup restored to an isolated volume; SQLite integrity and attachment hash verified'
