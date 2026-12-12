# FAM-016D — Matriz consolidada de equivalência Lacoste

Referência funcional e visual Lacoste: `5d7231399004172d736587ef7b30166b938495d4`. Inventário FAM-015A e base FAM-016A/B/C consultados. A evidência automática usa Chromium em desktop e a 390 px, FastAPI e PostgreSQL 16. Os ensaios de estação e os procedimentos que ainda carecem de revisão estão assinalados por caso.

Consulte o [percurso de aceitação](FAM-016D-ACEITACAO.md).

## Navegação, apresentação e acesso

| ID | Comportamento no original | Procedimento | Resultado esperado | Estado | Diferenças |
|---|---|---|---|---|---|
| NAV-01 | Lojas, Fabrico, Biblioteca e Produção são navegáveis por separadores e URL. | Percorrer as quatro rotas locais e carregar os dados. | Cada rota abre a área certa e indica sincronização. | Validado | 4 rotas; Sincronizado |
| NAV-02 | O modo móvel é ativado abaixo de 721 px. | Abrir a Biblioteca a 390 e 1280 px e observar o modo. | Modo móvel a 390 px e desktop a 1280 px. | Validado | 390px móvel e 1280px desktop |
| NAV-03 | Barra inferior e cartões adaptam a navegação e tabelas ao telemóvel. | Percorrer as quatro áreas num terminal tátil e num telemóvel. | Controlos acessíveis, rótulos legíveis e ações táteis utilizáveis. | Pendente de ensaio manual | Verificar em dispositivo real. |
| NAV-04 | CSS adota cores claras ou escuras consoante a preferência do sistema. | Alternar a preferência do navegador e rever contraste, tabelas e modais. | Texto e estados legíveis nos dois temas. | Pendente de ensaio manual | Cobertura parcial pelo percurso do módulo; falta executar este procedimento específico na revisão manual. |
| NAV-05 | Edição local mantém foco e evita substituir conteúdo durante a sincronização. | Editar enquanto outra janela escreve num registo sintético. | Foco e conteúdo em edição preservados até guardar. | Pendente de ensaio manual | Cobertura parcial pelo percurso do módulo; falta executar este procedimento específico na revisão manual. |
| NAV-06 | Há estados de carregamento, vazio, perda de ligação e recuperação. | Abrir base vazia, simular atraso, interromper e recuperar a ligação. | Distingue carregamento, base vazia e perda de ligação. | Pendente de ensaio manual | Cobertura parcial pelo percurso do módulo; falta executar este procedimento específico na revisão manual. |
| NAV-07 | Modais permitem cancelar, fechar e usar Escape na janela principal. | Abrir formulário, cancelar e repetir com Escape. | Volta à vista sem guardar. | Validado | Escape saiu sem gravar |
| SEG-01 | O adaptador local original usa identidade fixa e acesso de loopback. | Na réplica privada, iniciar sessão, sair e pedir a API. | Formulário autentica e logout devolve a API a 401. | Validado | login por formulário, sessão e logout confirmados |
| SEG-02 | O original rejeita mutações de outra origem no backend local. | Na suite Python, testar cookie seguro, sessão, origem e token CSRF. | Escrita e logout sem proteção exigida são rejeitados. | Validado | Pytest em PostgreSQL: cookies seguros, origem, CSRF e sessão. |
| SEG-03 | A identidade depende do serviço que fornece o utilizador. | Na suite Python, testar expiração, limite de tentativas e rotação do hash. | Limite persiste após reinício e sessões expiradas ou revogadas são rejeitadas. | Validado | Pytest em PostgreSQL: expiração, revogação, limite de tentativas e rehash. |
| SEG-04 | O backend original serve a interface no modo local. | Consultar HTTP, raiz HTTPS, login e API no endereço público, sem entrar. | HTTP redireciona, raiz exige login, página de login é FAMO e API devolve 401. | Pendente de ensaio manual | Consulta em produção. HTTP 301, raiz HTTPS 303, login 200 e API 401. |
| SEG-05 | O HTML prevê uma lista de contas «Só Fabrico», vazia no original versionado. | Rever com o PO o âmbito de acessos e a identidade no histórico. | Confirmar modelo de administrador único e apresentação de autores anteriores. | Pendente de ensaio manual | A versão instalada autentica um administrador FAMO. |

## Lojas e biblioteca

| ID | Comportamento no original | Procedimento | Resultado esperado | Estado | Diferenças |
|---|---|---|---|---|---|
| LOJ-01 | Cria e edita loja com encomenda, entrega, localização, estado e notas. | Criar e renomear loja fictícia, recarregar e abrir a ficha. | Alteração persiste e ficha abre na mesma loja. | Validado | criação e edição preservadas após recarga |
| LOJ-02 | Seletor pesquisa referências e associa artigos com quantidade. | Procurar referência sintética na ficha da loja e adicionar 3 unidades. | Linha associada à referência original com quantidade 3. | Validado | quantidade 3 via seletor |
| LOJ-03 | Largar pastas ou atalhos agrega quantidades repetidas e lista faltas. | Simular nomes FAM106 - 2UN, FAM106 - 3UN.lnk e uma referência desconhecida, com «Somar». | Quantidade existente aumenta 5 e referência desconhecida fica fora da biblioteca. | Validado | agrupou 2+3, somou a 3, guardou referência fora da biblioteca |
| LOJ-04 | Reconhece subpastas de pasta-mãe e nomes de atalhos .lnk ou .url. | Arrastar no Explorador pasta-mãe e atalhos fictícios. Testar substituir, somar e desmarcar uma linha. | Quantidades seguem o modo escolhido e itens desmarcados são excluídos. | Pendente de ensaio manual | Validar como Windows e navegador entregam os ficheiros. |
| LOJ-05 | Apresenta pesquisa, estado, prazos, ordenação e grupos de lojas. | Semear lojas em datas e estados diferentes e experimentar filtros. | Seleção correta, ordem por entrega e depois nome, lojas enviadas no grupo previsto. | Pendente de ensaio manual | Cobertura parcial pelo percurso do módulo; falta executar este procedimento específico na revisão manual. |
| LOJ-06 | Duplica loja, abre formulário e inicia a cópia em preparação. | Duplicar loja com itens, guardar e alterar apenas a cópia. | Novo ID, itens copiados, original intacto. | Validado | novo ID, itens copiados, estado em preparação e original intacto |
| LOJ-07 | Edita quantidade, data e notas de itens e permite retirar linhas. | Alterar uma linha da loja e apagar outra. | Alterações persistem e artigos continuam na biblioteca. | Pendente de ensaio manual | Cobertura parcial pelo percurso do módulo; falta executar este procedimento específico na revisão manual. |
| LOJ-08 | Identifica artigos em curso, concluídos e removidos e mostra progresso. | Alterar picagens, expedir e apagar um artigo associado. | Cada linha aparece no grupo correto e referência removida é sinalizada. | Validado | Pytest confirmou a linha de loja após apagar o artigo. A indicação visual é verificada no ensaio integrado. |
| LOJ-09 | Guarda faltas, copia-as, retira linhas e associa-as quando passam a existir. | Criar falta fictícia, copiá-la e criar a referência antes de usar «Adicionar» ou «Adicionar todos». | Referência válida passa para os itens da loja e a falta é retirada. | Pendente de ensaio manual | Cobertura parcial pelo percurso do módulo; falta executar este procedimento específico na revisão manual. |
| LOJ-10 | Apaga uma loja após confirmação e preserva os artigos da biblioteca. | Cancelar primeiro, confirmar depois e consultar biblioteca. | Só a loja desaparece. | Validado | cancelamento preservou loja; confirmação removeu só a cópia |
| LOJ-11 | Liga a ficha da loja ao fabrico e ao plano de produção correspondente. | Usar os dois atalhos a partir da ficha de loja. | Abre área certa com a loja selecionada. | Pendente de ensaio manual | Cobertura parcial pelo percurso do módulo; falta executar este procedimento específico na revisão manual. |
| BIB-01 | Cria e edita artigos com referência, designação, categoria, medidas e notas. | Criar e renomear artigo, recarregar e abrir a ficha. | Referência e alteração persistem. | Validado | criação, edição e recarga confirmadas |
| BIB-02 | Importa catálogo tabular, reconhece cabeçalho e ignora referências duplicadas. | Importar CSV UTF-8 sem BOM com duas referências, uma repetida e uma designação acentuada. | Dois artigos únicos e texto acentuado preservado. | Validado | 2 artigos criados, referência duplicada ignorada |
| BIB-03 | Importa catálogo em XLSX/XLS ou CSV na primeira folha, com cabeçalho ou duas colunas. | Executar com XLSX e XLS fictícios, incluindo ficheiro sem cabeçalho e campos opcionais. | Referência, designação, categoria e dimensões são mapeadas. | Validado | XLSX com cabeçalho, acentos e metadados; XLS sem cabeçalho |
| BIB-04 | Suporta pesquisa por referência, nome e categoria e ordem numérica. | Criar artigos em categorias diferentes e testar filtros com referências 2 e 10. | Mostra só os artigos esperados na ordem prevista. | Pendente de ensaio manual | Cobertura parcial pelo percurso do módulo; falta executar este procedimento específico na revisão manual. |
| BIB-05 | Duplica artigo com um novo ID e reutiliza referências aos desenhos. | Duplicar artigo com lista e desenhos. Apagar só a cópia. | Original conserva lista e anexos partilhados. | Pendente de ensaio manual | Cobertura parcial pelo percurso do módulo; falta executar este procedimento específico na revisão manual. |
| BIB-06 | Apaga artigo e informa quando está referenciado em lojas. | Apagar referência de uma loja após confirmação. | Loja assinala referência removida e só são eliminados ficheiros sem outras referências. | Validado | Pytest confirmou eliminação do artigo e preservação da linha de loja. |
| BIB-07 | Mostra ficha geral, componentes, lista de corte, rota, programas e localização CAD. | Abrir ficha com dados sintéticos e percorrer separadores. | Informação correspondente visível. O caminho CAD pode ser copiado. | Pendente de ensaio manual | Não abrir caminhos reais. |

## Importação de pastas de referências

| ID | Comportamento no original | Procedimento | Resultado esperado | Estado | Diferenças |
|---|---|---|---|---|---|
| IMP-01 | Lê pasta-mãe com referências, ignora quantidades no nome e deteta PDF de corte, desenho 10., componente 03.4 e CNC. | Selecionar pasta com duas referências, PDF de corte com Q=4, Excel alternativo com Q=8, desenhos e .mpr fictício. | Cria duas referências, prefere PDF, associa desenhos e marca LASER. | Validado | 2 referências; PDF prioritário (Q=4), desenho 10., componente 03.4 e CNC LASER |
| IMP-02 | Admite selecionar apenas uma pasta de referência e reutiliza informação já importada. | Reimportar a subpasta FAM101 sem alterações. | Mesma referência, IDs de desenho e linha preservados. | Validado | pasta única; IDs de desenho e linha preservados |
| IMP-03 | Recupera um anexo ausente usando o identificador registado. | Remover apenas os bytes de um desenho sintético e reimportar a subpasta. | Ficheiro fica novamente acessível sob o mesmo ID. | Validado | desenho em falta recuperado sob o mesmo ID |
| IMP-04 | folder.jpg representa a miniatura e desenhos podem estar em subpastas. | Preparar miniatura válida e subpastas aninhadas com PDF geral e componente. | Miniatura e desenhos aparecem sem misturar a lista de corte com desenhos. | Validado | folder.jpg como primeira miniatura e dois desenhos em subpastas |
| IMP-05 | Reimportação usa data/tamanho de anexos para atualizar versões mais recentes. | Reimportar desenho modificado e manter outro intacto. | Desenho alterado é atualizado e o intacto não é reenviado. | Validado | versão mais recente substituiu só o PDF alterado |
| IMP-06 | Se a lista muda, procura peça/programa para conservar UID, gama e ligações existentes. | Picar uma peça, alterar a lista e reimportar, acrescentando peça nova. | A peça existente mantém UID e marcas. A nova recebe ID próprio. | Validado | mudou Q para 8, manteve UID/gama/picagem e atribuiu novo ID a P2 |
| IMP-07 | Quando não há PDF de corte, procura Excel de corte. | Importar referência com um ficheiro «Lista de corte» em XLSX e sem PDF de corte. | Carrega a lista do Excel e a quantidade 8 do exemplo. | Validado | na referência sem PDF de corte, usou o Excel com Q=8 |
| IMP-08 | Seleção sem estrutura reconhecível informa que não encontrou referências. | Entregar um ficheiro sem pasta de referência ao importador. | Nenhum artigo criado e aviso de subpastas em falta. | Validado | ficheiro sem pasta recusado sem criar artigo |
| IMP-09 | Apresenta no resumo as falhas de leitura de dados e anexos. | Importar uma referência com lista ilegível e outra com ficheiros válidos. | Sinaliza o erro e mantém os registos importados com sucesso. | Pendente de ensaio manual | Cobertura parcial pelo percurso do módulo; falta executar este procedimento específico na revisão manual. |

## Desenhos e componentes

| ID | Comportamento no original | Procedimento | Resultado esperado | Estado | Diferenças |
|---|---|---|---|---|---|
| DES-01 | Visualizador PDF mostra páginas, zoom e ligação ao ficheiro original. | Abrir desenho PDF de duas páginas, ativar zoom e ler original. | Dois canvas, zoom ativo e bytes iguais ao ficheiro fornecido. | Validado | PDF em dois canvas; zoom; original byte a byte |
| DES-02 | Carrega imagens e permite navegar entre desenhos. | Carregar PNG sintético, abri-lo e usar «Anterior» para voltar ao PDF. | Imagem carregada e navegação mostra o PDF. | Validado | PNG e navegação para o PDF |
| DES-03 | Aceita PDF, PNG, JPEG, GIF e WebP reconhecíveis no backend local. | Carregar ficheiros válidos de cada tipo. | Ficheiros válidos disponíveis e visíveis. | Pendente de ensaio manual | DES-01 e DES-02 cobrem PDF e PNG. |
| DES-04 | Rejeita tipo inválido e limita anexos a 20 MiB. | Enviar bytes inválidos sob nome PDF e exceder o tamanho em cópia isolada. | 415 para tipo inválido, 413 para excesso no backend e nenhum anexo novo. | Validado | 415 para conteúdo inválido, 413 acima de 20 MiB, nenhum anexo novo |
| DES-05 | Edita nomes e associações a componentes, muda a ordem e atualiza a ficha. | Alterar ligações de componente e subir um desenho, depois recarregar. | Alterações persistem e ordem do visualizador é atualizada. | Pendente de ensaio manual | Cobertura parcial pelo percurso do módulo; falta executar este procedimento específico na revisão manual. |
| DES-06 | Distingue link em falta, ficheiro acessível e anexo partilhado. | Abrir ID inexistente. Remover desenho partilhado e o último uso. | Ausente é sinalizado e só o último uso permite apagar os bytes. | Validado | Partilha e remoção seletiva confirmadas em PostgreSQL. IMP-03 cobre recuperação de ficheiro ausente. |
| DES-07 | Permite guardar PDF do desenho com impressão opcional e converter imagem em PDF. | Exportar um PDF geral e uma imagem, sem chamar a impressora. | PDFs legíveis com o desenho selecionado. | Pendente de ensaio manual | Impressão física está em ENV-06. |

## Listas de corte e gamas

| ID | Comportamento no original | Procedimento | Resultado esperado | Estado | Diferenças |
|---|---|---|---|---|---|
| COR-01 | Interpreta dados tabulares, quantidades, referência, data e revisão. | Passar tabela sintética com metadados ao leitor utilizado na colagem. | Peça, quantidade, referência, data e revisão corretas. | Validado | Peça FAM101-P1; Q=2; referência, data e revisão preservadas. |
| COR-02 | Importa Excel, dando preferência à folha CORTE. | Importar XLSX com primeira folha irrelevante e CORTE com peça e metadados. | Peça e quantidade vêm da folha CORTE. | Validado | folha CORTE não era a primeira; Q=8; metadados lidos |
| COR-03 | Lê lista de corte PDF com cabeçalho em dois níveis e colunas posicionais. | Ler PDF sintético pesquisável e conferir código, quantidade e dimensão. | Peça FAM101-P1, Q=4 e comprimento de corte=103. | Validado | Peça FAM101-P1; Q=4; comprimento de corte 103. |
| COR-04 | Ao importar sobre lista existente, a pergunta decide entre substituir e acrescentar. | Importar CSV duas vezes. Cancelar a substituição e depois confirmar. | Primeiro acrescenta ao existente e depois substitui pelo CSV. | Validado | Cancelar na pergunta acrescenta; Substituir mantém só a lista CSV |
| COR-05 | Colagem TSV prevê linhas reconhecidas e deixa acrescentar ou substituir. | Colar tabela a partir de Excel com grupo de material, linhas vazias e colunas opcionais. | Contagem correta e grupo aplicado às linhas sem material. | Pendente de ensaio manual | COR-01 testa o leitor. |
| COR-06 | PDF pesquisável agrupa texto partido e lê páginas. Ficheiro sem linhas reconhecíveis é recusado. | Comparar uma lista multipágina, texto repartido e um PDF só com imagem. | Sem troca de colunas. Lista não reconhecida não modifica artigo. | Pendente de ensaio manual | O original não oferece OCR. |
| COR-07 | Permite acrescentar e remover linhas, editar dimensões, quantidade, material, orlas e veio. | Editar e recarregar uma lista fictícia. | Medidas, quantidade e símbolos ficam na linha correta. | Pendente de ensaio manual | Cobertura parcial pelo percurso do módulo; falta executar este procedimento específico na revisão manual. |
| COR-08 | Gama por peça e gama do conjunto são independentes, com seleção por coluna. | Marcar/desmarcar setor em várias peças e etapa separada do conjunto. | Cada etapa aparece no componente ou conjunto correto. | Pendente de ensaio manual | Cobertura parcial pelo percurso do módulo; falta executar este procedimento específico na revisão manual. |
| COR-09 | Regras geram rotas por material e podem aplicar-se em lote ou a um artigo. | Ensaiar melamina, folha, MDF/Valchromat e ferragens com/sem CNC e manter preenchidos. | Rotas seguem as sequências do original e «só vazios» preserva rotas preenchidas. | Pendente de ensaio manual | Cobertura parcial pelo percurso do módulo; falta executar este procedimento específico na revisão manual. |
| COR-10 | Consulta das placas e tipos extraídos das listas de corte. | Abrir «Placas» após importar listas com materiais variados. | Materiais e agrupamentos correspondem às listas. | Pendente de ensaio manual | Cobertura parcial pelo percurso do módulo; falta executar este procedimento específico na revisão manual. |
| COR-11 | Exclui ferragens, calcula quantidade por móvel e desfia melamina orlada estreita. | Ensaiar ferragem, melamina orlada de 65 mm e peça sem orlas, com Qtd móveis >1. | Ferragem excluída. Tira com largura 2×65+26 e quantidade arredondada acima. Restante multiplicação correta. | Validado | ferragem excluída; largura 156, 2 tiras; outra peça 1,5 |

## Programas CNC

| ID | Comportamento no original | Procedimento | Resultado esperado | Estado | Diferenças |
|---|---|---|---|---|---|
| CNC-01 | Associa programas por peça ou artigo e pode somar máquinas às associações existentes. | Ensaiar .cix, .mpr, .pgm, referência alheia e sufixo numérico falso no modo somar. | BIESSE/LASER na peça e M600 no artigo inteiro. Falso positivo não ligado. | Validado | programa por peça e por artigo, somar máquinas, prefixo incorreto ignorado |
| CNC-02 | Sincronização de pasta substitui associações dos artigos vistos. | Sincronizar programa .pgmx de peça já associada a outras máquinas. | Mantém só UX200 para o exemplo e atualiza os nomes de ficheiro. | Validado | sincronizar remove associações antigas e conserva só UX200 |
| CNC-03 | Permite pasta, ficheiros, texto de caminhos, arrastar e pesquisar sem nova leitura. | Ensaiar seletores com nomes e caminhos fictícios nos navegadores de fábrica. | Modos chegam ao resumo correto sem enviar bytes CNC. | Pendente de ensaio manual | CNC-01 e CNC-02 testam o motor, não todos os seletores. |
| CNC-04 | Pesquisa da biblioteca por máquina, referência e peça. | Consultar FAM101-P1 e alternar o filtro UX200 e BIESSE. | Peça aparece em UX200 e desaparece quando só se pesquisa BIESSE. | Validado | pesquisa por referência/peça e filtro por máquina |
| CNC-05 | Módulo CNC pode ser editado e o resultado exportado para Excel. | Mudar a máquina manualmente e exportar o resultado filtrado. | Máquina atualizada no módulo e peça presente na folha «Centros de máquina». | Validado | máquina editada e peça presente no XLSX filtrado |
| CNC-06 | Mostra programas sem peça associada e filtros sobre loja e estado de produção. | Ler programas fictícios sem correspondência e alternar entre Biblioteca, Loja e Produção. | Resumo indica programas sem peça e os filtros de loja e estado afetam a tabela. | Pendente de ensaio manual | Cobertura parcial pelo percurso do módulo; falta executar este procedimento específico na revisão manual. |

## Fabrico, picagens e envios

| ID | Comportamento no original | Procedimento | Resultado esperado | Estado | Diferenças |
|---|---|---|---|---|---|
| FAB-01 | Completar todas as peças de um setor regista data e autor. Primeira picagem de corte promove loja. | Concluir corte numa loja em preparação com duas peças. | Duas marcas guardadas e loja em produção. | Validado | Duas peças concluídas, com data e autor; loja passou a Em produção. |
| FAB-02 | Anulação da marcação do setor recalcula progresso. | Anular corte previamente marcado. | Marcas retiradas e progresso agregado atualizado. | Validado | anulação das marcas e progresso recalculado |
| FAB-03 | Modal de picagem permite marcar por componente e preservar autoria das anteriores. | Marcar só uma peça e gravar. | Progresso de 1 em 3 operações no cenário. | Validado | marcação individual com progresso 1 de 3 |
| FAB-04 | Um clique abre o modal, dois concluem e três anulam. | Executar os três gestos na célula de setor em rato e terminal tátil. | Cada gesto gera a ação prevista uma vez. | Pendente de ensaio manual | FAB-01 a FAB-03 cobrem as ações, não a cadência física. |
| FAB-05 | Modo por loja ou setor filtra artigos e estados, com vista de concluídos e histórico. | Alternar modos e setores após picagem, envio e conclusão. | Filas e histórico separam os registos correspondentes. | Pendente de ensaio manual | Confirmar em desktop e móvel. |
| FAB-06 | Ficha do artigo permite marcar várias etapas e rever alterações antes de guardar. | Alterar várias etapas, cancelar e repetir gravando. | Cancelamento mantém original. Gravação altera só etapas escolhidas. | Pendente de ensaio manual | Cobertura parcial pelo percurso do módulo; falta executar este procedimento específico na revisão manual. |
| FAB-07 | Distingue operação sem gama, pendente, parcial e concluída. | Preparar artigos sem rota, com parte marcada e totalmente marcados. | Estados e percursos apresentados corretamente. | Pendente de ensaio manual | FAB-03 cobre progresso parcial. |
| FAB-08 | Mostra nome do autor quando o perfil está disponível. | Abrir histórico com autor ativo e autor legado. | Autor conhecido identificado. Autor desconhecido tem texto de recurso. | Pendente de ensaio manual | As novas marcas usam a identidade do backend respetivo. |
| ENV-01 | Regista envio parcial ao Polo 1 e bloqueia quantidade superior à falta. | Registar uma unidade de três e tentar enviar cinco. | Um envio registado e quantidade excedente rejeitada. | Validado | envio parcial de 1, excedente rejeitado |
| ENV-02 | Envio de componentes não conta como envio de artigos completos. | Registar duas peças de um componente. | Histórico por peça atualizado e contador de artigos inalterado. | Validado | 2 peças registadas sem alterar a contagem de artigos enviados |
| ENV-03 | Envio total cria marcas automáticas e anulação retira só as marcas criadas pelo envio. | Completar envio de três artigos e anular uma unidade depois de marcar manualmente uma peça. | Histórico tem anulação, saldo=2 e marca manual permanece. | Validado | completar/anular conserva apenas marca manual anterior |
| ENV-04 | Histórico lista envios, datas, anulações e permite obter etiquetas. | Abrir histórico de artigo enviado e confirmar registos positivos e negativos. | Saldo coincide com o histórico e cada envio dispõe das ações aplicáveis. | Pendente de ensaio manual | ENV-03 cobre efeitos no saldo. |
| ENV-05 | Gera etiqueta A5 de artigo ou peças, com desenho quando disponível. | Guardar etiqueta de um artigo e de um componente sem enviar à impressora. | PDF legível com referência, quantidades e desenho quando aplicável. | Validado | etiquetas de artigo e componente descarregadas em PDF A5 |
| ENV-06 | Impressão depende do programa local «Impressão Polo 1» e da impressora configurada. | Com autorização, testar documento fictício no posto com a integração. | Etiqueta enviada à impressora e sem duplicar o envio. | Pendente de ensaio manual | Requer posto e impressora reais. |
| ENV-07 | Permite anular um envio específico de componentes. | Registar peças, abrir histórico e anular a linha desse envio. | Aparece a anulação de peças, sem alterar o saldo de artigos completos. | Pendente de ensaio manual | ENV-03 cobre a anulação de artigos completos. |

## Produção e exportações

| ID | Comportamento no original | Procedimento | Resultado esperado | Estado | Diferenças |
|---|---|---|---|---|---|
| PRO-01 | Produção multiplica quantidades e consolida peças equivalentes. | Selecionar loja com 3 móveis e duas peças de 2 e 1 por móvel. | Duas linhas, nove peças no total. | Validado | Duas linhas consolidadas; nove unidades no total. |
| PRO-02 | Excluir item do plano altera cálculo sem apagar loja ou artigo. | Excluir o único item e recalcular. Voltar a incluí-lo. | Plano vazio durante exclusão e item original preservado. | Validado | exclusão remove linha da seleção, sem apagar loja/artigo |
| PRO-03 | Permite selecionar lojas, alternar consolidado/detalhe, ver prazos, estados e proveniência. | Escolher duas lojas com referência partilhada e diferentes datas/estado. | Seleção e totais corretos, vistas mostram origem e detalhe. | Pendente de ensaio manual | Cobertura parcial pelo percurso do módulo; falta executar este procedimento específico na revisão manual. |
| PRO-04 | Copia a vista para a área de transferência como tabela. | Copiar nas duas vistas e colar num editor de texto local. | Texto tabulado com as linhas da vista selecionada. | Pendente de ensaio manual | Cobertura parcial pelo percurso do módulo; falta executar este procedimento específico na revisão manual. |
| EXP-01 | Exporta ficha de corte do artigo em XLSX com folha CORTE e elementos agrupados. | Descarregar lista de artigo e reabrir o XLSX. | Folha CORTE contém a peça sintética e os cabeçalhos. | Validado | Folha CORTE com 11 linhas, incluindo o cabeçalho. |
| EXP-02 | Excel operacional conserva formatação, realça a amarelo linhas de melamina a verificar e calcula quantidades. | Criar lista por loja, descarregar e reabrir o Excel. | Folha «Lista de corte», peça, amarelo e quantidades 6 e 3. | Validado | Folha Lista de corte com quantidades 6 e 3 e destaque amarelo FFFF00. |
| EXP-03 | Descarrega a lista do artigo também em PDF. | Gerar PDF e extrair texto da primeira página. | PDF abre e contém a peça de teste. | Validado | PDF contém PAINEL-A |
| EXP-04 | Lista pode ser gerada por loja ou por artigo com quantidade manual ou da loja. | Gerar por artigo, escolher quantidade e repetir a partir de loja. | Quantidade e seleção refletem a opção e artigos sem lista são assinalados. | Pendente de ensaio manual | Cobertura parcial pelo percurso do módulo; falta executar este procedimento específico na revisão manual. |
| EXP-05 | Junta lista de corte por artigo a desenho 10. e avisa sobre desenhos ausentes. | Gerar um PDF com um artigo com desenho e outro sem desenho. | Tabelas e páginas de desenho presentes e artigo sem desenho indicado. | Validado | 5 páginas e aviso de desenho ausente para FAM106 |
| EXP-06 | Exporta da vista de Produção as quantidades de corte da seleção. | Selecionar lojas e excluir um item antes de exportar. | Excel contém apenas o plano selecionado. | Pendente de ensaio manual | Cobertura parcial pelo percurso do módulo; falta executar este procedimento específico na revisão manual. |
| EXP-07 | Permite guardar listas, desenhos e etiquetas por descarga do navegador. | Validar nomes, abrir em Excel e leitor PDF e testar em telemóvel. | Ficheiros abrem e mantêm formatação e conteúdos. | Pendente de ensaio manual | Ensaios não substituem a aceitação no Excel/otimizador de fábrica. |

## Cópias e sincronização

| ID | Comportamento no original | Procedimento | Resultado esperado | Estado | Diferenças |
|---|---|---|---|---|---|
| DAD-01 | Botão «Dados» exporta ZIP e permite voltar a importar. | Descarregar ZIP e reimportá-lo com substituição desmarcada numa base de ensaio. | Importação concluída e quantidade existente preservada. | Validado | cópia descarregada e reimportada sem substituir registos existentes |
| DAD-02 | Importação mantém IDs e permite substituir registos em colisão. | Exportar uma loja com itens, alterar quantidade e importar o ZIP com substituição ativa. | Quantidade da cópia restaurada e IDs da loja e da linha mantidos. | Validado | substituição restaurou Q=3 e preservou ID da loja e UID da linha |
| DAD-03 | Leitor ZIP aceita entradas guardadas e deflate e rejeita dados inválidos. | Executar testes Node com ZIPs sintéticos válidos, corrompidos e com paths inválidos. | Entradas válidas legíveis e inválidas rejeitadas. | Validado | Cinco testes Vitest: ZIP Store/Deflate, UTF-8, CRC, caminhos inválidos e entradas repetidas ou incompletas. |

| DAD-04 | O ZIP inclui ficheiros acessíveis e assinala bytes omitidos. | Remover um blob sintético e exportar. Abrir o manifesto e reimportar a cópia. | Manifesto identifica a falta e preserva os IDs. | Validado | manifesto sinaliza o ID em falta e confere SHA-256 do ficheiro presente |
| DAD-05 | Sincroniza coleções por consulta periódica e usa ETag na leitura sem alterações. | Executar testes de snapshot e abrir duas janelas locais para criar, atualizar e apagar. | Revisão avança, 304 quando aplicável e alterações chegam à segunda janela. | Validado | ETag 304 e criação, edição e remoção propagadas à segunda janela |
| DAD-06 | Perda de ligação durante uma escrita provoca mensagem e nova tentativa. | Interromper a ligação na réplica durante uma gravação e voltar a ligar. | Mensagem coerente e sem gravações duplicadas. | Pendente de ensaio manual | Verificar conflitos e janelas concorrentes. |

O inventário e os ensaios FAM-015A sustentam a coluna do comportamento original. A confirmação de cada caso na arquitetura nova está registada nesta matriz.

## Migração e regressão da nova arquitetura

| ID | Comportamento | Procedimento | Resultado esperado | Estado | Diferenças |
| --- | --- | --- | --- | --- | --- |
| MIG-01 | Lojas, artigos, anexos, picagens e envios usam os mesmos identificadores da cópia. | Importar o ZIP sintético e comparar os registos, relações e bytes. | Quantidades, ligações e hashes conferidos. | Validado | Pytest confirmou IDs de origem, relações, quantidades e SHA-256 numa importação sintética. |
| MIG-02 | Repetir a migração preserva os registos. | Importar o mesmo ZIP duas vezes sem substituir. | Sem registos ou ficheiros duplicados. | Validado | Pytest repetiu a importação e confirmou contagens e bytes estáveis. |
| MIG-03 | A instalação anterior recebe a migração Alembic. | Reabrir os anexos FAM-016A e comparar os cinco hashes. | IDs de artigo e anexo, relações e ficheiros preservados. | Pendente de ensaio manual | Confirmar no VPS. |
| MIG-04 | Percurso integrado no Compose de ensaio. | Importar referências, criar loja, picar, produzir, exportar e reimportar ZIP. | Percurso global pronto para a aceitação. | Pendente de ensaio manual | Confirmar no VPS. |
