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

- **Fase atual:** Fundação do backend FastAPI concluída em branch de trabalho (`FAM-011A`, sem código de negócio nem base de dados ainda integrados).
- **Documentação:** Especificações consolidadas na versão `v0.1.1` e registo central de decisões `v0.1.0` (`D01–D10` aprovadas).
- **Aplicação:** Backend FastAPI mínimo operacional em container (`GET /`, `GET /health`, `GET /ready`, `/docs`, `/openapi.json`, configuração tipada, logging estruturado e suite `pytest`). Frontend (`FAM-011B`), PostgreSQL (`FAM-011C`) e Docker Compose completo (`FAM-011D`) permanecem pendentes.
- **Pendências prioritárias antes da produção:** aprovação e criação do repositório remoto (`FAM-005`/`FAM-010B`), conclusão das restantes subtarefas de `FAM-011` (`FAM-011B/C/D`), monitorização do espaço livre no disco anfitrião `C:` (identificada em `FAM-000B`), recolha de amostras reais LM/otimizador (`FAM-002`/`FAM-003`) e aprovações de piloto e infraestrutura TI (`FAM-001`, `FAM-005`, `FAM-006`).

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
