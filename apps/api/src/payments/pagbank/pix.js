import { createHash } from 'node:crypto';
import { AppError } from '../../lib/errors.js';
import { createJsonCipher } from '../../lib/json-cipher.js';
import { createPagBankClient, readPagBankOrder, pagBankWebhookAuthentic } from './client.js';

export function createPagBankPix(db, settings, accounts, { api = createPagBankClient(settings.PAGBANK_ENV) } = {}) {
  const keyCache = new Map();
  const cipher = settings.PAGBANK_DATA_SECRET && createJsonCipher(settings.PAGBANK_DATA_SECRET);
  const token = async intent => (await accounts.credentials(intent.pagBankAccountId)).accessToken;
  const url = id => new URL(`/v1/payments/webhooks/pagbank/${id}`, settings.PAGBANK_PUBLIC_API_ORIGIN).href;
  async function publicKey(intent, accessToken, reload = false) {
    const cached = keyCache.get(intent.pagBankAccountId);
    if (!reload && cached?.until > Date.now()) return cached.key;
    const key = (await api.webhookPublicKey(accessToken))?.public_key;
    keyCache.set(intent.pagBankAccountId, { key, until: Date.now() + 10 * 60000 });
    return key;
  }
  return {
    read: async intent => intent.providerResourceId ? readPagBankOrder(await api.order(await token(intent), intent.providerResourceId), intent) : null,
    create: async (intent, description) => readPagBankOrder(await api.create(await token(intent), intent,
      cipher.decrypt(intent.snapshot.customerEncrypted), description, url(intent.id)), intent),
    refund: async (intent, remote) => api.refund(await token(intent), remote.chargeId, intent.refundId, intent.refundAmountCents),
    async webhook(id, raw, { signature, legacy }) {
      if (!cipher) throw new AppError(503, 'PAGBANK_SETUP_REQUIRED', 'O PagBank não está configurado.');
      const intent = await db.gatewayIntent.findFirst({ where: { id, provider: 'pagbank', environment: settings.PAGBANK_ENV, pagBankAccount: { tenantSlug: settings.TENANT_SLUG } } });
      if (!intent) throw new AppError(404, 'PAYMENT_NOT_FOUND', 'Cobrança não localizada.');
      const credentials = await accounts.credentials(intent.pagBankAccountId);
      let verified;
      if (signature) {
        const key = await publicKey(intent, credentials.accessToken);
        verified = pagBankWebhookAuthentic(raw, { signature, key });
        if (!verified) verified = pagBankWebhookAuthentic(raw, { signature, key: await publicKey(intent, credentials.accessToken, true) });
      } else {
        verified = [credentials.accessToken, credentials.previousAccessToken].some(accessToken => pagBankWebhookAuthentic(raw, { legacy, accessToken }));
      }
      if (!verified) throw new AppError(401, 'PAGBANK_WEBHOOK_UNAUTHORIZED', 'Assinatura PagBank inválida.');
      let resource;
      if (intent.creationStartedAt && !intent.providerResourceId) {
        // Recover the provider ID when the create response was lost. Read it under the original account before linking it.
        const event = JSON.parse(raw);
        if (/^ORDE_[\da-f-]{36}$/i.test(event?.id || '')) resource = await api.order(credentials.accessToken, event.id);
        if (/^CHAR_[\da-f-]{36}$/i.test(event?.id || '')) {
          const result = await api.orderFromCharge(credentials.accessToken, event.id);
          resource = Array.isArray(result?.orders) && result.orders.length === 1 ? result.orders[0] : result;
        }
        if (resource) resource = readPagBankOrder(resource, intent).orderId;
      }
      const fingerprint = createHash('sha256').update(id).update(raw).digest('hex');
      await db.$transaction(async tx => {
        const inserted = await tx.gatewayWebhook.createMany({ data: [{ provider: 'pagbank', environment: intent.environment,
          externalId: 'pagbank:' + fingerprint, fingerprint, event: 'PAYMENT_CHANGED', paymentId: intent.providerReference, processedAt: new Date() }], skipDuplicates: true });
        if (resource) {
          const { customerEncrypted, ...snapshot } = intent.snapshot;
          await tx.gatewayIntent.updateMany({ where: { id, providerResourceId: null }, data: { providerResourceId: resource, snapshot } });
        }
        if (inserted.count) await tx.gatewayIntent.update({ where: { id }, data: { nextAttemptAt: new Date(), wakeVersion: { increment: 1 } } });
      });
      return { received: true };
    },
  };
}
