# FAMO — Gestão de Projetos
## Technical Architecture — Arquitetura técnica

| Campo | Valor |
|---|---|
| Versão | 0.1.1 |
| Estado | Draft — decisões D01–D10 consolidadas; validações de TI e detalhes restantes pendentes |
| Data | 2026-12-05 |
| Classificação | Interno — confidencial |
| Referências | `PRD.md`, `FUNCTIONAL_SPEC.md`, `DATA_MODEL.md` (v0.1.1); `DECISIONS.md` (D01–D10) |
| Destino proposto | `docs/TECHNICAL_ARCHITECTURE.md` |

## 1. Finalidade e limites

Definir uma arquitetura implementável para a plataforma interna de gestão de projetos da FAMO, desde a entrada no gabinete técnico até à expedição ou instalação. Os requisitos funcionais confirmados continuam a ser os do PRD e da especificação funcional. O modelo lógico de dados é a referência para entidades, relações e invariantes. Este documento propõe decisões técnicas, não autoriza instalação de serviços, publicação de dados, acesso à rede fabril ou alteração de sistemas existentes.

A experiência anterior com Docker Compose, API Python, reverse proxy, GHCR e CI/CD constitui uma referência de organização técnica, não uma autorização para reutilizar servidores, contas, código proprietário ou dados de outros projetos. A infraestrutura, repositório, segredos, backups e identidades da FAMO serão independentes. Nenhum dado real da empresa deverá ser enviado a serviços externos sem autorização da TI e do responsável pela informação.

Convenções: **R** = requisito proveniente dos documentos anteriores; **A** = decisão formalmente aprovada (ver `docs/DECISIONS.md`); **P** = decisão técnica proposta; **V** = validação pendente. Os números de versões das dependências serão fixados na fase de fundação após ensaio de compatibilidade e segurança, não se presume aqui que uma versão específica seja a mais recente.

## 2. Princípios arquiteturais

- **Monólito modular (A — D02):** uma aplicação backend com módulos de domínio explícitos e uma base de dados relacional, orquestrada com Docker Compose. Não introduzir microserviços, Kubernetes ou filas distribuídas sem necessidade demonstrada.
- **Servidor como fonte de verdade:** autorização, estados, quantidades, revisões e validações críticas executados no backend, independentemente do dispositivo.
- **Transações de negócio:** uma ação operacional confirmada representa um efeito consistente no material, nos estados e no histórico. A interface nunca é a única proteção contra duplicação.
- **Dados técnicos versionados (A — D07):** o conteúdo técnico de uma revisão torna-se imutável a partir da aprovação, independentemente de já ter sido libertado para produção; alterações posteriores exigem nova revisão e libertações referenciam revisões aprovadas e configuração aplicável sem reescrever o passado.
- **Integrações desacopladas:** adaptadores de ficheiros e serviços externos, com contratos e amostras de teste, não dependências diretas do domínio em formatos de terceiros.
- **Desenvolvimento incremental:** um fluxo vertical utilizável antes da expansão aos restantes módulos. Reutilizar componentes de UI, autenticação e serviços transacionais.
- **Operação simples:** instalar, atualizar, diagnosticar, fazer backup e restaurar com procedimentos documentados. Evitar componentes cuja manutenção não esteja justificada.
- **Segurança por defeito:** rede privada, privilégio mínimo, dados reais restritos, sem acesso direto dos operadores à base de dados.

## 3. Stack tecnológica aprovada e componentes propostos

| Camada | Tecnologia | Estado | Motivo / condição |
|---|---|---|---|
| Frontend | React + TypeScript + Vite | **A (D01)** | Interface complexa, matriz, árvore, tabelas e terminal tátil; tipagem e build estático |
| UI | CSS com design tokens e componentes acessíveis | P | Reproduzir identidade visual do HTML original sem dependência do seu runtime |
| Backend | Python + FastAPI | **A (D01)** | API tipada, OpenAPI, validação, integração futura com ferramentas de engenharia |
| Validação de DTO | Pydantic | P | Contratos explícitos, validação de entrada e saída |
| Persistência | PostgreSQL | **A (D01)** | FK, constraints, transações, locking, pesquisa inicial e tipos numéricos exatos |
| ORM e migrações | SQLAlchemy 2.x + Alembic | P | Controlo explícito de transações e evolução do esquema |
| Driver | psycopg 3 | P | Driver PostgreSQL; validar compatibilidade no ambiente |
| Documentação e anexos | Volume persistente privado + metadados SQL | P | Simplicidade inicial; interface de storage permite migração futura |
| Excel | openpyxl | P | Leitura/escrita XLSX e formatação controlada; perfis por integração |
| PDF | ReportLab (geração) + biblioteca de validação/união a selecionar | P | Fichas, packing lists e documentos de transferência; testar desenhos reais |
| QR / códigos | Biblioteca de geração server-side e descodificador web a selecionar | P/V | Compatibilidade de impressão e browsers a confirmar |
| Testes | pytest, Vitest e Playwright | P | Unidade, integração PostgreSQL e fluxos reais de navegador |
| Reverse proxy | Nginx ou proxy corporativo equivalente | P/V | HTTPS, limites de pedidos, encaminhamento same-origin |
| Orquestração / Deployment | Docker Compose (host Linux autorizado pendente de TI) | **A (D02)** / V | Operação previsível, simples e replicável; autorização do host pendente (`AT-V02`) |
| Ambiente local | Python e Node.js executados principalmente em containers | **A (D08)** | Versões reproduzíveis entre desenvolvimento local e CI |
| CI/CD | GitHub Actions + GHCR privado, se aprovados | P/V | Build e promoção de imagens imutáveis; alternativa corporativa admissível (`AT-V01`) |

A stack base (**D01**: React, TypeScript, Vite, FastAPI e PostgreSQL), o estilo arquitetural com Docker Compose (**D02**) e a execução containerizada de Python/Node.js em desenvolvimento (**D08**) encontram-se formalmente aprovados (`docs/DECISIONS.md`). As restantes bibliotecas auxiliares, ferramentas de teste, reverse proxy e CI/CD permanecem como decisões propostas (P) ou dependentes de validação/autorização de TI (V). Não introduzir Redis, Celery, Elasticsearch ou armazenamento S3 externo na fundação; justificar quando métricas e requisitos o exigirem.

## 4. Arquitetura de sistema

```mermaid
flowchart TD
  GT[Gabinete técnico / gestão] --> HTTPS[HTTPS / proxy autorizado]
  T[Terminais Ubuntu táteis] --> HTTPS
  M[Telemóveis / instalação] --> HTTPS
  HTTPS --> WEB[Frontend estático]
  HTTPS --> API[API FastAPI / monólito modular]
  API --> DB[(PostgreSQL privado)]
  API --> STORE[(Documentos privados)]
  W[Worker de tarefas duráveis] --> DB
  W --> STORE
  API --> WQ[Jobs e outbox na base de dados]
  WQ --> W
  API --> EX[Exportações validadas XLSX / PDF]
  EX --> OP[Software de otimização / operador]
  CAD[CAD / LM / WoodTools] --> IMP[Importação por ficheiro]
  IMP --> API
```

O diagrama representa fronteiras lógicas. O worker e a API usam a mesma imagem backend ou código comum, com processos separados. Jobs/outbox são tabelas na mesma base de dados, não um serviço de mensagens independente. O frontend é servido pelo proxy ou por um servidor estático interno; `/api/v1` encaminha para a API na mesma origem. PostgreSQL e volumes de documentos não são publicados na rede dos utilizadores. O otimizador continua a executar o seu próprio trabalho; a aplicação fornece ficheiros, não comanda a seccionadora.

## 5. Infraestrutura e ambientes

### 5.1 Opções de alojamento

| Opção | Avaliação |
|---|---|
| Servidor/VM Linux interno FAMO | Preferencial para avaliação: proximidade dos polos e controlo corporativo; requer conectividade e backups adequados |
| VM ou cloud corporativa aprovada | Viável se rede, custos, acesso remoto, localização de dados e recuperação estiverem aprovados |
| VPS pessoal ou infraestrutura partilhada com projetos pessoais | Excluída para dados e serviços FAMO |

Não existe confirmação de disponibilidade de VM, VPS, DNS, certificados, VPN, registry ou autorização de instalação. A escolha depende do levantamento de TI. Não publicar a aplicação diretamente na Internet por conveniência. Para instalação no cliente, prever acesso remoto aprovado (VPN corporativa ou gateway de acesso autenticado) e validar experiência móvel. Não abrir portas da rede de máquinas/OT para a aplicação.

### 5.2 Ambientes isolados

| Ambiente | Finalidade | Dados |
|---|---|---|
| Development | Desenvolvimento local containerizado (Python e Node.js principalmente em containers com versões reproduzíveis — **D08**), testes rápidos | Sintéticos, sem segredos de produção |
| CI | Build, testes e validação de migrações | Fixtures descartáveis |
| Staging | Aceitação funcional, ensaio de atualizações e piloto | Sintéticos ou subconjunto real expressamente autorizado |
| Production | Operação fabril | Dados reais, acesso restrito |

Separar bases de dados, volumes, credenciais, domínios e configurações por ambiente. Não restaurar cópia real de produção para portátil pessoal ou CI. Quando for necessário testar com informação real, limitar e anonimizar quando aplicável; obter autorização e controlar retenção. A dimensão de servidores será estabelecida após medir número de utilizadores, ficheiros, volume de movimentos e concorrência. Nenhuma capacidade é assumida como existente.

## 6. Organização do repositório

Proposta de monorepo privado, exclusivamente FAMO, de propriedade de uma organização/conta corporativa autorizada. Nome indicativo `famo-project-management` (por aprovar).

```text
famo-project-management/
├── docs/
│   ├── PRD.md
│   ├── DECISIONS.md
│   ├── FUNCTIONAL_SPEC.md
│   ├── DATA_MODEL.md
│   ├── TECHNICAL_ARCHITECTURE.md
│   ├── ROADMAP.md
│   ├── adr/
│   └── runbooks/
├── backend/
│   ├── app/
│   │   ├── core/
│   │   ├── modules/
│   │   ├── integrations/
│   │   └── worker/
│   ├── migrations/
│   └── tests/
├── frontend/
│   ├── src/
│   └── tests/
├── deploy/
│   ├── compose/
│   └── proxy/
├── tests/e2e/
├── fixtures/synthetic/
├── .github/workflows/
├── .env.example
├── .gitignore
├── AGENTS.md
└── README.md
```

Estrutura indicativa, não repositório criado. `AGENTS.md` define regras para trabalho com agentes de desenvolvimento assistido por IA (mantendo a documentação independente do fornecedor de IA conforme **D10**; o agente atualmente adotado consta de `docs/DECISIONS.md`): ler documentação, seguir âmbito da tarefa, não alterar invariantes sem registo de decisão, executar testes pertinentes, não expor segredos, não publicar dados reais e não executar deployment sem autorização. `.env.example` contém apenas nomes e valores de exemplo não sensíveis. Não versionar desenhos, ZIP reais, exportações de fábrica, dumps, logs, palavras-passe ou ficheiros `.env`. A inclusão do HTML de referência depende de autorização de propriedade e confidencialidade. Lockfiles e migrações versionados.

## 7. Backend e fronteiras de domínio

Cada módulo contém contratos, serviços de aplicação, lógica de domínio, persistência e rotas de API conforme a complexidade. Não criar abstrações vazias apenas por uniformidade. Um caso de uso transversal chama serviços internos, partilhando a transação quando necessário; não comunica por HTTP com o próprio backend.

| Módulo | Responsabilidade | Referência |
|---|---|---|
| identity | Contas, sessões, perfis, autorização | FS-010–012 |
| projects | Projetos, zonas, linhas, destinos e marcos | FS-020 |
| engineering | Biblioteca, BOM, revisões, documentos e importação | FS-030–033 |
| planning | Percursos, regras, libertações, necessidades, lotes | FS-040–043 |
| manufacturing | Trabalho disponível, picagens e consumo | FS-050–052, FS-081 |
| material | Saldos, reservas e razão de movimentos | FS-003, DATA_MODEL §9 |
| issues | Ocorrências, bloqueios, resolução e tarefas | FS-060–064 |
| logistics | Transferências, receções e disponibilidade | FS-070–072 |
| fulfillment | Modalidades, volumes, packing e expedição | FS-080–092 |
| installation | Instalação e encerramento | FS-100–101 |
| reporting | Dashboard, pesquisa, projeções | FS-110–113 |
| administration | Configuração, auditoria e notificações | FS-114–115 |

O módulo material fornece os serviços de reserva e movimento aos restantes módulos; nenhum módulo altera diretamente saldos por conveniência. Conforme decisão aprovada **D04**, o fluxo de libertação fixa revisão e regras aplicáveis, explode a BOM e gera necessidades e operações elegíveis, **só confirmando a libertação (`released`) quando todas as necessidades e operações elegíveis estiverem efetivamente criadas e disponíveis para produção** (quer em transação atómica direta quer através de job durável para âmbitos extensos, caso em que a aceitação do job nunca equivale à confirmação da libertação e falhas não deixam trabalho parcialmente libertado). A consulta de disponibilidade deve distinguir material existente, reservado, conforme, em trânsito, bloqueado e consumido. A definição detalhada de cada entidade permanece no DATA_MODEL.

## 8. API e contratos

REST JSON sob `/api/v1`, documentação OpenAPI gerada a partir da implementação e restringida a utilizadores autorizados em produção. Endpoints seguintes são propostas de contrato, não implementação existente.

| Método e caminho | Finalidade |
|---|---|
| POST `/auth/login`, `/auth/logout` | Criar/revogar sessão |
| GET `/me` | Identidade, permissões e contexto |
| GET/POST `/projects` | Consultar/criar projetos |
| GET `/projects/{id}/tree` | Estrutura de entrega |
| POST `/item-revisions/{id}/approve` | Aprovação técnica autorizada |
| POST `/imports` | Receber ficheiro e iniciar staging |
| POST `/imports/{id}/commit` | Confirmar importação validada |
| POST `/releases` | Libertar âmbito e quantidades |
| POST `/cut-batches` | Criar lote e reservar necessidades |
| POST `/cut-batches/{id}/exports` | Gerar/regerar exportação controlada |
| GET `/work-operations` | Trabalho por polo, setor e disponibilidade |
| POST `/work-operations/{id}/production-events` | Picagem OK/NOK |
| POST `/issues` | Registar ocorrência |
| POST `/issues/{id}/blocks` | Bloqueio seletivo |
| POST `/production-blocks/{id}/resolve` | Desbloqueio autorizado |
| POST `/tasks/{id}/submit-validation` | Submeter tarefa para estado «A validar» (`awaiting_validation`, D06) |
| POST `/tasks/{id}/validate`, `/return` | Validar/concluir tarefa (`completed`) ou devolver (`in_progress`) com motivo (D06) |
| POST `/transfers/{id}/dispatch` | Confirmar saída física interna |
| POST `/transfers/{id}/receipts` | Receção total ou parcial |
| POST `/volumes/{id}/pack` | Confirmar conteúdo e embalagem |
| POST `/shipments/{id}/load` | Confirmar carregamento |
| POST `/shipments/{id}/dispatch` | Confirmar saída física para cliente |
| POST `/installation-units/{id}/events` | Registar instalação |
| POST `/projects/{id}/close` | Validar e encerrar |
| GET `/search`, `/notifications`, `/dashboard` | Consultas por permissões |
| GET `/jobs/{id}` | Acompanhar processamento |

Operações críticas usam comandos explícitos em vez de `PATCH status` genérico. Estados não são diretamente editáveis se dependem de invariantes. Listagens suportam filtros, ordenação e paginação com limites. Identificadores opacos não dispensam autorização. DTO de saída não expõe colunas privadas por defeito. Valores de quantidade e dimensão transmitidos como strings decimais ou inteiros quando discretos, com unidade explícita; evitar conversão silenciosa em floats. Datas ISO 8601, instantes UTC.

Erros estruturados com código estável, mensagem em português, campos relevantes e `correlation_id`. Usar 401 para sessão inválida, 403 para ação proibida, 404 quando aplicável à visibilidade do recurso, 409 para conflito de estado/versão, 422 para validação e 429 para limite de pedidos. Não devolver stack traces. Em jobs longos (incluindo libertação assíncrona, caso utilizada para âmbitos extensos), devolver 202 com identificador consultável; conforme **D04**, nunca confundir aceitação de um job (`202`) com confirmação da libertação ou conclusão do efeito de negócio. Mudanças incompatíveis do contrato exigem estratégia de compatibilidade e atualização de clientes.

## 9. PostgreSQL, concorrência e integridade

### 9.1 Persistência

Aplicar o modelo lógico do DATA_MODEL: UUID opacos, códigos humanos separados, timestamps com fuso, quantidades e dimensões `NUMERIC` com precisão a validar, FK e constraints. A árvore de projeto e BOM são estruturas distintas. Usar adjacency list e consultas recursivas inicialmente; materializar caminhos só se medições o justificarem. Validar ciclos em transação e serializar alterações do mesmo grafo/âmbito para impedir ciclos introduzidos por duas escritas simultâneas.

Eventos operacionais e movimentos não são apagados para corrigir quantidades: usar eventos compensatórios auditados e validar impactos a jusante. Projeções e caches de progresso são reconstruíveis. Conforme decisão aprovada **D07**, o conteúdo técnico de uma revisão torna-se **imutável a partir da aprovação (`approved`)**, independentemente de já ter sido libertada para produção; alterações posteriores exigem nova revisão, preservando versão de documentos e regras aplicadas.

### 9.2 Estratégia transacional

Proposta: isolamento READ COMMITTED como base, com locking explícito (`SELECT ... FOR UPDATE`) sobre linhas agregadoras, necessidades, saldos e reservas afetadas. Adotar ordem determinística de locks por tipo e identificador. Onde uma invariante abranger linhas que ainda não existem, bloquear o agregado pai ou usar uma chave de serialização adequada; não confiar em bloquear apenas resultados vazios. Para casos que não possam ser protegidos claramente desta forma, avaliar SERIALIZABLE e retry limitado da transação completa. Conflitos/deadlocks são tratados com rollback, mensagem clara ou repetição segura; não repetir efeitos externos indiscriminadamente.

| Caso | Proteção proposta |
|---|---|
| Libertação concorrente | Lock da linha de projeto; verificar quantidade acumulada |
| Picagem | Lock da operação e saldos; validar disponibilidade e bloqueios |
| Reserva/consumo | Lock de todos os buckets envolvidos, verificar quantidades antes de movimentar |
| Receção | Lock da linha de transferência; verificar saldo enviado não recebido |
| Embalagem | Reserva exclusiva do conteúdo; verificar alocações e quantidades |
| Expedição | Unicidade de associação ativa por volume, lock e verificação de estado |
| Aprovação/revisão | Lock do item/revisão; impedir alterações ao conteúdo aprovado |
| Bloqueio concorrente | Mesma fronteira de locking usada pelas ações que produzem/consomem o componente |

Exemplo: receber 38 de 40 unidades gera evento de receção, movimentos de saída do saldo em trânsito e entrada no destino, atualização de projeção e outbox na mesma transação. As duas unidades restantes continuam em trânsito ou divergência a regularizar. Uma segunda receção integral aplica-se apenas ao saldo restante. Não criar novo material nem marcar 40 como recebido por defeito.

### 9.3 Idempotência

Comandos que alteram quantidades ou estados recebem uma `Idempotency-Key` gerada pelo cliente para a intenção do utilizador. Guardar a chave, âmbito, hash canónico do pedido e resultado associado ao efeito confirmado numa transação. Repetir a mesma chave e pedido devolve o resultado anterior; mesma chave com outro conteúdo devolve conflito. Autenticação e autorização continuam obrigatórias. Em falha após commit mas antes da resposta HTTP, consultar/repetir com a mesma chave. Uma nova picagem legítima usa nova chave. Definir retenção das chaves de acordo com janela real de recuperação e histórico; não expirar enquanto a repetição ainda puder provocar duplicação.

Edição de rascunhos usa versão otimista (`row_version` ou ETag/If-Match). Não permitir last-write-wins silencioso. Testes concorrentes devem usar PostgreSQL real, conexões independentes e barreiras de sincronização.

## 10. Processamento em segundo plano e notificações

Worker para importações grandes, PDFs, exportações, migrações de ficheiros e notificações. Uma tabela de jobs duráveis contém identificador, tipo, estado, referência de entrada, progresso, tentativas, próxima execução, lease e erro sanitizado. Estados: pending, running, succeeded, failed, cancelled quando seguro. Claim transacional com `FOR UPDATE SKIP LOCKED` ou mecanismo equivalente, lease recuperável em falha, limite de tentativas e reprocessamento explícito por autorizado.

Outbox transacional conforme DATA_MODEL §14: o evento é registado juntamente com o efeito de negócio; o worker distribui notificações internas com chave de deduplicação por destinatário. A entrega é pelo menos uma vez; consumidores devem ser idempotentes. Uma falha de notificação não desfaz uma picagem confirmada. Em jobs que geram ficheiros, usar nomes opacos e finalização controlada; a tentativa repetida não cria nova ordem de fabrico nem novo movimento.

Inicialmente, polling moderado e atualização após ação são suficientes para dashboard e notificações. SSE/WebSocket apenas se os ensaios demonstrarem necessidade. Integrações Teams/email em backlog. Não depender de ligação permanente para um operador consultar o resultado confirmado de uma ação após reconectar.

## 11. Frontend, terminais e dispositivos móveis

Uma SPA responsiva com rotas por módulo e dois modos de apresentação: gestão (desktop) e operação (terminal/touch). As permissões e o contexto de terminal determinam a navegação; a ocultação de uma ação na interface não substitui a autorização do backend. A aplicação deverá permitir utilização por teclado e toque, sem depender de hover ou drag-and-drop para ações essenciais.

Estrutura proposta de frontend: `app` (routing e providers), `features` (por módulo), `components` (componentes comuns), `api` (cliente e contratos), `styles` (tokens). Dados remotos com cache e invalidação após comandos; estado de formulário separado do estado confirmado pelo servidor. Gerar tipos TypeScript a partir do contrato OpenAPI ou validar compatibilidade em CI. Não manter uma cópia editável do razão de material no cliente.

Identidade visual RNF-02: cabeçalho #0e2b22, destaque #0e5a43, fundo #eef1ee, família IBM Plex Sans/Condensed/Mono (fontes licenciadas e servidas localmente), modos claro/escuro. Tabelas compactas, árvore expansível, pesquisa rápida e matrizes de operações no desktop. Botões grandes, ações principais visíveis e cartões de trabalho em touch/móvel. Contraste, foco visível, zoom e mensagens acessíveis; referência proposta WCAG 2.2 AA, sem declarar conformidade antes de ensaios.

- Terminal: registo por administrador e associação a polo/setor/posto. Contexto do dispositivo validado no servidor, distinto da conta individual. Mudança de posto exige autorização. Não confiar apenas em valores guardados em localStorage.
- Sessão: ecrã bloqueado por inatividade e saída explícita; evitar que o operador seguinte herde a sessão. Tempos acordados com TI e produção.
- Navegação móvel: consulta de desenhos, ocorrências com fotografia, receção, carregamento e instalação; testar orientação, teclado virtual e ecrãs reais.
- PWA/kiosk: opção a validar. Se houver service worker, limitar cache a recursos públicos estáticos e controlar atualização; não guardar documentos técnicos ou respostas autenticadas indiscriminadamente. Operação offline não pertence ao âmbito inicial.
- Falha de rede: informar se a submissão está por confirmar; preservar a chave de idempotência e permitir verificar o resultado antes de repetir. Não apresentar sucesso otimista em movimentos físicos.
- Câmara: HTTPS, autorização explícita do browser e alternativa manual. Avaliar `BarcodeDetector` quando suportado e descodificador compatível como fallback; parar stream após leitura ou saída do ecrã. Não enviar vídeo contínuo ao servidor. A etiqueta atual da seccionadora não tem código de barras: não assumir identificadores existentes.

Critérios de ensaio: inventariar versões reais de Ubuntu, Chromium/Firefox ou browsers instalados, resolução, toque, desempenho e certificados. Validar também Android/iOS disponíveis para instalação. Não há confirmação de permissões de kiosk ou acesso a câmaras nos terminais atuais.

## 12. Identidade e segurança

### 12.1 Autenticação

Requisito confirmado: utilizador e palavra-passe. Proposta inicial: contas da aplicação e sessões opacas revogáveis no servidor, identificador aleatório criptograficamente seguro, guardar apenas digest na base de dados. Cookies `Secure`, `HttpOnly`, `SameSite` adequados ao fluxo, proteção CSRF explícita em mutações, validação de origem e renovação de identificador no login. Não guardar tokens de sessão em localStorage. Sessões com validade absoluta e inatividade; revogar no logout, desativação de conta e situações de segurança.

Hash de palavra-passe Argon2id com parâmetros calibrados no host, salt individual via biblioteca mantida e possibilidade de rehash. Política de palavras-passe e recuperação acordada com TI; limitar tentativas, evitar enumeração de contas, registar falhas sem credenciais. Administração inicial por procedimento controlado, sem passwords por defeito. MFA para acessos administrativos/remotos é proposta sujeita à política corporativa. Integração futura com diretório/SSO não implica reutilizar credenciais Shopfloor sem autorização; não armazenar passwords de outros sistemas.

### 12.2 Autorização

RBAC combinado com âmbito (projeto, polo, setor quando definido), conforme `user_role`, `role_permission`, `user_scope` do DATA_MODEL. Política deny-by-default. Verificar cada recurso e ação, incluindo downloads, jobs, resultados de pesquisa, notificações e exportações. Testar acessos cruzados por alteração de UUID. Separar autorização de revisão, libertação, correção de picagem, desbloqueio, aceitação de não conformidade e encerramento. Aprovar matriz efetiva antes do piloto.

### 12.3 Proteção de aplicação e dados

| Risco | Medida proposta |
|---|---|
| Interceção de tráfego | TLS com certificado confiável pelos dispositivos; renovação monitorizada |
| CSRF/XSS | Tokens CSRF, política de origem, escape de conteúdo, CSP, sem HTML livre não sanitizado |
| Injeção SQL | ORM/consultas parametrizadas e validação de contratos |
| Upload malicioso | Limites de tamanho, tipo real, quarentena, análise e parsers isolados |
| Acesso indevido a documentos | Storage privado, download autorizado, nomes opacos e headers seguros |
| Segredos expostos | Gestão de segredos corporativa, rotação e exclusão de logs/commits |
| Compromisso de dependências | Lockfiles, revisão, scans e atualização controlada |
| Abuso de recursos | Rate limits, timeouts, quotas de upload e jobs |
| Alteração de histórico | Eventos append-only na aplicação, privilégios SQL limitados, backups e auditoria |

Não confundir auditoria de aplicação com inviolabilidade absoluta: administradores de infraestrutura privilegiados continuam a exigir controlo organizacional. Registos de utilizadores, fotografias e contactos podem conter dados pessoais; TI e responsáveis internos devem definir finalidade, acesso, retenção e eliminação compatíveis com obrigações aplicáveis. Logs técnicos não devem conter conteúdo de desenhos, passwords, cookies ou tokens.

## 13. Documentos, importações e exportações

### 13.1 Armazenamento de ficheiros

Abstração `DocumentStorage` com implementação inicial em volume persistente privado. Metadados de versão em PostgreSQL, chave opaca no storage, tamanho, tipo, SHA-256, proveniência e estado de validação. Ficheiros publicados são imutáveis; nova revisão cria versão. Guardar o nome original para apresentação, não para construir caminhos. Impedir path traversal, symlinks não autorizados, executáveis e acesso por URL estático direto.

Como filesystem e PostgreSQL não partilham transação ACID, usar staging e protocolo recuperável: upload temporário, validação/hash, finalização atómica no mesmo filesystem quando possível, commit de metadados e verificação de consistência. Não referenciar como disponível um ficheiro não finalizado. Job de reconciliação deteta ficheiros órfãos ou ausentes; eliminação após retenção e autorização, nunca apagar documento referenciado por revisão ou movimento histórico. Backups incluem metadados e bytes coerentes.

Não assumir que a unidade de rede Windows da engenharia está montada no servidor Linux. Validar com TI acesso autorizado e de leitura a partilhas, ACL, montagem SMB e estratégia de cópia/sincronização. Preferir importação controlada de ficheiros na fase inicial. Não permitir que pedidos HTTP escolham caminhos arbitrários do servidor.

### 13.2 Adaptadores de importação

```mermaid
flowchart LR
  S[Ficheiro de origem] --> Q[Quarentena e inspeção]
  Q --> P[Parser específico]
  P --> N[Modelo intermédio normalizado]
  N --> V[Validação e comparação]
  V --> U[Confirmação autorizada]
  U --> C[Commit de revisão / dados]
  V --> E[Relatório de erros]
```

| Adaptador | Estratégia |
|---|---|
| Excel/LM | **MVP v0.1.0 (D03):** um formato validado via openpyxl, mapeamento de colunas e unidades, cabeçalhos, referência e revisão; amostras reais autorizadas (`AT-V07`) |
| SolidWorks | **Roadmap posterior V1 (D03):** contrato de exportação neutro e/ou ferramenta local autorizada em Windows; não assumir API COM no servidor Linux |
| WoodTools | **Roadmap posterior V1 (D03):** adaptador definido após inspeção de exportações reais e condições de integração |
| Lacoste | Importação de migração isolada, mapeamento de IDs e ficheiros, relatório de reconciliação |
| NAV/Business Central | Backlog; sem dependência obrigatória nem alteração ao ERP |

O contrato intermédio conserva origem, identificadores, unidades, hierarquia BOM, quantidades, revisão e diagnósticos. Staging com preview e diferenças, validação sem efeitos, confirmação explícita, idempotência e relatório. Definir regras de correspondência sem juntar artigos apenas por nomes parecidos. Uma importação de rascunho não altera automaticamente revisões libertadas. Não executar macros de Excel nem programas CNC recebidos. Validar tamanho expandido de ZIP/XLSX, número de entradas, caminhos e ficheiros aninhados. Fórmulas externas não devem ser executadas; definir tratamento de células calculadas com a fábrica.

### 13.3 Exportação para seccionadora

Exportador backend reproduz provisoriamente folha `Lista de corte` e ordem A–L indicada no PRD. O perfil versionado define cabeçalhos, ordem, códigos de material, tipos de célula, unidades, arredondamento e semântica de LOJA. Não inventar mapeamentos em falta: apresentar erro/aviso que impeça exportação quando crítico. Controlar fórmulas introduzidas através de referências ou observações textuais. Guardar parâmetros, revisão, proveniência e hash do ficheiro gerado; reexportar um lote não cria nova necessidade.

RF-CORTE-001 segue a **D14** e a [FS-043](FUNCTIONAL_SPEC.md#fs-043--rf-corte-001-melaminas-estreitas-cpv): usar a largura final e `X` em `L1` ou `L2` para qualquer material elegível, com exceções autorizadas e descarte do eventual excedente ímpar. Conservar dimensões técnicas originais e separar tiras de peças finais e excedentes. Na FAM-033, implementar funções de transformação determinísticas e versionadas, testadas nos limites 84/85 e 119/120 mm, mínimo de 120 mm, dados inválidos, quantidades ímpares, permissões e materiais distintos. A validação operacional e o ensaio formal no otimizador continuam pendentes; não copiar a regra Lacoste atual de 100 mm e 26 mm.

Critério de aceitação: ficheiro gerado importado no otimizador real com operador autorizado; conferir material, dimensões, quantidade, veio, campos obrigatórios e peças excecionais. Testar com amostras sem enviar comandos para a máquina. Até aprovação, exportador em staging; não declarar compatibilidade pelo simples facto de gerar XLSX válido.

### 13.4 Impressão e códigos

Gerar PDF e etiquetas no servidor com modelos versionados. QR identifica entidade/trabalho com ID opaco, sem credenciais nem informação privada desnecessária; a leitura exige sessão autorizada. Código humano para consulta manual. Identificação de tiras desfiadas e volumes/agrupamentos requer granularidade própria.

Primeira entrega: download e impressão manual no browser. A impressão automática existente na aplicação Lacoste ainda não foi verificada. Se aprovada, avaliar agente de impressão local ou serviço corporativo, com autenticação do dispositivo, fila durável, registo de job e reimpressão explícita. Evitar uma pasta de Downloads como mecanismo único de confirmação de impressão. Não expor impressoras ou máquinas diretamente na Internet. Documento gerado não confirma transferência, receção ou expedição.

## 14. Dashboard, pesquisa e auditoria

Começar com consultas e projeções SQL, índices conforme DATA_MODEL §15, paginação e filtros por âmbito. Pesquisa textual por referência, nome, documento e outros objetos autorizados; PostgreSQL full-text/trigramas quando necessário e após ensaio. Não indexar conteúdo binário de desenhos sem requisito. Não introduzir motor externo na primeira versão.

Indicadores independentes por fase, com denominadores aprovados; não inferir ocupação de máquina sem capacidade/tempos. Distinguir ausência de dados, não aplicável e zero. Recalcular projeções após eventos; mostrar instante de atualização se assíncrono. Exportações de gestão respeitam as mesmas permissões.

Auditoria: ator, instante, entidade, ação, valores anteriores/novos pertinentes, razão e correlação. Separar audit log de logs técnicos e eventos do razão material. Alterações críticas são auditadas na transação de negócio. Correções por evento compensatório, nunca por edição direta de saldos. Política de retenção e acesso a aprovar.

## 15. Docker Compose e deployment

Orquestração com **Docker Compose** aprovada (**D02**), executando no ambiente local Python e Node.js principalmente em containers com versões reproduzíveis (**D08**). A autorização do host Linux/VM, rede e TLS para staging/produção permanece pendente de TI (`AT-V02`, `AT-V03`). Serviços iniciais propostos:

| Serviço | Função | Persistência / acesso |
|---|---|---|
| `proxy` | TLS e routing | Certificados/configuração; único ponto de entrada, ou proxy TI externo |
| `web` | Frontend estático | Imagem imutável, sem dados persistentes |
| `api` | API e comandos de negócio | Rede interna, acesso ao PostgreSQL e storage |
| `worker` | Jobs, documentos e outbox | Mesma imagem backend, processo separado |
| `db` | PostgreSQL | Volume exclusivo; sem porta pública |
| `migrate` | Migrações Alembic | Execução controlada e única por release |

Redes separadas de entrada e dados; containers não-root quando suportado, filesystem de aplicação read-only quando possível, capabilities mínimas, sem Docker socket na aplicação. Volumes persistentes explícitos para DB e documentos; logs com rotação. Limites de CPU, RAM e disco definidos após benchmark. Healthchecks distinguem processo vivo de serviço pronto (readiness com dependências críticas e versão de schema compatível). Não usar `depends_on` como substituto de readiness. Worker com desligamento gracioso e recuperação de leases. Proxy configura limites e timeouts adequados a uploads, headers de segurança e TLS segundo a política TI.

Um único host Compose não oferece alta disponibilidade. Se os requisitos de continuidade exigirem redundância, avaliar PostgreSQL gerido, storage redundante e múltiplas instâncias em decisão posterior. Evitar confundir restart automático com recuperação de dados. A indisponibilidade da aplicação não deverá parar equipamentos físicos nem eliminar o procedimento fabril de contingência; definir com produção como registar e reconciliar trabalhos realizados durante indisponibilidade sem criar duplicações. Não implementar sincronização offline nesta fase.

## 16. CI/CD, Git e gestão de versões

Repositório privado e registry privado condicionados à aprovação de TI. Runners sem acesso à rede fabril por defeito. Se forem necessários runners internos, separar os que executam código não aprovado dos que executam deployment; usar permissões mínimas, ambientes protegidos e aprovação humana. Não executar código de PR não confiável com segredos de produção. Nenhuma credencial pessoal partilhada.

```mermaid
flowchart LR
  B[Branch de trabalho] --> PR[Pull request]
  PR --> T[Lint, tipos, testes e segurança]
  T --> R[Revisão e merge]
  R --> I[Build imagens imutáveis]
  I --> G[Registry privado]
  G --> S[Staging: migração e testes]
  S --> A[Aprovação de release]
  A --> P[Produção: deployment controlado]
  P --> H[Smoke tests e monitorização]
```

### 16.1 Pipeline de validação

1. Verificação de formatação, lint e tipos (Python/TypeScript), validação de contratos e lockfiles.
2. Testes unitários e de integração com PostgreSQL descartável; migração desde base vazia e desde esquema da release anterior.
3. Build frontend e backend, testes E2E e cenários críticos de segurança.
4. Pesquisa de segredos e dependências vulneráveis; scan de imagens, inventário SBOM e revisão de licenças de bibliotecas/fontes.
5. Publicar imagens identificadas por commit SHA e versão; registar digest, sem depender de tag `latest`.

A pipeline usa permissões explícitas, actions externas fixadas em revisões aprovadas e segredos por ambiente. Não carregar anexos ou fixtures reais para artefactos CI. Definir prazo de retenção de logs e artefactos. Branch principal protegida, PR com revisão e checks obrigatórios; exceções documentadas. Não impor um GitFlow complexo na equipa pequena: branches curtas e releases identificadas.

### 16.2 Promoção e rollback

Promover a mesma imagem por digest entre staging e produção; configuração distinta em runtime. Não recompilar para produção com alterações de código. Procedimento: aprovar janela, verificar saúde e espaço, criar backup consistente antes de alterações de esquema, executar migração exclusiva, atualizar serviços, validar readiness e smoke tests, registar versão instalada. Evitar execução concorrente de migrações no arranque de cada replica.

Preferir migrações expand/contract quando necessário: introduzir campos compatíveis, migrar dados, mudar aplicação, remover legado posteriormente. Rollback de imagem só se schema e dados continuarem compatíveis. Se a alteração for destrutiva ou incompatível, a recuperação exige plano específico, backup e decisão sobre dados entretanto registados; não executar downgrade automático de schema nem restaurar produção sem aprovação. Manter registo de alterações, artefactos, testes e responsável da release.

## 17. Backups e recuperação

R: backups e restauro testado. P: plano inicial com backup consistente PostgreSQL e documentos, cópia independente do host e verificação de integridade. O método deve ser aprovado antes do piloto.

| Elemento | Estratégia proposta |
|---|---|
| PostgreSQL | Dump lógico para arranque; avaliar backup físico e WAL/PITR se o RPO exigir |
| Documentos | Snapshot ou cópia versionada, com manifest de IDs, tamanhos e SHA-256 |
| Configuração | Ficheiros de deployment versionados e cópia de configuração por ambiente; segredos em cofre autorizado |
| Cópia externa | Destino corporativo independente, encriptado e com acesso restrito |
| Verificação | Estado do job, checksums, espaço disponível e alertas de falha |
| Restauro | Ambiente isolado; verificar relações, anexos, sessões, quantidades e versão |

Consistência DB/ficheiros: um dump e um tar realizados em instantes arbitrários podem não corresponder. Proposta inicial para baixo volume: coordenar janela de pausa de escritas e jobs, concluir uploads pendentes, produzir dump e cópia/manifest do storage, retomar atividade só após confirmação da captura consistente. Se a janela for inaceitável, adotar snapshots/versionamento e protocolo de backup que preserve todos os blobs referenciados pelo ponto da base de dados. Ficheiros imutáveis e retenção ajudam a reconstruir o conjunto. Não guardar a única cópia no volume de produção.

RPO (perda temporal máxima aceitável), RTO (tempo de recuperação), frequência, retenção e localização serão acordados com TI e produção. Sugestão para discussão, não SLA: backup diário como ponto de partida, com avaliação da necessidade de RPO inferior durante turnos. Ensaiar restauro antes do go-live e periodicamente em calendário aprovado; medir RTO real e verificar capacidade de recuperar sem acesso ao host original. Revogar sessões restauradas quando apropriado, recuperar secrets de forma segura e verificar que notificações antigas não são reenviadas indevidamente. Um backup não testado não é evidência suficiente de recuperação.

## 18. Monitorização e operação

Logs estruturados com timestamp UTC, nível, serviço, versão, correlation_id e código de erro; sem passwords, tokens ou dados técnicos sensíveis desnecessários. Métricas iniciais: latência e erros HTTP, conexões DB, locks/deadlocks, disco e crescimento de anexos, jobs pendentes/falhados, idade do backup, disponibilidade e validade TLS. Alertas técnicos dirigidos ao responsável definido; não misturar alertas de infraestrutura com notificações de projeto.

Runbooks em `docs/runbooks/`: instalação, atualização, rollback, backup/restauro, gestão de conta, falha de rede, importação interrompida, job preso, disco cheio e recuperação de inconsistência de ficheiros. Documentar ações autorizadas e critérios de escalonamento. Não corrigir quantidades com SQL manual como procedimento normal; disponibilizar operações de regularização auditadas. Incidentes exigem investigação antes de voltar a disponibilizar componentes afetados.

## 19. Estratégia de testes e qualidade

| Nível | Exemplos |
|---|---|
| Unidade | Regras de corte, normalização, cálculo de quantidades, autorização pura e estados |
| Integração | PostgreSQL real, migrações, constraints, sessões, storage, jobs e outbox |
| Concorrência | Duplas picagens, libertação simultânea, reserva vs transferência, bloqueio vs fabrico |
| Contrato | API/OpenAPI, tipos frontend, esquema intermédio de importação e ficheiros XLSX |
| E2E | Fluxo GT → produção → transferência → embalagem → expedição; desktop/touch/móvel |
| Segurança | CSRF, autorização por objeto, upload malicioso, sessão expirada, pesquisa e downloads |
| Recuperação | Interrupção de rede, worker terminado, disco cheio, restore e rollback compatível |
| Aceitação fabril | Otimizador real, terminais reais, percursos, documentos, exceções e reconciliação |

Rastrear testes pelos IDs AC-01–24 da especificação funcional e DM-T01–22 do modelo lógico. Fixtures sintéticas devem representar BOM multinível, componentes partilhados, diferentes modalidades de fornecimento, dois polos e ocorrências. Testar exportador com golden files sintéticos e comparar estrutura/valores, não bytes quando metadados de Excel variam. Amostras reais autorizadas permanecem no ambiente controlado. Testar RF-CORTE-001 conforme D14 e FS-043, incluindo limites 84/85 e 119/120 mm, quantidade ímpar, descarte e exclusão manual autorizada. Requerer testes de regressão para cada bug operacional corrigido.

### 19.1 Gates técnicos propostos

| ID | Critério de aceitação técnica |
|---|---|
| TA-01 | Instalação limpa em ambiente autorizado, serviços healthy e migração repetível sem duplicar dados |
| TA-02 | Login individual, sessão revogada no logout; operador não edita BOM nem desbloqueia sem permissão |
| TA-03 | Alterar identificador de projeto, documento ou job não permite acesso fora do âmbito autorizado |
| TA-04 | Duas libertações concorrentes não ultrapassam quantidade do pedido |
| TA-05 | Repetição da mesma picagem após perda da resposta produz um só evento e efeito material |
| TA-06 | Bloqueio e picagem concorrentes respeitam a mesma fronteira transacional; restantes componentes continuam |
| TA-07 | Receções concorrentes respeitam saldo em trânsito; não duplicam material |
| TA-08 | Reserva, consumo e embalagem não geram saldos negativos nem alocação dupla |
| TA-09 | Revisão nova não altera necessidade libertada, documentos ou regra aplicada anteriormente |
| TA-10 | Reexportação do lote não cria ordem; Excel aceite pelo otimizador em ensaio autorizado |
| TA-11 | Upload inválido ou interrompido não publica documento incompleto; acesso privado comprovado |
| TA-12 | Worker interrompido recupera job; outbox não duplica notificação nem efeito operacional |
| TA-13 | Navegadores reais dos terminais e telemóveis permitem login, picagem e consulta; QR validado quando entregue |
| TA-14 | Expedição só após confirmação de saída; instalação opcional mantém estado correto |
| TA-15 | Build CI reproduzível a partir de lockfiles; imagens privadas identificadas e promovidas por digest |
| TA-16 | Restauro isolado valida quantidades, revisões, documentos, acessos e recuperação medida |
| TA-17 | Logs e pesquisa não revelam credenciais nem dados fora do âmbito; alertas de falha funcionam |
| TA-18 | Atualização em staging e rollback/recuperação ensaiados antes do deployment de produção |

Critérios quantitativos de desempenho: estabelecer linha de base com número real de utilizadores, terminais e volume de dados. Propostas a discutir: medir p95 de listagens comuns, confirmação de picagem, tempo de geração de XLSX representativo, consumo de memória e taxa de erros; separar latência de rede de processamento. Não fixar percentagens de disponibilidade ou capacidade sem conhecer condições de alojamento e suporte. Teste de carga não deverá utilizar equipamentos de produção sem autorização.

## 20. Migração e piloto Lacoste

Piloto proposto, ainda não formalmente aprovado. Trabalhar sobre cópia autorizada, sem alterar a aplicação antiga ou ficheiros de engenharia. Importar para staging com mapeamento de identificadores, relatório de erros, hash de fontes e associação de documentos verificada. Não assumir que um manifesto com correspondência por nome/tamanho valida o conteúdo dos ficheiros; usar hashes quando existirem e confirmar revisões. Não importar estados antigos de expedição como prova de saída física sem evidência; distinguir fabrico concluído de enviado.

Plano: inventário e amostras, dry-run, reconciliação de contagens e quantidades com responsável, resolução de discrepâncias, validação de documentos, teste integral de fluxo, formação, plano de transição e aceitação. Históricos em falta não serão inventados; saldos iniciais exigem validação expressa. Decidir janela de corte, fonte de verdade e procedimento de contingência antes de produção; evitar dupla introdução sem regras de reconciliação. Não desligar sistema anterior até autorização e condições de recuperação definidas.

## 21. Decisões arquiteturais (ADR propostas)

| ID | Decisão | Estado |
|---|---|---|
| ADR-001 | Monólito modular, PostgreSQL e API REST versionada | A (D01, D02) / P (contratos REST) |
| ADR-002 | React/TypeScript/Vite, FastAPI/Python e SQLAlchemy/Alembic | A (D01) / P (SQLAlchemy/Alembic) |
| ADR-003 | Sessão opaca same-origin, Argon2id e RBAC com âmbito | P |
| ADR-004 | Transações, locks explícitos, idempotência e razão de movimentos | P |
| ADR-005 | Ficheiros imutáveis em storage privado, metadados relacionais | P |
| ADR-006 | Worker e outbox na base de dados, sem broker inicialmente | P |
| ADR-007 | Adaptadores de importação e exportação com staging | P |
| ADR-008 | Docker Compose, proxy HTTPS e ambientes isolados | A (D02, D08 Compose/dev) / V (proxy e host TI) |
| ADR-009 | GitHub privado, GHCR privado e CI/CD com promoção controlada | P/V |
| ADR-010 | Backups coordenados e recuperação testada | R/P/V |
| ADR-011 | Web responsiva, modo terminal e QR via browser | R/P/V |
| ADR-012 | Pesquisa SQL e projeções reconstruíveis | P |

Cada ADR autónomo deverá indicar contexto, opções, decisão, consequências, riscos e estado (proposto/aceite/substituído). A tabela não significa que as escolhas estão aprovadas. Registar alternativas rejeitadas e evidências quando houver validação. Reavaliar apenas com novos requisitos ou resultados de testes, evitando alterações arbitrárias de stack.

## 22. Validações técnicas pendentes e riscos

| ID | Validação | Dependência / efeito |
|---|---|---|
| AT-V01 | Propriedade do repositório, licença interna e autorização GitHub/GHCR | Bloqueia publicação de código/dados corporativos |
| AT-V02 | Host Linux/VM, capacidade, suporte Docker e responsável operacional | Bloqueia staging/produção reais |
| AT-V03 | DNS, TLS, firewall, acesso dos dois polos e acesso remoto | Bloqueia utilização nos dispositivos reais |
| AT-V04 | Browser, resolução, toque e sessão dos terminais Ubuntu | Bloqueia aceitação fabril |
| AT-V05 | Diretório/contas, política de autenticação e autorização | Bloqueia go-live |
| AT-V06 | RPO/RTO, frequência, retenção e destino de backups | Bloqueia go-live |
| AT-V07 | Amostras LM, SolidWorks e WoodTools; interface Windows autorizada | Bloqueia validação dos adaptadores específicos |
| AT-V08 | Excel seccionadora e regras de corte reais | Bloqueia uso produtivo do exportador |
| AT-V09 | Partilhas, ACL, volume e retenção dos documentos | Define storage e migração |
| AT-V10 | Etiquetas, QR, desfiamento, impressoras e impressão remota | Define identificação física e automatização |
| AT-V11 | Volumes de dados, concorrência, tempos de resposta e horários de suporte | Define dimensionamento e metas |
| AT-V12 | Piloto Lacoste, reconciliação e transição | Bloqueia migração definitiva |
| AT-V13 | Aprovação dos critérios de qualidade, permissões e regularizações de material | Bloqueia operações críticas não validadas |

Riscos principais: alcance excessivo da V1, alterações de formatos externos, baixa qualidade dos dados legados, inconsistência de material por concorrência, rede instável, armazenamento de documentos sem controlo de revisões e dependência de uma única pessoa para manter o serviço. Mitigação: fluxo vertical inicial, adaptadores isolados, testes transacionais, procedimentos de restauro, documentação e aprovação de cada gate. A infraestrutura e integração não devem depender de credenciais pessoais ou de acessos informais a sistemas de produção.

## 23. Sequência técnica e rastreabilidade

| Etapa | Entrega técnica | Referência |
|---|---|---|
| Fundação | Repo aprovado, Compose dev, CI, API, DB, auth, UI base, auditoria | PRD RNF-01–09; FS-010–012 |
| Engenharia | Projetos, biblioteca, BOM, revisão e documentos, staging de importação | FS-020, FS-030–033 |
| Preparação | Regras, percursos, libertação, lotes e exportador validado | FS-040–043 |
| Fabrico | Ledger, operações, picagens, bloqueios, ocorrências e tarefas | FS-050–064; DATA_MODEL §9–10 |
| Logística | Transferências, receções, montagem e consumo | FS-070–081 |
| Fornecimento | Volumes, packing, etiquetas e expedição | FS-090–092 |
| Instalação | Acesso móvel autorizado, instalação e encerramento | FS-100–101 |
| Piloto | Migração, treino, segurança, restauro e aceitação | PRD §9–10; FS §15–16 |

Implementar cedo o núcleo transacional de material necessário ao primeiro fluxo vertical, mesmo antes de todos os ecrãs de fabrico estarem concluídos. Dashboard, notificações, pesquisa e auditoria crescem por módulo. A prioridade e dependências de cada entrega serão decompostas no `ROADMAP.md`. Backlog: NAV, APS avançado, offline, QMS completo, custos, Teams/email, integração direta de máquinas e impressão automática após validação. QR e fichas não devem bloquear primeira entrega com picagem manual.

## 24. Revisões do documento

| Versão | Data | Alteração |
|---|---|---|
| 0.1.0 | 2026-12-05 | Primeira proposta de arquitetura baseada no PRD, especificação funcional e modelo lógico v0.1.0 |
| 0.1.1 | 2026-12-05 | Consolidação das decisões aprovadas D01–D04, D06–D08 e D10 (`docs/DECISIONS.md`): stack base e Docker Compose aprovados, ambiente local containerizado (D08), confirmação de libertação (D04), endpoints de validação de tarefas (D06), imutabilidade de revisões a partir da aprovação (D07), Excel/LM inicial (D03) e documentação independente do fornecedor de IA (D10) |

Documento seguinte: `ROADMAP.md` — backlog incremental, entregas, dependências, tarefas de implementação e critérios de conclusão. Não foi criado código da aplicação, repositório, infraestrutura ou deployment nesta fase. Além das decisões formalmente aprovadas em `docs/DECISIONS.md` (D01–D10), as restantes configurações, bibliotecas auxiliares, infraestrutura TI e integrações descritas permanecem propostas a validar.
