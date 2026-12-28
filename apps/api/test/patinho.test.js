import assert from 'node:assert/strict';
import test from 'node:test';
import { createPatinhoService, generatePatinhoCover } from '../src/services/patinho.service.js';
import { createPatinhoController } from '../src/controllers/patinho.controller.js';
import { readPatinhoCatalog } from '../src/services/patinho-catalog.js';
import { createApp } from '../src/http/app.js';
import { routes } from '../src/routes/index.js';
import { inject } from './helpers/inject.js';

const requestBody = { message: 'Quero cadastrar uma notícia', history: [] };
const news = { type: 'news', title: 'Jogo no domingo', summary: 'Confira os dados do próximo jogo.', body: 'O clube confirmou que o próximo jogo será no domingo.' };
const completed = data => Response.json({
  status: 'completed',
  output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify('shortcuts' in data ? { ticketQuantity: null, ...data } : data) }] }],
});

test('the public guide sends only public knowledge and maps shortcuts to trusted records', async () => {
  const message = 'Abra a Central de Ingressos.';
  let response = { message, shortcuts: ['tickets', 'match-1', 'match-40', 'https://fake.invalid'], suggestedReplies: [] };
  const match = { id: 'server-match-id', homeTeam: 'Esporte', awayTeam: 'Visitante', stadium: 'Estádio', startsAt: '2027-01-02T19:00:00Z' };
  const service = createPatinhoService({ apiKey: 'fake-key', model: 'gpt-6-luna',
    load: async folder => { assert.equal(folder, 'publico'); return ['# Ingressos\nConteúdo público']; },
    readCatalog: async ({ signedIn, message: input }) => {
      assert.equal(signedIn, false);
      assert.doesNotMatch(input, /usuario@example\.test|111\.111\.111-11/);
      return { matches: [match] };
    },
    fetcher: async (url, options) => {
      assert.equal(url, 'https://api.openai.com/v1/responses');
      assert.equal(options.headers.Authorization, 'Bearer fake-key');
      const body = JSON.parse(options.body);
      assert.equal(body.model, 'gpt-6-luna');
      assert.equal(body.store, false);
      assert.equal(body.text.format.schema.properties.action, undefined);
      const input = JSON.stringify(body.input);
      assert.match(input, /Conteúdo público/);
      assert.match(input, /match-1/);
      assert.doesNotMatch(input, /server-match-id/);
      assert.doesNotMatch(input, /usuario@example\.test|111\.111\.111-11/);
      return completed(response);
    },
  });
  const input = { message: 'Como comprar? usuario@example.test 111.111.111-11', history: [] };
  const result = await service.chat(input, false);
  assert.equal(result.message, message);
  assert.deepEqual(result.links.map(link => link.destination), [{ kind: 'tickets' }, { kind: 'match', id: match.id }]);
  response = { message: 'Rascunho', action: news, shortcuts: [], suggestedReplies: [] };
  await assert.rejects(service.chat(input, false), { code: 'PATINHO_UNAVAILABLE' });
});

test('free questions, short clarifications and confirmed replies use the same guide conversation', async () => {
  const calls = [];
  const replies = [
    { message: 'Você quer comprar ou encontrar um ingresso que já comprou?', suggestedReplies: ['Quero comprar', 'Já comprei', 'Já comprei'], shortcuts: [] },
    { message: 'Abra Meus ingressos para encontrar o pedido.', suggestedReplies: [], shortcuts: ['orders'] },
    { message: 'Passe água quente pelo café moído usando um filtro.', suggestedReplies: [], shortcuts: [] },
  ];
  const service = createPatinhoService({ apiKey: 'fake', model: 'gpt-6-luna', load: async () => [],
    fetcher: async (_url, options) => {
      calls.push(JSON.parse(options.body));
      return completed(replies[calls.length - 1]);
    },
  });
  const first = await service.chat({ message: 'ingrso?', history: [] }, false);
  assert.deepEqual(first, { message: replies[0].message, suggestedReplies: ['Quero comprar', 'Já comprei'], links: [] });
  const history = [{ role: 'user', content: 'ingrso?' }, { role: 'assistant', content: first.message }];
  const followUp = await service.chat({ message: 'Já comprei', history }, false);
  assert.deepEqual(followUp.links.map(link => link.destination), [{ kind: 'orders' }]);
  assert.deepEqual(followUp.suggestedReplies, []);
  assert.deepEqual(calls[1].input.slice(1), [...history, { role: 'user', content: 'Já comprei' }]);
  assert.deepEqual(await service.chat({ message: 'cm faz café em casa?', history: [] }, false),
    { message: replies[2].message, suggestedReplies: [], links: [] });
  assert.match(calls[0].instructions, /dúvidas gerais/);
  assert.match(calls[0].instructions, /faça uma pergunta curta/);
  assert.equal(calls[0].text.format.schema.properties.suggestedReplies.maxItems, 3);
});

test('compatible apps get match cards and checkout shortcuts only for open sales', async () => {
  const now = '2027-01-01T20:00:00Z';
  const open = {
    id: 'open-match', homeTeam: 'Treze', awayTeam: 'Esporte', isHome: false, competition: 'Paraibano',
    startsAt: '2027-01-02T20:00:00Z', serverTime: now,
    salesEnabled: true, stadium: 'Estádio', sectors: [{ name: 'Arquibancada', priceCents: 2000, available: 7, salesEnabled: true }],
  };
  const scheduled = { ...open, id: 'future-match', homeTeam: 'Sousa', salesOpenAt: '2027-01-02T12:00:00Z' };
  const soldOut = { ...open, id: 'sold-out', sectors: [{ ...open.sectors[0], available: 0 }] };
  const calls = [];
  const service = createPatinhoService({ apiKey: 'fake', model: 'gpt-6-luna', load: async () => [],
    readCatalog: async () => ({ matches: [open, scheduled, soldOut] }),
    fetcher: async (_url, options) => {
      calls.push(JSON.parse(options.body));
      return completed({ message: 'Confira o jogo e a compra.', shortcuts: ['match-1', 'checkout-1', 'checkout-2', 'checkout-3'], suggestedReplies: [], ticketQuantity: 2 });
    },
  });
  const input = { message: 'Quero dois ingressos para o Treze', history: [] };
  const controller = createPatinhoController(service);
  const { data: modern } = await controller.guide({
    req: { ip: '127.0.0.1' }, body: input, url: new URL('http://localhost/v1/assistant?checkout=1&matchCards=1'),
  });
  assert.deepEqual(modern.links.map(link => link.destination), [{ kind: 'match', id: open.id }, { kind: 'checkout', id: open.id, quantity: 2 }]);
  assert.deepEqual(modern.links[0].match, {
    homeTeam: 'Treze', awayTeam: 'Esporte', isHome: false, competition: 'Paraibano',
    startsAt: '2027-01-02T20:00:00.000Z', stadium: 'Estádio', sale: 'Vendas abertas', canBuy: true,
  });
  assert.deepEqual(modern.links[1].match, modern.links[0].match);
  assert.match(calls[0].instructions, /O app monta cartões/);
  const context = calls[0].input[0].content;
  assert.match(context, /Vendas abertas/);
  assert.match(context, /Vendas a partir de/);
  assert.doesNotMatch(context, /checkout-2|checkout-3|open-match/);
  const legacy = await service.chat(input, false);
  assert.deepEqual(legacy.links.map(link => link.destination), [{ kind: 'match', id: open.id }]);
  assert.equal(legacy.links[0].match, undefined);
  assert.doesNotMatch(calls[1].instructions, /O app monta cartões/);
  assert.doesNotMatch(calls[1].input[0].content, /checkout-1/);
});

test('the catalog uses published matches and only recommends active products to connected fans', async () => {
  const now = new Date('2027-01-01T12:00:00Z');
  const first = { id: 'earlier', homeTeam: 'Esporte', awayTeam: 'Aurora', stadium: 'Patos', competition: 'Estadual',
    startsAt: new Date('2027-01-02T21:00:00Z'), sectors: [{ id: 'arquibancada', capacity: 10, salesEnabled: true }] };
  const named = { ...first, id: 'named', awayTeam: 'Botafogo', startsAt: new Date('2027-01-03T21:00:00Z'), sectors: [] };
  const red = { id: 'red-product', name: 'Camisa vermelha', category: 'Camisas', priceCents: 9900, variants: [{ label: 'M' }] };
  const white = { ...red, id: 'white-product', name: 'Camisa branca' };
  let productsRead = 0;
  const client = {
    ticket: { groupBy: async () => [{ sectorId: 'arquibancada', _sum: { quantity: 3, voidedQuantity: 1 } }] },
    match: { findMany: async query => {
      assert.equal(query.where.published, true);
      assert.equal(query.where.startsAt.gt, now);
      assert.equal(query.where.OR[1].partidaV1.estadio.tenant.slug, 'club-test');
      return [first, named];
    } },
    newsArticle: { findMany: async () => [] },
    shopSettings: { findUnique: async () => ({ enabled: true, mode: 'INTERNAL' }) },
    product: { findMany: async ({ where, select }) => {
      productsRead++;
      assert.equal(where.active, true);
      assert.equal(where.archivedAt, null);
      assert.deepEqual(where.variants, { some: { active: true } });
      assert.equal(select.costCents, undefined);
      return [white, red];
    } },
    plan: { findMany: async ({ where }) => { assert.equal(where.active, true); return []; } },
  };
  const history = [{ role: 'user', content: 'Tem camisa do Esporte?' }];
  const guest = await readPatinhoCatalog(client, 'club-test', { now, signedIn: false, message: 'E o jogo do Botafogo?', history });
  assert.deepEqual(guest.matches.map(row => row.id), [named.id, first.id]);
  assert.equal(guest.matches[1].sectors[0].available, 8);
  assert.deepEqual(guest.products, []);
  assert.equal(productsRead, 0);
  const member = await readPatinhoCatalog(client, 'club-test', { now, signedIn: true, message: 'A vermelha', history });
  assert.deepEqual(member.products.map(row => row.id), ['red-product', 'white-product']);
  assert.equal(productsRead, 1);
  const onSunday = await readPatinhoCatalog(client, 'club-test', { now, signedIn: false, message: 'Jogo de domingo', history: [] });
  assert.equal(onSunday.matches[0].id, named.id);
});

test('the same guide resolves product shortcuts without exposing catalog details to guests', async () => {
  const product = { id: 'shop-verified-id', name: 'Camisa Oficial', category: 'Camisas', priceCents: 9900, variants: [{ label: 'G' }] };
  const service = createPatinhoService({ apiKey: 'fake', model: 'gpt-6-luna', load: async () => [],
    readCatalog: async ({ signedIn }) => ({ products: signedIn ? [product] : [] }),
    fetcher: async (_url, options) => {
      const { input } = JSON.parse(options.body);
      assert.doesNotMatch(input[0].content, /shop-verified-id/);
      return completed({ message: 'Confira na loja.', shortcuts: ['product-1', 'shop', 'product-1'], suggestedReplies: [] });
    },
  });
  const controller = createPatinhoController(service);
  const route = routes.find(route => route.path === '/v1/assistant' && route.method === 'POST');
  const app = createApp({ routes: [{ ...route, handler: controller.guide }], logger: { info() {}, error() {} },
    authenticate: async token => { assert.equal(token, 'valid.test.session'); return { user: { id: 'fan', role: 'USER', active: true } }; },
  });
  const headers = { 'Content-Type': 'application/json' };
  const body = JSON.stringify({ message: 'Quero ver uma camisa', history: [] });
  const guest = await inject(app, route.path, { method: 'POST', headers, body });
  const member = await inject(app, route.path, { method: 'POST', headers: { ...headers, Authorization: 'Bearer valid.test.session' }, body });
  assert.deepEqual((await guest.json()).data.links.map(link => link.destination), [{ kind: 'shop' }]);
  assert.deepEqual((await member.json()).data.links.map(link => link.destination), [{ kind: 'product', id: product.id }, { kind: 'shop' }]);
});

test('the administration recognizes a workflow and drafts only the supplied facts', async () => {
  const service = createPatinhoService({ apiKey: 'fake-key', model: 'gpt-6-luna',
    load: async folder => [`# Instruções\n${folder}`],
    fetcher: async (_url, options) => {
      const body = JSON.parse(options.body);
      if (body.text.format.schema.properties.action) {
        assert.match(body.input[0].content, /\nadmin/);
        if (body.input.at(-1).content === 'me ajuda a cadastrar') {
          return completed({ message: 'O que você quer cadastrar?', suggestedReplies: ['Produto', 'Notícia'], action: 'news' });
        }
        return completed({ message: 'Vamos preparar a notícia.', action: 'news', suggestedReplies: [] });
      }
      assert.equal(JSON.parse(body.input[0].content).subject, 'O jogo será no domingo.');
      return completed({ summary: news.summary, body: news.body });
    },
  });
  assert.deepEqual(await service.chat({ message: 'me ajuda a cadastrar', history: [] }, true),
    { message: 'O que você quer cadastrar?', suggestedReplies: ['Produto', 'Notícia'], action: null });
  assert.deepEqual(await service.chat(requestBody, true), { message: 'Vamos preparar a notícia.', action: 'news', suggestedReplies: [] });
  assert.deepEqual(await service.article({ title: news.title, subject: 'O jogo será no domingo.' }), { summary: news.summary, body: news.body });
  await assert.rejects(service.article({ title: news.title, subject: ' ' }), { name: 'ZodError' });
  await assert.rejects(service.chat({ ...requestBody, role: 'OWNER' }, true), { name: 'ZodError' });
});

test('product stock uses the configured model to structure natural language and asks for missing details', async () => {
  const variants = [{ label: 'P', initialStock: 2 }, { label: 'M', initialStock: 5 }];
  let extracted = { variants, question: null };
  const service = createPatinhoService({ apiKey: 'fake-key', model: 'gpt-6-luna',
    fetcher: async (_url, options) => {
      const body = JSON.parse(options.body);
      assert.equal(body.model, 'gpt-6-luna');
      assert.equal(body.text.format.name, 'patinho_product_stock');
      assert.deepEqual(body.text.format.schema.properties.variants.items.required, ['label', 'initialStock']);
      assert.match(body.input[0].content, /p tem 2 e m 5/);
      assert.doesNotMatch(body.input[0].content, /usuario@example\.test/);
      return completed(extracted);
    },
  });
  const input = { message: 'p tem 2 e m 5 usuario@example.test' };
  assert.deepEqual(await service.productStock(input), { variants, question: null });
  extracted = { variants: [variants[0]], question: 'Quantas unidades tem de M? Reenvie a lista completa.' };
  assert.deepEqual(await service.productStock(input), { variants: [], question: extracted.question });
  extracted = { variants: [variants[0], { label: 'p', initialStock: 3 }], question: null };
  assert.match((await service.productStock(input)).question, /cada variação uma vez/);
  extracted = { variants: [{ label: 'P', initialStock: -1 }], question: null };
  await assert.rejects(service.productStock(input), { code: 'PATINHO_UNAVAILABLE' });
  await assert.rejects(service.productStock({ message: ' ' }), { name: 'ZodError' });
});

test('ordinary members and operational staff cannot use any admin assistant route', async () => {
  const controller = createPatinhoController({ enabled: true, chat: async (_input, admin) => ({ admin }) });
  const assistantRoutes = routes.filter(item => item.path.startsWith('/v1/admin/assistant'));
  for (const role of ['USER', 'GATE', 'CASHIER', 'TICKET_SELLER', 'ADMIN', 'OWNER']) {
    const app = createApp({ routes: assistantRoutes.map(route => ({ ...route, handler: controller.admin })),
      authenticate: async () => ({ user: { id: role, role, active: true } }), logger: { info() {}, error() {} },
    });
    for (const route of assistantRoutes) {
      const reply = await inject(app, route.path, { method: route.method, ...(route.method === 'POST' && { body: JSON.stringify(requestBody) }),
        headers: { authorization: 'Bearer test', 'content-type': 'application/json' },
      });
      const allowed = ['ADMIN', 'OWNER'].includes(role);
      assert.equal(reply.status, allowed ? 200 : 403, role);
      if (allowed) assert.deepEqual((await reply.json()).data, { admin: true });
    }
  }
});

test('the generated cover uses the image service and handles provider failures without exposing details', async () => {
  const input = { apiKey: 'test-key', model: 'gpt-image-2.5-flare', title: news.title, subject: 'Partida em Patos' };
  const cover = await generatePatinhoCover({ ...input, fetcher: async (url, request) => {
    assert.equal(url, 'https://api.openai.com/v1/images/generations');
    const body = JSON.parse(request.body);
    assert.equal(body.size, '1024x1536');
    assert.equal(body.output_format, 'webp');
    assert.match(body.prompt, /Partida em Patos/);
    return Response.json({ data: [{ b64_json: 'dGVzdA==' }] });
  } });
  assert.deepEqual(cover, { mimeType: 'image/webp', base64: 'dGVzdA==' });
  await assert.rejects(generatePatinhoCover({ ...input, fetcher: async () => new Response('private upstream error', { status: 500 }) }), { code: 'PATINHO_IMAGE_UNAVAILABLE' });
});
