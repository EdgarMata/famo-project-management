# FAMO — Instalação privada

A versão transitória aprovada em FAM-014A e implementada em FAM-014B/C usa um container FastAPI, um volume SQLite e um administrador. O Nginx Proxy Manager termina HTTPS. O volume guarda `app.sqlite3` e `assets/`. O domínio definido é `projects.famo.live`, gerido na Hostinger.

## Instalação

1. Confirme com TI o subdomínio, o DNS, o certificado e a rede Docker do Nginx Proxy Manager. Identifique o IP do container do proxy nessa rede. Pode consultá-lo com `docker network inspect REDE_DO_PROXY`. Se o endereço mudar, atualize a configuração da aplicação.
2. Na raiz do projeto, construa a imagem para a arquitetura do servidor. Confirme se o Docker devolve `linux/amd64` ou `linux/arm64` e use o valor devolvido no build. Gere o hash num terminal interativo. O gerador pede a palavra-passe duas vezes e grava apenas o hash Argon2id.

   ```bash
   platform=$(docker version --format '{{.Server.Os}}/{{.Server.Arch}}')
   docker build --platform "$platform" -f Dockerfile.functional -t famo-functional:local .
   install -d -m 0700 secrets
   docker run --rm -it --network none \
     --user "$(id -u):$(id -g)" -v "$PWD/secrets:/provision" \
     --entrypoint python famo-functional:local \
     -m backend.private_auth /provision/functional-admin.hash
   sudo chgrp 10001 secrets/functional-admin.hash
   chmod 0440 secrets/functional-admin.hash
   ```

3. Crie `.env.functional` localmente com estes valores adaptados. O ficheiro de hash e o ambiente ficam fora do Git e do contexto de build. O hash tem de ser legível pelo UID/GID `10001:10001` dentro do container.

   ```dotenv
   FAMO_PUBLIC_ORIGIN=https://projects.famo.live
   FAMO_PROXY_NETWORK=rede_docker_existente_do_proxy
   FAMO_PROXY_IP=172.20.0.10
   FAMO_ADMIN_USERNAME=administrador
   FAMO_ADMIN_HASH_PATH=/caminho/privado/secrets/functional-admin.hash
   ```

4. No Nginx Proxy Manager, encaminhe o subdomínio por **HTTP interno** para `famo-functional-app:8000`. Preserve o `Host`, encaminhe `X-Forwarded-Proto: https` para pedidos HTTPS, configure certificado válido e redirecionamento HTTP → HTTPS. Defina `client_max_body_size 20m;` no proxy host. O Compose mantém a porta interna e o backend aceita pedidos da aplicação apenas do IP do proxy.

   ```bash
   docker compose --env-file .env.functional -f compose.functional.yaml config -q
   docker compose --env-file .env.functional -f compose.functional.yaml up -d --wait
   ```

5. Confirme o estado saudável e o login por HTTPS. O healthcheck interno responde `204` sem corpo. Valide o acesso aos anexos, o ZIP de cópia e os fluxos PDF/Excel com dados sintéticos antes de carregar dados autorizados.

As sessões expiram após oito horas. Cinco falhas de login no mesmo intervalo bloqueiam a conta até ao fim da janela de 15 minutos. Para rodar a palavra-passe, gere um novo ficheiro de hash, aplique as mesmas permissões, substitua o caminho na configuração e recrie só o container da aplicação. A alteração revoga as sessões anteriores.

## Cópia e restauro

Faça a cópia com a aplicação parada para que SQLite e anexos correspondam ao mesmo instante. Guarde o arquivo e a sua soma SHA-256 num destino cifrado, aprovado por TI e independente do VPS.

```bash
(
  set -e
  umask 077
  compose=(docker compose --env-file .env.functional -f compose.functional.yaml)
  backup="backups/famo-functional-$(date -u +%Y%m%dT%H%M%SZ).tgz"
  mkdir -p backups
  "${compose[@]}" stop app
  trap '"${compose[@]}" start app' EXIT
  docker run --rm --network none \
    --mount type=volume,source=famo-functional_data,target=/var/lib/famo,readonly \
    --entrypoint tar famo-functional:local -C /var/lib/famo -czf - . > "$backup.part"
  tar -tzf "$backup.part" > /dev/null
  mv -- "$backup.part" "$backup"
  sha256sum "$backup" > "$backup.sha256"
)
```

Para ensaiar o restauro, verifique a soma SHA-256 e extraia a cópia num volume novo. Preserve UID/GID `10001:10001`, confirme `PRAGMA integrity_check` e compare os hashes de anexos com a origem. Elimine as sessões restauradas ou rode o hash antes de abrir o ambiente recuperado. A passagem do volume restaurado a produção requer validação de TI.

## Validação

`python -m pip install -r requirements-test.txt` instala as dependências da suite funcional. Execute `python -m unittest discover -s tests -p 'test_*.py' -v`. A workflow `functional-ci.yml` inclui os testes Python e JavaScript, auditoria Python e ensaios da imagem em runners `amd64` e `arm64`, com proxy HTTPS descartável, recriação do container e restauro isolado. Os testes usam apenas dados sintéticos e o domínio reservado `famo.example.test`.
