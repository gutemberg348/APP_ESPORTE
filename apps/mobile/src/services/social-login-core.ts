export type SocialProvider = 'google' | 'apple';
export const socialRedirect = 'nacional://auth/social';
export function readSocialCallback(value: string, expectedAttempt: string, webOrigin?: string) {
  const url = new URL(value);
  const params = webOrigin ? new URLSearchParams(url.hash.slice(1)) : url.searchParams;
  const validRoute = webOrigin
    ? url.origin === webOrigin && url.pathname === '/' && params.get('social') === '1'
    : `${url.protocol}//${url.host}${url.pathname}` === socialRedirect;
  if (!validRoute || !expectedAttempt || params.get('attempt') !== expectedAttempt) throw new Error('O retorno do login não corresponde a esta tentativa. Tente novamente.');
  if (params.get('error') === 'canceled') return null;
  if (params.has('error')) throw new Error('Não foi possível confirmar o login com o provedor. Tente novamente ou entre com e-mail.');
  const ticket = params.get('ticket');
  if (!ticket || !/^[A-Za-z0-9_-]{43}$/.test(ticket)) throw new Error('O login retornou uma confirmação inválida. Tente novamente.');
  return ticket;
}
