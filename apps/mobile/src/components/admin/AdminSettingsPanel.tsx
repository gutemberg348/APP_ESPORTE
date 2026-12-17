import React, { useEffect, useState } from 'react';
import { Pressable, useWindowDimensions, View } from 'react-native';
import { Building2, ChevronDown, CirclePercent, CreditCard, Settings2, ShoppingBag, Ticket, Users } from 'lucide-react-native';
import type { BusinessSettings, AdminReward } from '@nacional/shared/settings';
import { clubChannelUrl } from '@nacional/shared/club-channel';
import { club } from '../../config/club';
import { settingsApi } from '../../services/settings';
import { useSession } from '../../providers/SessionProvider';
import { useTheme } from '../../theme/ThemeProvider';
import { Text } from '../Typography';
import { Panel } from '../ui';
import { Sheet } from '../Sheet';
import { AdminButton, AdminField, AdminFormGrid, AdminNotice, AdminSection, AdminSelect, AdminToggle } from './AdminControls';
import { useShopAction } from './shop/useShopAction';
import { AdminPagBankPanel } from './AdminPagBankPanel';
import { AdminFinanceSettings } from './AdminFinancePanel';
import { AdminPartnersPanel } from './AdminPartnersPanel';
import { AdminShopPanel } from './shop/AdminShopPanel';

const sections = [
  { id: 'general', title: 'Geral', description: 'Prazos, canais do clube e recompensas', icon: Settings2 },
  { id: 'commission', title: 'Comissão por venda', description: 'Percentuais, valores fixos e taxas', icon: CirclePercent },
  { id: 'pagbank', title: 'PagBank', description: 'Credenciais e conta do clube', icon: CreditCard },
  { id: 'shop', title: 'Loja', description: 'Produtos, estoque, frete e retirada', icon: ShoppingBag },
  { id: 'tickets', title: 'Ingressos e setores', description: 'Preços, lotes, estádios e capacidade', icon: Ticket },
  { id: 'plans', title: 'Planos de sócio', description: 'Mensalidades, descontos e benefícios', icon: Users },
  { id: 'partners', title: 'Parceiros', description: 'Cashback, comissão e recebedores', icon: Building2 },
] as const;
type SettingsSection = typeof sections[number]['id'];

const fields = [
  ['membershipPaymentMinutes', 'Pagamento da associação (minutos)', 1, 1440],
  ['ticketReservationMinutes', 'Reserva de ingresso (minutos)', 1, 1440],
  ['shopReservationMinutes', 'Reserva de produtos (minutos)', 1, 1440],
  ['shopQuoteMinutes', 'Validade da cotação de frete (minutos)', 1, 60],
  ['cashChargeMinutes', 'Cobrança do parceiro (minutos)', 1, 1440],
  ['shopPendingOrderLimit', 'Pedidos pendentes por cliente na loja', 1, 20],
  ['checkInPoints', 'Pontos por check-in', 1, 100000],
] as const;
function integer(value: string, min: number, max: number, label: string) {
  if (!/^\d+$/.test(value) || Number(value) < min || Number(value) > max) throw new Error(`${label}: informe um inteiro entre ${min} e ${max}.`);
  return Number(value);
}
export function AdminSettingsPanel({ refreshKey, matchSettings, planSettings }: {
  refreshKey: number;
  matchSettings: React.ReactNode;
  planSettings: React.ReactNode;
}) {
  const { token } = useSession();
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const [section, setSection] = useState<SettingsSection>('general');

  return <View style={{ gap: 20 }}>
    <Panel style={{ gap: 14 }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
        {sections.map(({ id, title, description, icon: Icon }) => {
          const active = id === section;
          return <Pressable key={id} accessibilityRole="button" accessibilityLabel={title} aria-expanded={active}
            onPress={() => setSection(id)}
            style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 10, flexBasis: width < 600 ? '45%' : 220, flexGrow: 1, flexShrink: 1, minWidth: 0, minHeight: 66, padding: 12, borderWidth: 1, borderRadius: 8, borderColor: active ? colors.primary : colors.border, backgroundColor: active ? colors.primarySoft : pressed ? colors.soft : colors.surface })}>
            <Icon size={18} color={active ? colors.primary : colors.muted} />
            <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
              <Text style={{ color: colors.text, fontSize: 14, fontWeight: '600' }}>{title}</Text>
              <Text style={{ color: colors.muted, fontSize: 12, lineHeight: 17 }}>{description}</Text>
            </View>
            {width >= 600 && <ChevronDown size={16} color={active ? colors.primary : colors.subtle} style={{ transform: [{ rotate: active ? '180deg' : '0deg' }] }} />}
          </Pressable>;
        })}
      </View>
    </Panel>
    {section === 'general' && <GeneralSettingsPanel refreshKey={refreshKey} />}
    {section === 'commission' && <AdminFinanceSettings refreshKey={refreshKey} />}
    {section === 'pagbank' && token && <AdminPagBankPanel token={token} refreshKey={refreshKey} />}
    {section === 'shop' && <AdminShopPanel refreshKey={refreshKey} />}
    {section === 'tickets' && matchSettings}
    {section === 'plans' && planSettings}
    {section === 'partners' && <AdminPartnersPanel refreshKey={refreshKey} />}
  </View>;
}

function GeneralSettingsPanel({ refreshKey }: { refreshKey: number }) {
  const { token } = useSession(), { colors } = useTheme();
  const [settings, setSettings] = useState<BusinessSettings | null>(null), [rewards, setRewards] = useState<AdminReward[]>([]), [edit, setEdit] = useState<AdminReward | null | undefined>(), [notice, setNotice] = useState('');
  const { busy, error, run } = useShopAction();
  async function load() { const [config, items] = await Promise.all([settingsApi.settings(token!), settingsApi.rewards(token!)]); setSettings(config); setRewards(items); }
  useEffect(() => { if (token) void run(load); }, [token, refreshKey]);
  return <View style={{ gap: 22 }}>
    {!!error && <AdminNotice tone="error">{error}</AdminNotice>}{!!notice && <AdminNotice>{notice}</AdminNotice>}
    <AdminNotice>Alterações valem para novas operações. Pedidos, taxas já conciliadas, prazos de reservas existentes e resgates anteriores mantêm os valores registrados.</AdminNotice>
    {settings ? <SettingsForm key={`${settings.version}:${settings.updatedAt}`} settings={settings} onSaved={async () => { await load(); setNotice('Configurações salvas.'); }} /> : <Text style={{ color: colors.muted }}>Carregando configurações…</Text>}
    <Panel><AdminSection title="Recompensas de pontos" description="Cadastre experiências, custo em pontos, vagas disponíveis e disponibilidade no app.">
      <AdminButton label="Cadastrar recompensa" primary disabled={busy} onPress={() => setEdit(null)} />
      {!rewards.length && <Text style={{ color: colors.muted }}>Nenhuma recompensa cadastrada.</Text>}
      {rewards.map((reward) => <View key={reward.id} style={{ borderTopWidth: 1, borderColor: colors.border, paddingTop: 14, flexDirection: 'row', alignItems: 'center', gap: 12 }}><View style={{ flex: 1, minWidth: 0 }}><Text style={{ color: colors.text, fontWeight: '600' }}>{reward.title}</Text><Text style={{ color: colors.muted, fontSize: 12 }}>{reward.cost.toLocaleString('pt-BR')} pontos · {reward.stock} vagas · {reward.active ? 'Ativa' : 'Inativa'}</Text></View><AdminButton label="Editar" size="small" disabled={busy} onPress={() => setEdit(reward)} /></View>)}
    </AdminSection></Panel>
    {edit !== undefined && <RewardForm current={edit} onClose={() => setEdit(undefined)} onSaved={async () => { setEdit(undefined); await load(); setNotice('Recompensa salva.'); }} />}
  </View>;
}
function SettingsForm({ settings, onSaved }: { settings: BusinessSettings; onSaved: () => Promise<void> }) {
  const { token } = useSession();
  const [values, setValues] = useState(() => Object.fromEntries(fields.map(([key]) => [key, String(settings[key])]))), [enabled, setEnabled] = useState(settings.checkInEnabled);
  const [instagram, setInstagram] = useState(settings.instagramUrl || '');
  const [youtube, setYoutube] = useState(settings.youtubeUrl || '');
  const { busy, error, run } = useShopAction();
  const change = (key: string, value: string) => { setValues((old) => ({ ...old, [key]: value })); };
  return <Panel style={{ gap: 20 }}><AdminSection title={club.tvName} description="Escolha os canais que aparecem no app. Apague o endereço para retirar o botão.">
    <AdminFormGrid>
      <AdminField label="Instagram oficial" placeholder="https://www.instagram.com/perfil" value={instagram} onChange={setInstagram} keyboardType="url" autoCapitalize="none" autoCorrect={false} maxLength={2048} editable={!busy} />
      <AdminField label="Canal do YouTube" placeholder="https://www.youtube.com/@canal" value={youtube} onChange={setYoutube} keyboardType="url" autoCapitalize="none" autoCorrect={false} maxLength={2048} editable={!busy} />
    </AdminFormGrid>
  </AdminSection><AdminSection title="Reservas e participação" description="O prazo do ingresso também respeita o encerramento das vendas e o início do jogo.">
    <AdminFormGrid>{fields.map(([key, label, min, max]) => <AdminField key={key} label={label} value={values[key] || ''} onChange={(value) => change(key, value)} keyboardType="number-pad" maxLength={6} hint={`${min} a ${max}`} editable={!busy} required />)}</AdminFormGrid>
    <AdminToggle label="Check-in diário habilitado" value={enabled} onChange={(value) => { setEnabled(value); }} disabled={busy} />
  </AdminSection>
    {!!error && <AdminNotice tone="error">{error}</AdminNotice>}
    <AdminButton label="Salvar configurações" primary loading={busy} onPress={() => void run(async () => {
      const data = Object.fromEntries(fields.map(([key, label, min, max]) => [key, integer(values[key] || '', min, max, label)])) as unknown as Pick<BusinessSettings, typeof fields[number][0]>;
      const instagramUrl = clubChannelUrl('instagram', instagram), youtubeUrl = clubChannelUrl('youtube', youtube);
      if (instagram.trim() && !instagramUrl) throw new Error('Confira o link HTTPS do perfil no Instagram.');
      if (youtube.trim() && !youtubeUrl) throw new Error('Confira o link HTTPS do canal no YouTube.');
      await settingsApi.save(token!, { ...data, instagramUrl, youtubeUrl, checkInEnabled: enabled, version: settings.version }); await onSaved();
    })} />
  </Panel>;
}
function RewardForm({ current, onClose, onSaved }: { current: AdminReward | null; onClose: () => void; onSaved: () => Promise<void> }) {
  const { token } = useSession();
  const [title, setTitle] = useState(current?.title || ''), [description, setDescription] = useState(current?.description || ''), [cost, setCost] = useState(String(current?.cost ?? 100)), [stock, setStock] = useState(String(current?.stock ?? 0)), [icon, setIcon] = useState(current?.icon || 'gift'), [active, setActive] = useState(current?.active ?? false);
  const { busy, error, run } = useShopAction();
  return <Sheet visible title={current ? 'Editar recompensa' : 'Nova recompensa'} onClose={busy ? () => {} : onClose}>
    <AdminField label="Nome" value={title} onChange={setTitle} maxLength={100} required editable={!busy} />
    <AdminField label="Descrição e condições" value={description} onChange={setDescription} maxLength={2000} multiline editable={!busy} />
    <AdminFormGrid><AdminField label="Custo em pontos" value={cost} onChange={setCost} keyboardType="number-pad" maxLength={8} required editable={!busy} /><AdminField label="Vagas disponíveis" value={stock} onChange={setStock} keyboardType="number-pad" maxLength={7} required editable={!busy} /></AdminFormGrid>
    <AdminSelect label="Ícone" value={icon} onChange={setIcon} disabled={busy} options={[{ value: 'gift', label: 'Presente' }, { value: 'flag', label: 'Bandeira' }, { value: 'camera', label: 'Foto' }, { value: 'shirt', label: 'Camisa' }]} />
    <AdminToggle label="Disponível no app" value={active} onChange={setActive} disabled={busy} />
    <AdminNotice>Inativar preserva o histórico. O custo de resgates realizados permanece registrado. Se alguém resgatar durante a edição, atualize a lista antes de salvar as vagas.</AdminNotice>
    {!!error && <AdminNotice tone="error">{error}</AdminNotice>}
    <AdminButton label="Salvar recompensa" primary loading={busy} onPress={() => void run(async () => { await settingsApi.reward(token!, { title: title.trim(), description: description.trim(), cost: integer(cost, 1, 10000000, 'Custo'), stock: integer(stock, 0, 1000000, 'Vagas'), icon, active }, current); await onSaved(); })} />
  </Sheet>;
}
