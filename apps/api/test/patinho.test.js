import assert from 'node:assert/strict';
import test from 'node:test';
import { createPatinhoService, generatePatinhoCover } from '../src/services/patinho.service.js';
import { createPatinhoController } from '../src/controllers/patinho.controller.js';
import { createApp } from '../src/http/app.js';
import { routes } from '../src/routes/index.js';
import { inject } from './helpers/inject.js';

const requestBody = { message: 'Quero cadastrar uma notícia', history: [] };
const news = { type: 'news', title: 'Jogo no domingo', summary: 'Confira os dados do próximo jogo.', body: 'O clube confirmou que o próximo jogo será no domingo.' };
const completed = data => Response.json({ status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(data) }] }] });

test('the public guide sends only public knowledge and rejects an action from the provider', async () => {
  let response = { message: 'Abra a Central de Ingressos.' };
  const service = createPatinhoService({ apiKey: 'fake-key', model: 'gpt-6-luna',
    load: async folder => { assert.equal(folder, 'publico'); return ['# Ingressos\nConteúdo público']; },
    fetcher: async (url, options) => {
      assert.equal(url, 'https://api.openai.com/v1/responses');
      assert.equal(options.headers.Authorization, 'Bearer fake-key');
      const body = JSON.parse(options.body);
      assert.equal(body.model, 'gpt-6-luna');
      assert.equal(body.store, false);
      assert.equal(body.text.format.schema.properties.action, undefined);
      const input = JSON.stringify(body.input);
      assert.match(input, /Conteúdo público/);
      assert.doesNotMatch(input, /usuario@example\.test|111\.111\.111-11/);
      return completed(response);
    },
  });
  const input = { message: 'Como comprar? usuario@example.test 111.111.111-11', history: [] };
  assert.deepEqual(await service.chat(input, false), response);
  response = { message: 'Rascunho', action: news };
  await assert.rejects(service.chat(input, false), { code: 'PATINHO_UNAVAILABLE' });
});

test('the administration recognizes a workflow and drafts only the supplied facts', async () => {
  const service = createPatinhoService({ apiKey: 'fake-key', model: 'gpt-6-luna',
    load: async folder => [`# Instruções\n${folder}`],
    fetcher: async (_url, options) => {
      const body = JSON.parse(options.body);
      if (body.text.format.schema.properties.action) {
        assert.match(body.input[0].content, /\nadmin/);
        return completed({ message: 'Vamos preparar a notícia.', action: 'news' });
      }
      assert.equal(JSON.parse(body.input[0].content).subject, 'O jogo será no domingo.');
      return completed({ summary: news.summary, body: news.body });
    },
  });
  assert.deepEqual(await service.chat(requestBody, true), { message: 'Vamos preparar a notícia.', action: 'news' });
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
