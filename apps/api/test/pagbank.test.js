import assert from 'node:assert/strict';
import { generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/client/index.js';
import { routes } from '../src/routes/index.js';
import { createApp } from '../src/http/app.js';
import { inject } from './helpers/inject.js';
import { createPagBankAccounts } from '../src/models/pagbank-accounts.js';
import { createPagBankClient } from '../src/payments/pagbank/client.js';
import { createPagBankPix } from '../src/payments/pagbank/pix.js';
import { createBankPixStore } from '../src/models/sicredi.store.js';
import { createTicketCheckoutStore } from '../src/models/ticket-checkout.store.js';
import { assertTicketPaid } from '../src/lib/ticket-rules.js';
import { rulesForSettings } from '../src/lib/ticket-finance.js';
import { createFinanceStore } from '../src/models/finance.store.js';
import { createWithdrawalStore } from '../src/models/withdrawal.store.js';

test('PagBank settings routes protect credentials and hide the secret from the club role', async () => {
  const sensitive = routes.filter(route => route.path.startsWith('/v1/admin/pagbank'));
  assert.ok(sensitive.every(route => route.private && route.admin));
  const reveal = sensitive.find(route => route.path.endsWith('/reveal'));
  const app = createApp({ routes: [reveal], authenticate: async () => ({ user: { id: randomUUID(), role: 'ADMIN', active: true } }), logger: { info() {}, error() {} } });
  assert.equal((await inject(app, reveal.path, { method: 'POST', headers: { authorization: 'Bearer club.local.test' } })).status, 403);
});

test('PagBank account isolation, signed notifications, Pix settlement and refunds on isolated PostgreSQL', { timeout: 120000 }, async t => {
  const pg = await PGlite.create();
  const migrations = new URL('../prisma/migrations/', import.meta.url);
  const folders = (await readdir(migrations, { withFileTypes: true })).filter(row => row.isDirectory()).sort((a, b) => a.name.localeCompare(b.name));
  for (const folder of folders) await pg.exec(await readFile(new URL(`${folder.name}/migration.sql`, migrations), 'utf8'));
  const socket = new PGLiteSocketServer({ db: pg, port: 0, host: '127.0.0.1', maxConnections: 1 });
  await socket.start();
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: `postgresql://postgres:postgres@${socket.getServerConn()}/postgres`, max: 1 }) });
  t.after(async () => { await db.$disconnect(); await socket.stop(); await pg.close(); });
  const settings = { PAYMENT_MODE: 'pagbank', TENANT_SLUG: 'nacional-patos', PAGBANK_ENV: 'sandbox', PAGBANK_DATA_SECRET: 'a'.repeat(64), PAGBANK_PUBLIC_API_ORIGIN: 'https://api.example.test' };
  let time = new Date();
  const now = () => time;
  const firstToken = 'seller-token-a', nextToken = 'seller-token-b', clientSecret = 'application-secret-local', applicationToken = 'application-token-local';
  const orders = new Map(), calls = [], posted = new Set();
  const keys = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const publicKey = keys.publicKey.export({ format: 'der', type: 'spki' }).toString('base64');
  let loseCreateResponse = false;
  const api = createPagBankClient('sandbox', { fetcher: async (target, input) => {
    const url = new URL(target), body = input.body ? JSON.parse(input.body) : null;
    const headers = new Headers(input.headers), token = headers.get('authorization')?.slice(7);
    const key = headers.get('x-idempotency-key');
    assert.equal(url.origin, 'https://sandbox.api.pagseguro.com');
    calls.push({ path: url.pathname, token, key });
    if (url.pathname === '/public-keys/webhook') return Response.json({ public_key: publicKey });
    if (url.pathname.startsWith('/oauth2/')) {
      assert.equal(token, applicationToken);
      assert.equal(headers.get('x_client_secret'), clientSecret);
      if (url.pathname.endsWith('/token')) {
        assert.equal(body.redirect_uri, 'https://api.example.test/v1/payments/pagbank/connect/callback');
        return Response.json({ access_token: 'delegated-first', refresh_token: 'refresh-first', expires_in: 90, account_id: 'ACCO_TEST' });
      }
      assert.equal(body.refresh_token, 'refresh-first');
      return Response.json({ access_token: 'delegated-next', refresh_token: 'refresh-next', expires_in: 90, account_id: 'ACCO_TEST' });
    }
    if (url.pathname === '/orders' && input.method === 'POST') {
      assert.equal(key, body.reference_id);
      assert.equal(body.customer.tax_id, '52998224725');
      assert.ok(body.notification_urls[0].startsWith('https://api.example.test/v1/payments/webhooks/pagbank/'));
      const existing = [...orders.values()].find(row => row.reference_id === key);
      if (existing) return Response.json(existing);
      posted.add(key);
      const amount = body.charges[0].amount.value;
      const saved = { id: `ORDE_${randomUUID()}`, reference_id: key, token, charges: [{ id: `CHAR_${randomUUID()}`, reference_id: key, status: 'WAITING',
        payment_method: body.charges[0].payment_method, amount: { value: amount, currency: 'BRL', summary: { total: amount, paid: 0, refunded: 0 } }, qr_code: { text: '000201TEST' },
      }] };
      orders.set(saved.id, saved);
      if (loseCreateResponse) { loseCreateResponse = false; throw Error('lost create response'); }
      return Response.json(saved, { status: 201 });
    }
    const remote = orders.get(url.pathname.split('/').at(-1));
    if (remote) { assert.equal(token, remote.token); return Response.json(remote); }
    const refund = [...orders.values()].find(row => url.pathname === `/charges/${row.charges[0].id}/cancel`);
    assert.ok(refund);
    assert.equal(token, refund.token);
    assert.ok(key);
    refund.charges[0].amount.summary.refunded += body.amount.value;
    refund.charges[0].status = 'CANCELED';
    return Response.json(refund.charges[0]);
  } });
  const accounts = createPagBankAccounts(db, settings, { api, now });
  const pagbank = createPagBankPix(db, settings, accounts, { api });
  const store = createBankPixStore(db, { settings, pagbank, now });
  const club = await db.user.create({ data: { name: 'Clube', email: 'club-pgb@test.local', passwordHash: 'test', role: 'ADMIN' } });
  const owner = await db.user.create({ data: { name: 'Empresa', email: 'master-pgb@test.local', passwordHash: 'test', role: 'OWNER' } });
  const buyer = await db.user.create({ data: { name: 'Torcedor', email: 'fan-pgb@test.local', passwordHash: 'test', purchaseDocument: { create: { cpf: '52998224725' } } } });
  const match = await db.match.create({ data: { slug: randomUUID(), homeTeam: 'Esporte', awayTeam: 'Visitante', stadium: 'Teste', competition: 'Teste', published: true,
    startsAt: new Date(now().getTime() + 86400000), sectors: { create: { name: 'Arquibancada', capacity: 100, priceCents: 1500 } } }, include: { sectors: true } });
  const checkout = createTicketCheckoutStore(db, { now });
  const finance = createFinanceStore(db, { now, directClubReceipts: true });
  const withdrawals = createWithdrawalStore(db, { now, directClubReceipts: true });
  const { id: configId, updatedAt, ...config } = await finance.settings();
  const channelRules = rulesForSettings(config);
  await finance.saveSettings(owner.id, { ...config, channelRules: {
    ...channelRules, ONLINE: { ...channelRules.ONLINE, mode: 'FIXED', value: 50 },
  } });
  async function purchase() {
    const ticket = await checkout.reserve(buyer.id, { matchId: match.id, sectorId: match.sectors[0].id, quantity: 3 });
    const intent = await store.ticketPix(buyer.id, ticket.id);
    return { ticket, intent };
  }
  assert.equal((await store.profile()).enabled, false);
  const clientId = randomUUID();
  const saved = await accounts.save(club.id, { version: 0, clientId, clientSecret, applicationToken, sellerToken: firstToken });
  assert.equal(saved.hasClientSecret, true);
  assert.ok(!JSON.stringify(saved).includes(clientSecret) && !JSON.stringify(saved).includes(firstToken));
  await assert.rejects(accounts.reveal(club), { code: 'OWNER_REQUIRED' });
  assert.deepEqual(await accounts.reveal(owner), { clientId, clientSecret });
  assert.equal((await createPagBankAccounts(db, { ...settings, TENANT_SLUG: 'other-club' }, { api }).status()).method, null);
  assert.ok(!(await db.pagBankSetting.findFirst()).applicationEncrypted.includes(clientSecret));

  const { ticket, intent } = await purchase();
  await accounts.save(owner.id, { version: saved.version, sellerToken: nextToken });
  loseCreateResponse = true;
  await store.process(intent.id);
  assert.equal((await store.ownIntent(buyer.id, intent.id)).failureCode, 'PAGBANK_UNREACHABLE');
  await store.process(intent.id);
  const queued = await db.gatewayIntent.findUniqueOrThrow({ where: { id: intent.id } });
  assert.equal(queued.state, 'PENDING');
  assert.equal(queued.pixPayload, '000201TEST');
  assert.equal(queued.snapshot.customerEncrypted, undefined);
  assert.equal(posted.size, 1);
  assert.ok(calls.filter(call => call.key === queued.providerReference).every(call => call.token === firstToken));
  const remote = orders.get(queued.providerResourceId), charge = remote.charges[0];
  const original = Buffer.from(JSON.stringify({ id: remote.id, status: 'PAID' }, null, 2));
  const signature = sign('sha256', original, keys.privateKey).toString('base64');
  await assert.rejects(pagbank.webhook(intent.id, Buffer.concat([original, Buffer.from(' ')]), { signature }), { code: 'PAGBANK_WEBHOOK_UNAUTHORIZED' });
  await pagbank.webhook(intent.id, original, { signature });
  await pagbank.webhook(intent.id, original, { signature });
  assert.equal(await db.gatewayWebhook.count({ where: { provider: 'pagbank' } }), 1);
  await store.process(intent.id);
  assert.equal(await db.ticketPayment.count({ where: { ticketId: ticket.id } }), 0);
  charge.status = 'PAID'; charge.paid_at = now().toISOString();
  charge.payment_method.pix.end_to_end_id = `E${'1'.repeat(31)}`;
  charge.amount.summary.paid = intent.amountCents;
  await Promise.all([store.process(intent.id), store.process(intent.id)]);
  const issued = await db.ticket.findUniqueOrThrow({ where: { id: ticket.id }, include: { payment: true, user: true } });
  assertTicketPaid(issued);
  assert.equal(issued.payment.method, 'PAGBANK');
  assert.equal((await db.ticketFinancial.findUniqueOrThrow({ where: { paymentId: issued.payment.id } })).heldByClub, true);
  const balance = await withdrawals.summary();
  assert.equal(balance.directClubReceipts, true);
  assert.equal(balance.grossReceivedByClubCents, 4500);
  assert.equal(balance.clubShareOnReceiptsCents, 4450);
  assert.equal(balance.companyDueCents, 50);
  assert.equal(balance.availableToRequestCents, 0);
  assert.equal(balance.nextRequestDate, null);
  await assert.rejects(withdrawals.create(club.id, { requestKey: randomUUID() }), { code: 'WITHDRAWAL_DIRECT_RECEIPT' });
  const transfer = {
    amountCents: 20, expectedBalanceCents: 50, requestKey: randomUUID(),
    reference: randomUUID(), transferredAt: now().toISOString(), notes: '', transferVerified: true,
  };
  await assert.rejects(finance.recordCompanyTransfer(owner.id, { ...transfer, amountCents: 51 }), { code: 'PAYOUT_OVER_BALANCE' });
  const recorded = await finance.recordCompanyTransfer(owner.id, transfer);
  assert.equal(recorded.direction, 'TO_COMPANY');
  assert.equal((await finance.recordCompanyTransfer(owner.id, transfer)).id, recorded.id);
  const paid = await finance.summary();
  assert.equal(paid.companyDueCents, 30);
  assert.equal(paid.totalPaidToCompanyCents, 20);
  assert.equal(paid.totalSentCents, 0);
  assert.equal(paid.lastPayout, null);
  await store.requestRefund(owner.id, intent.id, 'Estorno aprovado para o teste.');
  assert.equal((await finance.summary()).companyCollectibleCents, 0);
  await store.process(intent.id);
  assert.equal((await store.ownIntent(buyer.id, intent.id)).state, 'REFUNDED');
  const refunded = await finance.summary();
  assert.equal(refunded.companyDueCents, 0);
  assert.equal(refunded.outstandingCents, 20);
  assert.equal(refunded.clubRefundedCents, 4500);
  await finance.voidPayout(owner.id, { id: recorded.id, reason: 'Lançamento de teste' });
  assert.equal((await finance.summary()).outstandingCents, 0);

  const started = await accounts.start(club.id);
  const state = new URL(started.authorizationUrl).searchParams.get('state');
  await accounts.complete(state, 'test-code');
  await assert.rejects(accounts.complete(state, 'test-code'), { code: 'PAGBANK_STATE_INVALID' });
  const configured = await db.pagBankSetting.findFirstOrThrow();
  assert.equal((await accounts.credentials(configured.activeAccountId)).accessToken, 'delegated-first');
  time = new Date(time.getTime() + 31000);
  assert.equal((await accounts.credentials(configured.activeAccountId)).accessToken, 'delegated-next');
});
