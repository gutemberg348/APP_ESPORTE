import { z } from 'zod';
import { db } from '../config/database.js';
import { env } from '../config/env.js';
import { serializable } from '../lib/business-rules.js';
import { AppError } from '../lib/errors.js';
import { createReplay } from '../lib/create-replay.js';

const pageSize = 10;
const adminPageSize = 20;
const text = (min, max) => z.string().trim().min(min).max(max);
const httpsMedia = text(1, 2048).refine(value => {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password;
  } catch { return false; }
}, 'Informe um link HTTPS direto para a mídia.');
const uploadedImage = z.string().regex(/^\/media\/shop\/upload-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\.webp$/);
const editorialImage = z.string().regex(/^\/media\/shop\/noticia-[a-z0-9-]+-[a-f0-9]{10}\.webp$/);
const imageUrl = z.union([httpsMedia, uploadedImage, editorialImage]);
const contentBlocks = z.array(z.discriminatedUnion('type', [
  z.object({ type: z.literal('paragraph'), text: text(1, 15000) }).strict(),
  z.object({ type: z.literal('heading'), text: text(1, 140) }).strict(),
  z.object({ type: z.literal('image'), url: imageUrl, caption: text(0, 250) }).strict(),
])).max(40).superRefine((blocks, ctx) => {
  if (blocks.length === 0) return;
  const body = plainText(blocks);
  if (body.length < 10 || body.length > 15000 || !blocks.some(block => block.type === 'paragraph')) {
    ctx.addIssue({ code: 'custom', message: 'Inclua pelo menos um bloco de texto. O texto total deve ter de 10 a 15.000 caracteres.' });
  }
  if (blocks.filter(block => block.type === 'image').length > 12) {
    ctx.addIssue({ code: 'custom', message: 'Adicione até 12 fotos dentro da notícia.' });
  }
});

function plainText(blocks) {
  return blocks.filter(block => block.type !== 'image').map(block => block.text).join('\n\n');
}

const fields = z.object({
  title: text(3, 100),
  summary: text(5, 180),
  body: text(10, 15000),
  contentBlocks: contentBlocks.optional(),
  imageUrl: imageUrl.nullable(),
  videoUrl: httpsMedia.nullable(),
  published: z.boolean(),
});
const hasCover = data => !data.published || Boolean(data.imageUrl || data.videoUrl);
const coverError = { message: 'Adicione uma foto ou um vídeo de capa para publicar.', path: ['imageUrl'] };
const createSchema = fields.extend({ creationKey: z.uuid().optional() }).strict().refine(hasCover, coverError);
const updateSchema = fields.extend({ version: z.number().int().positive() }).strict().refine(hasCover, coverError);
const preview = { id: true, title: true, summary: true, imageUrl: true, videoUrl: true, publishedAt: true };
const article = { ...preview, body: true, contentBlocks: true };
const adminArticle = { ...article, version: true };
const cursorSchema = z.tuple([z.iso.datetime({ precision: 3 }), z.uuid()]);
const notFound = () => new AppError(404, 'NEWS_NOT_FOUND', 'Notícia não encontrada.');

export function createNewsController(client, tenantSlug) {
  const publicWhere = () => ({ tenantSlug, publishedAt: { lte: new Date() } });

  async function save(user, input, id) {
    const { published, version, contentBlocks: blocks, creationKey, ...data } = (id ? updateSchema : createSchema).parse(input);
    const action = id ? 'NEWS_UPDATED' : 'NEWS_CREATED';
    const replay = createReplay(creationKey, user.id, action, { ...data, blocks, published });
    const readCreated = (tx, previousId) => tx.newsArticle.findFirstOrThrow({ where: { id: previousId, tenantSlug }, select: adminArticle });
    if (blocks?.length) data.body = plainText(blocks);
    return serializable(client, async tx => {
      const previousId = await replay?.find(tx);
      if (previousId) return readCreated(tx, previousId);
      const before = id ? await tx.newsArticle.findFirst({ where: { id, tenantSlug }, select: { publishedAt: true, body: true } }) : null;
      if (id && !before) throw notFound();
      const publishedAt = published ? before?.publishedAt || new Date() : null;
      const content = blocks ?? (before?.body === data.body ? undefined : []);
      const values = { ...data, publishedAt, ...(content !== undefined && { contentBlocks: content }) };
      let saved;
      if (id) {
        const result = await tx.newsArticle.updateMany({ where: { id, tenantSlug, version }, data: { ...values, version: { increment: 1 } } });
        if (!result.count) throw new AppError(409, 'NEWS_CHANGED', 'A notícia mudou. Reabra a edição antes de salvar.');
        saved = await tx.newsArticle.findUnique({ where: { id }, select: adminArticle });
      } else {
        saved = await tx.newsArticle.create({ data: { ...values, tenantSlug }, select: adminArticle });
      }
      const details = { title: saved.title, published };
      await tx.auditLog.create({ data: replay?.log(saved.id, details) ?? { actorId: user.id, action, entityId: saved.id, details } });
      return saved;
    }).catch(async error => {
      if (error.code === 'P2002' && replay) {
        const previousId = await replay.find(client);
        if (previousId) return readCreated(client, previousId);
      }
      throw error;
    });
  }

  return {
    async list({ url }) {
      const raw = url.searchParams.get('after');
      const after = raw ? cursorSchema.parse(raw.split(',')) : null;
      const rows = await client.newsArticle.findMany({
        where: { ...publicWhere(), ...(after && {
          OR: [{ publishedAt: { lt: new Date(after[0]) } }, { publishedAt: new Date(after[0]), id: { lt: after[1] } }],
        }) },
        select: preview, orderBy: [{ publishedAt: 'desc' }, { id: 'desc' }], take: pageSize + 1,
      });
      const items = rows.slice(0, pageSize);
      const last = items.at(-1);
      return { data: { items, next: rows.length > pageSize ? [last.publishedAt.toISOString(), last.id].join(',') : null } };
    },
    async read({ req }) {
      const id = z.uuid().safeParse(req.params.id);
      if (!id.success) throw notFound();
      const item = await client.newsArticle.findFirst({ where: { ...publicWhere(), id: id.data }, select: article });
      if (!item) throw notFound();
      return { data: item };
    },
    async adminList({ url }) {
      const page = z.coerce.number().int().min(1).max(100000).parse(url.searchParams.get('page') ?? '1');
      const rows = await client.newsArticle.findMany({
        where: { tenantSlug }, select: adminArticle, orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * adminPageSize, take: adminPageSize + 1,
      });
      return { data: { items: rows.slice(0, adminPageSize), hasNext: rows.length > adminPageSize } };
    },
    create: async ({ user, body }) => ({ status: 201, data: await save(user, body) }),
    update: async ({ req, user, body }) => ({ data: await save(user, body, z.uuid().parse(req.params.id)) }),
  };
}

export const newsController = createNewsController(db, env.TENANT_SLUG);
