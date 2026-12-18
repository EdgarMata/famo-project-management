# AGENTS.md — Regras Permanentes de Desenvolvimento

Estas instruções aplicam-se de forma permanente a qualquer agente de desenvolvimento assistido por IA (Gemini, Antigravity, Codex ou outro) que opere neste repositório. A documentação e os processos do projeto são mantidos **independentes do fornecedor de IA** (decisão **D10**).

> **Integração no workspace:** Este ficheiro na raiz do repositório é descoberto e carregado automaticamente pelo Antigravity como regra de diretório sempre ativa (bem como por outros agentes compatíveis com `AGENTS.md`), mantendo uma única fonte de verdade sem ficheiros duplicados.

---

## 1. Governação

- **Autoridade de produto:** O Product Owner aprova formalmente as decisões funcionais, prioridades e alterações de âmbito.
- **Documentação como referência:** Os documentos em `docs/` (`PRD.md`, `FUNCTIONAL_SPEC.md`, `DATA_MODEL.md`, `TECHNICAL_ARCHITECTURE.md`, `ROADMAP.md` e `DECISIONS.md`) constituem a referência normativa do desenvolvimento.
- **Registo central de decisões:** `docs/DECISIONS.md` é a fonte de verdade para decisões formalmente aprovadas (`D01–D10` e seguintes). Não assumir como aprovadas propostas ou validações marcadas como pendentes.
- **Sequência de execução:** `docs/ROADMAP.md` define a sequência de marcos (`M0–M9`) e dependências.
- **Identificação de tarefas:** Cada tarefa executada deve possuir um identificador explícito **`FAM-XXX`**.
- **Paragem controlada:** Terminar após concluir a tarefa atribuída e apresentar o relatório final; **não iniciar automaticamente tarefas posteriores**.
- **Controlo de âmbito:** Não alterar o âmbito aprovado, invariantes de domínio ou regras funcionais sem autorização explícita e atualização documental correspondente.

---

## 2. Desenvolvimento

- **Foco no MVP `v0.1.0`:** Priorizar o fluxo vertical do MVP aprovado (**D09**: projetos → engenharia/BOM/revisões → importação de um formato Excel/LM validado segundo **D03** → libertação → corte → picagens e ocorrências/tarefas/refabrico), sem eliminar requisitos da V1 completa.
- **Simplicidade disciplinada:** Evitar complexidade prematura (sem microserviços, brokers externos, abstrações vazias ou otimizações não justificadas).
- **Arquitetura e stack aprovadas:** Respeitar o monólito modular com Docker Compose (**D02**) e a stack React + TypeScript + Vite, Python + FastAPI e PostgreSQL (**D01**).
- **Regras de domínio obrigatórias:**
  - Libertação para fabrico só é confirmada quando necessidades e operações elegíveis estiverem criadas e disponíveis (**D04**).
  - Operação «parcialmente concluída» é condição derivada das quantidades realizadas, sem estado persistido redundante (**D05**).
  - Tarefas incluem explicitamente o estado «A validar» (`awaiting_validation`), com transições e permissões controladas (**D06**).
  - Conteúdo técnico de revisões é imutável a partir da aprovação (`approved`), independentemente de já ter sido libertado; alterações posteriores exigem nova revisão (**D07**).
- **Execução containerizada:** Utilizar Python e Node.js principalmente em containers no ambiente local (**D08**).
- **Reprodutibilidade:** Garantir versões fixadas e reproduzíveis das dependências e imagens base (lockfiles versionados).
- **Qualidade, testes e CI centralizado (`./scripts/ci.sh`):**
  - Implementar testes automatizados adequados para todas as alterações funcionais; **nunca ocultar, ignorar ou mascarar falhas de testes**.
  - Durante a implementação, validar de forma focada com `./scripts/ci.sh --backend` ou `./scripts/ci.sh --frontend` (ver detalhes operacionais em `README.md`).
  - Antes de qualquer integração na branch `main`, executar obrigatoriamente a validação completa com `./scripts/ci.sh`.
  - Identificar e fundamentar explicitamente quaisquer testes `skipped`; qualquer skip inesperado dos testes obrigatórios de integração PostgreSQL constitui falha de CI.
  - Reportar sempre o resultado real obtido no CI no relatório final da tarefa.
- **Disciplina de alterações:** Evitar alterações fora do âmbito da tarefa atual e não introduzir dependências desnecessárias.

---

## 3. Segurança e Isolamento

- **Zero segredos no Git:** Nunca incluir palavras-passe, tokens, chaves privadas, certificados, cookies ou ficheiros `.env` reais no repositório nem em logs.
- **Proteção de dados reais:** Nunca transmitir, carregar ou versionar dados reais da FAMO (desenhos, listas de materiais, clientes, projetos industriais ou ficheiros de fábrica) sem autorização formal.
- **Dados sintéticos:** Utilizar exclusivamente dados sintéticos e fixtures fictícias durante o desenvolvimento e testes locais/CI.
- **Isolamento de projetos:** **Não aceder aos projetos MyMachines** nem a quaisquer outros projetos fora deste workspace; **não reutilizar credenciais, tokens, repositórios, servidores ou configurações MyMachines**.
- **Preservação de serviços existentes:** Não parar, reiniciar, remover ou modificar serviços Docker existentes no anfitrião (incluindo o container `ollama`) nem executar `docker system prune` sem autorização.
- **Higiene pós-deploy na VPS (`/opt/famo-production`):** Após confirmar que um deploy em produção está estável e saudável:
  - Remover artefactos temporários de ensaio/build (`rehearsal.tar.gpg*`, `rehearsal.recovery-point.txt`, `source/`, `source.tar.gz`) e manter em `/opt/famo-production/backups/` apenas os **3 últimos backups `pre-migration.tar.gpg`** (mais a cópia inicial de arranque `postgres-20261212T170240Z.tar.gpg`). Verificar sempre os mounts ativos dos containers antes de remover qualquer diretório (ex.: `/ops/backend.py`).
  - Remover seletivamente imagens Docker `famo-production-{backend,frontend}:*` obsoletas e containers `famo-production-migrate-*` parados, mantendo apenas as imagens em produção, o par de rollback da versão atual e qualquer imagem em uso por containers ativos — **nunca** executar `docker system prune` global nem tocar em serviços vizinhos.
- **Higiene do ambiente local de desenvolvimento:** Manter ativo apenas o stack local principal (`famo-*`, porta `5173`). Sempre que for levantado um stack Compose temporário/isolado de ensaio (ex.: `famo-fam014`, `famo-tipos` ou similar), assim que deixar de ser necessário deve ser **desligado e apagado** por completo (`docker compose -p <projeto> down -v`, mais remoção de imagens temporárias desse ensaio), sem nunca tocar em outros projetos no anfitrião.
- **Operações controladas:** Não executar operações destrutivas, alterações de configuração global (Windows/WSL/Docker), deployments ou publicações de código/documentação em repositórios externos sem autorização explícita.

---

## 4. Regras de Git

- **Branch principal:** `main`.
- **Branches de desenvolvimento:** Criar branches de trabalho associadas ao identificador da tarefa (ex.: `fam-011-bootstrap-compose`).
- **Mensagens de commit:** Commits claros e descritivos com referência explícita ao identificador `FAM-XXX` (ex.: `FAM-011: configurar bootstrap Docker Compose`).
- **Proteção do histórico:** Nunca efetuar `force push` nem reescrever histórico (`rebase`, `reset --hard`, `amend` publicado) sem autorização explícita.
- **Controlo de remotos:** Não configurar repositórios remotos nem efetuar `push` sem autorização expressa.
- **Identidade Git:** Não alterar a configuração global do Git; utilizar identidade local do projeto apenas após confirmação formal.

---

## 5. Relatório de Conclusão Obrigatório

Todas as tarefas devem terminar com um relatório estruturado (em português de Portugal) contendo obrigatoriamente as dez secções seguintes e o estado final:

1. **Resumo da implementação.**
2. **Ficheiros criados.**
3. **Ficheiros modificados.**
4. **Testes executados.**
5. **Resultados dos testes.**
6. **Critérios de aceitação.**
7. **Decisões tomadas durante a implementação.**
8. **Problemas ou riscos identificados.**
9. **Estado Git.**
10. **Próxima tarefa recomendada.**

**Estado final:** `PASS`, `WARNING` ou `BLOCKED`.
