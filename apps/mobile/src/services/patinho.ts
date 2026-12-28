import { request } from './api';

export type PatinhoMessage = { role: 'user' | 'assistant'; content: string };
export type PatinhoAction = 'news' | 'product' | 'report' | 'ticket';
export type PatinhoCheckout = { kind: 'checkout'; id: string; quantity?: number };
export type PatinhoDestination = { kind: 'tickets' | 'orders' | 'plans' | 'shop' | 'news' } | { kind: 'match' | 'product'; id: string } | PatinhoCheckout;
export type PatinhoMatchPreview = {
  homeTeam: string;
  awayTeam: string;
  isHome: boolean;
  startsAt: string;
  stadium: string;
  competition?: string | null;
  sale: string;
  canBuy: boolean;
};
export type PatinhoLink = { label: string; detail?: string; destination: PatinhoDestination; match?: PatinhoMatchPreview };
export type TicketReportPeriod = 'today' | 'week' | 'all';
export type PatinhoTicketReport = {
  range: TicketReportPeriod; onlineIssued: number; onlineUsed: number; counterIssued: number; counterUsed: number;
  onlineGrossCents: number; onlineRefundedCents: number; counterPaidCents: number;
};
type PatinhoReply = { message: string; action?: PatinhoAction | null; links?: PatinhoLink[]; suggestedReplies?: string[] };
export type PatinhoStockVariant = { label: string; initialStock: number };

export const patinhoApi = {
  status: () => request<{ enabled: boolean }>('/assistant'),
  chat: (message: string, history: PatinhoMessage[], { token, admin = false }: { token?: string; admin?: boolean } = {}) => request<PatinhoReply>(
    admin ? '/admin/assistant' : '/assistant?checkout=1&matchCards=1',
    { method: 'POST', token, body: { message, history }, timeoutMs: 32000 },
  ),
  article: (token: string, body: { title: string; subject: string; revision?: string }) =>
    request<{ summary: string; body: string }>('/admin/assistant/article', { method: 'POST', token, body, timeoutMs: 32000 }),
  productStock: (token: string, message: string) =>
    request<{ variants: PatinhoStockVariant[]; question: string | null }>('/admin/assistant/product-stock',
      { method: 'POST', token, body: { message }, timeoutMs: 32000 }),
  async cover(token: string, body: { title: string; subject: string; style?: string }) {
    const { id } = await request<{ id: string }>('/admin/assistant/cover', { method: 'POST', token, body });
    const deadline = Date.now() + 90000;
    while (Date.now() < deadline) {
      await new Promise(resolve => setTimeout(resolve, 2500));
      const image = await request<{ state: 'pending' | 'ready' | 'failed'; url?: string }>(`/admin/assistant/cover?id=${encodeURIComponent(id)}`, { token });
      if (image.state === 'ready' && image.url) return { url: image.url };
      if (image.state === 'failed') throw new Error('Não foi possível gerar a capa. Tente novamente ou envie uma foto.');
    }
    throw new Error('A capa está demorando. Tente gerar novamente ou envie uma foto.');
  },
  report: (token: string, period: TicketReportPeriod) => request<PatinhoTicketReport>(`/admin/assistant/ticket-report?period=${period}`, { token }),
};
