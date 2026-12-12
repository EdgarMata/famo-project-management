# FAM-016D — Aceitação global Lacoste

Use a versão de ensaio pelo túnel atual e a conta de administrador já provisionada. Os dados deste percurso são sintéticos. Os exemplos de código CNC contêm apenas nomes de ensaio.

Abra `https://127.0.0.1:18160/login` com o certificado de ensaio já configurado. Se o túnel estiver fechado, mantenha este comando ativo no terminal.

```powershell
ssh -N -o ExitOnForwardFailure=yes -L 127.0.0.1:18160:127.0.0.1:18160 mymachines-vps
```

1. Abra **Biblioteca de artigos**. Em **Importar Excel**, selecione `catalogo-ensaio.csv` e confirme a pré-visualização. Verifique a designação acentuada e a referência repetida. Em **Importar pasta de referências**, escolha a pasta `REFERENCIAS` extraída do pacote. A primeira referência deve usar o PDF em vez do Excel concorrente. A segunda deve usar o Excel.
2. Entre na ficha **FAM101**. Abra a lista de corte, os desenhos geral e de componente e a gama operatória. Consulte **Tipos de placa** e **Gama operatória automática** na Biblioteca. Compare as dimensões, as quantidades e o programa LASER. Em **Gama operatória** na ficha, escolha **Aplicar regras automáticas** se Corte ainda estiver por definir. Reimporte a pasta após uma alteração sintética e confira que a peça existente mantém a identificação.
3. Em **Lojas**, crie «Loja FAM-016D — ensaio» em «Em preparação». Adicione FAM101 com quantidade 2 pelo seletor. Largue a pasta ou um atalho fictício com o nome `FAM102 - 3UN` e reveja a confirmação. Para verificar a remoção, duplique um artigo de ensaio, associe a cópia à loja e apague a cópia na Biblioteca. A linha da loja deve indicar «Artigo removido da biblioteca».
4. Em **Fabrico**, abra a loja e marque uma peça em Corte. A loja deve passar a «Em produção». Teste o resumo por setor, a conclusão e a anulação. Registe um envio para Polo 1 e descarregue a etiqueta A5 em PDF. A confirmação de impressão física requer a estação local com o programa Impressão Polo 1 e a impressora.
5. Em **Produção**, selecione a loja. Consulte as vistas consolidadas e por máquina, exclua e recoloque uma linha e compare as quantidades. Exporte a lista de corte em Excel e PDF. Abra os ficheiros e confirme as referências, os agrupamentos e a cor de destaque.
6. No botão **Dados**, exporte uma cópia ZIP. Confirme no manifesto que os anexos disponíveis têm SHA-256. Volte a importar a cópia com a opção de substituir desmarcada e confirme que os IDs e quantidades ficam iguais. Para testar uma migração separada, use `copia-lacoste-sintetica.zip`.
7. Repita as leituras e a abertura dos desenhos com a conta de consulta. Repita a navegação em ecrã estreito. A utilização de atalhos reais do Explorador e a impressão física são ensaios específicos da estação do operador.

A [matriz consolidada](FAM-016D-MATRIZ.md) contém os resultados observados e as condições dos ensaios pendentes.
