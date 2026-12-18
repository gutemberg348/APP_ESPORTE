import { useState } from 'react';
import { randomUUID } from 'expo-crypto';
import type { ProductInput } from '@nacional/shared/shop';
import { SHOP_IMAGE_MAX_BYTES, SHOP_IMAGE_MIME_TYPES } from '@nacional/shared/shop-media';
import { patinhoApi, type PatinhoAction, type PatinhoStockVariant, type PatinhoTicketReport, type TicketReportPeriod } from '../services/patinho';
import { pickUploadFile } from '../services/upload-file';
import { newsApi } from '../services/news';
import { shopAdminApi } from '../services/shop';
import { parseAmount } from '../utils/payments';
import { money } from '../utils/format';
import { ingressoV1Api, type AlocacaoSetorPartidaIngressoV1, type LoteIngressoPartidaV1, type PartidaIngressoV1 } from '../services/ingresso-v1';

type News = {
  kind: 'news'; creationKey: string; step: 'title' | 'subject' | 'photo' | 'review' | 'revision' | 'style';
  title: string; subject: string; summary: string; body: string; imageUrl: string | null; illustrative: boolean;
};
type Product = {
  kind: 'product'; creationKey: string; step: 'name' | 'category' | 'price' | 'variants' | 'confirm-stock' | 'package' | 'description' | 'photo' | 'review';
  name: string; priceCents: number; variants: ProductInput['variants']; weightGrams: number;
  widthCm: number; heightCm: number; lengthCm: number; description: string; category: string; imageUrl: string | null;
};
type Report = { kind: 'report'; data?: PatinhoTicketReport };
type Ticket = {
  kind: 'ticket'; creationKey: string; step: 'match' | 'sector' | 'lot' | 'holder' | 'document' | 'seat' | 'payment' | 'review';
  matches: PartidaIngressoV1[]; match?: PartidaIngressoV1; sector?: AlocacaoSetorPartidaIngressoV1;
  lot?: LoteIngressoPartidaV1; holder?: string; cpfTitular?: string;
  seat?: { blocoEscolhido: number; fileiraEscolhida: string; assentoEscolhido: number };
  method?: 'CASH' | 'CARD' | 'PIX';
};
type Choice = { label: string; run: () => void; primary?: boolean };
export const reportPeriods = { today: 'Hoje', week: 'Últimos 7 dias', all: 'Todo o período' } as const;
const newsQuestions = {
  title: 'Qual é o título da notícia?',
  subject: 'Qual é o assunto? Conte os fatos confirmados e inclua data e local quando fizerem parte da notícia.',
  photo: 'Como você quer a capa? Posso gerar uma ilustração, usar uma foto sua ou deixar o rascunho sem capa.',
  review: 'Confira o texto e a capa antes de salvar.',
  revision: 'O que você quer mudar no texto?',
  style: 'Como você quer a nova capa? Descreva o que precisa aparecer e o estilo.',
};
const productQuestions = {
  name: 'Qual é o nome do produto?',
  category: 'Qual é a categoria? Exemplo: Camisas. Você também pode usar Geral.',
  price: 'Qual é o preço de venda em reais? Exemplo: 89,90.',
  variants: 'Quais são as variações e quantas unidades tem de cada? Pode escrever “P tem 2 e M tem 5”. Se for tamanho único, diga quantas unidades tem.',
  'confirm-stock': 'Confira se entendi os tamanhos e as quantidades corretamente.',
  package: 'Qual é o peso da embalagem em gramas e as dimensões em centímetros? Envie na ordem peso, largura, altura e comprimento. Exemplo: 300, 20, 5, 25.',
  description: 'Adicione uma descrição do produto ou pule esta etapa.',
  photo: 'Envie uma foto real do produto ou continue sem foto.',
  review: 'Confira preço, tamanhos, estoque e foto. Você pode cadastrar pausado ou disponibilizar na loja.',
};
const ticketQuestions = {
  match: 'Selecione uma partida publicada para emitir o ingresso.', sector: 'Qual é o setor?', lot: 'Qual é o lote do ingresso?',
  holder: 'Qual é o nome completo do titular?', document: 'Informe o CPF do titular, se precisar registrar o documento, ou escolha Pular CPF.',
  seat: 'Informe bloco, fileira e assento. Exemplo: 1, A, 12.',
  payment: 'Como o ingresso foi pago? Escolha o meio em que você já recebeu o valor.',
  review: 'Confira os dados antes de emitir o ingresso.',
};
export const matchTitle = (match: PartidaIngressoV1) => `${match.timeMandante} × ${match.timeVisitante}`;
const paymentLabels = { CASH: 'Dinheiro', CARD: 'Cartão', PIX: 'Pix' } as const;

function checkedText(value: string, min: number, max: number) {
  if (value.length < min || value.length > max) throw new Error(`Use de ${min} a ${max} caracteres.`);
  return value;
}

function readStockList(input: string): PatinhoStockVariant[] | null {
  const pairs = input.split(/[,;\n]/).map(value => value.trim()).filter(Boolean);
  const variants: PatinhoStockVariant[] = [];
  for (const pair of pairs) {
    const match = /^([^:]+):\s*(-?\d+)$/.exec(pair);
    if (!match) return null;
    variants.push({ label: match[1]!.trim(), initialStock: Number(match[2]) });
  }
  return variants.length ? variants : null;
}

function sizesAndStock(variants: PatinhoStockVariant[], creationKey: string) {
  if (variants.length < 1 || variants.length > 50) throw new Error('Informe de 1 a 50 variações.');
  const labels = new Set<string>();
  return variants.map(({ label: name, initialStock }, index) => {
    const label = checkedText(name.trim(), 1, 100);
    if (!Number.isInteger(initialStock) || initialStock < 0 || initialStock > 100000)
      throw new Error(`Informe uma quantidade inteira de 0 a 100.000 para ${label}.`);
    const normalized = label.toLocaleLowerCase('pt-BR');
    if (labels.has(normalized)) throw new Error(`O tamanho ${label} apareceu mais de uma vez.`);
    labels.add(normalized);
    return { label, initialStock, sku: `PAT-${creationKey}-${index + 1}`.toUpperCase(), active: true, lowStock: 5 };
  });
}

function dimensions(input: string) {
  const values = input.split(/\s*[,;x×]\s*|\s+/i);
  if (values.length !== 4 || values.some(value => !/^\d+$/.test(value))) throw new Error('Envie quatro números inteiros. Exemplo: 300, 20, 5, 25.');
  const [weightGrams, widthCm, heightCm, lengthCm] = values.map(Number) as [number, number, number, number];
  if (weightGrams < 1 || weightGrams > 100000 || [widthCm, heightCm, lengthCm].some(value => value < 1 || value > 200))
    throw new Error('Use peso de 1 a 100.000 g e dimensões de 1 a 200 cm.');
  return { weightGrams, widthCm, heightCm, lengthCm };
}

export function usePatinhoWorkflow({ token, append, run, onSaved }: {
  token?: string;
  append: (role: 'user' | 'assistant', content: string) => void;
  run: (work: () => Promise<void>) => Promise<void>;
  onSaved?: () => void;
}) {
  const [flow, setFlow] = useState<News | Product | Report | Ticket | null>(null);
  const [ticketCode, setTicketCode] = useState('');
  function move(next: News | Product | Ticket) {
    setFlow(next);
    append('assistant', next.kind === 'news' ? newsQuestions[next.step] : next.kind === 'ticket' ? ticketQuestions[next.step] : productQuestions[next.step]);
  }
  async function start(action: PatinhoAction) {
    if (!token) return;
    setTicketCode('');
    if (action === 'report') {
      setFlow({ kind: 'report' });
      append('assistant', 'Qual período você quer consultar? Vou separar o app da bilheteria.');
      return;
    }
    const creationKey = randomUUID();
    if (action === 'ticket') {
      const rows = await ingressoV1Api.partidas(token);
      const matches = rows.filter(row => row.status === 'PUBLICADA' && Date.parse(row.dataPartida) >= Date.now() - 6 * 60 * 60000);
      if (matches.length) move({ kind: 'ticket', creationKey, matches, step: 'match' });
      else append('assistant', 'Nenhuma partida publicada disponível para emitir ingresso agora.');
      return;
    }
    if (action === 'news') move({ kind: 'news', creationKey, step: 'title', title: '', subject: '', summary: '', body: '', imageUrl: null, illustrative: false });
    else move({ kind: 'product', creationKey, step: 'name', name: '', priceCents: 0, variants: [], category: 'Geral',
      description: '', weightGrams: 0, widthCm: 0, heightCm: 0, lengthCm: 0, imageUrl: null });
  }
  function nextAfterDocument(ticket: Ticket) {
    move({ ...ticket, step: ticket.sector?.setor.numerado ? 'seat' : ticket.lot?.precoCentavos ? 'payment' : 'review' });
  }
  async function answer(value: string) {
    if (!token || !flow || flow.kind === 'report') return;
    if (flow.kind === 'ticket') {
      if (flow.step === 'holder') { move({ ...flow, holder: checkedText(value, 2, 150), step: 'document' }); return; }
      if (flow.step === 'document') {
        const cpfTitular = value.replace(/[.\s-]/g, '');
        if (!/^\d{11}$/.test(cpfTitular)) throw new Error('Informe os 11 dígitos do CPF ou escolha Pular CPF.');
        nextAfterDocument({ ...flow, cpfTitular }); return;
      }
      if (flow.step === 'seat') {
        const seat = value.match(/^(\d{1,5})\s*[,;]\s*([A-Za-z0-9]{1,10})\s*[,;]\s*(\d{1,5})$/);
        if (!seat || Number(seat[1]) < 1 || Number(seat[3]) < 1 || Number(seat[3]) > 10000)
          throw new Error('Envie bloco, fileira e assento. Exemplo: 1, A, 12.');
        move({ ...flow, seat: { blocoEscolhido: Number(seat[1]), fileiraEscolhida: seat[2]!.toUpperCase(), assentoEscolhido: Number(seat[3]) },
          step: flow.lot?.precoCentavos ? 'payment' : 'review' }); return;
      }
      throw new Error('Escolha uma das opções da emissão.');
    }
    if (flow.kind === 'news') {
      const { title, subject } = flow;
      switch (flow.step) {
        case 'title': move({ ...flow, title: checkedText(value, 3, 100), step: 'subject' }); return;
        case 'subject': {
          const facts = checkedText(value, 5, 1200);
          const article = await patinhoApi.article(token, { title, subject: facts });
          move({ ...flow, ...article, subject: facts, step: 'photo' }); return;
        }
        case 'revision': {
          const article = await patinhoApi.article(token, { title, subject, revision: checkedText(value, 1, 1000) });
          move({ ...flow, ...article, step: 'review' }); return;
        }
        case 'style': {
          const { url } = await patinhoApi.cover(token, { title, subject, style: checkedText(value, 1, 800) });
          move({ ...flow, imageUrl: url, illustrative: true, step: 'review' }); return;
        }
        default: throw new Error('Escolha uma das opções na prévia.');
      }
    }
    switch (flow.step) {
      case 'name': move({ ...flow, name: checkedText(value, 2, 150), step: 'category' }); return;
      case 'category': move({ ...flow, category: checkedText(value, 1, 80), step: 'price' }); return;
      case 'price': move({ ...flow, priceCents: parseAmount(value, true), step: 'variants' }); return;
      case 'variants': {
        const exact = readStockList(value);
        const parsed = exact ? { variants: exact, question: null } : await patinhoApi.productStock(token, value);
        if (parsed.question) { append('assistant', parsed.question); return; }
        move({ ...flow, variants: sizesAndStock(parsed.variants, flow.creationKey), step: 'confirm-stock' });
        return;
      }
      case 'package': move({ ...flow, ...dimensions(value), step: 'description' }); return;
      case 'description': move({ ...flow, description: checkedText(value, 0, 1200), step: 'photo' }); return;
      default: throw new Error('Escolha uma das opções na prévia.');
    }
  }

  function done(message: string) {
    append('assistant', message);
    setFlow(null);
    onSaved?.();
  }

  const choices: Choice[] = [];
  if (flow && token) {
    if (flow.kind === 'ticket') {
      if (flow.step === 'match') for (const match of flow.matches) {
        const date = new Date(match.dataPartida).toLocaleString('pt-BR', { timeZone: 'America/Fortaleza', dateStyle: 'short', timeStyle: 'short' });
        choices.push({ label: `${matchTitle(match)} · ${date}`, run: () => move({ ...flow, match, sector: undefined, lot: undefined, seat: undefined, method: undefined, step: 'sector' }) });
      }
      if (flow.step === 'sector') for (const sector of flow.match?.alocacoesSetor ?? []) {
        if (sector.lotes.some(lot => lot.ativo && lot.id)) choices.push({ label: sector.setor.nome, run: () => move({ ...flow, sector, step: 'lot' }) });
      }
      if (flow.step === 'lot') for (const lot of flow.sector?.lotes ?? []) {
        if (lot.ativo && lot.id) choices.push({ label: `${lot.nome} · ${money(lot.precoCentavos)}`, run: () => move({ ...flow, lot, step: 'holder' }) });
      }
      if (flow.step === 'document') choices.push({ label: 'Pular CPF', run: () => nextAfterDocument({ ...flow, cpfTitular: undefined }) });
      if (flow.step === 'payment') for (const method of Object.keys(paymentLabels) as (keyof typeof paymentLabels)[]) {
        choices.push({ label: paymentLabels[method], run: () => move({ ...flow, method, step: 'review' }) });
      }
      if (flow.step === 'review') {
        choices.push({ label: 'Confirmar emissão', primary: true, run: () => void run(async () => {
          if (!flow.match || !flow.sector || !flow.lot?.id || !flow.holder) return;
          const ticket = await ingressoV1Api.emitirIngresso(token, { creationKey: flow.creationKey, expectedPriceCents: flow.lot.precoCentavos,
            partidaId: flow.match.id, alocacaoId: flow.sector.id, loteId: flow.lot.id, nomeTitular: flow.holder, cpfTitular: flow.cpfTitular,
            metodoBalcao: flow.method, ...flow.seat });
          setTicketCode(ticket.codigoPortaria);
          done('Ingresso emitido e disponível na lista de Ingressos.');
        }) });
      }
      if (flow.step !== 'match') choices.push({ label: 'Trocar partida ou setor', run: () => move({ ...flow, step: 'match' }) });
    } else if (flow.kind === 'report') {
      for (const range of Object.keys(reportPeriods) as TicketReportPeriod[]) {
        choices.push({ label: reportPeriods[range], run: () => void run(async () => {
          const data = await patinhoApi.report(token, range);
          setFlow({ kind: 'report', data });
        }) });
      }
    } else {
      const upload = () => void run(async () => {
        const file = await pickUploadFile({ types: SHOP_IMAGE_MIME_TYPES, maxBytes: SHOP_IMAGE_MAX_BYTES,
          tooLarge: 'Selecione uma foto de até 5 MB.', unsupported: 'Selecione uma foto JPG, PNG ou WebP.' });
        if (!file) return;
        const { url } = await shopAdminApi.uploadImage(token, { mimeType: file.mimeType, base64: file.base64 });
        move(flow.kind === 'news' ? { ...flow, imageUrl: url, illustrative: false, step: 'review' } : { ...flow, imageUrl: url, step: 'review' });
      });
      if (flow.kind === 'news') {
        if (flow.step === 'photo') choices.push(
          { label: 'Gerar capa com IA', primary: true, run: () => void run(async () => {
            const { url } = await patinhoApi.cover(token, { title: flow.title, subject: flow.subject });
            move({ ...flow, imageUrl: url, illustrative: true, step: 'review' });
          }) },
          { label: 'Enviar foto', run: upload },
          { label: 'Continuar sem capa', run: () => move({ ...flow, imageUrl: null, step: 'review' }) },
        );
        if (flow.step === 'review') {
          const save = (published: boolean) => void run(async () => {
            await newsApi.save(token, { creationKey: flow.creationKey, title: flow.title, summary: flow.summary,
              body: flow.body, imageUrl: flow.imageUrl, videoUrl: null, published }, null);
            done(published ? `A notícia “${flow.title}” foi publicada.` : `O rascunho “${flow.title}” foi salvo.`);
          });
          choices.push({ label: 'Salvar rascunho', run: () => save(false), primary: !flow.imageUrl });
          if (flow.imageUrl) choices.push({ label: 'Confirmar publicação', run: () => save(true), primary: true });
          choices.push({ label: 'Revisar texto', run: () => move({ ...flow, step: 'revision' }) },
            { label: 'Trocar título ou assunto', run: () => move({ ...flow, step: 'title' }) },
            { label: 'Gerar nova capa', run: () => move({ ...flow, step: 'style' }) }, { label: 'Enviar foto', run: upload });
        }
      } else {
        if (flow.step === 'category') choices.push({ label: 'Usar Geral', run: () => move({ ...flow, category: 'Geral', step: 'price' }) });
        if (flow.step === 'confirm-stock') choices.push(
          { label: 'Confirmar estoque', primary: true, run: () => move({ ...flow, step: 'package' }) },
          { label: 'Corrigir estoque', run: () => move({ ...flow, step: 'variants' }) },
        );
        if (flow.step === 'description') choices.push({ label: 'Sem descrição', run: () => move({ ...flow, description: '', step: 'photo' }) });
        if (flow.step === 'photo') choices.push({ label: 'Enviar foto', primary: true, run: upload },
          { label: 'Continuar sem foto', run: () => move({ ...flow, imageUrl: null, step: 'review' }) });
        if (flow.step === 'review') {
          const save = (active: boolean) => void run(async () => {
            const { creationKey, name, description, category, priceCents, weightGrams, widthCm, heightCm, lengthCm, variants, imageUrl } = flow;
            await shopAdminApi.saveProduct(token, { creationKey, name, description, category, priceCents, weightGrams, widthCm, heightCm, lengthCm,
              variants, images: imageUrl ? [imageUrl] : [], active, compareAtCents: null, costCents: 0, featured: false });
            done(active ? `“${name}” foi cadastrado e está disponível na loja.` : `“${name}” foi cadastrado como pausado.`);
          });
          choices.push({ label: 'Cadastrar pausado', run: () => save(false) },
            { label: 'Confirmar cadastro e publicar', run: () => save(true), primary: true },
            { label: 'Revisar os dados', run: () => move({ ...flow, step: 'name' }) }, { label: 'Trocar foto', run: upload });
        }
      }
    }
    choices.push({ label: flow.kind === 'report' ? 'Voltar à conversa' : flow.kind === 'ticket' ? 'Cancelar emissão' : 'Cancelar cadastro', run: () => setFlow(null) });
  }
  const acceptsText = !flow || (flow.kind === 'ticket' ? ['holder', 'document', 'seat'].includes(flow.step)
    : flow.kind !== 'report' && !['photo', 'review', 'confirm-stock'].includes(flow.step));
  return { flow, start, answer, choices, acceptsText, ticketCode };
}
