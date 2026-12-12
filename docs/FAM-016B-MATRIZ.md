# FAM-016B — Criação e edição de artigos

Referência comparada com dados sintéticos na Lacoste `5d7231399004172d736587ef7b30166b938495d4`. A sequência de consulta FAM-016A continua em [FAM-016A-MATRIZ.md](FAM-016A-MATRIZ.md).

| ID | Inventário | Caso de validação | Resultado esperado |
| --- | --- | --- | --- |
| 016B-01 | BIB-01 | Abrir «Novo artigo», preencher os cinco campos e gravar. Reabrir «Editar artigo», alterar os campos e recarregar. | A ficha abre após criar. Os campos e a categoria persistem após editar. |
| 016B-02 | BIB-01 | Cancelar uma edição. Tentar gravar uma referência já usada. | Cancelar conserva a ficha anterior. A API devolve 409 para o conflito e o formulário continua aberto. |
| 016B-03 | BIB-05 | Duplicar a ficha com lista de corte e PDFs. Conferir a referência sugerida, editar a designação e recarregar. | A cópia sugere `-B` e recebe um ID de artigo novo. Preserva as peças, a lista, os materiais, a gama, o vínculo dos desenhos às peças e os identificadores dos ficheiros. |
| 016B-04 | BIB-06, DES-06 | Cancelar a confirmação de eliminação, depois confirmar para a cópia. Voltar à ficha original, abrir os PDFs e comparar os anexos. | Cancelar conserva a cópia. Eliminar regressa à Biblioteca e conserva o original, os seus componentes e os seus anexos. |
| 016B-05 | DES-06 | Na base descartável de integração, eliminar também o último artigo que usa cada desenho. | A API deixa de servir o desenho e o ficheiro sem referências é removido do volume. |
| 016B-06 | SEG | Repetir pedidos de criar, editar, duplicar e apagar com perfil de consulta. O mesmo perfil abre a ficha e os PDFs. | Todas as escritas devolvem 403. As leituras mantêm-se disponíveis. Escrita do administrador também exige CSRF. |
| 016B-07 | DES-01/02 | Abrir miniatura, PDF geral e PDF de componente pelo visualizador antes e depois da eliminação da cópia. | Os desenhos abrem, podem ser ampliados e continuam protegidos por sessão. O aviso indica que o carregamento está indisponível neste ambiente. |

## Dependências e diferenças

- A Lacoste conserva a linha da loja quando se apaga um artigo e assinala a referência como removida. A cópia local de referência confirmou este comportamento e o aviso na confirmação. As ligações a lojas, o aviso de dependência e o caminho CAD continuam pendentes de migração.
- PostgreSQL exige referências únicas. O formulário permite alterar a referência sugerida sem mudar o identificador do artigo de origem.
- A migração `20261212_0004` mantém os identificadores e caminhos dos ficheiros existentes. A revisão anterior só pode ser aplicada se o catálogo for representável nela. O downgrade é recusado quando existem identificadores partilhados ou artigos com data de lista de corte em branco.
- O carregamento de desenhos, a importação em massa e a edição de listas de corte continuam nas respetivas entregas.
