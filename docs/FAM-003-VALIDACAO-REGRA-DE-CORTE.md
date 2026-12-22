# FAM-003 — Validação da regra de corte duplo e exceções

**Estado: FAM-003 concluída — decisões aprovadas pelo Product Owner em 22-12-2026.** A implementação e a validação operacional permanecem por fazer. Este documento não altera a aplicação nem autoriza fabrico. Referências: [FS-043](FUNCTIONAL_SPEC.md#fs-043--rf-corte-001-melaminas-estreitas-cpv), [roadmap FAM-003/FAM-033](ROADMAP.md) e [contrato FAM-002](FAM-002-CONTRATO-LM-XLSX.md#4-regra-lacoste-atual-versus-fs-043).

## 1. Comportamento atual e regra prevista

### Regra Lacoste atual — observada no código e em ensaios sintéticos

No [exportador atual](../frontend/src/lacoste/workflows.ts#L3106):

- **Material:** a concatenação dos textos de placa e grupo tem de corresponder, sem distinção de maiúsculas, a `melamina`, `W980` ou `MEL_`. Por exemplo, `W980` isolado é reconhecido; `F186ST9` isolado não o é, embora [`matCode`](../frontend/src/lacoste/workflows.ts#L3085) reconheça `F186` para gerar o código de saída. Se o grupo ou a placa indicar melamina, a condição pode ser satisfeita. A nomenclatura não é um catálogo aprovado.
- **Orla:** basta um `X`, sem distinção de maiúsculas, em **qualquer** um de `C1`, `C2`, `L1` ou `L2`; o código não determina se é uma orla de topo.
- **Largura:** usa a largura final `lf` quando a sua conversão numérica é diferente de zero; caso contrário usa a largura de corte `lc`. A largura escolhida deve ser positiva e **estritamente inferior a 100 mm**.
- **Transformação:** largura da tira `2L + 26 mm`, quantidade de tiras `ceil(Q/2)` e observação `desfiar a L`. Sem transformação, a largura exportada é `lc` e a quantidade é `Q` arredondada a duas casas decimais.
- **Quantidade:** `Q = quantidade da linha / (Qtd móveis ou 1) × quantidade do artigo no projeto`. O código não regista autonomamente o excedente. O grupo ou placa que, pela expressão `grupo || placa`, seja exatamente `ferragem`, sem distinguir maiúsculas, exclui a linha da saída.

Esta função não oferece a escolha de desligar ou personalizar a transformação por exceção. O facto de reconhecer orlas ou materiais por texto não constitui validação da regra de produção.

### RF-CORTE-001 na FS-043

A [FS-043](FUNCTIONAL_SPEC.md#fs-043--rf-corte-001-melaminas-estreitas-cpv) e a FAM-033 no roadmap refletem agora as decisões seguintes, registadas em [D14](DECISIONS.md#d14--regra-de-corte-de-peças-estreitas). A FS mantém também previstas as opções automático, não aplicar e personalizado, com motivo e autor.

### Decisões confirmadas pelo Product Owner — 22-12-2026

- Um `X` em **L1 ou L2** basta para identificar orla de topo; um `X` apenas em C1 ou C2 não satisfaz esta condição.
- A regra aplica-se a **qualquer material da lista de corte** com orla de topo, não apenas a melamina. Isto não altera, por si só, a seleção atual dos elementos exportáveis, incluindo a exclusão de ferragens.
- No corte duplo, a tira tem largura **`máx(120, 2 × L + 10)` mm**. Por exemplo, se a fórmula resultar em 110 mm, usa-se uma tira de 120 mm.
- Se uma quantidade ímpar produzir uma peça excedente no corte duplo, essa peça é **descartada**. `ceil(Q/2)` continua a ser a quantidade de tiras para Q inteiro positivo.
- Deve existir uma opção para **desligar a regra caso a caso**; podem autorizá-la Superadmin, Admin, Gabinete Técnico e Responsável de Produção. A opção ainda não existe na função atual.

### Largura final L — aprovada pelo Product Owner em 22-12-2026

Para linhas elegíveis com orla de topo, usa-se a **largura final**:

- `0 < L < 85 mm`: corte duplo, `ceil(Q/2)` tiras de `máx(120, 2L + 10)` mm.
- `85 ≤ L < 120 mm`: **uma tira de 120 mm por peça**, com a indicação `desfiar a L`; não é corte duplo e não gera excedente por quantidade ímpar.
- `L ≥ 120 mm`: corte normal.
- Largura final em falta, a zero ou inválida: **sinalizar a linha para revisão**, sem assumir automaticamente a largura de corte como alternativa.

O Product Owner confirmou o limite de 85 mm e a sinalização da largura final em falta, a zero ou inválida. Os resultados da matriz são teóricos, não são comportamento implementado nem autorização de fabrico.

A aceitação pelo otimizador da amostra XLSX comunicada pelo PO na FAM-002 é evidência do **formato dessa amostra**. Não comprova a fórmula, a conformidade das peças ou a aceitação de todos os casos da FAM-003 e não substitui o ensaio formal da FAM-036.

## 2. Matriz sintética da regra aprovada

Todas as dimensões estão em mm. Cada resultado indica **largura / quantidade de tiras ou cortes / peças potenciais / excedente potencial**, seguido da operação. Para corte duplo, cada tira é contada como duas peças potenciais; para tira individual ou corte normal, como uma. Uma peça potencial não equivale a uma peça conforme fabricada. Na regra aprovada, o excedente de corte duplo é descartado; a aplicação atual não o identifica autonomamente. `Excl.` significa ausência de linha exportada.

Nos exemplos, `Qtd móveis = 1`, quantidade do artigo no projeto = 1 e `Q` é inteiro e positivo. Os resultados atuais de 84/85 e 50 mm e para `L2=X` são **calculados a partir do código**, não observados nos ensaios anteriores. Os resultados da regra aprovada são **teóricos** e não foram executados pelo produto.

| Caso | Entrada sintética: material; final / corte; orla; Q | Atual — observado ou calculado | Regra aprovada — resultado teórico |
|---|---|---|---|
| 01 | Melamina; 99 / 99; `L1=X`; 2 | 224 / 1 / 2 / 0; duplo | 120 / 2 / 2 / 0; individual, desfiar a 99 mm |
| 02 | Melamina; 99 / 99; `L1=X`; 3 | 224 / 2 / 4 / 1; duplo | 120 / 3 / 3 / 0; individual, desfiar a 99 mm |
| 03 | Melamina; 100 / 100; `L1=X`; 2 | 100 / 2 / 2 / 0; normal | 120 / 2 / 2 / 0; individual, desfiar a 100 mm |
| 04 | Melamina; 100 / 100; `L1=X`; 3 | 100 / 3 / 3 / 0; normal | 120 / 3 / 3 / 0; individual, desfiar a 100 mm |
| 05 | Melamina; 119 / 119; `L1=X`; 2 | 119 / 2 / 2 / 0; normal | 120 / 2 / 2 / 0; individual, desfiar a 119 mm |
| 06 | Melamina; 119 / 119; `L1=X`; 3 | 119 / 3 / 3 / 0; normal | 120 / 3 / 3 / 0; individual, desfiar a 119 mm |
| 07 | Melamina; 120 / 120; `L1=X`; 2 | 120 / 2 / 2 / 0; normal | 120 / 2 / 2 / 0; normal |
| 08 | Melamina; 120 / 120; `L1=X`; 3 | 120 / 3 / 3 / 0; normal | 120 / 3 / 3 / 0; normal |
| 09 | Melamina; 99 / 120; `L1=X`; 3 | 224 / 2 / 4 / 1; duplo | 120 / 3 / 3 / 0; individual, **desfiar a 99 mm** |
| 10 | Melamina; 120 / 99; `L1=X`; 3 | 99 / 3 / 3 / 0; normal | 99 / 3 / 3 / 0; normal |
| 11 | Melamina; final em falta / 99; `L1=X`; 3 | 224 / 2 / 4 / 1; duplo, usa corte | Linha sinalizada para revisão; sem resultado assumido |
| 12 | Melamina; 80 / 80; sem orla; 3 | 80 / 3 / 3 / 0; normal | 80 / 3 / 3 / 0; normal |
| 13 | Melamina; 80 / 80; só `C1=X`; 3 | 186 / 2 / 4 / 1; duplo | 80 / 3 / 3 / 0; normal, sem orla de topo |
| 14 | MDF não melamínico; 80 / 80; `L1=X`; 3 | 80 / 3 / 3 / 0; normal | 170 / 2 / 4 / 1; duplo, excedente descartado |
| 15 | Grupo exatamente `ferragem`; 80 / 80; `L1=X`; 3 | Excl. | Fora da seleção atual de corte; sem alteração dessa seleção decidida |
| 16 | `W980 19 mm`; 80 / 80; `L2=X`; 3 | 186 / 2 / 4 / 1; duplo | 170 / 2 / 4 / 1; duplo, excedente descartado |
| 17 | `F186ST9 19 mm`, sem `melamina` no grupo; 80 / 80; `L1=X`; 3 | 80 / 3 / 3 / 0; normal | 170 / 2 / 4 / 1; duplo, excedente descartado |
| 18 | Melamina; 80 / 80; `L1=X`; 3; regra desligada caso a caso | 186 / 2 / 4 / 1; duplo; sem opção nesta função | 80 / 3 / 3 / 0; normal, quando a exceção for autorizada |
| 19 | Melamina; 84 / 84; `L1=X`; 2 | 194 / 1 / 2 / 0; duplo | 178 / 1 / 2 / 0; duplo |
| 20 | Melamina; 84 / 84; `L1=X`; 3 | 194 / 2 / 4 / 1; duplo | 178 / 2 / 4 / 1; duplo, excedente descartado |
| 21 | Melamina; 85 / 85; `L1=X`; 2 | 196 / 1 / 2 / 0; duplo | 120 / 2 / 2 / 0; individual, desfiar a 85 mm |
| 22 | Melamina; 85 / 85; `L1=X`; 3 | 196 / 2 / 4 / 1; duplo | 120 / 3 / 3 / 0; individual, desfiar a 85 mm |
| 23 | Melamina; 50 / 50; `L1=X`; 3 | 126 / 2 / 4 / 1; duplo | 120 / 2 / 4 / 1; duplo, fórmula 110 mm elevada ao mínimo; excedente descartado |
| 24 | Melamina; final zero / 99; `L1=X`; 3 | 224 / 2 / 4 / 1; duplo, usa corte | Linha sinalizada para revisão; sem resultado assumido |
| 25 | Melamina; final inválida / 99; `L1=X`; 3 | Ver comportamento de conversão da entrada; não presumir resultado | Linha sinalizada para revisão; sem resultado assumido |

No caso 09, a regra aprovada usa três tiras de 120 mm para três peças, sem excedente. No caso 10, a largura final de 120 mm conduz a corte normal, cuja largura de corte é 99 mm. No caso 18, a exceção não é uma funcionalidade existente.

## 3. Evidência dos ensaios

Na base `074e1081bd9527a55b568f90ca16da631ffa88f3`, foram executados anteriormente **19 testes sintéticos**, com Vitest num container isolado sem rede, estado simulado em memória e sem ligação a bases existentes. O teste temporário chamou `corteItensAoa` real e verificou os valores de largura, quantidade e observação da regra atual, os limites 99/100/119/120 com Q=2 e Q=3, larguras finais/de corte diferentes ou em falta, ausência de orla, `C1=X`, MDF, ferragem, W980 e F186. Resultado: **19 aprovados, zero falhas, zero skips**. Estes testes não implementam nem validam a regra agora aprovada, nem cobrem os novos limites de 84/85 mm ou o mínimo de 120 mm.

As peças potenciais e os excedentes são projeções aritméticas; não foram observados numa operação física. O caso de exceção é uma comparação, não um ensaio de uma funcionalidade de exceções. Não foram utilizados ficheiros industriais, otimizador real ou produção. A aceitação do XLSX da FAM-002 não substitui o ensaio formal da FAM-036.

## 4. Confirmação final e pontos de implementação

O Product Owner confirmou em 22-12-2026 a utilização da largura final, o corte duplo abaixo de 85 mm, a tira individual de 120 mm por peça dos 85 mm inclusive até menos de 120 mm, e a sinalização para revisão da largura final em falta, a zero ou inválida. A FAM-003 fica fechada com estas confirmações.

Para a implementação posterior continuam a precisar de clarificação operacional a sequência de desfiamento/orlagem, a confirmação das peças conformes, o tratamento de quantidades não inteiras e os detalhes de registo da exceção e do descarte. Não se presumem alterações à opção personalizada prevista na FS-043.

### Necessidade de amostra adicional

Não é necessária outra amostra para registar estas decisões. Se for necessária evidência operacional adicional, solicitar por via privada autorizada um exemplo anonimizado com material, largura final e de corte, `C1/C2/L1/L2`, quantidade e resultado pretendido, incluindo tiras, desfiamento, peças conformes e eventual descarte. Não copiar linhas reais ou ficheiros industriais para o repositório.

## 5. Encaminhamento

- **FAM-003:** decisões aprovadas e validação documental concluída.
- **FAM-033:** implementar e testar a regra e as exceções segundo as decisões, preservando origem, quantidades e rastreabilidade do descarte.
- **FAM-035/FAM-036:** gerar a saída aprovada e ensaiá-la formalmente no otimizador com reconciliação das linhas e quantidades.
