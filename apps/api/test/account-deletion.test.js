import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/client/index.js';
import { deleteSupporterAccount } from '../src/models/account-deletion.store.js';
import { createShopStore } from '../src/models/shop.store.js';
import { AppError } from '../src/lib/errors.js';
import { createApp } from '../src/http/app.js';
import { routes } from '../src/routes/index.js';
import { inject } from './helpers/inject.js';

test('privacy policy is a public page and deletion requires authentication and confirmation', async () => {
  const app = createApp({
    routes: routes.filter(route => ['/v1/privacy', '/v1/auth/account'].includes(route.path)),
    authenticate: async token => {
      if (!token) throw new AppError(401, 'UNAUTHORIZED', 'Entre novamente.');
      return { user: { id: randomUUID(), role: 'USER', active: true }, sessionId: randomUUID() };
    },
    logger: { info() {}, error() {} },
  });
  const policy = await inject(app, '/v1/privacy');
  assert.equal(policy.status, 200);
  assert.match((await policy.text()), /Excluir minha conta/);
  const deletion = { method: 'DELETE', headers: { 'content-type': 'application/json' }, body: '{}' };
  assert.equal((await inject(app, '/v1/auth/account', deletion)).status, 401);
  deletion.headers.authorization = 'Bearer test.token.value';
  assert.equal((await inject(app, '/v1/auth/account', deletion)).status, 422);
});

test('account deletion removes access and account data while retaining receipts and open deliveries', { timeout: 120000 }, async t => {
  const pg = await PGlite.create();
  const migrations = new URL('../prisma/migrations/', import.meta.url);
  const folders = (await readdir(migrations, { withFileTypes: true })).filter(item => item.isDirectory()).map(item => item.name).sort();
  for (const folder of folders) await pg.exec(await readFile(new URL(`${folder}/migration.sql`, migrations), 'utf8'));
  const socket = new PGLiteSocketServer({ db: pg, host: '127.0.0.1', port: 0, maxConnections: 1 });
  await socket.start();
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: `postgresql://postgres:postgres@${socket.getServerConn()}/postgres`, max: 1 }) });
  t.after(async () => { await db.$disconnect(); await socket.stop(); await pg.close(); });

  const now = new Date();
  const expiresAt = new Date(now.getTime() + 60 * 60_000);
  const email = 'torcedor@example.com';
  const user = await db.user.create({ data: { name: 'Torcedor', email, passwordHash: 'test', city: 'Patos', purchaseDocument: { create: { cpf: '52998224725' } } } });
  const userId = user.id;
  const admin = await db.user.create({ data: { name: 'Admin', email: 'admin@example.com', passwordHash: 'test', role: 'ADMIN' } });
  const oldSession = await db.session.create({ data: { userId, expiresAt, createdAt: new Date(now.getTime() - 20 * 60_000), tokenHash: randomUUID() } });
  const session = await db.session.create({ data: { userId, expiresAt, tokenHash: randomUUID(), refreshTokens: { create: { expiresAt, tokenHash: randomUUID() } } } });
  await assert.rejects(deleteSupporterAccount(db, { userId, sessionId: oldSession.id }, now), { code: 'ACCOUNT_DELETE_REAUTH' });
  await assert.rejects(deleteSupporterAccount(db, { userId: admin.id, sessionId: session.id }, now), { code: 'SUPPORTER_ACCOUNT_REQUIRED' });
  await db.socialIdentity.create({ data: { userId, provider: 'google', subject: 'google-test' } });
  const match = await db.match.create({
    data: {
      slug: randomUUID(), homeTeam: 'Esporte', awayTeam: 'Visitante', stadium: 'Estádio', competition: 'Teste', startsAt: expiresAt,
      sectors: { create: { name: 'Arquibancada', capacity: 10, priceCents: 1000 } },
    },
    include: { sectors: true },
  });
  const ticket = await db.ticket.create({ data: {
    userId, purchaseDocumentId: userId, matchId: match.id, sectorId: match.sectors[0].id,
    priceCents: 1000, status: 'ISSUED', entryToken: randomUUID(),
    payment: { create: { method: 'MANUAL', amountCents: 1000, reference: randomUUID() } },
    accessCodes: { create: { codeHash: randomUUID(), scanId: randomUUID(), entryVersion: 0, expiresAt } },
  } });
  const orderData = {
    userId, requestHash: 'a'.repeat(64), recipient: user.name, phone: '83999999999', address: { city: 'Patos' },
    deliveryMethod: 'PICKUP', shippingName: 'Retirada', shippingService: 'pickup', shippingDays: 0, subtotalCents: 1000, shippingCents: 0, totalCents: 1000, expiresAt,
  };
  const pending = await db.shopOrder.create({ data: { ...orderData, requestKey: randomUUID(), paymentIntent: { create: {
    environment: 'sandbox', generation: randomUUID(), amountCents: 1000, snapshot: { userId }, expiresAt, pixPayload: 'test-pix',
  } } } });
  const paid = await db.shopOrder.create({ data: { ...orderData, requestKey: randomUUID(), status: 'READY', payment: { create: { method: 'MANUAL', amountCents: 1000, reference: randomUUID() } } } });
  await deleteSupporterAccount(db, { userId, sessionId: session.id }, now);
  await deleteSupporterAccount(db, { userId, sessionId: session.id }, now);

  const removed = await db.user.findUniqueOrThrow({ where: { id: userId } });
  assert.equal(removed.active, false);
  assert.equal(removed.accountDeletedAt.toISOString(), now.toISOString());
  assert.equal(removed.city, '');
  assert.equal(removed.passwordHash, '');
  assert.equal(await db.user.findUnique({ where: { email } }), null);
  assert.equal(await db.session.count({ where: { userId } }), 0);
  assert.equal(await db.refreshToken.count(), 0);
  assert.equal(await db.purchaseDocument.count({ where: { userId } }), 0);
  assert.equal(await db.socialIdentity.count({ where: { userId } }), 0);
  assert.equal(await db.auditLog.count({ where: { actorId: userId, action: 'SUPPORTER_ACCOUNT_DELETED' } }), 1);
  const receipt = await db.ticket.findUniqueOrThrow({ where: { id: ticket.id }, include: { payment: true, accessCodes: true } });
  assert.equal(receipt.payment.amountCents, 1000);
  assert.equal(receipt.purchaseDocumentId, null);
  assert.equal(receipt.entryToken, null);
  assert.equal(receipt.entryVersion, 1);
  assert.equal(receipt.accessCodes.length, 0);

  const canceled = await db.shopOrder.findUniqueOrThrow({ where: { id: pending.id }, include: { paymentIntent: true } });
  assert.equal(canceled.status, 'CANCELED');
  assert.deepEqual(canceled.address, {});
  assert.ok(canceled.paymentIntent.cancelRequestedAt);
  const open = await db.shopOrder.findUniqueOrThrow({ where: { id: paid.id } });
  assert.deepEqual(open.address, orderData.address);
  const shop = createShopStore(db);
  const completed = await shop.fulfill(admin.id, { orderId: paid.id, version: open.version, status: 'DELIVERED', notes: '', reason: 'Entregue' });
  assert.deepEqual(completed.address, {});
  assert.equal(completed.payment.amountCents, 1000);
  await assert.rejects(pg.query('UPDATE "User" SET "active" = TRUE WHERE "id" = $1', [userId]), /user_deleted_account_inactive/);
});
