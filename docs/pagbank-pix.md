# Pix PagBank

O PagBank recebe os Pix de ingressos, loja, associação e bilheteria na conta cadastrada pelo clube. O financeiro registra as vendas de ingressos como recebidas pelo clube e calcula o acerto conforme a regra do canal. A Moderninha continua com sua configuração de terminal.

## Preparar a VPS

1. Gere uma chave exclusiva para criptografar as credenciais com `openssl rand -hex 32`. Guarde a chave junto ao backup privado do banco. As credenciais cadastradas dependem dessa mesma chave.
2. No `.env` da raiz do projeto, preencha `PAGBANK_DATA_SECRET` com a chave gerada e `PAGBANK_PUBLIC_API_ORIGIN` com `https://api.esportedepatos.com.br`. Use `PAGBANK_ENV=sandbox` na instalação de testes. Os tokens da conta são cadastrados pelo painel.
3. Com o código atualizado na VPS, execute `docker compose up -d --build api web`. A API aplica a migração ao iniciar.
4. Abra **Administração → Configurações → PagBank → Configurar credenciais**. A administração do clube e o master conseguem cadastrar e trocar as credenciais. O master pode consultar o Client Secret pelo botão **Ver Client Secret**. A consulta fica registrada na auditoria.

## Receber na conta do clube

- **Token da conta.** Em **Token do clube**, cole o token de integração da conta PagBank que receberá as vendas. Confira se o token corresponde ao ambiente configurado na VPS. [Como encontrar o token](https://developer.pagbank.com.br/docs/token-de-autenticacao)
- **PagBank Connect.** Cadastre o Client ID, o Client Secret e o token da conta da aplicação. Registre a URL de redirecionamento mostrada no painel, que no domínio oficial é `https://api.esportedepatos.com.br/v1/payments/pagbank/connect/callback`. Clique em **Autorizar no PagBank**, entre com a conta recebedora do clube, conceda as permissões e volte ao painel para atualizar o status. [Autorização Connect](https://developer.pagbank.com.br/docs/connect-authorization)

Cada instalação usa `TENANT_SLUG` para identificar o clube e guarda as configurações de sandbox e produção separadamente. Ao trocar a conta para novas vendas, mantenha válidas as credenciais antigas enquanto ainda houver cobranças daquela conta a conciliar ou estornar.

## Ativar e conferir

1. Cadastre uma chave Pix ativa na conta PagBank. Na instalação de testes, configure `PAYMENT_MODE=pagbank` e recrie a API com `docker compose up -d api`.
2. Teste uma cobrança Pix e confira o QR Code, a emissão após confirmação, a expiração e o estorno em **Pagamentos**. Na bilheteria, o formulário PagBank pede CPF, nome e e-mail do comprador. [Fluxo oficial do QR Code Pix](https://developer.pagbank.com.br/reference/criar-pedido-com-qr-code-pix-v2)
3. O endereço de notificação entra em cada pedido automaticamente. A API valida a assinatura e consulta o próprio pedido no PagBank antes de registrar o recebimento. Para a assinatura ECDSA, a conta precisa da chave pública do tipo `webhook`. [Chaves públicas](https://developer.pagbank.com.br/reference/criar-chave-publica) e [validação da assinatura](https://developer.pagbank.com.br/reference/validacao-de-autenticidade)
4. Conclua a homologação com o PagBank. Para produção, escolha `PAGBANK_ENV=production`, cadastre as credenciais da conta nesse ambiente e selecione `PAYMENT_MODE=pagbank`. [Ambientes PagBank](https://developer.pagbank.com.br/docs/ambientes-disponiveis) e [homologação da conta](https://developer.pagbank.com.br/docs/crie-sua-conta-pagbank)

Quando estiver mudando a operação do Sicredi para o PagBank, guarde a configuração Sicredi na VPS para continuar a conciliação das cobranças antigas. O teste local usa dados isolados e um PagBank simulado. Use credenciais autorizadas para homologar a conexão real.

Se o Pix for usado diretamente na Moderninha, gere o APK atualizado com `npm run local:maquineta`. A tela do terminal também coleta os dados do comprador exigidos pelo PagBank.
