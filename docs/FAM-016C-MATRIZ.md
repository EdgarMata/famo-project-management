# FAM-016C — Desenhos e imagens na ficha

Referência comparada com dados sintéticos na Lacoste `5d7231399004172d736587ef7b30166b938495d4`. Casos de consulta e edição anteriores em [FAM-016A-MATRIZ.md](FAM-016A-MATRIZ.md) e [FAM-016B-MATRIZ.md](FAM-016B-MATRIZ.md).

| ID | Inventário | Percurso | Resultado esperado |
| --- | --- | --- | --- |
| 016C-01 | DES-01/02/03 | Escolher vários ficheiros na ficha e arrastar uma imagem para a área de componentes. Abrir o PDF e a imagem, navegar e ampliar no visualizador. | Carga de PDF, PNG, JPEG, GIF e WebP, ordem de seleção mantida, nomes sem extensão e ficheiro original acessível. |
| 016C-02 | DES-05 | Mover para a frente um desenho geral, recarregar e abrir a Biblioteca. | Avança um lugar. O primeiro desenho geral continua a ser a miniatura do artigo. |
| 016C-03 | DES-05 | Carregar um desenho com o nome de uma peça e renomeá-lo para a referência de outra. Recarregar. | A ficha mostra «Ver PDF» ou «Ver imagem» na linha correspondente. Um nome sem correspondência deixa o desenho disponível na galeria. |
| 016C-04 | DES-04 | Enviar bytes sem formato reconhecido e um ficheiro acima de 20 MB. | 415 e 413. A ficha e os ficheiros existentes são preservados. |
| 016C-05 | DES-06, BIB-05 | Duplicar o artigo, cancelar a remoção e depois confirmar num dos artigos. Remover também o último vínculo num ensaio descartável. | Cancelar conserva o vínculo. A primeira remoção conserva o ficheiro no artigo que ainda o usa. A última remoção elimina os bytes. |
| 016C-06 | SEG | Abrir a ficha e os desenhos com a conta de consulta. Tentar as quatro alterações na API. | As leituras funcionam com sessão. Carregar, renomear, ordenar e remover exigem permissão de escrita e CSRF. |
| 016C-07 | DES-01/02, FAM-016A | Reabrir os anexos da amostra original após a migração e comparar os hashes. | Mantêm-se os identificadores, os caminhos e os cinco hashes da prova FAM-016A. |

## Diferenças e limites

- A Lacoste confirma a associação de um carregamento manual pelo nome do ficheiro ou pelo nome editado, ignorando separadores, extensão e o prefixo de desenho de componente. Quando a referência normalizada corresponde a várias peças, a ficha React deixa o desenho na galeria sem escolher uma associação ambígua. As associações explícitas da FAM-016A mantêm-se.
- O limite é 20 MiB por ficheiro, apresentado como «20 MB», conforme a Lacoste. A API reconhece o formato pelos bytes.
- A importação em massa de pastas e a conversão de imagens para impressão continuam indicadas na matriz anterior.
