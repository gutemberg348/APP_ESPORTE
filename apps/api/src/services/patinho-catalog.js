import { clubCatalog } from '../models/match-inventory.js';
import { withAvailability } from '../models/ticket.model.js';

const stopWords = new Set('ainda aqui gostaria como comprar comprei comigo fazer falar isso lista listar mais meu meus minha minhas mostra mostrar onde pode podem posso porque pra procure produto qual quando quanto quero queria saber sobre tamanho tem tenho vende ver voce'.split(' '));
const normalize = value => value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
const singular = word => word.length > 4 ? word.replace(/s$/u, '') : word;
const matchDay = new Intl.DateTimeFormat('pt-BR', {
  weekday: 'long', day: '2-digit', month: 'long', timeZone: 'America/Fortaleza',
});
const productTerms = { camiseta: 'camisa', camisa: 'camiseta', blusa: 'camisa', uniforme: 'camisa', agasalho: 'jaqueta' };

function searchWords(value) {
  const words = (value.toLocaleLowerCase('pt-BR').match(/[\p{L}\p{N}]{3,35}/gu) ?? [])
    .map(singular).filter(word => !stopWords.has(normalize(word)));
  return [...new Set(words)].slice(0, 12);
}

function rank(rows, describe, recent, previous) {
  const score = (row, words) => words.reduce((total, word) => total + Number(row.includes(normalize(word))), 0);
  return rows.map(row => {
    const searchable = normalize(describe(row));
    return { row, score: 2 * score(searchable, recent) + score(searchable, previous) };
  }).sort((a, b) => b.score - a.score);
}

async function findProducts(client, message, recent, previous) {
  const browse = /\b(?:loja|catalogo|mercadoria|produto|item|itens)\b/u.test(normalize(message));
  const sizes = [
    ...(message.match(/\b(?:PP|P|M|G|GG|XG|XXG)\b/gu) ?? []),
    ...[...message.matchAll(/\btamanho\s+(pp|p|m|g|gg|xg|xxg)\b/giu)].map(match => match[1]),
    ...(/^\s*(pp|p|m|g|gg|xg|xxg)[?!\s]*$/iu.test(message) ? [message.trim().replace(/[?!]+$/, '').trim()] : []),
  ];
  const expand = words => [...new Set(words.filter(word => !['loja', 'catalogo', 'mercadoria', 'item', 'iten', 'itens'].includes(normalize(word)))
    .flatMap(word => [word, normalize(word), productTerms[normalize(word)]].filter(Boolean)))];
  const currentTerms = expand(recent);
  const priorTerms = expand(previous);
  const search = [...new Set([...currentTerms, ...priorTerms])];
  if (!search.length && !browse) return [];
  const settings = await client.shopSettings.findUnique({ where: { id: 'main' }, select: { enabled: true, mode: true } });
  if (!settings?.enabled || settings.mode !== 'INTERNAL') return [];
  const rows = await client.product.findMany({
    where: {
      active: true, archivedAt: null, variants: { some: { active: true } },
      ...(search.length && { OR: search.flatMap(word => {
        const includes = { contains: word, mode: 'insensitive' };
        return [{ name: includes }, { category: includes }, { description: includes }, { variants: { some: { active: true, label: includes } } }];
      }) }),
    },
    select: { id: true, name: true, category: true, description: true, priceCents: true,
      variants: { where: { active: true }, select: { label: true }, take: 12 } },
    orderBy: [{ featured: 'desc' }, { createdAt: 'desc' }, { id: 'asc' }], take: 48,
  });
  const sizeTerms = sizes.map(normalize);
  return rank(rows, row => `${row.name} ${row.category} ${row.description ?? ''} ${row.variants.map(variant => variant.label).join(' ')}`, currentTerms, priorTerms)
    .filter(({ row, score }) => (!search.length || score > 0) && (!sizeTerms.length || row.variants.some(variant => normalize(variant.label).split(/[^\p{L}\p{N}]+/u).some(part => sizeTerms.includes(part)))))
    .slice(0, 6).map(({ row: { description, ...row } }) => row);
}

export async function readPatinhoCatalog(client, tenantSlug, { message, history, signedIn, now = new Date() }) {
  const recent = searchWords(message);
  const previous = searchWords(history.filter(row => row.role === 'user').slice(-2).map(row => row.content).join(' '));
  const [games, articles, products, plans] = await Promise.all([
    client.match.findMany({
      where: { ...clubCatalog(tenantSlug), published: true, startsAt: { gt: now } },
      orderBy: [{ startsAt: 'asc' }, { id: 'asc' }], take: 50,
      select: {
        id: true, homeTeam: true, awayTeam: true, isHome: true, stadium: true, competition: true, startsAt: true,
        salesEnabled: true, salesOpenAt: true, salesCloseAt: true,
        sectors: { select: { id: true, name: true, salesEnabled: true, capacity: true, priceCents: true } },
      },
    }),
    client.newsArticle.findMany({
      where: { tenantSlug, publishedAt: { lte: now } },
      orderBy: { publishedAt: 'desc' }, take: 5, select: { title: true, summary: true },
    }),
    signedIn ? findProducts(client, message, recent, previous) : [],
    signedIn ? client.plan.findMany({ where: { active: true }, orderBy: { priceCents: 'asc' }, take: 10,
      select: { name: true, priceCents: true, durationDays: true, discountPercent: true } }) : [],
  ]);
  const matches = rank(games, row => `${row.homeTeam} ${row.awayTeam} ${row.stadium} ${row.competition} ${matchDay.format(new Date(row.startsAt))}`, recent, previous)
    .slice(0, 8).map(({ row }) => row);
  return { matches: await withAvailability(client, matches, now), articles, products, plans, checkedAt: now };
}
