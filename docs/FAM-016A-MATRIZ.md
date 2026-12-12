# FAM-016A — Matriz de migração do percurso de consulta

Referência visual e funcional: `web/original.html` e `web/login.html` da revisão Lacoste `5d7231399004172d736587ef7b30166b938495d4`. A tabela mantém a ligação aos identificadores do inventário FAM-015A. O percurso usa apenas o artigo sintético `FAM016A-001`.

| ID | Referência FAM-015A | Procedimento e resultado esperado | Equivalência e diferenças a validar |
| --- | --- | --- | --- |
| 016A-01 | SEG | Abrir a página pelo túnel, autenticar, recarregar e terminar sessão. O formulário usa os rótulos existentes e a API revoga a sessão. | A sessão passou de administrador único a contas individuais. A saída tem um botão no cabeçalho. |
| 016A-02 | SEG, DES-06 | Sem sessão, pedir lista, detalhe e anexo. Esperar 401. Entrar com perfil consulta e depois com superadmin, esperar 403 e 200 na lista administrativa de contas. | Os controlos são aplicados pela API. A lista administrativa está disponível pela API. |
| 016A-03 | NAV-01/02/03/04, BIB-04 | Comparar a Biblioteca em desktop e ecrã estreito. Pesquisar por referência, nome, categoria e código de peça. A pesquisa filtra os cartões e a barra inferior aparece no modo estreito. | A Biblioteca é a entrada. Lojas, Fabrico e Produção surgem indisponíveis. O cabeçalho conserva a posição de Dados e Terminar sessão, e indica o estado da sessão. |
| 016A-04 | BIB-07, IMP-04 | Abrir a ficha. Validar miniatura, referência, designação, categoria, descrição, dimensões, data e separadores. | O caminho CAD e ligações a lojas ficam pendentes. A miniatura PNG pode ser aberta como primeiro desenho geral, tal como na referência. |
| 016A-05 | BIB-07, COR, CNC | Conferir componentes, quantidades, material, dimensões finais e de corte, orlas e programa CNC. Consultar a gama operatória. | Componentes e gama em leitura. O botão de componentes passa a «Ver lista de corte». Os campos e ações de edição ficam desativados. |
| 016A-06 | DES-01/02/06 | Abrir um desenho geral e o PDF da peça. Comparar miniatura, título, navegação, zoom, Abrir original e Escape. | A associação de desenhos usa uma chave do componente. A impressão abre o PDF no navegador. A impressora Polo 1 e conversão de imagem ficam pendentes. |
| 016A-07 | DAD | Registar contagens, desenhos e bytes. Recriar PostgreSQL, API e frontend e voltar a abrir a mesma ficha e os PDFs. | PostgreSQL e anexos usam volumes próprios da instalação de teste. |

## Migração pendente

| Área | Casos do inventário anterior ainda por migrar |
| --- | --- |
| Navegação e estados | Fluxos completos de Lojas, Fabrico e Produção. Foco em formulários editáveis, recuperação de ligação e validação em equipamento tátil físico. |
| Contas e acesso | Gestão de contas no ecrã e restantes políticas por módulo. Acesso à instalação de teste pelo túnel. |
| Lojas e artigos | LOJ; BIB-01/02/03/05/06; cópia de caminhos CAD, ligação real a lojas e respetivas quantidades. |
| Pastas de referências | IMP-01 a IMP-09, incluindo reimportação, deteção de atualizações e preferência pelo PDF sobre Excel. |
| Anexos | Upload e validação de tipos e tamanho, edição, ordenação e remoção, referências partilhadas, formatos além das amostras e conversão de imagens em PDF. |
| Lista de corte | Importação PDF/Excel, colagem, alterações de linhas, regras automáticas, exportação e impressão. |
| CNC | Importação e sincronização de programas, vista por máquina, edição e exportações. |
| Fabrico, picagens e expedição | FAB, ENV e PRO, incluindo etiquetas, impressão Polo 1 e envios. |
| Exportação e dados | EXP e DAD, incluindo cópias portáveis, restauro funcional, limpeza e intercâmbio. |

A validação visual pelo Product Owner deve usar as mesmas dimensões, tema e amostra que a comparação automatizada. Os botões de edição permanecem visíveis para comparação da disposição.

A entrega seguinte e os casos de escrita estão em [FAM-016B-MATRIZ.md](FAM-016B-MATRIZ.md).
