# Domínios do Sócio Esporte

O site e o painel usam `https://esportedepatos.com.br`. A API usa `https://api.esportedepatos.com.br/v1`. Durante a troca, os domínios anteriores continuam servindo os apps instalados, links já enviados e o webhook Pix registrado no Sicredi.

## 1. VPS e certificado

Depois do commit e push do projeto, entre na VPS e confira os registros DNS e serviços locais.

```bash
cd /var/www/esporte_app/APP_ESPORTE
git pull --ff-only origin main
getent ahostsv4 esportedepatos.com.br api.esportedepatos.com.br
curl -fsS http://127.0.0.1:3333/ready
curl -fsSI http://127.0.0.1:8080/
sudo nginx -T 2>&1 | grep -E 'server_name.*esportedepatos\.com\.br'
```

Os registros A devem apontar para `170.79.179.234`. Se o Nginx já listar um desses nomes, confira o arquivo que o define antes de cadastrar outro bloco. Quando for a primeira instalação, copie o arquivo HTTP e habilite o site.

```bash
sudo test -e /etc/nginx/sites-available/esportedepatos || sudo install -m 644 deploy/nginx/esportedepatos.conf /etc/nginx/sites-available/esportedepatos
sudo test -L /etc/nginx/sites-enabled/esportedepatos || sudo ln -s /etc/nginx/sites-available/esportedepatos /etc/nginx/sites-enabled/esportedepatos
sudo nginx -t && sudo systemctl reload nginx
curl -fsS http://api.esportedepatos.com.br/ready
curl -fsSI http://esportedepatos.com.br/acesso/
```

Use a instalação atual do Certbot. Se o comando ainda estiver ausente numa VPS Ubuntu, instale `certbot` e `python3-certbot-nginx` com o gerenciador de pacotes. Com o HTTP respondendo nos dois nomes, emita um novo certificado com o plugin Nginx.

```bash
sudo certbot --nginx --redirect --cert-name esportedepatos.com.br -d esportedepatos.com.br -d api.esportedepatos.com.br
sudo nginx -t
sudo certbot renew --cert-name esportedepatos.com.br --dry-run
curl -fsS https://api.esportedepatos.com.br/ready
curl -fsSI https://esportedepatos.com.br/acesso/
```

O Certbot passa a administrar o arquivo instalado. Nas próximas publicações, mantenha o arquivo que contém a configuração HTTPS.

## 2. Google, Apple e configuração da VPS

Antes de trocar `SOCIAL_PUBLIC_API_URL`, adicione os callbacks novos às credenciais existentes.

- Google Cloud Console → cliente OAuth Web → **URIs de redirecionamento autorizados**. Adicione `https://api.esportedepatos.com.br/v1/auth/social/google/callback`.
- Apple Developer → **Identifiers → Services IDs → vl.esporte.signin → Sign in with Apple**. Adicione `api.esportedepatos.com.br` em **Domains and Subdomains** e `https://api.esportedepatos.com.br/v1/auth/social/apple/callback` em **Return URLs**.

Na VPS, abra o `.env` existente com `nano .env` e ajuste estas variáveis. Se a lista CORS tiver outras origens em uso, preserve-as e acrescente o domínio novo.

```dotenv
EXPO_PUBLIC_API_URL=https://api.esportedepatos.com.br/v1
SOCIAL_PUBLIC_API_URL=https://api.esportedepatos.com.br
CORS_ORIGINS=https://esportedepatos.com.br,https://esporte.testes-techcode.shop
PASSWORD_RESET_PUBLIC_URL=https://esportedepatos.com.br/reset-password
INVITATION_PUBLIC_URL=https://esportedepatos.com.br/app
```

Mantenha `SICREDI_PIX_WEBHOOK_URL` com o endereço atualmente registrado no banco durante esta etapa. O script de cadastro preserva um webhook diferente já registrado para a mesma chave. A troca desse callback deve ser feita depois de conferir qual cadastro está ativo e validar a entrega no endereço novo.

```bash
sudo docker compose config --quiet &&
sudo docker compose up -d --build api web
sudo docker compose ps
curl -fsS https://api.esportedepatos.com.br/ready
curl -fsS -D - -o /dev/null -H 'Origin: https://esportedepatos.com.br' https://api.esportedepatos.com.br/v1/auth/social/providers | grep -i access-control-allow-origin
curl -fsS https://api-esporte.testes-techcode.shop/ready
```

## 3. Apps e lojas

Os novos builds iOS e Android usam a API nova. Se houver um `.env.android.local` ou `.env.production` com a API antiga, ajuste `EXPO_PUBLIC_API_URL` nesse arquivo antes de gerar o Android local. O comando `npm run local:app -- --plan --aab` mostra o endereço compilado. O identificador `vl.esporte` e as fichas atuais das lojas continuam valendo.

Teste os dois logins sociais em um aparelho após a mudança. Atualize os links de suporte e privacidade das lojas quando o HTTPS novo responder. A política fica em `https://api.esportedepatos.com.br/v1/privacy`.
