import { salesWhere } from './admin-reports.store.js';
import { counterTicketWhere, ingressoInclude, ingressoV1OperacaoModel } from './ingresso-v1-operacao.model.js';
import { createAdminTicketStore } from './admin-ticket.store.js';
import { ticketInclude, toAdminTicket } from '../lib/ticket-serializers.js';
import { adminTicketRevision } from '../lib/admin-ticket-revision.js';
import { AppError } from '../lib/errors.js';

const appSelection = {
  id: true, createdAt: true, status: true, sectorId: true, quantity: true, priceCents: true,
  expiresAt: true, entryVersion: true, usedQuantity: true, deletedAt: true, voidedQuantity: true,
  payment: { select: { id: true, refundedCents: true } },
};

// Date, ID and channel give both catalogs one stable order, including timestamp ties.
function after(field, channel, cursor) {
  if (!cursor) return {};
  const [date, id, previousChannel] = cursor.split('|');
  const instant = new Date(date);
  return { OR: [
    { [field]: { lt: instant } },
    { [field]: instant, id: { lt: id } },
    ...(channel > previousChannel ? [{ [field]: instant, id }] : []),
  ] };
}

export function listAdminTickets(db, tenantSlug, { search, matchId, channel, cursor, limit, deleted = 'exclude' }, { selection = false } = {}) {
  return db.$transaction(async tx => {
    const take = limit + 1;
    const linked = matchId && !channel ? await tx.match.findFirst({
      where: { partidaV1Id: matchId, partidaV1: { estadio: { tenant: { slug: tenantSlug } } } }, select: { id: true },
    }) : null;
    const app = channel === 'counter' ? [] : await tx.ticket.findMany({
      where: { AND: [salesWhere({ matchId: linked?.id || matchId, search, deleted }), after('createdAt', 'app', cursor)] },
      ...(selection ? { select: appSelection } : { include: { ...ticketInclude, user: { select: { id: true, name: true, email: true } } } }),
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take,
    });
    const counter = channel === 'app' ? [] : await tx.ingressoV1.findMany({
      where: {
        ...(deleted === 'all' ? {} : { deletedAt: deleted === 'only' ? { not: null } : null }),
        AND: [counterTicketWhere({ partidaId: matchId, search }, { tenant: { slug: tenantSlug, active: true } }), after('criadoEm', 'counter', cursor)],
      },
      ...(selection ? { select: { id: true, criadoEm: true } } : { include: ingressoInclude }),
      orderBy: [{ criadoEm: 'desc' }, { id: 'desc' }], take,
    });
    const rows = [
      ...app.map(ticket => ({ channel: 'app', at: ticket.createdAt, ticket })),
      ...counter.map(ticket => ({ channel: 'counter', at: ticket.criadoEm, ticket })),
    ].sort((a, b) => b.at - a.at || b.ticket.id.localeCompare(a.ticket.id) || a.channel.localeCompare(b.channel));
    const items = rows.slice(0, limit);
    const last = items.at(-1);
    return {
      items: selection ? items.map(({ channel, ticket }) => ({
        channel, id: ticket.id, ...(channel === 'app' ? { revision: adminTicketRevision(ticket) } : {}),
      })) : items.map(row => row.channel === 'app' ? { ...row, ticket: toAdminTicket(row.ticket) } : row),
      next: rows.length > limit ? [last.at.toISOString(), last.ticket.id, last.channel].join('|') : null,
    };
  }, { isolationLevel: 'RepeatableRead' });
}

export async function deleteSelectedTickets(db, actorId, { items, reason }) {
  const sales = createAdminTicketStore(db);
  const results = [];
  for (const { channel, id, revision } of items) {
    try {
      if (channel === 'app') await sales.remove(actorId, { ticketId: id, revision, reason });
      else await ingressoV1OperacaoModel.deleteTicket(actorId, { id, reason }, db);
      results.push({ channel, id, deleted: true });
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      results.push(error.code === 'SALE_DELETED'
        ? { channel, id, deleted: true }
        : { channel, id, deleted: false, message: error.message });
    }
  }
  return results;
}
