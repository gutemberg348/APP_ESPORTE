import { request } from './api';

export type PagBankSettings = {
  enabled: boolean;
  environment: 'sandbox' | 'production';
  storageReady: boolean;
  version: number;
  clientId: string;
  hasClientSecret: boolean;
  hasApplicationToken: boolean;
  method: 'token' | 'connect' | null;
  sellerId: string | null;
  redirectUri: string;
};
type CredentialsInput = { version: number; clientId: string; clientSecret?: string; applicationToken?: string; sellerToken?: string };
const path = '/admin/pagbank';
export const pagBankApi = {
  status: (token: string) => request<PagBankSettings>(path, { token }),
  save: (token: string, body: CredentialsInput) => request<PagBankSettings>(path, { token, method: 'PUT', body }),
  reveal: (token: string) => request<{ clientId: string; clientSecret: string }>(path + '/reveal', { token, method: 'POST' }),
  start: (token: string) => request<{ authorizationUrl: string }>(path + '/connect', { token, method: 'POST' }),
};
