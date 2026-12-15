import { env } from '../config/env.js';

const escapeHtml = value => value.replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char]);

export function privacyPolicy() {
  const contact = escapeHtml(env.PRIVACY_CONTACT_EMAIL);
  const appUrl = escapeHtml(env.INVITATION_PUBLIC_URL);
  const body = `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Política de privacidade | Sócio Esporte</title>
<style>
body{margin:0;background:#faf8f8;color:#221c1c;font:17px/1.65 system-ui,sans-serif}
main{max-width:720px;margin:auto;padding:48px 24px 72px}
h1,h2{line-height:1.2} h1{font-size:clamp(2rem,6vw,3rem)} h2{margin-top:2rem;font-size:1.35rem}
a{color:#9b1626} a:focus-visible{outline:2px solid currentColor} .brand{color:#9b1626;font-weight:700}
</style>
</head>
<body><main>
<p class="brand">Sócio Esporte</p>
<h1>Política de privacidade</h1>
<p>O Sócio Esporte é publicado pela TOP NET LTDA para torcedores do Esporte Clube de Patos. Esta política se aplica ao aplicativo e à área web do torcedor.</p>
<h2>Dados que usamos</h2>
<p>Usamos nome, e-mail e credenciais protegidas para criar a conta, identificar o titular e manter a sessão. Quando há login social, usamos os dados de identidade autorizados no provedor. Cidade, contato e interesse pela escolinha ajudam no atendimento quando você informa esses dados. Preferências, pontos, palpites e convites servem para oferecer as funções da conta, incluindo o ranking quando você escolhe participar.</p>
<p>Nas compras, usamos o CPF do titular para identificação e conferência dos ingressos. Registramos dados do pedido, valor, referência e situação do pagamento. Na loja, usamos destinatário, telefone, CEP e endereço quando necessários para retirada, cotação ou entrega. Guardamos registros técnicos de acesso e operação para segurança e conciliação.</p>
<p>A câmera é usada quando você abre um leitor de código. Você pode gerenciar a permissão nas configurações do aparelho.</p>
<h2>Quem recebe os dados</h2>
<p>O clube e seus operadores autorizados recebem as informações necessárias para a operação de ingressos, portaria, associação e loja. O Sicredi ou o PagBank processa o Pix, conforme a integração ativa. Quando o PagBank processa o pagamento, recebe o nome, o e-mail e o CPF do comprador para identificar a cobrança. O serviço de frete e a transportadora recebem as informações necessárias à cotação e à entrega. Serviços de hospedagem, e-mail e login recebem os dados necessários a cada função. Exigimos que os prestadores protejam os dados de forma compatível com esta política.</p>
<h2 id="exclusao">Como excluir sua conta</h2>
<p>No aplicativo ou na <a href="${appUrl}">área web do torcedor</a>, entre na sua conta e abra <strong>Perfil → Segurança → Excluir minha conta</strong>. Por segurança, o app pode pedir que você entre novamente antes de confirmar.</p>
<p>A exclusão encerra as sessões, libera o e-mail para um novo cadastro e remove dados do perfil, documentos de compra, vínculos de login, preferências e atividades da conta. Você perde o acesso aos ingressos, à carteirinha, aos pedidos e aos pontos vinculados. Compras pagas seguem os procedimentos de entrega, atendimento e devolução aplicáveis à compra.</p>
<h2>Retenção e seus direitos</h2>
<p>Mantemos referências de pagamentos e pedidos, registros de segurança e o identificador interno desvinculado do login para preservar o histórico de operações, cumprir obrigações aplicáveis e resolver disputas. Os dados de entrega de pedidos ainda em andamento são mantidos para concluir a operação. Depois da entrega ou do estorno integral, são removidos do pedido.</p>
<p>Você pode ajustar suas preferências no perfil, retirar permissões do aparelho e pedir acesso, correção ou informações sobre seus dados pelo e-mail <a href="mailto:${contact}">${contact}</a>.</p>
</main></body></html>`;
  return {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'public, max-age=300',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
    },
    body,
  };
}
