import type { AdminNewsArticle, NewsArticle, NewsFields, NewsPreview } from '@nacional/shared/types';
import { request } from './api';

export type NewsPage = { items: NewsPreview[]; next: string | null };
type NewsInput = NewsFields & { published: boolean; creationKey?: string };

export const newsApi = {
  list: (after?: string) => request<NewsPage>(after ? '/news?after=' + encodeURIComponent(after) : '/news'),
  read: (id: string) => request<NewsArticle>('/news/' + encodeURIComponent(id)),
  adminList: (token: string, page: number) =>
    request<{ items: AdminNewsArticle[]; hasNext: boolean }>('/admin/news?page=' + page, { token }),
  save: (token: string, body: NewsInput, original: AdminNewsArticle | null) => original
    ? request<AdminNewsArticle>('/admin/news/' + encodeURIComponent(original.id), { token, method: 'PATCH', body: { ...body, version: original.version } })
    : request<AdminNewsArticle>('/admin/news', { token, method: 'POST', body }),
};
