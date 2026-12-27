# Biblioteca de artigos

A Biblioteca reúne as referências e os respetivos dados técnicos. Use a pesquisa para encontrar uma referência, nome ou peça e abra o artigo para consultar os detalhes.

## Criar ou editar um artigo

1. Na Biblioteca, escolha **Novo artigo** se a ação estiver disponível.
2. Preencha a referência e os dados necessários e guarde.
3. Abra o artigo para consultar desenhos, componentes e lista de corte. Use **Editar** quando tiver permissão e precisar de corrigir os dados.

Antes de alterar ou apagar um artigo, confirme o impacto nos projetos onde é utilizado.

## Importar uma pasta de referências

1. No menu de importação da Biblioteca, escolha **Importar pasta de referências**.
2. Selecione uma pasta que contenha uma subpasta por referência. Também pode selecionar diretamente a pasta de uma referência reconhecida.
3. Reveja o resumo apresentado e confirme. No fim, consulte os avisos para identificar ficheiros que não foram lidos ou associados.

A imagem `folder.jpg`, `folder.jpeg` ou `folder.png` na pasta da referência pode ser usada como miniatura. Os desenhos e programas reconhecidos são associados conforme os respetivos nomes.

## Como é escolhida a lista de corte

O ficheiro deve estar diretamente na pasta da referência e conter **lista de corte** no nome. São reconhecidos PDF, `.xls`, `.xlsx` e `.xlsm`; ficheiros Excel temporários cujo nome começa por `~$` são ignorados.

Se houver vários PDFs para uma referência, escolha um na janela de importação. Quando não houver PDF e houver vários ficheiros Excel, faça a mesma escolha. Cada opção identifica o ficheiro e a data de modificação. Se a leitura do PDF escolhido falhar, a aplicação apresenta o problema e não tenta automaticamente o Excel.

No Excel é usada a primeira folha com **corte** no nome; se não existir, é usada a primeira folha. A lista existente pode ser substituída pela lista importada: reveja a seleção e o resultado antes de continuar.

O **Assistente de Importação** na Biblioteca é uma pré-visualização em preparação; a importação efetiva continua disponível no menu **Importar / Ferramentas**.

## BOM e Revisões

1. Na ficha, escolha **Revisões**. Também pode abrir **BOM e Revisões** no menu, pesquisar por referência ou designação e escolher o artigo. As setas percorrem os resultados da pesquisa. Confirme se o artigo é global ou de um projeto.
2. Escolha a revisão no **Histórico**. Para editar, escolha **Editar numa nova revisão** e crie um rascunho com um novo código, ou continue no rascunho existente. O rascunho recebe uma cópia da árvore já gravada. Se ainda não houver uma, **BOM 00 · Por validar** apresenta os componentes da lista de corte como ponto de partida. Reveja as quantidades e grave a árvore no rascunho.
3. Use **+ Conjunto**, **+ Componente** ou **+ Ferragem** para inserir uma linha no fim. O **+** ao início de uma linha permite escolher o tipo e inserir logo abaixo. Num conjunto interno, a nova linha pertence a esse conjunto. Nas restantes ocorrências editáveis, é inserida ao mesmo nível. Preencha a linha e confirme com o visto verde. Use o X vermelho para a cancelar. Um conjunto interno só precisa de nome.
4. Na linha nova, use **Da Biblioteca** para ligar uma revisão aprovada ou obsoleta. A quantidade, o material, o acabamento e as medidas que indicar pertencem à ocorrência. Os descendentes da revisão ligada são de consulta. Para trocar uma ligação já confirmada, remova a ocorrência e adicione a revisão pretendida.
5. Use ↑ e ↓ para ordenar irmãos, → para inserir no conjunto anterior e ← para sair do conjunto. Use o lápis para editar as medidas em bruto e de corte, em milímetros. A aplicação não acrescenta margens.
6. Escolha **Gravar BOM** antes de aprovar. Se alguém tiver gravado entretanto, preserve as suas alterações à parte antes de recarregar e reconciliar as duas versões. A aprovação bloqueia a edição da revisão.

A **Qtd. de móveis** serve apenas para calcular a encomenda. O **Total** de cada linha inclui as quantidades de todos os seus pais. **Totais por componente** mostra as parcelas por caminho, mesmo em ramos recolhidos. As ferragens contam em unidades. A lista de corte da ficha mantém-se independente da árvore.
