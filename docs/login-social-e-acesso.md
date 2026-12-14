# Login, cadastro e acesso HTTPS

## Corrigir o 404 do Nginx na VPS existente

Em 15/11/2026, o domínio HTTPS da API respondeu HTML 404. O dump enviado confirmou os domínios Esporte no site `default`, usando o certificado `esporte-app`, mas sem `proxy_pass`. O site `escala-cicc.conf` atende outro projeto na porta 3000 e deve ser preservado.

Depois de enviar estas alterações ao servidor, confira o plano:

```bash
cd /var/www/esporte_app/APP_ESPORTE
sudo python3 scripts/configure-esporte-nginx.py
```

A execução acima é somente simulação. Para aplicar:

```bash
sudo python3 scripts/configure-esporte-nginx.py --apply
curl -fsS https://api-esporte.testes-techcode.shop/health
curl -fsS https://api-esporte.testes-techcode.shop/ready
```

O script mantém o certificado existente, cria `/etc/nginx/conf.d/esporte-app.conf` e remove somente os blocos `server` que atendem exclusivamente aos dois domínios Esporte dos arquivos ativos. Outros trechos do `default` continuam presentes. Recusa blocos compartilhados com outro domínio e arquivos de destino desconhecidos; não altera PM2, Docker, portas, firewall ou certificados. API aponta para `127.0.0.1:3333`; painel, para `127.0.0.1:8080`.

Antes de escrever, verifica os containers pelas portas locais e salva os arquivos envolvidos em `/var/backups/esporte-nginx/<data>/`, com `manifest.json`. Depois executa `nginx -t`, recarrega o Nginx e verifica HTTPS, identidade da API, envio JSON sem credenciais e frontend. Em falha, restaura os arquivos anteriores. Não reinstale o template HTTP antigo sobre o HTTPS após executar esse reparo. Não é necessário executar Certbot novamente; o certificado e a renovação existente são preservados.

O script não foi executado remotamente pelo agente. A correção da VPS depende do operador executar os comandos. Se o banco não responder em `/ready`, confira separadamente `sudo docker compose ps` e os logs da API.

## Login Google e Apple no aplicativo e no site

No aplicativo instalado, os botões usam o navegador do aparelho e retornam a `nacional://auth/social`. No site, o provedor retorna à API e a API redireciona para a raiz de `SOCIAL_WEB_ORIGIN`. Ambos usam a sessão do login por e-mail. No iOS, a opção Google aparece quando a alternativa Apple está habilitada. Na raiz do site, o formulário de e-mail atende torcedores e equipe. A API retorna o cargo e a equipe segue para `/acesso/`.

Preencha o `.env` **da raiz na VPS** (o Compose repassa somente à API). Para uma API executada diretamente por Node, use `apps/api/.env`:

```dotenv
SOCIAL_PUBLIC_API_URL=https://api.esportedepatos.com.br
SOCIAL_WEB_ORIGIN=https://esportedepatos.com.br
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
APPLE_SERVICE_ID=
APPLE_SIGN_IN_TEAM_ID=
APPLE_SIGN_IN_KEY_ID=
APPLE_SIGN_IN_PRIVATE_KEY_BASE64=
APPLE_REFRESH_TOKEN_SECRET=
```

Nenhuma credencial privada deve usar prefixo `EXPO_PUBLIC_`, ir para o app ou ser enviada por chat. Os campos estão nos dois `.env.example`. Provedor sem configuração retorna uma mensagem de indisponibilidade, sem simular login. `SOCIAL_PUBLIC_API_URL` é a origem pública HTTPS, sem `/v1`.

### Google

No Google Cloud, configure o consentimento e crie um cliente OAuth do tipo **Aplicativo da Web**, pois quem troca o código é a API. Cadastre exatamente este URI de redirecionamento:

```text
https://api.esportedepatos.com.br/v1/auth/social/google/callback
```

Preencha o Client ID e Client Secret no servidor. Durante o modo de testes do consentimento, inclua os e-mails autorizados como usuários de teste. Esta implementação não usa o SDK nativo Google Sign-In nem exige segredo no APK. Referência: [Google OpenID Connect](https://developers.google.com/identity/openid-connect/openid-connect).

### Apple

Em **Apple Developer → Certificates, Identifiers & Profiles**, use a equipe que publicou o app:

1. Em **Identifiers → App IDs**, abra **Socio Esporte (`vl.esporte`)**, marque **Sign in with Apple** e salve como App ID principal.
2. Crie um **Services ID** com o identificador `vl.esporte.signin`. Abra o identificador, habilite **Sign in with Apple** e configure o App ID principal `vl.esporte`. Inclua `api.esportedepatos.com.br` em **Domains and Subdomains** e o endereço abaixo em **Return URLs**.
3. Em **Keys → +**, crie uma chave com a capacidade **Sign in with Apple** associada ao App ID principal. Anote o **Key ID** e baixe a chave `.p8`. A chave de App Store Connect usada pelo Expo Submit tem outra finalidade. [Configuração para web da Apple](https://developer.apple.com/help/account/capabilities/configure-sign-in-with-apple-for-the-web/)

```text
https://api.esportedepatos.com.br/v1/auth/social/apple/callback
```

No `.env` da VPS, use `APPLE_SERVICE_ID=vl.esporte.signin`, o Team ID da equipe em `APPLE_SIGN_IN_TEAM_ID` e o ID da chave de login em `APPLE_SIGN_IN_KEY_ID`. No PowerShell, copie a chave em base64 para colar em `APPLE_SIGN_IN_PRIVATE_KEY_BASE64`.

```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes('C:\caminho\AuthKey_SEUKEYID.p8')) | Set-Clipboard
```

Gere um segredo separado na VPS com `openssl rand -hex 32` e salve em `APPLE_REFRESH_TOKEN_SECRET`. Guarde-o junto dos outros segredos do servidor. A API usa essa chave para recuperar os tokens Apple criptografados para a revogação. Mantenha o segredo e o Services ID ao atualizar a aplicação.

A API gera os JWTs ES256 da Apple sob demanda. Quem já usa um JWT de cliente pode manter `APPLE_CLIENT_SECRET` com prazo válido no lugar dos três campos de assinatura. A API ainda precisa de `APPLE_REFRESH_TOKEN_SECRET` para habilitar o Apple.

Após atualizar a API, confira `GET /v1/auth/social/providers`. Para o build com os dois botões, confira `{"data":{"google":true,"apple":true}}` e teste no iPhone tanto o login Google quanto o Apple, inclusive com **Ocultar meu e-mail**. O callback recebe o `form_post` e confere a identidade assinada. [Autenticação com Apple](https://developer.apple.com/documentation/signinwithapple/authenticating-users-with-sign-in-with-apple)

### Atualizar a API e gerar o aplicativo

A migration `20261116010000_social_auth` cria as tabelas da autenticação social. A migration `20261208020000_apple_token_revocation` adiciona o armazenamento criptografado dos tokens da Apple e a fila de revogação. O entrypoint da imagem aplica as migrations antes de iniciar a API. Na VPS, após atualizar os arquivos e o `.env`:

```bash
sudo docker compose up -d --build api web
sudo docker compose ps
```

Esse comando pode interromper brevemente a API Esporte enquanto recria seu container; não administra o projeto Escala ou PM2. Nunca use `down -v` para atualizar.

Com Google e Apple habilitados na API, gere o iOS no PowerShell a partir da raiz do projeto:

```powershell
cd apps/mobile
npx.cmd --yes eas-cli@latest build --platform ios --profile production
```

Após a compilação, envie o novo build ao TestFlight com `npx.cmd --yes eas-cli@latest submit --platform ios --profile production --id ID_DO_NOVO_BUILD`. Teste os dois botões no iPhone antes de selecionar esse build para a revisão da App Store.

No computador, as alterações do teclado e navegador de autenticação incluem bibliotecas nativas compatíveis com o SDK 58, portanto exigem **novo APK**:

```powershell
npm install
npm run local:app
```

Instale o novo APK sobre a versão atual, usando a mesma chave guardada em `.secrets/android`. O APK que já estava em `dist/android` antes destas alterações continua sendo a versão anterior até você gerar novamente. O agente não iniciou prebuild nem Gradle nesta tarefa.

## Proteções e limites

- OAuth com código de autorização; Google usa PKCE no provedor. Ambos validam assinatura RS256 via JWKS oficial, issuer, audience, expiração, nonce e e-mail verificado.
- `state` aleatório, vinculado ao provedor, consumido uma vez no banco e com prazo de dez minutos. O refresh token da Apple fica criptografado na API e é usado apenas para revogar o acesso quando a conta é excluída. Falhas transitórias de revogação são tentadas novamente automaticamente. [Revogação de tokens](https://developer.apple.com/documentation/technotes/tn3194-handling-account-deletions-and-revoking-tokens-for-sign-in-with-apple)
- Retorno ao app leva um ticket de uso único com 60 segundos de validade, protegido por uma prova SHA-256 mantida em memória pelo app. Um link interceptado sozinho não autentica.
- Identidade usa o par provedor/subject. Um e-mail já cadastrado **não é vinculado automaticamente**; deve entrar com senha ou recuperação. Vincular Google/Apple a uma conta existente pelo perfil fica para outra etapa.
- Novas contas sociais são somente torcedores `USER`. Contas inativas ou promovidas a funcionário/admin precisam do login por e-mail. Regras de ingressos, compras e associação não mudam.
- O cadastro continua com uma senha e botão de visibilidade; rolagem acompanha o campo focado, inclusive senha, com rótulos e validação por campo. Biblioteca: [KeyboardAwareScrollView](https://kirillzyusko.github.io/react-native-keyboard-controller/docs/api/components/keyboard-aware-scroll-view).

Os testes usam identidades assinadas fictícias e banco descartável, sem contas reais nos provedores. Login real e comportamento do teclado no aparelho precisam ser conferidos no APK novo, com a API corrigida e as credenciais configuradas.


Passo a passo do Google Cloud e diagnóstico sem expor chaves: [testes do app, loja e Google](testes-app-loja-google.md).
