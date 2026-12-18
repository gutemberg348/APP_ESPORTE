import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Image, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { ArrowUp, BarChart3, ChevronRight, MessageCircle, Newspaper, RotateCcw, ShoppingBag, Ticket, type LucideIcon } from 'lucide-react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../theme/ThemeProvider';
import { club } from '../config/club';
import { patinhoApi, type PatinhoAction, type PatinhoMessage } from '../services/patinho';
import { money } from '../utils/format';
import { Text, TextInput } from './Typography';
import { Sheet } from './Sheet';
import { ProductImage } from './shop/ProductImage';
import { matchTitle, reportPeriods, usePatinhoWorkflow } from './usePatinhoWorkflow';

type Props = {
  admin?: { token: string; onSaved: () => void };
  onOpenChange?: (open: boolean) => void;
};
type ChatRow = PatinhoMessage & { id: number; delivery?: 'sending' | 'failed'; failure?: string };
const mascot = require('../../assets/patinho-avatar.png');
const shortcuts: { action: PatinhoAction; label: string; icon: LucideIcon }[] = [
  { action: 'news', label: 'Criar notícia', icon: Newspaper },
  { action: 'product', label: 'Cadastrar produto', icon: ShoppingBag },
  { action: 'report', label: 'Relatório de ingressos', icon: BarChart3 },
  { action: 'ticket', label: 'Emitir ingresso manual', icon: Ticket },
];

export function PatinhoAssistant(props: Props) {
  return club.id === 'esporte' ? <PatinhoChat {...props} /> : null;
}

function PatinhoChat({ admin, onOpenChange }: Props) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [enabled, setEnabled] = useState(false);
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<ChatRow[]>([]);
  const [input, setInput] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const lock = useRef(false);
  const messageId = useRef(0);
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
  function append(role: PatinhoMessage['role'], content: string) {
    const id = ++messageId.current;
    setMessages(current => [...current, { id, role, content }].slice(-30));
    return id;
  }
  const workflow = usePatinhoWorkflow({ token: admin?.token, append, run, onSaved: admin?.onSaved });

  useEffect(() => {
    let live = true;
    void patinhoApi.status().then(status => { if (live) setEnabled(status.enabled); }).catch(() => {});
    return () => { live = false; };
  }, []);

  function show(opened: boolean) {
    setOpen(opened);
    onOpenChange?.(opened);
  }

  async function run(work: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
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
      const history = messages.filter(row => !row.delivery).slice(-8)
        .map(({ role, content: previous }) => ({ role, content: previous.slice(0, 2200) }));
      const outgoing: ChatRow = { id, role: 'user', content, delivery: 'sending' };
      setMessages(current => [...current.filter(row => row.id !== id), outgoing].slice(-30));
      try {
        const reply = await patinhoApi.chat(content, history, admin?.token);
        if (admin && reply.action) await workflow.start(reply.action);
        else append('assistant', reply.message);
        setMessages(current => current.map(row => row.id === id ? { ...row, delivery: undefined } : row));
      } catch (error) {
        const failure = error instanceof Error ? error.message : 'Falha no envio. Tente novamente.';
        setMessages(current => current.map(row => row.id === id ? { ...row, delivery: 'failed', failure } : row));
      }
    });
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

  if (!enabled) return null;
  const flow = workflow.flow;
  const canSend = !pending && Boolean(input.trim());
  const canRetry = !pending && !flow;
  return <>
    {!open && <Pressable accessibilityRole="button" accessibilityLabel="Conversar com o Patinho"
      onPress={() => show(true)} style={({ pressed }) => [styles.launcher, {
        bottom: Math.max(insets.bottom, admin ? 16 : 10) + (admin ? 8 : 84),
        transform: [{ scale: pressed ? 0.94 : 1 }],
      }]}>
      <PatinhoAvatar size="launcher" />
      <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.launcherBadge}>
        <MessageCircle size={12} color="#65162a" strokeWidth={2.5} />
      </View>
    </Pressable>}
    {open && <Sheet visible centered dialogHeight={600} title="Patinho" titleIcon={<PatinhoAvatar />} description={admin ? 'Assistente da administração' : 'Assistente do Sócio Esporte'} onClose={() => show(false)}
      scrollRef={scroll} onContentSizeChange={() => { if (messages.length) scroll.current?.scrollToEnd({ animated: false }); }}
      footer={<View style={{ gap: 8 }}>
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
      <View style={styles.thread}>
        <AssistantBubble>
          <Text heading style={[styles.welcomeTitle, { color: colors.text }]}>{admin ? 'O que vamos preparar hoje?' : 'Como posso te ajudar?'}</Text>
          <Text style={[styles.supportText, { color: colors.muted }]}>
            {admin ? 'Escolha um atalho ou escreva o que você precisa.' : 'Pergunte sobre ingressos, planos, loja e notícias do Esporte.'}
          </Text>
        </AssistantBubble>
        {!messages.length && !admin && <View style={styles.quickActions}>
          <QuickAction label="Como compro ingresso?" icon={Ticket} disabled={pending} onPress={() => void sendQuestion('Como compro ingresso?')} />
          <QuickAction label="Onde vejo meu plano?" icon={MessageCircle} disabled={pending} onPress={() => void sendQuestion('Onde vejo meu plano?')} />
        </View>}
        {messages.map(row => row.role === 'assistant' ? <AssistantBubble key={row.id}>
          <Text selectable style={[styles.message, { color: colors.text }]}>{row.content}</Text>
        </AssistantBubble> : <View key={row.id} style={styles.userRow}>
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
        {pending && <TypingIndicator />}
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
      </View>
    </Sheet>}
  </>;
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

function TypingIndicator() {
  const { colors } = useTheme();
  const progress = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    let mounted = true;
    const animation = Animated.loop(Animated.timing(progress, {
      toValue: 1, duration: 1040, easing: Easing.linear, useNativeDriver: Platform.OS !== 'web', isInteraction: false,
    }));
    function syncMotion(reduced: boolean) {
      if (!mounted) return;
      animation.stop();
      animation.reset();
      if (!reduced) animation.start();
    }
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
      const listener = (event: MediaQueryListEvent) => syncMotion(event.matches);
      syncMotion(motion.matches);
      motion.addEventListener('change', listener);
      return () => { animation.stop(); motion.removeEventListener('change', listener); };
    }
    const motion = AccessibilityInfo.addEventListener('reduceMotionChanged', syncMotion);
    void AccessibilityInfo.isReduceMotionEnabled().then(syncMotion).catch(() => {});
    return () => { mounted = false; animation.stop(); motion.remove(); };
  }, [progress]);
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
    backgroundColor: '#fff0df', borderWidth: 2, borderColor: '#65162a', alignItems: 'center', justifyContent: 'center' },
  thread: { gap: 12, paddingBottom: 6 },
  welcomeTitle: { fontSize: 17, fontWeight: '800', lineHeight: 23 },
  supportText: { fontSize: 14, lineHeight: 20 },
  privacyNote: { fontSize: 12, lineHeight: 17, paddingHorizontal: 2 },
  quickActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  quickAction: { flexGrow: 1, flexBasis: '46%', minWidth: 156, flexDirection: 'row', alignItems: 'center', gap: 9,
    minHeight: 50, borderWidth: 1, borderRadius: 13, paddingHorizontal: 10, paddingVertical: 7 },
  actionIcon: { width: 30, height: 30, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  actionLabel: { flex: 1, fontSize: 13, fontWeight: '700', lineHeight: 18 },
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
  suggestion: { borderRadius: 20, borderWidth: 1, paddingHorizontal: 11, paddingVertical: 9 },
  preview: { borderWidth: 1, borderRadius: 14, padding: 12, gap: 9 },
  stockRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 5, borderTopWidth: 1 },
  image: { width: '100%', height: 210, borderRadius: 10 },
});
