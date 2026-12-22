# FAM-002 — Contrato de trabalho Excel/LM e XLSX da seccionadora

**Estado: fluxo atual documentado; aceitação global da FAM-002 pendente.** O Product Owner (PO) confirmou a validade de uma amostra PDF de entrada e a aceitação pelo otimizador de uma amostra XLSX concreta de saída; isso não valida todas as variantes nem substitui o ensaio formal da FAM-036. Este documento descreve também o comportamento do código atual. A [D03](DECISIONS.md#d03--importação-inicial-restrita-a-um-formato-excellm-validado-no-mvp) exige um formato Excel/LM **validado** no MVP; a existência do importador atual não demonstra essa validação. A exportação abaixo segue o perfil provisório da [FS-042](FUNCTIONAL_SPEC.md#fs-042--lotes-e-exportação-pc); a regra futura consta da [FS-043](FUNCTIONAL_SPEC.md#fs-043--rf-corte-001-melaminas-estreitas-cpv).

## 1. Fluxo real: importação da pasta e lista por artigo

Na FAMO, o utilizador seleciona a **pasta inteira do projeto**, com subpastas por referência que podem conter listas de corte em PDF e Excel, ficheiros CAD e desenhos gerais e de componentes em PDF. A aplicação também aceita selecionar apenas uma pasta de referência quando o nome satisfaz o padrão reconhecido. A descrição seguinte distingue o conteúdo da pasta do que o [importador efetivamente processa](../frontend/src/lacoste/workflows.ts#L2658):

- **Identificação:** numa pasta de projeto, o nome da subpasta imediatamente abaixo da raiz determina a referência; um sufixo final no formato ` - <quantidade>UN` é removido e essa quantidade não é usada na importação. A aplicação procura um artigo existente pela referência, sem distinguir maiúsculas; se não existir, prepara um novo artigo. A referência lida nos metadados da lista não substitui a identidade do artigo.
- **Lista de corte:** a aplicação procura ficheiros diretamente na pasta da referência. Prefere um PDF cujo nome contenha `lista de corte`; só usa um Excel `.xls`, `.xlsx` ou `.xlsm` com essa expressão no nome se não existir PDF candidato. Exclui ficheiros Excel iniciados por `~$`. Se houver vários PDFs candidatos para uma referência, o utilizador escolhe qual importar. O mesmo se aplica aos ficheiros Excel quando não existe PDF candidato. A escolha apresenta os nomes e as datas de modificação antes da importação.
- **Desenho geral e imagem:** PDFs cujo nome comece por `10.` são carregados e associados como desenhos gerais; uma imagem `folder.jpg`, `folder.jpeg` ou `folder.png` diretamente na pasta da referência pode ser carregada como imagem geral. Na reimportação, ficheiros em falta ou considerados mais recentes podem substituir os anteriores.
- **Desenhos de componentes:** ficheiros PDF, PNG ou JPEG com prefixo `03.4` ou `3.4`, ou situados numa pasta com esse prefixo dentro da referência, são carregados e associados ao artigo. O nome é comparado com as peças da lista, por normalização e regras de correspondência; se não houver correspondência, o desenho pode ser guardado sem ligação a uma peça.
- **Programas CNC:** ficheiros `.pgmx`, `.mpr`, `.pgm` e `.cix` são identificados pela extensão e associados a uma peça pelo nome da peça ou do programa. O importador regista o nome e a máquina correspondente, mas não carrega o conteúdo do programa como anexo. Os programas sem peça correspondente aparecem no resumo.
- **Restantes ficheiros CAD e outros ficheiros não reconhecidos:** não são lidos nem associados por este importador; permanecem na pasta de origem. O código pode preencher um campo de localização CAD com um caminho construído pela lógica histórica, se estiver vazio; isso não significa que o ficheiro CAD tenha sido importado nem que o caminho corresponda à pasta selecionada.

Se o PDF escolhido estiver ilegível ou não produzir linhas reconhecíveis, **não há tentativa automática do Excel**. A lista existente não é substituída nesse caso; o problema aparece no resumo por referência. Outras informações ou referências podem ainda ser guardadas, pelo que a importação não é uma transação global. Se não existir qualquer lista candidata, esta não é carregada. Quando a lista é reconhecida, a substituição tenta preservar dados de linhas anteriores por peça normalizada através de [`mergeCutRows`](../frontend/src/lacoste/routingRules.ts#L104).

### Relação entre entrada e saída

A lista de entrada descreve as peças de **um artigo** e pode indicar a quantidade de móveis de referência (`Qtd móveis`). Na exportação por projeto, a aplicação calcula para cada linha `Q da lista / (Qtd móveis ou 1) × quantidade do artigo no projeto`; se a quantidade de referência faltar ou for zero, usa `1`. Depois aplica a regra de corte atual quando as suas condições são satisfeitas. Não há multiplicação de uma BOM multinível neste fluxo.

A lista por artigo é a base técnica importada ou o [XLSX da ficha do artigo](../frontend/src/lacoste/workflows.ts#L2952), com folha `CORTE` e colunas próprias dessa lista. O XLSX A–L para a seccionadora reúne as linhas dos artigos dos projetos selecionados, já calculadas para as quantidades pedidas; **não agrupa necessariamente linhas iguais numa única linha**. Existe também exportação A–L para um artigo e quantidade escolhidos. Fonte: [seleção de artigo/projeto](../frontend/src/lacoste/workflows.ts#L2857) e [construção da saída](../frontend/src/lacoste/workflows.ts#L3106).

## 2. Estrutura de entrada: comportamento atual

O importador de lista de corte lê as colunas **por posição**, não por correspondência de nomes. A primeira coluna é a primeira célula preenchida da linha; células vazias iniciais são ignoradas. Os nomes abaixo são os apresentados pela aplicação, não uma lista de cabeçalhos cuja presença ou ordem seja validada. A interface indica dimensões finais e de corte em **mm**; o leitor não verifica nem converte unidades.

Para reconhecer uma linha é necessário que a primeira célula preenchida corresponda a um número não negativo na forma inteira ou decimal com ponto ou vírgula e que exista pelo menos um valor em `Peça`, comprimento de corte ou comprimento final. Não é feita uma validação completa dos restantes campos: `0`, quantidade decimal e dimensões ausentes ou textuais podem ser aceites. A obrigatoriedade operacional de cada campo está por aprovar.

| Posição relativa | Cabeçalho apresentado | Campo e comportamento observado | Obrigatoriedade / unidade |
|---|---|---|---|
| 1 | `Q` | Quantidade da linha; também usada para calcular a quantidade a exportar. | Necessária para reconhecer a linha, mas não é exigida quantidade positiva ou inteira; unidade de contagem a confirmar. |
| 2 | `C` final | Comprimento final (`cf`). | Pode estar vazio se houver `Peça` ou `C` de corte; mm na interface. |
| 3 | `L` final | Largura final (`lf`); preferida na regra Lacoste atual. | Não validada; mm na interface. |
| 4 | `E` final | Espessura final (`ef`). | Não validada; mm na interface. |
| 5 | `C` corte | Comprimento de corte (`cc`); origem de `comp` na saída. | Pode estar vazio se houver `Peça` ou `C` final; mm na interface. |
| 6 | `L` corte | Largura de corte (`lc`); origem de `larg`, salvo transformação. | Não validada; mm na interface. |
| 7 | `E` corte | Espessura de corte (`ec`); origem de `esp` e alternativa para código de material. | Não validada; mm na interface. |
| 8 | `Peça` | Referência da peça/componente (`peca`); origem de `REFERENCIA`. | Pode estar vazia se houver `C` final ou de corte. |
| 9 | `Programa CNC` | Identificador do programa. | Opcional no leitor; não é uma coluna do XLSX da seccionadora. |
| 10 | `Módulo` | Texto associado a máquinas/programas CNC. | Opcional no leitor. |
| 11 | `Observações` | Observações da peça. | Opcional no leitor; não é copiado diretamente para `OBSERVAÇÕES` da saída. |
| 12 | `Tipo de placa` | Material/placa; se vazio, pode herdar o grupo textual corrente. | Opcional no leitor; nomenclatura e códigos a validar. |
| 13 | `CNC` | Indicador CNC em texto. | Opcional no leitor. |
| 14 | `C1` | Primeira orla identificada em comprimento. | Opcional no leitor; significado físico e valores admitidos a confirmar. |
| 15 | `C2` | Segunda orla identificada em comprimento. | Opcional no leitor; significado físico e valores admitidos a confirmar. |
| 16 | `L1` | Primeira orla identificada em largura. | Opcional no leitor; `X` identifica orla de topo na regra futura aprovada por D14. |
| 17 | `L2` | Segunda orla identificada em largura. | Opcional no leitor; `X` identifica orla de topo na regra futura aprovada por D14. |
| 18 | `Veio` | Indicador de veio, conservado como texto. | Opcional no leitor; orientação, códigos e efeito no otimizador a confirmar. |

Fontes: [`COLS` e unidades](../frontend/src/lacoste/workflows.ts#L67), [`rowsToCodes`](../frontend/src/lacoste/workflows.ts#L2355) e [instruções de colagem](../frontend/src/lacoste/workflows.ts#L2403). Valores depois da posição 18 são analisados como possíveis etapas de processo reconhecidas; não constituem, por si, uma hierarquia.

### Folha, metadados, hierarquia e erros

- Na leitura de uma lista Excel, é escolhida a **primeira folha cujo nome contém `corte`**, sem distinguir maiúsculas de minúsculas; se não existir, é usada a primeira folha. O leitor converte datas para apresentação portuguesa e arredonda números a três casas decimais. Fonte: [`sheetRows`](../frontend/src/lacoste/workflows.ts#L2558).
- São detetados por heurística `Qtd móveis`, `Data`, `Revisão`, referência e nome. Ao aplicar os dados são usados `qtdMoveis`, data, revisão e título das orlas; o nome só preenche um nome ainda vazio. A referência detetada não substitui a identidade do artigo. Fonte: [`rowsToCodes` e `applyCodes`](../frontend/src/lacoste/workflows.ts#L2355).
- Após o marcador `CORTE` ou um cabeçalho reconhecido, uma linha apenas com texto define o **grupo linear corrente**; pode preencher a placa das linhas seguintes quando vazia. Isto **não** cria relação pai-filho, níveis de BOM nem multiplica quantidades de uma hierarquia. `Módulo` também não é tratado como pai. O assistente novo é apenas uma [pré-visualização](../frontend/src/lacoste/WorkspacePages.tsx#L153).
- Linhas não reconhecidas são ignoradas sem diagnóstico individual. Se nenhuma for reconhecida, a importação manual apresenta um aviso; falhas de leitura apresentam erro. Com uma lista existente, a confirmação pergunta se deve substituir: **Cancelar nessa pergunta acrescenta**, não cancela toda a importação. Na colagem, o utilizador escolhe acrescentar ou substituir. Fontes: [colagem e importação manual](../frontend/src/lacoste/workflows.ts#L2403).
- O seletor manual oferece PDF, XLSX, XLS e CSV; o PDF usa um leitor próprio e as linhas resultantes passam pelo mesmo parser. O importador de catálogo de artigos é outro fluxo: lê a primeira folha, tenta detetar cabeçalhos e ignora referências já existentes sem distinguir maiúsculas. Fonte: [`importCodesXlsx` e `importArtigos`](../frontend/src/lacoste/workflows.ts#L2486). Não foi demonstrada compatibilidade industrial destes formatos.
- O PDF é analisado por um [leitor específico](../frontend/src/lacoste/workflows.ts#L2421) que procura os títulos e posições das colunas na página e entrega as linhas ao mesmo parser. A validação de uma amostra como documento de entrada não garante que qualquer PDF com o mesmo nome seja legível automaticamente.

## 3. Saída XLSX para o otimizador: comportamento atual

A aplicação produz a folha **`Lista de corte`**, com as doze colunas seguintes nesta ordem exata. O PO confirmou que uma amostra concreta deste perfil foi aceite pelo otimizador; o comportamento do código, por si só, não prova a obrigatoriedade de cada campo nem a aceitação de todas as variantes. A interface usa mm para dimensões, sem escrever uma unidade separada no ficheiro; confirmar a unidade esperada pelo destinatário.

| Coluna | Cabeçalho exato | Valor exportado atualmente | Obrigatoriedade / unidade |
|---|---|---|---|
| A | `REFERENCIA` | `peca`, ou vazio. | Não validada; referência do componente. |
| B | `MATERIAL` | Código calculado de placa/grupo, ou texto original se não reconhecido. | Não validada; catálogo do otimizador por confirmar. |
| C | `acabamento` | Vazio. | Semântica e obrigatoriedade por confirmar. |
| D | `esp` | Espessura de corte `ec`. | Não validada; mm na interface. |
| E | `larg` | Largura de corte `lc`, ou largura da tira pela regra Lacoste atual. | Não validada; mm na interface. |
| F | `comp` | Comprimento de corte `cc`. | Não validada; mm na interface. |
| G | `LOJA` | Nome do projeto (`loja`), ou vazio no fluxo por artigo sem projeto. | Semântica e valores aceites fora do contexto retail por confirmar. |
| H | `OBSERVAÇÕES` | `desfiar a <largura>` quando se aplica a transformação; caso contrário vazio. | Não contém diretamente as observações da peça; obrigatoriedade por confirmar. |
| I | `DESCRIÇÃO` | Texto `placa`, ou vazio. | Não validada; descrição do material. |
| J | `Prox. Operação` | Dimensões finais `C x L x E` se alguma dimensão final preenchida diferir numericamente da de corte; dimensão final em falta representada por `-`. | Não validada; mm na interface. |
| K | `Quantidade` | Quantidade calculada para o artigo/projeto; na transformação, número de tiras. | Não é validada como inteira/positiva; unidade operacional a confirmar. |
| L | `ARTIGO` | Referência do artigo de origem, ou vazio. | Não validada. |

Fontes: [cabeçalhos, materiais e cálculo de linhas](../frontend/src/lacoste/workflows.ts#L3082), [geração XLSX](../frontend/src/lacoste/workflows.ts#L3135) e [exportação dos projetos selecionados](../frontend/src/lacoste/workflows.ts#L3329). As linhas seguem a ordem dos projetos recebidos, dos artigos no projeto e das peças no artigo. Não há colunas separadas de veio ou orlas; as orlas influenciam o cálculo atual, mas o ficheiro não representa explicitamente a orientação do veio. Linhas de melamina com dimensões de corte diferentes das finais são assinaladas a amarelo pelo gerador principal; se este não carregar, existe um gerador de recurso sem destaque.

**Materiais — heurística atual, não catálogo aprovado:** a espessura é obtida primeiro de um número seguido de `mm` na placa, depois de um sufixo `_n` inteiro, e por fim de `ec`. A primeira correspondência aplicável define a base: `F186` → `F186ST9`; `W980`, `MELAMINA BRANCA` ou `MEL_W980` → `W980SM`; contraplacado de bétula ou início `BET` → `BET`; `OKOUM` → `OKO`; `MDF` → `MDF`. Junta-se `_` e espessura, com vírgula decimal; `MDF_5` torna-se `MDF_05`. Sem base ou espessura reconhecida fica o texto original da placa/grupo. A exclusão de ferragens só ocorre quando `grupo || placa`, depois de aparado, é exatamente `ferragem`, sem distinguir maiúsculas; `ferragens` no plural não é excluído por essa condição.

**Quantidade:** `Q da linha / (Qtd móveis ou 1) × quantidade do artigo no projeto`; sem transformação, o resultado é arredondado a duas casas decimais. A exportação não comprova seleção de necessidades libertadas, reserva nem corte efetuado.

## 4. Regra Lacoste atual versus FS-043

São regras diferentes; **não foi alterado o cálculo da aplicação**:

- **Observado na aplicação:** placa ou grupo corresponde a `melamina`, `W980` ou `MEL_`; pelo menos um de `C1`, `C2`, `L1`, `L2` contém `x`, independentemente de qual seja; largura de referência é `L` final se numérica e não nula, senão `L` de corte; largura positiva e **estritamente inferior a 100 mm**. A tira tem **`2L + 26 mm`** e a quantidade é `ceil(Q total / 2)`. A aplicação não identifica autonomamente um excedente de peça.
- **Proposta histórica anterior à D14:** melamina com **orla de topo**, largura **estritamente inferior a 120 mm**, tira **`2L + 10 mm`** e `ceil(Q / 2)`. Esta proposta foi substituída pela D14 e não descreve a FS-043 atual.
- **Regra futura aprovada:** a [D14](DECISIONS.md#d14--regra-de-corte-de-peças-estreitas) e a [FS-043](FUNCTIONAL_SPEC.md#fs-043--rf-corte-001-melaminas-estreitas-cpv) definem a largura final, a orla de topo em `L1` ou `L2`, os limites de 85 e 120 mm, o descarte de excedente e as exceções autorizadas. A FAM-003 ficou aprovada documentalmente; a implementação pertence à FAM-033.

Nos ensaios, para Q=2 e Q=3 e marcação `X` em `L1`, a regra atual produziu respetivamente:

- **99 mm:** 224 mm e 1 ou 2 tiras; observação `desfiar a 99`.
- **100, 119 e 120 mm:** larguras inalteradas e 2 ou 3 peças, sem observação de desfiamento.
- **Sem `X`:** larguras e quantidades inalteradas nos quatro limites. Com `x` em `C2`, largura final 99 mm e largura de corte 120 mm, a regra atual também produziu 224 mm e 2 tiras para Q=3; neste caso a largura final prevaleceu.

Na **proposta histórica**, para comparação calculada e não executada pelo produto, 99 → 208 mm, 100 → 210 mm e 119 → 248 mm; 120 mm não era transformada. Para Q=2 ou Q=3 eram previstas, respetivamente, 1 ou 2 tiras quando a regra se aplicava. Estes valores **não correspondem à D14**: por exemplo, com largura final de 99 mm e orla de topo, a regra aprovada prevê uma tira de 120 mm por peça, `desfiar a 99 mm`.

## 5. Evidências e limites

### Amostras reais: referência privada e confirmação do PO

- **Entrada:** o PO identificou a amostra PDF facultada como uma lista de corte válida de entrada para este fluxo. A verificação estrutural anteriormente registada descreve-a como PDF paginado em A4 horizontal. É uma amostra de entrada por artigo, não um exemplo de saída nem uma demonstração de que o importador a leu com sucesso.
- **Saída:** o PO confirmou que o XLSX A–L facultado **já foi aceite pelo otimizador da seccionadora**. A verificação estrutural anteriormente registada identificou a folha `Lista de corte` e os cabeçalhos da secção 3. A confirmação refere-se à amostra concreta; não demonstra aceitação de outras combinações nem constitui reconciliação formal da FAM-036.

As amostras mantêm-se privadas; não são reproduzidos aqui ficheiros, caminhos privados ou linhas reais.

### Ensaios sintéticos anteriores

Foi executado um ensaio temporário Vitest na imagem local de desenvolvimento, num container `--network none`, com código de uma cópia limpa e plataforma simulada em memória; não foi ligada nem lida qualquer base existente. A última execução teve **19 testes aprovados, zero falhas e zero skips**:

- XLSX sintético efetivo, gerado e relido com SheetJS: seleção da folha de corte, alternativa à primeira folha, metadados, 18 posições, grupo linear, ausência de pai e linhas válidas/inválidas. Uma quantidade negativa ou textual e uma linha sem peça nem comprimentos foram ignoradas; zero e `2,5` foram aceites.
- Matriz de 16 combinações: quantidades 2/3 × larguras 99/100/119/120 × orla `X`/ausente. Casos adicionais verificaram largura final versus corte, outra orla, MDF não melamínico, ferragem singular/plural, fator de quantidade e exemplos de códigos de material.
- A ação de exportação da aplicação gerou um XLSX sintético com o gerador efetivo; o ficheiro foi reaberto com SheetJS e foram verificadas a folha, os cabeçalhos A–L e uma linha com Q=3, largura 99 mm e `LOJA` sintética.

A primeira tentativa teve duas falhas do próprio ensaio: uma comparação incluía a propriedade adicional de destaque e o gerador foi carregado num contexto JavaScript separado, incompatível com objetos do contexto da aplicação. Corrigido o ensaio para usar o mesmo contexto, a execução acima passou. Os ficheiros e o container de ensaio foram temporários; não foram usados dados industriais. Nesse ensaio não foram testados o importador de pasta nem o otimizador real. A aceitação da amostra real pelo otimizador é a confirmação separada do PO acima, não resultado deste ensaio. As matrizes históricas [FAM-015A](FAM-015A-MATRIZ.md) e [resultados](FAM-015A-RESULTADOS.md) são evidência adicional de ensaios, não aprovação pelo GT ou Produção.

Como referências já existentes para testes e exemplos sintéticos, [`routingRules.test.ts`](../frontend/src/lacoste/routingRules.test.ts#L71) cobre a associação de CNC e a reimportação de peças, e [`LacosteWorkspace.test.tsx`](../frontend/src/lacoste/LacosteWorkspace.test.tsx#L23) usa um artigo fictício. O próprio formulário de colagem contém um [exemplo de linha](../frontend/src/lacoste/workflows.ts#L2403). Estes exemplos não substituem a validação do contrato com amostras autorizadas.

## 6. Confirmações e decisões necessárias

O fluxo por pasta e a lista por artigo podem ser documentados com as evidências acima; **uma LM hierárquica não é condição para essa documentação**. Qualquer informação adicional deve ser facultada apenas por via privada autorizada, sem colocar dados reais no repositório, logs ou CI.

1. **Formato Excel/LM da D03 e FAM-024:** confirmar e aprovar um formato real representativo, respetivos mapeamentos, unidades, códigos e erros. A BOM multinível é um tema próprio da FAM-022/FAM-024; a amostra e a estrutura necessárias para ela devem ser definidas nesse âmbito, sem presumir que a lista atual as contém.
2. **Contrato de saída:** confirmar tipos de célula, unidades, códigos, campos obrigatórios, formatação, restrições de veio e semântica de `LOJA` para os casos aplicáveis. A amostra aceite é evidência concreta, não validação universal.
3. **FAM-033 — implementação e validação operacional:** aplicar a D14; clarificar a sequência de operações, a confirmação de peças conformes, quantidades não inteiras e o registo das exceções e do descarte.
4. **FAM-036:** realizar o ensaio formal autorizado no otimizador, com reconciliação das linhas e quantidades e evidência da aceitação da Produção.

## 7. Pendências por tarefa

- **FAM-003:** aprovada documentalmente pelo PO; decisões registadas na D14. A aprovação documental não substitui a validação operacional.
- **FAM-033:** implementar e testar a regra e as exceções aprovadas, resolvendo os detalhes operacionais identificados acima.
- **FAM-024:** definir e aprovar o formato Excel/LM de D03; implementar staging, pré-visualização, erros explícitos, confirmação e idempotência, integrando a BOM multinível de acordo com o modelo e as dependências aplicáveis. A leitura linear atual não satisfaz esses critérios por si só.
- **FAM-035:** completar a validação do contrato de saída e dos códigos/unidades, aproveitando a evidência da amostra aceite; implementar o exportador a partir das necessidades/lotes elegíveis, com pré-visualização e golden tests, preservando proveniência e sem confundir exportação com lançamento ou corte.
- **FAM-036:** realizar o ensaio formal no otimizador real, com autorização, reconciliação de cada linha/quantidade e evidência da aceitação da Produção, para além da confirmação já obtida para a amostra.

**FAM-002 permanece por aceitar globalmente** até serem confirmados os pontos ainda aplicáveis pelo GT/Produção e pelo PO. A amostra PDF e a aceitação da amostra XLSX já são evidências concretas; não se exige uma LM hierárquica para documentar o fluxo por pasta.
