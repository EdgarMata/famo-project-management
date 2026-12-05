# FAMO — Gestão de Projetos
## Product Requirements Document (PRD)

| Campo | Valor |
|---|---|
| Versão | 0.1.1 |
| Estado | Draft — decisões D01–D10 consolidadas; restantes validações pendentes |
| Data | 2026-12-05 |
| Classificação | Interno — confidencial |
| Referência | `docs/DECISIONS.md` (D01–D10) |
| Destino proposto | `docs/PRD.md` |

## 1. Visão e propósito

Criar uma plataforma interna de gestão de projetos industriais de mobiliário, acompanhando o trabalho desde a entrada no gabinete técnico até à expedição ou instalação no cliente. A aplicação deverá ligar engenharia, produção e logística, reduzir operações repetitivas e permitir consultar informação técnica e operacional fiável num único local.

A aplicação Lacoste existente é a referência funcional e visual inicial, não uma limitação do novo produto. O sistema deverá servir projetos de lojas, hotéis, escritórios, home living e outros projetos especiais da FAMO.

## 2. Objetivos e princípios

- Centralizar projetos, artigos, componentes, desenhos, revisões e listas de materiais.
- Permitir libertação parcial para fabrico sem aguardar a conclusão do projeto inteiro.
- Reduzir trabalho manual na preparação da produção e exportação para a seccionadora.
- Acompanhar quantidades e operações nos dois polos, incluindo transferências.
- Identificar bloqueios, atribuir responsabilidades e gerir correções e refabrico.
- Distinguir conclusão do fabrico, embalagem, expedição e instalação.
- Aproveitar os terminais Ubuntu com ecrã tátil existentes e permitir utilização móvel.
- Manter rastreabilidade, flexibilidade de processos e controlo de acessos.

## 3. Âmbito

O sistema começa quando o projeto é recebido pelo gabinete técnico. A atividade comercial, propostas e orçamentação anteriores à entrega ao gabinete técnico estão fora do âmbito inicial. A aplicação não substitui o ERP, o CAD, o software de otimização de placas nem o software CNC. A integração NAV/Business Central fica em backlog.

O projeto pode terminar após expedição ou incluir instalação pela FAMO. O sistema não é um ERP completo, um APS de capacidade industrial ou um QMS completo.

Nos termos da decisão aprovada **D09** (`docs/DECISIONS.md`), o primeiro lançamento operacional corresponde ao **MVP v0.1.0** (fluxo vertical de projetos, biblioteca/BOM, revisões, importação de um formato Excel/LM validado conforme **D03**, libertação para fabrico, lista de corte, picagens e ocorrências/tarefas/refabrico), sem aguardar pela implementação completa de logística interna, volumes/expedição e instalação. Estes módulos permanecem integralmente preservados no âmbito completo da V1 para incrementos posteriores.

## 4. Utilizadores

Perfis propostos: administrador, gestor de projetos, gabinete técnico, responsável de produção, operador, logística, equipa de instalação e consulta. Um utilizador poderá acumular perfis. As permissões deverão ser configuráveis e verificadas no servidor. A autenticação por utilizador e palavra-passe está confirmada; a reutilização de credenciais de outros sistemas não está definida.

## 5. Ciclo de vida

1. Entrada no gabinete técnico.
2. Desenvolvimento técnico: desenho, BOM, LM, documentação, percursos e validação.
3. Planeamento e libertação: projeto inteiro, zona ou artigo, sem aprovação intermédia obrigatória.
4. Fabrico: operações, picagens e gestão de ocorrências.
5. Logística interna: transferências entre polos, inclusive entre operações.
6. Montagem e embalagem: conforme modalidade de fornecimento.
7. Expedição: confirmação da saída física.
8. Instalação no cliente, quando aplicável.
9. Conclusão e arquivo.

As fases podem decorrer simultaneamente em diferentes partes do projeto. Não constituem uma máquina de estados linear única. A montagem e as transferências podem repetir-se na BOM.

## 6. Requisitos funcionais

Legenda: **C** = confirmado no levantamento; **P** = proposta de implementação a validar. A granularidade final dos requisitos e os testes detalhados serão definidos na especificação funcional.

### 6.1 Projetos

| ID | Requisito | Estado |
|---|---|---|
| PRJ-01 | Suportar múltiplos tipos de projeto | C |
| PRJ-02 | Estrutura de zonas/subzonas livre, multinível, com nomes configuráveis | C |
| PRJ-03 | Associar artigos e quantidades à raiz ou a qualquer zona | C |
| PRJ-04 | Criar projetos antes da definição completa dos artigos | P |
| PRJ-05 | Registar referência, cliente, responsável, datas, documentos e observações | P |
| PRJ-06 | Suportar prazos, prioridades e marcos por projeto e zona; por artigo quando necessário | P |

### 6.2 Biblioteca e engenharia

| ID | Requisito | Estado |
|---|---|---|
| ENG-01 | Biblioteca híbrida: global FAMO e específica do projeto | C |
| ENG-02 | BOM multinível desde a primeira versão, distinta da árvore de zonas | C |
| ENG-03 | Edição manual e importação Excel/LM, SolidWorks e WoodTools | C |
| ENG-04 | Reutilização de componentes, variantes independentes e promoção autorizada à biblioteca global | P |
| ENG-05 | Desenhos, imagens, programas CNC, materiais, dimensões finais e de corte, orlas e acabamentos | P |
| ENG-06 | Revisões, validação, comparação e pré-visualização das importações | P |
| ENG-07 | Multiplicação de quantidades pelos níveis da BOM e consulta de utilizações (Where Used) | P |
| ENG-08 | Identificar componentes comprados, fabricados, subcontratados, matérias-primas e consumíveis | P |

A informação libertada para produção deverá ficar associada à revisão aplicável. Conforme decisão aprovada **D07**, o conteúdo técnico de uma revisão (especificação, BOM e documentos associados) torna-se **imutável a partir da aprovação**, independentemente de já ter sido libertado para produção; qualquer alteração técnica posterior exige a criação de uma nova revisão. Uma alteração posterior não modifica silenciosamente trabalhos em curso, e o seu tratamento deverá considerar o impacto nas quantidades já fabricadas, transferidas, montadas ou expedidas.

No âmbito de **ENG-03**, e conforme decisão aprovada **D03**, o MVP v0.1.0 suporta um formato Excel/LM validado (além da edição manual); os importadores SolidWorks e WoodTools mantêm-se confirmados no âmbito completo do produto (V1), sendo entregues no roadmap posterior mediante recolha de amostras reais.

### 6.3 Preparação da produção

| ID | Requisito | Estado |
|---|---|---|
| PROD-01 | Libertação por projeto, zona ou artigo | C |
| PROD-02 | Disponibilidade imediata para fabrico após libertação técnica | C |
| PROD-03 | Iniciar projetos parcialmente | C |
| PROD-04 | Exportar Excel para o software de otimização da seccionadora | C |
| PROD-05 | Sugestão automática e edição manual dos percursos | C |
| PROD-06 | Separar percurso técnico do percurso operacional | C |
| PROD-07 | Lotes, histórico de exportação e controlo das quantidades lançadas | P |
| PROD-08 | Libertação de quantidades parciais de um mesmo artigo e validação prévia | P |
| PROD-09 | Perfis de exportação e correspondência configurável de materiais | P |

Conforme decisão aprovada **D04**, a libertação para fabrico só é considerada confirmada quando as necessidades e operações elegíveis estiverem efetivamente criadas e disponíveis para produção, preservando a ausência de aprovação intermédia obrigatória (PROD-02).

#### Regra RF-CORTE-001 — Melaminas estreitas

Condições confirmadas: melamina, largura inferior a 120 mm e orla de topo. Cortar dois componentes em conjunto, com acréscimo total de 10 mm na largura, para posterior desfiamento.

`L_corte = 2 × L_peça + 10 mm`

Arredondamento por excesso para quantidades ímpares: `Q_tiras = ceil(Q_peças / 2)`. Este comportamento foi registado como confirmado na discussão; validar com exemplos reais antes da implementação. As exceções são analisadas individualmente. Propõe-se preservar as dimensões técnicas originais, permitir a exclusão/ajuste manual da regra e registar a justificação. Confirmar se a largura de referência é a final ou a dimensão de corte anterior à transformação e quais os campos que identificam a orla de topo.

A regra substitui a anterior lógica de 100 mm e 26 mm da aplicação Lacoste.

#### Exportação de corte

O HTML existente gera uma folha `Lista de corte` com 12 colunas na seguinte ordem:

| A | B | C | D | E | F | G | H | I | J | K | L |
|---|---|---|---|---|---|---|---|---|---|---|---|
| REFERENCIA | MATERIAL | acabamento | esp | larg | comp | LOJA | OBSERVAÇÕES | DESCRIÇÃO | Prox. Operação | Quantidade | ARTIGO |

Preservar provisoriamente este formato. O código existente multiplica quantidades, exclui ferragens, converte códigos de matéria-prima e apresenta dimensões finais na próxima operação quando diferentes das de corte. Estas regras devem ser validadas com a fábrica. A compatibilidade com o otimizador ainda não foi ensaiada. Exportar não significa cortar nem expedir.

### 6.4 Fabrico e estrutura fabril

- **Confirmado:** Polo 1 especializado em metais; Polo 2 em madeiras. Montagem final normalmente no Polo 2, mas possível em ambos, inclusive para artigos de um só tipo de material.
- **Confirmado:** polos, setores, máquinas e operações configuráveis; transferências bidirecionais; possibilidade de alterar a distribuição operacional sem criar revisão técnica quando os requisitos do produto não mudam.
- **Confirmado:** identificar automaticamente necessidades de transferência e controlar localização/receção.
- **Proposto:** matriz de operações rápida e editor detalhado da sequência, repetições e dependências.
- **Proposto:** picagens manuais, por quantidade e em grupo; registar operador, hora, operação, polo, revisão, quantidades OK/NOK e máquina quando aplicável.
- **Proposto:** controlar disponibilidade por operação e por subconjunto, incluindo componentes consumidos, evitando dupla contabilização.

### 6.5 Terminais e identificação

A aplicação web deverá funcionar nos terminais Ubuntu com ecrã tátil existentes e ser responsiva em telemóveis. As etiquetas atuais da seccionadora **não possuem código de barras**. Pretende-se suportar posteriormente códigos de barras/QR e leitura pela câmara, através de etiquetas ou fichas de acompanhamento próprias.

Propõe-se um modo simplificado de terminal, configuração por posto, autenticação individual, gestão de sessão em equipamentos partilhados e eventual modo kiosk/PWA. A leitura pela câmara dependerá de HTTPS, permissões e compatibilidade real do navegador. As peças resultantes do desfiamento exigem uma estratégia de identificação própria.

### 6.6 Ocorrências, tarefas e refabrico

| ID | Requisito | Estado |
|---|---|---|
| OCC-01 | Registar problemas e não conformidades de produção, transporte e instalação | C |
| OCC-02 | Recuperação, refabrico e aceitação autorizada | C |
| OCC-03 | Atribuir tarefas a utilizadores e encaminhar problemas técnicos | C |
| OCC-04 | Operador pode bloquear apenas o componente afetado; restantes trabalhos continuam | C |
| OCC-05 | Desbloqueio reservado a utilizador autorizado | C |
| OCC-06 | Várias tarefas por ocorrência, comentários, anexos, fotografias e notificações | P |
| OCC-07 | Identificar dependências afetadas e rastrear revisões/correções | P |
| OCC-08 | Gerar necessidades de refabrico sem apagar o histórico original | P |

As ocorrências incluem erros CNC, desenho, construção, BOM, LM, material, acabamento, danos e componentes em falta. Uma ocorrência não implica necessariamente rejeição ou bloqueio. Uma tarefa corresponde a uma ação de resolução. As operações dependentes aguardam disponibilidade; trabalhos independentes continuam. O sistema deve evitar refabricar mais peças do que as necessárias.

### 6.7 Logística interna

Transferências de componentes e subconjuntos em ambos os sentidos entre polos. Receção integral ou individual por componente e quantidade confirmada; receções parciais suportadas.

Propõe-se: seleção de quantidades, consolidação de vários projetos, documento interno, estados de preparação/trânsito/receção, diferenças de receção ligadas a ocorrências, QR Code e impressão no destino. Só o material efetivamente recebido e conforme fica disponível para a operação seguinte. Validar o mecanismo de impressão existente antes de automatizar.

### 6.8 Montagem e modalidades de fornecimento

Quatro modalidades confirmadas, definidas por artigo no projeto:

1. Completamente montado.
2. Parcialmente montado em subconjuntos.
3. Desmontado para montagem no destino.
4. Componente individual ou peça de substituição.

Propõe-se adaptar o percurso às operações necessárias e calcular a disponibilidade de montagem com base nos componentes efetivamente disponíveis no polo selecionado. Uma modalidade sem montagem final na fábrica não deve ficar bloqueada por essa operação dispensada.

### 6.9 Embalagem, volumes e expedição

Gestão individual de volumes confirmada. Propõe-se suportar múltiplos volumes por artigo, múltiplos artigos/componentes por volume, agrupamento em paletes, identificação única, conteúdo, quantidades, dimensões, peso, localização, etiquetas QR, packing lists PDF/Excel e controlo do carregamento.

O fabrico concluído não implica expedição. O estado expedido depende da confirmação da saída física e deve suportar quantidades parciais. O desenho detalhado dos volumes e a eventual documentação oficial de transporte devem ser validados com logística; a aplicação não assume a emissão de documentos fiscais.

### 6.10 Instalação e conclusão

Projetos podem terminar após expedição ou incluir montagem no cliente. Registar componentes em falta, danos de transporte e outros problemas no módulo de ocorrências, atribuindo tarefas e refabrico quando necessário.

Propõe-se configurar a instalação por projeto/zona, interface móvel, quantidades instaladas e validação de encerramento por responsável autorizado. Critérios: requisitos técnicos, fabrico, transferências, volumes, expedição, instalação quando aplicável e resolução de pendências impeditivas.

### 6.11 Áreas transversais — propostas

| Módulo | Requisitos |
|---|---|
| Dashboard | Visão por perfil, projetos ativos, prazos, bloqueios, ocorrências e alertas com acesso ao detalhe |
| Indicadores | Progresso independente por fase; sem percentagem global arbitrária |
| Planeamento | Marcos, prioridades, timeline/Gantt simples; sem otimização automática de capacidade |
| Notificações | Internas, por evento e destinatário relevante |
| Pesquisa | Referências, descrições, projetos, documentos, ocorrências, tarefas e logística, respeitando permissões |
| Administração | Utilizadores, perfis, estrutura fabril, terminais, materiais, regras, formatos, classificações e documentos |
| Auditoria | Autor, data, alteração e motivo quando aplicável; correções sem eliminação do histórico operacional |

Os indicadores de capacidade percentual só deverão ser disponibilizados quando existirem dados fiáveis de capacidade. A contagem de operações não equivale necessariamente ao esforço de fabrico; fórmulas e denominadores ficam para a especificação funcional.

## 7. Requisitos não funcionais propostos

| ID | Requisito |
|---|---|
| RNF-01 | Aplicação web responsiva; navegadores dos terminais Ubuntu e dispositivos móveis a validar |
| RNF-02 | Identidade visual próxima do HTML original: verde escuro #0e2b22, destaque #0e5a43, fundo #eef1ee, família IBM Plex; modos claro/escuro |
| RNF-03 | Controlos táteis adequados, interface compacta no desktop e navegação simples na fábrica |
| RNF-04 | Autenticação segura, palavras-passe protegidas por hashing apropriado, HTTPS e autorização no servidor |
| RNF-05 | Integridade transacional e proteção contra picagens, expedições e receções duplicadas |
| RNF-06 | Histórico auditável e gestão de revisões técnicas |
| RNF-07 | Backups, restauro testado, monitorização e controlo de erros |
| RNF-08 | Repositório privado, infraestrutura e segredos exclusivos da FAMO; sem reutilização de dados privados noutros projetos |
| RNF-09 | Documentação versionada, testes automatizados e implementação incremental |
| RNF-10 | Metas de desempenho, disponibilidade, retenção e recuperação a definir após levantamento da infraestrutura |

## 8. Prioridades e roadmap preliminar

A V1 é o objetivo funcional do ciclo completo, não uma única entrega. Conforme decisão aprovada **D09**, o primeiro lançamento corresponde ao **MVP v0.1.0** (focado nas entregas essenciais das etapas 01 a 04, com um formato Excel/LM validado segundo **D03**), sem aguardar pela implementação completa das etapas 05 a 07 (logística interna, expedição e instalação), que permanecem no âmbito da V1 em incrementos posteriores. A ordem abaixo continua sujeita à validação das dependências e recursos pendentes.

| Etapa | Entrega |
|---|---|
| 01 — Fundação | Autenticação, permissões, base de dados, identidade visual e auditoria base |
| 02 — Engenharia | Projetos, biblioteca, BOM multinível, revisões, documentos e importações |
| 03 — Preparação | Libertações, percursos, regras e exportação de corte validada |
| 04 — Fabrico | Terminais táteis, picagens, ocorrências, tarefas, bloqueios e refabrico |
| 05 — Logística | Transferências, receções parciais e disponibilidade de montagem |
| 06 — Expedição | Modalidades de fornecimento, volumes, packing lists e expedição |
| 07 — Instalação | Acompanhamento móvel e encerramento |
| 08 — Piloto | Migração, validação real, formação e correções |

Dashboard, pesquisa, notificações e auditoria evoluem com os módulos. A prioridade inicial é obter um fluxo vertical utilizável: projeto → artigo/BOM → libertação → lista de corte → picagem. Fichas e códigos podem ser introduzidos sem impedir a picagem manual. Lacoste é o piloto proposto, ainda sujeito a aprovação formal.

### Backlog

Integração NAV/Business Central; APS e capacidade avançada; funcionamento offline; custos industriais; QMS avançado, 8D/CAPA e estatísticas; integração Teams/email; integração direta com etiquetagem/otimizador; automatização de impressão após validação. A ordem das importações SolidWorks e WoodTools deve ser acordada sem retirar estes requisitos do âmbito pretendido.

## 9. Critérios de sucesso e aceitação de alto nível

- Criar projeto multinível e reutilizar artigos sem misturar a árvore de localização com a BOM.
- Libertar uma parte e iniciar fabrico sem libertar o restante projeto.
- Validar exportação Excel num software de otimização real, incluindo melaminas estreitas e exceções.
- Registar picagens em terminal Ubuntu e telemóvel sem duplicação de quantidades.
- Bloquear um componente, manter restantes trabalhos disponíveis e criar tarefa técnica ou refabrico rastreável.
- Transferir material nos dois sentidos e confirmar receção total ou parcial.
- Gerir as quatro modalidades de fornecimento e identificar volumes sem dupla contagem.
- Confirmar expedição separadamente do fabrico e acompanhar instalação quando aplicável.
- Consultar histórico, responsabilidades e bloqueios respeitando permissões.
- Executar backup e restauro e demonstrar separação de ambientes e dados.

Metas quantitativas (redução de tempo, erros, retrabalho e esforço administrativo) deverão ser medidas no piloto, a partir de uma linha de base acordada com a FAMO. Não existem ainda valores medidos para estabelecer metas realistas.

## 10. Dependências, riscos e validações pendentes

| Tema | Ação necessária |
|---|---|
| Infraestrutura | Confirmar alojamento, rede interna, acessos, segurança, backups e autorização de TI |
| Importações | Obter exemplos reais de LM, SolidWorks e WoodTools; validar unidades, hierarquia e revisões |
| Seccionadora | Confirmar formato, códigos de materiais, regras de transformação e teste de importação real |
| Melaminas | Validar referência da largura, deteção de orla de topo, exceções e quantidade ímpar |
| Polos | Levantar setores, máquinas, percursos, dependências e responsáveis reais |
| Terminais | Verificar browsers, resolução, sessões, rede e possibilidade de kiosk |
| Identificação | Definir fichas/etiquetas, granularidade do código e tratamento após desfiamento |
| Impressão | Verificar o mecanismo existente e requisitos dos dois polos |
| Logística | Validar documentos, receção de diferenças, embalagem e expedição |
| Migração | Validar dados Lacoste, ficheiros associados, versões e integridade antes de importar |
| Âmbito | Confirmar propostas transversais e prioridades da V1; evitar crescimento descontrolado |

As decisões técnicas base **D01** (React, TypeScript, Vite, FastAPI e PostgreSQL) e **D02** (arquitetura em monólito modular com Docker Compose) encontram-se formalmente aprovadas (`docs/DECISIONS.md`). As escolhas e autorizações de infraestrutura, alojamento, rede, TLS, backups, repositório corporativo e CI/CD da FAMO permanecem por validar. Não utilizar informação confidencial da FAMO em projetos pessoais.

## 11. Rastreabilidade das decisões

O registo abaixo consolida os grupos DEC discutidos. O registo central de decisões formalmente aprovadas encontra-se em `docs/DECISIONS.md` (atualmente D01–D10). Os restantes itens propostos não são automaticamente aprovados por constarem no PRD.

| Decisões | Tema | Síntese do estado |
|---|---|---|
| DEC-001–006 | Aplicação genérica, referência visual/técnica e expedição distinta | Confirmadas, exceto piloto Lacoste proposto (003) |
| DEC-007–019 | Estrutura, início no GT, fases e zonas livres | Estrutura e início confirmados; âmbito MVP e detalhes de paralelismo/criação por validar |
| DEC-020–031 | Biblioteca híbrida e BOM multinível | Confirmadas biblioteca e BOM; variantes, classificações e relações detalhadas propostas |
| DEC-032–044 | Importações, libertação e validação | Fontes e três modalidades confirmadas; NAV backlog; validação e histórico propostos |
| DEC-045–052 | Fabrico imediato e Excel de corte | 045–048 confirmadas; 049–052 propostas |
| DEC-053–060 | Melaminas estreitas | 053–056 confirmadas; 057–059 propostas; 060 registada como confirmada, validar no piloto |
| DEC-061–072 | Polos, transferências e percursos | Confirmadas |
| DEC-073–085 | Terminais e autenticação | 073 corrigida: sem código de barras; 074–078 e 082 confirmadas; restantes propostas |
| DEC-086–099 | Ocorrências, tarefas e bloqueios | 086–089, 094, 096–098 confirmadas; restantes propostas |
| DEC-100–105 | Receções e documentos | 100–102 confirmadas; 103–105 propostas |
| DEC-106–112 | Modalidades de fornecimento | 106–110 confirmadas; 111–112 propostas |
| DEC-113–121 | Volumes | 113 confirmada; 114–121 propostas |
| DEC-122–129 | Instalação e conclusão | 122–125 confirmadas; 126–129 propostas |
| DEC-130–140 | Áreas transversais e desenvolvimento | Propostas, a validar formalmente |

## 12. Documentação subsequente

- `docs/PRD.md` — presente documento: visão, âmbito e requisitos de produto.
- `docs/DECISIONS.md` — registo central das decisões formalmente aprovadas (D01–D10) e diagnósticos prévios.
- `docs/FUNCTIONAL_SPEC.md` — regras detalhadas, estados, permissões, casos de uso e testes de aceitação.
- `docs/DATA_MODEL.md` — entidades, relações, invariantes e versionamento.
- `docs/TECHNICAL_ARCHITECTURE.md` — tecnologias, infraestrutura, segurança e deployment.
- `docs/ROADMAP.md` — entregas, dependências, tarefas e critérios de conclusão.

## 13. Revisões do documento

| Versão | Data | Alteração |
|---|---|---|
| 0.1.0 | 2026-12-04 | Consolidação inicial do levantamento funcional; pendente de validação |
| 0.1.1 | 2026-12-05 | Consolidação das decisões aprovadas D01–D04, D07 e D09 (`docs/DECISIONS.md`), distinção explícita entre MVP v0.1.0 e âmbito completo V1, e referência ao registo central de decisões |

**Fim do documento.**
