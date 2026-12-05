# Changelog — FAMO — Gestão de Projetos

Todas as alterações relevantes do projeto serão registadas neste ficheiro.
O formato baseia-se em [Keep a Changelog](https://keepachangelog.com/pt-PT/1.1.0/) e a numeração de lançamentos da aplicação segue [Versionamento Semântico](https://semver.org/lang/pt-BR/) (primeiro lançamento alvo: MVP `v0.1.0`).

## [Unreleased]

### Adicionado

- **FAM-012 (2026-12-05 — componente local concluída; execução remota pendente de `FAM-010B`):**
  - Criado o script central de CI local [`scripts/ci.sh`](scripts/ci.sh) com modos `./scripts/ci.sh` (completo), `--backend`, `--frontend` e `--help`, executando sequencialmente: validação do repositório/whitespace/regras `.gitignore`/padrões conhecidos de segredos, validação de [`compose.yaml`](compose.yaml) com credenciais sintéticas temporárias, Backend CI (`pip check` + `pytest` completo contra PostgreSQL 16 descartável em rede interna e volume descartável, com proteção JUnit contra skips inesperados nos testes de integração) e Frontend CI (`npm ls`, `typecheck`, `lint`, `Vitest` sequencial e build de produção em `tmpfs`), testando sempre o código atual do workspace com cache inteligente por hash de `Dockerfile`/lockfiles e limpeza segura por etiquetas `famo.ci.run_id`.
  - Criado e validado estruturalmente o workflow [`.github/workflows/ci.yml`](.github/workflows/ci.yml) (`pull_request` e `push` em `main`, `permissions: contents: read`, timeout explícito, reutilização de `./scripts/ci.sh`), **ainda não executado remotamente por depender de `FAM-010B`**.

### Alterado

- **FAM-012 (2026-12-05):** Atualizados [`AGENTS.md`](AGENTS.md), [`README.md`](README.md), [`CHANGELOG.md`](CHANGELOG.md) e [`docs/ROADMAP.md`](docs/ROADMAP.md) para integrar o processo centralizado `./scripts/ci.sh` no método de desenvolvimento e documentar a distinção entre CI local validado e GitHub Actions remoto pendente.

### Notas

- Próximas tarefas planeadas no marco `M1`: `FAM-013` (autenticação), `FAM-014` (permissões e auditoria), `FAM-015` (interface base), `FAM-016` (estrutura fabril) e `FAM-017` (staging e backups), além de `FAM-010B` (repositório remoto privado e ativação remota de `FAM-012`) e aprovações `M0`. O marco `M1` permanece em curso.

## [0.0.1] — 2026-12-05 (Baseline Técnica da Fundação)

> **Distinção de versões:** `v0.0.1` identifica a **baseline técnica local** que encerra formalmente `FAM-011` (`FAM-011A` a `FAM-011E`) na branch `main`. O primeiro lançamento funcional planeado mantém-se o **MVP `v0.1.0`** (cujo número é utilizado como versão alvo nos metadados internos do backend, frontend e imagens Docker locais) e o produto completo corresponde à **V1 (`v1.0.0`)**.

### Adicionado

- **FAM-011E (2026-12-05):** Aceitação formal da fundação tecnológica (`FAM-011A` a `FAM-011E`), registo da aprovação manual de `FAM-011D` pelo Product Owner (**7/7 critérios PASS**), consolidação do registo de dívida técnica em [`docs/ROADMAP.md`](docs/ROADMAP.md), preparação de sequência para `FAM-012`–`FAM-016` e criação da tag anotada local **`v0.0.1`** em `main`.
- **FAM-011D (2026-12-05):** Orquestração local integrada em [`compose.yaml`](compose.yaml) (projeto `famo`) com serviços `db` (PostgreSQL `16.16`), `migrate` (Alembic one-shot), `backend` (FastAPI + Uvicorn `--reload`, `DB_REQUIRED=true`, não-root `famo`) e `frontend` (React + Vite HMR publicado apenas em `127.0.0.1:5173`, não-root `node`); duas redes dedicadas (`famo_app_net` e `famo_db_net` interna), três volumes dedicados (`famo_pgdata`, `famo_documents`, `famo_frontend_node_modules`) e separação efetiva de três roles PostgreSQL (`famo_pg_admin`, `famo_migrator` e `famo_app` sem privilégio `CREATE` em `public`).
- **FAM-011C (2026-12-05):** Fundação de persistência PostgreSQL 16 (`postgres:16` fixado por digest, `UTF-8`, `UTC`, role aplicacional não-superutilizador via `backend/scripts/postgres-init-app-role.sh`), camada SQLAlchemy `2.1.10` + Psycopg `3.3.9` (`backend/app/db/{base,engine,session}.py`), convenções `DATA_MODEL.md` (`UUID`, `DateTime(timezone=True)`, `Numeric(18,4)`, naming convention determinística), migrações Alembic `1.20.1` (`backend/alembic.ini`, `backend/migrations/` com revisão baseline `20261205_0001`), verificação real read-only `SELECT 1` em `GET /ready` (`HTTP 200`/`503`) e suite completa de 22 testes `pytest` (unitários + integração real PostgreSQL/Alembic).
- **FAM-011B (2026-12-05):** Fundação do frontend React `19.3.1` + TypeScript `5.9.3` (strict) + Vite `8.4.1` em container (`frontend/`, `node:24-alpine` / Node `v24.23.0`), com design tokens (`#0e2b22`, `#0e5a43`, `#eef1ee`), fontes locais IBM Plex Sans/Mono (`@fontsource`, SIL OFL-1.1), temas claro/escuro com preferência do sistema e persistência em `localStorage`, App Shell responsivo (desktop, terminal 1024×768, tablet e telemóvel), cliente API `fetch` nativo com proxy same-origin (`/api/system`), painel de estado real do sistema (indicando base de dados «Não configurada»), `Dockerfile` multi-stage não-root (`famo-frontend:0.1.0-dev` e `famo-frontend:0.1.0-build`) e 10 testes `Vitest`/Testing Library.
- **FAM-011A (2026-12-05):** Fundação do backend FastAPI (`backend/`) em Python 3.13 (`python:3.13-slim`), com configuração tipada (`pydantic-settings`), logging JSON estruturado em UTC sem exposição de segredos, tratamento global de erros estruturados com `correlation_id`, endpoints `GET /`, `GET /health`, `GET /ready` (sem simulação de PostgreSQL), política configurável de OpenAPI (`/docs`, `/openapi.json`), lockfiles reproduzíveis (`requirements.lock`, `requirements-dev.lock`), `Dockerfile` multi-stage não-root (`famo-backend:0.1.0-runtime` e `famo-backend:0.1.0-dev`) e suite `pytest`/`httpx` validada em container.
- **FAM-010A / FAM-010A-FINAL (2026-12-05):** Inicialização do repositório Git local na branch `main` (sem ligações remotas nem push), criação dos oito ficheiros iniciais de governação e configuração (`README.md`, `AGENTS.md`, `.gitignore`, `.gitattributes`, `.editorconfig`, `.env.example`, `SECURITY.md`, `CHANGELOG.md`), configuração da identidade Git local aprovada pelo Product Owner (`Edgar Mata <zedgarmata@gmail.com>`) e criação do primeiro commit de baseline documental e de governação. (`FAM-010B` e `FAM-011` permanecem pendentes.)
- **FAM-001A (2026-12-05):** Criação de `docs/DECISIONS.md` (`v0.1.0`) com as dez decisões técnicas formalmente aprovadas (`D01–D10`) e registo dos diagnósticos prévios (`FAM-000`, `FAM-000A`, `FAM-000B`).

### Alterado

- **FAM-011E (2026-12-05):** Integração fast-forward de `FAM-011D` em `main` (`f30699b`); revalidação final da stack Compose (`db`, `migrate`, `backend`, `frontend`), endpoints HTTP reais (`/`, `/api/system/`, `/api/system/health`, `/api/system/ready`), revisão Alembic `20261205_0001 (head)` e suites automatizadas (`22 passed` pytest em PostgreSQL descartável, `pip check` limpo, `typecheck`, `lint`, `12 passed` Vitest); consolidação de `README.md`, `CHANGELOG.md` e `docs/ROADMAP.md` com encerramento formal de `FAM-011` (mantendo `M1` em aberto).
- **FAM-011D (2026-12-05):** Integração fast-forward de `FAM-011C` em `main` (`5649924`); atualização de `backend/scripts/postgres-init-app-role.sh` (separação entre role de migrações e role runtime), `backend/Dockerfile` (diretório `/var/lib/famo/documents` não-root), `.env.example`, `README.md`, `CHANGELOG.md` e `docs/ROADMAP.md`.
- **FAM-011C (2026-12-05):** Registo da aprovação visual manual de `FAM-011B` pelo Product Owner e integração fast-forward em `main` (`2e63588`); atualização mínima de `frontend/src/services/systemApi.ts`, `SystemStatusPanel.tsx` e testes (`12 passed`) para suportar PostgreSQL operacional, indisponível (`HTTP 503` estruturado distinto de erro de proxy), não configurado e indeterminado; atualização de `.env.example`, `README.md`, `CHANGELOG.md` e `docs/ROADMAP.md`.
- **FAM-011B (2026-12-05):** Integração fast-forward de `FAM-011A` em `main` (`6c6905d`); atualização de `.env.example`, `README.md`, `CHANGELOG.md` e `docs/ROADMAP.md` com documentação técnica, design tokens, cliente API e comandos do frontend.
- **FAM-011A (2026-12-05):** Atualização de `.env.example`, `README.md` e `docs/ROADMAP.md` com instruções de build/testes/execução do backend e registo da subtarefa; normalização do modo Git de `100755` para `100644` nos cinco documentos Markdown originalmente executáveis em `docs/` (sem alterar o seu conteúdo).
- **FAM-001A (2026-12-05):** Consolidação das decisões `D01–D10` e resolução das quatro inconsistências documentais de `FAM-000` (`D04–D07`) nos cinco documentos de referência (`PRD.md`, `FUNCTIONAL_SPEC.md`, `DATA_MODEL.md`, `TECHNICAL_ARCHITECTURE.md`, `ROADMAP.md`), atualizados para `v0.1.1`.

### Notas

- `FAM-011` encontra-se formalmente concluída e integrada em `main` na baseline técnica **`v0.0.1`** (`FAM-011A` a `FAM-011E`). O marco `M1` permanece em curso (`FAM-010B` e `FAM-012` a `FAM-017` pendentes) e nenhum repositório remoto ou push foi configurado.
