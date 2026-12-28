import { db } from '../config/database.js';
import { env } from '../config/env.js';
import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import { createPatinhoService, generatePatinhoCover, patinhoArticleInput } from '../services/patinho.service.js';
import { readPatinhoCatalog } from '../services/patinho-catalog.js';
import { createRateLimiter } from '../http/rate-limit.js';
import { AppError } from '../lib/errors.js';
import { clubCatalog } from '../models/match-inventory.js';
import { clubDay } from '../lib/business-rules.js';
import { shopImageService } from '../services/shop-image.service.js';
import { shopImageUploadSchema } from '../validators/shop-images.js';

const coverInput = patinhoArticleInput.omit({ revision: true }).extend({ style: z.string().trim().max(800).optional() });
const period = z.enum(['today', 'week', 'all']);

export async function ticketReport(client, tenantSlug, range, now = new Date()) {
  const start = new Date(`${clubDay(now)}T00:00:00-03:00`);
  if (range === 'week') start.setUTCDate(start.getUTCDate() - 6);
  const date = { ...(range !== 'all' && { gte: start }), lte: now };
  const match = clubCatalog(tenantSlug);
  const counter = { partida: { estadio: { tenant: { slug: tenantSlug, active: true } } } };
  return client.$transaction(async tx => {
    const online = await tx.ticket.aggregate({ where: { match, createdAt: date, deletedAt: null,
      status: { in: ['ISSUED', 'USED'] } }, _sum: { quantity: true, usedQuantity: true, voidedQuantity: true } });
    const admissions = await tx.ingressoV1.groupBy({ by: ['status'], where: { ...counter, criadoEm: date, deletedAt: null,
      status: { in: ['VENDIDO', 'UTILIZADO'] } }, _count: { _all: true } });
    const totals = await tx.ticketPayment.aggregate({ where: { ticket: { match, deletedAt: null, createdAt: date } },
      _sum: { amountCents: true, refundedCents: true } });
    const paidAtCounter = await tx.pedidoIngressoV1.aggregate({ where: { ...counter, criadoEm: date, statusPagamento: 'PAGO',
      ingressos: { some: { deletedAt: null } } }, _sum: { valorTotalCentavos: true } });
    return { range, onlineIssued: Math.max(0, (online._sum.quantity ?? 0) - (online._sum.voidedQuantity ?? 0)),
      onlineUsed: online._sum.usedQuantity ?? 0,
      counterIssued: admissions.reduce((count, row) => count + row._count._all, 0),
      counterUsed: admissions.find(row => row.status === 'UTILIZADO')?._count._all ?? 0,
      onlineGrossCents: totals._sum.amountCents ?? 0, onlineRefundedCents: totals._sum.refundedCents ?? 0,
      counterPaidCents: paidAtCounter._sum.valorTotalCentavos ?? 0,
    };
  }, { isolationLevel: 'RepeatableRead' });
}

export function createPatinhoController(service) {
  const fanLimit = createRateLimiter({ max: 16, windowMs: 5 * 60000 });
  const adminLimit = createRateLimiter({ max: 25, windowMs: 5 * 60000 });
  const publicBudget = createRateLimiter({ max: 400, windowMs: 60 * 60000 });
  const staffBudget = createRateLimiter({ max: 120, windowMs: 60 * 60000 });
  const coverBudget = createRateLimiter({ max: 8, windowMs: 60 * 60000 });
  const coverJobs = new Map();

  async function chat({ req, user, body, url }, admin) {
    const allowed = admin ? adminLimit(user.id) : fanLimit(req.ip || req.socket.remoteAddress || 'unknown');
    if (!allowed || !(admin ? staffBudget : publicBudget)('all')) throw new AppError(429, 'PATINHO_LIMIT', 'Muitas perguntas seguidas. Aguarde alguns minutos.');
    const signedIn = !admin && !!user?.active && ['USER', 'ADMIN'].includes(user.role);
    const checkoutEnabled = !admin && url?.searchParams.get('checkout') === '1';
    const matchCardsEnabled = !admin && url?.searchParams.get('matchCards') === '1';
    return { data: await service.chat(body, admin, { signedIn, checkoutEnabled, matchCardsEnabled }) };
  }

  return {
    status: async () => ({ data: { enabled: service.enabled } }),
    guide: input => chat(input, false),
    admin: input => chat(input, true),
    article: async ({ user, body }) => {
      if (!adminLimit(user.id) || !staffBudget('all')) throw new AppError(429, 'PATINHO_LIMIT', 'Aguarde alguns minutos antes de preparar outra notícia.');
      return { data: await service.article(body) };
    },
    productStock: async ({ user, body }) => {
      if (!adminLimit(user.id) || !staffBudget('all')) throw new AppError(429, 'PATINHO_LIMIT', 'Aguarde alguns minutos antes de interpretar outro estoque.');
      return { data: await service.productStock(body) };
    },
    cover: async ({ user, body }) => {
      if (!service.enabled) throw new AppError(503, 'PATINHO_DISABLED', 'O Patinho ainda está sendo preparado.');
      const fields = coverInput.parse(body);
      if (!coverBudget(user.id) || !staffBudget('all')) throw new AppError(429, 'PATINHO_IMAGE_LIMIT', 'Aguarde antes de gerar outra capa.');
      const now = Date.now();
      for (const [id, job] of coverJobs) if (job.expiresAt <= now) coverJobs.delete(id);
      const id = randomUUID();
      const job = { actor: user.id, expiresAt: now + 10 * 60000, result: { state: 'pending' } };
      coverJobs.set(id, job);
      void generatePatinhoCover({ apiKey: env.OPENAI_API_KEY, model: env.OPENAI_ASSISTANT_IMAGE_MODEL, ...fields })
        .then(image => shopImageService.upload(user.id, shopImageUploadSchema.parse(image)))
        .then(({ url }) => { job.result = { state: 'ready', url }; })
        .catch(() => { job.result = { state: 'failed' }; });
      return { status: 202, data: { id } };
    },
    coverStatus: async ({ user, url }) => {
      const job = coverJobs.get(z.uuid().parse(url.searchParams.get('id')));
      if (!job || job.actor !== user.id || job.expiresAt <= Date.now())
        throw new AppError(404, 'PATINHO_COVER_NOT_FOUND', 'A geração dessa capa expirou. Tente novamente.');
      return { data: job.result };
    },
    report: async ({ url }) => ({ data: await ticketReport(db, env.TENANT_SLUG, period.parse(url.searchParams.get('period'))) }),
  };
}

export const patinhoController = createPatinhoController(createPatinhoService({
  apiKey: env.OPENAI_API_KEY,
  model: env.OPENAI_ASSISTANT_MODEL,
  readCatalog: input => readPatinhoCatalog(db, env.TENANT_SLUG, input),
}));
