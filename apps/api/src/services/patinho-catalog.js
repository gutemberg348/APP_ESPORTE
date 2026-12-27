import { clubCatalog } from '../models/match-inventory.js';

const stopWords = new Set('aqui ainda gostaria como comprar comprei comigo fazer falar isso mais meu meus minha minhas mostra mostrar onde pode podem posso porque pra procure qual quando quanto quero queria saber sobre tem tenho ver voce'.split(' '));
const normalize = value => value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
const singular = word => word.length > 4 ? word.replace(/s$/u, '') : word;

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

async function findProducts(client, recent, previous) {
  const search = [...new Set([...recent, ...previous].flatMap(word => [word, normalize(word)]))];
  if (!search.length) return [];
  const settings = await client.shopSettings.findUnique({ where: { id: 'main' }, select: { enabled: true, mode: true } });
  if (!settings?.enabled || settings.mode !== 'INTERNAL') return [];
  const rows = await client.product.findMany({
    where: {
      active: true, archivedAt: null, variants: { some: { active: true } },
      OR: search.flatMap(word => {
        const includes = { contains: word, mode: 'insensitive' };
        return [{ name: includes }, { category: includes }, { variants: { some: { active: true, label: includes } } }];
      }),
    },
    select: { id: true, name: true, category: true, priceCents: true,
      variants: { where: { active: true }, select: { label: true }, take: 12 } },
    orderBy: [{ featured: 'desc' }, { createdAt: 'desc' }, { id: 'asc' }], take: 48,
  });
  return rank(rows, row => `${row.name} ${row.category} ${row.variants.map(variant => variant.label).join(' ')}`, recent, previous)
    .filter(row => row.score > 0).slice(0, 6).map(({ row }) => row);
}

export async function readPatinhoCatalog(client, tenantSlug, { message, history, signedIn, now = new Date() }) {
  const recent = searchWords(message);
  const previous = searchWords(history.filter(row => row.role === 'user').slice(-2).map(row => row.content).join(' '));
  const [games, articles, products, plans] = await Promise.all([
    client.match.findMany({
      where: { ...clubCatalog(tenantSlug), published: true, startsAt: { gt: now } },
      orderBy: [{ startsAt: 'asc' }, { id: 'asc' }], take: 50,
      select: { id: true, homeTeam: true, awayTeam: true, stadium: true, competition: true, startsAt: true },
    }),
    client.newsArticle.findMany({
      where: { tenantSlug, publishedAt: { lte: now } },
      orderBy: { publishedAt: 'desc' }, take: 5, select: { title: true, summary: true },
    }),
    signedIn ? findProducts(client, recent, previous) : [],
    signedIn ? client.plan.findMany({ where: { active: true }, orderBy: { priceCents: 'asc' }, take: 10,
      select: { name: true, priceCents: true, durationDays: true, discountPercent: true } }) : [],
  ]);
  const matches = rank(games, row => `${row.homeTeam} ${row.awayTeam} ${row.stadium} ${row.competition}`, recent, previous)
    .slice(0, 8).map(({ row }) => row);
  return { matches, articles, products, plans };
}
