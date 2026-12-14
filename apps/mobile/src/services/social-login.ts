import { Platform } from 'react-native';
import * as Crypto from 'expo-crypto';
import * as WebBrowser from 'expo-web-browser';
import type { AuthResponse } from '@nacional/shared/types';
import { request } from './api';
import { readSocialCallback, socialRedirect, type SocialProvider } from './social-login-core';

const webAttemptKey = 'nacional.social-attempt.v1';
const isWeb = Platform.OS === 'web';
export const getSocialProviders = () => request<Record<SocialProvider, boolean>>(isWeb ? '/auth/social/providers?web=1' : '/auth/social/providers');

function exchange(ticket: string, verifier: string, referralCode?: string) {
  return request<AuthResponse>('/auth/social/exchange', { method: 'POST', body: { ticket, verifier, ...(referralCode ? { referralCode } : {}) } });
}

export async function completeWebSocialLogin(readReferral: () => Promise<string | undefined>): Promise<AuthResponse | null> {
  if (!isWeb) return null;
  const url = new URL(window.location.href);
  const params = new URLSearchParams(url.hash.slice(1));
  if (url.pathname !== '/' || params.get('social') !== '1') return null;
  window.history.replaceState(window.history.state, '', url.pathname + url.search);
  const saved = window.sessionStorage.getItem(webAttemptKey);
  const proof = saved ? JSON.parse(saved) : null;
  try {
    const ticket = readSocialCallback(url.href, proof?.attempt || '', url.origin);
    return ticket ? await exchange(ticket, proof.verifier, await readReferral()) : null;
  } finally {
    if (proof?.attempt === params.get('attempt')) window.sessionStorage.removeItem(webAttemptKey);
  }
}

export async function socialLogin(provider: SocialProvider, referralCode?: string): Promise<AuthResponse | null> {
  const providers = await getSocialProviders();
  if (!providers[provider]) throw new Error(`O acesso com ${provider === 'google' ? 'Google' : 'Apple'} ainda não foi ativado pelo clube. Você pode criar sua conta ou entrar com e-mail.`);
  const verifier = Array.from(await Crypto.getRandomBytesAsync(32), byte => byte.toString(16).padStart(2, '0')).join('');
  const digest = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, verifier, { encoding: Crypto.CryptoEncoding.BASE64 });
  const challenge = digest.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const start = await request<{ authorizationUrl: string; attempt: string }>('/auth/social/start', { method: 'POST', body: { provider, challenge, ...(isWeb ? { web: true } : {}) } });
  const authorization = new URL(start.authorizationUrl);
  if (authorization.protocol !== 'https:' || authorization.hostname !== (provider === 'google' ? 'accounts.google.com' : 'appleid.apple.com')) throw new Error('Endereço de autenticação inválido.');
  if (isWeb) {
    // Keep the proof in this tab across the round trip to the provider.
    try { window.sessionStorage.setItem(webAttemptKey, JSON.stringify({ attempt: start.attempt, verifier })); }
    catch { throw new Error('Permita o armazenamento de sessão neste navegador para entrar com Google ou Apple.'); }
    window.location.assign(authorization.href);
    return null;
  }
  const result = await WebBrowser.openAuthSessionAsync(start.authorizationUrl, socialRedirect);
  if (result.type !== 'success') return null;
  const ticket = readSocialCallback(result.url, start.attempt);
  if (!ticket) return null;
  return exchange(ticket, verifier, referralCode);
}
