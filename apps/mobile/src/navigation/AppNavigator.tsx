import { MembershipScreen } from '../screens/MembershipScreen';
import React, { useState, useEffect, useCallback } from 'react';
import { View, Pressable, StyleSheet, useWindowDimensions, Linking, Platform } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { LinearGradient } from 'expo-linear-gradient';
import { useReducedMotion } from 'react-native-reanimated';
import { Sun, Moon, Bell, Ellipsis, Crown } from 'lucide-react-native';
import type { Tab, Partner } from '@nacional/shared/types';
import type { TicketSection } from '../utils/ticket-state';
import { useTheme } from '../theme/ThemeProvider';
import { useSession } from '../providers/SessionProvider';
import { ClubProvider, useClub } from '../providers/ClubProvider';
import { PaymentsProvider, usePayments } from '../providers/PaymentsProvider';
import { club } from '../config/club';
import { money } from '../utils/format';
import { HomeScreen } from '../screens/HomeScreen';
import { BenefitsScreen } from '../screens/BenefitsScreen';
import { CardScreen } from '../screens/CardScreen';
import { FanZoneScreen } from '../screens/FanZoneScreen';
import { ProfileScreen } from '../screens/ProfileScreen';
import { SchoolScreen } from '../screens/SchoolScreen';
import { ClubLoading } from '../components/ClubArrival';
import { ClubOpening } from '../components/ClubOpening';
import { ClubTabs } from './ClubTabs';
import { PatinhoAssistant } from '../components/PatinhoAssistant';
import type { PatinhoCheckout, PatinhoDestination } from '../services/patinho';
import { readPatinhoDestination, rememberPatinhoDestination } from './patinho-sign-in';
import { GuestNavigator, browserAuthMode } from './GuestNavigator';
import { NewsScreen } from '../screens/NewsScreen';
import { AdminLoginScreen } from '../screens/AdminLoginScreen';
import { accountPortal } from './web-portals';
import { useWebPortal } from './useWebPortal';
import { CashbackScreen } from '../screens/CashbackScreen';
import { MerchantScreen } from '../screens/MerchantScreen';
import { GateScreen } from '../screens/GateScreen';
import { AdminScreen } from '../screens/AdminScreen';
import { TicketsScreen } from '../screens/TicketsScreen';
import { SecurityScreen } from '../screens/SecurityScreen';
import { ShopScreen } from '../screens/ShopScreen';
import { Crest } from '../components/Crest';
import { Text } from '../components/Typography';
import { BusinessInvitationPage, ReferralSheet } from '../components/ReferralSheet';
import { FeatureSheet } from '../components/FeatureSheet';
import { PartnerSheet } from '../components/PartnerSheet';
import { StadiumModal } from '../components/StadiumModal';
import { Button } from '../components/ui';
import { usePasswordRecoveryLink } from './usePasswordRecoveryLink';
import { PasswordResetScreen } from '../screens/PasswordResetScreen';
import { AdminThemeProvider } from '../theme/AdminThemeProvider';
import { TicketCounterScreen } from '../screens/TicketCounterScreen';
import { CashierScreen } from '../screens/CashierScreen';
function StaffFrame({ children }: React.PropsWithChildren) {
  const { colors, isDark } = useTheme();
  return <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }}><StatusBar style={isDark ? 'light' : 'dark'} />{children}</SafeAreaView>;
}
const openingSeenKey = 'esporte.abertura-v2';

function showClubOpening() {
  if (club.id !== 'esporte') return false;
  if (Platform.OS !== 'web') return true;
  const { pathname, search, hash } = window.location;
  if (!['/', '/app', '/app/'].includes(pathname) || new URLSearchParams(search).has('ref') || new URLSearchParams(hash.slice(1)).has('social')) return false;
  try { return window.sessionStorage.getItem(openingSeenKey) !== '1'; }
  catch { return true; }
}

export function AppNavigator({ fontsReady }: { fontsReady: boolean }) {
  const { colors } = useTheme();
  const { loading } = useSession();
  const recovery = usePasswordRecoveryLink();
  const reducedMotion = useReducedMotion();
  const [opening, setOpening] = useState<'playing' | 'finished' | 'skipped'>(() => showClubOpening() ? (reducedMotion ? 'finished' : 'playing') : 'skipped');
  const closeOpening = useCallback((next: 'finished' | 'skipped') => {
    if (Platform.OS === 'web') {
      try { window.sessionStorage.setItem(openingSeenKey, '1'); } catch { /* The current visit can continue. */ }
    }
    setOpening(current => current === 'skipped' ? current : next);
  }, []);
  const finishOpening = useCallback(() => closeOpening('finished'), [closeOpening]);
  const launching = !recovery.link && opening !== 'skipped' && (opening === 'playing' || loading || !fontsReady);

  return <View style={[layout.fill, { backgroundColor: colors.outer }]}>
    <View style={launching ? layout.hidden : layout.fill}>
      {fontsReady ? <AppRoutes launching={launching} recovery={recovery} /> : <ClubLoading label="Carregando Sócio Esporte…" />}
    </View>
    {launching && <ClubOpening animate={opening === 'playing'} onComplete={finishOpening} onSkip={() => closeOpening('skipped')} />}
  </View>;
}

function AppRoutes({ launching, recovery }: { launching: boolean; recovery: ReturnType<typeof usePasswordRecoveryLink> }) {
  const { colors, isDark } = useTheme();
  const { member, loading, bootError, retry, demoMode, resumeDemo, clearSession } = useSession();
  const { portal, navigate } = useWebPortal();
  const [patinhoDestination, setPatinhoDestination] = useState(readPatinhoDestination);
  const deferPatinho = useCallback((destination: PatinhoDestination | null) => {
    rememberPatinhoDestination(destination);
    setPatinhoDestination(destination);
  }, []);
  const clearPatinho = useCallback(() => deferPatinho(null), [deferPatinho]);
  useEffect(() => {
    if (member && browserAuthMode()) window.history.replaceState(null, '', '/');
  }, [member?.id]);
  if (recovery.link) return <PasswordResetScreen {...recovery.link} onDone={() => { const destination = recovery.link!.portal; void clearSession().then(() => { recovery.clear(); navigate(destination === 'APP' ? 'app' : 'staff'); }); }} />;
  if (Platform.OS === 'web' && portal === 'business') {
    const refs = new URL(window.location.href).searchParams.getAll('ref');
    return <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }}>
      <BusinessInvitationPage key={refs.join(',')} code={refs.length === 1 ? refs[0]! : null} onDone={() => navigate('app')} />
    </SafeAreaView>;
  }
  if (Platform.OS === 'web' && portal === 'staff' && !member) {
    return <AdminLoginScreen loading={loading} bootError={bootError} onRetry={() => void retry()} onOpenApp={() => navigate('app')} />;
  }
  if (Platform.OS === 'web' && member && accountPortal(member.role) !== portal) {
    return <View style={[layout.center, { padding: 24, gap: 16 }]}><Text>Esta conta não tem acesso a esta área.</Text><Button label="Trocar de conta" onPress={() => void clearSession()} /></View>;
  }
  if (member?.role === 'OWNER' || (portal === 'staff' && member?.role === 'ADMIN')) return <AdminScreen key={member.id} onBack={portal === 'staff' && member.role === 'ADMIN' ? () => navigate('app') : undefined} />;
  if (member?.role === 'TICKET_SELLER' || member?.role === 'GATE') {
    return <AdminThemeProvider><StaffFrame>
      {member.role === 'GATE' ? <GateScreen key={member.id} /> : <TicketCounterScreen key={member.id} />}
    </StaffFrame></AdminThemeProvider>;
  }
  if (member?.role === 'CASHIER') return <PaymentsProvider><CashierScreen /></PaymentsProvider>;
  return <View style={{ flex: 1, backgroundColor: colors.outer, alignItems: 'center' }}><StatusBar style={isDark ? 'light' : 'dark'} /><SafeAreaView edges={member?.role === 'ADMIN' ? [] : ['top']} style={{ flex: 1, width: '100%', maxWidth: member?.role === 'ADMIN' ? undefined : 448, backgroundColor: colors.background }}>
    {loading ? <ClubLoading label="Carregando Sócio Esporte…" /> : bootError ? <View style={[layout.center, { padding: 32, gap: 16 }]}><Text style={{ color: colors.danger, textAlign: 'center' }}>{bootError}</Text><Button label="Tentar novamente" onPress={() => void retry()} /></View> : member ? <ClubProvider><PaymentsProvider><MainNavigator initialDestination={patinhoDestination} onDestinationHandled={clearPatinho} /></PaymentsProvider></ClubProvider> : demoMode ? <View style={[layout.center, { padding: 32, gap: 22 }]}><Crest size={78} height={98} /><Text heading style={{ color: colors.text, fontSize: 28, lineHeight: 36, fontWeight: '800', textAlign: 'center' }}>Sua torcida está aqui.</Text><Button label={`Voltar ao ${club.shortName}`} onPress={resumeDemo} /></View> : <GuestNavigator launching={launching} onContinueAfterSignIn={deferPatinho} />}
  </SafeAreaView></View>;
}
function MainNavigator({ initialDestination, onDestinationHandled }: { initialDestination: PatinhoDestination | null; onDestinationHandled: () => void }) {
  const { colors, isDark, toggle } = useTheme();
  const { member, token, demoMode } = useSession();
  const { data, error, loading, refresh } = useClub();
  const { wallet, showCashback } = usePayments();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const [tab, setTab] = useState<Tab>('home');
  const [school, setSchool] = useState(false);
  const [admin, setAdmin] = useState(member?.role === 'ADMIN');
  const [paymentPage, setPaymentPage] = useState<'cashback' | 'merchant' | 'tickets' | 'security' | 'membership' | null>(null);
  const [initialQr, setInitialQr] = useState('');
  const [fanTab, setFanTab] = useState('Jogar');
  const [fanBackTab, setFanBackTab] = useState<Exclude<Tab, 'fanzone'>>('home');
  const [ticketSection, setTicketSection] = useState<TicketSection>('catalog');
  const [ticketMatch, setTicketMatch] = useState<{ id: string } | null>(null);
  const [shopProduct, setShopProduct] = useState<{ id: string } | null>(null);
  const [chatCheckout, setChatCheckout] = useState<PatinhoCheckout | null>(null);
  const clearTicketMatch = useCallback(() => setTicketMatch(null), []);
  const clearShopProduct = useCallback(() => setShopProduct(null), []);
  const clearChatCheckout = useCallback(() => setChatCheckout(null), []);
  const [stadium, setStadium] = useState(false);
  const [feature, setFeature] = useState<string | null>(null);
  const [partner, setPartner] = useState<Partner | null>(null);
  const [referral, setReferral] = useState<'FRIEND' | 'BUSINESS' | 'PARTNER' | null>(null);
  function openSale(qr: string) { setInitialQr(qr); setPaymentPage('cashback'); setSchool(false); }
  useEffect(() => {
    const handle = (url: string | null | undefined) => { if (url?.startsWith('nacional://sale/') || url?.startsWith('nacional://merchant/')) openSale(url); };
    void Linking.getInitialURL().then(handle).catch(() => {});
    const subscription = Linking.addEventListener('url', ({ url }) => handle(url));
    return () => subscription.remove();
  }, []);
  function openFanZone(section: 'Missões' | 'Prêmios') {
    if (tab !== 'fanzone') setFanBackTab(tab);
    setFanTab(section);
    setPaymentPage(null);
    setSchool(false);
    setTab('fanzone');
  }
  function open(name: string) {
    if (name === 'Vantagens') { setTab('benefits'); setPaymentPage(null); setSchool(false); return; }
    if (['Seja sócio', 'Meu plano'].includes(name)) { setPaymentPage('membership'); setSchool(false); return; }
    if (['Loja', 'Boutique'].includes(name)) { clearShopProduct(); setTab('shop'); setPaymentPage(null); setSchool(false); return; }
    if (name === 'Fan Zone') { openFanZone('Missões'); return; }
    if (name === 'Segurança') { setPaymentPage('security'); setSchool(false); return; }
    if (name === 'Administração') { setAdmin(true); return; }
    if (['Meus ingressos', 'Ingressos', 'Tabela'].includes(name)) { clearTicketMatch(); setTicketSection(name === 'Meus ingressos' ? 'orders' : 'catalog'); setPaymentPage('tickets'); setSchool(false); setAdmin(false); return; }
    if (name === 'Cashback' || name === 'Economia') { setInitialQr(''); setPaymentPage('cashback'); setSchool(false); }
    else if (name === 'Caixa do parceiro') { setPaymentPage('merchant'); setSchool(false); }
    else if (name === club.schoolName || name === 'Ninho do Canário') { setPaymentPage(null); setSchool(true); }
    else if (name === 'Indicar') setReferral('FRIEND');
    else if (name === 'Prêmios') openFanZone('Prêmios');
    else setFeature(name);
  }
  function selectTab(next: Tab) {
    clearTicketMatch(); clearShopProduct(); setTab(next); setSchool(false); setPaymentPage(null); setAdmin(false);
  }
  function openPatinhoDestination(target: PatinhoDestination) {
    switch (target.kind) {
      case 'tickets': open('Ingressos'); break;
      case 'orders': open('Meus ingressos'); break;
      case 'match': open('Ingressos'); setTicketMatch({ id: target.id }); break;
      case 'checkout':
        if (demoMode) open('Ingressos');
        else setChatCheckout(target);
        break;
      case 'plans': open('Seja sócio'); break;
      case 'shop': open('Loja'); break;
      case 'product': open('Loja'); setShopProduct({ id: target.id }); break;
      case 'news': selectTab('news'); break;
    }
  }
  useEffect(() => {
    if (!initialDestination || admin) return;
    openPatinhoDestination(initialDestination);
    onDestinationHandled();
  }, [initialDestination, onDestinationHandled, admin]);
  const activeTab = paymentPage || school ? null : tab === 'fanzone' ? 'profile' : tab;
  const compact = height < 720;
  const roundButton = { width: width <= 360 ? 34 : 39, height: width <= 360 ? 34 : 39, borderRadius: 24, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.soft, alignItems: 'center' as const, justifyContent: 'center' as const };
  if (admin && member?.role === 'ADMIN') return <AdminScreen onBack={() => { setAdmin(false); void refresh(); }} />;
  return <View style={{ flex: 1, width: '100%', maxWidth: 448, alignSelf: 'center', paddingTop: member?.role === 'ADMIN' ? insets.top : 0 }}>
    <View style={{ paddingHorizontal: width <= 360 ? 14 : 20, paddingVertical: compact ? 11 : 15, borderBottomWidth: 1, borderBottomColor: colors.border, backgroundColor: colors.header, flexDirection: 'row', alignItems: 'center', gap: width <= 360 ? 7 : 10 }}>
      <Pressable accessibilityRole="button" accessibilityLabel="Voltar ao início" onPress={() => selectTab('home')} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1, minWidth: 0 }}>
        <LinearGradient colors={[colors.primaryStrong, '#d5aa64']} style={{ width: width <= 360 ? 39 : 44, height: width <= 360 ? 39 : 44, borderRadius: 25, padding: 2, alignItems: 'center', justifyContent: 'center' }}><View style={{ width: '100%', height: '100%', borderRadius: 24, backgroundColor: colors.header, alignItems: 'center', justifyContent: 'center' }}><Crest size={width <= 360 ? 29 : 33} height={width <= 360 ? 29 : 33} /></View></LinearGradient>
        <View style={{ flex: 1, minWidth: 0, gap: 1 }}><View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}><Text numberOfLines={1} style={{ color: colors.primary, fontSize: width <= 360 ? 10 : 11, fontWeight: '800', letterSpacing: 0.8, flexShrink: 1 }}>{club.supporterLabel}</Text><Crown size={11} color={colors.gold} /></View><Text numberOfLines={1} heading style={{ fontSize: width <= 360 ? 15 : 17, lineHeight: 24, color: colors.text, fontWeight: '800' }}>{member?.name.trim().split(/\s+/)[0]}</Text></View>
      </Pressable>
      {showCashback && <Pressable accessibilityRole="button" accessibilityLabel="Abrir meu cashback" onPress={() => open('Cashback')} style={{ minHeight: width <= 360 ? 34 : 39, paddingHorizontal: width <= 360 ? 9 : 12, borderRadius: 24, borderWidth: 1, borderColor: colors.brandBorder, backgroundColor: colors.primarySoft, justifyContent: 'center' }}><Text style={{ color: colors.primary, fontSize: width <= 360 ? 12 : 14, fontWeight: '800' }}>{wallet ? money(wallet.availableCents) : '—'}</Text></Pressable>}
      <View style={{ flexDirection: 'row', gap: 6 }}><Pressable onPress={toggle} accessibilityRole="button" accessibilityLabel={isDark ? 'Ativar tema claro' : 'Ativar tema escuro'} style={roundButton}>{isDark ? <Sun size={21} color={colors.gold} strokeWidth={1.6} /> : <Moon size={21} color={colors.muted} strokeWidth={1.6} />}</Pressable><Pressable onPress={() => open(tab === 'card' ? 'Opções da carteira' : 'Notificações')} accessibilityRole="button" accessibilityLabel={tab === 'card' ? 'Opções da carteira' : 'Notificações'} style={roundButton}>{tab === 'card' ? <Ellipsis size={21} color={colors.muted} /> : <Bell size={21} color={colors.muted} strokeWidth={1.6} />}</Pressable></View>
    </View>
    {error && data ? <Pressable onPress={() => void refresh()}><Text style={{ color: colors.danger, padding: 12, fontSize: 12 }}>{error} Toque para tentar novamente.</Text></Pressable> : null}
    <ClubTabs active={activeTab} onChange={selectTab}><View style={layout.fill}>{tab === 'news' && !school && !paymentPage ? <NewsScreen /> : !data ? <View style={[layout.center, { padding: 24, gap: 16 }]}>{loading ? <ClubLoading label="Carregando sua área…" /> : <><Text style={{ color: colors.danger, textAlign: 'center' }}>{error}</Text><Button label="Tentar novamente" onPress={() => void refresh()} /></>}</View> : paymentPage === 'membership' ? <MembershipScreen onBack={() => { setPaymentPage(null); void refresh(); }} /> : paymentPage === 'security' ? <SecurityScreen onBack={() => setPaymentPage(null)} /> : paymentPage === 'tickets' ? <TicketsScreen initialSection={ticketSection} matchRequest={ticketMatch} onMatchRequestHandled={clearTicketMatch} onBack={() => { clearTicketMatch(); setPaymentPage(null); }} /> : paymentPage === 'cashback' ? <CashbackScreen key={initialQr || 'wallet'} initialQr={initialQr} onBack={() => setPaymentPage(null)} /> : paymentPage === 'merchant' ? <MerchantScreen onBack={() => setPaymentPage(null)} onOpenSale={openSale} /> : school ? <SchoolScreen onBack={() => setSchool(false)} /> : tab === 'home' ? <HomeScreen onTicket={() => open('Ingressos')} onStadium={() => setStadium(true)} onFeature={open} /> : tab === 'benefits' ? <BenefitsScreen onBack={() => setTab('home')} onRefer={setReferral} onFeature={open} onPartner={setPartner} /> : tab === 'card' ? <CardScreen onPlans={() => open('Seja sócio')} /> : tab === 'shop' ? <ShopScreen productRequest={shopProduct} onProductRequestHandled={clearShopProduct} onBack={() => selectTab('home')} /> : tab === 'fanzone' ? <FanZoneScreen key={fanTab} initialTab={fanTab} onBack={() => setTab(fanBackTab)} onStadium={() => setStadium(true)} onFeature={open} /> : <ProfileScreen onFeature={open} />}</View>
    </ClubTabs>
    <PatinhoAssistant guideToken={demoMode ? undefined : token ?? undefined} onDestination={openPatinhoDestination}
      checkoutRequest={chatCheckout} onCheckoutHandled={clearChatCheckout} />
    {referral && <ReferralSheet kind={referral} onClose={() => setReferral(null)} />}{feature && <FeatureSheet key={feature} feature={feature} onClose={() => setFeature(null)} onNavigate={open} />}{partner && <PartnerSheet partner={partner} onClose={() => setPartner(null)} />}{stadium && <StadiumModal onClose={() => setStadium(false)} />}
  </View>;
}
const layout = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  fill: { flex: 1, minHeight: 0 },
  hidden: { display: 'none' },
});
