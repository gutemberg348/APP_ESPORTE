import React, { useEffect, useRef, useState } from 'react';
import { BackHandler, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { BlurTargetView, BlurView } from 'expo-blur';
import { LogIn } from 'lucide-react-native';
import type { Match } from '@nacional/shared/types';
import { Crest } from '../components/Crest';
import { ClubTvChannels } from '../components/ClubTvChannels';
import { Sheet } from '../components/Sheet';
import { StadiumModal } from '../components/StadiumModal';
import { Text } from '../components/Typography';
import { WelcomeDialog } from '../components/WelcomeDialog';
import { ThemeButton } from '../components/admin/AdminControls';
import { Button, Panel } from '../components/ui';
import { club } from '../config/club';
import { useSession } from '../providers/SessionProvider';
import { HomeContent } from '../screens/HomeScreen';
import { LoginScreen } from '../screens/LoginScreen';
import { NewsScreen } from '../screens/NewsScreen';
import { clubApi } from '../services/club';
import { captureInitialInvitation, readInvitation } from '../services/invitation';
import { useTheme } from '../theme/ThemeProvider';
import { matchDate } from '../utils/format';
import { ClubTabs } from './ClubTabs';
import { PatinhoAssistant } from '../components/PatinhoAssistant';
import type { PatinhoDestination } from '../services/patinho';

type AuthMode = 'login' | 'register';
const authPaths = { login: '/entrar', register: '/cadastro' } as const;

export function browserAuthMode(): AuthMode | null {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return null;
  const path = window.location.pathname.replace(/\/$/, '');
  return path === authPaths.login ? 'login' : path === authPaths.register ? 'register' : null;
}

export function GuestNavigator({ launching, onContinueAfterSignIn }: { launching: boolean; onContinueAfterSignIn: (target: PatinhoDestination | null) => void }) {
  const { colors, isDark } = useTheme();
  const { socialError } = useSession();
  const [auth, setAuth] = useState<AuthMode | null>(() => browserAuthMode() || (socialError ? 'login' : null));
  const [prompt, setPrompt] = useState<'waiting' | 'open' | 'dismissed'>('waiting');
  const [patinhoOpen, setPatinhoOpen] = useState(false);
  const [tab, setTab] = useState<'home' | 'news'>('home');
  const [publicPage, setPublicPage] = useState<'matches' | 'tv' | 'stadium' | null>(null);
  const [focusedMatchId, setFocusedMatchId] = useState<string | null>(null);
  const [matches, setMatches] = useState<Match[]>([]);
  const [matchStatus, setMatchStatus] = useState<'loading' | 'unavailable' | undefined>('loading');
  const [matchAttempt, setMatchAttempt] = useState(0);
  const blurTarget = useRef<React.ComponentRef<typeof View>>(null);
  const homeScroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const navigated = useRef(false);
  const showPrompt = !auth && !publicPage && !patinhoOpen && prompt === 'open';

  useEffect(() => {
    let active = true;
    setMatchStatus('loading');
    void clubApi.matches().then(items => {
      if (active) { setMatches(items); setMatchStatus(undefined); }
    }).catch(() => { if (active) setMatchStatus('unavailable'); });
    return () => { active = false; };
  }, [matchAttempt]);

  useEffect(() => {
    if (launching || auth || tab !== 'home' || prompt !== 'waiting') return;
    const timer = setTimeout(() => setPrompt('open'), 5000);
    return () => clearTimeout(timer);
  }, [auth, prompt, tab, launching]);

  useEffect(() => {
    if (auth) return;
    let active = true;
    void captureInitialInvitation().then(readInvitation).then(code => {
      if (active && code && !navigated.current) openAuth('register');
    });
    return () => { active = false; };
  }, [auth]);

  useEffect(() => {
    if (Platform.OS === 'web') {
      const onBack = () => {
        const next = browserAuthMode();
        if (!next) onContinueAfterSignIn(null);
        dismissPrompt(); setAuth(next);
      };
      window.addEventListener('popstate', onBack);
      return () => window.removeEventListener('popstate', onBack);
    }
    if (!auth) return;
    const listener = BackHandler.addEventListener('hardwareBackPress', () => { goHome(); return true; });
    return () => listener.remove();
  }, [auth, onContinueAfterSignIn]);

  function dismissPrompt() {
    setPrompt('dismissed');
  }

  function openAuth(mode: AuthMode) {
    navigated.current = true;
    dismissPrompt();
    if (Platform.OS === 'web') {
      if (auth) window.history.replaceState(window.history.state, '', authPaths[mode]);
      else window.history.pushState({ clubAuth: true }, '', authPaths[mode]);
    }
    setAuth(mode);
  }

  function goHome() {
    dismissPrompt();
    onContinueAfterSignIn(null);
    if (Platform.OS === 'web' && browserAuthMode()) {
      if (window.history.state?.clubAuth) { window.history.back(); return; }
      window.history.replaceState(null, '', '/');
    }
    setAuth(null);
  }

  function showMatches(id: string | null = null) {
    setFocusedMatchId(id);
    setMatchStatus('loading');
    setMatchAttempt(value => value + 1);
    setPublicPage('matches');
  }

  function signInFor(target: PatinhoDestination) {
    setPublicPage(null);
    onContinueAfterSignIn(target);
    openAuth('login');
  }

  function openPatinhoDestination(target: PatinhoDestination) {
    switch (target.kind) {
      case 'tickets': showMatches(); break;
      case 'match': showMatches(target.id); break;
      case 'news': dismissPrompt(); setTab('news'); break;
      default: signInFor(target);
    }
  }

  function openFeature(name: string) {
    if (name === club.tvName) setPublicPage('tv');
    else if (name === 'Tabela') showMatches();
    else setPrompt('open');
  }

  const visibleMatches = focusedMatchId ? matches.filter(match => match.id === focusedMatchId) : matches;

  return <View style={styles.fill}>
    <BlurTargetView ref={blurTarget} style={[styles.fill, auth && styles.hidden]}
      accessibilityElementsHidden={showPrompt} importantForAccessibility={showPrompt ? 'no-hide-descendants' : 'auto'}>
      <View style={[styles.header, { backgroundColor: colors.header, borderColor: colors.border }]}>
        <Crest size={43} />
        <View style={styles.clubName}>
          <Text heading numberOfLines={1} style={{ color: colors.text, fontWeight: '800', fontSize: 16, lineHeight: 22 }}>{club.programName}</Text>
          <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 11, lineHeight: 16 }}>{club.name}</Text>
        </View>
        <ThemeButton />
        <Pressable accessibilityRole="button" accessibilityLabel="Entrar na conta" onPress={() => openAuth('login')}
          style={({ pressed }) => [styles.signIn, { backgroundColor: colors.primaryStrong, opacity: pressed ? 0.8 : 1 }]}>
          <LogIn size={16} color={colors.onPrimary} />
          <Text style={{ color: colors.onPrimary, fontWeight: '700', fontSize: 13 }}>Entrar</Text>
        </Pressable>
      </View>
      <ClubTabs active={tab} onChange={next => {
        if (next === 'home' || next === 'news') {
          if (next === 'home' && tab === 'home') homeScroll.current?.scrollTo({ y: 0 });
          setTab(next);
        } else setPrompt('open');
      }}>
        {tab === 'news' ? <NewsScreen visible={!auth && !showPrompt} /> : <HomeContent scrollRef={homeScroll} match={matches[0]} matchStatus={matchStatus}
          onTicket={() => setPrompt('open')} onStadium={() => setPublicPage('stadium')} onFeature={openFeature} />}
      </ClubTabs>
    </BlurTargetView>
    <PatinhoAssistant showLauncher={!auth && !publicPage && !showPrompt} onDestination={openPatinhoDestination} onOpenChange={opened => {
      setPatinhoOpen(opened);
      if (opened) dismissPrompt();
    }} />
    {auth && <LoginScreen registering={auth === 'register'} onToggle={() => openAuth(auth === 'register' ? 'login' : 'register')} onBack={goHome} />}
    {showPrompt && <>
      <BlurView pointerEvents="none" blurTarget={blurTarget} blurMethod="dimezisBlurView"
        intensity={46} tint={isDark ? 'dark' : 'light'} style={StyleSheet.absoluteFill} />
      <WelcomeDialog onClose={dismissPrompt} onLogin={() => openAuth('login')} onRegister={() => openAuth('register')} />
    </>}
    {publicPage === 'stadium' && <StadiumModal onClose={() => setPublicPage(null)} />}
    {publicPage === 'tv' && <Sheet visible centered title={club.tvName} onClose={() => setPublicPage(null)}><ClubTvChannels /></Sheet>}
    {publicPage === 'matches' && <Sheet visible centered title="Próximos jogos" onClose={() => setPublicPage(null)}>
      {matchStatus === 'loading' && <Text style={{ color: colors.muted }}>Carregando jogos…</Text>}
      {matchStatus === 'unavailable' && <Button secondary label="Atualizar jogos" onPress={() => setMatchAttempt(value => value + 1)} />}
      {!matchStatus && !visibleMatches.length && <Text style={{ color: colors.muted }}>{focusedMatchId ? 'Esta partida não está mais na agenda.' : 'Os próximos jogos aparecem aqui assim que o clube publicar.'}</Text>}
      {!matchStatus && visibleMatches.map(match => <Panel key={match.id} style={styles.match}>
        <Text heading style={{ color: colors.text, fontWeight: '800' }}>{match.homeTeam} × {match.awayTeam}</Text>
        <Text style={{ color: colors.muted, fontSize: 13 }}>{matchDate(match.startsAt)} · {match.stadium}</Text>
        <Button secondary label="Entrar para ver ingressos" onPress={() => signInFor({ kind: 'match', id: match.id })} />
      </Panel>)}
      {focusedMatchId && <Button secondary label="Ver todos os jogos" onPress={() => setFocusedMatchId(null)} />}
    </Sheet>}
  </View>;
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  hidden: { display: 'none' },
  header: { minHeight: 74, paddingHorizontal: 14, paddingVertical: 10, gap: 7, flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1 },
  clubName: { flex: 1, minWidth: 0, gap: 2 },
  signIn: { minHeight: 44, paddingHorizontal: 10, borderRadius: 13, flexDirection: 'row', alignItems: 'center', gap: 5 },
  match: { padding: 14, gap: 4 },
});
