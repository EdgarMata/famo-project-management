#!/usr/bin/env bash
# ==============================================================================
# FAMO — Gestão de Projetos — Local CI & Quality Automation (FAM-012)
# ==============================================================================
# Executa verificações reproduzíveis em containers Docker de forma sequencial,
# sem alterar a stack permanente `famo`, sem criar node_modules/.venv no WSL
# e com limpeza segura de todos os recursos temporários criados na execução.

set -Eeuo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd -- "${SCRIPT_DIR}/.." && pwd)"
cd "${REPO_ROOT}"

# Imagens e pins normativos (alinhados com compose.yaml e Dockerfiles)
readonly POSTGRES_IMAGE="postgres:16@sha256:ce81150802644ddfac1db4da9e63be6f2a3818aa6ee98a7a28838aeea65dc37a"
readonly BACKEND_DEV_IMAGE="famo-backend:0.1.0-dev"
readonly FRONTEND_DEV_IMAGE="famo-frontend:0.1.0-dev"

# Timeouts adequados ao armazenamento Docker em HDD (D:)
readonly DOCKER_BUILD_TIMEOUT=600
readonly PG_READY_TIMEOUT=180
readonly BACKEND_TEST_TIMEOUT=300
readonly FRONTEND_TEST_TIMEOUT=300

# Identificação única dos recursos temporários desta execução
readonly CI_RUN_ID="famci-$(date -u +%Y%m%d%H%M%S)-$$-${RANDOM}"
readonly CI_LABEL_MANAGED="famo.ci.managed=true"
readonly CI_LABEL_RUN="famo.ci.run_id=${CI_RUN_ID}"

CI_TMP_DIR=""
INTERRUPTED=0
MODE="all"
OVERALL_RC=0
LAST_STAGE_RC=0

declare -a STAGE_NAMES=()
declare -a STAGE_RESULTS=()
declare -a STAGE_DURATIONS=()

usage() {
  cat <<'EOF'
Uso: ./scripts/ci.sh [OPÇÃO]

Executa o pipeline de CI e qualidade local do projeto FAMO em containers Docker.

Opções:
  (sem opções)   Execução completa sequencial: Repositório, Docker Compose, Backend e Frontend.
  --backend      Executa apenas as verificações de Backend (dependências, PostgreSQL descartável e pytest).
  --frontend     Executa apenas as verificações de Frontend (dependências, typecheck, lint, Vitest e build).
  --help         Apresenta esta ajuda e termina.

Notas operacionais:
  - Pode ser executado com alterações ainda não registadas em commit (não exige working tree limpa).
  - Testa sempre os ficheiros atuais do workspace via bind mounts read-only e reconstrói automaticamente
    as imagens de desenvolvimento com cache caso Dockerfiles ou lockfiles sejam alterados.
  - Nunca altera a stack permanente `famo`, os seus volumes, o `.env` local ou serviços externos (ex.: ollama).
EOF
}

parse_args() {
  if [ "$#" -eq 0 ]; then
    MODE="all"
    return 0
  fi

  if [ "$#" -gt 1 ]; then
    printf 'ERRO: Número excessivo de argumentos. Use --help para ver as opções suportadas.\n' >&2
    exit 2
  fi

  case "$1" in
    --backend)
      MODE="backend"
      ;;
    --frontend)
      MODE="frontend"
      ;;
    --help|-h)
      usage
      exit 0
      ;;
    *)
      printf 'ERRO: Opção desconhecida: %s\n\n' "$1" >&2
      usage >&2
      exit 2
      ;;
  esac
}

require_cmd() {
  if ! command -v "$1" >/dev/null 2>&1; then
    printf 'ERRO: Comando obrigatório não encontrado no ambiente: %s\n' "$1" >&2
    exit 1
  fi
}

cleanup() {
  local exit_code=$?
  trap - EXIT INT TERM

  local containers networks volumes
  containers="$(docker ps -aq --filter "label=${CI_LABEL_RUN}" 2>/dev/null || true)"
  if [ -n "${containers}" ]; then
    # shellcheck disable=SC2086
    docker rm -f -v ${containers} >/dev/null 2>&1 || true
  fi

  volumes="$(docker volume ls -q --filter "label=${CI_LABEL_RUN}" 2>/dev/null || true)"
  if [ -n "${volumes}" ]; then
    # shellcheck disable=SC2086
    docker volume rm -f ${volumes} >/dev/null 2>&1 || true
  fi

  networks="$(docker network ls -q --filter "label=${CI_LABEL_RUN}" 2>/dev/null || true)"
  if [ -n "${networks}" ]; then
    # shellcheck disable=SC2086
    docker network rm ${networks} >/dev/null 2>&1 || true
  fi

  if [ -n "${CI_TMP_DIR}" ] && [ -d "${CI_TMP_DIR}" ]; then
    rm -rf "${CI_TMP_DIR}"
  fi

  if [ "${INTERRUPTED}" -ne 0 ]; then
    printf '\n[CI] Execução interrompida pelo utilizador/sinal; recursos temporários (%s) limpos.\n' "${CI_RUN_ID}" >&2
  fi

  exit "${exit_code}"
}

on_signal() {
  local sig="$1"
  INTERRUPTED=1
  if [ "${sig}" = "INT" ]; then
    exit 130
  fi
  exit 143
}

gen_secret() {
  python3 -c 'import secrets; print(secrets.token_urlsafe(24))'
}

compute_files_sha256() {
  sha256sum "$@" | sha256sum | awk '{print $1}'
}

ensure_backend_dev_image() {
  local expected_sha current_sha
  expected_sha="$(compute_files_sha256 \
    backend/Dockerfile \
    backend/requirements.lock \
    backend/requirements-dev.lock \
    backend/pyproject.toml)"

  current_sha="$(docker image inspect --format '{{index .Config.Labels "famo.ci.deps_sha256"}}' "${BACKEND_DEV_IMAGE}" 2>/dev/null || true)"

  if [ "${current_sha}" = "${expected_sha}" ]; then
    printf '  - Imagem %s atualizada (cache de dependências válida).\n' "${BACKEND_DEV_IMAGE}"
    return 0
  fi

  printf '  - A construir/atualizar %s (Dockerfile ou lockfiles alterados/sem etiqueta de cache)...\n' "${BACKEND_DEV_IMAGE}"
  timeout "${DOCKER_BUILD_TIMEOUT}" docker build \
    --progress=plain \
    --target dev \
    --label "famo.ci.deps_sha256=${expected_sha}" \
    -t "${BACKEND_DEV_IMAGE}" \
    ./backend
}

ensure_frontend_dev_image() {
  local expected_sha current_sha
  expected_sha="$(compute_files_sha256 \
    frontend/Dockerfile \
    frontend/package.json \
    frontend/package-lock.json)"

  current_sha="$(docker image inspect --format '{{index .Config.Labels "famo.ci.deps_sha256"}}' "${FRONTEND_DEV_IMAGE}" 2>/dev/null || true)"

  if [ "${current_sha}" = "${expected_sha}" ]; then
    printf '  - Imagem %s atualizada (cache npm ci válida).\n' "${FRONTEND_DEV_IMAGE}"
    return 0
  fi

  printf '  - A construir/atualizar %s (Dockerfile ou package*.json alterados/sem etiqueta de cache)...\n' "${FRONTEND_DEV_IMAGE}"
  timeout "${DOCKER_BUILD_TIMEOUT}" docker build \
    --progress=plain \
    --target dev \
    --label "famo.ci.deps_sha256=${expected_sha}" \
    -t "${FRONTEND_DEV_IMAGE}" \
    ./frontend
}

# ==============================================================================
# Etapa 1 — Validação do repositório e higiene de segurança
# ==============================================================================
stage_repo() {
  printf '  - A verificar ficheiros essenciais e estrutura base...\n'
  local required_files=(
    "README.md"
    "AGENTS.md"
    "SECURITY.md"
    "CHANGELOG.md"
    ".gitignore"
    ".env.example"
    "compose.yaml"
    "docs/PRD.md"
    "docs/FUNCTIONAL_SPEC.md"
    "docs/DATA_MODEL.md"
    "docs/TECHNICAL_ARCHITECTURE.md"
    "docs/ROADMAP.md"
    "docs/DECISIONS.md"
    "backend/Dockerfile"
    "backend/requirements.lock"
    "backend/requirements-dev.lock"
    "backend/pyproject.toml"
    "backend/alembic.ini"
    "backend/scripts/postgres-init-app-role.sh"
    "frontend/Dockerfile"
    "frontend/package.json"
    "frontend/package-lock.json"
  )

  local f
  for f in "${required_files[@]}"; do
    if [ ! -f "${f}" ]; then
      printf 'ERRO: Ficheiro essencial em falta: %s\n' "${f}" >&2
      return 1
    fi
  done

  if [ -d "frontend/node_modules" ]; then
    printf 'ERRO: Diretório frontend/node_modules encontrado no anfitrião (viola D08).\n' >&2
    return 1
  fi
  if [ -d "backend/.venv" ]; then
    printf 'ERRO: Diretório backend/.venv encontrado no anfitrião (viola D08).\n' >&2
    return 1
  fi

  printf '  - A validar whitespace e marcadores de conflito em alterações locais...\n'
  git diff --check
  git diff --cached --check

  printf '  - A verificar regras de exclusão de ficheiros sensíveis (.gitignore)...\n'
  local must_ignore=(
    ".env"
    ".env.local"
    "secrets/dummy.txt"
    "dummy.key"
    "dummy.pem"
    "dummy.dump"
    "dummy.xlsx"
    "data/real/sample.txt"
  )
  local p
  for p in "${must_ignore[@]}"; do
    if ! git check-ignore -q --no-index "${p}"; then
      printf 'ERRO: Regra .gitignore não ignora caminho sensível esperado: %s\n' "${p}" >&2
      return 1
    fi
  done

  local must_allow=(
    ".env.example"
    "fixtures/synthetic/sample.xlsx"
  )
  for p in "${must_allow[@]}"; do
    if git check-ignore -q --no-index "${p}"; then
      printf 'ERRO: Regra .gitignore bloqueia exceção autorizada: %s\n' "${p}" >&2
      return 1
    fi
  done

  printf '  - A verificar ficheiros proibidos e padrões conhecidos de segredos no conteúdo versionado/staged...\n'
  python3 - <<'PY'
import pathlib
import re
import subprocess
import sys

def git_lines(args: list[str]) -> list[str]:
    out = subprocess.check_output(["git", *args], text=True)
    return [line for line in out.splitlines() if line]

tracked = set(git_lines(["ls-files"]))
staged = set(git_lines(["diff", "--cached", "--name-only", "--diff-filter=ACMR"]))
candidates = sorted(tracked | staged)

prohibited_path_patterns = [
    ("ficheiro .env real", re.compile(r"(^|/)\.env(\..+)?$")),
    ("diretório sensível", re.compile(r"(^|/)(secrets|data/real|fixtures/real|samples/real)/")),
    ("chave/certificado privado", re.compile(r"\.(pem|key|p12|pfx|jks|secret)$", re.IGNORECASE)),
    ("dump/backup/base de dados", re.compile(r"\.(dump|bak|backup|vhdx|sqlite|sqlite3|db)$", re.IGNORECASE)),
    ("ficheiro industrial/CAD/binário restrito", re.compile(r"\.(dwg|dxf|sldprt|sldasm|slddrw|step|stp|iges|igs|cnc|mpr|nc|xlsx|xls|xlsm|pdf|zip|7z|rar)$", re.IGNORECASE)),
]

allowed_exemptions = [
    re.compile(r"(^|/)\.env\.example$"),
    re.compile(r"^fixtures/synthetic/"),
]

secret_patterns = [
    ("bloco de chave privada", re.compile("-----BEGIN " + r"(?:RSA |EC |DSA |OPENSSH |PGP )?PRIVATE KEY" + "-----")),
    ("token GitHub clássico", re.compile(r"\b" + "gh" + r"[pous]_[A-Za-z0-9]{20,}\b")),
    ("token GitHub fine-grained", re.compile(r"\b" + "github_" + r"pat_[A-Za-z0-9_]{20,}\b")),
    ("chave AWS Access Key", re.compile(r"\b" + "AK" + r"IA[0-9A-Z]{16}\b")),
    ("token Slack", re.compile(r"\b" + "xo" + r"x[baprs]-[A-Za-z0-9-]{10,}\b")),
    ("chave API sk-*", re.compile(r"\b" + "s" + r"k-[A-Za-z0-9]{20,}\b")),
]

errors: list[str] = []

for rel in candidates:
    if any(ex.search(rel) for ex in allowed_exemptions):
        continue
    for label, rx in prohibited_path_patterns:
        if rx.search(rel):
            errors.append(f"Ficheiro proibido no índice/Git ({label}): {rel}")

for rel in candidates:
    path = pathlib.Path(rel)
    if not path.is_file():
        continue
    try:
        raw = path.read_bytes()
    except OSError as exc:
        errors.append(f"Erro ao ler {rel}: {exc}")
        continue
    if b"\x00" in raw:
        continue
    text = raw.decode("utf-8", errors="ignore")
    for label, rx in secret_patterns:
        if rx.search(text):
            # Nunca imprimir o conteúdo encontrado para evitar exposição nos logs
            errors.append(f"Padrão sensível detetado ({label}) em: {rel}")

if errors:
    for err in errors:
        print(f"ERRO: {err}", file=sys.stderr)
    sys.exit(1)

print(f"  - Verificados {len(candidates)} ficheiros versionados/staged (sem ficheiros proibidos nem padrões conhecidos).")
PY

  if [ -f ".github/workflows/ci.yml" ]; then
    printf '  - A validar sintaxe e estrutura de .github/workflows/ci.yml...\n'
    python3 - <<'PY'
import pathlib
import sys
import yaml

wf_path = pathlib.Path(".github/workflows/ci.yml")
data = yaml.safe_load(wf_path.read_text(encoding="utf-8"))
if not isinstance(data, dict):
    print("ERRO: .github/workflows/ci.yml não produz um objeto YAML válido.", file=sys.stderr)
    sys.exit(1)

triggers = data.get("on", data.get(True))
if not isinstance(triggers, dict) or "pull_request" not in triggers or "push" not in triggers:
    print("ERRO: Workflow GitHub Actions deve definir gatilhos pull_request e push.", file=sys.stderr)
    sys.exit(1)

if "permissions" not in data:
    print("ERRO: Workflow GitHub Actions deve declarar permissões mínimas explícitas.", file=sys.stderr)
    sys.exit(1)

jobs = data.get("jobs")
if not isinstance(jobs, dict) or not jobs:
    print("ERRO: Workflow GitHub Actions sem jobs definidos.", file=sys.stderr)
    sys.exit(1)

for job_name, job_cfg in jobs.items():
    if not isinstance(job_cfg, dict):
        print(f"ERRO: Job inválido em ci.yml: {job_name}", file=sys.stderr)
        sys.exit(1)
    if "timeout-minutes" not in job_cfg:
        print(f"ERRO: Job '{job_name}' em ci.yml deve definir timeout-minutes.", file=sys.stderr)
        sys.exit(1)
    if "runs-on" not in job_cfg:
        print(f"ERRO: Job '{job_name}' em ci.yml deve definir runs-on.", file=sys.stderr)
        sys.exit(1)

print(f"  - Workflow .github/workflows/ci.yml validado estruturalmente ({len(jobs)} job(s)).")
PY
  fi
}

# ==============================================================================
# Etapa 2 — Validação Docker Compose (sem tocar na stack permanente)
# ==============================================================================
stage_compose() {
  printf '  - A confirmar comportamento fail-fast sem ficheiro .env...\n'
  if docker compose --env-file /dev/null config -q >/dev/null 2>&1; then
    printf 'ERRO: compose.yaml validou sem variáveis obrigatórias (fail-fast violado).\n' >&2
    return 1
  fi

  printf '  - A validar esquema e interpolação de compose.yaml com credenciais sintéticas temporárias...\n'
  local tmp_compose_env="${CI_TMP_DIR}/compose-ci.env"
  (
    umask 077
    cat > "${tmp_compose_env}" <<EOF
POSTGRES_ADMIN_USER=famo_ci_admin
POSTGRES_ADMIN_PASSWORD=$(gen_secret)
POSTGRES_DB=famo_ci_compose
POSTGRES_MIGRATE_USER=famo_ci_migrator
POSTGRES_MIGRATE_PASSWORD=$(gen_secret)
POSTGRES_USER=famo_ci_app
POSTGRES_PASSWORD=$(gen_secret)
EOF
  )

  # Usa -q para nunca imprimir a configuração interpolada com credenciais
  docker compose --env-file "${tmp_compose_env}" config -q

  printf '  - A validar serviços esperados, isolamento de portas, redes e dependências...\n'
  python3 - <<'PY'
import pathlib
import sys
import yaml

cfg = yaml.safe_load(pathlib.Path("compose.yaml").read_text(encoding="utf-8"))
errors: list[str] = []

if cfg.get("name") != "famo":
    errors.append(f"Nome de projeto Compose inesperado: {cfg.get('name')!r} (esperado 'famo').")

services = cfg.get("services") or {}
expected_services = {"db", "migrate", "backend", "frontend"}
missing = expected_services - set(services.keys())
if missing:
    errors.append(f"Serviços em falta em compose.yaml: {sorted(missing)}")

for internal_svc in ("db", "migrate", "backend"):
    if internal_svc in services and services[internal_svc].get("ports"):
        errors.append(f"Serviço interno '{internal_svc}' não deve publicar portas no anfitrião.")

frontend = services.get("frontend") or {}
frontend_ports = frontend.get("ports") or []
if not frontend_ports:
    errors.append("Serviço 'frontend' deve publicar explicitamente porta loopback.")
for p in frontend_ports:
    p_str = str(p)
    if not p_str.startswith("127.0.0.1:"):
        errors.append(f"Porta do frontend fora de loopback (127.0.0.1): {p_str}")

networks = cfg.get("networks") or {}
db_net = networks.get("famo_db_net") or {}
if db_net.get("internal") is not True:
    errors.append("Rede 'famo_db_net' deve estar marcada como internal: true.")

frontend_nets = frontend.get("networks") or []
if "famo_db_net" in frontend_nets:
    errors.append("Serviço 'frontend' não deve estar ligado à rede 'famo_db_net'.")

def dep_cond(svc_name: str, dep_name: str):
    deps = (services.get(svc_name) or {}).get("depends_on") or {}
    if isinstance(deps, dict) and isinstance(deps.get(dep_name), dict):
        return deps[dep_name].get("condition")
    return None

if dep_cond("migrate", "db") != "service_healthy":
    errors.append("Serviço 'migrate' deve depender de 'db' com condition: service_healthy.")
if dep_cond("backend", "db") != "service_healthy":
    errors.append("Serviço 'backend' deve depender de 'db' com condition: service_healthy.")
if dep_cond("backend", "migrate") != "service_completed_successfully":
    errors.append("Serviço 'backend' deve depender de 'migrate' com condition: service_completed_successfully.")
if dep_cond("frontend", "backend") != "service_healthy":
    errors.append("Serviço 'frontend' deve depender de 'backend' com condition: service_healthy.")

if errors:
    for err in errors:
        print(f"ERRO: {err}", file=sys.stderr)
    sys.exit(1)

print("  - Estrutura Compose, portas loopback, rede interna e dependências validados.")
PY
}

# ==============================================================================
# Etapa 3 — Backend CI (container + PostgreSQL 16 descartável isolado)
# ==============================================================================
stage_backend() {
  ensure_backend_dev_image

  local test_net="${CI_RUN_ID}-net"
  local test_vol="${CI_RUN_ID}-pgdata"
  local test_db="${CI_RUN_ID}-db"
  local test_runner="${CI_RUN_ID}-backend"

  local pg_admin_env="${CI_TMP_DIR}/backend-pg.env"
  local pg_app_env="${CI_TMP_DIR}/backend-app.env"
  local pg_admin_pass pg_migrate_pass pg_app_pass
  pg_admin_pass="$(gen_secret)"
  pg_migrate_pass="$(gen_secret)"
  pg_app_pass="$(gen_secret)"

  (
    umask 077
    cat > "${pg_admin_env}" <<EOF
POSTGRES_DB=postgres
POSTGRES_USER=famo_ci_admin
POSTGRES_PASSWORD=${pg_admin_pass}
POSTGRES_INITDB_ARGS=--encoding=UTF8 --no-sync
TZ=UTC
PGTZ=UTC
FAMO_APP_DB=famo_ci_test
FAMO_MIGRATE_USER=famo_ci_migrator
FAMO_MIGRATE_PASSWORD=${pg_migrate_pass}
FAMO_APP_USER=famo_ci_app
FAMO_APP_PASSWORD=${pg_app_pass}
EOF
    cat > "${pg_app_env}" <<EOF
POSTGRES_HOST=${test_db}
POSTGRES_PORT=5432
POSTGRES_DB=famo_ci_test
POSTGRES_USER=famo_ci_app
POSTGRES_PASSWORD=${pg_app_pass}
POSTGRES_MIGRATE_USER=famo_ci_migrator
POSTGRES_MIGRATE_PASSWORD=${pg_migrate_pass}
DB_CONNECT_TIMEOUT_SECONDS=15
EOF
  )

  printf '  - A criar rede interna e volume descartáveis (%s)...\n' "${CI_RUN_ID}"
  docker network create --internal \
    --label "${CI_LABEL_MANAGED}" \
    --label "${CI_LABEL_RUN}" \
    "${test_net}" >/dev/null

  docker volume create \
    --label "${CI_LABEL_MANAGED}" \
    --label "${CI_LABEL_RUN}" \
    "${test_vol}" >/dev/null

  printf '  - A arrancar PostgreSQL 16 descartável sem portas publicadas...\n'
  docker run -d \
    --name "${test_db}" \
    --network "${test_net}" \
    --label "${CI_LABEL_MANAGED}" \
    --label "${CI_LABEL_RUN}" \
    --env-file "${pg_admin_env}" \
    -v "${test_vol}:/var/lib/postgresql/data" \
    -v "${REPO_ROOT}/backend/scripts/postgres-init-app-role.sh:/docker-entrypoint-initdb.d/01-init-app-role.sh:ro" \
    "${POSTGRES_IMAGE}" >/dev/null

  printf '  - A aguardar prontidão do PostgreSQL descartável (timeout %ss)...\n' "${PG_READY_TIMEOUT}"
  local ready=0
  local pg_start_ts now_ts elapsed=0
  pg_start_ts="$(date +%s)"
  while [ "${elapsed}" -lt "${PG_READY_TIMEOUT}" ]; do
    if docker exec "${test_db}" sh -c 'pg_isready -h 127.0.0.1 -U "$FAMO_APP_USER" -d "$FAMO_APP_DB" >/dev/null 2>&1 && PGPASSWORD="$FAMO_APP_PASSWORD" psql -h 127.0.0.1 -U "$FAMO_APP_USER" -d "$FAMO_APP_DB" -tAc "SELECT 1" 2>/dev/null | grep -qx "1"'; then
      ready=1
      break
    fi
    sleep 2
    now_ts="$(date +%s)"
    elapsed=$((now_ts - pg_start_ts))
  done

  if [ "${ready}" -ne 1 ]; then
    printf 'ERRO: PostgreSQL descartável não ficou pronto em %ss.\n' "${PG_READY_TIMEOUT}" >&2
    docker logs --tail 30 "${test_db}" >&2 || true
    return 1
  fi
  printf '  - PostgreSQL descartável pronto em %ss.\n' "${elapsed}"

  printf '  - A executar pip check e suite pytest completa sobre os ficheiros atuais do workspace...\n'
  timeout "${BACKEND_TEST_TIMEOUT}" docker run --rm \
    --name "${test_runner}" \
    --network "${test_net}" \
    --label "${CI_LABEL_MANAGED}" \
    --label "${CI_LABEL_RUN}" \
    --env-file "${pg_app_env}" \
    -v "${REPO_ROOT}/backend/app:/app/app:ro" \
    -v "${REPO_ROOT}/backend/tests:/app/tests:ro" \
    -v "${REPO_ROOT}/backend/migrations:/app/migrations:ro" \
    -v "${REPO_ROOT}/backend/alembic.ini:/app/alembic.ini:ro" \
    -v "${REPO_ROOT}/backend/pyproject.toml:/app/pyproject.toml:ro" \
    "${BACKEND_DEV_IMAGE}" \
    sh -eu -c '
      pip check
      pytest -v --junitxml=/tmp/pytest-junit.xml
      python - <<'"'"'PY'"'"'
import sys
import xml.etree.ElementTree as ET

tree = ET.parse("/tmp/pytest-junit.xml")
root = tree.getroot()
testcases = root.findall(".//testcase")

total = len(testcases)
failures = 0
errors = 0
skipped_all = []
pg_executed = 0
pg_skipped = []

for tc in testcases:
    cls = tc.attrib.get("classname", "")
    name = tc.attrib.get("name", "")
    is_pg = "_integration" in cls
    skip_el = tc.find("skipped")
    if tc.find("failure") is not None:
        failures += 1
    if tc.find("error") is not None:
        errors += 1
    if skip_el is not None:
        reason = skip_el.attrib.get("message", "sem motivo")
        skipped_all.append(f"{cls}.{name}: {reason}")
        if is_pg:
            pg_skipped.append(f"{cls}.{name}: {reason}")
    elif is_pg:
        pg_executed += 1

print(f"  - Resumo JUnit backend: total={total}, pg_integracao_executados={pg_executed}, skipped={len(skipped_all)}, failures={failures}, errors={errors}")

if total == 0:
    print("ERRO: Nenhum teste pytest foi recolhido.", file=sys.stderr)
    sys.exit(1)
if failures > 0 or errors > 0:
    print("ERRO: Existem falhas ou erros na suite pytest.", file=sys.stderr)
    sys.exit(1)
if pg_executed == 0 or pg_skipped:
    print("ERRO: Testes reais de integração PostgreSQL não foram integralmente executados!", file=sys.stderr)
    for item in pg_skipped:
        print(f"  SKIPPED (PG): {item}", file=sys.stderr)
    sys.exit(1)
if skipped_all:
    print("ERRO: Testes skipped inesperados detetados na suite backend:", file=sys.stderr)
    for item in skipped_all:
        print(f"  SKIPPED: {item}", file=sys.stderr)
    sys.exit(1)
PY
    '

  # Limpeza imediata dos recursos descartáveis do backend antes da etapa seguinte
  docker rm -f -v "${test_db}" >/dev/null 2>&1 || true
  docker volume rm -f "${test_vol}" >/dev/null 2>&1 || true
  docker network rm "${test_net}" >/dev/null 2>&1 || true
}

# ==============================================================================
# Etapa 4 — Frontend CI (container + workspace atual + build de produção em tmpfs)
# ==============================================================================
stage_frontend() {
  ensure_frontend_dev_image

  local test_runner="${CI_RUN_ID}-frontend"

  printf '  - A executar npm ls, typecheck, lint, Vitest e build de produção sobre o workspace atual...\n'
  timeout "${FRONTEND_TEST_TIMEOUT}" docker run --rm \
    --name "${test_runner}" \
    --label "${CI_LABEL_MANAGED}" \
    --label "${CI_LABEL_RUN}" \
    --tmpfs /app/dist:rw,uid=1000,gid=1000 \
    -v "${REPO_ROOT}/frontend/src:/app/src:ro" \
    -v "${REPO_ROOT}/frontend/public:/app/public:ro" \
    -v "${REPO_ROOT}/frontend/index.html:/app/index.html:ro" \
    -v "${REPO_ROOT}/frontend/package.json:/app/package.json:ro" \
    -v "${REPO_ROOT}/frontend/package-lock.json:/app/package-lock.json:ro" \
    -v "${REPO_ROOT}/frontend/tsconfig.json:/app/tsconfig.json:ro" \
    -v "${REPO_ROOT}/frontend/tsconfig.app.json:/app/tsconfig.app.json:ro" \
    -v "${REPO_ROOT}/frontend/tsconfig.node.json:/app/tsconfig.node.json:ro" \
    -v "${REPO_ROOT}/frontend/vite.config.ts:/app/vite.config.ts:ro" \
    -v "${REPO_ROOT}/frontend/eslint.config.js:/app/eslint.config.js:ro" \
    "${FRONTEND_DEV_IMAGE}" \
    sh -eu -c '
      echo "  [1/5] npm ls --depth=0"
      npm ls --depth=0 >/dev/null
      echo "  [2/5] npm run typecheck"
      npm run typecheck
      echo "  [3/5] npm run lint"
      npm run lint
      echo "  [4/5] npm run test"
      npm run test -- --pool=threads --no-file-parallelism --maxWorkers=1
      echo "  [5/5] npm run build"
      npm run build
      test -f /app/dist/index.html
    '

  if [ -d "frontend/node_modules" ] || [ -d "frontend/dist" ]; then
    printf 'ERRO: Foram criados diretórios node_modules ou dist no sistema de ficheiros do anfitrião.\n' >&2
    return 1
  fi
}

run_stage() {
  local label="$1"
  local fn="$2"
  local start_ts end_ts duration rc

  printf '\n==============================================================================\n'
  printf '[ETAPA] %s\n' "${label}"
  printf '==============================================================================\n'

  start_ts="$(date +%s)"
  # Nunca invocar run_stage dentro de ||, && ou if, para preservar set -e dentro da subshell.
  set +e
  (
    set -Eeuo pipefail
    "${fn}"
  )
  rc=$?
  set -e
  end_ts="$(date +%s)"
  duration=$((end_ts - start_ts))

  STAGE_NAMES+=("${label}")
  STAGE_DURATIONS+=("${duration}")
  LAST_STAGE_RC="${rc}"

  if [ "${rc}" -eq 0 ]; then
    STAGE_RESULTS+=("PASS")
    printf '[RESULTADO] %s: PASS (%ss)\n' "${label}" "${duration}"
  else
    STAGE_RESULTS+=("FAIL")
    OVERALL_RC=1
    printf '[RESULTADO] %s: FAIL (%ss, código=%s)\n' "${label}" "${duration}" "${rc}" >&2
  fi
}

print_summary() {
  local total_duration="$1"
  local overall="$2"
  local i

  printf '\n==============================================================================\n'
  printf 'RESUMO CI LOCAL — FAMO (%s | modo=%s)\n' "${CI_RUN_ID}" "${MODE}"
  printf '==============================================================================\n'
  printf '%-40s %-10s %s\n' "Etapa" "Estado" "Duração"
  printf '%-40s %-10s %s\n' "----------------------------------------" "----------" "--------"
  for i in "${!STAGE_NAMES[@]}"; do
    printf '%-40s %-10s %ss\n' "${STAGE_NAMES[$i]}" "${STAGE_RESULTS[$i]}" "${STAGE_DURATIONS[$i]}"
  done
  printf '%-40s %-10s %ss\n' "TOTAL" "${overall}" "${total_duration}"
  printf '==============================================================================\n'
}

main() {
  parse_args "$@"

  require_cmd docker
  require_cmd git
  require_cmd python3
  require_cmd sha256sum
  require_cmd timeout

  if ! docker version --format '{{.Server.Version}}' >/dev/null 2>&1; then
    printf 'ERRO: Docker Engine indisponível.\n' >&2
    exit 1
  fi

  CI_TMP_DIR="$(mktemp -d)"
  chmod 700 "${CI_TMP_DIR}"

  trap cleanup EXIT
  trap 'on_signal INT' INT
  trap 'on_signal TERM' TERM

  local pipeline_start pipeline_end pipeline_duration
  pipeline_start="$(date +%s)"
  OVERALL_RC=0
  LAST_STAGE_RC=0

  printf '[CI] Início da execução %s (modo=%s, workspace=%s)\n' "${CI_RUN_ID}" "${MODE}" "${REPO_ROOT}"

  case "${MODE}" in
    all)
      run_stage "1. Validação do repositório" stage_repo
      if [ "${OVERALL_RC}" -eq 0 ]; then
        run_stage "2. Validação Docker Compose" stage_compose
      fi
      if [ "${OVERALL_RC}" -eq 0 ]; then
        run_stage "3. Backend CI (PostgreSQL real)" stage_backend
      fi
      if [ "${OVERALL_RC}" -eq 0 ]; then
        run_stage "4. Frontend CI (typecheck/lint/test/build)" stage_frontend
      fi
      ;;
    backend)
      run_stage "Backend CI (PostgreSQL real)" stage_backend
      ;;
    frontend)
      run_stage "Frontend CI (typecheck/lint/test/build)" stage_frontend
      ;;
  esac

  pipeline_end="$(date +%s)"
  pipeline_duration=$((pipeline_end - pipeline_start))

  if [ "${OVERALL_RC}" -eq 0 ]; then
    print_summary "${pipeline_duration}" "PASS"
  else
    print_summary "${pipeline_duration}" "FAIL"
  fi

  return "${OVERALL_RC}"
}

main "$@"
