# FAMO — Gestão de Projetos
## Functional Specification — Especificação funcional

| Campo | Valor |
|---|---|
| Versão | 0.1.1 |
| Estado | Draft — decisões D01–D10 consolidadas; restantes validações pendentes |
| Data | 2026-12-05 |
| Classificação | Interno — confidencial |
| Referência | `docs/PRD.md` v0.1.1; `docs/DECISIONS.md` (D01–D10) |
| Destino proposto | `docs/FUNCTIONAL_SPEC.md` |

## 1. Finalidade e convenções

Este documento detalha os requisitos do PRD, os fluxos de utilização, as regras de negócio, as transições e os testes de aceitação. Não constitui uma escolha definitiva de arquitetura nem autoriza, por si só, a implementação de propostas ainda não aprovadas.

- **C — Confirmado:** comportamento acordado no levantamento.
- **P — Proposto:** detalhe funcional recomendado, sujeito a validação.
- **V — Validação pendente:** depende de informação real da fábrica ou de uma decisão adicional.
- **Backlog:** não integra a primeira entrega operacional.

Salvo indicação C, as regras detalhadas, estados, permissões e critérios aqui introduzidos são propostas de implementação (P). Os testes relativos a propostas só serão obrigatórios após aprovação. Os identificadores FS são próprios deste documento e não substituem os identificadores DEC do levantamento nem os requisitos do PRD.

## 2. Modelo operacional transversal

### FS-001 — Âmbito e granularidade (C)

O projeto começa à entrada no gabinete técnico e termina após expedição ou instalação quando contratada. A fase comercial anterior e a integração NAV/Business Central ficam fora do âmbito inicial. As fases podem coexistir: uma zona pode estar em instalação enquanto outra permanece em desenvolvimento. Conforme decisão aprovada **D09**, o primeiro lançamento operacional é o **MVP v0.1.0** (fluxo vertical até acompanhamento de fabrico, ocorrências, tarefas e refabrico), sem aguardar pela implementação completa de logística interna (§9), embalagem/expedição (§11) e instalação (§12), que permanecem integralmente preservados para os incrementos posteriores da V1.

Distinguir sempre:

- Estrutura do projeto: localização, destino e quantidade solicitada.
- Estrutura técnica (BOM): composição do produto e quantidades por conjunto.
- Trabalho de produção: ocorrência concreta de uma necessidade, revisão, quantidade e percurso operacional.
- Unidade logística: material físico movimentado ou embalado.
- Ocorrência: problema ou pedido de esclarecimento; tarefa: ação atribuída para o resolver.

### FS-002 — Estados independentes (P)

Não utilizar um único estado linear para representar todas as dimensões do projeto. Manter estados técnicos, libertações, operações, bloqueios, transferências, volumes, expedição e instalação separadamente. Os indicadores agregados são calculados a partir dos registos de origem. Uma conclusão de fabrico nunca implica expedição.

### FS-003 — Quantidades e integridade (P)

As quantidades devem ter unidade explícita. Peças discretas são inteiras; materiais medidos em comprimento, área, volume ou massa podem admitir decimais. Não somar unidades incompatíveis. Quantidade necessária, libertada, lançada, disponível, rejeitada, reservada, consumida, transferida e expedida não são sinónimos.

Operações sobre o mesmo componente não criam novo stock a cada conclusão: a quantidade física muda de etapa. A transferência retira disponibilidade na origem e cria trânsito; a receção retira trânsito e disponibiliza material conforme no destino. A montagem consome componentes e produz o conjunto. Uma reserva impede a utilização simultânea da mesma quantidade noutro trabalho. A embalagem não cria unidades adicionais.

A aplicação deve controlar concorrência, impedir lançamentos duplicados e rejeitar operações que ultrapassem os saldos disponíveis. Excedentes intencionais (incluindo corte duplo), rejeições e refabrico são registados explicitamente, sem aumentar a necessidade comercial original. Correções são movimentos compensatórios auditados e não eliminação silenciosa de registos.

## 3. Identidade, acessos e terminais

### FS-010 — Autenticação (C/P)

C: acesso por utilizador e palavra-passe. P: contas individuais, alteração de palavra-passe, recuperação administrada, suspensão de contas, fim de sessão e bloqueio por inatividade configurável. Não assumir integração com credenciais Shopfloor, LDAP ou Microsoft. Autenticação e autorização devem ser verificadas no servidor.

Fluxo: abrir aplicação → autenticar → resolver permissões e contexto do terminal → apresentar área inicial → registar ações com identidade individual → terminar sessão. Nunca atribuir uma picagem apenas ao terminal.

O Superadmin pode criar uma conta diretamente com e-mail normalizado e palavra-passe temporária, sem envio de e-mail. A conta começa como Operador sem âmbito. O primeiro acesso usa o e-mail e exige uma palavra-passe diferente; até à alteração, apenas são permitidos a mudança e o fim de sessão. A API impõe a restrição e roda a sessão após a alteração. As contas anteriores continuam a poder autenticar-se pelo nome de utilizador e mantém-se a aceitação de convites. Um e-mail de conta existente ou de convite pendente impede a criação direta.

**FAM-014 — Gestão de contas e convites.** Apenas o Superadmin pode apagar um convite expirado, após confirmação do e-mail. A API volta a verificar o estado sob bloqueio. Um convite aceite, revogado, pendente ou entretanto reenviado não pode ser apagado.

Desativar uma conta impede novos acessos e revoga todas as sessões na mesma transação. Reativar exige novo login e conserva os perfis e o âmbito. O Superadmin não pode alterar a própria conta nem remover o último Superadmin ativo. A eliminação definitiva só é permitida sem atividade ou autoria a preservar. Nas contas com histórico, a lista oculta **Apagar** e mantém **Desativar** ou **Reativar**, conforme o estado da conta. Estas operações exigem CSRF e deixam registo de auditoria.

### FS-011 — Perfis (P)

| Ação | Admin. | Gestor | GT | Resp. produção | Operador | Logística | Instalação | Consulta |
|---|---|---|---|---|---|---|---|---|
| Criar/editar projeto | S | S | S | — | — | — | — | — |
| Editar e validar dados técnicos | S | — | S | — | — | — | — | — |
| Libertar revisão para fabrico | S | — | S | — | — | — | — | — |
| Exportar lista de corte | S | — | S | S | — | — | — | — |
| Definir prioridades operacionais | S | S | — | S | — | — | — | — |
| Consultar desenhos autorizados | S | S | S | S | S | S | S | S |
| Picar operações | S | — | — | S | S | — | — | — |
| Registar ocorrências | S | S | S | S | S | S | S | — |
| Bloquear componente afetado | S | — | S | S | S | — | — | — |
| Submeter tarefa para «A validar» (D06) | S | S | S | S | S | S | S | — |
| Validar / concluir ou devolver tarefa em «A validar» (D06) | S | S | * | S | — | — | — | — |
| Desbloquear/corrigir picagens | S | — | * | S | — | — | — | — |
| Transferir/receber/expedir | S | — | — | S | — | S | — | — |
| Registar instalação | S | — | — | — | — | — | S | — |
| Encerrar projeto | S | S | — | — | — | — | — | — |
| Configurar sistema e acessos | S | — | — | — | — | — | — | — |

S = permissão inicial sugerida; — = não concedida por defeito; * = conforme autorização técnica. A matriz não é definitiva. Um utilizador pode acumular perfis e o acesso pode ser limitado ao seu contexto autorizado. O administrador técnico não deve ser implicitamente responsável por decisões de qualidade; as autorizações de negócio serão validadas com a FAMO.

### FS-012 — Terminais (C/P/V)

C: funcionar em navegador nos terminais Ubuntu com ecrã tátil e em telemóveis; interface responsiva e leitura futura de códigos pela câmara. P: terminal configurado por polo, setor e posto, modo tátil simplificado, botões grandes e modo kiosk/PWA opcional. O contexto do posto é independente do utilizador autenticado. V: versões de navegador, resolução, conectividade, permissões de câmara, HTTPS e política de instalação.

Aceitação: dois utilizadores registam operações no mesmo terminal; o histórico distingue ambos. Um utilizador sem permissão não consegue alterar BOM nem através de pedido direto ao servidor. Validar em pelo menos um terminal real de cada tipo e num telemóvel.

## 4. Projetos e estrutura de entrega (PRJ-01–06)

### FS-020 — Criação e organização

C: múltiplos tipos de projeto, árvore de zonas livre, profundidade não fixada, artigos associáveis a qualquer nó ou raiz. P: criar projeto antes de ter artigos; campos referência, nome, tipo, cliente, responsável, entrada GT, prazos, prioridade, notas e documentos iniciais. Tipos e nomes de zonas configuráveis.

Exemplo: Projeto Hotel → Edifício A → Piso 2 → Quarto 203 → artigos; outro projeto pode ter apenas artigos na raiz. Não confundir esta árvore com a BOM de cada móvel.

Fluxo: criar projeto → adicionar zonas → associar artigos e quantidades → definir modalidades de fornecimento e instalação → estabelecer marcos → consultar progresso. A alteração de zona ou quantidade após libertação requer avaliação das necessidades já lançadas e não deve mover material de forma implícita.

Estados administrativos propostos: rascunho, ativo, suspenso, concluído, arquivado, cancelado. Suspensão administrativa e bloqueio de componente são conceitos distintos. Cancelamento de projeto com trabalhos em curso exige decisão sobre material e ordens existentes. Não permitir ciclos na árvore nem apagar nós com histórico sem resolução explícita.

Aceitação: criar um projeto sem artigos, acrescentar uma árvore de quatro níveis e artigos na raiz e numa folha. A alteração de uma descrição de zona não muda a composição técnica de um artigo. Uma mesma referência pode ter quantidades diferentes em duas zonas, mantendo necessidades e expedições separadas.

## 5. Biblioteca, BOM e revisões (ENG-01–08)

### FS-030 — Biblioteca híbrida (C/P)

C: artigos reutilizáveis globais e artigos específicos de projeto. P: filtros por âmbito, pesquisa, miniaturas, desenhos, Where Used e cópia independente para criar variantes. Promover um artigo específico para global requer autorização e verificação de referências e documentação. Não modificar automaticamente projetos anteriores quando a biblioteca global evolui.

### FS-031 — BOM multinível (C/P)

C: BOM multinível desde a primeira versão. P: registar referência, descrição, tipo, revisão, quantidade por pai, unidade, materiais, dimensões finais e de corte, orlas, veio, acabamento, origem, desenhos, ficheiros CNC e operações quando aplicáveis. Tipos propostos: artigo, conjunto, subconjunto, componente fabricado/comprado/subcontratado, matéria-prima e consumível. A classificação deve determinar os campos e operações relevantes.

A quantidade de uma folha da BOM resulta da multiplicação das quantidades ao longo de cada caminho. Se a mesma referência surgir por caminhos diferentes, somar apenas necessidades compatíveis (revisão, unidade e características relevantes), mantendo a origem de cada parcela. Impedir dependências circulares. Uma alteração de quantidade no pai recalcula necessidades em rascunho; as já libertadas exigem ação explícita.

Exemplo: 5 móveis × 2 subconjuntos × 3 suportes = 30 suportes. Se cada móvel tiver mais 1 suporte diretamente associado, a necessidade total será 35, não 30 nem 40. O suporte comprado não deve gerar uma operação de seccionadora.

### FS-032 — Documentação e revisões (P)

Estados propostos da revisão: rascunho (`draft`) → em validação (`in_review`) → aprovada (`approved`) → obsoleta (`obsolete`). Devolução de validação permite corrigir rascunho. A libertação de produção é uma ação distinta da aprovação técnica. Conforme decisão aprovada **D07**, o conteúdo técnico de uma revisão (especificação de fabrico, orlas, BOM, percurso técnico associado e documentos vinculados) é **imutável a partir da aprovação**, independentemente de já ter sido libertada ou utilizada em produção; qualquer alteração técnica posterior exige a criação de uma nova revisão. Apenas transições administrativas permitidas (como passar de `approved` a `obsolete` quando substituída) ocorrem sem alterar o conteúdo aprovado. Obsoleta não significa apagar ficheiros ou impedir a consulta histórica.

Documentos identificados por tipo, referência, revisão e associação ao artigo/componente. Uma ordem libertada conserva a revisão e os documentos aplicáveis. As revisões não podem apontar silenciosamente para um ficheiro substituído. Mostrar claramente quando existe uma revisão mais recente do que a utilizada pelo trabalho.

### FS-033 — Importações (C/P/V)

C: edição manual, Excel/LM, SolidWorks e WoodTools; NAV fica em backlog. Conforme decisão aprovada **D03**, o **MVP v0.1.0** implementa um formato **Excel/LM validado** (além da edição manual); os importadores dedicados **SolidWorks** e **WoodTools** mantêm-se confirmados no âmbito completo da V1 e permanecem planeados no roadmap posterior. P: normalizar os dados num formato interno comum; cada importador apresenta pré-visualização, unidades, referências, hierarquia, avisos e conflitos antes de confirmar. Não assumir que os formatos das três fontes são iguais. Não exigir acesso direto a CAD na primeira integração se um formato de exportação validado for suficiente.

Fluxo: selecionar origem e ficheiro → interpretar → validar campos, unidades e referências → comparar com dados existentes → escolher criar, atualizar rascunho ou gerar revisão → confirmar → guardar resultado e relatório. Importação inválida não deve deixar uma BOM parcial sem aviso. Reimportar o mesmo conteúdo não deve duplicar linhas.

V: obter amostras reais de LM, SolidWorks e WoodTools; identificar campos, configurações CAD, estrutura de conjuntos, identificação de materiais, tolerâncias e revisões. O mapeamento definitivo fica para uma revisão desta especificação.

Aceitação: importar uma BOM de teste com três níveis e verificar multiplicação; rejeitar ciclo e unidade desconhecida; mostrar diferenças entre revisões; conservar o desenho anterior numa ordem já libertada; repetir importação sem duplicar componentes.

## 6. Percursos, libertação e preparação da produção (PROD-01–09)

### FS-040 — Estrutura fabril e percursos (C/P)

C: Polo 1 especializado em metais, Polo 2 em madeiras; montagem final preferencialmente no Polo 2, possível em ambos. Polos, setores, máquinas e operações configuráveis. Sugestão automática de percursos e edição manual. Separar requisitos técnicos de decisões operacionais.

P: cada operação tem tipo, sequência/dependências, setor, polos/postos elegíveis e condições de entrada. Uma operação pode repetir-se. A matriz de seleção rápida é complementada por edição da sequência. A decisão de localização operacional não implica nova revisão técnica quando não muda requisitos do produto. Alterações depois do início exigem avaliação de material já processado e transferências.

Os nomes de setores e máquinas apresentados durante o levantamento são ilustrativos; não constituem cadastro real da FAMO.

### FS-041 — Libertação (C/P)

C: libertar projeto inteiro, uma zona/subárvore ou um artigo; disponibilidade imediata para fabrico, sem aprovação intermédia obrigatória; admitir início parcial do projeto. P: libertação de parte da quantidade de uma linha, histórico e validação prévia.

Fluxo: selecionar âmbito → mostrar artigos, revisões e quantidades elegíveis → validar dados técnicos e percurso → indicar bloqueios e faltas → confirmar → criar necessidades de operação e transferência → disponibilizar trabalho elegível à produção. Conforme decisão aprovada **D04**, a libertação para fabrico **só é considerada confirmada** quando todas as necessidades e operações elegíveis do âmbito selecionado estiverem efetivamente criadas e disponíveis para produção (se existir processamento durável/assíncrono para âmbitos extensos, a aceitação do pedido não equivale à confirmação da libertação, e falhas não deixam trabalho parcialmente libertado). Não libertar duas vezes a mesma parcela. A operação pode ficar a aguardar material ou predecessora, apesar de a ordem estar libertada. O planeamento organiza trabalho; não cria aprovação adicional obrigatória.

V: estabelecer campos mínimos obrigatórios e comportamento de libertação conjunta quando alguns artigos não são elegíveis. Proposta: apresentar exclusões e exigir confirmação explícita, nunca ignorá-las silenciosamente.

### FS-042 — Lotes e exportação (P/C)

C: exportar Excel para o software de otimização da seccionadora. P: selecionar necessidades libertadas elegíveis por projeto, zona, artigo e lote; consolidar apenas peças compatíveis em material, espessura, dimensões, veio, orlas, acabamento e restrições aplicáveis. Preservar proveniência de cada quantidade. Uma lista consolidada para análise não tem de ser a mesma representação utilizada no ficheiro de interface com o otimizador.

Estados de lote propostos: rascunho → preparado → lançado → em execução → concluído; cancelamento controlado. Gerar pré-visualização ou descarregar novamente o mesmo ficheiro não deve criar um novo lançamento. O lançamento reserva necessidades; a exportação é registada separadamente; só a picagem confirma corte efetivo. Uma anulação após fabrico requer regularização, não devolução cega de todas as necessidades.

Perfil provisório de exportação, folha `Lista de corte`:

| Coluna | Cabeçalho | Origem proposta |
|---|---|---|
| A | REFERENCIA | Referência do componente |
| B | MATERIAL | Código de matéria-prima do otimizador |
| C | acabamento | Campo existente; semântica a validar |
| D | esp | Espessura de corte |
| E | larg | Largura de corte transformada quando aplicável |
| F | comp | Comprimento de corte |
| G | LOJA | Identificador de destino compatível com o formato existente |
| H | OBSERVAÇÕES | Instrução especial, incluindo desfiamento |
| I | DESCRIÇÃO | Descrição do material/placa conforme formato existente |
| J | Prox. Operação | Dimensões finais quando diferentes, conforme regra existente |
| K | Quantidade | Quantidade física a cortar |
| L | ARTIGO | Referência do artigo de origem |

Preservar os cabeçalhos e a ordem até validação real. O HTML existente exclui ferragens, converte códigos de materiais e multiplica quantidades. A nova seleção deve limitar-se a componentes efetivamente destinados ao corte de placas. Códigos, campos obrigatórios, unidades, formatação, restrições de veio e semântica de LOJA fora do retail devem ser testados no otimizador. Não introduzir colunas adicionais sem validar compatibilidade. Se uma linha tiver múltiplas origens e o formato não as suportar, manter linhas distintas ou uma associação interna validada.

<a id="fs-043--rf-corte-001-melaminas-estreitas-cpv"></a>

### FS-043 — RF-CORTE-001: corte de peças estreitas (C/P/V)

C: conforme **D14**, aplicar a qualquer material da lista de corte elegível com orla de topo, identificada por `X` em `L1` ou `L2`; `C1` ou `C2` isoladamente não identificam orla de topo. A referência `L` é a largura final, em mm:

- `0 < L < 85`: corte duplo; largura da tira `máx(120, 2 × L + 10)` mm e `ceil(Q/2)` tiras para Q peças. Se Q for ímpar, a eventual peça excedente é descartada.
- `85 ≤ L < 120`: uma tira de 120 mm por peça, com a indicação `desfiar a L`; não há corte duplo nem excedente por quantidade ímpar.
- `L ≥ 120`: corte normal.
- Se a largura final estiver em falta, a zero ou inválida, sinalizar a linha para revisão, sem a substituir automaticamente pela largura de corte.
- A dimensão de corte transformada e a quantidade de tiras são informação operacional; não substituem a BOM original. A seleção de componentes para corte de placas continua sujeita à FS-042.
- Deve ser possível desligar a regra caso a caso, com autorização de Superadmin, Admin, Gabinete Técnico ou Responsável de Produção.
- P: opções automático, não aplicar, personalizado; guardar motivo e autor de exceção; parâmetros versionados e configuráveis.
- V: clarificar a sequência de orlagem/desfiamento, a confirmação das peças conformes, quantidades não inteiras e os detalhes de registo da exceção e do descarte.

| Caso | Entrada | Resultado esperado com regra padrão |
|---|---|---|
| A | Melamina, final 84 mm, `L1=X`, 2 peças | 1 tira de 178 mm; potencial de 2 peças |
| B | Melamina, final 84 mm, `L1=X`, 3 peças | 2 tiras de 178 mm; potencial de 4 peças; 1 excedente descartado |
| C | Melamina, final 85 mm, `L2=X`, 3 peças | 3 tiras de 120 mm, `desfiar a 85 mm`; sem excedente |
| D | Melamina, final 119 mm, `L1=X`, 2 peças | 2 tiras de 120 mm, `desfiar a 119 mm` |
| E | Melamina, final 120 mm, `L1=X` | Corte normal |
| F | Melamina, final 50 mm, `L1=X`, 3 peças | 2 tiras de 120 mm; fórmula de 110 mm elevada ao mínimo; 1 excedente descartado |
| G | MDF não melamínico, final 80 mm, `L1=X`, 3 peças | 2 tiras de 170 mm; potencial de 4 peças; 1 excedente descartado |
| H | Melamina, final 80 mm, sem `X` em `L1/L2` | Corte normal |
| I | Melamina, final 99 mm, corte 120 mm, `L1=X`, 3 peças | 3 tiras de 120 mm, `desfiar a 99 mm`; sem excedente |
| J | Largura final em falta, a zero ou inválida | Sinalizar a linha para revisão |
| K | Final 80 mm, `L1=X`, regra desligada por perfil autorizado | Corte normal |

Uma tira cortada não equivale automaticamente a duas peças conformes; confirmar resultado na operação de desfiamento. A regra atual de 100 mm + 26 mm permanece na aplicação existente, mas não deve ser reutilizada na implementação futura.

Aceitação: libertar somente uma zona e exportar apenas necessidades elegíveis; exportar novamente sem duplicar lançamento; executar casos A–K e verificar permissões; validar um Excel no otimizador real e reconciliar quantidades com a origem.

## 7. Fabrico e picagens

### FS-050 — Lista de trabalho (P)

Ao abrir o modo terminal, apresentar trabalhos do polo/setor/posto autorizado, agrupáveis por projeto, zona, artigo ou referência. Mostrar revisão aplicável, prioridade, prazo, quantidades necessárias, disponíveis, concluídas, pendentes e bloqueios. Separar trabalho elegível de trabalho futuro a aguardar material ou operações predecessoras. Permitir consulta de desenhos e instruções sem editar dados técnicos.

Estados persistidos da operação (alinhados com `DATA_MODEL.md` e decisão aprovada **D05**): a aguardar (`waiting`) → disponível (`ready`) → em execução (`in_progress`) → concluída (`completed`), mais cancelada (`cancelled`) mediante autorização. Conforme **D05**, «parcialmente concluída» é uma **condição derivada** das quantidades realizadas (`0 < quantidade conforme creditada < quantidade planeada`), apresentada na interface e nos indicadores sem constituir um estado persistido redundante. Bloqueio é condição independente e pode coexistir com progresso parcial. Uma operação com conclusão parcial pode disponibilizar a parcela conforme à operação seguinte quando o percurso permitir. A conclusão de uma operação não implica conclusão de todas as operações do componente.

### FS-051 — Registar produção (P)

Fluxo: selecionar trabalho → consultar revisão e quantidade disponível → indicar quantidade OK e NOK, máquina quando aplicável e observações → validar → confirmar → atualizar saldos e dependências → mostrar resultado. Registar utilizador, data/hora, posto, polo, operação, origem e revisão. O campo NOK não conta como produção conforme. Se houver quantidade rejeitada, permitir registar ocorrência relacionada; não assumir automaticamente que toda a rejeição exige refabrico.

Suportar seleção manual, quantidade individual e picagem em grupo. Uma picagem em grupo deve apresentar linhas e quantidades antes de confirmar; cada linha conserva rastreabilidade. Proposta: validar o conjunto e não gravar parcialmente sem explicitar o resultado. Reenvio por falha de ligação não duplica o registo. Uma correção autorizada deve avaliar se o material já foi consumido, transferido ou embalado antes de reverter saldos.

Exemplo: 20 componentes necessários, 12 OK já registados. Uma picagem de 6 OK e 2 NOK não conclui o trabalho: ficam 18 OK e 2 unidades por satisfazer, sujeitas a recuperação, aceitação ou refabrico. A quantidade processável depende do material efetivamente disponível na operação.

### FS-052 — Identificação física (C/P/V)

C: etiquetas da seccionadora sem código de barras; suporte futuro a códigos e câmara de telemóvel. P: fichas de acompanhamento ou etiquetas próprias com identificador estável de trabalho, componente, lote, subconjunto ou volume; o código identifica a entidade, não substitui autenticação nem a base de dados. Dados impressos incluem referência legível e revisão/lote quando aplicável. Identificadores desconhecidos, anulados ou fora do contexto do terminal apresentam erro explícito.

V: granularidade do código, impressoras, formatos, identificação após desfiamento e compatibilidade de leitores/câmaras. Não depender desta funcionalidade para iniciar picagens manuais. Não confundir uma leitura com confirmação automática de quantidade quando o código representa um lote.

Aceitação: picar 12 de 20 unidades e visualizar saldo de 8; rejeitar picagem superior à disponibilidade; repetir submissão sem duplicação; corrigir uma picagem com auditoria; impedir picagem de componente bloqueado; consultar trabalho pelo telemóvel e terminal Ubuntu.

## 8. Ocorrências, tarefas e alterações técnicas (OCC-01–08)

### FS-060 — Registo e classificação (C/P)

C: ocorrências simples de produção, transporte e instalação, incluindo encaminhamento técnico e atribuição de tarefas. P: campos identificador, projeto/zona, trabalho, artigo/componente, revisão, operação, quantidade afetada, categoria, descrição, prioridade, autor, data, responsável, anexos e estado. Contexto preenchido automaticamente quando aberto a partir de um trabalho; admitir ocorrência sem componente específico quando o problema é geral.

Categorias iniciais propostas: erro de corte, maquinação, montagem, acabamento, dano, material incorreto/em falta, erro de desenho, programa CNC, construção, BOM/LM, esclarecimento técnico, diferença de transferência, transporte e instalação. Categorias configuráveis. A ocorrência pode ser informativa e não bloquear fabrico.

Estados propostos: aberta → em avaliação → em resolução → a validar → encerrada. Reabertura autorizada com motivo; anulação com histórico. Prioridades baixa, normal, alta, urgente. O encerramento não deve apagar tarefas nem levantar bloqueios sem confirmação adequada.

### FS-061 — Bloqueio seletivo (C/P)

C: operador pode bloquear o componente afetado; restantes trabalhos continuam; desbloqueio autorizado. P: associar bloqueio à necessidade concreta do projeto, revisão e contexto de produção, em vez de bloquear globalmente todas as utilizações da referência. Se o problema for transversal, um responsável poderá avaliar e alargar explicitamente o âmbito. Registar quantidade/lote afetado quando identificável.

Um bloqueio impede novas operações sobre o material afetado e a sua disponibilização para operações dependentes; uma operação independente continua. Distinguir estado bloqueado de estado a aguardar componente. A aplicação não interrompe fisicamente uma máquina nem substitui procedimentos de segurança industrial. Material em trânsito, já consumido ou expedido exige alerta e avaliação, não reversão automática.

Desbloquear: utilizador autorizado consulta ocorrência → confirma resolução/decisão e revisão válida → verifica saldos e tarefas impeditivas → regista motivo → reavalia disponibilidade. Se existirem vários bloqueios ativos, resolver um não levanta os restantes.

### FS-062 — Resolução de produção (C/P)

| Decisão | Efeito proposto |
|---|---|
| Recuperação | Criar operação/tarefa de correção; material permanece indisponível até confirmação de conformidade |
| Refabrico | Criar necessidade adicional associada à rejeição; percursos e quantidades avaliados; não aumentar encomenda original |
| Aceitação | Utilizador autorizado regista concessão e quantidade aceite; material volta a ficar elegível se não tiver outros bloqueios |

O refabrico pode começar na primeira operação ou numa etapa adequada se existir material recuperável. Não contar simultaneamente peça rejeitada e substituta como duas unidades da encomenda. Se a recuperação tiver sucesso depois de lançado refabrico, avaliar excedente e cancelar apenas necessidades ainda não executadas, quando autorizado.

### FS-063 — Tarefas (C/P)

C: atribuição a utilizadores para resolução de problemas produtivos e técnicos. P: uma ocorrência pode ter várias tarefas; tarefa tem título, descrição, responsável individual, prioridade, prazo opcional, estado, ligação à ocorrência/projeto e comentários. Pode ser reatribuída com histórico.

Conforme decisão aprovada **D06**, os estados explícitos da tarefa são: **pendente (`pending`)**, **em curso (`in_progress`)**, **a validar (`awaiting_validation`)**, **concluída (`completed`)** e **cancelada (`cancelled`)**:

| Transição | Ator autorizado (sujeito à matriz final V-07) | Regra |
|---|---|---|
| `pending → in_progress` | Responsável atribuído (ou gestor/admin.) | Início da execução da tarefa |
| `in_progress → awaiting_validation` | Responsável atribuído | Submissão da execução/evidência para verificação |
| `awaiting_validation → completed` | Utilizador autorizado (responsável da ocorrência, GT, responsável de produção ou admin., conforme natureza da tarefa) | Validação formal da resolução; regista validador e instante |
| `awaiting_validation → in_progress` | Utilizador autorizado para validação | Devolução por insuficiência/correção pendente, com motivo obrigatório |
| `pending` / `in_progress` / `awaiting_validation → cancelled` | Utilizador autorizado (responsável da ocorrência/gestor/admin.) | Cancelamento auditado com motivo, preservando histórico |

Área pessoal mostra tarefas atribuídas, tarefas pendentes de validação e respetivos bloqueios. Encaminhamento por categoria pode sugerir equipa, mas a atribuição individual deve ser inequívoca. Notificar o responsável e os validadores aplicáveis.

Exemplo: erro CNC de lateral → tarefa de análise técnica → correção do programa → validação da revisão → avaliação de peças já produzidas → refabrico necessário → confirmação e desbloqueio. Não obrigar todas as ocorrências a cumprir todas estas etapas.

### FS-064 — Alterações técnicas em curso (P)

Alterar desenho, construção, programa CNC ou LM após libertação requer análise de impacto. Mostrar necessidades não lançadas, em execução, concluídas, transferidas, montadas, embaladas e expedidas associadas à revisão anterior. O GT cria e valida a revisão corrigida; um responsável decide que trabalhos passam a utilizar a nova revisão e como tratar material existente. A revisão anterior continua consultável. Não atualizar todas as ordens por substituição de um ficheiro com o mesmo nome.

Aceitação: operador bloqueia lateral de madeira; corte de estrutura metálica permanece disponível; montagem dependente aguarda material. Criar tarefa técnica e refabrico de uma unidade, sem duplicar necessidade. Utilizador sem permissão não desbloqueia. Corrigir programa mantendo acesso à revisão utilizada na picagem anterior. Encerrar ocorrência sem deixar trabalho impeditivo indevidamente disponível.

## 9. Logística interna

### FS-070 — Necessidades e preparação (C/P)

C: transferências nos dois sentidos, de componentes e subconjuntos, com necessidades identificadas automaticamente segundo percurso e polo de operação/consumo. P: admitir artigos completos e consolidação de vários projetos no mesmo envio, mantendo linhas de origem. A necessidade de transferência não equivale a uma transferência física criada.

Fluxo: detetar mudança de polo entre operações → consultar necessidade e saldo conforme disponível → selecionar linhas e quantidades → reservar material → gerar documento interno → confirmar saída → receber no destino. Não reservar o mesmo material para duas transferências. Quantidades podem ser inferiores à necessidade total. Uma transferência pode ocorrer entre operações intermédias e não apenas após conclusão de fabrico.

### FS-071 — Estados e receção (C/P)

| Estado proposto | Transição e efeito |
|---|---|
| Rascunho | Seleção editável, sem saída física |
| Em preparação | Material reservado na origem |
| Em trânsito | Saída confirmada; saldo retirado da origem e colocado em trânsito |
| Parcialmente recebido | Parte recebida e conferida; diferença mantém-se pendente |
| Recebido | Todas as quantidades regularizadas por receção integral |
| Encerrado com divergência | Diferença não recuperada regularizada por decisão autorizada e ocorrência (P) |
| Anulado | Apenas antes da saída, ou por fluxo de regularização autorizado; histórico preservado |

C: receção integral com uma ação, receção individual por linha e quantidade e receções parciais. P: mostrar resumo antes de confirmar receção integral; receções sucessivas acumulam sem ultrapassar enviado; excesso, falta e dano criam divergência para avaliação. Apenas quantidade recebida conforme fica disponível no destino. Material fisicamente recebido mas danificado fica identificado e segregado funcionalmente; não o manter artificialmente em trânsito. O tratamento contabilístico/físico das divergências deve ser validado com logística.

Exemplo: envio de 40 suportes, receção de 38 conformes. Destino recebe saldo de 38, permanecem 2 pendentes. Se as restantes 2 chegarem depois, concluir receção; se forem perdidas, regularizar diferença com ocorrência, sem criar saldo fictício. Uma receção integral posterior não volta a adicionar as 38 já registadas.

### FS-072 — Documentos e impressão (P/V)

Documento interno com referência, origem, destino, data, linhas, quantidades, projeto/zona e responsáveis. QR opcional. Histórico de versões e reimpressão não gera novo envio. Impressão automática nos dois polos depende de validação do mecanismo atual. O documento interno não substitui documentação oficial de transporte; requisitos legais e administrativos ficam fora desta especificação até levantamento.

Aceitação: transferir 12 unidades P1→P2 e 6 P2→P1; confirmar receção total de uma, parcial da outra; impedir duplicação e envio superior ao saldo; registar diferença e disponibilizar só quantidades conformes; recalcular montagem no destino.

## 10. Montagem e modalidades de fornecimento

### FS-080 — Modalidade (C/P)

C: quatro modalidades por artigo no projeto. P: adaptar percurso e requisitos de conferência à modalidade, permitindo ajustes técnicos.

| Modalidade | Requisito operacional típico |
|---|---|
| Completamente montado | Montar subconjuntos e artigo final; embalar |
| Parcialmente montado | Montar subconjuntos definidos; conferir restantes peças; embalar |
| Desmontado | Conferir componentes e ferragens; dispensar montagem final não requerida |
| Componente individual | Fabricar ou aprovisionar a referência solicitada; conferir e embalar |

A modalidade não deve apagar operações técnicas necessárias (ex.: montagem de ferragem incorporada numa peça). Alteração após início requer análise de impacto nas operações e volumes existentes. A instalação no cliente é uma dimensão independente da modalidade de fornecimento.

### FS-081 — Disponibilidade e consumo (P)

Quantidade montável = mínimo, entre todos os componentes obrigatórios, da quantidade conforme disponível no polo de montagem dividida pela necessidade unitária, arredondada por defeito para unidades discretas, limitada à quantidade por montar. Considerar revisões compatíveis, reservas, material bloqueado, consumo anterior e componentes comprados. Não utilizar stock em trânsito. Uma BOM multinível deve considerar os filhos diretos necessários a cada operação de montagem, sem consumir novamente os componentes já incorporados num subconjunto.

Exemplo: 20 balcões, cada um com 1 estrutura, 2 laterais, 1 tampo, 4 pés; disponíveis 16 estruturas, 40 laterais, 12 tampos, 80 pés → 12 balcões possíveis. Ao montar 5, consumir 5 estruturas, 10 laterais, 5 tampos e 20 pés e produzir 5 balcões. Restam 7 montáveis com o saldo, sem reutilizar componentes consumidos.

V: como confirmar disponibilidade das ferragens e componentes comprados sem integração NAV; proposta de confirmação manual de aprovisionamento até existir fonte validada. A aplicação não assume stock ERP atualizado.

Aceitação: montar parcialmente, impedir consumo duplo, alterar polo de montagem antes do início e recalcular transferência; artigo desmontado pode avançar para embalagem sem montagem final; validar as quatro modalidades.

## 11. Embalagem, volumes e expedição

### FS-090 — Volumes (C/P)

C: gestão individual de volumes. P: identificador único, projeto/destino, tipo, conteúdo por referência e quantidade, localização, dimensões exteriores, peso bruto, responsável, estado e etiqueta. Permitir um artigo repartido por vários volumes e vários artigos/componentes no mesmo volume, mantendo origem e destino. Dimensões/peso opcionais até requisitos reais definidos. Agrupamento em paletes proposto; uma palete que agrupa volumes não duplica quantidades do conteúdo.

Fluxo: selecionar material elegível → criar volume → associar conteúdo → conferir → fechar embalagem → imprimir etiqueta/packing list → disponibilizar para carregamento. Material reservado num volume não pode ser atribuído simultaneamente a outro. Reabrir embalagem exige autorização e atualiza conteúdo, documentos e disponibilidade; não reabrir material expedido sem regularização.

Estados propostos: em preparação, embalado, reservado para expedição, carregado, expedido, anulado. Conteúdo de artigo desmontado deve ser conferido segundo a composição de fornecimento; não exigir montagem inexistente. O artigo só é integralmente expedido quando todas as parcelas obrigatórias correspondentes foram expedidas. A granularidade para associar parcelas a unidades de artigos idênticos deverá ser definida no modelo de dados (V).

### FS-091 — Etiquetas e packing lists (P/V)

Gerar etiqueta com identificador legível, projeto, destino, conteúdo resumido, número do volume quando aplicável, dimensões/peso conhecidos e código QR quando implementado. Não incluir símbolos de manuseamento sem confirmação do conteúdo. Packing list por projeto, destino/zona ou expedição, em PDF e Excel, com linhas de volumes e conteúdo, totais e identificação da versão. Distinguir volumes físicos de paletes agrupadoras e não somar pesos desconhecidos como zero sem aviso. V: formatos reais, impressoras e campos exigidos pela logística.

### FS-092 — Expedição (C/P)

C: conclusão de fabrico distinta de expedição, com confirmação de saída física. P: criar expedição com destino, data prevista, responsável, volumes e quantidades; permitir carregamento por seleção individual ou confirmação total, manual e futuramente por código; controlar diferenças. Estados: preparada → em carregamento → carregada → expedida; cancelamento antes de saída, regularização após saída. Expedições parciais deixam necessidades restantes abertas. Confirmar saída apenas de volumes efetivamente carregados e autorizados. Reimprimir packing list não altera estado.

Aceitação: artigo desmontado em 4 volumes, expedir 3 e manter artigo parcialmente expedido; expedir quarto e concluir necessidade; agrupar caixas numa palete sem dupla contagem; impedir volume numa segunda expedição ativa; distinguir carregado de expedido.

## 12. Instalação e encerramento

### FS-100 — Instalação (C/P)

C: alguns projetos terminam após expedição, outros incluem instalação pela FAMO; danos de transporte e componentes em falta são ocorrências. P: opção de instalação herdada do projeto e configurável por zona; interface móvel para consultar desenhos, volumes, tarefas e registar quantidades instaladas. Mostrar material expedido, recebido no local quando registado, instalado e pendente; não assumir que expedição equivale a instalação. Registar responsável, data, quantidade, observações e anexos quando aplicável. Ocorrência no destino pode gerar tarefa técnica ou refabrico associado ao projeto original.

### FS-101 — Encerramento (P)

Verificar requisitos técnicos concluídos, quantidades fornecidas, operações obrigatórias, transferências regularizadas, expedição integral, instalação se aplicável e ocorrências/tarefas impeditivas resolvidas. Mostrar razões que impedem encerramento. Um utilizador autorizado confirma o encerramento. Uma alteração posterior exige reabertura auditada ou fluxo de assistência associado; não perder histórico. Critérios de entrega/aceitação contratual adicionais ficam por validar; para projeto sem instalação, utilizar a expedição como marco final conforme decisão confirmada.

Aceitação: projeto sem instalação fecha após expedição e restantes condições; projeto com instalação não fecha enquanto houver trabalho obrigatório pendente; ocorrência de dano cria necessidade de substituição sem duplicar pedido comercial; reabertura conserva histórico.

## 13. Áreas transversais (P)

### FS-110 — Dashboard e indicadores

Dashboard por perfil, com acesso ao detalhe dos projetos ativos, prazos, bloqueios, ocorrências e tarefas. Mostrar denominadores e distinguir sem dados, não aplicável e zero concluído. Não apresentar ocupação de máquinas ou risco previsto de atraso como facto sem dados de capacidade.

| Indicador | Fórmula inicial proposta |
|---|---|
| Desenvolvimento | Linhas de artigo validadas / linhas que requerem validação |
| Libertação | Unidades libertadas / unidades requeridas, apenas unidades compatíveis |
| Fabrico | Quantidades conformes creditadas por operação / quantidades planeadas por operação, dentro do mesmo tipo de unidade |
| Transferência | Quantidades conformes recebidas / necessidades de transferência, por unidade e percurso |
| Montagem | Unidades montadas / unidades que exigem montagem |
| Embalagem | Unidades de fornecimento com conteúdo completo embalado / unidades requeridas |
| Expedição | Unidades de fornecimento integralmente expedidas / unidades requeridas |
| Instalação | Unidades instaladas / unidades que exigem instalação |

Limitar crédito de progresso à necessidade original; apresentar excedentes e refabrico separadamente. Nos indicadores de fabrico, não tratar somas de quantidades de operações como horas ou esforço. Não agregar unidades incompatíveis; usar vistas separadas ou contagem de linhas explicitamente identificada. Sem denominador conhecido, apresentar indeterminado; sem operações aplicáveis, apresentar N/A. A alteração de âmbito pode reduzir progresso e deve ser visível. Fórmulas finais serão validadas com responsáveis antes da implementação.

### FS-111 — Prazos e prioridades

Marcos por projeto/zona e, quando necessário, artigo: entrada GT, desenvolvimento, fabrico, expedição, instalação. Guardar datas planeadas e reais; alterar prazo com histórico. Atrasado quando marco obrigatório não concluído ultrapassa data prevista. Próximo do prazo segundo janela configurável. Timeline/Gantt simples representa sobreposição; não é planeador de capacidade nem gera automaticamente datas exequíveis. Prioridade configurável e editável por responsável.

### FS-112 — Notificações

Centro interno de notificações com evento, origem, destinatário, data, estado lida/não lida e ligação ao registo. Eventos: libertação, tarefa atribuída, bloqueio, revisão corrigida, transferência enviada/recebida com diferença, prazo próximo/ultrapassado, ocorrência e resolução. Destinatários segundo responsabilidade e âmbito; evitar duplicações e não divulgar informação sem permissão. Ler notificação não resolve tarefa nem bloqueio. Teams/email ficam em backlog.

### FS-113 — Pesquisa

Pesquisa global por referência, descrição, projeto, zona, artigo, componente, documentos (metadados inicialmente), ocorrência, tarefa, transferência, volume e expedição. Resultados classificados por tipo e com navegação ao detalhe. Respeitar autorização tanto na pesquisa como no acesso direto. Pesquisa de conteúdo integral de desenhos ou PDFs não é requisito confirmado. Atalho Ctrl+K proposto no desktop.

### FS-114 — Administração

Configurar contas, perfis, permissões, polos, setores, operações, máquinas, terminais, materiais, códigos de exportação, regras de fabrico, categorias, prioridades, modelos de documentos e notificações. Desativar elementos já utilizados em vez de eliminar referências históricas. Alterações de regras não reescrevem lotes lançados; manter versão aplicável e autor. Não expor credenciais, segredos ou dados de infraestrutura em interfaces de consulta.

### FS-115 — Auditoria

Registar ações relevantes com identidade, data/hora, objeto, ação, valores anteriores/novos quando aplicável e motivo. Histórico de revisões, libertações, exportações, picagens, reservas, bloqueios, ocorrências, transferências, volumes e expedições. Não guardar palavras-passe nem segredos no histórico. Consultas e exportação de auditoria restritas. Retenção e política de dados pessoais dependem de aprovação FAMO. Correções de movimentos conservam ligação ao original.

Aceitação: dashboard reflete picagem e bloqueio reais; pesquisa não revela projeto sem acesso; tarefa atribuída notifica apenas destinatários autorizados; prazo vencido aparece como atraso; alteração de regra não muda Excel de lote histórico; correção de picagem apresenta autor e motivo.

## 14. Requisitos de interação e qualidade

Manter identidade visual do HTML de referência: cabeçalho verde escuro #0e2b22, destaque #0e5a43, fundo #eef1ee, família IBM Plex, tabelas técnicas compactas no desktop e modos claro/escuro propostos. Em terminal tátil, controlos adequados ao toque, ações frequentes visíveis, confirmação clara de operações irreversíveis e mensagens de erro compreensíveis. No telemóvel, evitar depender de tabelas largas para picagem, receção e instalação.

P: estados de carregamento e erro; impedir duplo clique de submissão; identificar conflito de alterações concorrentes e pedir atualização; preservar rascunhos quando viável. Não declarar sucesso antes de confirmação do servidor. Funcionamento offline fica em backlog: em caso de falha de rede, informar que a operação não foi confirmada e permitir recuperação segura sem duplicação.

Segurança, HTTPS, proteção de palavras-passe, autorização no servidor, backups/restauro, monitorização e separação exclusiva da infraestrutura FAMO conforme PRD. Metas de desempenho e disponibilidade e stack tecnológica são tratadas na arquitetura técnica. Não reutilizar dados, credenciais ou propriedade intelectual da FAMO em projetos pessoais.

## 15. Cenários de aceitação integrados

Os dados abaixo são fictícios. Os cenários são critérios candidatos, não resultados de testes executados.

| ID | Cenário | Resultado esperado | Referência |
|---|---|---|---|
| AC-01 | Projeto de hotel com zonas multinível e artigos na raiz | Árvore livre; necessidades separadas da BOM | FS-020/031 |
| AC-02 | BOM com componente partilhado e três níveis | Multiplicação e proveniência corretas; ciclo rejeitado | FS-031 |
| AC-03 | Importar LM e repetir importação | Pré-visualização e ausência de duplicados | FS-033 |
| AC-04 | Libertar uma zona enquanto outra está em desenho | Trabalho elegível disponível imediatamente, restante não libertado | FS-041 |
| AC-05 | Reexportar lote e tentar lançar mesma quantidade | Mesmo histórico de lançamento, sem duplicação | FS-042 |
| AC-06 | Casos de materiais elegíveis, limites 84/85 e 119/120 mm, orla e quantidade ímpar | Regra e exceções conforme FS-043; excedente identificado e descartado | FS-043 |
| AC-07 | Testar Excel real no otimizador | Formato aceite e quantidades/dimensões reconciliadas | FS-042/043 |
| AC-08 | Dois operadores no mesmo terminal Ubuntu | Identidade de cada picagem preservada | FS-010/012/051 |
| AC-09 | Duas submissões concorrentes para últimas unidades | Apenas quantidade elegível confirmada, sem saldo negativo | FS-003/051 |
| AC-10 | Erro CNC bloqueia lateral, estrutura metálica independente | Lateral indisponível; estrutura continua; tarefa atribuída | FS-061/063 |
| AC-11 | Refabricar peça rejeitada | Nova necessidade ligada à ocorrência, sem duplicar encomenda | FS-062 |
| AC-12 | Alterar desenho após picagens | Revisão anterior preservada; impacto avaliado | FS-032/064 |
| AC-13 | Transferência P1→P2 e P2→P1 | Origem/trânsito/destino coerentes | FS-070/071 |
| AC-14 | Receber 38 de 40, depois 2 | Receção parcial seguida de total; sem duplicação | FS-071 |
| AC-15 | Receção com dano ou perda | Ocorrência e saldo conforme; divergência regularizada | FS-071 |
| AC-16 | Montar 5 unidades de uma BOM com componentes partilhados | Consumo correto e disponibilidade recalculada | FS-081 |
| AC-17 | Quatro modalidades de fornecimento | Apenas operações requeridas impedem conclusão | FS-080 |
| AC-18 | Artigo em quatro volumes, expedir três | Estado parcial; último volume conclui fornecimento | FS-090/092 |
| AC-19 | Volume carregado mas camião ainda na fábrica | Não expedido | FS-092 |
| AC-20 | Projeto com e sem instalação | Encerramento conforme modalidade; danos via ocorrências | FS-100/101 |
| AC-21 | Operador tenta editar BOM ou desbloquear sem autorização | Ação rejeitada no servidor | FS-011/061 |
| AC-22 | Alterar regra ou corrigir picagem | Histórico preservado; dados anteriores rastreáveis | FS-114/115 |
| AC-23 | Falha de rede após submissão | Estado verificável e repetição segura | FS-003/14 |
| AC-24 | Restaurar backup em ambiente de teste | Dados e documentos consistentes; acessos preservados | PRD RNF-07 |

## 16. Validações pendentes e limites

| ID | Tema | Validação necessária |
|---|---|---|
| V-01 | Importações | Amostras reais LM, SolidWorks, WoodTools e mapeamentos |
| V-02 | Seccionadora | Excel real, códigos, semântica de LOJA, formato de unidades, veio e campos obrigatórios |
| V-03 | Melaminas | Largura base/final, identificação da orla de topo, sequência e excedentes, quantidade ímpar |
| V-04 | Estrutura fabril | Cadastro efetivo de setores, máquinas, operações e exceções |
| V-05 | Terminais | Browser, resolução, rede, HTTPS, sessões e kiosk |
| V-06 | Identificação | Etiqueta/ficha, QR, desfiamento, impressoras e impressão remota |
| V-07 | Autorização | Matriz de perfis, âmbito de acesso, responsáveis de qualidade e desbloqueio |
| V-08 | Aprovisionamento | Confirmação de disponibilidade comprada/subcontratada sem NAV |
| V-09 | Logística | Divergências, danos, documentos oficiais, formatos de volumes e paletes |
| V-10 | Fornecimento | Associação de parcelas/volumes a unidades de artigo e conferência de kits |
| V-11 | Indicadores | Denominadores, unidades, marcos e janelas de alerta |
| V-12 | Infraestrutura | Alojamento, rede, backups, segurança, autorização TI e requisitos não funcionais |
| V-13 | Piloto e migração | Aprovação formal do piloto Lacoste, reconciliação de dados e ficheiros |
| V-14 | Âmbito | Aprovar propostas DEC e estabelecer prioridade das entregas e importações |

Backlog mantido: NAV/Business Central, APS avançado, offline, QMS completo, custos industriais, Teams/email, integração direta com máquinas/otimizador, automatização de impressão após validação. Suporte a códigos e fichas próprias é requisito pretendido, mas a sua calendarização não deve bloquear a primeira entrega operacional com picagens manuais.

## 17. Rastreabilidade com o PRD

| PRD | Especificação | Decisões relacionadas (grupos) |
|---|---|---|
| §§1–5, PRJ-01–06 | FS-001–003, FS-020 | DEC-001–019, 039–048 |
| ENG-01–08 | FS-030–033 | DEC-020–038 |
| PROD-01–09 | FS-040–043 | DEC-039–072 |
| §§6.4–6.5 | FS-010–012, FS-050–052 | DEC-061–085 |
| OCC-01–08 | FS-060–064 | DEC-086–099 |
| §6.7 | FS-070–072 | DEC-065–069, 100–105 |
| §6.8 | FS-080–081 | DEC-106–112 |
| §6.9 | FS-090–092 | DEC-113–121 |
| §6.10 | FS-100–101 | DEC-122–129 |
| §6.11 e §7 | FS-110–115, §14 | DEC-130–140 |

A tabela é um mapa de cobertura por grupos, não uma aprovação individual das decisões propostas. O registo consolidado do PRD mantém a distinção C/P; em caso de conflito, validar com os responsáveis e atualizar ambos os documentos antes de implementar. Não inferir que uma decisão proposta está aprovada apenas por estar descrita em pormenor nesta especificação.

## 18. Próximos documentos e revisão

O modelo de dados deverá formalizar entidades, relações, revisão, granularidade de necessidades, saldos e eventos. A arquitetura técnica definirá stack, segurança, rede, armazenamento de ficheiros, concorrência e deployment. O roadmap estabelecerá entregas incrementais e critérios de conclusão, começando por um fluxo vertical projeto → BOM → libertação → lista de corte → picagem.

| Versão | Data | Alteração |
|---|---|---|
| 0.1.0 | 2026-12-04 | Primeira especificação funcional baseada no PRD; propostas e validações pendentes explicitadas |
| 0.1.1 | 2026-12-05 | Harmonização com as decisões aprovadas D03–D07 e D09 (`docs/DECISIONS.md`): âmbito MVP v0.1.0 e Excel/LM inicial, confirmação de libertação (D04), condição derivada «parcialmente concluída» (D05), transições e permissões do estado «A validar» em tarefas (D06) e imutabilidade técnica das revisões a partir da aprovação (D07) |

**Fim do documento.**
