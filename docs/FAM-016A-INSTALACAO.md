# FAM-016A — Instalação privada de ensaio

Projeto Compose `famo-016a-test` em `/opt/famo-016a-test`. A instância Lacoste em `projects.famo.live` mantém o seu endereço. A única porta publicada pelo projeto de ensaio é `127.0.0.1:18160`.

## Operação do ambiente

- Extrair um arquivo do commit a instalar em `releases/<SHA>` com as permissões do arquivo (`tar --same-permissions`). Definir `FAMO_TEST_RELEASE` com esse SHA para identificar as imagens.
- Usar um ficheiro privado `/opt/famo-016a-test/private.env` com permissões 0600 para as três credenciais PostgreSQL independentes e `FAMO_TEST_TLS_DIR`. Criar nesse diretório TLS um certificado local com SAN `IP:127.0.0.1`, e guardar a chave com permissões 0600.
- A partir do diretório do código, executar `docker compose --env-file /opt/famo-016a-test/private.env -f compose.test-vps.yaml up -d --build --wait`. Confirmar a migração de execução única e os três serviços saudáveis com `ps -a`.
- Na primeira execução, com o mesmo prefixo Compose, usar `exec backend python -m app.cli seed-test-catalogue`. Criar a conta individual por `exec backend python -m app.cli create-user --superadmin`. O terminal solicita a palavra-passe sem eco. O perfil de consulta é o predefinido sem a opção de superadmin.
- Os volumes `famo-016a-test_pgdata` e `famo-016a-test_drawings` persistem entre recriações. Para uma cópia consistente, usar um `pg_dump` da base de ensaio e uma cópia do volume de desenhos, guardados fora do repositório.

## Acesso

```powershell
ssh -N -o ExitOnForwardFailure=yes -o StrictHostKeyChecking=yes -L 127.0.0.1:18160:127.0.0.1:18160 mymachines-vps
```

Abrir `https://127.0.0.1:18160/` com um perfil de ensaio que confie no certificado público obtido por SSH de `/opt/famo-016a-test/tls/test.crt`. A origem é fixa porque o backend valida a origem do pedido e emite cookies `Secure`, `SameSite=Strict` e, para a sessão, `HttpOnly`. Renovar o certificado de ensaio antes de expirar.
