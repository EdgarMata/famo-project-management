# Gestão de Projectos — adaptação para Sites

Este projeto conserva o HTML enviado pelo utilizador, incluindo a interface Lacoste / Média 6, temas, estilos, navegação e lógica de negócio. Uma camada de compatibilidade substitui `claude.use(...)` por serviços do Sites.

## Estado da entrega — 11 de dezembro de 2026

- Projeto Sites privado registado: `appgprj_6b1bfd343160819181b9393c60937f13`.
- Código adaptado, build concluído e oito testes automáticos aprovados.
- Verificação local no navegador: criação de loja, criação de artigo, associação do artigo à loja, recarregamento, quatro separadores e janela de dados. Sem erros de consola nesses percursos.
- A sincronização do código com o repositório Sites foi bloqueada pela ligação de rede deste ambiente. Não existe versão publicada nem base de dados de produção inicializada.
- O ZIP original não foi transferido nem importado neste ambiente. Os 152 artigos, 12 lojas, 4 picagens, 1 envio e 14 ficheiros são os totais descritos na conversa fornecida; não foram recontados no ZIP.
- A exportação descrita na conversa tem 808 ficheiros por recolher. Nenhum código consegue recuperar esses ficheiros apenas a partir dos IDs.

## Ficheiros

| Caminho | Função |
| --- | --- |
| `web/original.html` | Interface HTML original, com atualizações no carregamento das bibliotecas de PDF e Excel em FAM-014B/C |
| `web/runtime.js` | Compatibilidade de base de dados, utilizadores, ficheiros e downloads; importação e exportação ZIP |
| `worker/server.js` | API autenticada para Cloudflare Workers |
| `drizzle/0000_storage.sql` | Estrutura da base de dados D1 |
| `.openai/hosting.json` | Identidade do Sites e ligações D1/R2 |
| `scripts/build.mjs` | Build determinístico, sem dependências externas |
| `tests/application.test.mjs` | Testes de dados, ficheiros, autenticação e ZIP |
| `dist/` | Resultado do build, incluindo migrações e manifesto |

SHA-256 de `web/original.html` na entrega original do Sites: `0674c30581c550937dbca3777f2031ce2b8f6800f8a44276b5387b9d63b4500f`.

## Comportamento e diferenças

As áreas Lojas, Fabrico, Biblioteca de artigos e Produção continuam a executar o código original. Permanecem as importações, gamas operatórias, picagens, envios e exportações já implementadas nesse código.

Os registos ficam em D1 e os bytes de PDF/imagens em R2. Os IDs importados são preservados. Os novos registos recebem UUIDs. Os downloads são guardados pelo navegador, em substituição de `claude.use("downloads")`.

A sincronização consulta alterações a cada dois segundos enquanto a página está visível, e a cada dez segundos quando está em segundo plano. Existe recuperação ao retomar a ligação. Isto difere da subscrição em tempo real da plataforma original.

A identidade passa a ser a conta ChatGPT autenticada pelo Sites. Os autores históricos conservam o ID original; quando o perfil antigo não está disponível, o nome é apresentado como «Utilizador anterior». O acesso do projeto deve permanecer privado até existir uma decisão explícita sobre partilha.

Foi acrescentado o botão **Dados**, para importar a cópia e exportar uma cópia completa. A importação mostra os totais e ficheiros ausentes antes de gravar. Por defeito, preserva registos já existentes; a substituição exige selecionar a opção indicada. Os lotes concluídos persistem se a importação for interrompida e o ZIP pode ser repetido.

Os ficheiros exteriores à exportação original continuam em falta. Google Fonts e as bibliotecas CDN de Excel/PDF referidas no HTML continuam a necessitar de acesso à Internet no navegador.

## Verificação

Necessário Node.js 24 para os testes, que usam SQLite integrado. Não é necessário instalar pacotes.

```powershell
node scripts/build.mjs
node --test tests/application.test.mjs
```

Os testes usam SQLite e um armazenamento de ficheiros isolados, sem alterar dados originais. A verificação no navegador usou apenas dados temporários de ensaio. A migração de dados reais, a sincronização entre utilizadores, o arrastar de atalhos reais, o carregamento de todos os desenhos, as bibliotecas de exportação e a impressão externa Polo 1 continuam por verificar de ponta a ponta.

## Próximo passo para publicação

Retomar este mesmo projeto Sites, obter uma credencial de escrita atualizada e usar o fluxo nativo de sincronização, empacotamento e publicação privada. Preservar o `project_id` existente. O build a executar é `node scripts/build.mjs` e os testes são `node --test tests/application.test.mjs`. O resultado a publicar é `dist/server/index.js`, acompanhado de `dist/.openai/hosting.json` e `dist/drizzle/`.

Depois da publicação, abrir **Dados**, escolher `exportacao_copia(1).zip`, confirmar os totais apresentados e importar. Verificar os totais no site e recolher uma exportação completa antes de iniciar trabalho real.
