import { db } from '../config/database.js';
import { env } from '../config/env.js';
import { createSicrediClient } from '../payments/sicredi/client.js';
import { createBankPixStore, createSicrediStore } from '../models/sicredi.store.js';
import { testPixWebhook } from './pix-webhook-test.js';
import { publicIntent, ticketGeneration } from '../payments/pix-contract.js';
import { AppError } from '../lib/errors.js';
import { createPagBankAccounts } from '../models/pagbank-accounts.js';
import { createPagBankPix } from '../payments/pagbank/pix.js';
import { activePixIntent, bankPixEnvironment, bankPixMode } from '../payments/pix-provider.js';

const bank = createSicrediClient(env);
export const sicrediStore = createSicrediStore(db, { settings: env, api: bank });
export const simulatePixApproval = id => testPixWebhook(db, env, id, { readRegistration: bank.webhook });
export const pagBankAccounts = createPagBankAccounts(db, env);
export const pagBankPix = createPagBankPix(db, env, pagBankAccounts);
export const pagBankStore = createBankPixStore(db, { settings: env, pagbank: pagBankPix });
export const currentPixStore = env.PAYMENT_MODE === 'pagbank' ? pagBankStore : sicrediStore;
const visibleToClub = slug => ({ OR: [{ provider: { not: 'pagbank' } }, { pagBankAccount: { is: { tenantSlug: slug } } }] });
export function createPixQueries(client, settings = env) {
  const render = (row) => {
    const value = publicIntent(row);
    return activePixIntent(settings, row) ? value : { ...value, pixPayload: null, failureCode: value.state === 'PENDING' ? 'PAYMENT_PROVIDER_NOT_ACTIVE' : value.failureCode };
  };
  const owned = (userId) => ({ OR: [{ ticket: { userId } }, { shopOrder: { userId } }, { membershipOrder: { userId } }, { charge: { wallet: { userId } } }] });
  return {
    async ownIntent(userId, id) {
      const intent = await client.gatewayIntent.findFirst({ where: { id, ...owned(userId) } });
      if (!intent) throw new AppError(404, 'PAYMENT_NOT_FOUND', 'Pagamento não encontrado na sua conta.');
      return render(intent);
    },
    async ticketIntent(userId, ticketId) {
      const ticket = await client.ticket.findFirst({ where: { id: ticketId, userId }, include: { payment: true } });
      if (!ticket) throw new AppError(404, 'TICKET_NOT_FOUND', 'Pedido não encontrado.');
      const generation = ticketGeneration(ticket);
      const receipt = ticket.payment && ['ASAAS', 'SICREDI', 'PAGBANK'].includes(ticket.payment.method) ? ticket.payment.reference.split(':').slice(1).join(':') : null;
      const intent = await client.gatewayIntent.findFirst({ where: { ticketId, OR: [{ provider: 'asaas', generation: { in: [`sandbox:${generation}`, `production:${generation}`] } }, { generation: `sicredi:${settings.SICREDI_PIX_ENV}:${generation}` }, { generation: `pagbank:${settings.PAGBANK_ENV}:${generation}` }, ...(receipt ? [{ providerReference: receipt }] : [])] }, orderBy: { createdAt: 'desc' } });
      return intent ? render(intent) : null;
    },
    async shopIntent(userId, shopOrderId) {
      if (!await client.shopOrder.findFirst({ where: { id: shopOrderId, userId } })) throw new AppError(404, 'SHOP_NOT_FOUND', 'Pedido não encontrado.');
      const intent = await client.gatewayIntent.findUnique({ where: { shopOrderId } }); return intent ? render(intent) : null;
    },
    async adminList({ limit, offset }) {
      return (await client.gatewayIntent.findMany({ where: visibleToClub(settings.TENANT_SLUG ?? env.TENANT_SLUG), orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: limit, skip: offset })).map((row) => ({ ...publicIntent(row), providerReference: row.providerReference, pixEndToEndId: row.pixEndToEndId, attempts: row.attempts, updatedAt: row.updatedAt }));
    },
  };
}
export const pixQueries = createPixQueries(db);
export async function pixStoreForIntent(id) {
  const intent = await db.gatewayIntent.findFirst({ where: { id, ...visibleToClub(env.TENANT_SLUG) } });
  if (!intent) throw new AppError(404, 'PAYMENT_NOT_FOUND', 'Pagamento não encontrado.');
  const store = { sicredi: sicrediStore, pagbank: pagBankStore }[intent.provider];
  if (!store?.canProcess() || intent.environment !== bankPixEnvironment(env, intent.provider)) throw new AppError(409, 'PAYMENT_PROVIDER_NOT_ACTIVE', 'A conta ou o ambiente original deste pagamento precisa estar disponível para conciliar.');
  return store;
}
export function startPaymentWorker({ store, settings = env, logger = console } = {}) {
  if (!bankPixMode(settings)) return async () => {};
  const stores = store ? [store] : [sicrediStore, pagBankStore].filter(item => item.canProcess());
  let stopping = false, timer, active;
  const run = () => {
    active = Promise.allSettled(stores.map(item => item.tick())).then(results => {
      if (results.some(result => result.status === 'rejected')) logger.error('PIX_WORKER_RETRY: conciliação pendente; a próxima rodada retoma as mesmas referências.');
    }).finally(() => { if (!stopping) timer = setTimeout(run, settings.PAYMENT_WORKER_INTERVAL_MS).unref(); });
  };
  run(); return async () => { stopping = true; clearTimeout(timer); await active; };
}
