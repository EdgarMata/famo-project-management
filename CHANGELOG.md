# Changelog — FAMO — Gestão de Projetos

Todas as alterações relevantes do projeto serão registadas neste ficheiro.
O formato baseia-se em [Keep a Changelog](https://keepachangelog.com/pt-PT/1.1.0/) e a numeração de lançamentos da aplicação segue [Versionamento Semântico](https://semver.org/lang/pt-BR/) (primeiro lançamento alvo: MVP `v0.1.0`).

## [Unreleased]

### Adicionado

- **FAM-010A / FAM-010A-FINAL (2026-12-05):** Inicialização do repositório Git local na branch `main` (sem ligações remotas nem push), criação dos oito ficheiros iniciais de governação e configuração (`README.md`, `AGENTS.md`, `.gitignore`, `.gitattributes`, `.editorconfig`, `.env.example`, `SECURITY.md`, `CHANGELOG.md`), configuração da identidade Git local aprovada pelo Product Owner (`Edgar Mata <zedgarmata@gmail.com>`) e criação do primeiro commit de baseline documental e de governação. (`FAM-010B` e `FAM-011` permanecem pendentes.)
- **FAM-001A (2026-12-05):** Criação de `docs/DECISIONS.md` (`v0.1.0`) com as dez decisões técnicas formalmente aprovadas (`D01–D10`) e registo dos diagnósticos prévios (`FAM-000`, `FAM-000A`, `FAM-000B`).

### Alterado

- **FAM-001A (2026-12-05):** Consolidação das decisões `D01–D10` e resolução das quatro inconsistências documentais de `FAM-000` (`D04–D07`) nos cinco documentos de referência (`PRD.md`, `FUNCTIONAL_SPEC.md`, `DATA_MODEL.md`, `TECHNICAL_ARCHITECTURE.md`, `ROADMAP.md`), atualizados para `v0.1.1`.

### Notas

- Nenhuma funcionalidade de aplicação (frontend, backend, migrações ou containers) foi ainda implementada; o bootstrap técnico está planeado para `FAM-011`.
