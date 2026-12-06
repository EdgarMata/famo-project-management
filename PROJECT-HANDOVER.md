# PROJECT-HANDOVER.md — FAMO — Gestão de Projetos

- **Data do handover:** `2026-12-06`
- **Motivo:** Preservação do estado atual do projeto antes de reinstalação do Windows e reorganização dos discos do computador de desenvolvimento.
- **Classificação:** Interno — confidencial (sem credenciais, tokens, ficheiros `.env` ou dados reais da FAMO).

---

## 1. Estado atual do projeto

- **Projeto:** FAMO — Gestão de Projetos (plataforma interna de gestão de projetos industriais de mobiliário).
- **Baseline técnica selada:** `v0.0.1` (tag anotada local em `6bfe3abfabbbad7d2d4bac391cd71266e01a177e`).
- **Primeiro lançamento alvo (MVP):** `v0.1.0` (fluxo vertical P0 conforme decisão **D09**); produto completo: **V1** (`v1.0.0`).
- **Marco em curso:** **M1 — Fundação mínima** (parcialmente concluído: `FAM-010A`, `FAM-011` e componente local de `FAM-012` integrados em `main`; `FAM-013A` concluída em branch própria).
- **Documentação normativa (`docs/`):**
  - `docs/PRD.md`, `docs/FUNCTIONAL_SPEC.md`, `docs/DATA_MODEL.md`, `docs/TECHNICAL_ARCHITECTURE.md`, `docs/ROADMAP.md` (versão `0.1.1`).
  - `docs/DECISIONS.md` (versão `0.1.0`, decisões `D01–D10` aprovadas).
  - Governação raiz: `AGENTS.md`, `README.md`, `SECURITY.md`, `CHANGELOG.md`, `.env.example`, `.gitignore`, `.gitattributes`, `.editorconfig`.

### Estado das branches Git

| Branch / Tag | Estado | Conteúdo |
|---|---|---|
| `main` | Integrada (`6f113ea`) | `FAM-010A`, `FAM-011A`–`FAM-011E` (baseline `v0.0.1`) e componente local `FAM-012` |
| `v0.0.1` (tag anotada) | Selada (`6bfe3ab`) | Baseline técnica da fundação (`FAM-011` encerrada) |
| `feat/fam-013a-authentication-backend` | **Branch ativa** (pronta para revisão/merge em `main`) | Fundação backend de autenticação (`FAM-013A`) + `PROJECT-HANDOVER.md` |
| `feat/fam-011a`..`d`, `chore/fam-011e`, `feat/fam-012` | Preservadas | Histórico linear das tarefas já integradas em `main` |

### Estado técnico validado antes do handover

- **Backend (`backend/`):** Python `3.13.18`, FastAPI `0.165.1`, SQLAlchemy `2.1.10` (síncrono), Psycopg `3.3.9`, Alembic `1.20.1`, `argon2-cffi 25.1.0`, utilizador não-root `famo` (UID `10001`).
  - Endpoints públicos de sistema: `GET /`, `GET /health` (liveness), `GET /ready` (readiness real `SELECT 1`).
  - Endpoints de autenticação (`FAM-013A`): `GET /api/v1/auth/csrf`, `POST /api/v1/auth/login`, `GET /api/v1/auth/me`, `POST /api/v1/auth/logout`.
  - Dependências reutilizáveis: `get_current_user`, `get_current_session`, `require_csrf`.
  - CLI administrativo local: `python -m app.cli create-user` (sem passwords na linha de comandos).
  - Migrações Alembic: `20261205_0001` (baseline) → `20261205_0002` (`user_account` e `auth_session`).
  - **Testes backend:** `39 passed` (`13` testes reais PostgreSQL 16 com separação de privilégios `famo_migrator`/`famo_app`, `0` skipped) + `pip check` sem erros.
- **Frontend (`frontend/`):** Node `v24.23.0`, React `19.3.1`, TypeScript `5.9.3` (`strict`), Vite `8.4.1`, Vitest `5.1.2`, ESLint `10.16.0`, utilizador não-root `node` (UID `1000`), design tokens FAMO (`#0e2b22`, `#0e5a43`, `#eef1ee`), fontes locais IBM Plex Sans/Mono, tema claro/escuro persistido e App Shell responsivo aprovado pelo Product Owner.
  - **Testes frontend:** `12 passed` (Vitest), `typecheck` (0 erros), `lint` (0 erros/avisos), build de produção validado.
- **Orquestração e CI local:** `compose.yaml` (projeto `famo`, serviços `db`, `migrate`, `backend`, `frontend` publicado apenas em `127.0.0.1:5173`, redes `famo_app_net` e `famo_db_net` interna), `scripts/ci.sh` (`--backend`, `--frontend`, completo e `--help`) e `.github/workflows/ci.yml` preparado (execução remota pendente de repositório privado GitHub).

---

## 2. Última tarefa concluída

- **Desenvolvimento:** **`FAM-013A — Authentication Backend Foundation`** (concluída e validada com `./scripts/ci.sh` completo e validação HTTP real via proxy Vite em `http://127.0.0.1:5173`, na branch `feat/fam-013a-authentication-backend`, ainda não integrada em `main`).
- **Manutenção de ambiente:** `FAM-MAINT-001` (diagnóstico de armazenamento) e `FAM-MAINT-002` (limpeza conservadora no disco `C:`), precedendo a presente decisão de reinstalação do Windows e reorganização de discos.
- **Última tarefa integrada em `main`:** **`FAM-012`** (componente local de CI em `scripts/ci.sh` + preparação de `.github/workflows/ci.yml`).

---

## 3. Próxima tarefa prevista

1. **Após reconstrução do ambiente:** validar `./scripts/ci.sh` no novo ambiente e integrar `feat/fam-013a-authentication-backend` em `main` via `git merge --ff-only` (após aprovação do Product Owner).
2. **Próxima tarefa funcional:** **`FAM-013B — Authentication Frontend Integration`** (ecrã de login, bootstrap CSRF em `GET /api/v1/auth/csrf`, pedidos same-origin com `credentials: 'same-origin'` e `X-CSRF-Token`, gestão de sessão, proteção de vistas e logout — encerrando `FAM-013`).
3. **Sequência seguinte em M1:** `FAM-014` (permissões RBAC e auditoria persistente) → `FAM-015` (evolução do App Shell e modo terminal tátil) → `FAM-016` (estrutura fabril: polos, setores, postos, terminais e `auth_session.terminal_id`) → `FAM-017` (staging, TLS e backups, dependente de `FAM-005`).
4. **Ações transversais pendentes:** validação da primeira execução remota de `.github/workflows/ci.yml` após publicação no repositório privado GitHub (`FAM-010B`), recolha de amostras reais LM/otimizador (`FAM-002`/`FAM-003`) e aprovações `M0` (`FAM-001`–`FAM-006`).

---

## 4. Decisões técnicas já tomadas

### Decisões normativas formalmente aprovadas (`docs/DECISIONS.md`)

- **D01:** Stack tecnológica: React + TypeScript + Vite (frontend), Python + FastAPI (backend) e PostgreSQL (base de dados).
- **D02:** Arquitetura em monólito modular com orquestração Docker Compose (sem microserviços nem brokers externos).
- **D03:** MVP `v0.1.0` suporta um formato Excel/LM validado (mais edição manual); adaptadores SolidWorks e WoodTools mantêm-se no roadmap V1.
- **D04:** Libertação para fabrico só é confirmada (`released`) quando todas as necessidades e operações elegíveis estiverem criadas e disponíveis para produção.
- **D05:** Operação «parcialmente concluída» é condição derivada das quantidades realizadas, sem estado persistido redundante.
- **D06:** Tarefas incluem explicitamente o estado «A validar» (`awaiting_validation`) com transições e permissões controladas.
- **D07:** Conteúdo técnico de revisões é imutável a partir da aprovação (`approved`), independentemente de já ter sido libertado; alterações posteriores exigem nova revisão.
- **D08:** Python e Node.js executados principalmente em containers no ambiente local com versões reproduzíveis (sem `node_modules/` nem `.venv/` no anfitrião WSL).
- **D09:** Primeiro lançamento operacional é o MVP `v0.1.0` (projetos → engenharia/BOM/revisões → importação Excel/LM → libertação → corte → picagens/ocorrências/tarefas/refabrico), preservando logística/expedição/instalação na V1.
- **D10:** Processos e documentação independentes do fornecedor de IA (regras permanentes em `AGENTS.md`).

### Escolhas de implementação consolidadas (M1 até `FAM-013A`)

- **Separação de 3 roles PostgreSQL:** `famo_pg_admin` (bootstrap apenas em `db`), `famo_migrator` (não-superuser proprietária do esquema para `migrate`/Alembic) e `famo_app` (não-superuser DML-only sem `CREATE` em `public`, com `ALTER DEFAULT PRIVILEGES`).
- **Autenticação (`FAM-013A`):** `Argon2id` (`argon2-cffi==25.1.0`, `t=3`, `m=65536`, `p=2`), política 12–128 caracteres sem truncagem silenciosa nem regras arbitrárias, sessões opacas 256-bit com digest SHA-256 em `auth_session`, cookie `famo_session` `HttpOnly` (`Secure=true` obrigatório em staging/produção), CSRF em 2 camadas (`Origin`/`Referer` + double-submit `famo_csrf`/`X-CSRF-Token`, sem CORS permissivo) e `LoginRateLimiter` em memória sem bloqueio global de conta por terceiros.
- **Isolamento:** projeto 100% independente de quaisquer outros projetos/infraestruturas pessoais; exclusivamente dados sintéticos em desenvolvimento local.

---

## 5. Instruções para reconstruir o ambiente de desenvolvimento

### 5.1 Pré-requisitos no novo Windows

1. Instalar **WSL 2** com **Ubuntu 24.04 LTS** (idealmente em partição SSD com espaço livre confortável, `>= 40–50 GB` livres).
2. Instalar **Docker Desktop** com backend **WSL 2** e ativar a integração com a distribuição `Ubuntu` (alojando os dados Docker preferencialmente em SSD para evitar latência de HDD).
3. Dentro do WSL Ubuntu, confirmar disponibilidade de `git`, `python3` com `python3-yaml` (`PyYAML`) e `docker` / `docker compose`. *(Não instalar Node.js nem ambientes Python do projeto no anfitrião — D08.)*
4. Configurar identidade Git local do repositório após o clone:
   ```bash
   git config --local user.name "Edgar Mata"
   git config --local user.email "zedgarmata@gmail.com"
   ```

### 5.2 Obter o repositório

- **A partir do GitHub privado (preferencial):**
  ```bash
  mkdir -p ~/Projetos
  cd ~/Projetos
  git clone <URL_DO_REPOSITORIO_PRIVADO_GITHUB> famo-project-management
  cd famo-project-management
  git checkout feat/fam-013a-authentication-backend
  ```
- **Alternativa offline (a partir do bundle guardado no Google Drive):**
  ```bash
  mkdir -p ~/Projetos
  git clone /mnt/<letra_drive>/famo-project-management/handover-2026-12-06/famo-project-management-all-refs.bundle ~/Projetos/famo-project-management
  cd ~/Projetos/famo-project-management
  git checkout feat/fam-013a-authentication-backend
  ```

### 5.3 Recriar `.env` local (novas credenciais sintéticas)

O ficheiro `.env` não é versionado nem incluído em backups por conter credenciais locais. Recriá-lo a partir do modelo:

```bash
cp .env.example .env
chmod 600 .env
```

Substituir todos os placeholders `REPLACE_WITH_DEV_ONLY_*` em `.env` por valores aleatórios exclusivos de desenvolvimento local (por exemplo gerados com `python3 -c 'import secrets; print(secrets.token_urlsafe(24))'`). Nunca reutilizar palavras-passe reais nem credenciais de outros projetos.

### 5.4 Construir imagens, arrancar a stack e validar

```bash
# 1. Validar configuração Compose sem expor segredos
docker compose config -q

# 2. Construir imagens reproduzíveis (backend runtime + frontend dev)
docker compose build

# 3. Arrancar stack local (inicializa PostgreSQL 16 com 3 roles, aplica migrações 20261205_0001 -> 20261205_0002 e inicia backend + frontend)
docker compose up -d

# 4. Confirmar serviços saudáveis e revisão Alembic
docker compose ps -a
docker compose run --rm --no-deps migrate alembic current
# Resultado esperado: 20261205_0002 (head)

# 5. Abrir no browser: http://127.0.0.1:5173
```

### 5.5 Executar o CI local e criar utilizador sintético de teste

```bash
# Validação completa em containers (repositório, Compose, 39 testes pytest com PostgreSQL 16 descartável, 12 testes Vitest e build frontend)
./scripts/ci.sh

# Criar conta sintética local de desenvolvimento (interativo via getpass, sem password na linha de comandos)
docker compose exec -it backend python -m app.cli create-user
```

> **Nota diária:** para parar a stack preservando a base de dados local, usar sempre `docker compose down` (nunca `docker compose down -v`, que apaga os volumes persistentes).
