import { accountPortal, portalPaths, webPortal } from '../navigation/web-portals';
import { Linking, Platform } from 'react-native';
import { captureInitialInvitation, captureInvitation, clearInvitation, readInvitation } from '../services/invitation';
import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import type { Member, AuthResponse } from '@nacional/shared/types';
import demo from '../config/demo';
import { config } from '../config/env';
import { request, ApiError } from '../services/api';
import { authClient } from '../services/auth-client';
import { completeWebSocialLogin, socialLogin } from '../services/social-login';
import { saveStaffWebSession } from '../services/session-storage';
import type { SocialProvider } from '../services/social-login-core';
type LoginPortal = 'APP' | 'GATE' | 'SELLER' | 'FAN' | 'STAFF' | 'OWNER';
interface Session {
  member: Member | null; token: string | null; loading: boolean; bootError: string | null; socialError: string | null; demoMode: boolean;
  signIn: (email: string, password: string, name?: string, portal?: LoginPortal, remember?: boolean) => Promise<void>;
  signInSocial: (provider: SocialProvider) => Promise<void>;
  signOut: () => Promise<void>; logoutAll: () => Promise<void>; clearSession: () => Promise<void>;
  retry: () => Promise<void>; updateMember: React.Dispatch<React.SetStateAction<Member | null>>; resumeDemo: () => void;
}
const Context = createContext<Session | null>(null);
export function SessionProvider({ children }: React.PropsWithChildren) {
  const demoEnabled = config.demo && (Platform.OS !== 'web' || typeof window === 'undefined' || webPortal(window.location.pathname) === 'app');
  const [member, setMember] = useState<Member | null>(demoEnabled ? demo.member as Member : null);
  const [token, setToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(!demoEnabled);
  const [bootError, setBootError] = useState<string | null>(null);
  const [socialError, setSocialError] = useState<string | null>(null);
  const clearSession = useCallback(async () => { await authClient.clear(); setToken(null); setMember(null); }, []);
  async function acceptSocial(result: AuthResponse) {
    await authClient.accept(result);
    await clearInvitation();
    setToken(result.accessToken);
    setMember(result.member);
  }
  async function retry() {
    setLoading(true); setBootError(null);
    try {
      if (Platform.OS === 'web') {
        try {
          const result = await completeWebSocialLogin(readInvitation);
          if (result) { await acceptSocial(result); return; }
        } catch (error) {
          setSocialError(error instanceof Error ? error.message : 'Não foi possível concluir o login. Tente novamente.');
        }
      }
      const saved = authClient.current() || await authClient.restore();
      if (saved) {
        // Use a still-valid access token on reload. request() renews it only
        // when needed, avoiding needless consumption of rotating refresh tokens.
        const profile = await request<Member>('/me', { token: saved.accessToken });
        if (!authClient.current() || !authClient.owns(saved.accessToken)) return;
        await clearInvitation();
        setMember(profile); setToken(authClient.current()?.accessToken || null);
      }
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) await clearSession();
      else setBootError(error instanceof Error ? error.message : 'Erro ao restaurar sessão.');
    } finally { setLoading(false); }
  }
  useEffect(() => {
    const unsubscribe = authClient.subscribe((tokens) => { setToken(tokens?.accessToken || null); if (!tokens && !demoEnabled) setMember(null); });
    if (!demoEnabled) void retry();
    void captureInitialInvitation();
    const links = Linking.addEventListener('url', ({ url }) => { if (!authClient.current()) void captureInvitation(url); });
    return () => { unsubscribe(); links.remove(); };
  }, []);
  async function signIn(email: string, password: string, name?: string, portal: LoginPortal = 'APP', remember = false) {
    await captureInitialInvitation();
    const referralCode = name ? await readInvitation() : undefined;
    const result = await request<AuthResponse>(name ? '/auth/register' : '/auth/login', { method: 'POST', body: { email, password, ...(name ? { name, ...(referralCode ? { referralCode } : {}) } : portal !== 'APP' ? { portal } : {}) } });
    if (Platform.OS === 'web' && webPortal(window.location.pathname) === 'app' && accountPortal(result.member.role) === 'staff') {
      await saveStaffWebSession(result);
      window.location.assign(portalPaths.staff);
      return;
    }
    await authClient.accept(result, remember); await clearInvitation(); setToken(result.accessToken); setMember(result.member);
  }
  async function signInSocial(provider: SocialProvider) {
    await captureInitialInvitation();
    const result = await socialLogin(provider, await readInvitation());
    if (result) await acceptSocial(result);
  }
  const signOut = useCallback(async () => {
    const access = authClient.current()?.accessToken;
    if (access) {
      try { await request('/auth/logout', { token: access, method: 'POST' }); }
      catch (error) { if (!(error instanceof ApiError && error.status === 401)) throw error; }
    }
    await clearSession();
  }, [clearSession]);
  const logoutAll = useCallback(async () => {
    const access = authClient.current()?.accessToken;
    if (access) await request('/auth/logout-all', { token: access, method: 'POST' });
    await clearSession();
  }, [clearSession]);
  return <Context.Provider value={{ member, token, loading, bootError, socialError, demoMode: demoEnabled, signIn, signInSocial, signOut, logoutAll, clearSession, retry, updateMember: setMember, resumeDemo: () => { if (demoEnabled) setMember(demo.member as Member); } }}>{children}</Context.Provider>;
}
export function useSession() { const context = useContext(Context); if (!context) throw new Error('SessionProvider ausente'); return context; }
