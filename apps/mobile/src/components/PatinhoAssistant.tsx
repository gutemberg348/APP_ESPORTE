import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { ArrowUp } from 'lucide-react-native';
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
const shortcuts: { action: PatinhoAction; label: string }[] = [
  { action: 'news', label: 'Criar notícia' },
  { action: 'product', label: 'Cadastrar produto' },
  { action: 'report', label: 'Relatório de ingressos' },
  { action: 'ticket', label: 'Emitir ingresso manual' },
];

export function PatinhoAssistant(props: Props) {
  return club.id === 'esporte' ? <PatinhoChat {...props} /> : null;
}

function PatinhoChat({ admin, onOpenChange }: Props) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [enabled, setEnabled] = useState(false);
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<PatinhoMessage[]>([]);
  const [input, setInput] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const lock = useRef(false);
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const append = (role: PatinhoMessage['role'], content: string) => {
    setMessages(current => [...current, { role, content }].slice(-30));
  };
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

  function send(raw: string) {
    const message = raw.trim();
    if (!message || !workflow.acceptsText) return;
    return run(async () => {
      if (workflow.flow) {
        if (workflow.flow.kind !== 'ticket') append('user', message);
        await workflow.answer(message);
      } else {
        const history = messages.slice(-8).map(row => ({ ...row, content: row.content.slice(0, 2200) }));
        const reply = await patinhoApi.chat(message, history, admin?.token);
        append('user', message);
        if (admin && reply.action) await workflow.start(reply.action);
        else append('assistant', reply.message);
      }
      setInput('');
    });
  }

  if (!enabled) return null;
  const flow = workflow.flow;
  return <>
    {!open && <Pressable accessibilityRole="button" accessibilityLabel="Conversar com o Patinho"
      onPress={() => show(true)} style={({ pressed }) => [styles.launcher, {
        bottom: Math.max(insets.bottom, admin ? 16 : 10) + (admin ? 8 : 84), backgroundColor: colors.primaryStrong,
        borderColor: colors.brandBorder, opacity: pressed ? 0.86 : 1,
      }]}>
      <Text accessibilityElementsHidden importantForAccessibility="no" style={styles.mascot}>🦆</Text>
    </Pressable>}
    {open && <Sheet visible centered title="🦆 Patinho" description={admin ? 'Assistente da administração' : 'Assistente do Sócio Esporte'} onClose={() => show(false)}
      scrollRef={scroll} onContentSizeChange={() => { if (messages.length) scroll.current?.scrollToEnd({ animated: false }); }}
      footer={<View style={{ gap: 8 }}>
        {!!error && <Text accessibilityRole="alert" style={{ color: colors.danger, fontSize: 13 }}>{error}</Text>}
        {workflow.acceptsText && <View style={styles.composer}>
          <TextInput accessibilityLabel="Mensagem para o Patinho" placeholder="Escreva sua pergunta…" placeholderTextColor={colors.subtle}
            value={input} onChangeText={setInput} maxLength={1200} editable={!pending} multiline
            style={[styles.input, { color: colors.text, borderColor: colors.border, backgroundColor: colors.soft }]} />
          <Pressable accessibilityRole="button" accessibilityLabel="Enviar mensagem" disabled={pending || !input.trim()} onPress={() => void send(input)}
            style={[styles.send, { backgroundColor: colors.primaryStrong, opacity: pending || !input.trim() ? 0.45 : 1 }]}>
            {pending ? <ActivityIndicator size="small" color={colors.onPrimary} /> : <ArrowUp size={21} color={colors.onPrimary} />}
          </Pressable>
        </View>}
      </View>}>
      <View style={{ gap: 12 }}>
        {!messages.length && <>
          <Text style={{ color: colors.text, fontSize: 16, lineHeight: 23 }}>
            {admin ? 'O que vamos preparar hoje?' : 'Posso ajudar com ingressos, planos, loja e notícias do clube.'}
          </Text>
          {!admin && <View style={styles.suggestions}>
            {['Como compro ingresso?', 'Onde vejo meu plano?'].map(label => <Pressable key={label} accessibilityRole="button"
              disabled={pending} onPress={() => void send(label)} style={[styles.suggestion, { borderColor: colors.border }]}>
              <Text style={{ color: colors.text, fontSize: 13 }}>{label}</Text>
            </Pressable>)}
          </View>}
          <Text style={{ color: colors.muted, fontSize: 12, lineHeight: 17 }}>Mantenha senhas, documentos e dados de pagamento nos formulários do app.</Text>
        </>}
        {messages.map((row, index) => <View key={`${messages.length}-${index}`} style={[styles.bubble, row.role === 'user'
          ? { alignSelf: 'flex-end', backgroundColor: colors.primarySoft }
          : { alignSelf: 'flex-start', backgroundColor: colors.soft }]}>
          <Text selectable style={{ color: colors.text, fontSize: 14, lineHeight: 21 }}>{row.content}</Text>
        </View>)}
        {pending && <Text accessibilityLiveRegion="polite" style={{ color: colors.muted, fontSize: 12 }}>Só um instante…</Text>}
        {admin && !flow && <View style={styles.suggestions}>
          {shortcuts.map(({ label, action }) => <ChoiceButton key={action} label={label} disabled={pending} onPress={() => {
            setInput(''); void run(async () => { append('user', label); await workflow.start(action); });
          }} />)}
        </View>}
        {flow?.kind === 'news' && flow.step === 'review' && <Preview title={flow.title} imageUrl={flow.imageUrl}>
          {flow.illustrative && <Text style={{ color: colors.muted, fontSize: 12 }}>Capa ilustrativa gerada por IA</Text>}
          <Text style={{ color: colors.muted, fontSize: 13 }}>{flow.summary}</Text>
          <Text selectable style={{ color: colors.text, fontSize: 14, lineHeight: 21 }}>{flow.body}</Text>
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
            setError(''); setInput(''); applyChoice();
          }} />)}
        </View>}
      </View>
    </Sheet>}
  </>;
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
  launcher: { position: 'absolute', right: 16, zIndex: 12, elevation: 9, width: 54, height: 54, borderRadius: 28,
    borderWidth: 1, alignItems: 'center', justifyContent: 'center', shadowColor: '#000', shadowOpacity: 0.24,
    shadowRadius: 10, shadowOffset: { width: 0, height: 4 } },
  mascot: { fontSize: 29, lineHeight: 42, textAlign: 'center' },
  composer: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  input: { flex: 1, minWidth: 0, minHeight: 46, maxHeight: 112, borderWidth: 1, borderRadius: 12,
    paddingHorizontal: 12, paddingVertical: 10, fontSize: 14, lineHeight: 20, textAlignVertical: 'top' },
  send: { width: 46, height: 46, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  bubble: { maxWidth: '92%', borderRadius: 14, paddingHorizontal: 12, paddingVertical: 9 },
  suggestions: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  suggestion: { borderRadius: 20, borderWidth: 1, paddingHorizontal: 11, paddingVertical: 9 },
  preview: { borderWidth: 1, borderRadius: 14, padding: 12, gap: 9 },
  image: { width: '100%', height: 210, borderRadius: 10 },
});
