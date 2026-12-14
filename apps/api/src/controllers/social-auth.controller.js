import { env } from '../config/env.js';
import { authService } from '../services/auth.service.js';
import { createSocialAuth, socialExchangeSchema, socialHash } from '../services/social-auth-core.js';
import { socialAuthModel } from '../models/social-auth.model.js';
import { appleSignIn } from '../services/apple-sign-in.service.js';
import { AppError } from '../lib/errors.js';
const webOrigin = env.SOCIAL_WEB_ORIGIN ? new URL(env.SOCIAL_WEB_ORIGIN).origin : '';
const fromSocialSite = req => Boolean(webOrigin && req.headers.origin === webOrigin);
const service = createSocialAuth({ store: socialAuthModel, settings: {
  publicApiUrl: env.SOCIAL_PUBLIC_API_URL,
  webOrigin,
  google: { clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET },
  apple: appleSignIn,
} });
export const socialAuthController = {
  providers: async ({ req, url }) => ({ data: url.searchParams.get('web') === '1' && !fromSocialSite(req) ? { google: false, apple: false } : service.providers() }),
  start: async ({ req, body }) => {
    if (body?.web === true && !fromSocialSite(req)) throw new AppError(403, 'SOCIAL_WEB_ORIGIN_DENIED', 'O login social não está habilitado neste endereço. Entre com e-mail.');
    return { data: await service.start(body) };
  },
  callback: async ({ req, url, body }) => ({ status: 303, headers: { Location: await service.callback(req.params.provider, body || Object.fromEntries(url.searchParams)) }, body: '' }),
  exchange: async ({ body }) => {
    const input = socialExchangeSchema.parse(body);
    return { data: await authService.socialLogin({ ticketHash: socialHash(input.ticket), challenge: socialHash(input.verifier), referralCode: input.referralCode }) };
  },
};
