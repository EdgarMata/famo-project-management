# FAMO — Gestão de Projetos
## Registo Central de Decisões (Decisions Log)

| Campo | Valor |
|---|---|
| Versão | 0.1.4 |
| Estado | Ativo — decisões D01–D14 formalmente aprovadas |
| Data | 2026-12-22 |
| Classificação | Interno — confidencial |
| Destino | `docs/DECISIONS.md` |
| Referências | `PRD.md`, `FUNCTIONAL_SPEC.md`, `DATA_MODEL.md`, `TECHNICAL_ARCHITECTURE.md`, `ROADMAP.md` (v0.1.1) |

## 1. Finalidade e governação

Este documento constitui o registo central das decisões técnicas, funcionais e de entrega formalmente aprovadas pelo Product Owner para o projeto **FAMO — Gestão de Projetos**, bem como o registo dos diagnósticos técnicos prévios de ambiente.

Regras de governação:

- Apenas as decisões explicitamente registadas com estado **Aprovada** vinculam a documentação e a futura implementação.
- A aprovação de D01–D10 **não** implica a aprovação automática de outras propostas ou validações pendentes nos documentos de referência (como piloto industrial, compatibilidade real com o otimizador da seccionadora, matriz final de permissões, alojamento/infraestrutura TI ou autorizações de repositório/CI).
- Nenhuma funcionalidade do âmbito completo do produto (V1) é eliminada pela delimitação do MVP v0.1.0; funcionalidades fora do MVP permanecem planeadas para os incrementos posteriores da V1.
- Alterações futuras a decisões aprovadas exigem novo registo explícito e atualização coerente dos documentos afetados.

## 2. Resumo das decisões aprovadas

| ID | Título | Estado | Data de aprovação | Documentos afetados |
|---|---|---|---|---|
| D01 | Stack tecnológica base | Aprovada | 2026-12-05 | `PRD.md`, `DATA_MODEL.md`, `TECHNICAL_ARCHITECTURE.md`, `ROADMAP.md` |
| D02 | Arquitetura em monólito modular com Docker Compose | Aprovada | 2026-12-05 | `PRD.md`, `TECHNICAL_ARCHITECTURE.md`, `ROADMAP.md` |
| D03 | Importação inicial restrita a um formato Excel/LM validado no MVP | Aprovada | 2026-12-05 | `PRD.md`, `FUNCTIONAL_SPEC.md`, `DATA_MODEL.md`, `TECHNICAL_ARCHITECTURE.md`, `ROADMAP.md` |
| D04 | Critério de confirmação da libertação para fabrico | Aprovada | 2026-12-05 | `PRD.md`, `FUNCTIONAL_SPEC.md`, `DATA_MODEL.md`, `TECHNICAL_ARCHITECTURE.md` |
| D05 | Operações parcialmente concluídas como condição derivada | Aprovada | 2026-12-05 | `FUNCTIONAL_SPEC.md`, `DATA_MODEL.md` |
| D06 | Inclusão explícita do estado «A validar» em tarefas | Aprovada | 2026-12-05 | `FUNCTIONAL_SPEC.md`, `DATA_MODEL.md`, `TECHNICAL_ARCHITECTURE.md`, `ROADMAP.md` |
| D07 | Imutabilidade do conteúdo técnico das revisões a partir da aprovação | Aprovada | 2026-12-05 | `PRD.md`, `FUNCTIONAL_SPEC.md`, `DATA_MODEL.md`, `TECHNICAL_ARCHITECTURE.md`, `ROADMAP.md` |
| D08 | Ambiente local containerizado para Python e Node.js | Aprovada | 2026-12-05 | `TECHNICAL_ARCHITECTURE.md`, `ROADMAP.md` |
| D09 | Primeiro lançamento em MVP v0.1.0 sem aguardar logística/expedição/instalação completas | Aprovada | 2026-12-05 | `PRD.md`, `FUNCTIONAL_SPEC.md`, `ROADMAP.md` |
| D10 | Agente de desenvolvimento Gemini / Antigravity com documentação agnóstica de fornecedor | Aprovada | 2026-12-05 | `TECHNICAL_ARCHITECTURE.md`, `ROADMAP.md` |
| D11 | Preparação da instalação privada da base funcional transitória | Aprovada | 2026-12-11 | `README_PRODUCTION.md`, `README_LOCAL.md` |
| D12 | Exceção de infraestrutura para a instalação FAMO no VPS partilhado | Aprovada | 2026-12-11 | `AGENTS.md`, `README_PRODUCTION.md` |
| D13 | Matriz operacional de nove perfis sem âmbito por projeto nas atribuições | Aprovada para integração | 2026-12-21 | `FUNCTIONAL_SPEC.md`, FAM-006/FAM-014 |
| D14 | Regra de corte de peças estreitas | Aprovada | 2026-12-22 | `FUNCTIONAL_SPEC.md`, `ROADMAP.md`, `FAM-003-VALIDACAO-REGRA-DE-CORTE.md` |

## 3. Registo detalhado das decisões

### D01 — Stack tecnológica base

- **Identificador:** D01
- **Título:** Stack tecnológica base (React, TypeScript, Vite, FastAPI e PostgreSQL)
- **Estado:** Aprovada
- **Data de aprovação:** 2026-12-05
- **Contexto:** A arquitetura técnica v0.1.0 apresentava a stack React/TypeScript/Vite + Python/FastAPI + PostgreSQL como proposta (P), deixando em aberto alternativas como Django e mantendo a escolha pendente de validação formal antes da fundação.
- **Decisão:** Adotar formalmente **React, TypeScript e Vite** no frontend, **FastAPI (Python)** no backend e **PostgreSQL** como base de dados relacional.
- **Fundamentação:** Garante tipagem forte de ponta a ponta (OpenAPI + TypeScript), adequação a interfaces técnicas complexas e modo terminal tátil, integração natural com processamento Python (Excel/LM, PDFs, regras de engenharia) e garantias transacionais rigorosas (constraints, locking explícito e `NUMERIC` exato) no PostgreSQL.
- **Consequências técnicas e funcionais:**
  - Elimina a ambiguidade da stack base para o arranque da fase de fundação (`M1`).
  - O modelo lógico (`DATA_MODEL.md`) será concretizado em PostgreSQL com precisão numérica fixa e transações ACID.
  - Bibliotecas auxiliares (ex.: PDF, QR, ORM/driver) e autorizações de infraestrutura/alojamento TI mantêm-se sujeitas às validações específicas já registadas.
- **Documentos afetados:** `docs/PRD.md`, `docs/DATA_MODEL.md`, `docs/TECHNICAL_ARCHITECTURE.md`, `docs/ROADMAP.md`

---

### D02 — Arquitetura em monólito modular com Docker Compose

- **Identificador:** D02
- **Título:** Arquitetura em monólito modular com Docker Compose
- **Estado:** Aprovada
- **Data de aprovação:** 2026-12-05
- **Contexto:** Era necessário formalizar o estilo arquitetural e a unidade base de empacotamento/execução antes de iniciar a fundação técnica, evitando complexidade prematura (microserviços, Kubernetes ou brokers distribuídos).
- **Decisão:** Adotar uma arquitetura de **monólito modular** com módulos de domínio explícitos, uma única base de dados PostgreSQL e orquestração via **Docker Compose**.
- **Fundamentação:** Simplifica transações atómicas entre domínios (libertação, necessidades, saldos, picagens e bloqueios), reduz o esforço de operação, backup e diagnóstico numa equipa reduzida e proporciona implantação previsível e replicável.
- **Consequências técnicas e funcionais:**
  - Comunicação interna entre módulos de domínio ocorre em processo, partilhando a transação de base de dados quando necessário.
  - O empacotamento por serviços (`proxy`, `web`, `api`, `worker`, `db`, `migrate`) segue o modelo Docker Compose.
  - A aprovação de D02 incide sobre a arquitetura e o modelo de composição; a escolha e autorização do servidor/VM de staging e produção, rede, TLS e backups continuam pendentes de aprovação de TI (`FAM-005`, `AT-V01–V03`).
- **Documentos afetados:** `docs/PRD.md`, `docs/TECHNICAL_ARCHITECTURE.md`, `docs/ROADMAP.md`

---

### D03 — Importação inicial restrita a um formato Excel/LM validado no MVP

- **Identificador:** D03
- **Título:** Um formato Excel/LM validado no MVP; SolidWorks e WoodTools no roadmap posterior
- **Estado:** Aprovada
- **Data de aprovação:** 2026-12-05
- **Contexto:** O PRD confirma três fontes de importação (`ENG-03`: Excel/LM, SolidWorks e WoodTools), mas construir os três adaptadores antes do primeiro lançamento atrasaria o fluxo vertical inicial sem amostras validadas de todas as origens.
- **Decisão:** No **MVP v0.1.0**, suportar **um formato Excel/LM validado** (além da edição manual). Os adaptadores dedicados de **SolidWorks** e **WoodTools** permanecem confirmados no âmbito completo da V1, sendo entregues no roadmap posterior (`M8` / `FAM-083`, `FAM-084`, ou antecipados mediante amostras validadas).
- **Fundamentação:** Permite desbloquear rapidamente a passagem da lista de materiais real para o corte e picagens na fábrica, preservando um modelo intermédio normalizado e extensível para os adaptadores CAD futuros.
- **Consequências técnicas e funcionais:**
  - `FAM-024` (M2) foca-se exclusivamente num contrato Excel/LM validado a partir de amostras reais autorizadas (`FAM-002`).
  - O modelo de dados (`import_profile`) e a arquitetura de adaptadores continuam preparados para `excel_lm`, `solidworks` e `woodtools`.
  - A recolha e validação de amostras reais (`V-01`, `DM-V01`, `AT-V07`) continuam pendentes; não se assume compatibilidade prévia dos ficheiros.
- **Documentos afetados:** `docs/PRD.md`, `docs/FUNCTIONAL_SPEC.md`, `docs/DATA_MODEL.md`, `docs/TECHNICAL_ARCHITECTURE.md`, `docs/ROADMAP.md`

---

### D04 — Critério de confirmação da libertação para fabrico

- **Identificador:** D04
- **Título:** Confirmação da libertação para fabrico condicionada à criação e disponibilização efetiva das necessidades e operações elegíveis
- **Estado:** Aprovada
- **Data de aprovação:** 2026-12-05
- **Contexto:** Na revisão FAM-000 foi detetada uma inconsistência entre `FUNCTIONAL_SPEC.md` (FS-041, que enfatizava disponibilidade imediata após confirmação) e `TECHNICAL_ARCHITECTURE.md` (§7/§8, que admitia execução por job durável assíncrono com resposta `202`), gerando ambiguidade sobre o momento em que uma libertação se considera efetivamente confirmada.
- **Decisão:** A libertação para fabrico **só é considerada confirmada** quando todas as necessidades (`requirement`) e operações elegíveis (`work_operation`) correspondentes ao âmbito selecionado estiverem efetivamente criadas e disponíveis para produção.
- **Fundamentação:** Impede estados intermédios enganadores em que o utilizador vê uma libertação como confirmada enquanto a fábrica ainda não tem necessidades ou operações disponíveis, mantendo simultaneamente a ausência de aprovação intermédia obrigatória (`PROD-02`).
- **Consequências técnicas e funcionais:**
  - Em execução síncrona atómica, a libertação passa a `released` no commit da transação que cria e disponibiliza necessidades e operações elegíveis.
  - Caso seja necessário processamento durável/assíncrono para âmbitos extensos, a libertação permanece em estado não confirmado (ex.: `draft` / em processamento via job `202`) até à conclusão integral e validação da criação; apenas após disponibilização completa transita para `released`.
  - Falhas durante a explosão da BOM ou geração de operações não deixam trabalho parcialmente libertado nem confirmam a libertação.
- **Documentos afetados:** `docs/PRD.md`, `docs/FUNCTIONAL_SPEC.md`, `docs/DATA_MODEL.md`, `docs/TECHNICAL_ARCHITECTURE.md`

---

### D05 — Operações parcialmente concluídas como condição derivada

- **Identificador:** D05
- **Título:** Operações parcialmente concluídas tratadas como condição derivada das quantidades realizadas
- **Estado:** Aprovada
- **Data de aprovação:** 2026-12-05
- **Contexto:** Na revisão FAM-000 identificou-se uma divergência entre `FUNCTIONAL_SPEC.md` (FS-050, que incluía «parcialmente concluída» na lista de estados da operação) e `DATA_MODEL.md` (§8.1, que persistia apenas `waiting`, `ready`, `in_progress`, `completed` e `cancelled`).
- **Decisão:** «Parcialmente concluída» é uma **condição derivada** das quantidades realizadas (quando existe quantidade conforme creditada superior a zero e inferior à quantidade planeada), **sem estado persistido redundante** em `work_operation.status`.
- **Fundamentação:** Evita dessincronização entre o estado persistido da operação e o razão de movimentos/picagens, mantendo uma única fonte de verdade quantitativa (consistente com `DATA_MODEL.md` §2 — campos derivados não são fonte de verdade).
- **Consequências técnicas e funcionais:**
  - Os estados persistidos canónicos de `work_operation` são uniformizados nos dois documentos: `waiting` (a aguardar), `ready` (disponível), `in_progress` (em execução), `completed` (concluída) e `cancelled` (cancelada).
  - A condição derivada «parcialmente concluída» continua visível na lista de trabalho, nos cartões de terminal e nos indicadores sempre que `0 < quantidade conforme creditada < quantidade planeada` (e pode coexistir com bloqueio independente).
  - Continua plenamente suportada a disponibilização parcial de quantidades conformes para operações seguintes quando o percurso o permitir.
- **Documentos afetados:** `docs/FUNCTIONAL_SPEC.md`, `docs/DATA_MODEL.md`

---

### D06 — Inclusão explícita do estado «A validar» em tarefas

- **Identificador:** D06
- **Título:** Estado explícito «A validar» (`awaiting_validation`) em tarefas com transições e permissões definidas
- **Estado:** Aprovada
- **Data de aprovação:** 2026-12-05
- **Contexto:** Na revisão FAM-000 verificou-se que `FUNCTIONAL_SPEC.md` (FS-063) incluía o estado «a validar» para tarefas, mas `DATA_MODEL.md` (§10) o omitia (`pending`, `in_progress`, `completed`, `cancelled`), e nem as transições nem as permissões de validação estavam detalhadas de forma explícita.
- **Decisão:** Incluir explicitamente o estado **«A validar» (`awaiting_validation`)** no ciclo de vida de `task`, com transições formais (incluindo devolução a «Em curso») e separação explícita de permissões entre execução/submissão e validação/conclusão.
- **Fundamentação:** Garante rastreabilidade e controlo de qualidade quando tarefas técnicas ou produtivas (ex.: correção de desenho/CNC, recuperação de peças ou verificação de refabrico) exigem confirmação por um responsável autorizado antes de serem dadas como concluídas ou antes de sustentar um desbloqueio.
- **Consequências técnicas e funcionais:**
  - Estados persistidos canónicos de `task`: `pending` (pendente), `in_progress` (em curso), `awaiting_validation` (a validar), `completed` (concluída) e `cancelled` (cancelada).
  - Transições principais: `pending → in_progress → awaiting_validation → completed`; devolução `awaiting_validation → in_progress` com registo de motivo; cancelamento autorizado a partir de estados abertos (`pending`, `in_progress`, `awaiting_validation → cancelled`).
  - Permissões: o responsável atribuído à tarefa executa e submete para `awaiting_validation`; um utilizador autorizado (conforme natureza da tarefa e matriz de permissões a aprovar em `V-07`, ex.: responsável da ocorrência, GT, responsável de produção ou administrador) aprova (`completed`) ou devolve (`in_progress`).
  - A API prevê comandos explícitos de submissão para validação, aprovação e devolução, em vez de alteração livre de estado.
- **Documentos afetados:** `docs/FUNCTIONAL_SPEC.md`, `docs/DATA_MODEL.md`, `docs/TECHNICAL_ARCHITECTURE.md`, `docs/ROADMAP.md`

---

### D07 — Imutabilidade do conteúdo técnico das revisões a partir da aprovação

- **Identificador:** D07
- **Título:** Conteúdo técnico de revisões imutável a partir da aprovação, independentemente de libertação para produção
- **Estado:** Aprovada
- **Data de aprovação:** 2026-12-05
- **Contexto:** Na revisão FAM-000 constatou-se uma inconsistência entre passagens dos documentos: `FUNCTIONAL_SPEC.md` (FS-032), `DATA_MODEL.md` (§6), `TECHNICAL_ARCHITECTURE.md` (§9.1) e `ROADMAP.md` (§2.2) associavam a imutabilidade da revisão ao facto de esta já ter sido *utilizada* ou *libertada para produção*, enquanto `TECHNICAL_ARCHITECTURE.md` (§9.2) já previa impedir alterações ao conteúdo aprovado.
- **Decisão:** O conteúdo técnico de uma revisão (`item_revision`: especificação de fabrico, orlas, BOM, percurso técnico associado e documentos vinculados) é **imutável a partir do momento da aprovação (`approved`)**, independentemente de já ter sido libertada ou utilizada em produção. Qualquer alteração técnica posterior exige a criação de uma **nova revisão**.
- **Fundamentação:** Elimina ambiguidades e riscos de mutação silenciosa entre a aprovação técnica e a libertação, simplifica a garantia de integridade no backend/base de dados e assegura rastreabilidade rigorosa desde o ato formal de aprovação pelo gabinete técnico.
- **Consequências técnicas e funcionais:**
  - Apenas revisões em `draft` (incluindo rascunhos devolvidos de `in_review`) podem ter o seu conteúdo técnico editado.
  - A partir de `approved`, o conteúdo técnico fica bloqueado contra edição em lugar; apenas transições administrativas controladas (ex.: `approved → obsolete` quando substituída por revisão mais recente) permanecem permitidas, sem alterar nem apagar os dados ou ficheiros aprovados.
  - Qualquer correção ou melhoria posterior gera nova `item_revision` com referência `supersedes_id` à anterior.
- **Documentos afetados:** `docs/PRD.md`, `docs/FUNCTIONAL_SPEC.md`, `docs/DATA_MODEL.md`, `docs/TECHNICAL_ARCHITECTURE.md`, `docs/ROADMAP.md`

---

### D08 — Ambiente local containerizado para Python e Node.js

- **Identificador:** D08
- **Título:** Execução principal de Python e Node.js em containers no ambiente local com versões reproduzíveis
- **Estado:** Aprovada
- **Data de aprovação:** 2026-12-05
- **Contexto:** O ambiente de desenvolvimento assenta em WSL 2 + Docker Desktop, sendo desejável evitar divergências de versões locais de Python/Node.js entre máquinas de desenvolvimento, CI e futuros ambientes de staging/produção.
- **Decisão:** No ambiente local de desenvolvimento, **Python (backend/migrações/testes)** e **Node.js (frontend/build/testes)** serão executados **principalmente em containers** (via Docker Compose), com imagens base e dependências com versões fixadas e reproduzíveis.
- **Fundamentação:** Garante paridade entre desenvolvimento local e CI, reduz problemas de configuração no anfitrião e facilita o onboarding e a reprodutibilidade de testes e builds.
- **Consequências técnicas e funcionais:**
  - O bootstrap local (`FAM-011`) deve disponibilizar serviços containerizados e comandos documentados para desenvolvimento, migrações, lint e testes sem depender de runtimes específicos instalados diretamente no WSL.
  - As imagens base e lockfiles (`pyproject.toml`/lockfile Python e `package-lock.json`/equivalente Node.js) terão versões explícitas e versionadas no repositório.
  - Requer atenção contínua ao espaço em disco do ambiente local (ver registo FAM-000B).
- **Documentos afetados:** `docs/TECHNICAL_ARCHITECTURE.md`, `docs/ROADMAP.md`

---

### D09 — Primeiro lançamento em MVP v0.1.0 sem aguardar logística, expedição e instalação completas

- **Identificador:** D09
- **Título:** Primeiro lançamento focado no MVP v0.1.0 (projeto → engenharia/LM → libertação → corte → picagens e ocorrências)
- **Estado:** Aprovada
- **Data de aprovação:** 2026-12-05
- **Contexto:** O PRD define a V1 como objetivo funcional do ciclo completo, mas tentar construir simultaneamente logística interna, volumes, expedição e instalação antes do primeiro lançamento atrasaria excessivamente a validação real no gabinete técnico e na fábrica.
- **Decisão:** Aprovar o primeiro lançamento operacional como **MVP v0.1.0**, centrado no fluxo vertical de preparação e acompanhamento de fabrico (projetos, biblioteca/BOM, revisões, importação de um formato LM validado, libertação parcial, lotes/lista de corte, picagens, ocorrências, bloqueios seletivos, tarefas e refabrico), **sem esperar pela implementação completa de logística interna, volumes/expedição e instalação**, que permanecem confirmados nos incrementos posteriores da V1 (`M6`–`M8` até `v1.0.0`).
- **Fundamentação:** Reduz risco de projeto, permite validar cedo o valor operacional crítico (LM → otimizador → chão de fábrica) e preserva integralmente o âmbito da V1 sem comprometer a integridade do modelo de dados.
- **Consequências técnicas e funcionais:**
  - Aprova formalmente o recorte de entrega proposto em `RD-001` e `RD-004` do `ROADMAP.md`.
  - Durante o MVP v0.1.0, transferências entre polos, embalagem/volumes, expedição e instalação mantêm-se no processo existente; a aplicação não pode inferir receção, expedição nem conclusão total do projeto a partir de picagens.
  - A escolha e aprovação formal do piloto industrial (`RD-002`, ex.: Lacoste ou outro recorte) continua **pendente**.
- **Documentos afetados:** `docs/PRD.md`, `docs/FUNCTIONAL_SPEC.md`, `docs/ROADMAP.md`

---

### D10 — Agente de desenvolvimento Gemini / Antigravity com documentação agnóstica de fornecedor

- **Identificador:** D10
- **Título:** Adoção de Gemini / Antigravity como agente de desenvolvimento, mantendo a documentação independente do fornecedor de IA
- **Estado:** Aprovada
- **Data de aprovação:** 2026-12-05
- **Contexto:** Os documentos iniciais (`TECHNICAL_ARCHITECTURE.md` §6/§24 e `ROADMAP.md` §5/§9) continham referências diretas ao agente «Codex». O Product Owner aprovou a utilização de **Gemini / Antigravity** como agente de desenvolvimento, determinando que a documentação do projeto permaneça independente de fornecedor de IA.
- **Decisão:** Utilizar **Gemini / Antigravity** como agente de desenvolvimento no projeto, redigindo as regras, fluxos de trabalho, exemplos de instruções e documentos de referência de forma **agnóstica de fornecedor de IA**.
- **Fundamentação:** Evita acoplamento documental e processual a uma ferramenta ou fornecedor específico, assegura continuidade caso o agente ou modelo mude no futuro e preserva o foco nos requisitos, invariantes e critérios de aceitação da FAMO.
- **Consequências técnicas e funcionais:**
  - Referências específicas a «Codex» em `TECHNICAL_ARCHITECTURE.md` e `ROADMAP.md` são substituídas por terminologia neutra («agente de desenvolvimento assistido por IA»), mantendo `AGENTS.md` e o método de trabalho independentes do fornecedor.
  - O registo da ferramenta operacional atualmente adotada (Gemini / Antigravity) fica centralizado nesta decisão (D10), sem poluir requisitos funcionais ou arquiteturais.
- **Documentos afetados:** `docs/TECHNICAL_ARCHITECTURE.md`, `docs/ROADMAP.md`

---

### D11 — Preparação da instalação privada da base funcional transitória

O Product Owner aprovou em FAM-014B/C a preparação, na branch `feat/lacoste-functional-base`, de uma instalação FastAPI/HTML/JavaScript com SQLite, anexos em volume persistente, um administrador e HTTPS através do proxy aprovado. A decisão tem âmbito transitório e conserva o plano de arquitetura definido em D01/D02.

A autorização abrange a implementação, testes com dados sintéticos e preparação da CI. A publicação, o push, a integração em `main`, as alterações à infraestrutura e a utilização de dados reais dependem de aprovação própria.

### D12 — Exceção de infraestrutura para a instalação FAMO no VPS partilhado

Em FAM-014E, o Product Owner autorizou explicitamente a utilização do VPS Oracle Cloud autorizado, partilhado com a infraestrutura MyMachines, para a aplicação em `projects.famo.live`. Autorizou o acesso SSH administrativo existente exclusivamente para preparar a instalação inicial da FAMO.

A aplicação utiliza diretórios, containers, volumes, credenciais e configuração próprios. A ligação à rede Docker existente limita-se ao encaminhamento pelo Nginx Proxy Manager. O Proxy Host é configurado manualmente pelo responsável. A exceção não abrange o acesso aos dados, código ou configuração dos restantes serviços, nem a sua alteração, paragem ou remoção. A publicação automática fica sujeita a autorização própria e deve usar uma credencial SSH dedicada à FAMO, sem shell interativo nem acesso direto ao Docker.

### D13 — Matriz operacional de nove perfis

O Product Owner aprovou a integração na `main` da matriz com Superadmin, Admin, Gestor de Projeto, Gabinete Técnico, Responsável de Produção, Operador, Logística, Instalação e Consulta. As atribuições deixam de usar o projeto como âmbito. Os polos e setores continuam a limitar as ações operacionais dos perfis a que se aplicam. A administração de contas e da matriz permanece reservada ao Superadmin.

A revisão Alembic `20261219_0016` consolida atribuições antigas equivalentes ao retirar o âmbito por projeto. Para recuperar as atribuições originais seria necessário um backup anterior à migração, que só pode ser aplicada à produção mediante autorização própria. As ações marcadas como pendentes na matriz continuam pendentes de implementação ou validação.

### D14 — Regra de corte de peças estreitas

O Product Owner aprovou em 22-12-2026, no âmbito da FAM-003, a regra para qualquer material da lista de corte elegível com orla de topo identificada por `X` em `L1` ou `L2`. A largura de referência `L` é a largura final, em mm:

- Para `0 < L < 85`, corte duplo: `ceil(Q/2)` tiras de largura `máx(120, 2 × L + 10)` mm. A eventual peça excedente de uma quantidade ímpar é descartada.
- Para `85 ≤ L < 120`, uma tira de 120 mm por peça com a indicação `desfiar a L`, sem corte duplo nem excedente devido a quantidade ímpar.
- Para `L ≥ 120`, corte normal.
- Se a largura final estiver em falta, a zero ou inválida, a linha é sinalizada para revisão, sem substituição automática pela largura de corte.
- A regra pode ser desligada caso a caso com autorização de Superadmin, Admin, Gabinete Técnico ou Responsável de Produção.

A decisão não altera a seleção de componentes elegíveis para corte nem a BOM original. A implementação e os seus testes pertencem à FAM-033; a validação operacional e o ensaio formal no otimizador permanecem por realizar. Os pormenores e casos sintéticos constam de [FAM-003](FAM-003-VALIDACAO-REGRA-DE-CORTE.md).

## 4. Inconsistências de FAM-000 resolvidas

| # | Inconsistência identificada em FAM-000 | Decisão | Resolução aplicada |
|---|---|---|---|
| 1 | Ambiguidade sobre o momento de confirmação da libertação para fabrico entre `FUNCTIONAL_SPEC.md` (FS-041) e `TECHNICAL_ARCHITECTURE.md` (§7/§8, execução síncrona vs job durável `202`) | **D04** | Harmonizado em `PRD.md`, `FUNCTIONAL_SPEC.md`, `DATA_MODEL.md` e `TECHNICAL_ARCHITECTURE.md`: a libertação só é confirmada (`released`) quando todas as necessidades e operações elegíveis estão criadas e disponíveis para produção; aceitação de job (`202`) não equivale a confirmação. |
| 2 | Divergência nos estados da operação entre `FUNCTIONAL_SPEC.md` (FS-050, incluía «parcialmente concluída») e `DATA_MODEL.md` (§8.1, não persistia esse estado) | **D05** | Harmonizado em `FUNCTIONAL_SPEC.md` e `DATA_MODEL.md`: estados persistidos fixados em `waiting`, `ready`, `in_progress`, `completed`, `cancelled`; «parcialmente concluída» definida como condição derivada das quantidades realizadas. |
| 3 | Estado «A validar» presente em tarefas no `FUNCTIONAL_SPEC.md` (FS-063) mas ausente no `DATA_MODEL.md` (§10) e sem transições/permissões explícitas | **D06** | Harmonizado em `FUNCTIONAL_SPEC.md`, `DATA_MODEL.md`, `TECHNICAL_ARCHITECTURE.md` e `ROADMAP.md`: estado `awaiting_validation` («A validar») incluído explicitamente com transições (incluindo devolução) e separação de permissões. |
| 4 | Divergência sobre o início da imutabilidade técnica das revisões (após *utilização/libertação* vs a partir da *aprovação*) entre `FUNCTIONAL_SPEC.md`, `DATA_MODEL.md`, `TECHNICAL_ARCHITECTURE.md` e `ROADMAP.md` | **D07** | Harmonizado nos cinco documentos: conteúdo técnico da revisão é imutável a partir da aprovação (`approved`), independentemente de já ter sido libertada para produção; alterações posteriores exigem nova revisão. |

---

## 5. Registo de diagnósticos prévios do ambiente (FAM-000, FAM-000A, FAM-000B)

| Tarefa | Data | Âmbito | Estado / Resultado | Principais conclusões e ressalvas ainda existentes |
|---|---|---|---|---|
| **FAM-000** | 2026-12-05 | Diagnóstico inicial do ambiente local e revisão de coerência documental | **WARNING** (bloqueios parciais no runtime Docker e inconsistências documentais) | Confirmou Ubuntu 24.04.3 LTS em WSL 2, Docker Desktop 4.101.0, Docker CLI/Engine 29.10.1, Docker Compose 5.8.1, contexto `default` (`/var/run/docker.sock`) e container `ollama` ativo na porta 11434. Detetou timeouts em `docker pull hello-world`, `docker image import` e `docker image load`, ausência de GitHub CLI (`gh`) e 4 inconsistências documentais (resolvidas em FAM-001A por D04–D07). |
| **FAM-000A** | 2026-12-05 | Diagnóstico do runtime Docker (`Docker Runtime Diagnostics`) | **WARNING** — Docker operacional com limitações | Confirmou DNS e HTTPS operacionais para o Docker Hub, sucesso em `docker pull hello-world` (4,66–6,52 s), `docker image import` (2,93 s), `docker image save`/`load` (0,70 s / 3,18 s) e execução de containers descartáveis isolados (`node:24-alpine`, `hello-world`) sem interferir com `ollama`. **Ressalvas existentes:** disco anfitrião `C:` a 94% de ocupação; ausência de rota IPv6 global no WSL 2 provocando latência de ~20–21 s em comandos CLI diretos ao registry (`docker manifest inspect`); bloqueio de `docker-credential-desktop.exe` via interoperabilidade WSL quando `stdin` fica aberto em shells não interativas (0,19 s com `stdin` fechado). |
| **FAM-000B** | 2026-12-05 | Armazenamento do anfitrião e prontidão GitHub (`Host Storage and GitHub Readiness`) | **Docker (`D:`): PASS**<br>**Git base: PASS**<br>**Armazenamento `C:`/WSL: WARNING**<br>**GitHub CLI/Auth: WARNING** | Inventariou Disco 0 SSD (`C:`, 110,80 GB, **6,68 GB livres — 6%**) e Disco 1 HDD (`D:`, 465,75 GB, **144,52 GB livres — 31%**); `Z:` é unidade de rede RaiDrive (inadequada para VHDX). Confirmou `docker_data.vhdx` (29,88 GB) e `docker-desktop` (`0,09 GB`) já alojados em `D:\DockerData\DockerDesktopWSL`, mas o `ext4.vhdx` do WSL `Ubuntu` (7,87 GB) permanece no SSD `C:`, fisicamente limitado aos 6,68 GB livres. Confirmou `git 2.43.0`, acesso HTTPS ao GitHub/repositório oficial `apt` e utilizador no grupo `sudo`. **Ressalvas existentes:** espaço crítico em `C:` por resolver (limpeza em `C:` ou movimentação do WSL `Ubuntu` para `D:` após aprovação); dados Docker sobre HDD mecânico (`D:`); `gh` ainda por instalar, autenticação GitHub/SSH por configurar e email/repositório privado FAMO por formalizar mediante autorização. |

---

## 6. Decisões e validações que permanecem pendentes

A aprovação de D01–D10 **não encerra** os seguintes pontos, que permanecem abertos nos respetivos documentos de referência:

- **Piloto industrial (`RD-002`, `V-13`, `AT-V12`, `FAM-001`):** Lacoste continua apenas candidato proposto, sem aprovação formal do piloto nem dos dados de migração.
- **Compatibilidade Excel e regra de corte (`V-01`, `V-02`, `V-03`, `DM-V01–V03`, `AT-V07–V08`, `FAM-002`, `FAM-033`, `FAM-036`):** D14 aprova a regra, mas subsistem a validação do formato Excel/LM, a implementação e os detalhes operacionais da regra e o ensaio formal no otimizador. A aceitação de uma amostra XLSX na FAM-002 não comprova todos os casos. O PRD, o modelo de dados, a arquitetura e o contrato FAM-002 foram reconciliados com D14; a formulação anterior é identificada como histórica no contrato.
- **Infraestrutura, repositório e segurança TI (`RD-006` parte TI, `V-12`, `DM-V10`, `AT-V01–V06`, `FAM-005`):** propriedade e criação do repositório privado, alojamento (VM/host Linux), DNS, TLS, acesso remoto, backups e RPO/RTO continuam por aprovar.
- **Regularizações por validar (`V-07`, `DM-V08`, `DM-V11`, `AT-V13`, `FAM-006`):** a matriz operacional está aprovada em D13. As ações pendentes, incluindo a validação de tarefas e a regularização da qualidade, continuam sujeitas a validação FAMO.
- **Outras decisões de roadmap (`RD-005`, `RD-007`, `RD-008`):** formalização de QR/fichas não bloqueantes do MVP, gates obrigatórios de go-live e política de estimativas permanecem com estado «Para aprovação» / «Proposta».
- **Ações operacionais locais de FAM-000B:** decisão sobre recuperação de espaço em `C:` / eventual movimentação do WSL `Ubuntu` para `D:`, bem como autorização para instalar e autenticar o GitHub CLI (`gh`).

---

## 7. Revisões do documento

| Versão | Data | Alteração |
|---|---|---|
| 0.1.0 | 2026-12-05 | Criação inicial do registo central de decisões com D01–D10 aprovadas, mapa de inconsistências resolvidas de FAM-000 e registo dos diagnósticos FAM-000, FAM-000A e FAM-000B |
| 0.1.1 | 2026-12-11 | Registo da preparação da instalação privada transitória em FAM-014B/C (D11) |
| 0.1.2 | 2026-12-11 | Registo da exceção de infraestrutura para FAM-014E (D12) |
| 0.1.3 | 2026-12-21 | Aprovação da matriz operacional de nove perfis sem âmbito por projeto nas atribuições (D13) |
| 0.1.4 | 2026-12-22 | Aprovação da regra de corte de peças estreitas e respetivas exceções (D14, FAM-003) |

**Fim do documento.**
