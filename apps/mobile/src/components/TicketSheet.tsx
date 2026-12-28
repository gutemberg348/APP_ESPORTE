import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Keyboard, View, Pressable } from 'react-native';
import { CalendarDays, CheckCircle, ShieldCheck, MapPin, SlidersHorizontal, TriangleAlert } from 'lucide-react-native';
import type { Match, Ticket, TicketQuote } from '@nacional/shared/types';
import { Sheet } from './Sheet';
import { Button, Panel, TextAction } from './ui';
import { Text } from './Typography';
import { useClub } from '../providers/ClubProvider';
import { useSession } from '../providers/SessionProvider';
import { useTheme } from '../theme/ThemeProvider';
import { clubApi } from '../services/club';
import { ApiError } from '../services/api';
import { useServerClock } from '../hooks/useServerClock';
import { matchDate, money, messageOf } from '../utils/format';
import { activeTicket, availablePlaces, matchSaleState, ticketStatus, ticketStatusLabels } from '../utils/ticket-state';
import { PixCheckout } from './PixCheckout';
import { TicketGateAccess } from './TicketGateAccess';

import { usePurchaseCpf } from './PurchaseCpfField';

type QuoteUpdate = 'initial' | 'updating' | 'updated' | 'changed' | 'failed';

export function TicketSheet({ visible, onClose, selectedMatch, onMyTickets, inline = false, initialQuantity = 1, onBusyChange, onStepChange }: {
  visible: boolean; onClose: () => void; selectedMatch?: Match; onMyTickets?: () => void;
  inline?: boolean; initialQuantity?: number; onBusyChange?: (busy: boolean) => void; onStepChange?: () => void;
}) {
  const cpf = usePurchaseCpf();
  const { data, requestTicket, refresh } = useClub();
  const { member, demoMode, token } = useSession();
  const { colors } = useTheme();
  const currentMatch = data?.matches.find(item => item.id === selectedMatch?.id);
  const selectedIsNewer = Date.parse(selectedMatch?.serverTime ?? '') > (Date.parse(currentMatch?.serverTime ?? '') || 0);
  const match = (selectedIsNewer ? selectedMatch : currentMatch ?? selectedMatch) ?? data?.nextMatch;
  const [quantity, setQuantity] = useState(() => Number.isInteger(initialQuantity) && initialQuantity >= 1 && initialQuantity <= 4 ? initialQuantity : 1);
  const [selected, setSelected] = useState(() => match?.sectors.find(sector => sector.salesEnabled !== false && (availablePlaces(sector) ?? 0) >= quantity)?.id || '');
  const [quote, setQuote] = useState<TicketQuote | null>(null);
  const [{ deadline, duration }, setQuoteTiming] = useState({ deadline: 0, duration: 0 });
  const [quoteUpdate, setQuoteUpdate] = useState<QuoteUpdate>('initial');
  const [busy, setBusy] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState<Ticket | null>(null);
  const [payment, setPayment] = useState<{ instructions: string; pixEnabled?: boolean }>();
  const { now, monotonic } = useServerClock(quote?.serverTime || data?.tickets[0]?.serverTime || match?.serverTime);
  const lock = useRef(false);
  useEffect(() => {
    let alive = true;
    if (token && !demoMode) void clubApi.ticketInstructions(token).then((value) => { if (alive) setPayment(value); }).catch(() => {});
    return () => { alive = false; };
  }, [token, demoMode]);
  const existing = match ? activeTicket(data?.tickets || [], match.id, now) : undefined;
  const order = success ? data?.tickets.find((ticket) => ticket.id === success.id) || success : existing;
  const step = order ? 'order' : uncertain ? 'verify' : quote ? 'review' : 'choose';
  useEffect(() => { onStepChange?.(); }, [step, onStepChange]);
  useEffect(() => { onBusyChange?.(busy); }, [busy, onBusyChange]);
  const sector = match?.sectors.find((item) => item.id === selected);
  const available = sector ? availablePlaces(sector) : null;
  const state = match ? matchSaleState(match, now) : null;
  const remaining = Math.max(0, deadline - monotonic);
  const quoteLive = Boolean(quote && remaining > 0 && quoteUpdate !== 'updating' && quoteUpdate !== 'failed');
  const estimateDiscount = member?.membership?.status === 'ACTIVE' && Date.parse(member.membership.validUntil) > now ? member.membership.plan.discountPercent : 0;
  const estimate = sector ? Math.round(sector.priceCents * (100 - estimateDiscount) / 100) * quantity : 0;
  const matchId = match?.id;
  const review = useCallback(async (automatic = false) => {
    if (lock.current || !matchId || !selected || !token || demoMode) return;
    lock.current = true; setBusy(true); setError('');
    if (automatic) setQuoteUpdate('updating');
    try {
      const started = performance.now();
      const value = await clubApi.quoteTicket(token, matchId, selected, quantity);
      const duration = Date.parse(value.expiresAt) - Date.parse(value.serverTime) - 1500;
      const deadline = started + duration;
      if (!Number.isFinite(deadline) || deadline - performance.now() < 1000) {
        throw new Error('O prazo de confirmação encerrou. Confira a disponibilidade.');
      }
      const priceChanged = quote && value.totalCents !== quote.totalCents;
      setQuote(value);
      setQuoteTiming({ deadline, duration });
      setQuoteUpdate(priceChanged ? 'changed' : automatic ? 'updated' : 'initial');
    } catch (err) {
      if (automatic) setQuoteUpdate('failed');
      setError(messageOf(err));
      await refresh({ silent: true });
    }
    finally { lock.current = false; setBusy(false); }
  }, [demoMode, matchId, quantity, quote, refresh, selected, token]);

  useEffect(() => {
    if (!visible || !quote || order || busy || uncertain || quoteUpdate === 'failed') return;
    const updateIfExpired = () => {
      if (performance.now() >= deadline && (!AppState.currentState || AppState.currentState === 'active')) void review(true);
    };
    const timer = setTimeout(updateIfExpired, Math.max(0, Math.ceil(deadline - performance.now())));
    const subscription = AppState.addEventListener('change', (state) => { if (state === 'active') updateIfExpired(); });
    return () => { clearTimeout(timer); subscription.remove(); };
  }, [visible, quote, order, busy, uncertain, quoteUpdate, deadline, review]);
  async function recover() {
    const tickets = await clubApi.tickets(token!);
    const found = match ? activeTicket(tickets, match.id, Date.parse(tickets[0]?.serverTime || '') || now) : undefined;
    if (found) { setSuccess(found); setUncertain(false); setError(''); await refresh(); return true; }
    return false;
  }
  async function consult() {
    if (lock.current) return;
    lock.current = true; setBusy(true);
    try { if (!await recover()) setError('Nenhum pedido confirmado foi encontrado ainda. Consulte novamente ou abra Meus ingressos antes de tentar outra compra.'); }
    catch (err) { setError(messageOf(err)); }
    finally { lock.current = false; setBusy(false); }
  }
  async function submit() {
    if (lock.current || !quote || !quoteLive || performance.now() >= deadline || uncertain) return;
    lock.current = true; setBusy(true); setError('');
    try {
      try { await cpf.save(); Keyboard.dismiss(); } catch (err) { setError(messageOf(err)); return; }
      if (performance.now() >= deadline) return;
      setSuccess(await requestTicket(quote.sector.id, quote.quantity, quote.match.id, quote.totalCents));
    }
    catch (err) {
      if (err instanceof ApiError && err.code === 'TICKET_PRICE_CHANGED') {
        setQuoteTiming((current) => ({ ...current, deadline: 0 }));
        return;
      }
      const definitive = err instanceof ApiError && err.status >= 400 && err.status < 500;
      const needsLookup = !definitive || (err instanceof ApiError && err.code === 'TICKET_EXISTS');
      if (needsLookup) {
        setUncertain(true);
        try { if (await recover()) return; } catch { /* Keep an unknown result blocked until the account is checked. */ }
      }
      setQuote(null); setError(needsLookup ? 'Não conseguimos confirmar a resposta da compra. Consulte seus pedidos antes de tentar novamente.' : messageOf(err));
      await refresh();
    } finally { lock.current = false; setBusy(false); }
  }
  function myTickets() { onClose(); onMyTickets?.(); }
  const title = order ? 'Seu pedido' : quote ? 'Revise sua compra' : 'Seu lugar na torcida';
  const content = <>
    {match ? <>
      <Panel style={{ padding: 16, gap: 9, backgroundColor: colors.primarySoft, borderColor: colors.brandBorder }}>
        <Text style={{ color: colors.primary, fontSize: 12, fontWeight: '700' }}>{match.competition}</Text>
        <Text heading accessibilityRole="header" style={{ color: colors.text, fontSize: 23, lineHeight: 30, fontWeight: '800' }}>{match.homeTeam} × {match.awayTeam}</Text>
        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}><CalendarDays size={16} color={colors.primary} /><Text style={{ flex: 1, color: colors.text, fontSize: 14 }}>{matchDate(match.startsAt)} · horário de Patos</Text></View>
        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}><MapPin size={16} color={colors.primary} /><Text style={{ flex: 1, color: colors.muted, fontSize: 14 }}>{match.stadium}</Text></View>
      </Panel>
      {order ? <>
        <CheckCircle size={32} color={colors.primary} />
        <Text accessibilityRole="alert" style={{ color: ticketStatus(order, now) === 'ISSUED' ? colors.primary : colors.gold, fontWeight: '700' }}>{ticketStatusLabels[ticketStatus(order, now)]}</Text>
        <Text style={{ color: colors.text }}>{order.quantity} ingresso(s) · {order.sector.name} · {money(order.priceCents)}</Text>
        <Text selectable style={{ color: colors.muted, fontSize: 12 }}>Número do pedido: {order.id}</Text>
        {ticketStatus(order, now) === 'ISSUED' && <TicketGateAccess ticketId={order.id} match={order.match} now={now} onUsed={() => void refresh({ silent: true })} />}
        {ticketStatus(order, now) === 'PENDING' && <PixCheckout ticketId={order.id} reservation={{ expiresAt: order.expiresAt, serverTime: order.serverTime, instructions: payment?.instructions || quote?.paymentInstructions || '' }} onChanged={refresh} />}
        <Button secondary={ticketStatus(order, now) === 'PENDING'} label="Ver meus ingressos" onPress={myTickets} />
      </> : uncertain ? <Panel style={{ gap: 12, borderColor: colors.gold }}>
        <Text style={{ color: colors.gold, fontWeight: '700' }}>Conferir resposta da compra</Text><Text style={{ color: colors.muted }}>A conexão falhou e o pedido pode ter sido registrado. A consulta não cria outra reserva.</Text><Button label="Consultar meus pedidos no servidor" loading={busy} onPress={() => void consult()} /><Button secondary label="Abrir meus ingressos" disabled={busy} onPress={myTickets} />
      </Panel> : quote ? <>
        <Panel style={{ gap: 10, padding: 16 }}>
          <Text heading accessibilityRole="header" style={{ color: colors.text, fontSize: 18, fontWeight: '800' }}>Resumo da compra</Text>
          <SummaryRow label="Titular" value={member?.name ?? ''} />
          <SummaryRow label="Setor" value={quote.sector.name} />
          <SummaryRow label="Quantidade" value={String(quote.quantity)} />
          <SummaryRow label="Valor por ingresso" value={money(quote.unitPriceCents)} />
          <SummaryRow label="Subtotal" value={money(quote.subtotalCents)} />
          {quote.discountPercent > 0 && <SummaryRow label={`Desconto de sócio · ${quote.discountPercent}%`} value={`− ${money(quote.discountCents)}`} />}
          <SummaryRow label="Pagamento" value={quote.totalCents === 0 ? 'Gratuito' : payment?.pixEnabled ? 'Pix' : 'Segue na reserva'} />
          <SummaryRow label="Total" value={money(quote.totalCents)} total />
        </Panel>
        <Text style={{ color: colors.muted, fontSize: 14 }}>{quote.totalCents === 0 ? 'A confirmação emite o ingresso na sua conta.' : payment?.instructions || quote.paymentInstructions}</Text>
        {cpf.field}
        <QuoteNotice remaining={remaining} duration={duration} live={quoteLive} update={quoteUpdate} />
        <Button label={quote.totalCents === 0 ? 'Confirmar emissão gratuita' : `Confirmar reserva · ${money(quote.totalCents)}`} loading={busy && quoteUpdate !== 'updating'} disabled={!quoteLive} onPress={() => void submit()} />
        <TextAction icon={SlidersHorizontal} label="Alterar setor ou quantidade" disabled={busy} onPress={() => { setQuote(null); setError(''); }} />
      </> : <>
        <Text style={{ color: state?.canBuy ? colors.primary : colors.gold, fontWeight: '700' }}>{state?.label}</Text>
        {state?.code === 'SCHEDULED' && match.salesOpenAt && <Text style={{ color: colors.muted, fontSize: 14 }}>Abertura: {matchDate(match.salesOpenAt)}</Text>}
        <Text style={{ color: colors.text, fontWeight: '700' }}>1. Escolha o setor</Text>
        {match.sectors.map((item) => {
          const places = availablePlaces(item), disabled = !state?.canBuy || item.salesEnabled === false || !places;
          return <Pressable key={item.id} disabled={disabled || busy} onPress={() => { setSelected(item.id); setError(''); }} accessibilityRole="radio" accessibilityState={{ checked: selected === item.id, disabled: disabled || busy }} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16, borderWidth: 1, borderColor: selected === item.id ? colors.primary : colors.border, backgroundColor: selected === item.id ? colors.primarySoft : colors.soft, borderRadius: 16, opacity: disabled ? 0.5 : 1 }}>
            <View style={{ width: 20, height: 20, borderRadius: 10, borderWidth: 1, borderColor: colors.primary, alignItems: 'center', justifyContent: 'center' }}>{selected === item.id && <View style={{ width: 11, height: 11, borderRadius: 6, backgroundColor: colors.primary }} />}</View>
            <View style={{ flex: 1, gap: 4 }}><Text style={{ color: colors.text, fontWeight: '600' }}>{item.name}</Text><Text style={{ color: colors.muted, fontSize: 12 }}>{item.salesEnabled === false ? 'Setor pausado' : places === null ? 'Disponibilidade não confirmada' : places === 0 ? 'Esgotado' : `${places} lugar(es) disponível(is)`}</Text></View>
            <Text style={{ color: colors.text, fontSize: 14, fontWeight: '700' }}>{item.priceCents === 0 ? 'Gratuito' : money(item.priceCents)}</Text>
          </Pressable>;
        })}
        <Text style={{ color: colors.text, fontWeight: '700' }}>2. Quantas pessoas vão?</Text>
        <View style={{ flexDirection: 'row', gap: 10 }}>{[1, 2, 3, 4].map((count) => { const disabled = busy || !selected || count > (available ?? 0); return <Pressable key={count} disabled={disabled} accessibilityRole="radio" accessibilityLabel={`${count} ingresso${count > 1 ? 's' : ''}`} accessibilityState={{ checked: quantity === count, disabled }} onPress={() => setQuantity(count)} style={{ flex: 1, alignItems: 'center', padding: 14, borderRadius: 12, borderWidth: 1, borderColor: count === quantity ? colors.primary : colors.border, backgroundColor: count === quantity ? colors.primarySoft : colors.soft, opacity: disabled ? 0.4 : 1 }}><Text style={{ color: colors.text, fontWeight: '700' }}>{count}</Text></Pressable>; })}</View>
        <Text style={{ color: colors.muted, fontSize: 12 }}>Até 4 pessoas no mesmo pedido. Apenas uma compra ou reserva ativa por conta e partida. O titular deve apresentar o ingresso para o grupo.</Text>
        {!!selected && available !== null && quantity > available && <Text accessibilityRole="alert" style={{ color: colors.danger, fontSize: 13 }}>Este setor tem {available} vaga(s). Escolha outro setor ou reduza a quantidade.</Text>}
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}><Text style={{ color: colors.muted }}>Total estimado</Text><Text heading style={{ color: colors.text, fontWeight: '800', fontSize: 22, lineHeight: 30 }}>{money(estimate)}</Text></View>
        <Button label="Revisar compra" loading={busy} disabled={!selected || !state?.canBuy || quantity > (available ?? 0) || demoMode} onPress={() => void review()} />
        {!state?.canBuy && <Button secondary label="Atualizar disponibilidade" loading={busy} onPress={() => void refresh()} />}
        {demoMode && <Text style={{ color: colors.gold, fontSize: 14 }}>Demonstração. Conecte à API para comprar ingressos reais.</Text>}
      </>}
      {!!error && <Text accessibilityRole="alert" style={{ color: colors.danger }}>{error}</Text>}
      {!order && <View style={{ flexDirection: 'row', gap: 8 }}><ShieldCheck size={18} color={colors.primary} /><Text style={{ color: colors.muted, flex: 1, fontSize: 12 }}>Preço, desconto e vagas são conferidos pelo clube. Reservar não confirma um pagamento.</Text></View>}
    </> : <Text style={{ color: colors.muted }}>Nenhum jogo disponível para compra.</Text>}
  </>;
  return inline ? <View style={{ gap: 14 }}>{content}</View>
    : <Sheet visible={visible} title={title} onClose={onClose} closeDisabled={busy} nearFullScreen>{content}</Sheet>;
}

function SummaryRow({ label, value, total = false }: { label: string; value: string; total?: boolean }) {
  const { colors } = useTheme();
  return <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, justifyContent: 'space-between', borderTopWidth: 1, borderColor: colors.border, paddingTop: 9 }}>
    <Text style={{ flex: 1, color: total ? colors.text : colors.muted, fontWeight: total ? '700' : '500', fontSize: 13 }}>{label}</Text>
    <Text style={{ flexShrink: 1, textAlign: 'right', color: total ? colors.primary : colors.text, fontWeight: '700', fontSize: total ? 24 : 14, lineHeight: total ? 31 : 20 }}>{value}</Text>
  </View>;
}

function QuoteNotice({ remaining, duration, live, update }: { remaining: number; duration: number; live: boolean; update: QuoteUpdate }) {
  const { colors } = useTheme();
  const seconds = live ? Math.ceil(remaining / 1000) : 0;
  const time = `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
  const progress = live ? Math.min(1, remaining / duration) : 0;
  const title = live ? 'Tempo para confirmar' : update === 'failed' ? 'Revisão indisponível' : 'Prazo encerrado';
  const detail = live
    ? update === 'changed' ? 'O valor mudou. Confira o novo total.' : update === 'updated' ? 'Valores e vagas atualizados.' : 'As vagas são reservadas na confirmação.'
    : update === 'failed' ? 'Altere o setor ou a quantidade para revisar de novo.' : 'Atualizando valores e vagas…';

  return <View style={{ gap: 10, padding: 12, borderRadius: 14, borderWidth: 1, borderColor: `${colors.gold}55`, backgroundColor: `${colors.gold}14` }}>
    <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
      <View style={{ width: 34, height: 34, alignItems: 'center', justifyContent: 'center', borderRadius: 10, backgroundColor: `${colors.gold}20` }}>
        <TriangleAlert size={20} color={colors.gold} />
      </View>
      <View style={{ flex: 1, minWidth: 124 }} accessibilityLiveRegion="polite">
        <Text style={{ color: colors.gold, fontSize: 14, lineHeight: 20, fontWeight: '700' }}>{title}</Text>
        <Text style={{ color: colors.text, fontSize: 12, lineHeight: 18 }}>{detail}</Text>
      </View>
      {update === 'updating' ? <ActivityIndicator color={colors.gold} /> : <Text heading accessibilityLabel={`${seconds} segundos restantes`} style={{ color: colors.gold, fontSize: 23, lineHeight: 30, fontWeight: '800', fontVariant: ['tabular-nums'] }}>{time}</Text>}
    </View>
    <View importantForAccessibility="no" style={{ height: 4, borderRadius: 2, backgroundColor: `${colors.gold}30`, overflow: 'hidden' }}>
      <View style={{ height: '100%', width: `${progress * 100}%`, backgroundColor: colors.gold, borderRadius: 2 }} />
    </View>
  </View>;
}
