import { clubCatalog } from './match-inventory.js';
import { db } from '../config/database.js';
import { env } from '../config/env.js';
import { AppError } from '../lib/errors.js';
import { serializable } from '../lib/business-rules.js';
import { inventoryWhere, occupiedQuantity, assertManualConfirmation, assertNoPendingPix } from '../lib/ticket-rules.js';
import { createTicketCheckoutStore } from './ticket-checkout.store.js';
import { ticketInclude, toTicket } from '../lib/ticket-serializers.js';
import { captureFinancialPolicy, recordTicketFinancial } from '../lib/ticket-finance.js';

const checkout = createTicketCheckoutStore(db, { tenantSlug: env.TENANT_SLUG });
export const writeAudit = (tx, actorId, action, entityId, details) => tx.auditLog.create({ data: { actorId, action, entityId, details } });
export async function withAvailability(client, matches, now = new Date()) {
  const ids = matches.flatMap((match) => match.sectors.map((sector) => sector.id));
  const inventory = ids.length ? await client.ticket.groupBy({ by: ['sectorId'], where: { sectorId: { in: ids }, ...inventoryWhere(now) }, _sum: { quantity: true, voidedQuantity: true } }) : [];
  const occupied = new Map(inventory.map((item) => [item.sectorId, occupiedQuantity(item._sum)]));
  const serverTime = now.toISOString();
  return matches.map((match) => ({ ...match, serverTime, sectors: match.sectors.map((sector) => ({ ...sector, available: Math.max(0, sector.capacity - (occupied.get(sector.id) || 0)) })) }));
}
export const ticketModel = {
  async matches() {
    const matches = await db.match.findMany({ where: { ...clubCatalog(env.TENANT_SLUG), published: true, startsAt: { gt: new Date() } }, orderBy: [{ startsAt: 'asc' }, { id: 'asc' }], include: { sectors: { orderBy: { priceCents: 'asc' } } }, take: 50 });
    return withAvailability(db, matches);
  },
  async tickets(userId) {
    const tickets = await db.ticket.findMany({ where: { userId, deletedAt: null }, include: ticketInclude, orderBy: { createdAt: 'desc' }, take: 100 });
    return tickets.map((ticket) => toTicket(ticket));
  },
  quote: checkout.quote,
  reserve: checkout.reserve,
  async confirm(actorId, { ticketId, receivedCents, reference, gatewayFeeCents = 0, receivedVia = 'ONLINE' }) {
    function matchesReceipt(ticket) {
      const payment = ticket?.payment;
      return !ticket?.deletedAt && payment?.method === 'MANUAL' && payment.reference === reference
        && payment.amountCents === receivedCents && (!payment.financial || payment.financial.gatewayFeeCents === gatewayFeeCents)
        && (payment.financial?.policy?.channel ?? 'ONLINE') === receivedVia;
    }
    try { return await serializable(db, async (tx) => {
      const ticket = await tx.ticket.findUnique({ where: { id: ticketId }, include: ticketInclude });
      if (!ticket) throw new AppError(404, 'TICKET_NOT_FOUND', 'Reserva não encontrada.');
      if (ticket.deletedAt) throw new AppError(409, 'SALE_DELETED', 'Esta venda foi excluída pela administração.');
      if (ticket.payment) {
        if (matchesReceipt(ticket)) return toTicket(ticket);
        throw new AppError(409, 'PAYMENT_ALREADY_CONFIRMED', 'Pagamento já registrado para esta reserva.');
      }
      assertManualConfirmation(ticket, receivedCents);
      assertNoPendingPix(ticket);
      if (gatewayFeeCents > receivedCents) throw new AppError(422, 'INVALID_FEE', 'A tarifa não pode ultrapassar o valor recebido.');
      const financialPolicy = (receivedVia === 'ONLINE' && ticket.financialPolicy) || await captureFinancialPolicy(tx, receivedVia);
      await tx.ticketPayment.create({ data: { ticketId, method: 'MANUAL', amountCents: receivedCents, reference, confirmedById: actorId } });
      await recordTicketFinancial(tx, { ...ticket, financialPolicy }, { manualFeeCents: gatewayFeeCents, reason: 'Recebimento manual confirmado' });
      const updated = await tx.ticket.update({ where: { id: ticketId }, data: { financialPolicy, status: 'ISSUED', entryToken: null, expiresAt: null }, include: ticketInclude });
      await writeAudit(tx, actorId, 'TICKET_PAYMENT_CONFIRMED', ticketId, { receivedCents, receivedVia, reference });
      return toTicket(updated);
    }); } catch (error) {
      // Concurrent identical confirmations can hit the unique index rather
      // than a serialization error. Read the committed winner; never retry a
      // different receipt or silently accept a different total.
      if (error.code === 'P2002') {
        const committed = await db.ticket.findUnique({ where: { id: ticketId }, include: ticketInclude });
        if (matchesReceipt(committed)) return toTicket(committed);
      }
      throw error;
    }
  },
  cancel(actorId, ticketId, admin = false) {
    return serializable(db, async (tx) => {
      const ticket = await tx.ticket.findFirst({ where: { id: ticketId, ...(admin ? {} : { userId: actorId }) }, include: ticketInclude });
      if (!ticket || ticket.deletedAt) throw new AppError(404, 'TICKET_NOT_FOUND', 'Reserva não encontrada.');
      if (ticket.status === 'CANCELED') return toTicket(ticket);
      if (ticket.status !== 'PENDING' || ticket.payment) throw new AppError(409, 'PAID_TICKET_PROTECTED', 'Ingresso emitido exige fluxo de devolução; não pode ser cancelado como reserva.');
      const updated = await tx.ticket.update({ where: { id: ticketId }, data: { status: 'CANCELED', entryToken: null }, include: ticketInclude });
      await writeAudit(tx, actorId, 'TICKET_RESERVATION_CANCELED', ticketId, {});
      return toTicket(updated);
    });
  },
  paymentInstructions: (pixEnabled = env.PAYMENT_MODE === 'sicredi') => pixEnabled
    ? 'Gere o Pix e pague pelo app do seu banco dentro do prazo. O ingresso será emitido após a confirmação do pagamento.'
    : env.TICKET_PAYMENT_INSTRUCTIONS,
};
