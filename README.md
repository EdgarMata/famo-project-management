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

- **Baseline técnica atual:** **`v0.0.1`** (tag Git anotada local na branch `main`), com `FAM-011` encerrada, componente local de `FAM-012` integrada em `main` (`6f113ea`) e fundação backend de autenticação (`FAM-013A`) implementada em branch `feat/fam-013a-authentication-backend` (`FAM-013` permanece em aberto até à conclusão de `FAM-013B`). O marco **`M1`** mantém-se em curso (`FAM-010B`, execução remota de `FAM-012`, `FAM-013B`, `FAM-014`, `FAM-015`, `FAM-016` e `FAM-017` pendentes).
- **Distinção de versões:**
  - **`v0.0.1` (baseline técnica atual):** fundação tecnológica integrada e validada (`compose.yaml`, FastAPI, PostgreSQL 16, Alembic `20261205_0001` e React/TypeScript/Vite), sem funcionalidades de negócio.
  - **`v0.1.0` (primeiro lançamento MVP planeado — M5 / `FAM-054`):** fluxo vertical operacional mínimo aprovado em **D09**. Os números `0.1.0` presentes em `backend/app/core/config.py`, `frontend/package.json` e nas tags de imagem Docker locais (`famo-backend:0.1.0-*`, `famo-frontend:0.1.0-*`) representam esta versão alvo do MVP e são mantidos sem renomeação global nesta fase.
  - **`V1` (`v1.0.0` — M9 / `FAM-090`):** produto completo com todos os incrementos posteriores (transferências, expedição, instalação, QR e adaptadores CAD).
- **Documentação:** Especificações consolidadas na versão `v0.1.1` e registo central de decisões `v0.1.0` (`D01–D10` aprovadas).
- **Validação manual e qualidade:**
  - **Validação manual `FAM-011D` pelo Product Owner:** aprovada com **7/7 critérios PASS** (aplicação operacional em `http://127.0.0.1:5173`, frontend, backend API e PostgreSQL operacionais, atualização de estado, temas claro/escuro e visibilidade da stack `famo` no Docker Desktop).
- **Testes automatizados e CI local (`FAM-012` + `FAM-013A`):** pipeline automatizado em [`scripts/ci.sh`](scripts/ci.sh) validado de ponta a ponta (repositório/segredos, `compose.yaml`, `pip check` + `39 passed` em `pytest` com os `13` testes reais PostgreSQL e separação de privilégios `famo_migrator`/`famo_app` sem skips, `npm ls`, `typecheck`, `lint`, `12 passed` em `Vitest` e build de produção); workflow [`.github/workflows/ci.yml`](.github/workflows/ci.yml) preparado localmente (**execução remota pendente de `FAM-010B`**).
- **Stack local integrada (`compose.yaml`, projeto `famo`):** PostgreSQL `16.16` (`db`), migrações Alembic one-shot (`migrate`, revisão `20261205_0002`), backend FastAPI com reload em dev (`backend`) e frontend React/Vite com HMR (`frontend`) publicado exclusivamente em `http://127.0.0.1:5173`, com separação de três roles PostgreSQL (`famo_pg_admin`, `famo_migrator` e `famo_app` sem privilégio `CREATE` em `public`).
- **Próximas tarefas previstas:** interface frontend de login e gestão de sessão (`FAM-013B`), permissões e auditoria base (`FAM-014`), evolução da interface base e modo terminal (`FAM-015`) e cadastro da estrutura fabril (`FAM-016`), além da ativação do repositório remoto privado e execução remota do GitHub Actions (`FAM-010B`/`FAM-005`), amostras reais LM/otimizador (`FAM-002`/`FAM-003`) e infraestrutura TI/piloto (`FAM-001`, `FAM-004`–`FAM-006`). O registo de dívida técnica encontra-se em [`docs/ROADMAP.md`](docs/ROADMAP.md).

---

## Documentação de referência

O manual de utilizador está em [`frontend/src/help/manual/`](frontend/src/help/manual/) e é apresentado numa página própria através do ícone de ajuda junto ao botão do tema. Os tópicos são ficheiros Markdown versionados com o código; o visualizador suporta títulos, parágrafos, listas, texto a negrito, código em linha, ligações e imagens. Use apenas exemplos e imagens sintéticos.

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
| `mailpit` | Mailpit | `famo_app_net` | **`127.0.0.1:8025`** | Caixa de captura local dos convites. A porta SMTP não é publicada. |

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

### 5. CI local e testes automatizados (`scripts/ci.sh` — `FAM-012`)

O processo centralizado de qualidade corre sequencialmente em containers Docker através de [`scripts/ci.sh`](scripts/ci.sh), sem exigir working tree limpa, sem criar `node_modules/` ou `.venv/` no WSL e sem afetar a stack permanente `famo` nem os seus volumes.

```bash
# Execução completa (obrigatória antes de integrar em main)
./scripts/ci.sh

# Validação focada durante o desenvolvimento
./scripts/ci.sh --backend
./scripts/ci.sh --frontend

# Ajuda e opções suportadas
./scripts/ci.sh --help
```

- **Pré-requisitos:** Bash, Docker Engine, Docker Compose, Git e Python 3 com `PyYAML` (sem instalar Python de projeto nem Node.js no anfitrião).
- **Etapas executadas no modo completo:**
  1. **Validação do repositório (`~0s`):** ficheiros essenciais, ausência de `node_modules`/`.venv` no anfitrião, `git diff --check` / `--cached --check`, regras `.gitignore`, ausência de ficheiros proibidos no índice/Git (preservando `.env.example` e `fixtures/synthetic/`), pesquisa defensiva de padrões conhecidos de segredos sem imprimir conteúdos e validação estrutural de [`.github/workflows/ci.yml`](.github/workflows/ci.yml). *(A pesquisa por padrões é uma defesa base e não substitui revisão nem garantia absoluta.)*
  2. **Validação Docker Compose (`~2s`):** verificação fail-fast sem `.env`, validação `docker compose config -q` com credenciais sintéticas temporárias (sem imprimir segredos) e verificação estrutural dos serviços, da publicação do frontend em `127.0.0.1`, da rede interna `famo_db_net` e das condições `depends_on`.
  3. **Backend CI (`~56s` em cache):** `pip check` e suite `pytest` completa contra uma instância PostgreSQL 16 descartável (rede `--internal`, volume descartável dedicado, credenciais sintéticas efémeras e zero portas publicadas), com validação JUnit que falha imediatamente caso algum teste obrigatório de integração PostgreSQL seja `skipped` ou haja skips inesperados.
  4. **Frontend CI (`~40s` em cache):** `npm ls --depth=0`, `npm run typecheck`, `npm run lint`, `npm run test` (Vitest com `--pool=threads --no-file-parallelism --maxWorkers=1` para estabilidade em HDD) e `npm run build` (bundle de produção em `tmpfs` `/app/dist`).
- **Estratégia de builds e cache:** cada etapa verifica o hash SHA-256 dos ficheiros de dependências (`Dockerfile` + lockfiles) contra a etiqueta `famo.ci.deps_sha256` da imagem local (`famo-backend:0.1.0-dev` / `famo-frontend:0.1.0-dev`). Quando apenas o código fonte muda, as imagens são reutilizadas instantaneamente e o código atual do workspace é montado em modo read-only; quando um `Dockerfile` ou lockfile muda, o script reconstrói automaticamente a imagem com cache BuildKit (executando `pip install` ou `npm ci` sem `--legacy-peer-deps`).
- **Gestão de recursos temporários e falhas:** todos os containers, volumes e redes descartáveis recebem as etiquetas `famo.ci.managed=true` e `famo.ci.run_id=<id>`, sendo removidos automaticamente por `trap cleanup EXIT INT TERM` (em sucesso, falha, timeout ou interrupção), sem nunca executar `docker prune` nem tocar em `famo_famo_*`, `.env` ou `ollama`. Qualquer falha produz código de saída diferente de zero.
- **Tempos observados (estação local com Docker em HDD `D:`):** execução completa com cache `~98s` (`repo: 0s`, `compose: 2s`, `backend: 56s`, `frontend: 40s`); primeira etiquetagem/rebuild em cache `~100–120s` por imagem.
- **GitHub Actions ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)):** preparado e validado estruturalmente para `pull_request` e `push` em `main` com `permissions: contents: read`, reutilizando diretamente `./scripts/ci.sh`. **Execução remota pendente de `FAM-010B`** (repositório privado ainda não autorizado; sem deployment nem GHCR).

### 6. Recuperação perante indisponibilidade da base de dados

- Se o serviço `db` parar temporariamente (`docker compose stop db`), o `backend` mantém-se ativo (`GET /health` → `HTTP 200`), `GET /ready` devolve `HTTP 503` (`database: unavailable`) sem expor credenciais e o `frontend` mantém-se acessível apresentando o estado real.
- Ao reiniciar `db` (`docker compose start db`), o backend recupera automaticamente a ligação (`pool_pre_ping=True`) e `GET /ready` regressa a `HTTP 200` sem reiniciar o backend.

### 7. Autenticação backend e sessões persistentes (`FAM-013A`)

A fundação backend de autenticação reside no módulo `backend/app/modules/identity/` e na migração Alembic **`20261205_0002`** (criada pela role `famo_migrator`; operada em runtime pela role `famo_app` sem privilégios DDL). A interface frontend de login fica reservada para **`FAM-013B`**.

- **Modelo de dados (`DATA_MODEL.md §4`):**
  - `user_account`: `id` (UUID), `username` (único, normalizado NFKC/trim/minúsculas `^[a-z0-9][a-z0-9._-]{2,63}$`, sem exigir email), `display_name`, `password_hash` (Argon2id PHC), `active`, `created_at`, `updated_at`, `last_login_at`.
  - `auth_session`: `id` (UUID), `user_id` (FK `ON DELETE RESTRICT`), `token_digest` (único, SHA-256 hex de 64 caracteres — o token opaco nunca é persistido em claro), `created_at`, `expires_at`, `last_seen_at`, `revoked_at`. *(A FK opcional `terminal_id` será adicionada em `FAM-016`.)*
- **Hashing e política de palavras-passe:**
  - `Argon2id` via `argon2-cffi==25.1.0` (`time_cost=3`, `memory_cost=65536` / 64 MiB, `parallelism=2`, `hash_len=32`, `salt_len=16`) com rehash transparente no login quando os parâmetros evoluem e verificação dummy de custo equivalente para contas inexistentes.
  - Política (alinhada com NIST/OWASP para autenticação sem MFA): mínimo `12` caracteres, suporte a frases-passe longas até `128` caracteres (rejeição explícita acima do limite, sem truncagem silenciosa), sem regras arbitrárias de composição, rejeitando strings em branco, bytes nulos, caracteres de controlo e igualdade com `username`.
- **Sessões e cookies:**
  - Tokens opacos de 256 bits (`secrets.token_urlsafe(32)`), transmitidos apenas no cookie `famo_session` com `HttpOnly=true`, `SameSite=lax`, `Path=/` e `Secure=true` obrigatório em `staging`/`production` (a configuração falha no arranque se `AUTH_COOKIE_SECURE=false` nesses ambientes; a exceção HTTP `false` é permitida apenas em desenvolvimento local/testes).
  - Validade absoluta configurável (`SESSION_TTL_MINUTES=480`), expiração por inatividade (`SESSION_IDLE_TIMEOUT_MINUTES=60`), atualização de atividade com throttle (`SESSION_TOUCH_INTERVAL_SECONDS=60`), rotação de identificador no login, revogação no logout e invalidação imediata ao desativar `user_account.active`. Sem «Lembrar-me», sem `localStorage` e sem JWT.
- **Proteção CSRF e contrato para `FAM-013B`:**
  - Defesa em profundidade sem CORS permissivo: validação de `Origin`/`Referer` contra `AUTH_TRUSTED_ORIGINS` (e same-origin) + token double-submit (`famo_csrf` cookie + cabeçalho `X-CSRF-Token`, comparado em tempo constante) em todos os pedidos que alteram estado (`POST /api/v1/auth/login`, `POST /api/v1/auth/logout` e futuras mutações via dependência `require_csrf`).
  - **Fluxo esperado no frontend (`FAM-013B`):** utilizar pedidos same-origin para `/api/v1/auth/*` com `credentials: 'same-origin'`; obter token inicial em `GET /api/v1/auth/csrf`; enviar o valor no cabeçalho `X-CSRF-Token` em `login`, `logout` e futuras mutações; atualizar o token lendo o cookie `famo_csrf` após rotação no `login`/`logout`; nunca guardar credenciais ou tokens em `localStorage`; tratar `401` (sessão expirada/inválida), `403` (`csrf_failed`) e `429` (`rate_limit_exceeded` + `Retry-After`).
- **Limitação de tentativas de login:**
  - `LoginRateLimiter` em memória (janela deslizante configurável `300s`: máximo `5` falhas por par `(client_ip, username)` e `20` falhas globais por `client_ip`), devolvendo `HTTP 429` com `Retry-After`, sem permitir bloqueio global permanente de uma conta por terceiros noutro IP.
  - *Limitação conhecida:* estado mantido em memória num único processo (não partilhado entre múltiplos workers Uvicorn nem persistido entre reinícios; em produção multi-worker deverá evoluir para coordenação partilhada ou proteção no reverse proxy autorizado).
- **Endpoints de autenticação (`/api/v1/auth/*`, `Cache-Control: no-store`):**
  - `GET /api/v1/auth/csrf` — emite/reutiliza token CSRF no cookie `famo_csrf` e devolve `{"csrf_token": "..."}`.
  - `POST /api/v1/auth/login` — valida CSRF, rate limit e credenciais (mensagens genéricas `401 invalid_credentials` sem enumeração), cria sessão e define cookie `HttpOnly`.
  - `GET /api/v1/auth/me` — valida sessão ativa e devolve identificação pública do utilizador e metadados não sensíveis da sessão.
  - `POST /api/v1/auth/logout` — valida CSRF, revoga sessão ativa, limpa o cookie de sessão e devolve `{"status": "logged_out"}` de forma previsível.
  - Dependências reutilizáveis para futuros endpoints protegidos: `get_current_session`, `get_current_user` e `require_csrf`.
- **Criação inicial controlada de utilizadores (CLI local, sem contas fixas):**
  ```bash
  # Executar de forma interativa (solicita palavra-passe via getpass, nunca na linha de comandos)
  docker compose exec -it backend python -m app.cli create-user
  ```

### 8. Administração e convites (`FAM-014`)

Em desenvolvimento, o Compose serve a aplicação em `http://127.0.0.1:5173` e a caixa Mailpit em `http://127.0.0.1:8025`. O SMTP de captura é interno e as mensagens ficam na caixa local. Com uma conta superadmin, abra **Administração**, envie um convite a um endereço sintético (por exemplo, no domínio `example.test`) e abra a ligação na caixa Mailpit num perfil sem sessão.

A pessoa convidada escolhe um nome de utilizador disponível e define a sua palavra-passe. A ligação é válida por 24 horas. Só o envio do formulário consome o convite e cria uma conta Operador sem âmbito atribuído. Reenviar invalida a ligação anterior. Um endereço já registado nos convites usa a ação **Reenviar**, enquanto um convite aceite fica encerrado.

Em **Administração → Utilizadores → Criar utilizador**, o Superadmin pode criar uma conta sem envio de e-mail, definindo um endereço e uma palavra-passe temporária para entregar diretamente à pessoa. A conta inicia-se como Operador sem âmbito; os perfis e âmbitos são atribuídos em **Editar acessos**. No primeiro login pelo e-mail, a pessoa deve definir uma palavra-passe diferente antes de aceder aos módulos. O criador e a data de criação ficam registados; a migração `20261218_0013` preserva as contas anteriores.

Com a migração `20261218_0014`, **Apagar** em **Convites** está disponível apenas para convites expirados. Confirme o endereço antes de apagar. Em **Utilizadores**, use **Desativar** para terminar todas as sessões e bloquear novos acessos. **Reativar** exige novo login. O botão **Apagar** só aparece nas contas sem atividade nem histórico a preservar e permite eliminá-las definitivamente. As ações são exclusivas do Superadmin e ficam registadas em `audit_event`. A conta da sessão atual está protegida.

Para testar falhas no WSL, pare apenas a caixa com `docker compose -p famo stop mailpit` e envie um convite sintético. Confirme **Falha de envio**, volte a iniciar a caixa com `docker compose -p famo start mailpit` e use **Reenviar**. A lista de convites regista a aceitação pelo SMTP, sem confirmação de entrega pelo destinatário.

Na validação real, configure `SMTP_PASSWORD` no ficheiro privado `/opt/famo-production/compose.env` do VPS, com permissões `600`. Em `compose.production.yaml`, passe esta variável ao ambiente do serviço `backend`, juntamente com `INVITE_MAIL_MODE=smtp`, `INVITE_PUBLIC_URL=https://projects.famo.live`, `SMTP_HOST=smtp.hostinger.com`, `SMTP_PORT=465` e `SMTP_USERNAME=convites@famo.live`. A ligação usa TLS implícito e o remetente é **FAMO — Gestão de Projetos** <convites@famo.live>. Mantenha a origem pública na configuração CSRF da instalação.

### Detalhes técnicos das camadas (referência)

- **Backend (`FAM-011A`, `FAM-011C`, `FAM-013A`):** `Python 3.13.18` (`python:3.13-slim`), `FastAPI 0.165.1`, `SQLAlchemy 2.1.10` (síncrono), `Psycopg 3.3.9`, `Alembic 1.20.1`, `argon2-cffi 25.1.0`, utilizador não-root `famo` (UID `10001`). Endpoints: `/` (identificação), `/health` (liveness), `/ready` (readiness real `SELECT 1`), `/api/v1/auth/{csrf,login,me,logout}`, `/docs` e `/openapi.json` (em dev).
- **Frontend (`FAM-011B` + `FAM-011C`):** `Node v24.23.0` (`node:24-alpine`), `React 19.3.1`, `TypeScript 5.9.3` (`strict`), `Vite 8.4.1`, `Vitest 5.1.2`, `ESLint 10.16.0`, design tokens `#0e2b22` / `#0e5a43` / `#eef1ee`, fontes locais `IBM Plex Sans` e `IBM Plex Mono` (`@fontsource`, SIL OFL-1.1), temas claro/escuro persistidos em `localStorage` (`famo-theme`).
- **Limitações conhecidas:** interface frontend de login pendente (`FAM-013B`), RBAC e auditoria persistente pendentes (`FAM-014`), sem módulos de negócio (`M2–M4`), rate limiter de login limitado a processo único, sem proxy Nginx/TLS nem gestão corporativa de segredos ou backups de produção (`FAM-017`/`M5`), validação interativa de HMR em browser real pendente, tempos de build/inicialização em `D:` condicionados por HDD mecânico e espaço livre reduzido em `C:` (ver registo completo de dívida técnica em [`docs/ROADMAP.md`](docs/ROADMAP.md)).

### 9. Permissões do piloto (FAM-006)

- Em **Administração → Utilizadores → Polos dos projetos**, associe o polo à loja do piloto. Em **Editar acessos**, acrescente uma atribuição por projeto, polo ou setor conforme o perfil. Para a produção, o piloto apresenta as operações existentes das lojas que estejam em **Em produção** e tenham polo atribuído.
- Em **Administração → Permissões**, guarde as alterações à matriz e consulte o autor e a data em **Alterações recentes**. A coluna Superadmin tem acesso global protegido. Os outros perfis usam a matriz e os âmbitos atribuídos. A gestão de acessos e a cópia completa ficam reservadas ao superadmin.
- O Superadmin usa **Fabrico → Loja → Artigo → Gerir picagens** ou abre a célula do setor. Nas lojas com polo atribuído e em **Em produção**, pode registar, sinalizar, corrigir ou anular picagens. A sinalização, a correção e a anulação exigem motivo. Em **Produção**, selecionar uma loja dá acesso ao CSV de corte elegível, além da lista consolidada e da exportação Excel.
- O Gabinete Técnico edita os metadados dos artigos em preparação quando todos os projetos que os usam estão no âmbito atribuído. Em **Fabrico**, o operador regista novos componentes ou sinaliza o erro de uma picagem própria. O responsável corrige ou anula com motivo. A exportação em **Produção** usa apenas as linhas de corte autorizadas, em CSV.
- A validação formal de revisões, a libertação, as prioridades persistidas e o fluxo de bloqueio e retoma aparecem na matriz como fluxos por implementar. A associação do polo usa a loja existente e não executa uma libertação formal.

### 10. Gamas operatórias e polos

Em **Definições → Gamas operatórias**, o Superadmin gere a ordem das operações, os polos elegíveis, as gamas reutilizáveis e as regras por material, orlas, CNC e quantidade do conjunto. Na ficha do artigo, a seleção de uma gama copia os passos para a peça ou o conjunto. Editar o modelo reutilizável não reescreve essas utilizações. Arquive uma gama usada para a retirar de novas escolhas.

A Biblioteca mantém a pré-visualização e permite preencher só as gamas vazias ou confirmar a substituição. A aplicação individual e as importações que já calculavam gamas usam as regras das Definições. A importação direta de listas de corte conserva as gamas explícitas do ficheiro.

Em **Fabrico → Gerir picagens**, escolha o polo da operação quando houver mais de um elegível. Uma operação pendente aparece sem ações de picagem até à atribuição. O polo de um trabalho com picagens fica registado para preservar a localização histórica. Use os filtros por polo e setor em **Fabrico** e **Produção** para consultar as filas. Inicialmente, Montagem e Embalagem admitem os polos 1 e 2. As restantes operações do catálogo inicial destinam-se ao Polo 2.
