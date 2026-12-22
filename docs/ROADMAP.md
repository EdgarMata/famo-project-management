# FAMO — Gestão de Projetos
## Development Roadmap — MVP e primeiro lançamento

| Campo | Valor |
|---|---|
| Versão | 0.1.1 |
| Estado | Draft — decisões D01–D10 consolidadas; piloto e autorizações pendentes |
| Data | 2026-12-05 |
| Classificação | Interno — confidencial |
| Destino | `docs/ROADMAP.md` |
| Referências | PRD.md, FUNCTIONAL_SPEC.md, DATA_MODEL.md, TECHNICAL_ARCHITECTURE.md (v0.1.1); DECISIONS.md (D01–D10) |

## 1. Estratégia: entregar cedo, evoluir sem reconstruir

O objetivo não é terminar toda a V1 antes de colocar a aplicação em utilização. É entregar o menor fluxo vertical que resolve um problema real do gabinete técnico e da fábrica, validá-lo num âmbito controlado e acrescentar os restantes módulos por incrementos. O primeiro lançamento deverá permitir passar de uma LM real para trabalho identificável na fábrica, com quantidades, revisões e ocorrências rastreáveis.

O PRD define a V1 como objetivo funcional completo, não como uma única entrega. Conforme decisão aprovada **D09** (`docs/DECISIONS.md`), o primeiro lançamento operacional é o **MVP v0.1.0** da aplicação, distinto da V1 completa (v1.0.0), sem aguardar pela implementação completa de logística interna, expedição e instalação. A numeração é independente da versão dos documentos. Adiar uma funcionalidade confirmada para uma entrega posterior não significa retirá-la da V1. Qualquer alteração adicional de âmbito deverá ser explicitamente aprovada.

**Princípio de lançamento:** reduzir funcionalidades, não reduzir segurança, integridade ou qualidade da informação. Não construir ecrãs vazios de módulos futuros; não implementar funcionalidades sem cenário operacional definido. Evitar microserviços, infraestrutura excessiva e integração com ERP nesta fase.

## 2. Definição do MVP

### 2.1 Resultado mínimo utilizável

Um responsável cria um projeto e a sua estrutura de zonas; introduz ou importa artigos e LM; valida uma revisão com percursos de fabrico; liberta apenas o trabalho pronto; prepara e exporta uma lista de corte aceite pelo otimizador; um operador autenticado consulta o trabalho no terminal Ubuntu ou telemóvel e regista quantidades; se encontrar um problema, bloqueia o componente e encaminha uma tarefa, sem travar os outros trabalhos. O responsável consegue acompanhar e corrigir a situação sem perder histórico.

O MVP termina no acompanhamento de fabrico, incluindo montagem como operação quando aplicável e dentro dos limites de disponibilidade registada. **Não é ainda o sistema de logística e expedição completo.** Transferências e expedições continuam no processo existente durante o piloto. Não inferir receção, localização, embalagem ou expedição a partir de picagens. Não apresentar um projeto como integralmente concluído com base neste MVP.

### 2.2 Âmbito e fronteiras

| Área | MVP — P0 | Incrementos posteriores da V1 |
|---|---|---|
| Projetos | Criação, árvore livre, artigos, quantidades, responsável, prazo e prioridade | Marcos detalhados, Gantt, vistas avançadas |
| Engenharia | Biblioteca híbrida, BOM multinível, revisão com conteúdo técnico imutável a partir da aprovação (D07), documentos privados, edição manual e importação de um formato Excel/LM validado (D03) | Adaptadores adicionais SolidWorks/WoodTools (D03), comparação visual avançada, promoção de variantes, Where Used avançado |
| Preparação | Polos/setores/operações configuráveis; matriz e sequência; sugestões simples editáveis; libertação por projeto, zona, artigo; lote e exportação Excel | Regras adicionais, agrupamentos avançados e otimização entre projetos |
| Corte | Perfil FAMO validado; RF-CORTE-001, exceções, rastreio de tira/peça; reexportação sem novo lançamento | Outros perfis e automatizações |
| Fabrico | Trabalho por polo/setor, picagem manual individual e por quantidade; registo de grupo simples com confirmação por linha; OK/NOK, auditoria, correção autorizada, dependências | Fichas com QR, câmara, identificação física detalhada |
| Ocorrências | Registo, bloqueio seletivo, tarefas atribuídas com estado «A validar» e permissões (D06), comentários, recuperação/refabrico/aceitação autorizada, revisão corrigida com avaliação de impacto | Fotografias móveis e anexos especializados, estatísticas e automatizações |
| Logística | Modelo preparado; mostrar necessidade/pendência externa sem criar falsa disponibilidade | Transferências bidirecionais, receção total/parcial, reservas e consumo entre polos |
| Fornecimento | Guardar as quatro modalidades e respeitar operações aplicáveis; montagem só se disponibilidade comprovada | Gestão completa de montagem, volumes, paletes, packing lists, carregamento, expedição |
| Instalação | Registar se é necessária; não encerrar automaticamente | Instalação móvel, ocorrências no cliente, encerramento |
| Gestão | Lista de projetos, indicadores simples de quantidades, bloqueios, tarefas e prazos, notificações internas mínimas; pesquisa por referência | Dashboard completo, pesquisa global, Gantt, alertas avançados |
| Plataforma | Login, permissões, modo terminal, web responsiva, HTTPS, backups, logs, testes, CI/CD privado | PWA, kiosk avançado, melhorias de operação |

P0 significa indispensável ao piloto operacional proposto, não que todas as propostas do PRD estão aprovadas. A libertação de quantidades parciais do mesmo artigo é proposta P0 para evitar novos modelos de dados; validar limites e autorização (DM-V11). A montagem entre polos fica fora do fluxo produtivo inicial até existir confirmação fiável das receções; nenhuma picagem fictícia poderá substituir uma transferência.

### 2.3 O que NÃO construir antes do primeiro lançamento

- Integração direta NAV/Business Central, integração de máquinas, impressão remota, ERP de compras ou inventário completo.
- APS, planeamento por capacidade ou percentagens de ocupação sem tempos/capacidade medidos.
- QMS completo, custos, CAPA/8D, análise avançada, portal cliente, aplicação móvel nativa, offline.
- Editor universal de regras, motor de workflows genérico, microserviços, infraestrutura multi-tenant.
- Migração integral de todos os projetos históricos; integração CAD direta sem amostras e contrato validado.
- Etiquetas/QR, transferência, volumes e instalação como dependências obrigatórias do primeiro piloto. Permanecem no âmbito V1; se o piloto escolhido exigir uma delas para trabalhar com segurança, reduzir o âmbito do piloto ou antecipar o incremento necessário, mediante aprovação.

## 3. Entregas e caminho crítico

| Marco | Versão proposta | Resultado demonstrável | Dependência |
|---|---|---|---|
| M0 | — | Âmbito piloto, amostras, infraestrutura e decisões de segurança acordados | Aprovação FAMO |
| M1 | 0.0.1 | Aplicação instalada em dev/staging autorizado, login e projeto mínimo | M0 para staging real |
| M2 | 0.0.2 | Projeto → biblioteca → BOM → revisão → importação LM | M1 |
| M3 | 0.0.3 | Libertação parcial → lote → Excel validado | M2; amostras de corte |
| M4 | 0.0.4 | Picagens → bloqueio → tarefa → refabrico → progresso | M3 |
| M5 | 0.1.0 | Piloto MVP em produção controlada, suporte e recuperação ensaiados | M4; gates de lançamento |
| M6 | 0.2.0 | Transferências nos dois sentidos e montagem integrada | M5 |
| M7 | 0.3.0 | Volumes, etiquetas, packing lists e expedição | M6 |
| M8 | 0.4.0 | Instalação, encerramento, QR/câmara e adaptadores restantes | M7; QR e adaptadores podem avançar antes |
| M9 | 1.0.0 | V1 completa, requisitos confirmados cumpridos e propostas aprovadas verificadas | M6–M8 e aceitação |

Caminho crítico: decisão de piloto e amostras → núcleo projeto/BOM/revisão → libertação/lote → exportação real → picagens/ocorrências → aceitação e lançamento. Infraestrutura, testes de terminais, amostras e autorização de acessos devem avançar logo no início, em paralelo com o desenvolvimento autorizado. Não esperar por M4 para testar o Excel com a fábrica. Utilizar fixtures sintéticas antes de existir autorização para dados reais.

## 4. Backlog executável do MVP

Convenção: FAM-xxx identifica tarefas estáveis, com âmbito independente e critério de conclusão. P0 bloqueia o MVP; P1 integra os incrementos da V1. Dependências abaixo indicam precedência mínima, não autorização para alterar sistemas de produção. Cada tarefa deve incluir testes, documentação e migração quando aplicável. Um identificador não deve ser reutilizado para outro âmbito.

### Registo de diagnósticos prévios e consolidação (pré-M0/M1)

| ID | Entrega | Estado / Resultado | Resumo e ressalvas ainda existentes |
|---|---|---|---|
| FAM-000 | Diagnóstico inicial do ambiente e revisão documental | Concluída (**WARNING**) | Confirmou Ubuntu 24.04.3 LTS (WSL 2), Docker Desktop 4.101.0, Engine 29.10.1, Compose 5.8.1 e container `ollama` (porta 11434). Identificou timeouts em `pull`/`import`/`load`, ausência do GitHub CLI (`gh`) e 4 inconsistências documentais. |
| FAM-000A | Diagnóstico do runtime Docker | Concluída (**WARNING**) | Confirmou DNS/HTTPS ao Docker Hub, `docker pull hello-world`, `import`/`save`/`load` e execução de containers descartáveis sem afetar `ollama`. **Ressalvas:** disco anfitrião `C:` a 94% (~6,7 GB livres), latência ~20–21 s em comandos CLI diretos ao registry por falta de rota IPv6 no WSL 2 e bloqueio de `docker-credential-desktop.exe` se `stdin` ficar aberto em shells não interativas. |
| FAM-000B | Armazenamento do anfitrião e prontidão GitHub | Concluída (**Docker `D:` PASS / Git PASS / Armazenamento `C:`-WSL WARNING / GitHub CLI WARNING**) | Confirmou `docker_data.vhdx` (29,88 GB) já em `D:\DockerData\DockerDesktopWSL` (HDD com 144,52 GB livres), mas `ext4.vhdx` do WSL `Ubuntu` (7,87 GB) reside no SSD `C:` (apenas 6,68 GB livres). Confirmou `git 2.43.0`, acesso HTTPS ao GitHub e grupo `sudo`. **Ressalvas:** falta resolver espaço em `C:` (limpeza ou movimentação do WSL para `D:` após aprovação), `D:` é HDD mecânico, e falta autorização para instalar/autenticar `gh` e configurar credenciais Git para a FAMO. |
| FAM-001A | Consolidação das decisões técnicas D01–D10 | Concluída (v0.1.1) | Criação de `docs/DECISIONS.md`, atualização coerente dos cinco documentos de referência para v0.1.1 e resolução das 4 inconsistências de FAM-000 (D04–D07). |
| FAM-010A | Inicialização do repositório Git local, governação e commit inicial (`FAM-010A-FINAL`) | Concluída (**PASS**) | Repositório Git local inicializado em `main` (sem remotos nem push); criados os 8 ficheiros de governação (`README.md`, `AGENTS.md`, `.gitignore`, `.gitattributes`, `.editorconfig`, `.env.example`, `SECURITY.md`, `CHANGELOG.md`); identidade Git local aprovada pelo PO (`Edgar Mata <zedgarmata@gmail.com>`) e primeiro commit local preparado/executado. **Pendentes:** `FAM-010B` (repositório remoto privado/GitHub), `FAM-011` e mitigação do espaço livre em `C:`. |
| FAM-011A | Fundação do backend FastAPI em container (`backend/`) | Concluída e integrada em `main` (`6c6905d`, **PASS**; `FAM-011` ainda incompleta) | Implementado backend FastAPI em Python 3.13 (`python:3.13-slim`), configuração tipada (`pydantic-settings`), logging JSON estruturado sem segredos, tratamento global de erros com `correlation_id`, endpoints `GET /`, `GET /health`, `GET /ready` (`database: not_configured`), política OpenAPI (`/docs`, `/openapi.json`), lockfiles reproduzíveis e `Dockerfile` multi-stage não-root (`famo`, UID `10001`). Validado com 13 testes `pytest` em container e pedidos HTTP reais em `127.0.0.1:8000`; integrado em `main` via fast-forward. |
| FAM-011B | Fundação do frontend React/TS/Vite em container (`frontend/`) | Concluída e integrada em `main` (`2e63588`, **PASS** — validação visual manual aprovada pelo PO; `FAM-011` ainda incompleta) | Implementado frontend React `19.3.1` + TypeScript `5.9.3` (strict) + Vite `8.4.1` sobre `node:24-alpine` (Node `v24.23.0`), com `package-lock.json` (`npm ci`), `Dockerfile` multi-stage não-root (`node`, UID `1000`), design tokens (`#0e2b22`, `#0e5a43`, `#eef1ee`), fontes locais IBM Plex Sans/Mono, temas claro/escuro persistidos, App Shell responsivo, cliente `fetch` same-origin (`/api/system`) e painel de estado real. Validação visual manual em browser concluída com 10/10 PASS pelo PO; integrada em `main` via fast-forward. |
| FAM-011C | Fundação de persistência PostgreSQL 16, SQLAlchemy 2.x e Alembic | Concluída e integrada em `main` (`5649924`, **PASS**; `FAM-011` pendente de `FAM-011E`) | Implementada camada síncrona `backend/app/db/` (`SQLAlchemy 2.1.10`, `psycopg 3.3.9`, `alembic 1.20.1`), convenções `DATA_MODEL.md`, script de role aplicacional não-superutilizador (`famo_app`), migração baseline `20261205_0001`, `/ready` real (`SELECT 1`, HTTP 200/503) com `/health` independente e atualização mínima do frontend (`12 passed` Vitest). Validado contra PostgreSQL `16.16` real (22/22 `pytest`, ciclo Alembic, cenários A/B/C e persistência); integrada em `main` via fast-forward. |
| FAM-011D | Integração local Docker Compose (`compose.yaml`, projeto `famo`) | Concluída e integrada em `main` (`f30699b`, **PASS** — validação manual 7/7 aprovada pelo PO) | Criado `compose.yaml` com serviços `db` (PostgreSQL `16.16`), `migrate` (Alembic one-shot com `famo_migrator`), `backend` (FastAPI + `--reload`, `famo_app` sem DDL, `DB_REQUIRED=true`, não-root `famo`) e `frontend` (Vite HMR em `127.0.0.1:5173`, não-root `node`); redes `famo_app_net` e `famo_db_net` (interna); volumes `famo_pgdata`, `famo_documents` e `famo_frontend_node_modules`. Validados cenários A–E, suites completas (`22 pytest`, `12 Vitest`) e validação manual no browser pelo PO (7/7 PASS); integrada em `main` via fast-forward. |
| FAM-011E | Aceitação da fundação tecnológica e baseline `v0.0.1` | Concluída e integrada em `main` (`6bfe3ab`, tag `v0.0.1`, **PASS** — encerra formalmente **`FAM-011`**; marco **`M1`** permanece em curso) | Integração fast-forward de `FAM-011D` em `main` (`f30699b`), verificação final da stack saudável (`db`, `migrate` `Exited (0)`, `backend`, `frontend`), endpoints HTTP reais e revisão Alembic `20261205_0001 (head)`, revalidação sequencial dos testes (`22 pytest` em PostgreSQL descartável, `pip check`, `typecheck`, `lint`, `12 Vitest`), consolidação documental (distinção explícita entre baseline técnica `v0.0.1`, alvo MVP `v0.1.0` e produto completo `V1`), registo estruturado de dívida técnica e criação da tag anotada local **`v0.0.1`**. |
| FAM-012 | Automação de CI local (`scripts/ci.sh`) e preparação GitHub Actions (`.github/workflows/ci.yml`) | Componente local integrada em `main` (`6f113ea`, **PASS**); componente remota **PENDING** de `FAM-010B` | Implementado `./scripts/ci.sh` (modos completo, `--backend`, `--frontend`, `--help`) com validação de repositório/segredos, `compose.yaml`, Backend CI em PostgreSQL 16 descartável (com bloqueio a skips inesperados em integração) e Frontend CI (`npm ls`, `typecheck`, `lint`, `Vitest`, build de produção em `tmpfs`), cache por hash de `Dockerfile`/lockfiles, limpeza segura por etiquetas `famo.ci.run_id` e validação de falha controlada. Preparado e validado estruturalmente `.github/workflows/ci.yml` (execução remota no GitHub pendente de `FAM-010B`). Integrada em `main` via fast-forward. |
| FAM-013A | Fundação backend de autenticação e sessões persistentes (`backend/app/modules/identity/`) | Concluída em branch `feat/fam-013a-authentication-backend` (**PASS**; `FAM-013` permanece em curso até `FAM-013B`) | Implementadas tabelas `user_account` e `auth_session` (migração Alembic `20261205_0002`), hashing `Argon2id` (`argon2-cffi==25.1.0`), política de palavras-passe (12–128 chars sem truncagem), sessões opacas revogáveis com digest SHA-256 e expiração absoluta/inatividade, cookies `HttpOnly`/`SameSite`/`Secure`, proteção CSRF (`Origin`/`Referer` + double-submit), `LoginRateLimiter` em memória sem bloqueio global de conta, endpoints `/api/v1/auth/{csrf,login,me,logout}`, dependência `get_current_user` e CLI `python -m app.cli create-user`. Validada por `./scripts/ci.sh` completo (`39 pytest` com `13` testes reais PostgreSQL + separação `famo_migrator`/`famo_app`, `12 Vitest`) e ensaios HTTP reais via proxy Vite. **Pendente para fechar `FAM-013`:** `FAM-013B` (frontend de login e sessão). |

### Registo de dívida técnica e manutenção (consolidado em `FAM-011E`)

> **Distinção de versões na fundação:** A tag Git local **`v0.0.1`** marca a baseline técnica da fundação da aplicação (`FAM-011` encerrada, sem funcionalidades de negócio). Os números `0.1.0` atualmente presentes em `backend/app/core/config.py`, `frontend/package.json` e nas tags das imagens Docker locais referem-se à **versão alvo do MVP (`v0.1.0`)**, enquanto **`V1` (`v1.0.0`)** corresponde ao produto completo. Não foi efetuada renomeação global de versões em código nesta consolidação.

| ID | Tema de dívida técnica / manutenção | Prioridade | Impacto potencial e momento de resolução |
|---|---|---|---|
| DT-01 | Espaço livre reduzido no disco anfitrião `C:` (~8,5 GB livres / 93% utilizado; `ext4.vhdx` do WSL reside em `C:`) | **Alta** | Risco de degradação ou bloqueio do Windows/WSL caso o disco virtual cresça. Requer limpeza de `C:` ou movimentação autorizada do WSL para `D:` (`FAM-000B`). |
| DT-02 | Desempenho de builds e arranque inicial no HDD mecânico `D:` (`docker_data.vhdx`; arranque a frio ~125 s e contenção de I/O em suites paralelas) | **Média** | Aumenta tempos de feedback em builds, arranques a frio e execução simultânea de testes containerizados. Mitigação atual: execução sequencial de suites e reutilização de imagens/volumes; otimização estrutural dependente de hardware/armazenamento. |
| DT-03 | Dois avisos de depreciação upstream nas dependências Python (`opentelemetry._logs` no FastAPI e `StarletteDeprecationWarning` relativa a `httpx`/`httpx2` em `TestClient`) | **Baixa** | Gera ruído nos logs de `pytest` e risco futuro em atualizações major de FastAPI/Starlette. Acompanhar nas revisões controladas dos lockfiles (`FAM-012`+). |
| DT-04 | Validação interativa de HMR em browser real ainda pendente (recarregamento live validado por HTTP em `FAM-011D` e UI validada 7/7 pelo PO, sem edição live observada no browser) | **Baixa** | Risco residual de latência ou falha de file-watching em WSL durante desenvolvimento intensivo de UI. Confirmar na primeira sessão de implementação frontend (`FAM-015`). |
| DT-05 | Gestão de segredos de produção (atualmente apenas `.env` local sintético) | **Crítica (pré-staging/prod)** | Bloqueia staging e produção (`FAM-017`, `FAM-052`, Gate `G05`). Exige cofre/gestão corporativa aprovada por TI (`FAM-005`). |
| DT-06 | TLS e reverse proxy de produção (atualmente apenas Vite local em `127.0.0.1:5173`) | **Crítica (pré-staging/prod)** | Bloqueia `FAM-017` e `M5` (`G05`/`G06`); serviço `proxy`/Nginx com HTTPS e cabeçalhos de segurança obrigatório fora de desenvolvimento local. |
| DT-07 | Backups automatizados e recuperação ensaiada (PostgreSQL + documentos, com RPO/RTO aprovados) | **Crítica (pré-staging/prod)** | Bloqueia `FAM-017`, `FAM-052` e Gate `G06`; risco de perda de dados sem rotina validada de backup e restauro isolado. |
| DT-08 | Autorizações empresariais de alojamento/infraestrutura e governação de utilização de IA (`FAM-005`, `AT-V01–V03`) | **Alta (bloqueia staging/dados reais)** | Impede aprovisionamento de staging/produção e utilização de amostras/dados reais da FAMO. |
| DT-09 | Repositório remoto privado pendente (`FAM-010B` / `FAM-005`; sem remoto configurado nem `gh` autenticado) | **Alta** | Impede cópia remota de código, revisão por Pull Request e execução de pipelines GitHub Actions remotos (`FAM-012`). |

### M0 — Descoberta dirigida e autorizações

| ID | Entrega | Dependências | Critério de conclusão |
|---|---|---|---|
| FAM-001 | Aprovar MVP, piloto, responsáveis e fonte de verdade | — | Zona/artigos elegíveis, responsáveis GT/produção/TI, processo paralelo e fronteiras aprovados |
| FAM-002 | Recolher LM e Excel otimizador de referência | — | Amostras autorizadas, unidades, códigos, veio, cabeçalhos, semântica LOJA, exemplos de erros e hierarquia documentados |
| FAM-003 | Validar regra de corte duplo e exceções | 002 | Decisões aprovadas pelo Product Owner e registadas em D14; validação operacional e ensaio no otimizador permanecem posteriores |
| FAM-004 | Levantamento dos polos, setores, percursos e terminais | — | Cadastro mínimo real; browser, toque, rede e resolução testados |
| FAM-005 | Autorizar repo, CI, host, acesso, TLS, backups | — | TI aprova propriedade, segurança, recursos e destino dos dados; plano de recuperação com RPO/RTO |
| FAM-006 | Aprovar matriz de acessos e regras de regularização | 001,004 | Identidade, revisão, desbloqueio, qualidade, correção e âmbito de acesso aceites |

Referências: FS V-01–05, V-07–08, V-12–14; AT-V01–09, AT-V11–13. A aprovação da infraestrutura não impede desenho e protótipos locais autorizados com dados fictícios, mas impede go-live sem autorização.

### M1 — Fundação mínima

| ID | Entrega | Dependências | Critério de conclusão |
|---|---|---|---|
| FAM-010 | Criar repositório privado e documentação | 005 | Propriedade FAMO, docs v0.1.1 + `DECISIONS.md`, README, regras de contribuição, exclusão de segredos/dados reais |
| FAM-011 | Bootstrap Compose, FastAPI, PostgreSQL, React *(concluída em `FAM-011A`–`FAM-011E`, baseline `v0.0.1`)* | 010 | Stack aprovada (D01/D02); Python e Node.js executados principalmente em containers com versões reproduzíveis (D08); arranque documentado, health checks e migração inicial |
| FAM-012 | CI de testes e builds *(CI local validado; ativação remota GitHub Actions pendente de `FAM-010B`)* | 011 | PR verifica lint, tipos, testes e build; imagens privadas quando autorizadas |
| FAM-013 | Login e gestão de sessões *(backend `FAM-013A` em branch; frontend `FAM-013B` pendente)* | 011,006 | Login/logout, password hash, sessão revogável, proteção CSRF e rate limit |
| FAM-014 | Autorização e auditoria base | 013 | Perfis e âmbito no servidor; testes de acesso indevido; eventos auditáveis |
| FAM-015 | Shell visual e modo terminal responsivo | 011,013,004 | Navegação, tema FAMO, botões táteis, estados de erro/carregamento, teste desktop/móvel |
| FAM-016 | Cadastro de polos, setores, postos e operações | 014,004 | P1 metais/P2 madeira, edição autorizada, terminal associado ao posto |
| FAM-017 | Staging e rotina inicial de backups | 005,012,013 | HTTPS e acesso autorizado; dados sintéticos; primeiro backup/restauro isolado |

Referências: FS-010–012/114/115; TA-01–03/11/13/15/16/18 (gates completos no M5). Não reutilizar contas, tokens, repositórios ou infraestrutura MyMachines.

### M2 — Engenharia e dados de projeto

| ID | Entrega | Dependências | Critério de conclusão |
|---|---|---|---|
| FAM-020 | Projetos, zonas e linhas de fornecimento | 014,015 | Árvore livre, sem ciclos; artigos na raiz ou qualquer nível; quantidades, prazo, instalação e modalidade |
| FAM-021 | Biblioteca híbrida e revisões | 014,020 | Artigos globais/específicos, identidade distinta da revisão; rascunho e revisão aprovada com conteúdo técnico imutável a partir da aprovação (D07) |
| FAM-022 | BOM multinível e cálculo de necessidades | 021 | Componentes partilhados, ciclos rejeitados, multiplicação e origem corretas |
| FAM-023 | Documentação técnica privada | 021,014 | Upload validado, ficheiros associados à revisão, downloads autorizados, histórico |
| FAM-024 | Importador Excel/LM com staging e pré-visualização | 002,022,023 | Mapeamento de um formato Excel/LM real aprovado no MVP (D03); erros explícitos; repetição sem duplicar; confirmação |
| FAM-025 | Validação técnica e pesquisa básica | 022,023,024 | Referências, descrição e revisão pesquisáveis; erros impedem aprovação/libertação; conteúdo técnico da revisão aprovado protegido contra edição (D07) |

Referências: FS-020/030–033; AC-01–03; DM-T01–03; TA-09/11. Importação inicial poderá aceitar LM exportada de CAD por Excel; isso não equivale a concluir os adaptadores SolidWorks e WoodTools confirmados no PRD.

### M3 — Preparação e lançamento de fabrico

| ID | Entrega | Dependências | Critério de conclusão |
|---|---|---|---|
| FAM-030 | Percursos técnicos e operacionais | 016,022 | Matriz editável, sequência, dependências e polo por operação; montagem flexível; sugestões simples |
| FAM-031 | Núcleo transacional de necessidades, saldos e reservas | 022,014 | Modelo de movimentos, idempotência e locks; sem dupla alocação nem saldos negativos |
| FAM-032 | Libertação projeto/zona/artigo e quantidades | 025,030,031,006 | Revisão/percurso fixados; libertação confirmada apenas quando necessidades e operações elegíveis estiverem criadas e disponíveis (D04); restante projeto continua em desenho |
| FAM-033 | Regra RF-CORTE-001 e exceções | 003,030,031 | Conforme D14: qualquer material elegível com `X` em L1 ou L2; largura final L; abaixo de 85 mm, `ceil(Q/2)` tiras de `máx(120, 2L+10)` mm e descarte do excedente ímpar; de 85 inclusive a menos de 120 mm, uma tira de 120 mm por peça com `desfiar a L`; a partir de 120 mm, corte normal; sinalizar largura final ausente, zero ou inválida. Desligar caso a caso com autorização de Superadmin, Admin, Gabinete Técnico ou Responsável de Produção; preservar origem e rastreabilidade |
| FAM-034 | Lote de produção e histórico | 032,033 | Seleção de necessidades elegíveis; reserva atómica; reexportação não lança novamente |
| FAM-035 | Exportador XLSX FAMO | 002,034 | Folha e colunas A–L conforme contrato; códigos/unidades/medidas aprovados; golden tests e pré-visualização |
| FAM-036 | Ensaio no otimizador real | 035,003 | Importação autorizada e reconciliação de cada linha/quantidade; evidência de aceitação pela produção |

Referências: FS-040–043; AC-04–07; DM-T04–07; TA-04/09/10. O cabeçalho provisório é REFERENCIA, MATERIAL, acabamento, esp, larg, comp, LOJA, OBSERVAÇÕES, DESCRIÇÃO, Prox. Operação, Quantidade, ARTIGO. A regra antiga de 100 mm +26 mm não será reutilizada. A exportação nunca significa corte concluído. A confirmação de lançamento é distinta da geração/download do ficheiro.

### M4 — Operação na fábrica

| ID | Entrega | Dependências | Critério de conclusão |
|---|---|---|---|
| FAM-040 | Fila de trabalho do setor | 032,015,031 | Trabalho libertado, elegível e não bloqueado; desenhos da revisão correta; estado de dependências |
| FAM-041 | Picagens individuais e por quantidade | 040,031 | Operador, data, polo, operação, OK/NOK; idempotência, limite de quantidade, estados de erro |
| FAM-042 | Picagem em grupo e correção autorizada | 041 | Confirmar cada linha e quantidade; resultado explícito por linha; correção sem apagar original |
| FAM-043 | Ocorrências e bloqueio seletivo | 040,041,006 | Operador bloqueia componente afetado; restantes independentes continuam; dependentes aguardam |
| FAM-044 | Tarefas atribuídas e notificações mínimas | 043 | Responsável individual, descrição, prazo/prioridade, estados incluindo «A validar» com transições e permissões (D06), comentários e ligação à ocorrência |
| FAM-045 | Recuperação, aceitação e refabrico | 043,044,031 | Decisão autorizada; necessidade de refabrico ligada à original; novo lote sem aumentar encomenda |
| FAM-046 | Alterações técnicas em curso | 045,025,032 | Nova revisão e avaliação do impacto; histórico anterior intacto; desbloqueio autorizado |
| FAM-047 | Dashboard mínimo e pesquisa | 041,044 | Projetos, quantidades, libertação, trabalho pendente, bloqueios e tarefas; filtros; sem métricas fictícias |
| FAM-048 | Testes de concorrência e E2E MVP | 036,042,046,047 | Fluxo completo com duas sessões; perda de resposta e repetição; nenhuma duplicação |

Referências: FS-050–052/060–064/110–115; AC-08–12/21–23; DM-T08–11/21–22; TA-05/06/09/13. Para componentes comprados/subcontratados, confirmar disponibilidade manualmente só com evidência autorizada; sem integração NAV. Não simular saldos entre polos. A regra do desfiamento distingue tiras e peças resultantes. Corrigir um movimento já consumido exige regularização explícita; não aceitar saldo negativo.

### M5 — Primeiro lançamento operacional

| ID | Entrega | Dependências | Critério de conclusão |
|---|---|---|---|
| FAM-050 | Importação piloto e reconciliação | 024,001 | Cópia autorizada; dry-run, contagens, revisões, documentos e quantidades confirmados |
| FAM-051 | Testes no chão de fábrica | 048,004,017 | Login, desenhos, toque, picagens e ocorrências em Ubuntu real e telemóvel autorizado |
| FAM-052 | Segurança, recuperação e operação | 017,048,005 | Permissões negativas, TLS, backups coerentes, restore isolado, monitorização e rollback ensaiados |
| FAM-053 | Formação e procedimento de contingência | 050,051,052 | Instruções breves GT/operador, responsáveis, fonte de verdade e procedimento de falha aprovados |
| FAM-054 | Aceitação e publicação v0.1.0 | 036,050–053 | Todos os gates P0 cumpridos, aprovação formal, tag e imagens por digest; deployment controlado |
| FAM-055 | Acompanhamento e correções do piloto | 054 | Registo de problemas e métricas, correções com regressão, decisão de alargar ou suspender |

Referências: AC-24; TA-01–13/15–18 conforme funcionalidades entregues; PRD §9–10; arquitetura §20. TA-14 e funcionalidades não presentes no MVP devem ficar explicitamente não aplicáveis à entrega, e não marcadas como aprovadas. FAM-055 é acompanhamento posterior ao lançamento, não bloqueador da publicação inicial.

## 5. Planeamento para acelerar sem comprometer segurança

Não há ainda estimativa validada de disponibilidade da equipa, quantidade de dados, complexidade dos formatos ou infraestrutura. Não fixar uma data de lançamento como compromisso. Em vez disso, trabalhar por sessões curtas com entregas demonstráveis, manter no máximo uma tarefa principal de implementação em curso por responsável e reestimar após M1 e M3. Um agente de desenvolvimento assistido por IA (conforme **D10**, mantendo processos e documentação independentes do fornecedor; ver `docs/DECISIONS.md`) pode reduzir esforço de programação, mas não substitui decisões de negócio, testes no otimizador, autorização de TI nem aceitação na fábrica.

Sequência de trabalho proposta:

| Ordem | Objetivo | Demonstração/decisão |
|---|---|---|
| A | M0 em paralelo com fundação autorizada | Aprovar recorte piloto e obter amostras antes de construir adaptadores |
| B | M1 + primeiro caminho de M2 | Login → projeto → artigo simples → revisão |
| C | Terminar M2 e núcleo M3 | BOM multinível → LM → necessidade calculada e revisionada |
| D | Fechar M3 | Excel real aceite pelo otimizador; decisão de continuidade |
| E | M4 em fatias verticais | Picagem válida, bloqueio seletivo, tarefa e refabrico |
| F | M5 | Piloto pequeno com transição, formação, restauro e aceitação |

Priorizar a amostra de LM e o contrato do Excel da seccionadora na primeira janela de trabalho com GT/produção. O exportador pode ser ensaiado de forma isolada com dados sintéticos antes de estar ligado aos ecrãs. Não adiar autorização TI para o final. Preparar documentação e testes à medida que a funcionalidade nasce. Reutilizar o comportamento visual e os conceitos úteis do HTML, sem copiar dependências do ambiente Claude nem perpetuar o erro de expedição automática.

Para obter uma primeira demonstração interna rapidamente, é possível usar dados sintéticos, um projeto, uma zona, uma revisão, uma operação e uma picagem. Essa demonstração não é o MVP operacional nem autoriza uso de dados reais. Expandir para a BOM multinível, revisão imutável, dois polos configuráveis e as validações P0 antes da publicação. Evitar transformar o protótipo descartável numa base sem integridade.

## 6. Plano do piloto e lançamento

Lacoste é candidato, não piloto formalmente aprovado. Escolher uma zona ou pequeno conjunto de artigos com trabalho futuro, representativo da importação LM, corte, orlagem/CNC e ocorrências, e cujo acompanhamento não dependa de movimentações entre polos ainda não implementadas. Pode incluir metal e madeira como trabalhos independentes, mas não assumir disponibilidade de conjuntos transferidos. Caso não haja recorte adequado, escolher outro projeto autorizado ou antecipar M6.

1. Definir o responsável funcional (GT), responsável da produção, apoio TI e operadores participantes; validar papéis e substitutos.
2. Inventariar dados e documentos autorizados; trabalhar sobre cópia. Usar mapa de identificadores, preservar origem e gerar relatório de discrepâncias. Confirmar hashes quando disponíveis; nome/tamanho não provam igualdade de conteúdo.
3. Importar inicialmente para staging. Reconciliar projeto, zonas, linhas, BOM, revisões, documentos e necessidades. Não converter estados antigos de fabrico concluído em expedição confirmada.
4. Executar cenário completo e testes de exceção com amostras autorizadas. Confirmar ficheiro Excel no otimizador e utilização em terminal real. Não executar corte físico de teste sem autorização da produção.
5. Acordar fonte de verdade por área e janela de transição. Durante MVP, logística/expedição mantêm o processo existente. Para o fabrico piloto, definir se nova aplicação é fonte de verdade ou registo em sombra, e como reconciliar sem duplicar lançamentos.
6. Formar grupo restrito; disponibilizar instruções para login, consulta, picagem, bloqueio, ocorrência, correção, saída segura e reporte de erro.
7. Ensaiar restauro e rollback em ambiente isolado. Em caso de indisponibilidade, aplicar procedimento existente acordado; reconciliar eventos posteriores, sem perder histórico ou fazer rollback destrutivo da base.
8. Só após aprovação, publicar versão, iniciar piloto, registar métricas e corrigir problemas. Alargar a novos utilizadores/projetos apenas após revisão do piloto.

### 6.1 Gate obrigatório de go-live

| Gate | Evidência necessária | Responsável proposto |
|---|---|---|
| G01 Âmbito e autorização | FAM-001/005/006 aprovadas; fronteiras e fonte de verdade | Gestão/GT/TI |
| G02 Engenharia | AC-01–04, revisão e documentos corretos, importação reconciliada | GT |
| G03 Corte | AC-05–07 e TA-10; Excel e RF-CORTE-001 aceites pela produção | Produção/GT |
| G04 Operação | AC-08–12, 21–23; terminais reais, quantidades e bloqueios corretos | Produção/GT |
| G05 Segurança | TA-02/03/11/17; acessos mínimos, sem dados fora do âmbito | TI |
| G06 Operação técnica | TA-01/12/15/16/18; backup/restauro, deployment e rollback testados | TI/desenvolvimento |
| G07 Migração | Dados piloto e estado inicial aprovados; nenhuma expedição inferida | GT/produção |
| G08 Suporte | Manual curto, formação, contingência, proprietário de incidentes | GT/produção/TI |

Go/no-go: não lançar com falhas críticas de segurança, perda/duplicação de quantidades, mistura de revisões, exportação incorreta, bloqueio ignorado ou impossibilidade de recuperação. Uma funcionalidade omitida do MVP deve ficar desativada ou explicitamente indisponível, nunca simular resultados. Problemas menores de interface podem ser aceites com registo, responsável e prazo acordados. Os gates são critérios a verificar; nenhum teste foi executado no âmbito deste documento.

## 7. Incrementos posteriores — completar a V1

| ID | Marco | Entrega | Dependência | Critério de aceitação |
|---|---|---|---|---|
| FAM-060 | M6 | Necessidades automáticas de transferência e escolha de polo operacional | M5 | P1↔P2 sem alterar revisão técnica; origem/destino explícitos |
| FAM-061 | M6 | Preparar, reservar, enviar e documentar transferência | 060 | Quantidades reservadas não duplicadas; saída física distinta de preparação |
| FAM-062 | M6 | Receção total/parcial e divergências | 061 | Receber 38/40 e depois 2; dano/perda por ocorrência; saldo em trânsito correto |
| FAM-063 | M6 | Disponibilidade, reservas e consumo para montagem | 062 | BOM e local corretos, componentes partilhados não consumidos duas vezes |
| FAM-064 | M6 | Quatro modalidades de fornecimento completas | 063 | Montado, parcial, desmontado e individual; apenas operações aplicáveis bloqueiam conclusão |
| FAM-065 | M6 | Aceitação logística/montagem | 060–064 | AC-13–17; DM-T12–16; TA-07/08 |
| FAM-070 | M7 | Volumes e conteúdo | 064 | Artigo em vários volumes, vários artigos no volume; identidade única e conteúdo sem dupla contagem |
| FAM-071 | M7 | Paletes, peso/dimensões, etiquetas e packing lists | 070 | Agrupamento preserva volume individual; PDF/XLSX reconciliados; dados opcionais identificados |
| FAM-072 | M7 | Carregamento e expedição | 070,071 | Confirmação integral/parcial, reserva única, saída física explícita |
| FAM-073 | M7 | Aceitação de expedição | 070–072 | AC-18/19; DM-T17–19; TA-14 parte expedição |
| FAM-080 | M8 | Instalação opcional e acompanhamento móvel | 072 | Quantidades instaladas, desenhos, tarefas e ocorrências de transporte/cliente |
| FAM-081 | M8 | Encerramento autorizado | 080 | Projeto com/sem instalação; condições verificadas; sem conclusão automática indevida |
| FAM-082 | M8 | Fichas e etiquetas QR, leitura pela câmara | M4, validação física | Código real resolve entidade autorizada, HTTPS, identificação após desfiamento, fallback manual |
| FAM-083 | M8 | Adaptador SolidWorks | M2, amostras/autorização | Hierarquia, identidade, revisão e unidades reconciliadas sem duplicar |
| FAM-084 | M8 | Adaptador WoodTools | M2, amostras/autorização | Mapeamento de LM e documentos aprovado; importação repetível |
| FAM-085 | M8 | Dashboard, Gantt, pesquisa global e alertas completos | M6–M8 | Denominadores explícitos, permissões respeitadas; prazos e bloqueios acionáveis |
| FAM-086 | M8 | Anexos/fotografias e administração avançada | M4 | Upload autorizado, retenção, configuração auditada; sem exposição de ficheiros |
| FAM-090 | M9 | Regressão integral e migração ampliada | M6–M8 | AC-01–24, DM-T01–22, TA-01–18 verificados conforme âmbito aprovado; aceitação V1 |

A ordem de M8 não é rígida para funcionalidades independentes: QR e adaptadores CAD podem ser antecipados se houver amostras e benefício comprovado, sem deslocar o caminho crítico. A impressão automática nos polos depende de validação do mecanismo atual. PWA e kiosk são propostas opcionais; avaliar após testes nos terminais. As propostas de paletes, packing lists, etiquetas, indicadores e permissões mantêm o estado de aprovação dos documentos anteriores.

## 8. Backlog além da V1

| ID | Tema | Condição de reavaliação |
|---|---|---|
| FAM-B01 | Integração NAV/Business Central | Contratos de dados, autorização TI e fonte de verdade definidos |
| FAM-B02 | Planeamento avançado de capacidade (APS) | Tempos e capacidades reais recolhidos e fiáveis |
| FAM-B03 | Offline e sincronização | Necessidade demonstrada e estratégia de conflitos aprovada |
| FAM-B04 | QMS avançado, 8D/CAPA, custos de qualidade | Ocorrências simples estabilizadas e requisitos de qualidade aprovados |
| FAM-B05 | Custos industriais | Fontes de custo autorizadas, regras contabilísticas e ERP definidos |
| FAM-B06 | Teams/email, integração direta de máquinas e impressão automática | Autorização, APIs e segurança validadas |
| FAM-B07 | Otimização avançada de produção | Dados de rendimento e benefício medido, sem substituir software atual por defeito |

## 9. Método de trabalho com agentes de IA e GitHub

Usar repositório privado sob controlo aprovado pela FAMO; não usar conta, servidor ou segredos de projetos pessoais. Manter a documentação e as regras de execução independentes do fornecedor de IA (**D10**; o agente atualmente adotado é registado em `docs/DECISIONS.md`). Guardar os documentos de referência e `DECISIONS.md` em `docs/` e criar ADRs autónomos à medida que forem aceites. Criar uma issue por tarefa FAM, ou subtarefa quando o âmbito exceder uma alteração revisável. Manter a relação entre issue, branch, PR, testes e release. Não é necessário criar todas as issues antes de começar M0/M1.

Formato de issue proposto:

```text
ID: FAM-xxx — título
Objetivo e resultado observável:
Referências: PRD / FS / DM / TA / ADR
Dependências:
Dentro do âmbito:
Fora do âmbito:
Critérios de aceitação:
Testes obrigatórios:
Migração, segurança e impacto operacional:
Evidência de conclusão:
```

Exemplo de instrução para o agente de desenvolvimento, após autorização e preparação do repositório:

```text
Implementar exclusivamente FAM-011. Ler os documentos em docs/ (incluindo
DECISIONS.md), confirmar dependências e listar alterações previstas. Usar a
stack e decisões aprovadas (D01, D02, D08). Não introduzir módulos de negócio
nem dados reais. Criar bootstrap reproduzível e health checks, executar testes
e documentar comandos. Reportar ficheiros alterados, resultados, riscos e
decisões em falta. Não publicar em produção nem avançar para FAM-012 sem revisão.
```

### 9.1 Definition of Ready

Tarefa com objetivo e fronteiras claros, dependências cumpridas, exemplos/fixtures disponíveis, critérios de aceitação observáveis, decisões técnicas necessárias aprovadas e nenhuma dependência de dados não autorizados. Se existir dúvida funcional relevante, esclarecer antes de implementar. Não inventar mapeamentos do otimizador, parâmetros de corte ou regras de permissões.

### 9.2 Definition of Done

Implementação revista; testes unitários/integração/contrato/E2E adequados executados; casos negativos e concorrência quando aplicável; migração e recuperação documentadas; CI verde; sem segredos/dados reais no Git; interface responsiva quando aplicável; referências e documentação atualizadas; evidência de aceitação anexada. Alteração aprovada e integrada na branch principal protegida. Deployment é uma atividade separada e autorizada. Uma tarefa que apenas compila não está concluída se o critério operacional não estiver demonstrado.

### 9.3 Fluxo de versões

Branches curtas e PRs pequenos, revisão antes de merge, main sempre testável. Build com dependências fixadas, imagens privadas identificadas por digest e promoção controlada de staging para produção. Tag de release só após gate. Corrigir regressões em versões patch (0.1.1 etc.). Migrações compatíveis e backups antes de mudança; rollback da imagem não equivale a rollback dos dados. Nenhuma publicação automática em produção apenas por merge.

## 10. Métricas do piloto e critério de expansão

Não existem valores medidos para estabelecer metas quantitativas. Recolher uma linha de base do processo atual e comparar tarefas equivalentes durante o piloto, sem inventar percentagens de ganho.

| Indicador | Medição proposta |
|---|---|
| Tempo de preparação | Minutos desde LM disponível até lista Excel validada |
| Trabalho manual | Número de correções e reintroduções manuais por lote |
| Qualidade da exportação | Linhas/quantidades/dimensões divergentes e rejeições do otimizador |
| Integridade de produção | Diferenças entre picagens e contagem física; duplicações ou saldos inválidos |
| Resolução de ocorrências | Tempo entre registo, atribuição e resolução; bloqueios em aberto |
| Usabilidade | Tempo para localizar desenho e registar picagem; feedback dos operadores |
| Operação | Falhas, latência observada, incidentes, recuperação e esforço de suporte |

Antes de expansão, responsáveis devem confirmar que o fluxo funciona sem dependência de correções diretas à base, dados reconciliados, incidentes críticos resolvidos e suporte disponível. Qualquer divergência exige diagnóstico, não ocultação por ajustes de indicadores.

## 11. Rastreabilidade e cobertura de testes

| Marco | FS | AC | DM-T | TA |
|---|---|---|---|---|
| M1 | 010–012,114–115 | 08,21 (parcial) | 22 | 01–03,11,15–18 (base) |
| M2 | 020,030–033 | 01–03,12 (base) | 01–03 | 09,11 |
| M3 | 040–043 | 04–07 | 04–07 | 04,09,10 |
| M4 | 050–052,060–064,110–115 | 08–12,21–23 | 08–11,21–22 | 05,06,09,13 |
| M5 | Requisitos P0 | 24 e regressão P0 | Regressão P0 | Gates aplicáveis P0 |
| M6 | 070–072,080–081 | 13–17 | 12–16 | 07,08 |
| M7 | 090–092 | 18–19 | 17–19 | 08,14 |
| M8 | 033,052,100–101,110–115 | 03,20–22 e regressão | 20,22 | 13,14,17 |
| M9 | Todos aprovados | 01–24 | 01–22 | 01–18 |

Os IDs são os dos documentos anteriores; cada tarefa deverá citar os cenários concretos aplicáveis. A cobertura parcial significa que só parte do cenário pode ser testada nessa etapa. Não marcar o cenário completo como aprovado antes de todas as dependências. Testar integrações e concorrência em PostgreSQL real, não exclusivamente mocks.

## 12. Decisões necessárias para iniciar

| ID | Decisão | Estado |
|---|---|---|
| RD-001 | MVP v0.1.0 limitado ao fluxo projeto → engenharia → corte → picagem → ocorrência | **Aprovada (D09)** |
| RD-002 | Lacoste ou outro recorte operacional como piloto | Para aprovação |
| RD-003 | Um formato Excel/LM validado inicialmente; adaptadores CAD posteriores, sem eliminar requisito V1 | **Aprovada (D03)** |
| RD-004 | Logística, volumes, expedição e instalação em incrementos após MVP | **Aprovada (D09)** |
| RD-005 | Fichas/QR/câmara não bloqueiam MVP manual | Para aprovação |
| RD-006 | Monólito modular com Docker Compose, stack base e ambiente local containerizado | **Parcialmente aprovada (D01, D02, D08); validação TI pendente** |
| RD-007 | Gates obrigatórios de lançamento e expansão | Para aprovação |
| RD-008 | Revisão de estimativas após M1 e M3; nenhuma data prometida nesta fase | Proposta |

As dez decisões formalmente aprovadas pelo Product Owner (**D01–D10**) encontram-se consolidadas em `docs/DECISIONS.md`. Validações prioritárias ainda em aberto: autorização e host FAMO; amostra LM e XLSX; regra de melaminas (largura de referência/orla de topo/excedente); terminais; matriz de acessos e regularizações; piloto e saldos iniciais. As validações restantes dos documentos de referência mantêm-se abertas. Não assumir que os dados da exportação Lacoste estão integralmente corretos, que a integração SolidWorks/WoodTools está resolvida ou que o otimizador aceita o ficheiro sem ensaio.

## 13. Primeira ação concreta

Com `RD-001`, `RD-003`, `RD-004` e a arquitetura/stack base de `RD-006` já aprovadas (**D01–D03, D08, D09**), antes da programação é necessário concluir as aprovações ainda pendentes (`RD-002`, `RD-005`, `RD-007`, validação TI de `RD-006`), iniciar `FAM-001` a `FAM-006` e resolver as ressalvas locais de armazenamento (`C:`) e preparação GitHub identificadas em `FAM-000B`. Em paralelo, com autorização, preparar os documentos no repositório privado e arrancar `FAM-010`/`FAM-011`. O primeiro objetivo demonstrável é ter login, projeto e artigo simples no ambiente de desenvolvimento, seguindo-se rapidamente a primeira importação LM e o ensaio de exportação. Não abrir os módulos de volumes, instalação ou integrações avançadas antes de fechar o fluxo P0.

## 14. Revisões

| Versão | Data | Alteração |
|---|---|---|
| 0.1.0 | 2026-12-05 | Roadmap inicial, definição de MVP operacional e separação da V1 em incrementos |
| 0.1.1 | 2026-12-05 | Consolidação das decisões aprovadas D01–D10 (`docs/DECISIONS.md`), atualização do estado de RD-001/003/004/006, registo das tarefas FAM-000, FAM-000A e FAM-000B com ressalvas, alinhamento de FAM-010/011/021/024/025/032/044 e remoção de acoplamento ao fornecedor de IA (D10) |

Este documento reflete as decisões formalmente aprovadas em `docs/DECISIONS.md` (D01–D10), mantendo as restantes propostas de execução pendentes de aprovação; não constitui confirmação de recursos, datas, testes ou infraestrutura. O repositório Git local encontra-se inicializado em `FAM-010A` (sem repositório remoto, issue, código da aplicação ou deployment criado nesta etapa). O âmbito funcional completo dos documentos anteriores permanece como referência; o piloto industrial e as autorizações de infraestrutura necessitam de aprovação explícita.
