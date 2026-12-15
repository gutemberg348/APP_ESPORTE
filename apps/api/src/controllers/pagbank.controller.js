import { z } from 'zod';
import { pagBankAccounts, pagBankPix } from '../services/pix.service.js';
import { env } from '../config/env.js';

const secret = z.string().trim().regex(/^[\x21-\x7e]{8,4096}$/);
const settings = z.object({ version: z.number().int().nonnegative(), clientId: z.union([z.uuid(), z.literal('')]).optional(),
  clientSecret: secret.optional(), applicationToken: secret.optional(), sellerToken: secret.optional(),
}).strict();
const callbackArgs = z.object({ state: z.string().regex(/^[a-f0-9]{64}$/), code: z.string().min(1).max(2048) });
const adminUrl = new URL('/acesso/', env.INVITATION_PUBLIC_URL).href;
const callbackPage = (status, message) => ({ status,
  headers: { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': "default-src 'none'; base-uri 'none'; frame-ancestors 'none'" },
  body: `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Conexão PagBank</title><main><h1>Conexão PagBank</h1><p>${message}</p><a href="${adminUrl}">Voltar à administração</a></main></html>`,
});
export const pagBankController = {
  status: async () => ({ data: await pagBankAccounts.status() }),
  save: async ({ user, body }) => ({ data: await pagBankAccounts.save(user.id, settings.parse(body)) }),
  reveal: async ({ user }) => ({ data: await pagBankAccounts.reveal(user) }),
  start: async ({ user }) => ({ data: await pagBankAccounts.start(user.id) }),
  async callback({ url }) {
    const args = callbackArgs.safeParse(Object.fromEntries(url.searchParams));
    if (!args.success) return callbackPage(400, 'A autorização não foi concluída. Volte ao painel e inicie de novo.');
    try {
      await pagBankAccounts.complete(args.data.state, args.data.code);
      return callbackPage(200, 'Conta conectada. Volte ao painel e atualize o status da integração.');
    } catch {
      return callbackPage(409, 'Confira as credenciais e as permissões no PagBank. Volte ao painel e inicie de novo.');
    }
  },
  webhook: async ({ req }) => ({ data: await pagBankPix.webhook(z.uuid().parse(req.params.id), req.rawBody, {
    signature: req.get('x-payload-signature'), legacy: req.get('x-authenticity-token'),
  }) }),
};
