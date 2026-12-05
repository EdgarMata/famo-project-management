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

- **Baseline técnica atual:** **`v0.0.1`** (tag Git anotada local na branch `main`), encerrando formalmente a tarefa **`FAM-011` (`FAM-011A` a `FAM-011E`)**. O marco **`M1`** mantém-se em curso (continuam pendentes `FAM-010B`, `FAM-012`, `FAM-013`, `FAM-014`, `FAM-015`, `FAM-016` e `FAM-017`).
- **Distinção de versões:**
  - **`v0.0.1` (baseline técnica atual):** fundação tecnológica integrada e validada (`compose.yaml`, FastAPI, PostgreSQL 16, Alembic `20261205_0001` e React/TypeScript/Vite), sem funcionalidades de negócio.
  - **`v0.1.0` (primeiro lançamento MVP planeado — M5 / `FAM-054`):** fluxo vertical operacional mínimo aprovado em **D09**. Os números `0.1.0` presentes em `backend/app/core/config.py`, `frontend/package.json` e nas tags de imagem Docker locais (`famo-backend:0.1.0-*`, `famo-frontend:0.1.0-*`) representam esta versão alvo do MVP e são mantidos sem renomeação global nesta fase.
  - **`V1` (`v1.0.0` — M9 / `FAM-090`):** produto completo com todos os incrementos posteriores (transferências, expedição, instalação, QR e adaptadores CAD).
- **Documentação:** Especificações consolidadas na versão `v0.1.1` e registo central de decisões `v0.1.0` (`D01–D10` aprovadas).
- **Validação manual e qualidade:**
  - **Validação manual `FAM-011D` pelo Product Owner:** aprovada com **7/7 critérios PASS** (aplicação operacional em `http://127.0.0.1:5173`, frontend, backend API e PostgreSQL operacionais, atualização de estado, temas claro/escuro e visibilidade da stack `famo` no Docker Desktop).
  - **Testes automatizados revalidados em `FAM-011E`:** `22 passed` em `pytest` (incluindo os 4 testes reais PostgreSQL em base descartável), `pip check` sem erros, `typecheck` (0 erros), `lint` (0 erros/avisos) e `12 passed` em `Vitest`.
- **Stack local integrada (`compose.yaml`, projeto `famo`):** PostgreSQL `16.16` (`db`), migrações Alembic one-shot (`migrate`, revisão `20261205_0001`), backend FastAPI com reload em dev (`backend`) e frontend React/Vite com HMR (`frontend`) publicado exclusivamente em `http://127.0.0.1:5173`, com separação de três roles PostgreSQL (`famo_pg_admin`, `famo_migrator` e `famo_app` sem privilégio `CREATE` em `public`).
- **Próximas tarefas previstas:** preparação de CI/qualidade local (`FAM-012`), autenticação e sessões (`FAM-013`), permissões e auditoria base (`FAM-014`), evolução da interface base e modo terminal (`FAM-015`) e cadastro da estrutura fabril (`FAM-016`), em paralelo com aprovações de repositório remoto (`FAM-010B`/`FAM-005`), amostras reais LM/otimizador (`FAM-002`/`FAM-003`) e infraestrutura TI/piloto (`FAM-001`, `FAM-004`–`FAM-006`). O registo de dívida técnica encontra-se em [`docs/ROADMAP.md`](docs/ROADMAP.md).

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

## Instalação e arranque local (Docker Compose — `FAM-011D`)

Conforme **D02** e **D08**, toda a stack de desenvolvimento corre em containers Docker através de [`compose.yaml`](compose.yaml) (nome de projeto explícito: `famo`), sem instalar Python, Node.js ou PostgreSQL diretamente no anfitrião WSL.

### Arquitetura da stack local (`compose.yaml`)

| Serviço | Imagem / Target | Rede(s) | Portas no anfitrião | Função |
|---|---|---|---|---|
| `db` | `postgres:16@sha256:ce811508...` (`16.16`) | `famo_db_net` (interna) | **Nenhuma** | PostgreSQL dedicado (`UTF-8`, `UTC`), healthcheck `pg_isready` + `SELECT 1` com `famo_app` |
| `migrate` | `famo-backend:0.1.0-runtime` | `famo_db_net` (interna) | **Nenhuma** | Serviço one-shot (`alembic upgrade head`) com role `famo_migrator`; termina com código `0` |
| `backend` | `famo-backend:0.1.0-runtime` (não-root `famo`) | `famo_app_net`, `famo_db_net` | **Nenhuma** | FastAPI + Uvicorn `--reload` (dev), role `famo_app` sem DDL, `DB_REQUIRED=true`, healthcheck `/health` |
| `frontend` | `famo-frontend:0.1.0-dev` (não-root `node`) | `famo_app_net` | **`127.0.0.1:5173`** | React + Vite HMR, proxy same-origin `/api/system` → `http://backend:8000` |

- **Redes dedicadas:** `famo_app_net` (`frontend` ↔ `backend`) e `famo_db_net` (`internal: true`, `db` ↔ `migrate` ↔ `backend`; o frontend não tem acesso direto ao PostgreSQL).
- **Volumes dedicados:** `famo_pgdata` (`/var/lib/postgresql/data`), `famo_documents` (`/var/lib/famo/documents`, propriedade `famo:famo` para futuras tarefas de anexos/documentos) e `famo_frontend_node_modules` (`/app/node_modules`, evitando `node_modules/` no WSL).

### 1. Configuração inicial e primeiro arranque

```bash
# 1. Criar `.env` local (ignorado pelo Git) a partir do modelo e substituir todos os placeholders
cp .env.example .env
chmod 600 .env
# Editar .env com credenciais exclusivas de desenvolvimento (nunca reutilizar segredos reais)

# 2. Validar configuração sem expor segredos e construir imagens
docker compose config -q
docker compose build

# 3. Arrancar a stack completa (executa initdb, migrações Alembic e inicia backend + frontend)
docker compose up -d
```

Após o arranque, a aplicação fica disponível em **`http://127.0.0.1:5173`**.

> **Credenciais locais vs produção:** O ficheiro `.env` local destina-se exclusivamente ao desenvolvimento na estação local e está excluído do Git (`.gitignore`). Em staging e produção, os segredos serão geridos em cofre corporativo autorizado; a estratégia definitiva de segurança de produção não se encontra ainda finalizada (`AT-V01–V06`).

### 2. Operações diárias

```bash
# Arranque diário (reutiliza imagens e volumes persistentes existentes)
docker compose up -d

# Consultar estado dos serviços e healthchecks
docker compose ps -a

# Consultar logs em tempo real (sem credenciais)
docker compose logs -f
docker compose logs -f backend frontend

# Paragem segura (PRESERVA todos os volumes persistentes)
docker compose down
```

> **AVISO CRÍTICO — `docker compose down` vs `docker compose down -v`:**
> - Use sempre **`docker compose down`** para parar a stack no dia a dia: remove containers e redes temporárias mas **preserva integralmente os volumes persistentes** (`famo_pgdata`, `famo_documents`, `famo_frontend_node_modules`).
> - **`docker compose down -v` elimina permanentemente todos os volumes da stack (incluindo a base de dados PostgreSQL)** e **não deve ser utilizado** no ambiente persistente de desenvolvimento sem autorização explícita e backup prévio.

### 3. Hot reload e atualização de dependências

- **Backend:** `./backend/app` está montado em `/app/app` com `uvicorn --reload --reload-dir /app/app`. Alterações guardadas no VS Code/WSL recarregam a API automaticamente sem rebuild.
- **Frontend:** `./frontend/src`, `./frontend/public`, `index.html` e configurações estão montados individualmente, enquanto `/app/node_modules` reside no volume `famo_frontend_node_modules` (nenhum `node_modules/` é criado no WSL). Alterações no código atualizam o Vite automaticamente sem rebuild.
- **Atualização de dependências Python (`backend/requirements*.lock`):**
  ```bash
  docker compose build backend migrate
  docker build --target dev -t famo-backend:0.1.0-dev ./backend
  docker compose up -d
  ```
- **Atualização de dependências Node.js (`frontend/package-lock.json`):**
  ```bash
  docker compose stop frontend
  docker compose rm -f frontend
  docker volume rm famo_famo_frontend_node_modules
  docker compose build frontend
  docker compose up -d frontend
  ```

### 4. Migrações Alembic numa stack existente

As migrações correm automaticamente no serviço `migrate` durante `docker compose up -d` e são independentes do arranque da API (nunca executam downgrades automáticos). Para aplicar ou consultar novas migrações numa stack já ativa:

```bash
docker compose run --rm migrate alembic upgrade head
docker compose run --rm migrate alembic current
```

### 5. Testes automatizados (em base descartável, sem tocar em `famo_pgdata`)

```bash
# Frontend: typecheck, lint, 12 testes Vitest e consistência de dependências
docker run --rm famo-frontend:0.1.0-dev sh -c "npm run typecheck && npm run lint && npm run test && npm ls --depth=0"

# Backend (unitários rápidos + pip check)
docker run --rm famo-backend:0.1.0-dev sh -c "pip check && pytest -v"
```

*(Os testes de integração PostgreSQL completos — 22 `pytest` — devem correr sempre contra uma instância PostgreSQL descartável dedicada, nunca contra o volume persistente `famo_pgdata`.)*

### 6. Recuperação perante indisponibilidade da base de dados

- Se o serviço `db` parar temporariamente (`docker compose stop db`), o `backend` mantém-se ativo (`GET /health` → `HTTP 200`), `GET /ready` devolve `HTTP 503` (`database: unavailable`) sem expor credenciais e o `frontend` mantém-se acessível apresentando o estado real.
- Ao reiniciar `db` (`docker compose start db`), o backend recupera automaticamente a ligação (`pool_pre_ping=True`) e `GET /ready` regressa a `HTTP 200` sem reiniciar o backend.

### Detalhes técnicos das camadas (referência)

- **Backend (`FAM-011A` + `FAM-011C`):** `Python 3.13.18` (`python:3.13-slim`), `FastAPI 0.165.1`, `SQLAlchemy 2.1.10` (síncrono), `Psycopg 3.3.9`, `Alembic 1.20.1`, utilizador não-root `famo` (UID `10001`). Endpoints: `/` (identificação), `/health` (liveness), `/ready` (readiness real `SELECT 1`), `/docs` e `/openapi.json` (em dev).
- **Frontend (`FAM-011B` + `FAM-011C`):** `Node v24.23.0` (`node:24-alpine`), `React 19.3.1`, `TypeScript 5.9.3` (`strict`), `Vite 8.4.1`, `Vitest 5.1.2`, `ESLint 10.16.0`, design tokens `#0e2b22` / `#0e5a43` / `#eef1ee`, fontes locais `IBM Plex Sans` e `IBM Plex Mono` (`@fontsource`, SIL OFL-1.1), temas claro/escuro persistidos em `localStorage` (`famo-theme`).
- **Limitações conhecidas:** sem autenticação (`FAM-013`), sem módulos de negócio (`M2–M4`), sem proxy Nginx/TLS nem gestão corporativa de segredos ou backups de produção (`FAM-017`/`M5`), validação interativa de HMR em browser real pendente, tempos de build/inicialização em `D:` condicionados por HDD mecânico e espaço livre reduzido em `C:` (ver registo completo de dívida técnica em [`docs/ROADMAP.md`](docs/ROADMAP.md)).
