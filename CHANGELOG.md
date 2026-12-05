# Changelog — FAMO — Gestão de Projetos

Todas as alterações relevantes do projeto serão registadas neste ficheiro.
O formato baseia-se em [Keep a Changelog](https://keepachangelog.com/pt-PT/1.1.0/) e a numeração de lançamentos da aplicação segue [Versionamento Semântico](https://semver.org/lang/pt-BR/) (primeiro lançamento alvo: MVP `v0.1.0`).

## [Unreleased]

### Adicionado

- **FAM-011A (2026-12-05):** Fundação do backend FastAPI (`backend/`) em Python 3.13 (`python:3.13-slim`), com configuração tipada (`pydantic-settings`), logging JSON estruturado em UTC sem exposição de segredos, tratamento global de erros estruturados com `correlation_id`, endpoints `GET /`, `GET /health`, `GET /ready` (sem simulação de PostgreSQL), política configurável de OpenAPI (`/docs`, `/openapi.json`), lockfiles reproduzíveis (`requirements.lock`, `requirements-dev.lock`), `Dockerfile` multi-stage não-root (`famo-backend:0.1.0-runtime` e `famo-backend:0.1.0-dev`) e suite `pytest`/`httpx` validada em container.
- **FAM-010A / FAM-010A-FINAL (2026-12-05):** Inicialização do repositório Git local na branch `main` (sem ligações remotas nem push), criação dos oito ficheiros iniciais de governação e configuração (`README.md`, `AGENTS.md`, `.gitignore`, `.gitattributes`, `.editorconfig`, `.env.example`, `SECURITY.md`, `CHANGELOG.md`), configuração da identidade Git local aprovada pelo Product Owner (`Edgar Mata <zedgarmata@gmail.com>`) e criação do primeiro commit de baseline documental e de governação. (`FAM-010B` e `FAM-011` permanecem pendentes.)
- **FAM-001A (2026-12-05):** Criação de `docs/DECISIONS.md` (`v0.1.0`) com as dez decisões técnicas formalmente aprovadas (`D01–D10`) e registo dos diagnósticos prévios (`FAM-000`, `FAM-000A`, `FAM-000B`).

### Alterado

- **FAM-011A (2026-12-05):** Atualização de `.env.example`, `README.md` e `docs/ROADMAP.md` com instruções de build/testes/execução do backend e registo da subtarefa; normalização do modo Git de `100755` para `100644` nos cinco documentos Markdown originalmente executáveis em `docs/` (sem alterar o seu conteúdo).
- **FAM-001A (2026-12-05):** Consolidação das decisões `D01–D10` e resolução das quatro inconsistências documentais de `FAM-000` (`D04–D07`) nos cinco documentos de referência (`PRD.md`, `FUNCTIONAL_SPEC.md`, `DATA_MODEL.md`, `TECHNICAL_ARCHITECTURE.md`, `ROADMAP.md`), atualizados para `v0.1.1`.

### Notas

- `FAM-011` permanece em curso/incompleta: apenas a fundação do backend (`FAM-011A`) foi implementada; frontend (`FAM-011B`), PostgreSQL/migrações (`FAM-011C`) e Docker Compose completo (`FAM-011D`) permanecem pendentes.
