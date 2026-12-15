import { createHash, createPublicKey, timingSafeEqual, verify } from 'node:crypto';
import { z } from 'zod';
import { AppError } from '../../lib/errors.js';

const hosts = {
  sandbox: { api: 'https://sandbox.api.pagseguro.com', connect: 'https://connect.sandbox.pagbank.com.br' },
  production: { api: 'https://api.pagseguro.com', connect: 'https://connect.pagbank.com.br' },
};
export const pagBankScopes = ['payments.read', 'payments.create', 'payments.refund'];
const tokenFields = z.object({
  access_token: z.string().min(1).max(4096), refresh_token: z.string().min(1).max(4096),
  expires_in: z.coerce.number().int().positive(), account_id: z.string().min(1).max(100).optional(),
  scope: z.string().optional(),
});
const orderId = /^ORDE_[\da-f-]{36}$/i;
const chargeId = /^CHAR_[\da-f-]{36}$/i;
const pixText = value => typeof value === 'string' && value.startsWith('000201') && value.length <= 4096;
const mismatch = () => new AppError(409, 'PAGBANK_PAYMENT_MISMATCH', 'O pagamento no PagBank diverge da cobrança registrada.');

export function createPagBankClient(environment, { fetcher = fetch, timeoutMs = 10000 } = {}) {
  const { api, connect } = hosts[environment];
  async function call(path, { accessToken, app, method = 'GET', body, key, allowMissing = false }) {
    let response;
    try {
      response = await fetcher(api + path, { method, redirect: 'error', signal: AbortSignal.timeout(timeoutMs),
        headers: { Accept: 'application/json', Authorization: `Bearer ${accessToken}`,
          ...(app && { X_CLIENT_ID: app.clientId, X_CLIENT_SECRET: app.clientSecret }),
          ...(key && { 'x-idempotency-key': key }), ...(body && { 'Content-Type': 'application/json' }) },
        ...(body && { body: JSON.stringify(body) }),
      });
    } catch { throw new AppError(502, 'PAGBANK_UNREACHABLE', 'Não foi possível consultar o PagBank.'); }
    if (response.status === 404 && allowMissing) return null;
    if (response.status === 401 || response.status === 403) throw new AppError(409, 'PAGBANK_ACCESS_DENIED', 'O PagBank recusou o acesso. Confira as credenciais e a liberação do ambiente.');
    if (!response.ok) throw new AppError(502, 'PAGBANK_REQUEST_REJECTED', 'O PagBank não confirmou a operação. Confira a conciliação.');
    try { return await response.json(); }
    catch { throw new AppError(502, 'PAGBANK_INVALID_RESPONSE', 'O PagBank retornou uma resposta inválida.'); }
  }
  function authRequest(path, app, body) {
    return call(path, { method: 'POST', accessToken: app.applicationToken, app, body }).then(result => {
      const parsed = tokenFields.safeParse(result);
      if (!parsed.success) throw new AppError(502, 'PAGBANK_INVALID_TOKEN', 'O PagBank não retornou um token válido.');
      return parsed.data;
    });
  }
  return {
    authorizeUrl(clientId, redirectUri, state) {
      const query = new URLSearchParams({ response_type: 'code', client_id: clientId, redirect_uri: redirectUri, scope: pagBankScopes.join(' '), state });
      return `${connect}/oauth2/authorize?${query}`;
    },
    exchange: (app, code, redirectUri) => authRequest('/oauth2/token', app, { grant_type: 'authorization_code', code, redirect_uri: redirectUri }),
    refresh: (app, refreshToken) => authRequest('/oauth2/refresh', app, { grant_type: 'refresh_token', refresh_token: refreshToken }),
    webhookPublicKey: accessToken => call('/public-keys/webhook', { accessToken, allowMissing: true }),
    create(accessToken, intent, customer, description, notificationUrl) {
      return call('/orders', { accessToken, method: 'POST', key: intent.providerReference, body: {
        reference_id: intent.providerReference, customer,
        items: [{ reference_id: intent.providerReference, name: description, quantity: 1, unit_amount: intent.amountCents }],
        charges: [{ reference_id: intent.providerReference, description, amount: { value: intent.amountCents, currency: 'BRL' },
          payment_method: { type: 'PIX', pix: { expiration_date: intent.expiresAt.toISOString() } } }],
        notification_urls: [notificationUrl],
      } });
    },
    order(accessToken, id) {
      if (!orderId.test(id)) throw mismatch();
      return call(`/orders/${id}`, { accessToken });
    },
    orderFromCharge(accessToken, id) {
      if (!chargeId.test(id)) throw mismatch();
      return call(`/orders?charge_id=${id}`, { accessToken });
    },
    refund(accessToken, id, key, amountCents) {
      if (!chargeId.test(id)) throw mismatch();
      return call(`/charges/${id}/cancel`, { accessToken, method: 'POST', key, body: { amount: { value: amountCents } } });
    },
  };
}

export function readPagBankOrder(order, intent) {
  const charge = order?.charges?.[0], detail = charge?.payment_method?.pix;
  const amount = charge?.amount, summary = amount?.summary;
  if (!orderId.test(order?.id ?? '') || (intent.providerResourceId && order.id !== intent.providerResourceId)
    || (order.reference_id != null && order.reference_id !== intent.providerReference) || order.charges?.length !== 1 || !chargeId.test(charge?.id ?? '')
    || charge.reference_id !== intent.providerReference || charge.payment_method?.type !== 'PIX'
    || amount?.currency !== 'BRL' || amount.value !== intent.amountCents || summary?.total !== intent.amountCents
    || !['WAITING', 'IN_ANALYSIS', 'PAID', 'CANCELED', 'DECLINED'].includes(charge.status)) throw mismatch();
  const { paid, refunded } = summary;
  if (![0, intent.amountCents].includes(paid) || !Number.isInteger(refunded) || refunded < intent.refundedCents || refunded > paid
    || (charge.status === 'PAID' && paid !== intent.amountCents) || (paid && !['PAID', 'CANCELED'].includes(charge.status))) throw mismatch();
  const endToEndId = detail?.end_to_end_id;
  const paidAt = charge.paid_at;
  if (paid && (!/^[A-Za-z0-9]{32}$/.test(endToEndId || '') || !Number.isFinite(Date.parse(paidAt))
    || (intent.pixEndToEndId && intent.pixEndToEndId !== endToEndId))) throw mismatch();
  return { orderId: order.id, chargeId: charge.id,
    active: ['WAITING', 'IN_ANALYSIS'].includes(charge.status),
    canDisplayPix: charge.status === 'WAITING',
    pixPayload: charge.status === 'WAITING' && pixText(charge.qr_code?.text) ? charge.qr_code.text : null,
    received: paid ? { endToEndId, horario: paidAt } : null, refunds: { total: refunded, pending: false },
  };
}

export function pagBankWebhookAuthentic(raw, { signature, legacy, key, accessToken }) {
  if (!Buffer.isBuffer(raw)) return false;
  if (signature) {
    try {
      const publicKey = createPublicKey({ key: Buffer.from(key, 'base64'), format: 'der', type: 'spki' });
      return publicKey.asymmetricKeyType === 'ec' && signature.split(',').slice(0, 5).some(value =>
        verify('sha256', raw, publicKey, Buffer.from(value.trim(), 'base64')));
    } catch { return false; }
  }
  if (!accessToken || !/^[a-f\d]{64}$/i.test(legacy || '')) return false;
  const digest = createHash('sha256').update(accessToken + '-').update(raw).digest();
  return timingSafeEqual(digest, Buffer.from(legacy, 'hex'));
}
