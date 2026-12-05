# Política de Segurança — FAMO — Gestão de Projetos

## 1. Classificação e âmbito

Este projeto é uma aplicação interna e confidencial da **FAMO**. O código-fonte, documentação, esquemas de dados, ficheiros de configuração e artefactos de build não devem ser publicados em repositórios públicos nem partilhados fora do perímetro autorizado pela empresa.

## 2. Gestão de segredos e credenciais

- **Proibição de segredos no Git:** Nunca versionar ficheiros `.env` reais, palavras-passe, tokens de API/OAuth/PAT, chaves SSH privadas, certificados TLS privados ou strings de ligação com credenciais reais.
- **Placeholders:** Apenas [`.env.example`](.env.example), contendo valores fictícios, pode ser versionado.
- **Segredos por ambiente:** Credenciais de `development`, `ci`, `staging` e `production` devem ser completamente independentes e geridas em cofre corporativo autorizado para ambientes não locais.
- **Exposição acidental:** Em caso de suspeita de exposição de um segredo, revogar e rodar imediatamente a credencial afetada antes de qualquer remediação de histórico, reportando o incidente à TI da FAMO.

## 3. Proteção de dados industriais da FAMO

- **Dados sintéticos em desenvolvimento:** Todo o desenvolvimento local, testes automatizados e pipelines de CI devem utilizar exclusivamente dados sintéticos e fixtures fictícias.
- **Proibição de dados reais no repositório:** Não adicionar desenhos técnicos, listas de materiais reais, programas CNC, ficheiros CAD, exportações de fábrica, backups ou dados pessoais reais ao repositório Git.
- **Transferência externa proibida:** Nenhum dado real da FAMO deve ser enviado para serviços externos, contas pessoais ou servidores de terceiros sem aprovação formal da TI e do responsável pela informação.

## 4. Isolamento de infraestrutura e projetos

- A infraestrutura, repositório, contas, segredos e backups da FAMO são estritamente independentes de quaisquer projetos pessoais ou externos (incluindo projetos MyMachines).
- Não reutilizar credenciais, tokens, imagens, configurações ou servidores de outros projetos.
- Não executar deployments, alterações de rede/firewall, modificações de serviços Docker existentes ou operações destrutivas sem autorização explícita.

## 5. Reporte de vulnerabilidades e incidentes

- **Não abrir issues públicas** para reportar vulnerabilidades ou incidentes de segurança.
- Comunicar imediatamente qualquer vulnerabilidade, exposição de credenciais ou acesso indevido ao **Product Owner** e ao **responsável de TI da FAMO**, através dos canais internos autorizados, incluindo descrição do problema, impacto potencial e passos de reprodução sem incluir segredos em claro.
