import { PointsMissions } from '../components/PointsMissions';
import { FanBadges } from '../components/FanBadges';
import { club } from '../config/club';
import React, { useState } from 'react';
import { View, Pressable } from 'react-native';
import { Zap, Sparkles, Shield, Check, Info, ChevronLeft, ChevronRight, Flag, Camera, Shirt, Gift } from 'lucide-react-native';
import { LinearGradient } from 'expo-linear-gradient';
import type { Reward } from '@nacional/shared/types';
import { Page, Title, Panel, Button, DemoFooter, TextAction } from '../components/ui';
import { Text, TextInput } from '../components/Typography';
import { Sheet } from '../components/Sheet';
import { Crest } from '../components/Crest';
import { useTheme } from '../theme/ThemeProvider';
import { useClub } from '../providers/ClubProvider';
import { useSession } from '../providers/SessionProvider';
import { messageOf } from '../utils/format';
export function FanZoneScreen({ onBack, onStadium, onFeature, initialTab = 'Jogar' }: { onBack: () => void; onStadium: () => void; onFeature: (name: string) => void; initialTab?: string }) {
  const { colors, isDark, tone } = useTheme();
  const { predict, data, checkIn, redeem } = useClub();
  const { demoMode } = useSession();
  const [tab, setTab] = useState(initialTab === 'Jogar' ? 'Missões' : initialTab);
  const [home, setHome] = useState('');
  const [away, setAway] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [reward, setReward] = useState<Reward | null>(null);
  const prediction = data?.predictions.find((p) => p.matchId === data.nextMatch?.id);
  const engagement = data?.engagement;
  async function act(key: string, work: () => Promise<void>) {
    setBusy(key); setError('');
    try { await work(); } catch (err) { setError(messageOf(err)); } finally { setBusy(''); }
  }
  async function submit() {
    if (!/^\d{1,2}$/.test(home) || !/^\d{1,2}$/.test(away) || Number(home) > 20 || Number(away) > 20) { setError('Informe os dois placares entre 0 e 20.'); return; }
    await act('predict', () => predict(Number(home), Number(away)));
  }
  const scoreStyle = { width: 72, height: 62, borderRadius: 15, borderWidth: 1, borderColor: colors.border, color: colors.text, backgroundColor: isDark ? '#0004' : '#fff', textAlign: 'center' as const, fontSize: 28 };
  const ranking = demoMode ? [...(engagement?.ranking.filter((row) => !row.you) || []), ...(data?.member.preferences.ranking ? [{ name: `${data.member.name.split(' ')[0]} · você`, points: data.member.points, you: true }] : [])].sort((a, b) => b.points - a.points) : engagement?.ranking || [];
  return <Page>
    <TextAction label="Voltar" icon={ChevronLeft} onPress={onBack} />
    <Title title="Fan Zone" action={<Pressable accessibilityLabel="Como funcionam os pontos" onPress={() => onFeature('Pontos Zezito')} style={{ padding: 10 }}><Info size={22} color={colors.primary} /></Pressable>} />
    <Pressable accessibilityRole="button" onPress={onStadium}><LinearGradient colors={[tone('#113f2a'), tone('#07150e')]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ paddingVertical: 23, paddingHorizontal: 21, borderRadius: 24, borderWidth: 1, borderColor: tone('#69cf9859'), flexDirection: 'row', alignItems: 'center', gap: 18 }}><View style={{ flex: 1, gap: 6 }}><Text style={{ fontSize: 12, color: tone('#90e2b1'), letterSpacing: 0.9 }}>SHOW DA TORCIDA</Text><Text style={{ color: tone('#f4fff5'), fontSize: 20, lineHeight: 26, fontWeight: '700' }}>Modo Estádio</Text><Text style={{ color: tone('#bddbc7'), fontSize: 14 }}>{`Acenda as cores do ${club.shortName}.`}</Text></View><View style={{ width: 47, height: 47, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: tone('#4de69c19'), borderWidth: 1, borderColor: tone('#68d59b60') }}><Zap size={23} color={tone('#83e4ac')} /></View></LinearGradient></Pressable>
    <Panel style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderRadius: 19, backgroundColor: colors.soft, borderColor: isDark ? '#3b3c2b' : colors.border }}><View style={{ gap: 5 }}><Text style={{ color: colors.muted, fontSize: 14 }}>Pontos Zezito</Text><Text heading style={{ fontSize: 34, lineHeight: 41, color: isDark ? '#f5e3a7' : colors.gold, fontWeight: '800' }}>{data?.member.points.toLocaleString('pt-BR')} <Text style={{ color: colors.muted, fontSize: 14 }}>pts</Text></Text></View><View style={{ width: 48, height: 48, borderRadius: 14, backgroundColor: '#d6be6512', borderWidth: 1, borderColor: '#dec97430', alignItems: 'center', justifyContent: 'center' }}><Sparkles size={25} color={colors.gold} /></View></Panel>
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12, borderBottomWidth: 1, borderBottomColor: colors.border }}>{['Missões', 'Emblemas', 'Prêmios', 'Ranking'].map((label) => <Pressable key={label} onPress={() => setTab(label)} accessibilityRole="tab" accessibilityState={{ selected: tab === label }} style={{ minHeight: 48, justifyContent: 'center', borderBottomWidth: 2, borderBottomColor: tab === label ? colors.primary : 'transparent' }}><Text style={{ color: tab === label ? colors.primary : colors.muted, fontWeight: tab === label ? '700' : '400', fontSize: 14 }}>{label}</Text></Pressable>)}</View>
    {error && !reward ? <Text style={{ color: colors.danger, fontSize: 14 }} accessibilityRole="alert">{error}</Text> : null}
    {tab === 'Emblemas' ? <FanBadges points={Math.max(0, engagement?.earnedPoints ?? data?.member.points ?? 0)} /> : tab === 'Missões' ? <>
      <PointsMissions busy={Boolean(busy)} onCheckIn={() => void act('checkin', checkIn)} onRewards={() => setTab('Prêmios')} />
      <Panel style={{ borderColor: '#d8ba5840', backgroundColor: isDark ? tone('#0b1c14') : '#fff', gap: 22 }}><View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}><Text heading style={{ color: colors.gold, fontSize: 18, fontWeight: '700', flex: 1 }}>Palpite do placar</Text><Text style={{ color: colors.gold, fontSize: 12 }}>{demoMode ? '+500 pontos' : 'Gratuito'}</Text></View><Text style={{ textAlign: 'center', color: colors.muted }}>Quanto vai ser o jogo?</Text>
        {prediction ? <View style={{ backgroundColor: colors.primarySoft, borderRadius: 13, padding: 16, gap: 6 }}><Check size={22} color={colors.primary} /><Text style={{ color: colors.text, fontWeight: '700' }}>{club.shortName} {prediction.homeScore} × {prediction.awayScore} {data?.nextMatch?.awayTeam}</Text><Text style={{ color: colors.muted, fontSize: 14 }}>Palpite salvo. Aguarde o resultado.</Text></View> : <>
          <View style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 24 }}><View style={{ alignItems: 'center', gap: 10 }}><Crest size={43} height={54} /><Text style={{ fontSize: 12, color: colors.muted }}>{club.upperName}</Text><TextInput accessibilityLabel={`Gols do ${club.shortName}`} value={home} onChangeText={setHome} placeholder="0" placeholderTextColor={colors.muted} keyboardType="number-pad" maxLength={2} style={scoreStyle} /></View><Text style={{ color: colors.muted, fontWeight: '700' }}>×</Text><View style={{ alignItems: 'center', gap: 10 }}><View style={{ width: 50, height: 50, marginVertical: 2, borderRadius: 25, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' }}><Shield size={27} color={colors.muted} /></View><Text style={{ fontSize: 12, color: colors.muted }}>{data?.nextMatch?.awayTeam || 'ADVERSÁRIO'}</Text><TextInput accessibilityLabel="Gols do adversário" value={away} onChangeText={setAway} placeholder="0" placeholderTextColor={colors.muted} keyboardType="number-pad" maxLength={2} style={scoreStyle} /></View></View>
          <Button label="Confirmar palpite" gold loading={busy === 'predict'} disabled={!data?.nextMatch || Boolean(busy)} onPress={() => void submit()} />
          <Text style={{ color: colors.muted, fontSize: 12 }}>{demoMode ? '+500 ao acertar · demo gratuita · sem dinheiro' : 'Palpite gratuito. Sem premiação automática.'}</Text>
        </>}
      </Panel>
    </> : tab === 'Prêmios' ? <View style={{ gap: 12 }}>{!engagement?.rewards.length && <Text style={{ color: colors.muted }}>O clube ainda não publicou prêmios. Seus pontos continuam na conta.</Text>}{engagement?.rewards.map((item) => { const Icon = item.icon === 'flag' ? Flag : item.icon === 'camera' ? Camera : item.icon === 'shirt' ? Shirt : Gift; const done = engagement.redemptions.some((r) => r.rewardId === item.id); return <Pressable key={item.id} onPress={() => { setReward(item); setError(''); }} disabled={done}><Panel style={{ padding: 18, borderRadius: 17, flexDirection: 'row', alignItems: 'center', gap: 15, opacity: done ? 0.5 : 1 }}><Icon size={28} color={colors.primary} /><View style={{ flex: 1, gap: 6 }}><Text style={{ color: colors.text, fontWeight: '600' }}>{item.title}</Text><Text style={{ color: colors.gold, fontSize: 14 }}>{done ? 'Resgatado' : `${item.cost.toLocaleString('pt-BR')} pontos`}</Text></View>{done ? <Check size={20} color={colors.primary} /> : <ChevronRight size={18} color={colors.muted} />}</Panel></Pressable>; })}{demoMode && <Text style={{ color: colors.muted, fontSize: 12 }}>Experiências e vagas demonstrativas.</Text>}</View> : <Panel><Text heading style={{ color: colors.text, fontSize: 18, fontWeight: '700', marginBottom: 17 }}>Quem joga junto</Text>{ranking.map((row, i) => <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 15, paddingHorizontal: 8, backgroundColor: row.you ? colors.primarySoft : 'transparent', borderRadius: 12 }}><Text style={{ color: colors.muted, fontSize: 14 }}>{String(i + 1).padStart(2, '0')}</Text><View style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: colors.primary }}>{row.name[0]}</Text></View><Text style={{ color: colors.text, flex: 1, fontSize: 14, fontWeight: '600' }}>{row.name}</Text><Text style={{ color: colors.muted, fontSize: 14 }}>{row.points.toLocaleString('pt-BR')}</Text></View>)}{!ranking.length && <Text style={{ color: colors.muted }}>Nenhum torcedor optou por aparecer no ranking.</Text>}</Panel>}
    <DemoFooter demo={demoMode} />
    {reward && <Sheet visible title={reward.title} onClose={() => { if (!busy) setReward(null); }}><Text style={{ color: colors.muted }}>{reward.description}</Text><Text style={{ color: colors.text }}>Valor do resgate: {reward.cost.toLocaleString('pt-BR')} pontos</Text><Text style={{ color: colors.muted }}>Seu saldo: {data?.member.points.toLocaleString('pt-BR')} pontos</Text>{error ? <Text style={{ color: colors.danger }}>{error}</Text> : null}<Button label={demoMode ? 'Confirmar resgate demo' : 'Confirmar resgate'} disabled={!reward.stock || (data?.member.points || 0) < reward.cost} loading={busy === 'redeem'} onPress={() => void act('redeem', async () => { await redeem(reward.id); setReward(null); })} /></Sheet>}
  </Page>;
}
