import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, View } from 'react-native';
import { TicketSymbol, type TicketFormat } from './TicketPresentation';
import type { TicketQr } from '@nacional/shared/types';
import { useSession } from '../providers/SessionProvider';
import { useTheme } from '../theme/ThemeProvider';
import { clubApi } from '../services/club';
import { ApiError } from '../services/api';
import { Text } from './Typography';
import { AdminButton } from './admin/AdminControls';
import { messageOf } from '../utils/format';

const refreshBeforeExpiryMs = 18000;
const retryDelayMs = 4000;

export function LiveTicketQr({ ticketId, onUsed, format, width, height }: { ticketId: string; onUsed: () => void; format: TicketFormat; width: number; height: number }) {
  const { token, demoMode } = useSession();
  const { colors } = useTheme();
  const [qr, setQr] = useState<TicketQr | null>(null);
  const [remaining, setRemaining] = useState(0);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [canRetry, setCanRetry] = useState(true);
  const retry = useRef<() => void>(() => {});
  const accessToken = useRef(token); accessToken.current = token;
  const used = useRef(onUsed); used.current = onUsed;
  const signedIn = Boolean(token);
  useEffect(() => {
    if (demoMode || !signedIn) return;
    let alive = true, inFlight = false, foreground = !AppState.currentState || AppState.currentState === 'active';
    let foregroundVersion = 0, deadline = 0, refreshAt = 0, retryAt = 0, automaticRetry = true, terminal = false;
    function clearCode() { deadline = 0; setQr(null); setRemaining(0); }
    async function renew(force = false) {
      const currentToken = accessToken.current;
      const sentAt = performance.now();
      if (!currentToken || !alive || !foreground || inFlight || terminal || sentAt < retryAt || (!force && sentAt < refreshAt)) return;
      const version = foregroundVersion;
      inFlight = true; setBusy(true); setError('');
      try {
        const value = await clubApi.ticketQr(currentToken, ticketId);
        if (!alive || version !== foregroundVersion) return;
        // Duration comes from server timestamps so a wrong phone clock does
        // not extend the token's displayed validity. Server verifies expiry.
        const validUntil = sentAt + Date.parse(value.expiresAt) - Date.parse(value.serverTime) - 1500;
        const receivedAt = performance.now();
        const seconds = Math.floor((validUntil - receivedAt) / 1000);
        if (!Number.isFinite(seconds) || seconds < 1) throw new ApiError(409, 'O código chegou vencido. Tente novamente.', 'TICKET_QR_EXPIRED');
        deadline = validUntil;
        refreshAt = Math.max(receivedAt + retryDelayMs, deadline - refreshBeforeExpiryMs);
        retryAt = 0; automaticRetry = true;
        setQr(value); setRemaining(seconds);
      } catch (err) {
        if (!alive || version !== foregroundVersion) return;
        const now = performance.now();
        const transient = !(err instanceof ApiError) || err.status === 0 || err.status >= 500 || err.code === 'TICKET_QR_EXPIRED';
        const rateLimited = err instanceof ApiError && err.status === 429;
        terminal = !transient && !rateLimited;
        retryAt = rateLimited ? now + 60000 : 0;
        refreshAt = transient && automaticRetry ? now + retryDelayMs : Infinity;
        automaticRetry = false;
        if (terminal || deadline <= now + 1000) clearCode();
        setCanRetry(!terminal && !rateLimited);
        setError(messageOf(err));
        if (err instanceof ApiError && ['INVALID_TICKET', 'SALE_DELETED', 'TICKET_ALREADY_USED', 'TICKET_NOT_FOUND'].includes(err.code)) used.current();
      } finally { inFlight = false; if (alive) setBusy(false); }
    }
    retry.current = () => { void renew(true); };
    function tick() {
      if (!alive || !foreground) return;
      const now = performance.now();
      if (deadline) {
        const seconds = Math.floor((deadline - now) / 1000);
        if (seconds > 0) setRemaining(seconds); else clearCode();
      }
      if (retryAt && now >= retryAt) { retryAt = 0; setCanRetry(true); }
      void renew();
    }
    void renew(); const interval = setInterval(tick, 1000);
    const subscription = AppState.addEventListener('change', (state) => {
      const active = state === 'active';
      if (active === foreground) return;
      foreground = active; foregroundVersion++; clearCode();
      if (foreground && !terminal && !retryAt) { automaticRetry = true; refreshAt = 0; void renew(); }
    });
    return () => { alive = false; clearInterval(interval); subscription.remove(); retry.current = () => {}; };
  }, [ticketId, signedIn, demoMode]);
  return <View style={{ alignItems: 'center', width: '100%', paddingHorizontal: 8, gap: 10 }}>
    {signedIn && qr && remaining > 0 && width > 16 && height > 0 ? <>
      <TicketSymbol format={format} width={width - 16} height={Math.max(1, height - 55)} qr={qr.qr} code={qr.code} />
      <Text style={{ color: colors.text, textAlign: 'center' }}>Válido por {remaining}s · {qr.remainingQuantity} {qr.remainingQuantity === 1 ? 'entrada' : 'entradas'}</Text>
    </> : <>
      {busy && <ActivityIndicator color={colors.primary} />}
      <Text accessibilityLiveRegion="polite" style={{ color: colors.muted, textAlign: 'center' }}>{error || 'Buscando seu ingresso…'}</Text>
      {!!error && canRetry && <AdminButton label="Tentar novamente" onPress={() => retry.current()} />}
    </>}
  </View>;
}
