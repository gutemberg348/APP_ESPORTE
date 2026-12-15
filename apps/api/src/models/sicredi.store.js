import { closeCounterReservation, reverseCounterOrder } from './counter-reservation.js';
import { settleMembership, reverseMembership } from './membership.store.js';
import { randomUUID, createHash, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { AppError } from '../lib/errors.js';
import { serializable } from '../lib/business-rules.js';
import { inventoryWhere, occupiedQuantity } from '../lib/ticket-rules.js';
import { recordCounterFinancial, recordTicketFinancial } from '../lib/ticket-finance.js';
import { settleShopOrder, reverseShopOrder, shopOrderInclude } from '../lib/shop-inventory.js';
import { pixCents, txidPattern, e2ePattern } from '../payments/sicredi/client.js';
import { ticketGeneration, publicIntent } from '../payments/pix-contract.js';
import { bankIntentFields, bankPixEnvironment, pixConfigured } from '../payments/pix-provider.js';

const fault = (code, message, status = 409) => new AppError(status, code, message);
const webhookSchema = z.object({ pix: z.array(z.unknown()).max(100) });
const webhookEvent = z.object({ txid: z.string().regex(txidPattern), endToEndId: z.string().regex(e2ePattern) });
const receiptRef = (intent) => `${intent.provider.toUpperCase()}:${intent.providerReference}`;
const owner = (userId) => ({ OR: [{ ticket: { userId } }, { shopOrder: { userId } }, { membershipOrder: { userId } }] });
const opaque = (prefix) => `${prefix}${randomUUID().replace(/-/g, '')}`;
const isPixPayload = (value) => typeof value === 'string' && value.length <= 4096 && value.startsWith('000201');
export function createSicrediStore(db, { settings, api, now = () => new Date(), transaction = work => serializable(db, work) }) {
  return createBankPixStore(db, { settings, api, now, transaction });
}
export function createBankPixStore(db, { settings, api, pagbank, now = () => new Date(), transaction = work => serializable(db, work) }) {
  const provider = pagbank ? 'pagbank' : 'sicredi';
  const method = provider.toUpperCase();
  const bank = pagbank ? 'PagBank' : 'Sicredi';
  const environment = bankPixEnvironment(settings, provider);
  const scope = { provider, environment, ...(pagbank && { pagBankAccount: { is: { tenantSlug: settings.TENANT_SLUG } } }) };
  const canProcess = () => settings.PAYMENT_MODE === provider || (pagbank
    ? settings.PAYMENT_MODE === 'sicredi' && Boolean(settings.PAGBANK_DATA_SECRET)
    : settings.PAYMENT_MODE === 'pagbank' && Boolean(settings.SICREDI_PIX_API_URL && settings.SICREDI_PIX_AUTH_URL && settings.SICREDI_PIX_CERT_PATH && settings.SICREDI_PIX_KEY_PATH && settings.SICREDI_PIX_RECEIVING_KEY));
  const error = (code, message, status) => fault(`${method}_${code}`, message, status);
  const requireProcessing = () => { if (!canProcess()) throw error('DISABLED', `O Pix ${bank} não está habilitado.`, 503); };
  const requireCreation = () => { if (settings.PAYMENT_MODE !== provider) throw error('DISABLED', `O Pix ${bank} não está habilitado para novas cobranças.`, 503); };
  const audit = (tx, actorId, action, entityId, details) => tx.auditLog.create({ data: { actorId, action, entityId, details } });
  function fence(row, token) {
    if (!row || row.provider !== provider || row.environment !== environment || row.lockToken !== token || row.lockedUntil <= now()) throw error('LEASE_LOST', 'Outro processo retomou esta conciliação.');
  }
  async function write(id, token, data) {
    if ((await db.gatewayIntent.updateMany({ where: { id, ...scope, lockToken: token, lockedUntil: { gt: now() } }, data })).count !== 1) throw error('LEASE_LOST', 'Outro processo retomou esta conciliação.');
    const current = await db.gatewayIntent.findUnique({ where: { id } }); fence(current, token); return current;
  }
  async function createIntent(userId, id, shop = false) {
    requireCreation();
    return transaction(async (tx) => {
      const item = shop ? await tx.shopOrder.findFirst({ where: { id, userId }, include: { payment: true } }) : await tx.ticket.findFirst({ where: { id, userId }, include: { payment: true } });
      if (!item || item.deletedAt) throw fault('PAYMENT_NOT_FOUND', 'Pedido não encontrado.', 404);
      const amountCents = shop ? item.totalCents : item.priceCents;
      if (item.payment || item.status !== 'PENDING' || !item.expiresAt || item.expiresAt <= now() || amountCents <= 0) throw fault('ORDER_NOT_PAYABLE', 'Este pedido não está disponível para pagamento.');
      const where = shop ? { shopOrderId: id } : { ticketId: id };
      const previous = await tx.gatewayIntent.findFirst({ where, orderBy: { createdAt: 'desc' } });
      const generation = `${provider}:${environment}:${shop ? `shop:${id}` : ticketGeneration(item)}`;
      if (previous) {
        if ((previous.provider !== provider || previous.environment !== environment) && (shop || !['CANCELED', 'REFUNDED'].includes(previous.state))) throw fault('PAYMENT_PROVIDER_CONFLICT', 'Este pedido já tem cobrança em outro provedor ou ambiente. Concilie a cobrança original antes de gerar outra.');
        if (previous.provider === provider && previous.environment === environment && previous.generation === generation) return publicIntent(previous, now());
        if (!['CANCELED', 'REFUNDED'].includes(previous.state)) throw fault('PAYMENT_GENERATION_CONFLICT', 'A cobrança anterior deste pedido ainda precisa ser conciliada.');
      }
      const fields = await bankIntentFields(tx, settings, userId);
      const intent = await tx.gatewayIntent.create({ data: { ...fields, ...where, generation, amountCents, expiresAt: item.expiresAt,
        snapshot: { ...fields.snapshot, ...(shop ? {} : { reservationGeneration: ticketGeneration(item) }) } } });
      return publicIntent(intent, now());
    });
  }
  async function checkedRemote(intent) {
    if (pagbank) return pagbank.read(intent);
    const charge = await api.charge(intent.providerReference);
    if (!charge) return null;
    if (charge.txid !== intent.providerReference || charge.chave !== settings.SICREDI_PIX_RECEIVING_KEY || pixCents(charge.valor?.original) !== intent.amountCents || (charge.valor.modalidadeAlteracao !== undefined && charge.valor.modalidadeAlteracao !== 0) || !['ATIVA', 'CONCLUIDA', 'REMOVIDA_PELO_USUARIO_RECEBEDOR', 'REMOVIDA_PELO_PSP'].includes(charge.status)) throw fault('SICREDI_PAYMENT_MISMATCH', 'A cobrança bancária diverge do pedido.');
    const expectedKey = createHash('sha256').update(settings.SICREDI_PIX_RECEIVING_KEY).digest('hex');
    if (intent.snapshot.receivingKeyHash !== expectedKey) throw fault('SICREDI_ACCOUNT_CHANGED', 'A conta recebedora desta cobrança foi alterada. Concilie na conta original.');
    const receipts = charge.pix || [];
    if (receipts.length > 1 || (charge.status === 'CONCLUIDA' && receipts.length !== 1)) throw fault('SICREDI_RECEIPT_REVIEW', 'Recebimentos divergentes exigem conferência no banco.');
    if (charge.status === 'ATIVA' && charge.pixCopiaECola != null && !isPixPayload(charge.pixCopiaECola)) throw fault('SICREDI_QR_UNAVAILABLE', 'O banco ainda não forneceu um Pix copia e cola válido.');
    if (receipts.length && charge.status !== 'CONCLUIDA') throw fault('SICREDI_RECEIPT_REVIEW', 'O banco ainda não concluiu esta cobrança.');
    let received = null;
    if (receipts.length) {
      const hint = receipts[0];
      if (!e2ePattern.test(hint.endToEndId || '') || hint.txid !== intent.providerReference || pixCents(hint.valor) !== intent.amountCents) throw fault('SICREDI_RECEIPT_MISMATCH', 'O recebimento Pix diverge da cobrança.');
      received = await api.pix(hint.endToEndId);
      if (!received || received.endToEndId !== hint.endToEndId || received.txid !== intent.providerReference || pixCents(received.valor) !== intent.amountCents || !Number.isFinite(Date.parse(received.horario))) throw fault('SICREDI_RECEIPT_MISMATCH', 'Não foi possível confirmar TXID, valor e E2E no banco.');
      if (intent.pixEndToEndId && intent.pixEndToEndId !== received.endToEndId) throw fault('SICREDI_RECEIPT_MISMATCH', 'O E2E recebido diverge da confirmação anterior.');
    }
    return { active: charge.status === 'ATIVA', pixPayload: charge.pixCopiaECola, received, refunds: refunded(received, intent) };
  }
  function refunded(received, intent) {
    const refunds = received?.devolucoes || [], ids = new Set(); let total = 0;
    for (const row of refunds) {
      if (typeof row.id !== 'string' || ids.has(row.id) || !['EM_PROCESSAMENTO', 'DEVOLVIDO', 'NAO_REALIZADO'].includes(row.status)) throw fault('SICREDI_REFUND_MISMATCH', 'Devoluções bancárias inconsistentes.');
      ids.add(row.id); if (row.status === 'DEVOLVIDO') total += pixCents(row.valor);
    }
    if (total > intent.amountCents || total < intent.refundedCents) throw fault('SICREDI_REFUND_MISMATCH', 'O valor devolvido diverge da conciliação anterior.');
    return { total, pending: refunds.some((row) => row.status === 'EM_PROCESSAMENTO') };
  }
  async function apply(id, token, remote) {
    return transaction(async (tx) => {
      const intent = await tx.gatewayIntent.findUnique({ where: { id } }); fence(intent, token);
      const { active, pixPayload, received, refunds } = remote;
      // A paid observation cannot regress because of a stale provider response.
      if (!received && (intent.pixEndToEndId || ['RECEIVED', 'REFUNDED', 'PARTIAL_REFUND'].includes(intent.state))) throw error('STATE_REGRESSION', 'O banco retornou uma situação anterior ao recebimento já confirmado.');
      let state = refunds.total === intent.amountCents ? 'REFUNDED' : refunds.total > 0 ? 'PARTIAL_REFUND' : refunds.pending || intent.refundRequestedAt ? 'REFUNDING' : received ? 'RECEIVED' : active ? 'PENDING' : 'CANCELED';
      const reference = receiptRef(intent), blocked = refunds.pending || Boolean(intent.refundRequestedAt) || refunds.total > 0;
      if (intent.ticketId) {
        const ticket = await tx.ticket.findUnique({ where: { id: intent.ticketId }, include: { payment: true, user: true, match: true, sector: true } });
        if (ticket?.payment?.reference === reference) {
          if (blocked && (ticket.status !== 'CANCELED' || ticket.payment.refundedCents < refunds.total)) {
            await tx.ticketPayment.update({ where: { ticketId: ticket.id }, data: { refundedCents: refunds.total } });
            await tx.ticket.update({ where: { id: ticket.id }, data: { status: 'CANCELED', voidedQuantity: ticket.quantity - ticket.usedQuantity, entryVersion: { increment: 1 }, entryToken: null } });
            await tx.ticketAccessCode.deleteMany({ where: { ticketId: ticket.id } });
          }
        } else if (state === 'RECEIVED') {
          let payable = ticket && !ticket.payment && !ticket.deletedAt && ticket.user.active && ticket.status === 'PENDING' && intent.snapshot.reservationGeneration === ticketGeneration(ticket) && !intent.cancelRequestedAt && intent.expiresAt > now() && ticket.match.startsAt > now();
          if (payable) {
            const occupied = await tx.ticket.aggregate({ where: { id: { not: ticket.id }, sectorId: ticket.sectorId, ...inventoryWhere(now()) }, _sum: { quantity: true, voidedQuantity: true } });
            payable = occupiedQuantity(occupied._sum) + ticket.quantity <= ticket.sector.capacity && intent.expiresAt > now() && ticket.match.startsAt > now();
          }
          if (payable) {
            await tx.ticketPayment.create({ data: { ticketId: ticket.id, method, amountCents: intent.amountCents, reference, confirmedAt: now() } });
            await tx.ticket.update({ where: { id: ticket.id }, data: { status: 'ISSUED', expiresAt: null, entryVersion: { increment: 1 }, entryToken: null,
              ...(pagbank && ticket.financialPolicy && { financialPolicy: { ...ticket.financialPolicy, recipient: 'CLUB' } }) } });
            await audit(tx, ticket.userId, `TICKET_${method}_RECEIVED`, ticket.id, { intentId: id, txid: intent.providerReference, endToEndId: received.endToEndId, amountCents: intent.amountCents });
          } else { state = 'REFUNDING'; await tx.gatewayIntent.update({ where: { id }, data: { refundRequestedAt: intent.refundRequestedAt || now(), failureCode: 'TICKET_NO_LONGER_PAYABLE' } }); }
        }
        const financialTicket = await tx.ticket.findUnique({ where: { id: intent.ticketId }, include: { payment: true } });
        if (financialTicket?.payment?.reference === reference) await recordTicketFinancial(tx, financialTicket, { blocked: blocked && state !== 'REFUNDED', reason: `Pix ${bank} conciliado; tarifa estimada conforme configuração financeira` });
      } else if (intent.shopOrderId) {
        if (blocked) await reverseShopOrder(tx, intent, refunds.total, now);
        else if (state === 'RECEIVED') {
          const order = await tx.shopOrder.findUnique({ where: { id: intent.shopOrderId }, include: shopOrderInclude });
          if (order?.payment?.reference !== reference) {
            let valid = false;
            if (order && !intent.cancelRequestedAt && intent.expiresAt > now()) {
              try { await settleShopOrder(tx, order, { method, reference, amountCents: intent.amountCents, actorId: order.userId, now }); valid = true; }
              catch (err) { if (!['SHOP_NOT_PAYABLE', 'SHOP_OUT_OF_STOCK'].includes(err.code)) throw err; }
            }
            if (!valid) { state = 'REFUNDING'; await tx.gatewayIntent.update({ where: { id }, data: { refundRequestedAt: intent.refundRequestedAt || now(), failureCode: 'SHOP_NO_LONGER_PAYABLE' } }); }
          }
        }
      }
      if (intent.counterOrderId) {
        const order = await tx.pedidoIngressoV1.findUniqueOrThrow({ where: { id: intent.counterOrderId }, include: { partida: { select: { status: true } } } });
        if (blocked) {
          await reverseCounterOrder(tx, order, refunds.total === intent.amountCents ? 'ESTORNADO' : refunds.total ? 'ESTORNADO_PARCIALMENTE' : 'CANCELADO');
          await recordCounterFinancial(tx, order, { refundedCents: refunds.total, blocked: state !== 'REFUNDED' });
        } else if (state === 'RECEIVED' && !(order.statusPagamento === 'PAGO' && order.transacaoGatewayId === intent.providerReference)) {
          const payable = order.metodoBalcao === 'PIX' && order.statusPagamento === 'PENDENTE' && order.valorTotalCentavos === intent.amountCents &&
            !intent.cancelRequestedAt && new Date(received.horario) <= order.expiraEm && !['CANCELADA','ENCERRADA'].includes(order.partida.status);
          if (payable) {
            await closeCounterReservation(tx, order, 'PAGO', null);
            await tx.pedidoIngressoV1.update({ where: { id: order.id }, data: { transacaoGatewayId: intent.providerReference } });
          } else {
            state = 'REFUNDING';
            await reverseCounterOrder(tx, order, 'CANCELADO');
            await tx.gatewayIntent.update({ where: { id }, data: { refundRequestedAt: now(), failureCode: 'COUNTER_NO_LONGER_PAYABLE' } });
          }
        } else if (state === 'CANCELED' && order.statusPagamento === 'PENDENTE') {
          await closeCounterReservation(tx, order, 'EXPIRADO', null);
        }
      }
      if (intent.membershipOrderId) {
        if (blocked) {
          await reverseMembership(tx, intent);
          if (['REFUNDED', 'PARTIAL_REFUND'].includes(state)) await tx.membershipOrder.update({ where: { id: intent.membershipOrderId }, data: { status: state } });
        } else if (state === 'RECEIVED' && !await settleMembership(tx, intent, received, now)) {
          state = 'REFUNDING';
          await tx.gatewayIntent.update({ where: { id }, data: { refundRequestedAt: intent.refundRequestedAt || now(), failureCode: 'MEMBERSHIP_NO_LONGER_PAYABLE' } });
          await reverseMembership(tx, intent);
        } else if (state === 'CANCELED') await tx.membershipOrder.updateMany({ where: { id: intent.membershipOrderId, status: 'PENDING' }, data: { status: 'EXPIRED' } });
      }
      if (intent.state !== state || refunds.total !== intent.refundedCents || (received && !intent.pixEndToEndId)) await audit(tx, intent.snapshot.userId, `${method}_PAYMENT_RECONCILED`, id, { state, txid: intent.providerReference, endToEndId: received?.endToEndId || null, refundedCents: refunds.total });
      // Fence again after stock/finance waits; losing a lease rolls back issuance.
      if ((await tx.gatewayIntent.updateMany({ where: { id, ...scope, lockToken: token, lockedUntil: { gt: now() } }, data: { state, refundedCents: refunds.total, ...(received ? { pixEndToEndId: received.endToEndId } : {}), pixPayload: state === 'PENDING' && !intent.cancelRequestedAt && remote.canDisplayPix !== false ? pixPayload || intent.pixPayload || null : null } })).count !== 1) throw error('LEASE_LOST', 'A conciliação perdeu sua autorização.');
      return state;
    });
  }
  const store = {
    canProcess,
    profile: async () => ({ enabled: settings.PAYMENT_MODE === provider && await pixConfigured(db, settings), provider, environment, configured: true, documentLast4: null }),
    saveProfile: async () => { requireCreation(); return store.profile(); },
    ticketPix: (userId, id) => createIntent(userId, id),
    shopPix: (userId, id) => createIntent(userId, id, true),
    cashPix: async () => { throw error('SPLIT_UNAVAILABLE', 'Cashback com divisão de pagamento exige uma integração de split.'); },
    async ownIntent(userId, id) {
      const row = await db.gatewayIntent.findFirst({ where: { id, ...scope, ...owner(userId) } });
      if (!row) throw fault('PAYMENT_NOT_FOUND', 'Pagamento não encontrado na sua conta.', 404);
      return publicIntent(row, now());
    },
    async ticketIntent(userId, ticketId) {
      if (!await db.ticket.findFirst({ where: { id: ticketId, userId } })) throw fault('TICKET_NOT_FOUND', 'Pedido não encontrado.', 404);
      const item = await db.ticket.findUnique({ where: { id: ticketId }, include: { payment: true } });
      const ref = item.payment?.method === method ? item.payment.reference.slice(method.length + 1) : null;
      const row = await db.gatewayIntent.findFirst({ where: { ticketId, ...scope, OR: [{ generation: `${provider}:${environment}:${ticketGeneration(item)}` }, ...(ref ? [{ providerReference: ref }] : [])] }, orderBy: { createdAt: 'desc' } }); return row ? publicIntent(row, now()) : null;
    },
    async shopIntent(userId, shopOrderId) {
      if (!await db.shopOrder.findFirst({ where: { id: shopOrderId, userId } })) throw fault('SHOP_NOT_FOUND', 'Pedido não encontrado.', 404);
      const row = await db.gatewayIntent.findFirst({ where: { shopOrderId, ...scope } }); return row ? publicIntent(row, now()) : null;
    },
    async adminList({ limit, offset }) { return (await db.gatewayIntent.findMany({ where: scope, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: limit, skip: offset })).map((row) => ({ ...publicIntent(row, now()), providerReference: row.providerReference, pixEndToEndId: row.pixEndToEndId, attempts: row.attempts, updatedAt: row.updatedAt })); },
    async retry(id) { requireProcessing(); await db.gatewayIntent.updateMany({ where: { id, ...scope }, data: { nextAttemptAt: now(), wakeVersion: { increment: 1 } } }); return { queued: true }; },
    async requestRefund(actorId, id, reason) {
      requireProcessing(); return transaction(async (tx) => {
        const intent = await tx.gatewayIntent.findFirst({ where: { id, ...scope } });
        if (!intent || !intent.pixEndToEndId || intent.refundedCents >= intent.amountCents) throw error('REFUND_UNAVAILABLE', 'Não há recebimento confirmado disponível para devolução.');
        await tx.gatewayIntent.update({ where: { id }, data: { refundRequestedAt: intent.refundRequestedAt || now(), state: 'REFUNDING', pixPayload: null, wakeVersion: { increment: 1 }, nextAttemptAt: now() } });
        if (intent.ticketId) {
          const ticket = await tx.ticket.findUnique({ where: { id: intent.ticketId }, include: { payment: true } });
          if (ticket?.payment?.reference === receiptRef(intent)) { await tx.ticket.update({ where: { id: ticket.id }, data: { status: 'CANCELED', voidedQuantity: ticket.quantity - ticket.usedQuantity, entryVersion: { increment: 1 }, entryToken: null } }); await tx.ticketAccessCode.deleteMany({ where: { ticketId: ticket.id } }); await recordTicketFinancial(tx, ticket, { blocked: true, reason: `Devolução ${bank} solicitada` }); }
        } else if (intent.shopOrderId) await reverseShopOrder(tx, intent, intent.refundedCents, now);
        if (intent.counterOrderId) {
          const order = await tx.pedidoIngressoV1.findUniqueOrThrow({ where: { id: intent.counterOrderId } });
          await reverseCounterOrder(tx, order, 'CANCELADO');
          await recordCounterFinancial(tx, order, { refundedCents: intent.refundedCents, blocked: true });
        }
        if (intent.membershipOrderId) await reverseMembership(tx, intent);
        await audit(tx, actorId, `${method}_REFUND_REQUESTED`, id, { reason }); return { requested: true };
      });
    },
    async webhook(token, body) {
      requireProcessing();
      const expected = Buffer.from(settings.SICREDI_PIX_WEBHOOK_TOKEN || ''), supplied = Buffer.from(typeof token === 'string' ? token : '');
      if (!expected.length || supplied.length !== expected.length || !timingSafeEqual(expected, supplied)) throw fault('SICREDI_WEBHOOK_UNAUTHORIZED', 'Notificação não autorizada.', 401);
      const events = new Map();
      for (const raw of webhookSchema.parse(body).pix) {
        const event = webhookEvent.safeParse(raw);
        if (!event.success) continue; // A direct Pix can have no TXID. Keep other events in the same batch.
        const { txid, endToEndId } = event.data;
        const id = createHash('sha256').update(`${environment}:${txid}:${endToEndId}`).digest('hex');
        events.set(id, txid);
      }
      if (!events.size) return { received: true };

      await transaction(async (tx) => {
        const references = [...new Set(events.values())];
        const known = await tx.gatewayIntent.findMany({ where: { ...scope, providerReference: { in: references } }, select: { providerReference: true } });
        if (!known.length) return;
        const knownReferences = new Set(known.map(({ providerReference }) => providerReference));
        const at = now();
        // Payment and refund notifications may use the same E2E. Wake the worker even if already recorded.
        await tx.gatewayIntent.updateMany({ where: { ...scope, providerReference: { in: [...knownReferences] } }, data: { nextAttemptAt: at, wakeVersion: { increment: 1 } } });
        await tx.gatewayWebhook.createMany({
          data: [...events].filter(([, txid]) => knownReferences.has(txid)).map(([id, txid]) => ({
            environment, provider: 'sicredi', externalId: `sicredi:${id}`, fingerprint: id, event: 'PIX_RECEIVED', paymentId: txid, processedAt: at,
          })),
          skipDuplicates: true,
        });
      });
      return { received: true };
    },
    async tick() {
      requireProcessing();
      const due = await db.gatewayIntent.findMany({ where: { ...scope, nextAttemptAt: { lte: now() }, OR: [{ lockedUntil: null }, { lockedUntil: { lt: now() } }] }, orderBy: { nextAttemptAt: 'asc' }, take: 20 });
      for (const row of due) await store.process(row.id);
      return { intents: due.length };
    },
    async process(id) {
      requireProcessing(); const token = randomUUID();
      const claimed = await db.gatewayIntent.updateMany({ where: { id, ...scope, OR: [{ lockedUntil: null }, { lockedUntil: { lt: now() } }] }, data: { lockToken: token, lockedUntil: new Date(now().getTime() + 300000), attempts: { increment: 1 } } });
      if (!claimed.count) return;
      let delay = 10000, wakeVersion;
      try {
        let intent = await db.gatewayIntent.findUnique({ where: { id } }); fence(intent, token); wakeVersion = intent.wakeVersion;
        let remote = await checkedRemote(intent);
        const ticket = intent.ticketId ? await db.ticket.findUnique({ where: { id: intent.ticketId }, include: { payment: true } }) : null;
        const order = intent.shopOrderId ? await db.shopOrder.findUnique({ where: { id: intent.shopOrderId }, include: { payment: true } }) : null;
        const membershipOrder = intent.membershipOrderId ? await db.membershipOrder.findUnique({ where: { id: intent.membershipOrderId } }) : null;
        const counterOrder = intent.counterOrderId ? await db.pedidoIngressoV1.findUniqueOrThrow({ where: { id: intent.counterOrderId } }) : null;
        const settled = Boolean(counterOrder?.transacaoGatewayId === intent.providerReference && counterOrder?.statusPagamento === 'PAGO') || Boolean(membershipOrder?.appliedAt) || (ticket?.payment || order?.payment)?.reference === receiptRef(intent);
        const cancel = intent.cancelRequestedAt || (!settled && (intent.expiresAt <= now() || (ticket && (ticket.deletedAt || ticket.status !== 'PENDING' || intent.snapshot.reservationGeneration !== ticketGeneration(ticket))) || (order && order.status !== 'PENDING') || (counterOrder && counterOrder.statusPagamento !== 'PENDENTE')));
        if (!remote) {
          const repeat = pagbank && !cancel && intent.creationStartedAt && now() - intent.creationStartedAt < 3600000;
          if (intent.pixEndToEndId || (intent.creationStartedAt && !repeat)) throw error('CREATION_UNCERTAIN', 'O banco ainda não confirmou esta referência. Confira a conciliação antes de pagar novamente.');
          if (cancel || (!intent.creationStartedAt && settings.PAYMENT_MODE !== provider)) {
            if (counterOrder?.statusPagamento === 'PENDENTE') await transaction(async tx => {
              fence(await tx.gatewayIntent.findUnique({ where: { id } }), token);
              await closeCounterReservation(tx, counterOrder, 'EXPIRADO', null);
            });
            await write(id, token, { state: 'CANCELED', pixPayload: null }); delay = 86400000; return;
          }
          intent = await write(id, token, { state: 'CREATING', creationStartedAt: intent.creationStartedAt || now() });
          const description = counterOrder ? `Bilheteria ${counterOrder.id}` : ticket ? `Ingresso ${ticket.id}` : membershipOrder ? `Associacao ${membershipOrder.id}` : `Pedido da loja ${order.number}`;
          if (pagbank) {
            const created = await pagbank.create(intent, description);
            const stored = await db.gatewayIntent.findUnique({ where: { id } });
            fence(stored, token);
            if (stored.providerResourceId && stored.providerResourceId !== created.orderId) throw error('PAYMENT_MISMATCH', 'O PagBank informou dois pedidos para a mesma cobrança.');
            const { customerEncrypted, ...snapshot } = intent.snapshot;
            intent = await write(id, token, { providerResourceId: created.orderId, pixPayload: created.pixPayload, snapshot });
          } else {
            let created;
            try {
              created = await api.create(intent.providerReference, intent.amountCents, Math.ceil((intent.expiresAt - now()) / 1000), description);
            } catch (err) {
              if (err.sicrediAuthenticationFailure || ['SICREDI_ACCESS_DENIED', 'SICREDI_REJECTED'].includes(err.code)) await write(id, token, { state: 'QUEUED', creationStartedAt: null });
              throw err;
            }
            if (created?.txid === intent.providerReference && isPixPayload(created.pixCopiaECola)) intent = await write(id, token, { pixPayload: created.pixCopiaECola });
          }
          remote = await checkedRemote(intent);
          if (!remote) throw error('CREATION_UNCERTAIN', 'Cobrança em conciliação pela mesma referência.');
        }
        if (cancel && !remote.received && remote.active) {
          intent = await write(id, token, { cancelRequestedAt: intent.cancelRequestedAt || now(), pixPayload: null });
          // PagBank closes a waiting QR at its expiration and any late receipt follows the refund flow.
          if (!pagbank) {
            await api.cancel(intent.providerReference);
            remote = await checkedRemote(intent);
            if (!remote) throw error('CANCEL_UNCERTAIN', 'Cancelamento em conciliação.');
          }
        }
        await apply(id, token, remote);
        intent = await db.gatewayIntent.findUnique({ where: { id } }); fence(intent, token);
        if (intent.refundRequestedAt && remote.received && intent.refundedCents < intent.amountCents) {
          if (!intent.refundId) intent = await write(id, token, { refundId: opaque('R'), refundAmountCents: intent.amountCents - intent.refundedCents, refundStartedAt: now() });
          if (pagbank) {
            if (now() - intent.refundStartedAt >= 86400000 || intent.refundAmountCents !== intent.amountCents - intent.refundedCents) throw error('REFUND_REVIEW', 'Confira esta devolução no PagBank antes de retomar.');
            await write(id, token, {});
            await pagbank.refund(intent, remote);
          } else {
            const existing = await api.refundStatus(intent.pixEndToEndId, intent.refundId);
            if (!existing) { await write(id, token, {}); await api.refund(intent.pixEndToEndId, intent.refundId, intent.refundAmountCents); }
            else if (existing.id !== intent.refundId || pixCents(existing.valor) !== intent.refundAmountCents || !['EM_PROCESSAMENTO', 'DEVOLVIDO'].includes(existing.status)) throw error('REFUND_REVIEW', 'A devolução precisa de conferência no banco.');
          }
          remote = await checkedRemote(intent); if (remote) await apply(id, token, remote);
        }
        intent = await db.gatewayIntent.findUnique({ where: { id } });
        if (intent.state === 'PENDING' && !intent.cancelRequestedAt && !isPixPayload(intent.pixPayload)) throw error('QR_UNAVAILABLE', 'O banco ainda não forneceu um Pix copia e cola válido.');
        delay = ['RECEIVED', 'PARTIAL_REFUND', 'CANCELED', 'REFUNDED'].includes(intent.state) ? 3600000 : 10000;
        await write(id, token, { failureCode: null });
      } catch (err) {
        delay = 30000;
        // Hide payment data while reconciliation is failing, but keep the validated QR
        // so a later successful COB query that omits pixCopiaECola can restore it.
        await db.gatewayIntent.updateMany({ where: { id, ...scope, lockToken: token, lockedUntil: { gt: now() } }, data: { failureCode: typeof err.code === 'string' && /^(SICREDI_|PAGBANK_|P[0-9])/.test(err.code) ? err.code : `${method}_RECONCILIATION_FAILED` } });
      } finally {
        const nextAttemptAt = new Date(now().getTime() + delay);
        await db.gatewayIntent.updateMany({ where: { id, ...scope, lockToken: token }, data: { lockedUntil: null, lockToken: null } });
        await db.gatewayIntent.updateMany({ where: { id, ...scope, lockToken: null, wakeVersion }, data: { nextAttemptAt } });
      }
    },
  };
  return store;
}
