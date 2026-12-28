import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, ActivityIndicator, Animated, Easing, Image, Keyboard, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { ArrowLeft, ArrowUp, ArrowUpRight, BarChart3, ChevronRight, CreditCard, MessageCircle, Newspaper, RotateCcw, ShoppingBag, Ticket, type LucideIcon } from 'lucide-react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { Match } from '@nacional/shared/types';
import { useTheme } from '../theme/ThemeProvider';
import { club } from '../config/club';
import { patinhoApi, type PatinhoAction, type PatinhoCheckout, type PatinhoDestination, type PatinhoLink, type PatinhoMatchPreview, type PatinhoMessage } from '../services/patinho';
import { clubApi } from '../services/club';
import { matchDate, money } from '../utils/format';
import { PatinhoMatchCard } from './PatinhoMatchCard';
import { Text, TextInput } from './Typography';
import { Sheet } from './Sheet';
import { ProductImage } from './shop/ProductImage';
import { TicketSheet } from './TicketSheet';
import { Button, TextAction } from './ui';
import { matchTitle, reportPeriods, usePatinhoWorkflow } from './usePatinhoWorkflow';

type Props = {
  admin?: { token: string; onSaved: () => void };
  guideToken?: string;
  showLauncher?: boolean;
  checkoutRequest?: PatinhoCheckout | null;
  onCheckoutHandled?: () => void;
  onDestination?: (target: PatinhoDestination) => void;
  onOpenChange?: (open: boolean) => void;
};
type ReplyOptions = { links?: PatinhoLink[]; suggestedReplies?: string[] };
type ChatRow = PatinhoMessage & ReplyOptions & { id: number; delivery?: 'sending' | 'failed'; failure?: string };
type MatchReplyLink = { matchId: string; match: PatinhoMatchPreview; checkout?: PatinhoCheckout };

function groupReplyLinks(links: PatinhoLink[] = []) {
  const items: (PatinhoLink | MatchReplyLink)[] = [];
  const games = new Map<string, MatchReplyLink>();
  for (const link of links) {
    const { destination, match } = link;
    if (!match || (destination.kind !== 'match' && destination.kind !== 'checkout')) {
      items.push(link);
      continue;
    }
    let game = games.get(destination.id);
    if (!game) {
      game = { matchId: destination.id, match };
      games.set(destination.id, game);
      items.push(game);
    }
    if (destination.kind === 'checkout') game.checkout = destination;
  }
  return items;
}

function toHistory({ role, content, links }: ChatRow): PatinhoMessage {
  const games = groupReplyLinks(links).flatMap(link => {
    if (!('matchId' in link)) return [];
    const { homeTeam, awayTeam, startsAt, stadium } = link.match;
    return [`${homeTeam} × ${awayTeam} · ${matchDate(startsAt)} · ${stadium}`];
  });
  const context = games.length ? `\nPartidas exibidas, na ordem: ${games.join('\n')}` : '';
  return { role, content: `${content}${context}`.slice(0, 2200) };
}

const mascot = require('../../assets/patinho-avatar.png');
const shortcuts: { action: PatinhoAction; label: string; icon: LucideIcon }[] = [
  { action: 'news', label: 'Criar notícia', icon: Newspaper },
  { action: 'product', label: 'Cadastrar produto', icon: ShoppingBag },
  { action: 'report', label: 'Relatório de ingressos', icon: BarChart3 },
  { action: 'ticket', label: 'Emitir ingresso manual', icon: Ticket },
];
const suggestedQuestions = [
  { label: 'Como compro ingresso?', icon: Ticket },
  { label: 'Quero ser sócio', icon: CreditCard },
  { label: 'Quais camisas estão na loja?', icon: ShoppingBag },
];
const destinationIcons: Record<PatinhoDestination['kind'], LucideIcon> = {
  tickets: Ticket, orders: Ticket, match: Ticket, checkout: Ticket, plans: CreditCard, shop: ShoppingBag, product: ShoppingBag, news: Newspaper,
};

export function PatinhoAssistant(props: Props) {
  return club.id === 'esporte' ? <PatinhoChat {...props} /> : null;
}

function PatinhoChat({ admin, guideToken, showLauncher = true, checkoutRequest, onCheckoutHandled, onDestination, onOpenChange }: Props) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const motion = usePatinhoMotion();
  const [enabled, setEnabled] = useState(false);
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<ChatRow[]>([]);
  const [input, setInput] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [revealingId, setRevealingId] = useState<number | null>(null);
  const [purchase, setPurchase] = useState<PatinhoCheckout | null>(null);
  const [purchaseBusy, setPurchaseBusy] = useState(false);
  const openRef = useRef(false);
  const afterDismiss = useRef<PatinhoDestination | null>(null);
  const lock = useRef(false);
  const messageId = useRef(0);
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const followLatest = useRef(true);
  function append(role: PatinhoMessage['role'], content: string, options?: ReplyOptions) {
    const id = ++messageId.current;
    setMessages(current => [...current, { id, role, content, ...options }].slice(-30));
    return id;
  }
  const workflow = usePatinhoWorkflow({ token: admin?.token, append, run, onSaved: admin?.onSaved });

  useEffect(() => {
    let live = true;
    void patinhoApi.status().then(status => { if (live) setEnabled(status.enabled); }).catch(() => {});
    return () => { live = false; };
  }, []);

  const show = useCallback((opened: boolean) => {
    openRef.current = opened;
    followLatest.current = true;
    if (!opened) {
      setRevealingId(null);
      setPurchase(null);
    }
    setOpen(opened);
    onOpenChange?.(opened);
  }, [onOpenChange]);

  useEffect(() => {
    if (!guideToken || !checkoutRequest) return;
    show(true);
    setPurchase(checkoutRequest);
    onCheckoutHandled?.();
  }, [guideToken, checkoutRequest, onCheckoutHandled, show]);

  const scrollToStart = useCallback(() => scroll.current?.scrollTo({ y: 0, animated: false }), []);
  function returnToChat() {
    if (purchaseBusy) return;
    Keyboard.dismiss();
    followLatest.current = true;
    setPurchase(null);
  }

  function navigateFromReply(target: PatinhoDestination) {
    if (!onDestination || afterDismiss.current) return;
    Keyboard.dismiss();
    if (target.kind === 'checkout' && guideToken) {
      setPurchase(target);
      scrollToStart();
      return;
    }
    if (Platform.OS === 'ios') afterDismiss.current = target;
    show(false);
    if (Platform.OS !== 'ios') onDestination(target);
  }

  function finishDismiss() {
    const target = afterDismiss.current;
    afterDismiss.current = null;
    if (target) onDestination?.(target);
  }

  const finishReply = useCallback((id: number) => setRevealingId(current => current === id ? null : current), []);

  async function run(work: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    followLatest.current = true;
    setRevealingId(null);
    setPending(true);
    setError('');
    try {
      await work();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Tente enviar a mensagem novamente.');
    } finally {
      lock.current = false;
      setPending(false);
    }
  }

  function sendQuestion(content: string, retryId?: number) {
    return run(async () => {
      const id = retryId ?? ++messageId.current;
      const history = messages.filter(row => !row.delivery).slice(-8).map(toHistory);
      const outgoing: ChatRow = { id, role: 'user', content, delivery: 'sending' };
      setMessages(current => [...current.filter(row => row.id !== id), outgoing].slice(-30));
      try {
        const reply = await patinhoApi.chat(content, history, { token: admin?.token ?? guideToken, admin: !!admin });
        if (admin && reply.action) await workflow.start(reply.action);
        else {
          const answerId = append('assistant', reply.message, {
            links: onDestination ? reply.links : undefined,
            suggestedReplies: reply.suggestedReplies,
          });
          if (openRef.current) setRevealingId(answerId);
        }
        setMessages(current => current.map(row => row.id === id ? { ...row, delivery: undefined } : row));
      } catch (error) {
        const failure = error instanceof Error ? error.message : 'Falha no envio. Tente novamente.';
        setMessages(current => current.map(row => row.id === id ? { ...row, delivery: 'failed', failure } : row));
      }
    });
  }

  function sendSuggestion(content: string) {
    if (lock.current) return;
    setInput('');
    void sendQuestion(content);
  }

  function submitDraft() {
    const content = input.trim();
    if (!content || lock.current || !workflow.acceptsText) return;
    if (!workflow.flow) {
      setInput('');
      void sendQuestion(content);
      return;
    }
    const showAnswer = workflow.flow.kind !== 'ticket';
    void run(async () => {
      const id = showAnswer ? append('user', content) : null;
      try {
        await workflow.answer(content);
        setInput('');
      } catch (error) {
        if (id !== null) setMessages(current => current.filter(row => row.id !== id));
        throw error;
      }
    });
  }

  if (!enabled && !purchase) return null;
  const flow = workflow.flow;
  const canSend = !pending && Boolean(input.trim());
  const canRetry = !pending && !flow;
  return <>
    {showLauncher && !open && <PatinhoLauncher bottom={Math.max(insets.bottom, admin ? 16 : 10) + (admin ? 8 : 84)} motion={motion} onPress={() => {
      if (!afterDismiss.current) show(true);
    }} />}
    {(open || !!afterDismiss.current) && <Sheet visible={open} centered nearFullScreen title={purchase ? 'Comprar ingresso' : 'Patinho'} titleIcon={<PatinhoAvatar />}
      description={purchase ? 'Compra pelo Patinho' : admin ? 'Apoio à administração' : 'Atendimento do Esporte'}
      onClose={() => show(false)} onDismiss={finishDismiss} closeDisabled={purchaseBusy}
      scrollRef={scroll} onScroll={({ nativeEvent }) => {
        followLatest.current = nativeEvent.contentSize.height - nativeEvent.layoutMeasurement.height - nativeEvent.contentOffset.y < 72;
      }} onContentSizeChange={() => { if (!purchase && messages.length && followLatest.current) scroll.current?.scrollToEnd({ animated: false }); }}
      footer={!purchase && <View style={{ gap: 8 }}>
        {!!error && <Text accessibilityRole="alert" style={{ color: colors.danger, fontSize: 13 }}>{error}</Text>}
        {workflow.acceptsText && <View style={[styles.composer, { borderColor: colors.border, backgroundColor: colors.soft }]}>
          <TextInput accessibilityLabel="Mensagem para o Patinho" placeholder="Escreva sua pergunta…" placeholderTextColor={colors.subtle}
            value={input} onChangeText={setInput} maxLength={1200} editable={!pending || !flow} multiline
            style={[styles.input, { color: colors.text }]} />
          <Pressable accessibilityRole="button" accessibilityLabel="Enviar mensagem" disabled={!canSend} onPress={submitDraft}
            style={({ pressed }) => [styles.send, { backgroundColor: canSend ? colors.primaryStrong : colors.primarySoft, opacity: pressed ? 0.8 : 1 }]}>
            <ArrowUp size={21} color={canSend ? colors.onPrimary : colors.muted} />
          </Pressable>
        </View>}
      </View>}>
      {purchase ? <PatinhoTicketCheckout key={purchase.id} purchase={purchase} busy={purchaseBusy} onBack={returnToChat}
        onBusyChange={setPurchaseBusy} onStepChange={scrollToStart} onOrders={() => navigateFromReply({ kind: 'orders' })}
        onGames={() => navigateFromReply({ kind: 'tickets' })} /> : <View style={styles.thread}>
        <AssistantBubble>
          <Text heading style={[styles.welcomeTitle, { color: colors.text }]}>{admin ? 'O que vamos preparar hoje?' : 'Oi! Como posso te ajudar?'}</Text>
          <Text style={[styles.supportText, { color: colors.muted }]}>
            {admin ? 'Escreva o que você precisa ou escolha um atalho.' : 'Escreva do seu jeito. Se faltar algum detalhe, eu pergunto.'}
          </Text>
        </AssistantBubble>
        {!messages.length && !admin && <View style={styles.quickActions}>
          {suggestedQuestions.map(({ label, icon }) => <QuickAction key={label} label={label} icon={icon} disabled={pending} onPress={() => sendSuggestion(label)} />)}
        </View>}
        {messages.map(row => row.role === 'assistant' ? <AssistantMessage key={row.id} row={row} animate={motion && revealingId === row.id}
          onComplete={finishReply} onDestination={navigateFromReply}
          onSuggest={!flow && !pending && row.id === messages.at(-1)?.id ? sendSuggestion : undefined} /> : <View key={row.id} style={styles.userRow}>
          <View style={[styles.bubble, styles.userBubble, { backgroundColor: colors.primaryStrong }]}>
            <Text selectable style={[styles.message, { color: colors.onPrimary }]}>{row.content}</Text>
          </View>
          {row.delivery === 'failed' && <View style={styles.failedRow}>
            <Text role="status" style={[styles.retryText, styles.failure, { color: colors.danger }]}>{row.failure}</Text>
            {canRetry && <Pressable accessibilityRole="button" accessibilityLabel="Tentar enviar novamente" onPress={() => void sendQuestion(row.content, row.id)} style={styles.retry}>
              <RotateCcw size={13} color={colors.primary} />
              <Text style={[styles.retryText, { color: colors.primary, fontWeight: '700' }]}>Tentar novamente</Text>
            </Pressable>}
          </View>}
        </View>)}
        {pending && <TypingIndicator motion={motion} />}
        {admin && !flow && !pending && <View style={styles.quickActions}>
          {shortcuts.map(({ label, action, icon }) => <QuickAction key={action} label={label} icon={icon} disabled={pending} onPress={() => {
            void run(async () => { setInput(''); append('user', label); await workflow.start(action); });
          }} />)}
        </View>}
        {!messages.length && <Text style={[styles.privacyNote, { color: colors.muted }]}>Mantenha senhas, documentos e dados de pagamento nos formulários do app.</Text>}
        {flow?.kind === 'news' && flow.step === 'review' && <Preview title={flow.title} imageUrl={flow.imageUrl}>
          {flow.illustrative && <Text style={{ color: colors.muted, fontSize: 12 }}>Capa ilustrativa gerada por IA</Text>}
          <Text style={{ color: colors.muted, fontSize: 13 }}>{flow.summary}</Text>
          <Text selectable style={{ color: colors.text, fontSize: 14, lineHeight: 21 }}>{flow.body}</Text>
        </Preview>}
        {flow?.kind === 'product' && flow.step === 'confirm-stock' && <Preview title="Estoque inicial">
          {flow.variants.map(variant => <View key={variant.sku} style={[styles.stockRow, { borderColor: colors.border }]}>
            <Text style={{ color: colors.text, flex: 1 }}>{variant.label}</Text>
            <Text style={{ color: colors.primary, fontWeight: '700' }}>{variant.initialStock} un.</Text>
          </View>)}
        </Preview>}
        {flow?.kind === 'product' && flow.step === 'review' && <Preview title={flow.name} imageUrl={flow.imageUrl}>
          <Text style={{ color: colors.text, fontWeight: '700' }}>{money(flow.priceCents)}</Text>
          <Text style={{ color: colors.muted }}>{flow.category}</Text>
          <Text style={{ color: colors.text, lineHeight: 20 }}>{flow.variants.map(variant => `${variant.label} · ${variant.initialStock} un.`).join('\n')}</Text>
          <Text style={{ color: colors.muted }}>{flow.weightGrams} g · {flow.widthCm} × {flow.heightCm} × {flow.lengthCm} cm</Text>
          {!!flow.description && <Text style={{ color: colors.muted }}>{flow.description}</Text>}
        </Preview>}
        {flow?.kind === 'report' && flow.data && <Preview title={`Ingressos · ${reportPeriods[flow.data.range]}`}>
          <ReportLine title="App" issued={flow.data.onlineIssued} used={flow.data.onlineUsed} revenue={`Bruto registrado ${money(flow.data.onlineGrossCents)} · Estornos ${money(flow.data.onlineRefundedCents)}`} />
          <ReportLine title="Bilheteria" issued={flow.data.counterIssued} used={flow.data.counterUsed} revenue={`Pedidos pagos ${money(flow.data.counterPaidCents)}`} />
          <Text style={{ color: colors.muted, fontSize: 12 }}>Período pela data do pedido ou da emissão, no horário de Patos.</Text>
        </Preview>}
        {flow?.kind === 'ticket' && flow.step === 'review' && flow.match && flow.lot && <Preview title={matchTitle(flow.match)}>
          <Text style={{ color: colors.text }}>{flow.holder} · {money(flow.lot.precoCentavos)}</Text>
          <Text style={{ color: colors.muted }}>{flow.sector?.setor.nome} · {flow.lot.nome}</Text>
          {flow.seat && <Text style={{ color: colors.muted }}>Bloco {flow.seat.blocoEscolhido} · Fileira {flow.seat.fileiraEscolhida} · Assento {flow.seat.assentoEscolhido}</Text>}
        </Preview>}
        {!!workflow.ticketCode && <Preview title="Código do ingresso"><Text selectable style={{ color: colors.text }}>{workflow.ticketCode}</Text></Preview>}
        {!!workflow.choices.length && <View style={styles.suggestions}>
          {workflow.choices.map(({ label, primary, run: applyChoice }) => <ChoiceButton key={label} label={label} primary={primary} disabled={pending} onPress={() => {
            if (lock.current) return;
            setError(''); setInput(''); append('user', label); applyChoice();
          }} />)}
        </View>}
      </View>}
    </Sheet>}
  </>;
}

function PatinhoTicketCheckout({ purchase, busy, onBack, onBusyChange, onStepChange, onOrders, onGames }: {
  purchase: PatinhoCheckout; busy: boolean; onBack: () => void; onBusyChange: (busy: boolean) => void;
  onStepChange: () => void; onOrders: () => void; onGames: () => void;
}) {
  const { colors } = useTheme();
  const [match, setMatch] = useState<Match>();
  const [status, setStatus] = useState<'loading' | 'found' | 'absent' | 'error'>('loading');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    setStatus('loading');
    void clubApi.matches().then(matches => {
      if (!active) return;
      const selected = matches.find(row => row.id === purchase.id);
      setMatch(selected);
      setStatus(selected ? 'found' : 'absent');
    }).catch(() => { if (active) setStatus('error'); });
    return () => { active = false; };
  }, [purchase.id, attempt]);
  return <View style={{ gap: 12 }}>
    <TextAction icon={ArrowLeft} label="Voltar à conversa" onPress={onBack} disabled={busy} />
    {status === 'loading' && <ActivityIndicator accessibilityLabel="Consultando a partida" color={colors.primary} />}
    {status === 'error' && <><Text role="alert" style={{ color: colors.muted }}>Não consegui consultar a partida agora.</Text><Button secondary label="Tentar novamente" onPress={() => setAttempt(value => value + 1)} /></>}
    {status === 'absent' && <><Text role="alert" style={{ color: colors.muted }}>Esta partida saiu da agenda de jogos disponíveis.</Text><Button secondary label="Ver outros jogos" onPress={onGames} /></>}
    {status === 'found' && match && <TicketSheet visible inline selectedMatch={match} initialQuantity={purchase.quantity}
      onClose={onBack} onMyTickets={onOrders} onBusyChange={onBusyChange} onStepChange={onStepChange} />}
  </View>;
}

function PatinhoAvatar({ size = 'header' }: { size?: 'header' | 'launcher' | 'thread' }) {
  return <LinearGradient pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
    colors={['#b93649', '#71182c', '#350f1a']} start={{ x: 0.12, y: 0 }} end={{ x: 0.85, y: 1 }}
    style={[styles.avatar, size === 'launcher' && styles.launcherAvatar, size === 'thread' && styles.threadAvatar]}>
    <View style={[styles.avatarRing, size === 'launcher' && styles.launcherRing]} />
    <Image accessible={false} source={mascot} resizeMode="contain"
      style={[styles.avatarImage, size === 'launcher' && styles.launcherImage, size === 'thread' && styles.threadAvatarImage]} />
  </LinearGradient>;
}

function AssistantBubble({ children }: React.PropsWithChildren) {
  const { colors } = useTheme();
  return <View style={styles.assistantRow}>
    <PatinhoAvatar size="thread" />
    <View style={[styles.bubble, styles.assistantBubble, { backgroundColor: colors.soft, borderColor: colors.border }]}>{children}</View>
  </View>;
}

function usePatinhoMotion() {
  const [motion, setMotion] = useState(false);
  useEffect(() => {
    let mounted = true;
    const syncMotion = (reduced: boolean) => { if (mounted) setMotion(!reduced); };
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      const query = window.matchMedia('(prefers-reduced-motion: reduce)');
      const listener = (event: MediaQueryListEvent) => syncMotion(event.matches);
      syncMotion(query.matches);
      query.addEventListener('change', listener);
      return () => query.removeEventListener('change', listener);
    }
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', syncMotion);
    void AccessibilityInfo.isReduceMotionEnabled().then(syncMotion).catch(() => {});
    return () => { mounted = false; subscription.remove(); };
  }, []);
  return motion;
}

function usePatinhoLoop(motion: boolean, duration: number) {
  const progress = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!motion) return;
    const animation = Animated.loop(Animated.timing(progress, {
      toValue: 1, duration, easing: Easing.linear, useNativeDriver: Platform.OS !== 'web', isInteraction: false,
    }));
    animation.start();
    return () => { animation.stop(); progress.setValue(0); };
  }, [progress, motion, duration]);
  return progress;
}

function PatinhoLauncher({ bottom, motion, onPress }: { bottom: number; motion: boolean; onPress: () => void }) {
  const { colors } = useTheme();
  const progress = usePatinhoLoop(motion, 3900);
  const opacity = progress.interpolate({ inputRange: [0, 0.1, 0.45, 1], outputRange: [0, 0.6, 0, 0] });
  const scale = progress.interpolate({ inputRange: [0, 0.45, 1], outputRange: [1, 1.42, 1.42] });
  return <Pressable accessibilityRole="button" accessibilityLabel="Conversar com o Patinho" onPress={onPress}
    style={({ pressed }) => [styles.launcher, { bottom, transform: [{ scale: pressed ? 0.94 : 1 }] }]}>
    {motion && <Animated.View pointerEvents="none" accessible={false} style={[styles.pulse, { borderColor: colors.primary, opacity, transform: [{ scale }] }]} />}
    <PatinhoAvatar size="launcher" />
    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.launcherBadge}>
      <MessageCircle size={12} color="#fff0df" strokeWidth={2.3} />
    </View>
  </Pressable>;
}

function AssistantMessage({ row, animate, onComplete, onDestination, onSuggest }: {
  row: ChatRow; animate: boolean; onComplete: (id: number) => void; onDestination: (target: PatinhoDestination) => void;
  onSuggest?: (content: string) => void;
}) {
  const { colors } = useTheme();
  const characters = useMemo(() => Array.from(row.content), [row.content]);
  const links = useMemo(() => groupReplyLinks(row.links), [row.links]);
  const [visibleCharacters, setVisibleCharacters] = useState(1);
  useEffect(() => {
    if (!animate) return;
    const started = performance.now();
    const duration = Math.min(3300, Math.max(430, characters.length * 16));
    const timer = setInterval(() => {
      const fraction = Math.min(1, (performance.now() - started) / duration);
      setVisibleCharacters(Math.max(1, Math.ceil(fraction * characters.length)));
      if (fraction === 1) { clearInterval(timer); onComplete(row.id); }
    }, 28);
    return () => clearInterval(timer);
  }, [animate, characters, onComplete, row.id]);

  return <View style={styles.replyGroup}>
    <AssistantBubble>
      <Text selectable={!animate} accessibilityLabel={row.content} style={[styles.message, { color: colors.text }]}>
        {animate ? characters.slice(0, visibleCharacters).join('') : row.content}
        {animate && <Text style={{ color: colors.primary }}> ▏</Text>}
      </Text>
    </AssistantBubble>
    {!animate && onSuggest && !!row.suggestedReplies?.length && <View style={[styles.suggestions, styles.replySuggestions]}>
      {row.suggestedReplies.map(label => <ChoiceButton key={label} label={label} disabled={false} onPress={() => onSuggest(label)} />)}
    </View>}
    {!animate && !!links.length && <View style={styles.replyLinks}>
      {links.map(link => {
        if ('matchId' in link) {
          const { matchId, match, checkout } = link;
          return <View key={matchId} style={styles.replyMatch}>
            <PatinhoMatchCard match={match}
              onDetails={() => onDestination({ kind: 'match', id: matchId })}
              onCheckout={checkout && (() => onDestination(checkout))} />
          </View>;
        }
        const Icon = destinationIcons[link.destination.kind];
        const purchaseLink = link.destination.kind === 'checkout';
        const accent = purchaseLink ? colors.onPrimary : colors.primary;
        return <Pressable key={`${link.destination.kind}:${'id' in link.destination ? link.destination.id : ''}`}
          accessibilityRole="button" accessibilityLabel={link.detail ? `${link.label}, ${link.detail}` : link.label} onPress={() => onDestination(link.destination)}
          style={({ pressed }) => [styles.replyLink, {
            borderColor: purchaseLink ? colors.primaryStrong : colors.brandBorder,
            backgroundColor: purchaseLink ? colors.primaryStrong : pressed ? colors.primarySoft : colors.surface,
            opacity: pressed && purchaseLink ? 0.84 : 1,
          }]}>
          <View style={[styles.actionIcon, { backgroundColor: purchaseLink ? colors.onPrimary + '24' : colors.primarySoft }]}><Icon size={16} color={accent} /></View>
          <View style={styles.replyLinkCopy}>
            <Text style={[styles.actionLabel, { flex: 0, color: purchaseLink ? colors.onPrimary : colors.text }]}>{link.label}</Text>
            {!!link.detail && <Text style={[styles.replyDetail, { color: purchaseLink ? colors.onPrimary : colors.muted, opacity: purchaseLink ? 0.9 : 1 }]}>{link.detail}</Text>}
          </View>
          <ArrowUpRight size={16} color={accent} strokeWidth={1.8} />
        </Pressable>;
      })}
    </View>}
  </View>;
}

function TypingIndicator({ motion }: { motion: boolean }) {
  const { colors } = useTheme();
  const progress = usePatinhoLoop(motion, 1040);
  return <AssistantBubble>
    <View role="status" accessibilityLiveRegion="polite" accessibilityLabel="Patinho está digitando" style={styles.typing}>
      <Text style={[styles.typingLabel, { color: colors.muted }]}>Digitando</Text>
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.dots}>
        {[0.06, 0.24, 0.42].map(start => {
          const inputRange = [0, start, start + 0.16, start + 0.32, 1];
          const opacity = progress.interpolate({ inputRange, outputRange: [0.52, 0.52, 1, 0.52, 0.52] });
          const translateY = progress.interpolate({ inputRange, outputRange: [0, 0, -3, 0, 0] });
          return <Animated.View key={start} style={[styles.dot, { backgroundColor: colors.primary, opacity, transform: [{ translateY }] }]} />;
        })}
      </View>
    </View>
  </AssistantBubble>;
}

function QuickAction({ label, icon: Icon, disabled, onPress }: { label: string; icon: LucideIcon; disabled: boolean; onPress: () => void }) {
  const { colors } = useTheme();
  return <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled} onPress={onPress}
    style={({ pressed }) => [styles.quickAction, { borderColor: colors.border, backgroundColor: pressed ? colors.primarySoft : colors.surface, opacity: disabled ? 0.55 : 1 }]}>
    <View style={[styles.actionIcon, { backgroundColor: colors.primarySoft }]}>
      <Icon size={17} color={colors.primary} />
    </View>
    <Text style={[styles.actionLabel, { color: colors.text }]}>{label}</Text>
    <ChevronRight size={15} color={colors.muted} />
  </Pressable>;
}

function ChoiceButton({ label, onPress, primary, disabled }: { label: string; onPress: () => void; primary?: boolean; disabled: boolean }) {
  const { colors } = useTheme();
  return <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled} onPress={onPress}
    style={[styles.suggestion, { borderColor: primary ? colors.primaryStrong : colors.border, backgroundColor: primary ? colors.primaryStrong : colors.surface, opacity: disabled ? 0.55 : 1 }]}>
    <Text style={{ color: primary ? colors.onPrimary : colors.text, fontSize: 13, fontWeight: primary ? '700' : '500' }}>{label}</Text>
  </Pressable>;
}

function Preview({ title, imageUrl, children }: React.PropsWithChildren<{ title: string; imageUrl?: string | null }>) {
  const { colors } = useTheme();
  return <View style={[styles.preview, { backgroundColor: colors.surface, borderColor: colors.border }]}>
    <Text heading style={{ color: colors.text, fontSize: 17, lineHeight: 23, fontWeight: '700' }}>{title}</Text>
    {imageUrl && <ProductImage uri={imageUrl} label="Foto da prévia" style={styles.image} />}
    {children}
  </View>;
}

function ReportLine({ title, issued, used, revenue }: { title: string; issued: number; used: number; revenue: string }) {
  const { colors } = useTheme();
  return <View style={{ gap: 4 }}>
    <Text style={{ color: colors.text, fontWeight: '700' }}>{title}</Text>
    <Text style={{ color: colors.text }}>{issued} emitidos · {used} utilizados</Text>
    <Text style={{ color: colors.muted, fontSize: 12 }}>{revenue}</Text>
  </View>;
}

const styles = StyleSheet.create({
  launcher: { position: 'absolute', right: 16, zIndex: 12, width: 62, height: 62, borderRadius: 31,
    backgroundColor: '#71182c', elevation: 9, shadowColor: '#2e0712', shadowOpacity: 0.45,
    shadowRadius: 12, shadowOffset: { width: 0, height: 5 } },
  pulse: { ...StyleSheet.absoluteFill, borderRadius: 31, borderWidth: 1.5 },
  avatar: { width: 46, height: 46, borderRadius: 23, borderWidth: 1, borderColor: '#ed9e9e90',
    alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  avatarRing: { ...StyleSheet.absoluteFill, margin: 3, borderRadius: 99, borderWidth: 1, borderColor: '#ffdaaf40' },
  avatarImage: { width: 40, height: 40 },
  threadAvatar: { width: 29, height: 29, borderRadius: 15 },
  threadAvatarImage: { width: 25, height: 25 },
  launcherAvatar: { width: 62, height: 62, borderRadius: 31 },
  launcherRing: { margin: 4 },
  launcherImage: { width: 56, height: 56, marginTop: 3 },
  launcherBadge: { position: 'absolute', right: -1, bottom: -1, width: 23, height: 23, borderRadius: 12,
    backgroundColor: '#8d2639', borderWidth: 1.5, borderColor: '#f2b3b1', alignItems: 'center', justifyContent: 'center' },
  thread: { gap: 12, paddingBottom: 6 },
  welcomeTitle: { fontSize: 17, fontWeight: '800', lineHeight: 23 },
  supportText: { fontSize: 14, lineHeight: 20 },
  privacyNote: { fontSize: 12, lineHeight: 17, paddingHorizontal: 2 },
  quickActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  quickAction: { flexGrow: 1, flexBasis: '46%', minWidth: 156, flexDirection: 'row', alignItems: 'center', gap: 9,
    minHeight: 50, borderWidth: 1, borderRadius: 13, paddingHorizontal: 10, paddingVertical: 7 },
  actionIcon: { width: 30, height: 30, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  actionLabel: { flex: 1, fontSize: 13, fontWeight: '700', lineHeight: 18 },
  replyGroup: { gap: 6 },
  replySuggestions: { marginLeft: 37 },
  replyLinks: { marginLeft: 37, gap: 6 },
  replyMatch: { marginLeft: -18 },
  replyLink: { flexDirection: 'row', alignItems: 'center', gap: 9, borderWidth: 1, borderRadius: 13,
    paddingHorizontal: 10, paddingVertical: 8, minHeight: 46 },
  replyLinkCopy: { flex: 1, minWidth: 0, gap: 1 },
  replyDetail: { fontSize: 12, lineHeight: 17 },
  composer: { flexDirection: 'row', alignItems: 'flex-end', gap: 5, padding: 5, borderWidth: 1, borderRadius: 19 },
  input: { flex: 1, minWidth: 0, minHeight: 44, maxHeight: 112, borderRadius: 13,
    paddingHorizontal: 9, paddingVertical: 10, fontSize: 16, lineHeight: 22, textAlignVertical: 'top' },
  send: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  assistantRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, maxWidth: '94%', alignSelf: 'flex-start' },
  userRow: { maxWidth: '85%', alignSelf: 'flex-end', alignItems: 'flex-end', gap: 4 },
  bubble: { borderRadius: 17, paddingHorizontal: 13, paddingVertical: 10 },
  assistantBubble: { flexShrink: 1, minWidth: 0, borderWidth: 1, borderBottomLeftRadius: 5, gap: 3 },
  userBubble: { maxWidth: '100%', borderBottomRightRadius: 5 },
  message: { fontSize: 15, lineHeight: 22 },
  failedRow: { alignItems: 'flex-end', gap: 2 },
  failure: { textAlign: 'right' },
  retry: { minHeight: 34, flexDirection: 'row', alignItems: 'center', gap: 5 },
  retryText: { fontSize: 12, lineHeight: 17 },
  typing: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  typingLabel: { fontSize: 13, lineHeight: 18 },
  dots: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  dot: { width: 5, height: 5, borderRadius: 3 },
  suggestions: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  suggestion: { minHeight: 44, justifyContent: 'center', borderRadius: 20, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 8 },
  preview: { borderWidth: 1, borderRadius: 14, padding: 12, gap: 9 },
  stockRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 5, borderTopWidth: 1 },
  image: { width: '100%', height: 210, borderRadius: 10 },
});
