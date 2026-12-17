import assert from 'node:assert/strict';
import test from 'node:test';
import { readdir, readFile } from 'node:fs/promises';
import { once } from 'node:events';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/client/index.js';
import { createNewsController } from '../src/controllers/news.controller.js';
import { routes } from '../src/routes/index.js';
import { createApp } from '../src/http/app.js';
import { inject } from './helpers/inject.js';

test('public news excludes drafts and other clubs and admin edits are versioned', { timeout: 120000 }, async t => {
  const pg = await PGlite.create();
  let socket, client;
  t.after(async () => { await client?.$disconnect(); await socket?.stop(); await pg.close(); });
  const migrations = new URL('../prisma/migrations/', import.meta.url);
  const folders = (await readdir(migrations, { withFileTypes: true })).filter(item => item.isDirectory()).sort((a, b) => a.name.localeCompare(b.name));
  for (const folder of folders) await pg.exec(await readFile(new URL(folder.name + '/migration.sql', migrations), 'utf8'));
  socket = new PGLiteSocketServer({ db: pg, port: 0, host: '127.0.0.1', maxConnections: 1 });
  await socket.start();
  client = new PrismaClient({ adapter: new PrismaPg({ connectionString: 'postgresql://postgres:postgres@' + socket.getServerConn() + '/postgres', max: 1 }) });
  const controller = createNewsController(client, 'test-club');
  const realRoutes = routes.filter(route => /^\/v1\/(?:admin\/)?news(?:\/|$)/.test(route.path));
  const handlers = [controller.list, controller.read, controller.adminList, controller.create, controller.update];
  const admin = await client.user.create({ data: { name: 'Editor', email: 'editor@example.test', passwordHash: 'unused', role: 'ADMIN' } });
  const app = createApp({
    routes: realRoutes.map((route, index) => ({ ...route, handler: handlers[index] })),
    authenticate: async token => ({ user: token === 'fixture.admin.valid' ? admin : { id: 'visitor', role: 'USER', active: true } }),
    logger: { info() {}, error() {} },
  });
  const initial = await client.newsArticle.findMany({ where: { tenantSlug: 'nacional-patos' } });
  assert.equal(initial.length, 3);
  const web = app.listen(0, '127.0.0.1');
  t.after(() => web.close());
  await once(web, 'listening');
  for (const news of initial) {
    assert.ok(news.publishedAt);
    assert.equal(news.videoUrl, null);
    const cover = await fetch('http://127.0.0.1:' + web.address().port + news.imageUrl);
    assert.equal(cover.status, 200);
    assert.equal(cover.headers.get('content-type'), 'image/webp');
    assert.ok((await cover.arrayBuffer()).byteLength > 0);
  }
  const draft = { title: 'Agenda do clube', summary: 'Confira os próximos jogos', body: 'Texto completo da matéria para a torcida.', imageUrl: 'https://media.example.test/capa.jpg', videoUrl: null, published: false };
  const write = (path, method, body, role = 'admin') => inject(app, path, { method, headers: { authorization: ['Bearer fixture', role, 'valid'].join('.'), 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const responseData = async response => (await response.json()).data;

  assert.equal((await write('/v1/admin/news', 'POST', draft, 'fan')).status, 403);
  assert.equal((await write('/v1/admin/news', 'POST', { ...draft, imageUrl: null, published: true })).status, 422);
  assert.equal((await write('/v1/admin/news', 'POST', { ...draft, videoUrl: 'javascript:alert(1)' })).status, 422);
  assert.equal((await write('/v1/admin/news', 'POST', { ...draft, contentBlocks: [
    { type: 'paragraph', text: draft.body }, { type: 'image', url: 'http://media.example.test/foto.jpg', caption: '' },
  ] })).status, 422);
  const creationKey = 'a65d04c4-0d8e-4112-bfaa-435299e7f333';
  const created = await write('/v1/admin/news', 'POST', { ...draft, creationKey });
  assert.equal(created.status, 201);
  const item = await responseData(created);
  assert.equal((await responseData(await write('/v1/admin/news', 'POST', { ...draft, creationKey }))).id, item.id);
  assert.equal((await write('/v1/admin/news', 'POST', { ...draft, title: 'Outro título', creationKey })).status, 409);
  assert.deepEqual(item.contentBlocks, []);
  const detail = '/v1/news/' + item.id;
  const edit = '/v1/admin/news/' + item.id;

  await client.newsArticle.create({ data: { title: 'Outro clube', summary: draft.summary, body: draft.body, tenantSlug: 'elsewhere', publishedAt: new Date() } });
  assert.deepEqual(await responseData(await inject(app, '/v1/news')), { items: [], next: null });
  assert.equal((await inject(app, detail)).status, 404);

  const contentBlocks = [
    { type: 'paragraph', text: draft.body },
    { type: 'image', url: '/media/shop/upload-329b84a1-8945-4c58-9c75-47c05ab8b712.webp', caption: 'A torcida no estádio' },
    { type: 'heading', text: 'Próximas partidas' },
    { type: 'image', url: 'https://media.example.test/estadio.webp', caption: '' },
    { type: 'paragraph', text: 'A agenda será publicada em breve.' },
  ];
  const published = await responseData(await write(edit, 'PATCH', { ...draft, contentBlocks, version: item.version, published: true }));
  assert.ok(published.publishedAt);
  const feed = await responseData(await inject(app, '/v1/news'));
  assert.equal(feed.items[0].id, item.id);
  assert.equal(feed.items[0].body, undefined);
  assert.equal(feed.items[0].contentBlocks, undefined);
  const formatted = await responseData(await inject(app, detail));
  assert.deepEqual(formatted.contentBlocks, contentBlocks);
  assert.equal(formatted.body, `${draft.body}\n\nPróximas partidas\n\nA agenda será publicada em breve.`);
  assert.equal((await write(edit, 'PATCH', { ...draft, version: item.version, published: true })).status, 409);

  await client.newsArticle.createMany({
    data: Array.from({ length: 11 }, (_, index) => ({ tenantSlug: 'test-club', title: 'Notícia ' + index, summary: draft.summary, body: draft.body, publishedAt: new Date(published.publishedAt) })),
  });
  const first = await responseData(await inject(app, '/v1/news'));
  const second = await responseData(await inject(app, '/v1/news?after=' + encodeURIComponent(first.next)));
  assert.deepEqual([first.items.length, second.items.length, second.next], [10, 2, null]);
  assert.equal(new Set([...first.items, ...second.items].map(entry => entry.id)).size, 12);

  const unpublished = await write(edit, 'PATCH', { ...draft, body: formatted.body, version: published.version });
  assert.equal(unpublished.status, 200);
  assert.deepEqual((await responseData(unpublished)).contentBlocks, contentBlocks);
  assert.equal((await inject(app, detail)).status, 404);
  assert.equal(await client.auditLog.count({ where: { entityId: item.id } }), 3);
});
