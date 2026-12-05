# FAMO — Gestão de Projetos

Plataforma interna de gestão de projetos industriais de mobiliário da FAMO, concebida para acompanhar o ciclo operacional desde a entrada no gabinete técnico até à expedição e eventual instalação no cliente, ligando engenharia, preparação da produção, fabrico e logística num sistema único e auditável.

> **Aviso de utilização interna e confidencialidade**
>
> Este repositório e a sua documentação destinam-se exclusivamente a utilização interna da FAMO. Todo o código, documentação, modelos e especificações constituem propriedade intelectual reservada. Este projeto **não** possui licença open-source e não deve ser publicado, partilhado externamente nem conter dados reais de clientes, desenhos industriais ou credenciais sem autorização formal.

---

## Âmbito resumido do MVP (`v0.1.0`)

Conforme as decisões aprovadas **D03** e **D09** ([`docs/DECISIONS.md`](docs/DECISIONS.md)), o primeiro lançamento operacional (**MVP `v0.1.0`**) foca-se no fluxo vertical essencial de engenharia e fabrico:

- **Projetos e estrutura de entrega:** criação de projetos, árvore livre de zonas/subzonas, artigos, quantidades, prazos e prioridades.
- **Engenharia e revisões:** biblioteca híbrida (global e específica de projeto), BOM multinível, documentação técnica privada, revisões com conteúdo técnico imutável a partir da aprovação (**D07**), edição manual e importação de **um formato Excel/LM validado** (**D03**).
- **Preparação e corte:** percursos técnicos e operacionais configuráveis, libertação parcial confirmada apenas após criação e disponibilização de necessidades e operações elegíveis (**D04**), lotes de corte, regra `RF-CORTE-001` e exportação XLSX validada.
- **Fabrico e ocorrências:** fila de trabalho por polo/setor em modo desktop, terminal Ubuntu tátil e telemóvel, picagens OK/NOK com condição derivada «parcialmente concluída» (**D05**), bloqueio seletivo, tarefas com estado explícito «A validar» (**D06**) e refabrico rastreável.

**Incrementos posteriores da V1 (`v0.2.0` a `v1.0.0`):** transferências bidirecionais entre polos e montagem integrada, gestão completa de volumes/paletes/packing lists e expedição, instalação no cliente, identificação QR/câmara e adaptadores dedicados SolidWorks e WoodTools permanecem integralmente preservados no âmbito da V1.

---

## Stack tecnológica aprovada

Aprovada formalmente nas decisões **D01**, **D02** e **D08** ([`docs/DECISIONS.md`](docs/DECISIONS.md)):

- **Frontend:** React + TypeScript + Vite
- **Backend:** Python + FastAPI
- **Base de dados:** PostgreSQL
- **Arquitetura e orquestração:** monólito modular com Docker Compose
- **Ambiente local:** Python e Node.js executados principalmente em containers, com versões reproduzíveis

---

## Estado atual do desenvolvimento

- **Fase atual:** Fundação do backend (`FAM-011A`, integrada em `main`), fundação do frontend (`FAM-011B`, validação visual manual aprovada pelo Product Owner e integrada em `main` em `2e63588`) e fundação de persistência PostgreSQL (`FAM-011C`, em branch `feat/fam-011c-persistence-foundation`) concluídas; `FAM-011` permanece incompleta até `FAM-011D` (Docker Compose completo).
- **Documentação:** Especificações consolidadas na versão `v0.1.1` e registo central de decisões `v0.1.0` (`D01–D10` aprovadas).
- **Aplicação:**
  - **Backend (`FAM-011A` + `FAM-011C`):** API FastAPI em container (`Python 3.13.18`) com camada de persistência síncrona **SQLAlchemy `2.1.10` + Psycopg `3.3.9` + Alembic `1.20.1`** sobre **PostgreSQL `16.16`**, gestão explícita de sessões/transações, verificação real `/ready` (`SELECT 1`, HTTP 200/503), `/health` independente da BD e 22 testes `pytest` (unitários + integração real PostgreSQL/Alembic).
  - **Frontend (`FAM-011B` + `FAM-011C`):** SPA React `19.3.1` + TypeScript `5.9.3` (strict) + Vite `8.4.1` em container (`Node v24.23.0`), com design tokens (`#0e2b22`, `#0e5a43`, `#eef1ee`), fontes locais IBM Plex Sans/Mono (`SIL OFL-1.1`), temas claro/escuro persistidos, App Shell responsivo, cliente `fetch` same-origin (`/api/system`) suportando todos os estados reais de BD (operacional, indisponível via 503 estruturado, não configurada e indeterminada) e 12 testes `Vitest`/Testing Library.
- **Pendências prioritárias antes da produção:** conclusão de `FAM-011D` (Docker Compose definitivo), aprovação do repositório remoto (`FAM-005`/`FAM-010B`), monitorização do espaço livre em `C:`, recolha de amostras reais LM/otimizador (`FAM-002`/`FAM-003`) e aprovações de piloto e infraestrutura TI (`FAM-001`, `FAM-005`, `FAM-006`).

---

## Documentação de referência

| Documento | Finalidade | Versão |
|---|---|---|
| [`docs/PRD.md`](docs/PRD.md) | Visão, âmbito, requisitos de produto e critérios de alto nível | `0.1.1` |
| [`docs/FUNCTIONAL_SPEC.md`](docs/FUNCTIONAL_SPEC.md) | Regras funcionais detalhadas, estados, permissões e cenários AC | `0.1.1` |
| [`docs/DATA_MODEL.md`](docs/DATA_MODEL.md) | Modelo lógico relacional, entidades, invariantes e cenários DM-T | `0.1.1` |
| [`docs/TECHNICAL_ARCHITECTURE.md`](docs/TECHNICAL_ARCHITECTURE.md) | Arquitetura, contratos, concorrência, segurança, testes e gates TA | `0.1.1` |
| [`docs/ROADMAP.md`](docs/ROADMAP.md) | Entregas incrementais, marcos M0–M9, backlog `FAM-XXX` e gates | `0.1.1` |
| [`docs/DECISIONS.md`](docs/DECISIONS.md) | Registo central de decisões aprovadas (`D01–D10`) e diagnósticos | `0.1.0` |
| [`AGENTS.md`](AGENTS.md) | Regras permanentes de governação, segurança e execução para agentes de IA | — |
| [`SECURITY.md`](SECURITY.md) | Política de segurança, segredos e proteção de dados internos | — |
| [`CHANGELOG.md`](CHANGELOG.md) | Registo de alterações do projeto | — |

---

## Metodologia de trabalho

- Todas as tarefas seguem identificadores estáveis **`FAM-XXX`** definidos no [`docs/ROADMAP.md`](docs/ROADMAP.md).
- O Product Owner aprova decisões funcionais e alterações de âmbito; todas as decisões formais são registadas em [`docs/DECISIONS.md`](docs/DECISIONS.md).
- O desenvolvimento decorre em branches curtas associadas a cada `FAM-XXX`, a partir de `main`, com testes automatizados e revisão explícita antes de integração.
- A documentação e os processos são mantidos **independentes do fornecedor de IA** (**D10**), regidos por [`AGENTS.md`](AGENTS.md).
- Durante o desenvolvimento local utilizam-se exclusivamente **dados sintéticos**.

---

## Instalação e arranque local

Conforme **D08**, o backend é construído, testado e executado em containers Docker, sem instalar Python ou dependências diretamente no anfitrião WSL. A orquestração completa em Docker Compose (backend, frontend e PostgreSQL) permanece pendente de **`FAM-011D`**.

### Backend (`FAM-011A`)

**1. Construir as imagens Docker (runtime e desenvolvimento/testes):**

```bash
docker build --target runtime -t famo-backend:0.1.0-runtime ./backend
docker build --target dev -t famo-backend:0.1.0-dev ./backend
```

**2. Executar a suite de testes automatizados num container dedicado:**

```bash
docker run --rm famo-backend:0.1.0-dev pytest -v
```

**3. Arrancar o backend localmente (porta publicada apenas em `127.0.0.1`):**

```bash
docker run --rm --name famo-backend-local -p 127.0.0.1:8000:8000 famo-backend:0.1.0-runtime
```

Endpoints disponíveis em ambiente de desenvolvimento (`APP_ENV=development`):

- `http://127.0.0.1:8000/` — identificação da API (nome, versão, estado e ambiente)
- `http://127.0.0.1:8000/health` — liveness do processo
- `http://127.0.0.1:8000/ready` — readiness das dependências implementadas (`database: not_configured` até `FAM-011C`)
- `http://127.0.0.1:8000/docs` e `http://127.0.0.1:8000/openapi.json` — documentação OpenAPI (desativada por omissão em `APP_ENV=production`, configurável via `OPENAPI_ENABLED`)

Variáveis de ambiente de referência constam em [`.env.example`](.env.example).

### Frontend (`FAM-011B`)

**Versões principais (fixadas em `frontend/package-lock.json` sobre `node:24-alpine` — Node `v24.23.0` / npm `11.21.3`):**

- React `19.3.1`, React DOM `19.3.1`, TypeScript `5.9.3` (`strict`), Vite `8.4.1`, Vitest `5.1.2`, Testing Library React `16.3.3`, ESLint `10.16.0`, `@fontsource/ibm-plex-sans` `5.3.0` e `@fontsource/ibm-plex-mono` `5.3.0` (licença SIL OFL-1.1, incluídas localmente no bundle sem pedidos externos em runtime).

**Identidade visual, organização e temas:**

- **Design tokens (`frontend/src/styles/tokens.css`):** cor primária `#0e2b22`, destaque `#0e5a43`, fundo claro `#eef1ee`, tipografia `IBM Plex Sans` e `IBM Plex Mono`, alvos táteis mínimos de `44px` e foco visível para teclado e terminais Ubuntu touchscreen.
- **Política de temas (`frontend/src/app/theme.tsx`):** respeita `prefers-color-scheme` inicialmente, permite alternância manual claro/escuro no cabeçalho e persiste a escolha em `localStorage` (`famo-theme`).
- **Organização da interface:** `AppShell` (cabeçalho com marca textual `FAMO`, navegação com `Visão geral` ativa e módulos futuros claramente marcados como «Em preparação», rodapé interno), `OverviewPage` e `SystemStatusPanel`.
- **Cliente API (`frontend/src/services/systemApi.ts`):** utiliza `fetch` nativo sobre caminhos relativos same-origin (`VITE_API_SYSTEM_BASE=/api/system`, encaminhado pelo proxy Vite para `VITE_BACKEND_PROXY_TARGET`), tratando `loading`, resposta válida, backend indisponível, timeout, erro HTTP e resposta inválida sem alterar o CORS do backend.

**1. Construir as imagens Docker do frontend (desenvolvimento e build de produção):**

```bash
docker build --target dev -t famo-frontend:0.1.0-dev ./frontend
docker build --target build -t famo-frontend:0.1.0-build ./frontend
```

**2. Executar typecheck, lint e testes Vitest em container dedicado:**

```bash
docker run --rm famo-frontend:0.1.0-dev sh -c "npm run typecheck && npm run lint && npm run test"
```

**3. Arrancar frontend e backend em conjunto para validação local (rede isolada temporária, porta publicada apenas em `127.0.0.1:5173`):**

```bash
docker network create famo-dev-tmp
docker run -d --name famo-backend-tmp --network famo-dev-tmp famo-backend:0.1.0-runtime
docker run --rm --name famo-frontend-tmp --network famo-dev-tmp \
  -p 127.0.0.1:5173:5173 \
  -e VITE_BACKEND_PROXY_TARGET=http://famo-backend-tmp:8000 \
  famo-frontend:0.1.0-dev
```

*(Após terminar a validação manual, remover o container e a rede temporários: `docker stop famo-backend-tmp && docker rm famo-backend-tmp && docker network rm famo-dev-tmp`.)*

**Limitações atuais:** sem autenticação, sem módulos de negócio, sem Docker Compose definitivo (`FAM-011D`) e sem logótipo gráfico proprietário da FAMO (utiliza designação textual `FAMO`).

### Persistência PostgreSQL, SQLAlchemy e Alembic (`FAM-011C`)

**Versões fixadas:**

- **PostgreSQL:** `16.16` via `postgres:16@sha256:ce81150802644ddfac1db4da9e63be6f2a3818aa6ee98a7a28838aeea65dc37a` (`PGDATA=/var/lib/postgresql/data`, `UTF-8`, `UTC`, sem porta publicada no anfitrião).
- **Backend:** `SQLAlchemy==2.1.10`, `psycopg==3.3.9` (`psycopg-binary==3.3.9`), `alembic==1.20.1`.

**Estratégia de ligações, sessões e transações:**

- **Modelo síncrono (`backend/app/db/`):** SQLAlchemy 2.x síncrono com `psycopg 3` (`postgresql+psycopg://`), escolhido pela simplicidade do MVP, compatibilidade direta com `SELECT ... FOR UPDATE` (`TECHNICAL_ARCHITECTURE.md` §9.2), partilha direta entre API FastAPI (em threadpool), Alembic e futuro worker.
- **Segurança e robustez:** URL construída com `URL.create(...)` (suporte seguro a caracteres especiais e máscara automática de password via `SecretStr`), `pool_pre_ping=True` (recuperação automática após reinício do PostgreSQL), timeouts limitados (`DB_CONNECT_TIMEOUT_SECONDS`), timezone `UTC` por sessão e utilizador de aplicação dedicado sem privilégios administrativos (`backend/scripts/postgres-init-app-role.sh`).
- **Sessões e transações:** `create_session_factory` (`autoflush=False`, `expire_on_commit=False`), dependência FastAPI `get_db_session` (rollback em exceção e fecho garantido) e context manager `transactional_session` (fronteira atómica explícita com commit/rollback).
- **Semântica de saúde:**
  - `GET /health` — liveness exclusivo do processo da API (`HTTP 200` mesmo se o PostgreSQL parar).
  - `GET /ready` — executa consulta read-only `SELECT 1` com `statement_timeout` limitado: `HTTP 200` (`database: ok`) quando acessível; `HTTP 503` (`status: not_ready`, `database: unavailable`) quando configurado mas inacessível; `HTTP 200` (`database: not_configured`) apenas em dev/test isolado (`HTTP 503` se `DB_REQUIRED=true` ou `staging`/`production`).

**Migrações Alembic (independentes do arranque da API):**

```bash
# Aplicar migrações até à revisão mais recente (usando credenciais de aplicação no container)
docker run --rm --network <rede> \
  -e POSTGRES_HOST=<host> -e POSTGRES_PORT=5432 \
  -e POSTGRES_DB=famo_dev -e POSTGRES_USER=famo_app -e POSTGRES_PASSWORD=<password> \
  famo-backend:0.1.0-runtime alembic upgrade head

# Consultar revisão atual
docker run --rm --network <rede> \
  -e POSTGRES_HOST=<host> -e POSTGRES_DB=famo_dev -e POSTGRES_USER=famo_app -e POSTGRES_PASSWORD=<password> \
  famo-backend:0.1.0-runtime alembic current
```

*(Nota: `alembic downgrade base` só deve ser executado em bases de dados descartáveis de teste.)*

**Testes de integração PostgreSQL em container:**

```bash
docker run --rm --network <rede> \
  -e POSTGRES_HOST=<host> -e POSTGRES_PORT=5432 \
  -e POSTGRES_DB=famo_dev -e POSTGRES_USER=famo_app -e POSTGRES_PASSWORD=<password> \
  famo-backend:0.1.0-dev pytest -v
```
