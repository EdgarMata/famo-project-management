# Changelog — FAMO — Gestão de Projetos

Todas as alterações relevantes do projeto serão registadas neste ficheiro.
O formato baseia-se em [Keep a Changelog](https://keepachangelog.com/pt-PT/1.1.0/) e a numeração de lançamentos da aplicação segue [Versionamento Semântico](https://semver.org/lang/pt-BR/) (primeiro lançamento alvo: MVP `v0.1.0`).

## [Unreleased]

### Adicionado

- **FAM-011C (2026-12-05):** Fundação de persistência PostgreSQL 16 (`postgres:16` fixado por digest, `UTF-8`, `UTC`, role aplicacional não-superutilizador via `backend/scripts/postgres-init-app-role.sh`), camada SQLAlchemy `2.1.10` + Psycopg `3.3.9` (`backend/app/db/{base,engine,session}.py`), convenções `DATA_MODEL.md` (`UUID`, `DateTime(timezone=True)`, `Numeric(18,4)`, naming convention determinística), migrações Alembic `1.20.1` (`backend/alembic.ini`, `backend/migrations/` com revisão baseline `20261205_0001`), verificação real read-only `SELECT 1` em `GET /ready` (`HTTP 200`/`503`) e suite completa de 22 testes `pytest` (unitários + integração real PostgreSQL/Alembic).
- **FAM-011B (2026-12-05):** Fundação do frontend React `19.3.1` + TypeScript `5.9.3` (strict) + Vite `8.4.1` em container (`frontend/`, `node:24-alpine` / Node `v24.23.0`), com design tokens (`#0e2b22`, `#0e5a43`, `#eef1ee`), fontes locais IBM Plex Sans/Mono (`@fontsource`, SIL OFL-1.1), temas claro/escuro com preferência do sistema e persistência em `localStorage`, App Shell responsivo (desktop, terminal 1024×768, tablet e telemóvel), cliente API `fetch` nativo com proxy same-origin (`/api/system`), painel de estado real do sistema (indicando base de dados «Não configurada»), `Dockerfile` multi-stage não-root (`famo-frontend:0.1.0-dev` e `famo-frontend:0.1.0-build`) e 10 testes `Vitest`/Testing Library.
- **FAM-011A (2026-12-05):** Fundação do backend FastAPI (`backend/`) em Python 3.13 (`python:3.13-slim`), com configuração tipada (`pydantic-settings`), logging JSON estruturado em UTC sem exposição de segredos, tratamento global de erros estruturados com `correlation_id`, endpoints `GET /`, `GET /health`, `GET /ready` (sem simulação de PostgreSQL), política configurável de OpenAPI (`/docs`, `/openapi.json`), lockfiles reproduzíveis (`requirements.lock`, `requirements-dev.lock`), `Dockerfile` multi-stage não-root (`famo-backend:0.1.0-runtime` e `famo-backend:0.1.0-dev`) e suite `pytest`/`httpx` validada em container.
- **FAM-010A / FAM-010A-FINAL (2026-12-05):** Inicialização do repositório Git local na branch `main` (sem ligações remotas nem push), criação dos oito ficheiros iniciais de governação e configuração (`README.md`, `AGENTS.md`, `.gitignore`, `.gitattributes`, `.editorconfig`, `.env.example`, `SECURITY.md`, `CHANGELOG.md`), configuração da identidade Git local aprovada pelo Product Owner (`Edgar Mata <zedgarmata@gmail.com>`) e criação do primeiro commit de baseline documental e de governação. (`FAM-010B` e `FAM-011` permanecem pendentes.)
- **FAM-001A (2026-12-05):** Criação de `docs/DECISIONS.md` (`v0.1.0`) com as dez decisões técnicas formalmente aprovadas (`D01–D10`) e registo dos diagnósticos prévios (`FAM-000`, `FAM-000A`, `FAM-000B`).

### Alterado

- **FAM-011C (2026-12-05):** Registo da aprovação visual manual de `FAM-011B` pelo Product Owner e integração fast-forward em `main` (`2e63588`); atualização mínima de `frontend/src/services/systemApi.ts`, `SystemStatusPanel.tsx` e testes (`12 passed`) para suportar PostgreSQL operacional, indisponível (`HTTP 503` estruturado distinto de erro de proxy), não configurado e indeterminado; atualização de `.env.example`, `README.md`, `CHANGELOG.md` e `docs/ROADMAP.md`.
- **FAM-011B (2026-12-05):** Integração fast-forward de `FAM-011A` em `main` (`6c6905d`); atualização de `.env.example`, `README.md`, `CHANGELOG.md` e `docs/ROADMAP.md` com documentação técnica, design tokens, cliente API e comandos do frontend.
- **FAM-011A (2026-12-05):** Atualização de `.env.example`, `README.md` e `docs/ROADMAP.md` com instruções de build/testes/execução do backend e registo da subtarefa; normalização do modo Git de `100755` para `100644` nos cinco documentos Markdown originalmente executáveis em `docs/` (sem alterar o seu conteúdo).
- **FAM-001A (2026-12-05):** Consolidação das decisões `D01–D10` e resolução das quatro inconsistências documentais de `FAM-000` (`D04–D07`) nos cinco documentos de referência (`PRD.md`, `FUNCTIONAL_SPEC.md`, `DATA_MODEL.md`, `TECHNICAL_ARCHITECTURE.md`, `ROADMAP.md`), atualizados para `v0.1.1`.

### Notas

- `FAM-011` permanece em curso/incompleta: `FAM-011A` (backend, em `main`), `FAM-011B` (frontend, validação visual aprovada e em `main`) e `FAM-011C` (persistência PostgreSQL/SQLAlchemy/Alembic, em `feat/fam-011c-persistence-foundation`) concluídas; a integração Docker Compose definitiva (`FAM-011D`) permanece pendente.
