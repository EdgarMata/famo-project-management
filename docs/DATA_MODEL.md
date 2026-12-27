# FAMO — Gestão de Projetos
## Data Model — Modelo lógico de dados

| Campo | Valor |
|---|---|
| Versão | 0.1.1 |
| Estado | Draft — decisões D01–D10 consolidadas; restantes validações pendentes |
| Data | 2026-12-05 |
| Classificação | Interno — confidencial |
| Referências | `PRD.md` v0.1.1; `FUNCTIONAL_SPEC.md` v0.1.1; `DECISIONS.md` (D01–D10) |
| Destino proposto | `docs/DATA_MODEL.md` |

## 1. Finalidade e decisões de modelação

Este documento traduz os requisitos funcionais num modelo lógico relacional. Não é uma migração SQL nem substitui a especificação de infraestrutura ou ORM. Conforme decisão aprovada **D01** (`docs/DECISIONS.md`), o motor relacional de destino é **PostgreSQL**; todas as restantes escolhas detalhadas de implementação aqui apresentadas mantêm-se propostas, salvo requisitos explicitamente confirmados nos documentos de origem ou decisões aprovadas em `DECISIONS.md`. Os nomes de tabelas e campos são em inglês, em snake_case; os textos apresentados aos utilizadores serão em português.

A aplicação distingue cinco estruturas que não devem ser confundidas:

1. Projeto e zonas: onde e em que quantidade se fornece mobiliário.
2. Biblioteca e revisões: o que constitui tecnicamente cada produto.
3. Necessidades e ordens: o que deve ser produzido para uma encomenda concreta.
4. Material físico: onde está, em que etapa se encontra, e se está disponível, reservado, consumido ou rejeitado.
5. Logística e fornecimento: que conteúdo foi embalado, carregado, expedido e instalado.

Uma alteração de biblioteca não altera retroativamente uma necessidade libertada. Uma picagem não é uma expedição. Uma exportação não comprova fabrico. Uma transferência não cria material novo. Uma embalagem não aumenta a quantidade física.

## 2. Convenções

- PK: chave primária; FK: chave estrangeira; UQ: restrição de unicidade; ? = opcional. Cada entidade tem `id` (identificador opaco e imutável, UUID recomendado), salvo tabelas de associação com chave composta.
- Campos de auditoria comuns: `created_at`, `created_by`, `updated_at`, `updated_by`, quando aplicável. Eventos imutáveis têm `occurred_at`, `recorded_at`, `actor_id`.
- Datas operacionais sem hora usam DATE; instantes usam timestamps com fuso, guardados em UTC e apresentados em Europe/Lisbon. Datas previstas e reais são distintas.
- Quantidades e dimensões usam decimal de precisão fixa; nunca float para saldos. Quantidades em unidades discretas exigem inteiros. Dimensões normalizadas em mm e peso em kg; unidade explicitada nos dados de origem. Precisão e escalas finais dependem das amostras reais.
- Códigos humanos (projeto, referência, transferência, volume) não substituem PK. Normalização de maiúsculas/espaços proposta, sem destruir o valor original.
- Estados usam códigos estáveis; tradução na interface. Não usar estado livre textual para invariantes críticas.
- Arquivo lógico de dados mestres; eventos, revisões usadas e documentos de produção preservados. FK com restrição de eliminação onde existe histórico. Cascata apenas em dados temporários ou filhos de rascunho sem referências.
- Campos derivados não são fonte de verdade. Projeções e caches de progresso podem ser reconstruídos.

## 3. Mapa conceptual

```mermaid
erDiagram
    PROJECT ||--o{ PROJECT_NODE : contains
    PROJECT_NODE ||--o{ PROJECT_NODE : parent
    PROJECT_NODE ||--o{ PROJECT_ITEM : requests
    ITEM ||--o{ ITEM_REVISION : versions
    ITEM_REVISION ||--o{ BOM_LINE : parent
    ITEM_REVISION ||--o{ BOM_LINE : child
    PROJECT_ITEM ||--o{ RELEASE_LINE : releases
    ITEM_REVISION ||--o{ RELEASE_LINE : pins
    RELEASE ||--o{ RELEASE_LINE : groups
    RELEASE_LINE ||--o{ REQUIREMENT : explodes
    REQUIREMENT ||--o{ WORK_OPERATION : routes
    WORK_OPERATION ||--o{ PRODUCTION_EVENT : records
    REQUIREMENT ||--o{ MATERIAL_BUCKET : tracks
    MATERIAL_BUCKET ||--o{ MATERIAL_POSTING : ledger
    TRANSFER ||--o{ TRANSFER_LINE : contains
    TRANSFER_LINE ||--o{ RECEIPT_LINE : receives
    VOLUME ||--o{ VOLUME_CONTENT : packs
    SHIPMENT ||--o{ SHIPMENT_VOLUME : includes
    VOLUME ||--o{ SHIPMENT_VOLUME : allocated
    PROJECT ||--o{ ISSUE : reports
    ISSUE ||--o{ TASK : resolves
```

Diagrama simplificado: as relações completas e restrições constam das secções seguintes. As associações entre volumes, necessidades e unidades de fornecimento são explícitas; não são resolvidas apenas por referência textual.

## 4. Identidade e estrutura fabril (FS-010–012, FS-040)

| Entidade | Campos principais e relações |
|---|---|
| `user_account` | username UQ, email? UQ, password_hash, display_name, active, must_change_password, created_by? FK → user_account, created_at, last_login_at? |
| `role` | code UQ, name, active |
| `permission` | code UQ, description |
| `user_role` | user_id FK, role_id FK; PK composta |
| `role_permission` | role_id FK, permission_id FK; PK composta |
| `site` | code UQ, name, specialization?, active |
| `department` | site_id FK, code, name; UQ(site_id, code) |
| `workstation` | department_id FK, code, name, kind (machine/manual), active |
| `operation_type` | code UQ, name, active |
| `operation_capability` | workstation_id FK, operation_type_id FK; UQ do par |
| `terminal` | code UQ, workstation_id? FK, department_id FK, mode, active, last_seen_at? |
| `user_scope` | user_id FK, project_id? FK, site_id? FK, department_id? FK; âmbito autorizado proposto |
| `auth_session` | user_id FK, terminal_id? FK, token_digest, expires_at, revoked_at? |

Polo 1 (metais) e Polo 2 (madeiras) são registos iniciais, não constantes espalhadas no código. A montagem pode ocorrer em ambos. O terminal identifica o contexto, nunca substitui a identificação individual. A estação e o departamento devem pertencer ao mesmo polo. Não armazenar palavras-passe em texto simples. O mecanismo de hash, sessões e política de acesso será definido na arquitetura.

Nas contas de criação direta, `created_by` identifica o Superadmin e `created_at` regista a data da criação; `must_change_password` mantém a restrição até à atualização atómica do hash e rotação das sessões. O e-mail é normalizado e único quando disponível; contas anteriores sem e-mail permanecem válidas.

## 5. Projetos e estrutura de entrega (FS-020)

| Entidade | Campos principais e relações |
|---|---|
| `project_type` | code UQ, name, active |
| `customer` | code?, name, external_ref?; cadastro interno mínimo, não ERP |
| `project` | code UQ, name, project_type_id FK, customer_id? FK, owner_id FK, received_date, priority, administrative_status, installation_required, notes? |
| `project_node` | project_id FK, parent_id? FK, name, code?, sort_order, installation_override?, destination_id? FK |
| `destination` | project_id FK, label, address fields?, contact_details? |
| `project_item` | project_node_id FK, item_id FK, target_revision_id? FK, requested_qty, uom_id FK, supply_mode, assembly_site_preference_id? FK, priority_override?, installation_override? |
| `project_milestone` | project_id FK, project_node_id? FK, project_item_id? FK, kind, planned_at, actual_at?, status, owner_id? FK |
| `project_document` | project_id FK, project_node_id? FK, document_version_id FK |

Cada projeto tem um nó raiz único, com parent_id nulo; os artigos associados diretamente ao projeto apontam para essa raiz. Os restantes nós têm pai do mesmo projeto. Não permitir ciclos. Uma referência pode ocorrer em diversas linhas e zonas. Não impor unicidade global de artigo dentro do projeto: ocorrências distintas podem ter prazos, quantidades ou modalidades diferentes.

`installation_override` é tri-state: herdar, sim, não. A possibilidade de configuração por zona é proposta. `supply_mode`: assembled, partially_assembled, flat_pack, individual_component (quatro modalidades confirmadas). Uma mudança operacional depois de libertação exige avaliação de impacto, nunca mutação silenciosa do trabalho histórico.

## 6. Biblioteca, BOM e revisões (FS-030–033)

| Entidade | Campos principais e relações |
|---|---|
| `uom` | code UQ, dimension, is_discrete, scale |
| `material` | code UQ, description, family, base_thickness_mm?, active |
| `material_export_code` | material_id FK, export_profile_id FK, external_code, valid_from, valid_to? |
| `item` | reference, scope (global/project), project_id? FK, kind, active, derived_from_item_id? FK |
| `item_revision` | item_id FK, revision_code, status, description, uom_id FK, approved_by?, approved_at?, supersedes_id? FK; UQ(item_id, revision_code) |
| `revision_manufacturing_spec` | revision_id PK/FK, material_id? FK, sourcing_kind, final_length_mm?, final_width_mm?, final_thickness_mm?, cut_length_mm?, cut_width_mm?, cut_thickness_mm?, grain_direction?, finish?, cnc_required? |
| `edge_spec` | revision_id FK, edge_position (C1,C2,L1,L2), edge_material_id? FK, applied, thickness_mm?; UQ(revision_id, edge_position) |
| `bom_line` | parent_revision_id FK, child_revision_id FK, position, qty_per_parent, uom_id FK, notes?, optional_flag; UQ(parent_revision_id, position) |
| `document` | logical_code, document_type, title |
| `document_version` | document_id FK, version_code, blob_id FK, original_filename, mime_type, created_at; UQ(document_id, version_code) |
| `file_blob` | storage_key UQ, sha256, size_bytes, media_type |
| `revision_document` | revision_id FK, document_version_id FK, usage (drawing, CNC, LM, thumbnail, other); UQ do conjunto |

Âmbito global exige project_id nulo; âmbito específico exige project_id preenchido. Unicidade de referência por âmbito: índice único para referências globais e índice único (project_id, referência) para específicas. Referências homónimas entre âmbitos não são automaticamente equivalentes. Validar também que uma BOM não referencia componentes privados de outro projeto sem mecanismo autorizado. Promoção ou cópia de variante preserva genealogia e requer autorização (proposta).

A BOM é um grafo dirigido acíclico de revisões. O mesmo filho pode aparecer em vários pais ou posições; não deduplicar linhas pela referência. A explosão percorre cada caminho e multiplica quantidades. Conforme decisão aprovada **D07**, o conteúdo técnico de uma revisão torna-se **imutável a partir da aprovação (`approved`)**, independentemente de já ter sido libertada ou utilizada em produção, abrangendo especificação de fabrico (`revision_manufacturing_spec`), orlas (`edge_spec`), BOM (`bom_line`) e associações documentais (`revision_document`); qualquer alteração técnica posterior exige uma nova revisão (`supersedes_id`). Uma revisão obsoleta permanece consultável. A versão do programa CNC é um documento versionado, não um caminho mutável.

Na compatibilidade Lacoste, uma linha de projeto guarda o identificador da revisão técnica aprovada que lhe foi associada. Para uma linha sem aprovação comprovada, a migração preserva o conteúdo técnico disponível nessa altura numa captura imutável. Uma linha criada sem revisão aprovada recebe a mesma indicação ao ser associada ao artigo. A captura guarda os desenhos existentes por ID e é incluída com os anexos na cópia ZIP da aplicação. Uma referência já removida e sem conteúdo técnico recuperável mantém a linha e o seu histórico.

### Implementação da BOM na FAM-022

A migração Alembic `20261223_0018` acrescenta `bom_version` a `catalog_article_revision` e cria `catalog_bom_line`. As revisões existentes começam sem uma árvore gravada. A lista de corte `catalog_component`, incluindo medidas finais e de corte, continua independente. Reverter para `20261222_0017` elimina as árvores e os contadores. Para recuperar essas estruturas, restaurar a cópia PostgreSQL anterior à reversão com o esquema correspondente.

- A chave de uma ocorrência é o par `(revision_id, id)`. O UUID mantém-se ao mover a linha e ao copiar a revisão. A FK composta para o pai limita a hierarquia local à mesma revisão. A ordem relativa de `position` determina a sequência dos irmãos.
- Uma ocorrência interna guarda designação, referência opcional, tipo, quantidade inteira positiva por pai, material e acabamento. As peças podem guardar comprimento, largura e espessura em bruto e de corte, em mm inteiros, sem margem automática.
- Uma ligação `child_revision_id` fixa uma revisão aprovada ou obsoleta do mesmo projeto ou global. A identidade vem da captura aprovada. Os descendentes pertencem à revisão ligada e só podem ser consultados. O serviço rejeita ciclos locais e caminhos que voltem ao artigo de origem.
- A leitura e gravação usam `GET` e `PUT /api/v1/articles/{article_id}/revisions/{revision_id}/bom`. A gravação exige leitura do catálogo e `library.bom`, recebe a versão lida e a lista ordenada de ocorrências locais. A transação serializa com a aprovação e incrementa a versão. Uma versão desatualizada devolve HTTP 409. A aprovação usa `revision.validate` e verifica `bom_version` (por omissão 0 para clientes anteriores). A cópia ZIP inclui as linhas e a versão de cada revisão.
- Se a revisão ainda não tiver uma árvore gravada, a leitura apresenta o modelo «BOM 00 · Por validar», a partir dos componentes da lista de corte. Nas revisões aprovadas ou obsoletas, a origem é a captura da própria revisão. A consulta não altera a revisão e a aprovação técnica não grava o modelo. Para o adotar, grave-o num rascunho. Quantidades que não possam ser convertidas em unidades inteiras por móvel ficam por confirmar. Uma árvore gravada explicitamente vazia continua vazia.
- O editor calcula os totais por caminho com aritmética inteira. Agrupa as folhas por revisão ligada ou identidade local dentro da revisão, tipo, designação, material, acabamento e dimensões. A quantidade de móveis é transitória.

### 6.1 Exemplo

```mermaid
erDiagram
    ITEM ||--o{ ITEM_REVISION : versions
    ITEM_REVISION ||--o{ BOM_LINE : parent
    ITEM_REVISION ||--o{ BOM_LINE : child
    ITEM_REVISION ||--o{ REVISION_DOCUMENT : attaches
    DOCUMENT_VERSION ||--o{ REVISION_DOCUMENT : referenced
    DOCUMENT ||--o{ DOCUMENT_VERSION : versions
    FILE_BLOB ||--o{ DOCUMENT_VERSION : stores
```

Cinco móveis, cada um com dois subconjuntos que consomem três suportes, e mais um suporte direto por móvel: 5 × 2 × 3 + 5 × 1 = 35 suportes. Guardar as duas proveniências separadas. A soma é uma vista, não a perda dos caminhos originais.

### 6.2 Importações

| Entidade | Campos principais |
|---|---|
| `import_profile` | source_kind (excel_lm, solidworks, woodtools), version, mapping_definition, active |
| `import_job` | profile_id FK, project_id? FK, blob_id FK, status, requested_by FK, fingerprint, report? |
| `import_row` | import_job_id FK, source_locator, raw_payload, normalized_payload?, validation_status |
| `import_conflict` | import_row_id FK, field_path, existing_value?, incoming_value?, severity, resolution?, resolved_by? |
| `import_result` | import_job_id FK, import_row_id? FK, item_revision_id? FK, outcome |

Estados: uploaded, parsed, validation_failed, ready, committed, cancelled. Conforme decisão aprovada **D03**, o MVP v0.1.0 ativa um perfil `excel_lm` validado, mantendo o modelo estruturalmente preparado para os perfis `solidworks` e `woodtools` nos incrementos posteriores da V1. A confirmação aplica dados válidos de forma transacional. Reimportação igual não duplica linhas; fingerprint inclui ficheiro, perfil e âmbito, e não impede importação deliberada para outro projeto. Formatos reais ainda não validados (DM-V01); o JSON de staging não substitui tabelas normalizadas.

## 7. Percursos e regras de fabrico (FS-040–043)

| Entidade | Campos principais |
|---|---|
| `route_revision` | item_revision_id FK, version, status |
| `route_step` | route_revision_id FK, operation_type_id FK, step_code, display_order, preferred_site_id? FK, instructions?, input_kind, output_kind |
| `route_step_dependency` | predecessor_step_id FK, successor_step_id FK; UQ do par |
| `route_step_eligible_site` | route_step_id FK, site_id FK; PK composta |
| `manufacturing_rule` | code UQ, title, active |
| `manufacturing_rule_version` | rule_id FK, version, parameters, effective_from, status, approved_by? |
| `rule_exception` | item_revision_id FK, rule_version_id FK, mode (skip/custom), custom_parameters?, reason, authorized_by?, project_item_id? FK |
| `export_profile` | code, version, column_mapping, sheet_name, active; UQ(code, version) |

Percursos técnicos são grafos acíclicos; operações repetidas têm identificadores distintos. Localização real pertence à operação de trabalho, não à revisão do produto. Uma regra aplicada conserva a versão dos parâmetros. O primeiro perfil de exportação preserva as 12 colunas A–L da especificação funcional, incluindo LOJA, mesmo fora de projetos de retail até validação do otimizador.

RF-CORTE-001 segue a **D14** e a [FS-043](FUNCTIONAL_SPEC.md#fs-043--rf-corte-001-melaminas-estreitas-cpv): a largura final e a orla de topo em `L1` ou `L2` determinam a transformação, aplicável a qualquer material elegível. A transformação não altera a revisão nem a necessidade comercial. Conservar a versão da regra, a origem, as exceções autorizadas e a rastreabilidade do descarte do excedente; os detalhes operacionais e a validação industrial permanecem pendentes.

## 8. Libertação, necessidades e lotes (FS-041–043)

| Entidade | Campos principais |
|---|---|
| `release` | project_id FK, scope_kind, project_node_id? FK, status, released_by FK, released_at? |
| `release_line` | release_id FK, project_item_id FK, item_revision_id FK, route_revision_id? FK, released_qty, uom_id FK, supply_mode_snapshot, installation_snapshot |
| `requirement` | release_line_id FK, parent_requirement_id? FK, source_bom_line_id? FK, item_revision_id FK, required_qty, uom_id FK, kind (original/rework/replacement), issue_id? FK |
| `work_operation` | requirement_id FK, route_step_id? FK, operation_type_id FK, sequence, assigned_site_id FK, workstation_id? FK, planned_input_qty, planned_output_qty, input_uom_id FK, output_uom_id FK, status |
| `work_dependency` | predecessor_operation_id FK, successor_operation_id FK, required_ratio?, dependency_kind |
| `production_lot` | code UQ, site_id FK, operation_type_id FK, status, priority, launched_at? |
| `lot_allocation` | lot_id FK, work_operation_id FK, allocated_qty, uom_id FK |
| `cut_plan_line` | lot_id FK, material_id FK, cut_length_mm, cut_width_mm, cut_thickness_mm, physical_cut_qty, expected_output_qty, rule_version_id? FK, exception_id? FK, instructions?, grain_snapshot? |
| `cut_plan_origin` | cut_plan_line_id FK, lot_allocation_id FK, demand_qty, uom_id FK |
| `production_export` | lot_id FK, export_profile_id FK, document_version_id FK, generated_by FK, generated_at, content_hash |

Uma libertação contém linhas concretas, mesmo quando iniciada pelo projeto ou zona. Conforme decisão aprovada **D04**, o estado confirmado (`released`) só é atribuído quando todas as necessidades (`requirement`) e operações elegíveis (`work_operation`) correspondentes estiverem efetivamente criadas e disponíveis para produção. A soma das quantidades originais libertadas não pode ultrapassar a quantidade pedida, salvo alteração formal; refabrico não entra nesse somatório. Cada ocorrência da BOM gera uma necessidade identificável com pai e origem. Não agregar destrutivamente requisitos de projetos diferentes.

Uma lista de corte pode consolidar linhas compatíveis; a associação `cut_plan_origin` conserva cada parcela. Se o otimizador exigir uma linha por origem, gerar essa representação sem mudar as necessidades. Uma exportação é um artefacto imutável; reexportar não duplica lote nem reservas.

Exemplo conforme D14: 5 peças com largura final de 80 mm e orla de topo → 3 tiras de 170 mm; `physical_cut_qty=3`, `expected_output_qty=6` potenciais, soma de `demand_qty=5`. A unidade física tira deve ser distinguida da peça final (por tipo de material intermédio, mesmo quando ambas usam unidade discreta). O eventual excedente é identificado após desfiamento confirmado e descartado, sem aumentar a necessidade comercial.

### 8.1 Estados

| Objeto | Estados persistidos |
|---|---|
| Revisão (`item_revision`) | draft, in_review, approved, obsolete *(conteúdo técnico imutável a partir de `approved` — D07)* |
| Libertação (`release`) | draft, released, superseded, cancelled *(`released` apenas após criação e disponibilização das necessidades e operações elegíveis — D04)* |
| Operação (`work_operation`) | waiting, ready, in_progress, completed, cancelled *(sem estado persistido redundante para conclusão parcial — D05)* |
| Lote (`production_lot`) | draft, prepared, launched, in_progress, completed, cancelled |

Bloqueio é uma relação independente; não apagar o estado de execução anterior. Conforme decisão aprovada **D05**, «parcialmente concluída» é uma **condição derivada** das quantidades realizadas (`0 < quantidade conforme creditada < planned_output_qty`), não um estado persistido redundante, podendo coexistir com bloqueio ativo. Conforme **D04**, a libertação só passa a confirmada (`released`) quando as necessidades e operações elegíveis estiverem criadas e disponíveis para produção (operações dependentes de material ou predecessora permanecem em `waiting` até ficarem elegíveis).

## 9. Material físico, reservas e picagens (FS-003, FS-050–052, FS-081)

### 9.1 Modelo de movimentos proposto

Adotar um razão de movimentos quantitativos imutáveis, com saldos por contexto. Não pretende substituir o inventário contabilístico do ERP; controla material associado a projetos. Não criar uma linha por peça física por defeito, dado que a etiquetagem atual não contém códigos de barras. Suportar lotes e, futuramente, identificação unitária opcional.

| Entidade | Campos principais |
|---|---|
| `material_bucket` | requirement_id FK, item_revision_id FK, stage_key, site_id? FK, location_id? FK, disposition, uom_id FK, physical_kind, trace_lot_id? FK; chave natural normalizada única |
| `trace_lot` | code UQ, requirement_id FK, origin_operation_id? FK, serial_code? |
| `location` | site_id FK, code, name, location_kind |
| `material_event` | event_type, actor_id FK, terminal_id? FK, occurred_at, recorded_at, idempotency_key UQ, reverses_event_id? FK, reason? |
| `material_posting` | event_id FK, bucket_id FK, signed_qty, uom_id FK |
| `material_balance` | bucket_id PK/FK, on_hand_qty, version; projeção reconstruível |
| `reservation` | bucket_id FK, purpose, qty, status, created_by FK, released_at? |
| `production_event` | material_event_id UQ/FK, work_operation_id FK, qty_processed, qty_ok, qty_nok, input_qty?, notes?, workstation_id? FK |
| `production_event_input` | production_event_id FK, bucket_id FK, consumed_qty |
| `production_event_output` | production_event_id FK, bucket_id FK, produced_qty, quality_disposition |
| `supply_confirmation` | requirement_id FK, material_event_id FK, quantity, evidence?, confirmed_by FK |

Disposições propostas: available, quarantine, rejected, in_transit, consumed, dispatched, surplus. Reservas são compromisso sobre saldo, não stock adicional. Disponibilidade = saldo conforme na etapa e local elegíveis menos reservas ativas, sem material bloqueado. Saldo consumido/expedido pode ser representado por contas terminais não utilizáveis; a implementação física do razão será decidida na arquitetura.

Eventos incluem entrada confirmada de componente comprado, produção inicial, avanço de etapa, desfiamento, montagem, rejeição, recuperação, saída de transferência, receção, embalagem/desembalagem, expedição e reversão. Eventos de simples movimentação conservam quantidade na mesma unidade; transformações (tira → peças, filhos → conjunto) não obedecem a soma global de unidades heterogéneas, mas exigem relações de consumo e produção explícitas. A primeira operação de corte cria as peças intermédias a partir de uma necessidade autorizada; não assumir controlo de stock de placas ERP.

`reservation` terá relações explícitas por tabelas de ligação a lote, transferência, montagem ou volume conforme a finalidade; evitar FK polimórfica sem integridade. O proprietário de cada reserva é único. Reservas podem ser consumidas parcialmente com histórico.

### 9.2 Regras transacionais

1. Validar autorização, idempotência, dependências, bloqueios, revisão e saldo.
2. Bloquear ou versionar registos de saldo e reservas afetados numa ordem determinística.
3. Registar evento e lançamentos de débito/crédito ou transformação na mesma transação.
4. Atualizar projeções de saldo/progresso, consumir reservas e gerar evento de notificação.
5. Confirmar transação; falha não deixa picagem sem movimento nem movimento sem picagem.

Uma segunda submissão com a mesma chave e conteúdo devolve o resultado original; a mesma chave com conteúdo diferente é conflito. Uma correção usa evento compensatório e motivo. Se o material já foi consumido ou expedido, não permitir reversão que crie saldo negativo: requer regularização autorizada da cadeia posterior.

### 9.3 Exemplo de corte e desfiamento

| Evento | Tiras disponíveis | Peças conformes para a necessidade | Excedente conforme por descartar |
|---|---:|---:|---:|
| Corte de 3 tiras | 3 | 0 | 0 |
| Desfiar 2 tiras, 4 OK | 1 | 4 | 0 |
| Desfiar última tira, 2 OK | 0 | 5 | 1 |
| Descartar excedente | 0 | 5 | 0 |

Se a última tira produzir uma peça conforme e uma rejeitada, a necessidade fica satisfeita com 5 conformes e não existe excedente. Se produzir zero conformes, permanece necessidade de 1. Não creditar automaticamente duas peças por picagem de corte.

### 9.4 Exemplo de montagem

Para um balcão: 1 estrutura, 2 laterais, 1 tampo, 4 pés. Com saldos 16, 40, 12, 80, existem 12 unidades montáveis. Montar 5 consome respetivamente 5, 10, 5, 20 e produz 5 balcões. Restam 7 montáveis. Consumir filhos diretos, não voltar a consumir os filhos já incorporados em subconjuntos. As operações de montagem devem apontar para as necessidades filhas concretas e não apenas para referências genéricas.

## 10. Ocorrências, bloqueios, tarefas e revisão (FS-060–063)

| Entidade | Campos principais |
|---|---|
| `issue_category` | code UQ, name, active |
| `issue` | code UQ, project_id FK, project_node_id? FK, project_item_id? FK, requirement_id? FK, work_operation_id? FK, category_id FK, reporter_id FK, affected_qty?, uom_id? FK, priority, description, status, resolution_kind?, resolved_by?, resolved_at? |
| `issue_document` | issue_id FK, document_version_id FK |
| `production_block` | issue_id FK, requirement_id FK, work_operation_id? FK, affected_qty?, status, blocked_by FK, blocked_at, unblocked_by?, unblocked_at?, reason? |
| `task` | issue_id? FK, project_id FK, title, description?, assignee_id FK, created_by FK, priority, status, due_at?, submitted_for_validation_at?, validated_by? FK, validated_at?, completed_at? |
| `task_dependency` | predecessor_task_id FK, successor_task_id FK |
| `issue_comment` | issue_id FK, author_id FK, body, created_at |
| `task_comment` | task_id FK, author_id FK, body, created_at |
| `issue_revision_link` | issue_id FK, old_revision_id FK, new_revision_id? FK, impact_decision?, authorized_by? |
| `rework_request` | issue_id FK, original_requirement_id FK, replacement_requirement_id? FK, qty, disposition, status, authorized_by? |

A ocorrência pode existir sem não conformidade física (pedido de esclarecimento). O operador pode bloquear o componente afetado; restantes trabalhos continuam. Dependências a jusante ficam a aguardar, não recebem bloqueios artificiais em cascata. Caso existam vários bloqueios ativos, resolver um não desbloqueia os restantes. Um desbloqueio é explícito e autorizado.

Resolução: recover, remake, accept, technical_correction ou clarification, conforme natureza da ocorrência. As três primeiras são as disposições produtivas confirmadas. Uma alteração técnica gera nova revisão e decisão de impacto. Refabrico cria necessidade adicional ligada à original e à ocorrência, nunca novo pedido comercial. Uma aprovação de refabrico repetida não pode duplicar a quantidade autorizada.

Estados propostos: `issue` em `open`, `triage`, `resolving`, `awaiting_validation`, `resolved`, `closed`, `reopened`. Conforme decisão aprovada **D06**, `task` inclui explicitamente os estados `pending`, `in_progress`, `awaiting_validation` («A validar»), `completed` e `cancelled`, com transições controladas (`pending → in_progress → awaiting_validation → completed`, devolução `awaiting_validation → in_progress` com motivo auditado, e cancelamento autorizado a partir de estados abertos) e separação de permissões entre execução/submissão pelo responsável (`assignee_id`) e validação/conclusão por utilizador autorizado (`validated_by`, sujeito à matriz final DM-V08). Ocorrência pode conter várias tarefas. Não fechar ocorrência se existirem ações obrigatórias pendentes ou bloqueio ativo sem regularização.

## 11. Transferências e receções (FS-070–072)

```mermaid
erDiagram
    SITE ||--o{ TRANSFER : origin
    SITE ||--o{ TRANSFER : destination
    TRANSFER ||--o{ TRANSFER_LINE : contains
    REQUIREMENT ||--o{ TRANSFER_LINE : provenance
    TRANSFER ||--o{ RECEIPT : receives
    RECEIPT ||--o{ RECEIPT_LINE : contains
    TRANSFER_LINE ||--o{ RECEIPT_LINE : reconciles
```

| Entidade | Campos principais |
|---|---|
| `transfer_need` | requirement_id FK, from_operation_id? FK, to_operation_id? FK, origin_site_id FK, destination_site_id FK, required_qty, uom_id FK, status |
| `transfer` | code UQ, origin_site_id FK, destination_site_id FK, status, prepared_by FK, sent_at?, sent_by?, document_version_id? FK |
| `transfer_line` | transfer_id FK, requirement_id FK, transfer_need_id? FK, source_bucket_id FK, qty_planned, qty_sent, uom_id FK, destination_stage_key |
| `transfer_line_reservation` | transfer_line_id FK, reservation_id FK |
| `receipt` | transfer_id FK, received_by FK, received_at, material_event_id? FK, mode (full/line) |
| `receipt_line` | receipt_id FK, transfer_line_id FK, qty_ok, qty_damaged, uom_id FK, issue_id? FK |
| `transfer_discrepancy` | transfer_line_id FK, issue_id FK, kind, qty, status, resolution?, resolved_by? |

Origem ≠ destino. Uma transferência agrupa linhas de diversos projetos (proposta), conservando cada necessidade. Pode ocorrer entre operações intermédias. Ao preparar, reservar saldo; ao enviar, retirar origem e criar trânsito. Na receção, mover para destino conforme ou quarentena. A modalidade integral recebe apenas o saldo ainda pendente, nunca volta a receber linhas confirmadas.

Exemplo: 40 enviados, 38 conformes recebidos, 1 danificado recebido e 1 em falta. Destino disponível 38; destino em quarentena 1; trânsito pendente 1. A perda confirmada é regularizada por ocorrência e movimento autorizado. Não transformar a diferença em stock fictício.

Estados: draft, preparing, in_transit, partially_received, received, closed_with_discrepancy, cancelled. O encerramento com divergência é proposta. Uma anulação após saída exige fluxo compensatório. Documento interno e reimpressão não representam nova transferência.

## 12. Fornecimento, volumes e expedição (FS-080–092)

### 12.1 Unidade de fornecimento e conteúdo obrigatório

Para resolver o caso de artigo desmontado distribuído por volumes, propõe-se uma unidade lógica de fornecimento por móvel (ou por unidade solicitada). Não equivale necessariamente a número de série físico. A criação pode ser tardia, no momento da preparação de embalagem, mas não pode perder a associação à libertação. Para quantidades muito elevadas, avaliar agrupamento por unidades homogéneas sem perder integridade; evitar otimização prematura.

| Entidade | Campos principais |
|---|---|
| `delivery_unit` | release_line_id FK, unit_number, supply_mode_snapshot, destination_id? FK; UQ(release_line_id, unit_number) |
| `delivery_unit_requirement` | delivery_unit_id FK, requirement_id FK, required_qty, uom_id FK |
| `volume` | code UQ, project_id FK, destination_id? FK, site_id FK, location_id? FK, package_type, outer_length_mm?, outer_width_mm?, outer_height_mm?, gross_weight_kg?, status, packed_by?, packed_at? |
| `volume_content` | volume_id FK, requirement_id FK, source_bucket_id FK, qty, uom_id FK |
| `volume_content_allocation` | volume_content_id FK, delivery_unit_requirement_id FK, allocated_qty |
| `volume_content_reservation` | volume_content_id FK, reservation_id FK |
| `handling_unit` | code UQ, kind (pallet/other), site_id FK, destination_id? FK, status, gross_weight_kg? |
| `handling_unit_volume` | handling_unit_id FK, volume_id FK, active, assigned_at, removed_at? |
| `volume_label` | volume_id FK, document_version_id FK, label_version, printed_at? |

O conteúdo obrigatório corresponde à modalidade: artigo completo, subconjuntos definidos, peças/ferragens desmontadas ou componente individual. Não exigir simultaneamente artigo montado e filhos já consumidos. A composição de fornecimento é congelada para a unidade concreta. Alocação de conteúdo de volume não pode ultrapassar quantidade física nem necessidade da unidade. Para material de substituição, associar à parcela original e ocorrência, sem criar segunda unidade comercial.

Um volume pode incluir várias unidades de fornecimento e uma unidade pode ocupar vários volumes. Volume fechado fica reservado/segregado para expedição. Uma palete é agrupador e não duplica conteúdo; apenas uma associação ativa por volume. Compatibilidade de destinos e agrupamento entre projetos em volumes físicos ficam por validar; proposta inicial de volume de um projeto/destino e expedição de destino compatível.

### 12.2 Expedição

| Entidade | Campos principais |
|---|---|
| `shipment` | code UQ, destination_id FK, origin_site_id FK, status, planned_at?, departed_at?, responsible_id FK, departed_by? FK |
| `shipment_volume` | shipment_id FK, volume_id FK, status, reserved_at, loaded_at?, loaded_by?, dispatched_at? |
| `shipment_document` | shipment_id FK, document_version_id FK, kind (packing_list/other) |
| `loading_event` | shipment_volume_id FK, actor_id FK, occurred_at, action, idempotency_key UQ |

Um volume não pode pertencer simultaneamente a duas expedições ativas. Carregamento total é uma operação de grupo com validação individual. Expedição exige saída física confirmada, apenas de volumes elegíveis e carregados. A packing list é snapshot versionado; reimprimir não altera estado. Pesos desconhecidos permanecem nulos; totais devem indicar cobertura parcial. Unidades logísticas agrupadoras não contam novamente caixas e conteúdo.

Estados volume: preparing, packed, reserved, loaded, dispatched, cancelled. Estados shipment: prepared, loading, loaded, dispatched, cancelled. As transições após expedição exigem regularização, nunca retrocesso silencioso.

### 12.3 Exemplo de expedição parcial

Unidade A necessita de estrutura (1), painéis (6), tampo (1) e ferragens (1 kit). Conteúdo distribuído em quatro volumes. Com três volumes expedidos, A tem 0 unidades integralmente expedidas e 1 parcialmente expedida, mesmo que a maior parte do conteúdo tenha saído. Ao expedir o quarto volume, A conta como 1 integralmente expedida. Não usar percentagem de volumes como percentagem de móveis entregues. Um volume que contém parcelas de A e B só credita as respetivas parcelas identificadas.

## 13. Instalação e encerramento (FS-100–101)

| Entidade | Campos principais |
|---|---|
| `installation_job` | project_id FK, project_node_id FK, destination_id? FK, owner_id FK, scheduled_start?, scheduled_end?, status |
| `installation_unit` | installation_job_id FK, delivery_unit_id FK, status; UQ do par |
| `installation_event` | installation_unit_id FK, actor_id FK, occurred_at, action, notes?, idempotency_key UQ |
| `site_receipt_event` | shipment_volume_id FK, actor_id FK, received_at, condition, issue_id? FK |
| `project_closure` | project_id FK, action (close/reopen), actor_id FK, occurred_at, checklist_snapshot, reason? |

Instalação é opcional. A unidade não é considerada instalada apenas por estar expedida. Receção no cliente é informação adicional proposta, não requisito obrigatório para todos os projetos. Danos e faltas usam `issue` e `rework_request`. Projeto sem instalação termina operacionalmente após expedição e restantes condições. O encerramento autorizado preserva snapshot das condições; reabertura cria evento novo.

## 14. Áreas transversais (FS-110 e seguintes)

| Entidade | Campos principais |
|---|---|
| `notification` | recipient_id FK, event_key, title, entity_type, entity_id, created_at, read_at?, dedup_key |
| `notification_preference` | user_id FK, event_kind, enabled |
| `audit_event` | actor_id? FK, occurred_at, entity_type, entity_id, action, before_data?, after_data?, reason?, correlation_id |
| `outbox_event` | event_type, payload, occurred_at, published_at?, attempts, last_error? |
| `identifier_sequence` | namespace, period, next_value; UQ(namespace, period) |
| `configuration_version` | key, version, value, effective_from, changed_by FK |
| `search_projection` | entity_type, entity_id, searchable_text, scope_metadata, updated_at |

A migração `20261218_0014` implementa em `audit_event` o subconjunto necessário à administração de contas e convites. Guarda o autor com FK restritiva, instante UTC, tipo e UUID da entidade, ação e identificador de correlação. O UUID do alvo sobrevive à sua eliminação. Os eventos não contêm endereços de e-mail, credenciais nem dados de sessão.

A remoção de uma conta verifica o último login, sessões mesmo revogadas, convites aceites, contas criadas, atribuições de polo, alterações de permissões e autoria de eventos administrativos e picagens. A verificação inclui o campo `por` nos documentos operacionais e nos estados anterior e posterior das picagens. Apenas as atribuições de perfis e a designação de Admin operacional são removidas em cascata. Uma mudança de estado feita por outra pessoa não constitui, por si só, atividade do titular.

`entity_type/entity_id` são aceitáveis para auditoria, notificações e pesquisa (referências informativas), não para relações de integridade operacional. Notificações internas por evento, deduplicadas por destinatário. Outbox transacional evita perder evento de notificação após confirmação de trabalho. Pesquisa e dashboard respeitam o mesmo controlo de acessos da API. Não guardar passwords, tokens ou conteúdo sensível desnecessário no audit log.

### 14.1 Indicadores derivados

| Indicador | Fonte |
|---|---|
| Desenvolvimento | Linhas de projeto e revisões validadas |
| Libertação | release_line vs project_item.requested_qty |
| Fabrico | Operações e picagens conformes creditadas |
| Transferências | transfer_need, transfer_line e receipt_line |
| Montagem | Operações e produção de conjuntos conformes |
| Embalagem | Conteúdo obrigatório de delivery_unit integralmente embalado |
| Expedição | Conteúdo obrigatório integralmente expedido |
| Instalação | installation_unit aplicável e eventos confirmados |

Denominador zero distingue não aplicável de ausência de dados; não combinar unidades incompatíveis. Não inferir capacidade fabril sem tempos e capacidade disponíveis. Excedentes e refabrico não aumentam o progresso comercial acima de 100%; mostrar separadamente trabalho adicional. Indicadores por projeto, zona e polo são projeções, não campos editáveis.

## 15. Integridade, concorrência e índices

### 15.1 Restrições prioritárias

| Regra | Implementação lógica proposta |
|---|---|
| Quantidades positivas | CHECK nos valores introduzidos; signed_qty aceita sinal e não zero |
| Revisões coerentes | FK e validação de pertença da revisão ao item |
| Árvores e grafos sem ciclos | Validação recursiva transacional; proteção contra escritas concorrentes |
| Libertação sem excesso | Validação agregada com bloqueio/versão da linha do projeto |
| Saldos não negativos | Transação com bloqueio dos saldos afetados e verificação de reservas |
| Receção não duplicada | Limite cumulativo por linha e idempotência |
| Consumo de montagem | Verificar todos os filhos antes de confirmar atomicamente |
| Volume sem duplicação | Reserva/alocação exclusiva e limite cumulativo de conteúdo |
| Expedição exclusiva | Unicidade de associação ativa por volume |
| Histórico protegido | Restrição de eliminação e eventos compensatórios |

CHECK simples não resolve restrições entre várias linhas. A implementação deve usar transações e constraints adequadas, sem confiar apenas na interface. Definir nível de isolamento, estratégia de locking e testes concorrentes na arquitetura. Usar revisões otimistas para edição de rascunhos.

### 15.2 Índices iniciais

- project(code), project(administrative_status), project_node(project_id,parent_id), project_item(project_node_id,item_id).
- item(scope,project_id,reference), item_revision(item_id,status), bom_line(parent_revision_id), bom_line(child_revision_id) para Where Used.
- release_line(project_item_id), requirement(release_line_id,parent_requirement_id), work_operation(assigned_site_id,status,operation_type_id), work_dependency(successor_operation_id).
- material_posting(bucket_id,event_id), reservation(bucket_id,status), production_event(work_operation_id), transfer_line(transfer_id), receipt_line(transfer_line_id).
- issue(project_id,status,priority), production_block(requirement_id,status), task(assignee_id,status,due_at), volume(project_id,destination_id,status), shipment_volume(volume_id,status).
- audit_event(entity_type,entity_id,occurred_at), notification(recipient_id,read_at,created_at), outbox_event(published_at,occurred_at).

Os índices são propostas lógicas; validar planos de execução com dados representativos. Não indexar indiscriminadamente campos de staging ou documentos binários.

## 16. Migração e documentação existente

A migração Lacoste é piloto proposto, não execução autorizada. Criar staging separado e tabela `migration_mapping` (source_system, source_type, source_id, target_entity_type, target_id, source_hash, imported_at). Preservar identificadores antigos e proveniência. As referências a documentos só se tornam operacionais após associação verificada a ficheiros reais. Não marcar artigo expedido apenas porque o estado antigo indicava fabrico terminado.

Sequência: importar cadastros, projetos e zonas; artigos e revisões; BOM/LM e documentos; necessidades e estados operacionais comprovados; picagens e transferências; reconciliação e aprovação. Não inventar movimentos históricos para preencher lacunas: usar saldos iniciais expressamente validados e auditados. A ausência de histórico não significa quantidade zero. Fazer ensaio em ambiente isolado, relatório de diferenças e aprovação antes de migração definitiva.

## 17. Cenários de validação do modelo

| ID | Cenário | Invariante esperado |
|---|---|---|
| DM-T01 | Projeto com raiz e quatro níveis | Artigos em qualquer nível, sem ciclos |
| DM-T02 | BOM com suporte partilhado | Soma 35, origens preservadas |
| DM-T03 | Revisão B libertada; criar C | Trabalho B e documentos intactos |
| DM-T04 | Duas libertações concorrentes de 8 para pedido 10 | Nunca libertar 16 |
| DM-T05 | Exportar lote duas vezes | Nenhuma nova reserva ou ordem |
| DM-T06 | 5 peças de 80 mm finais com orla de topo | 3 tiras de 170 mm; 5 necessárias; eventual excedente identificado e descartado após desfiar |
| DM-T07 | Largura 120 mm ou exceção | Não aplicar regra padrão |
| DM-T08 | Repetir picagem com mesma chave | Um evento e um efeito material |
| DM-T09 | Bloquear lateral | Estrutura metálica continua; montagem dependente aguarda |
| DM-T10 | Dois bloqueios ativos | Resolver um não desbloqueia outro |
| DM-T11 | Rejeição e refabrico | Nova necessidade ligada à original, pedido inalterado |
| DM-T12 | Transferir 40, receber 38 | 38 disponíveis no destino, 2 pendentes |
| DM-T13 | Receber integral após parcial | Só saldo restante é recebido |
| DM-T14 | Transferência simultânea e montagem | Não consumir/reservar a mesma quantidade duas vezes |
| DM-T15 | Montar 5 de 12 possíveis | Restam 7 possíveis; consumo correto de filhos |
| DM-T16 | Mudar montagem para outro polo | Recalcular necessidades sem alterar revisão técnica |
| DM-T17 | Artigo desmontado em 4 volumes, expedir 3 | Não contar unidade integralmente expedida |
| DM-T18 | Palete com 3 volumes | Conteúdo e peso sem dupla contagem |
| DM-T19 | Volume reservado em duas expedições | Segunda associação rejeitada |
| DM-T20 | Projeto com instalação pendente | Encerramento impedido segundo critérios aprovados |
| DM-T21 | Corrigir movimento já consumido | Não gerar saldo negativo; regularização explícita |
| DM-T22 | Operador sem acesso a projeto | Pesquisa, API e notificações não revelam dados |

Testes complementam os cenários da especificação funcional e não substituem a validação industrial. Executar testes de concorrência em base de dados real, não apenas mocks.

## 18. Decisões pendentes e limites

| ID | Questão | Consequência |
|---|---|---|
| DM-V01 | Amostras Excel/LM, SolidWorks, WoodTools | Mapeamento de campos e identidade CAD |
| DM-V02 | Formato real do otimizador, códigos, veio e LOJA | Perfil de exportação definitivo |
| DM-V03 | Sequência de desfiamento/orlagem, confirmação de peças conformes e registo do descarte | Validação operacional da D14; implementação FAM-033 |
| DM-V04 | Cadastro real de setores/máquinas e percursos | Dados mestres e capacidades |
| DM-V05 | Confirmação de componentes comprados sem NAV | Disponibilidade para montagem |
| DM-V06 | Unidade de fornecimento individual vs agrupada | Granularidade de conteúdo e expedição |
| DM-V07 | Divergências de transferência, sobras e reaproveitamento | Disposições e regularizações de saldo |
| DM-V08 | Permissões de qualidade, revisão e desbloqueio | Autorizações efetivas |
| DM-V09 | Etiquetas, impressoras, browsers e QR | Identificação física e formatos documentais |
| DM-V10 | Infraestrutura, retenção e backups FAMO | Arquitetura e segurança |
| DM-V11 | Quantidades parciais de libertação e limites de autorização | Estados e transições finais |
| DM-V12 | Métricas de progresso e critérios de encerramento | Projeções e testes finais |
| DM-V13 | Semântica de material intermédio e reserva parcial | Detalhe físico do razão de movimentos |

Não incluído neste modelo inicial: contabilidade, inventário ERP completo, compras completas, planeamento de capacidade avançado, integração NAV, funcionamento offline e QMS completo. Não utilizar dados internos da FAMO em repositórios ou infraestrutura pública.

## 19. Rastreabilidade e sequência de implementação proposta

| Domínio | Referência funcional | Ordem sugerida |
|---|---|---|
| Identidade e fábrica | FS-010–012, FS-040 | 1 |
| Projetos e biblioteca | FS-020, FS-030–033 | 2 |
| Percursos e libertação | FS-040–043 | 3 |
| Razão, picagens e ocorrências | FS-003, FS-050 e FS-060 | 4 |
| Transferências e montagem | FS-070–081 | 5 |
| Volumes e expedição | FS-090–092 | 6 |
| Instalação e encerramento | FS-100–101 | 7 |
| Auditoria e áreas transversais | FS-110 e seguintes | Incremental desde 1 |

A stack base relacional (PostgreSQL, **D01**) e as decisões de arquitetura e entrega (**D01–D10**) encontram-se registadas em `docs/DECISIONS.md`. O documento `TECHNICAL_ARCHITECTURE.md` detalha API, interface, armazenamento de ficheiros, autenticação, controlo transacional, testes, CI/CD e implantação autorizada; o `ROADMAP.md` divide o trabalho em entregas verificáveis. Nenhum destes documentos autoriza automaticamente a execução de propostas ou validações ainda pendentes.

## 20. Revisões do documento

| Versão | Data | Alteração |
|---|---|---|
| 0.1.0 | 2026-12-04 | Modelo lógico relacional inicial baseado no PRD e na especificação funcional v0.1.0 |
| 0.1.1 | 2026-12-05 | Harmonização com as decisões aprovadas D01, D03–D07 (`docs/DECISIONS.md`): PostgreSQL aprovado (D01), âmbito Excel/LM no MVP (D03), confirmação de libertação (D04), condição derivada «parcialmente concluída» em operações (D05), estado `awaiting_validation` e validação em `task` (D06) e imutabilidade técnica das revisões a partir de `approved` (D07) |

**Fim do documento — v0.1.1.**
