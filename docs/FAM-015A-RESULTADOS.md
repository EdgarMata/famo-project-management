# FAM-015A — Relatório de equivalência funcional

> Registo histórico da versão transitória Lacoste em HTML/SQLite. A migração para React/PostgreSQL tem a sua matriz própria em `FAM-016D-MATRIZ.md`.

**Estado final** WARNING. A aceitação funcional pelo Product Owner permanece pendente. A [matriz](FAM-015A-MATRIZ.md) contém, por funcionalidade, o comportamento de origem, o procedimento, o resultado esperado, o estado e as diferenças.

## Ambiente e evidência

- **Original** — HTML, runtime e backend local extraídos de bd46929. O ensaio reproduz o código original versionado com o respetivo adaptador local. O serviço de alojamento original e o seu diretório de contas ficaram fora do ensaio.
- **Versão instalada** — réplica do SHA 5d7231399004172d736587ef7b30166b938495d4, registado em FAM-014E, com FastAPI, SQLite, bibliotecas do build e modo privado. Usei dois processos locais, bases e sessões separadas, Chrome e um certificado de teste. Os nomes, desenhos, listas, programas e registos eram sintéticos.
- **Produção** — consulta pública do endereço, sem iniciar sessão. HTTP respondeu 301 para HTTPS. A raiz HTTPS respondeu 303 para o login FAMO, que apresentou a página prevista. A API de snapshot respondeu 401 sem sessão. Os ensaios com escrita ocorreram apenas nas réplicas.
- **Suites existentes** — 9 testes Python e 11 JavaScript passaram, sem skips. O manifesto do Sites usado pelo build JavaScript era sintético. A suite Node também executou testes do adaptador Worker e do runtime partilhado, identificados separadamente dos ensaios no FastAPI.

## Resultados por área

| Área | Evidência nos ensaios isolados |
|---|---|
| Pastas de referências | Com PDF e Excel concorrentes, a quantidade 4 do PDF prevaleceu sobre a quantidade 8 do Excel. A referência só com Excel importou a quantidade 8. A miniatura JPEG e os PDFs em subpastas foram associados. A reimportação recuperou o anexo em falta sob o mesmo ID. Uma lista atualizada conservou a gama, o UID e a picagem da peça existente e criou um UID para a nova. |
| Desenhos | PDF de duas páginas renderizado no visualizador, zoom acionado, original comparado byte a byte. A imagem PNG abriu e a navegação regressou ao PDF. O backend devolveu 415 para conteúdo inválido e 413 para um anexo acima de 20 MiB. |
| Corte | XLSX importado pela folha CORTE, embora não fosse a primeira. PDF sintético pesquisável lido pelas posições do cabeçalho. A lista operacional excluiu ferragens e produziu duas tiras de 156 mm para o caso ensaiado de melamina orlada estreita. |
| CNC | Associação por peça e artigo, inclusão cumulativa de máquinas, sincronização substitutiva e rejeição de um prefixo numérico falso. Os ficheiros CNC serviram apenas como nomes e extensões. |
| Picagens e envios | Corte completo promoveu a loja para «Em produção». A marcação parcial mostrou uma de três operações. Envio por componentes não alterou a contagem de artigos enviados. A anulação de um envio completo retirou as marcas automáticas e conservou a marcação manual anterior. |
| Exportações | A lista Excel do artigo abriu com a folha CORTE. No Excel operacional, as duas versões produziram as quantidades 6 e 3 e o preenchimento amarelo FFFF00. O PDF combinado teve cinco páginas, incluiu o desenho disponível e avisou da referência sem desenho. Também foram geradas etiquetas A5 e uma cópia ZIP reimportável. |

## Diferenças e desvios a validar

- **BIB-02 — CSV UTF-8 sem BOM.** As duas versões importaram as referências e ignoraram a repetida, mas mostraram «PeÃ§a sintÃ©tica» em vez de «Peça sintética». É uma falha herdada. No cenário XLSX, ambas preservaram os acentos.
- **SEG-01 e FAB-01 — Identidade.** O adaptador local original registou as novas marcas como local-owner. A réplica privada registou-as como private-admin. O teste de reimportação conservou a autoria histórica do registo sintético.
- **COR-04 — Confirmação de substituição.** Ao importar uma lista de corte CSV sobre uma lista existente, «Cancelar» na pergunta de substituição acrescentou as linhas nas duas versões. «Substituir» manteve apenas as novas linhas.
- **EXP-02 e EXP-03 — Bibliotecas.** A geração do Excel formatado passou de ExcelJS para write-excel-file. PDF.js e jsPDF foram atualizados. Os valores, a cor e a presença de conteúdo foram comparados nos ficheiros de ensaio. A comparação foi funcional, sem exigir ficheiros binariamente idênticos ou paginação idêntica.

## Validação manual pelo Product Owner

Começar pelos testes pendentes de arrastar pastas e atalhos no Explorador, PDF multipágina com texto partido, consulta e exportação CNC, gestos rápidos de picagem, impressão Polo 1 e abertura do Excel no fluxo de produção. Usar ficheiros fictícios num ambiente isolado, incluindo casos representativos da estrutura e do formato usados no posto.

Os ensaios de escrita foram feitos em bases temporárias. A aprovação na matriz aplica-se aos casos observados. Formatos, equipamentos e situações concorrentes fora desses casos aguardam validação.

## Contagem e evidência por caso

Foram inventariados **95 casos** — **52 aprovados**, **1 falhado** e **42 pendentes**.
No Chrome, **48 cenários** foram executados nas duas versões. **47 passaram nas duas** e **1 falhou nas duas**. O ensaio adicional de autenticação privada passou na réplica instalada.

| Caso | Original | Réplica instalada | Evidência |
|---|---|---|---|
| BIB-01 | Aprovado | Aprovado | criação, edição e recarga confirmadas |
| BIB-02 | Falhado | Falhado | Ambas devolveram «PeÃ§a sintÃ©tica» em vez de «Peça sintética» |
| BIB-03 | Aprovado | Aprovado | XLSX com cabeçalho, acentos e metadados. XLS sem cabeçalho |
| CNC-01 | Aprovado | Aprovado | programa por peça e por artigo, somar máquinas, prefixo incorreto ignorado |
| CNC-02 | Aprovado | Aprovado | sincronizar remove associações antigas e conserva só UX200 |
| CNC-04 | Aprovado | Aprovado | pesquisa por referência/peça e filtro por máquina |
| CNC-05 | Aprovado | Aprovado | máquina editada e peça presente no XLSX filtrado |
| COR-01 | Aprovado | Aprovado | Peça FAM101-P1, Q=2, referência, data e revisão A lidas |
| COR-02 | Aprovado | Aprovado | folha CORTE não era a primeira. Q=8. metadados lidos |
| COR-03 | Aprovado | Aprovado | Peça FAM101-P1, Q=4, comprimento de corte=103 |
| COR-04 | Aprovado | Aprovado | Cancelar na pergunta acrescenta. Substituir mantém só a lista CSV |
| COR-11 | Aprovado | Aprovado | ferragem excluída. largura 156, 2 tiras. outra peça 1,5 |
| DAD-01 | Aprovado | Aprovado | cópia descarregada e reimportada sem substituir registos existentes |
| DAD-02 | Aprovado | Aprovado | substituição restaurou Q=3 e preservou ID da loja e UID da linha |
| DAD-04 | Aprovado | Aprovado | manifesto sinaliza o ID em falta e confere SHA-256 do ficheiro presente |
| DAD-05 | Aprovado | Aprovado | ETag 304 e criação, edição e remoção propagadas à segunda janela |
| DES-01 | Aprovado | Aprovado | PDF em dois canvas. zoom. original byte a byte |
| DES-02 | Aprovado | Aprovado | PNG e navegação para o PDF |
| DES-04 | Aprovado | Aprovado | 415 para conteúdo inválido, 413 acima de 20 MiB, nenhum anexo novo |
| ENV-01 | Aprovado | Aprovado | envio parcial de 1, excedente rejeitado |
| ENV-02 | Aprovado | Aprovado | 2 peças registadas sem alterar a contagem de artigos enviados |
| ENV-03 | Aprovado | Aprovado | completar/anular conserva apenas marca manual anterior |
| ENV-05 | Aprovado | Aprovado | etiquetas de artigo e componente descarregadas em PDF A5 |
| EXP-01 | Aprovado | Aprovado | Folha CORTE, 11 linhas, conteúdo sintético conferido |
| EXP-02 | Aprovado | Aprovado | Folha Lista de corte, três linhas, amarelo FFFF00 e quantidades 6 e 3 |
| EXP-03 | Aprovado | Aprovado | PDF contém PAINEL-A |
| EXP-05 | Aprovado | Aprovado | 5 páginas e aviso de desenho ausente para FAM106 |
| FAB-01 | Aprovado | Aprovado | Duas marcas e loja em produção em ambas. Autores local-owner e private-admin |
| FAB-02 | Aprovado | Aprovado | anulação das marcas e progresso recalculado |
| FAB-03 | Aprovado | Aprovado | marcação individual com progresso 1 de 3 |
| IMP-01 | Aprovado | Aprovado | 2 referências. PDF prioritário (Q=4), desenho 10., componente 03.4 e CNC LASER |
| IMP-02 | Aprovado | Aprovado | pasta única. IDs de desenho e linha preservados |
| IMP-03 | Aprovado | Aprovado | desenho em falta recuperado sob o mesmo ID |
| IMP-04 | Aprovado | Aprovado | folder.jpg como primeira miniatura e dois desenhos em subpastas |
| IMP-05 | Aprovado | Aprovado | versão mais recente substituiu só o PDF alterado |
| IMP-06 | Aprovado | Aprovado | mudou Q para 8, manteve UID/gama/picagem e atribuiu novo ID a P2 |
| IMP-07 | Aprovado | Aprovado | na referência sem PDF de corte, usou o Excel com Q=8 |
| IMP-08 | Aprovado | Aprovado | ficheiro sem pasta recusado sem criar artigo |
| LOJ-01 | Aprovado | Aprovado | criação e edição preservadas após recarga |
| LOJ-02 | Aprovado | Aprovado | quantidade 3 via seletor |
| LOJ-03 | Aprovado | Aprovado | agrupou 2+3, somou a 3, guardou referência fora da biblioteca |
| LOJ-06 | Aprovado | Aprovado | novo ID, itens copiados, estado em preparação e original intacto |
| LOJ-10 | Aprovado | Aprovado | cancelamento preservou loja. confirmação removeu só a cópia |
| NAV-01 | Aprovado | Aprovado | 4 rotas. Sincronizado |
| NAV-02 | Aprovado | Aprovado | 390px móvel e 1280px desktop |
| NAV-07 | Aprovado | Aprovado | Escape saiu sem gravar |
| PRO-01 | Aprovado | Aprovado | Duas linhas, nove peças |
| PRO-02 | Aprovado | Aprovado | exclusão remove linha da seleção, sem apagar loja/artigo |
| SEG-01 | — | Aprovado | login por formulário, sessão e logout confirmados |

Os quatro casos adicionais aprovados por suites existentes ou por consulta pública estão identificados na matriz.
