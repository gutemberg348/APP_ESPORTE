import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, BackHandler, FlatList, Platform, Pressable, ScrollView, StyleSheet, View, type FlatListProps } from 'react-native';
import { ArrowDown, ArrowLeft, ArrowUpRight, Newspaper, Video } from 'lucide-react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useReducedMotion } from 'react-native-reanimated';
import type { NewsArticle, NewsPreview } from '@nacional/shared/types';
import { ClubLoading } from '../components/ClubArrival';
import { NewsBody } from '../components/NewsBody';
import { NewsCover } from '../components/NewsCover';
import { Text } from '../components/Typography';
import { Button } from '../components/ui';
import { newsApi } from '../services/news';
import { useTheme } from '../theme/ThemeProvider';
import { useClubTabInset } from '../navigation/ClubTabs';

const date = new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'America/Fortaleza' });

function NewsStatus({ message, retry }: { message: string; retry?: () => void }) {
  const { colors } = useTheme();
  return <View style={styles.state}>
    <View style={[styles.stateIcon, { backgroundColor: colors.primarySoft }]}><Newspaper size={27} color={colors.primary} /></View>
    <Text style={{ color: colors.muted, textAlign: 'center', lineHeight: 22 }}>{message}</Text>
    {retry && <Button secondary label="Tentar novamente" onPress={retry} />}
  </View>;
}

function NewsStory({ item, height, playing, onOpen, onNext }: {
  item: NewsPreview; height: number; playing: boolean; onOpen: () => void; onNext?: () => void;
}) {
  const compact = height < 480;
  return <View style={[styles.slide, { height }]}>
    <View style={styles.cover}>
      <NewsCover item={item} play={playing} />
      <LinearGradient colors={['#13080c54', '#0e06071a', '#14070be8', '#100608']} locations={[0, 0.2, 0.68, 1]}
        pointerEvents="none" style={StyleSheet.absoluteFill} />
      {item.videoUrl && <View style={styles.videoBadge}><Video size={15} color="#fff" /><Text style={styles.videoText}>Vídeo</Text></View>}
      <View style={[styles.caption, compact && { padding: 16, gap: 7 }]}>
        <Text style={styles.date}>{date.format(new Date(item.publishedAt))}</Text>
        <Text heading accessibilityRole="header" numberOfLines={3}
          style={[styles.storyTitle, compact && { fontSize: 24, lineHeight: 29 }]}>{item.title}</Text>
        <Text numberOfLines={3} style={styles.summary}>{item.summary}</Text>
        <View style={styles.storyActions}>
          <Pressable onPress={onOpen} accessibilityRole="button" accessibilityLabel={'Ver mais: ' + item.title}
            style={({ pressed }) => [styles.read, { opacity: pressed ? 0.8 : 1 }]}>
            <Text style={styles.readText}>Ver mais</Text><ArrowUpRight size={17} color="#241217" />
          </Pressable>
          {onNext && <Pressable accessibilityRole="button" accessibilityLabel="Próxima notícia" onPress={onNext}
            style={({ pressed }) => [styles.next, { opacity: pressed ? 0.72 : 1 }]}><ArrowDown size={19} color="#fff" /></Pressable>}
        </View>
      </View>
    </View>
  </View>;
}

function FullArticle({ preview, visible, onClose }: { preview: NewsPreview; visible: boolean; onClose: () => void }) {
  const { colors } = useTheme();
  const tabInset = useClubTabInset();
  const [article, setArticle] = useState<NewsArticle>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let current = true;
    setFailed(false);
    void newsApi.read(preview.id).then(result => { if (current) setArticle(result); })
      .catch(() => { if (current) setFailed(true); });
    return () => { current = false; };
  }, [preview.id, attempt]);
  useEffect(() => {
    if (Platform.OS === 'web') {
      const onKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
      window.addEventListener('keydown', onKeyDown);
      return () => window.removeEventListener('keydown', onKeyDown);
    }
    const listener = BackHandler.addEventListener('hardwareBackPress', () => { onClose(); return true; });
    return () => listener.remove();
  }, [onClose]);
  const item = article ?? preview;
  return <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.background }]}>
    <Pressable onPress={onClose} accessibilityRole="button" style={styles.back}>
      <ArrowLeft size={20} color={colors.primary} /><Text style={{ color: colors.text, fontSize: 14, fontWeight: '700' }}>Voltar às notícias</Text>
    </Pressable>
    <ScrollView contentContainerStyle={[styles.article, { paddingBottom: 30 + tabInset }]}>
      <Text style={{ color: colors.primary, fontSize: 12, fontWeight: '700' }}>{date.format(new Date(item.publishedAt))}</Text>
      <Text heading accessibilityRole="header" style={[styles.articleTitle, { color: colors.text }]}>{item.title}</Text>
      <Text style={[styles.lead, { color: colors.muted }]}>{item.summary}</Text>
      <View style={[styles.articleCover, { backgroundColor: colors.surface }]}>
        <NewsCover item={item} play={visible && !!article} preview={false} />
      </View>
      {article ? <NewsBody body={article.body} blocks={article.contentBlocks} />
        : failed ? <NewsStatus message="Não foi possível abrir a notícia." retry={() => setAttempt(value => value + 1)} />
          : <Text style={{ color: colors.muted }}>Carregando notícia…</Text>}
    </ScrollView>
  </View>;
}

export function NewsScreen({ visible = true }: { visible?: boolean }) {
  const { colors } = useTheme();
  const tabInset = useClubTabInset();
  const reduced = useReducedMotion();
  const [height, setHeight] = useState(0);
  const [items, setItems] = useState<NewsPreview[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [open, setOpen] = useState<NewsPreview | null>(null);
  const closeArticle = useCallback(() => setOpen(null), []);
  const [active, setActive] = useState(0);
  const [foreground, setForeground] = useState(AppState.currentState === 'active');
  const [failed, setFailed] = useState(false);
  const [ready, setReady] = useState(false);
  const [moreFailed, setMoreFailed] = useState(false);
  const loadingMore = useRef(false);
  const mounted = useRef(true);
  const list = useRef<FlatList<NewsPreview>>(null);
  const viewability = useRef({ itemVisiblePercentThreshold: 70 }).current;
  const onViewableItemsChanged = useRef<NonNullable<FlatListProps<NewsPreview>['onViewableItemsChanged']>>(({ viewableItems }) => {
    const index = viewableItems[0]?.index;
    if (index != null) setActive(index);
  }).current;

  async function load() {
    setFailed(false);
    try {
      const page = await newsApi.list();
      if (mounted.current) { setItems(page.items); setNext(page.next); setReady(true); }
    } catch { if (mounted.current) setFailed(true); }
  }

  useEffect(() => {
    mounted.current = true;
    void load();
    const subscription = AppState.addEventListener('change', value => setForeground(value === 'active'));
    return () => { mounted.current = false; subscription.remove(); };
  }, []);

  async function loadMore(advance = false) {
    if (!next || loadingMore.current) return;
    const oldCount = items.length;
    loadingMore.current = true;
    setMoreFailed(false);
    try {
      const page = await newsApi.list(next);
      if (!mounted.current) return;
      const known = new Set(items.map(item => item.id));
      const added = page.items.filter(item => !known.has(item.id));
      setItems([...items, ...added]);
      setNext(page.next);
      if (advance && added.length) requestAnimationFrame(() => list.current?.scrollToOffset({ offset: oldCount * height, animated: !reduced }));
    } catch { if (mounted.current) setMoreFailed(true); }
    finally { loadingMore.current = false; }
  }

  function goNext(index: number) {
    if (items[index + 1]) list.current?.scrollToOffset({ offset: (index + 1) * height, animated: !reduced });
    else void loadMore(true);
  }

  return <View style={styles.screen}>
    <View style={[styles.screen, { marginBottom: tabInset }]} aria-hidden={!!open} accessibilityElementsHidden={!!open} importantForAccessibility={open ? 'no-hide-descendants' : 'auto'}>
      <View style={styles.header}>
        <Text heading accessibilityRole="header" style={[styles.heading, { color: colors.text }]}>Notícias</Text>
        {!!items[active + 1] && <View style={styles.hint}><ArrowDown size={14} color={colors.muted} /><Text style={{ color: colors.muted, fontSize: 12 }}>Role para avançar</Text></View>}
      </View>
      <View style={styles.screen} onLayout={event => setHeight(event.nativeEvent.layout.height)}>
        {failed ? <NewsStatus message="Não foi possível carregar as notícias." retry={() => void load()} /> :
          !ready ? <ClubLoading label="Carregando notícias…" /> :
          !items.length ? <NewsStatus message="As notícias publicadas pelo clube vão aparecer aqui." /> :
          height > 0 && <FlatList ref={list} data={items} keyExtractor={item => item.id}
            getItemLayout={(_, index) => ({ length: height, offset: height * index, index })}
            pagingEnabled showsVerticalScrollIndicator={false}
            viewabilityConfig={viewability} onViewableItemsChanged={onViewableItemsChanged}
            initialNumToRender={2} windowSize={5}
            onEndReached={() => { if (!moreFailed) void loadMore(); }} onEndReachedThreshold={0.6}
            renderItem={({ item, index }) => <NewsStory item={item} height={height}
              playing={visible && foreground && index === active && !open} onOpen={() => setOpen(item)}
              onNext={index < items.length - 1 || next ? () => goNext(index) : undefined} />} />}
        {moreFailed && <View style={styles.retry}><Button label="Tentar carregar mais" onPress={() => void loadMore()} /></View>}
      </View>
    </View>
    {open && <FullArticle key={open.id} preview={open} visible={visible && foreground} onClose={closeArticle} />}
  </View>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, minHeight: 0 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingHorizontal: 20, paddingTop: 10, paddingBottom: 5 },
  heading: { fontWeight: '800', fontSize: 27, lineHeight: 36, letterSpacing: -0.9 },
  hint: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  slide: { paddingHorizontal: 13, paddingTop: 4, paddingBottom: 9 },
  cover: { flex: 1, justifyContent: 'flex-end', borderRadius: 27, overflow: 'hidden', backgroundColor: '#14070b' },
  videoBadge: { position: 'absolute', top: 15, right: 15, paddingHorizontal: 9, paddingVertical: 5, borderRadius: 14, backgroundColor: '#160b11c4', flexDirection: 'row', gap: 6, alignItems: 'center' },
  videoText: { color: '#fff', fontSize: 12, lineHeight: 17, fontWeight: '600' },
  caption: { padding: 22, gap: 10 },
  date: { color: '#ffc5ca', fontSize: 12, lineHeight: 17, fontWeight: '700' },
  storyTitle: { color: '#fff', fontWeight: '800', fontSize: 31, lineHeight: 37, letterSpacing: -0.9 },
  summary: { color: '#fff0f1', fontSize: 14, lineHeight: 21 },
  storyActions: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12, paddingTop: 4 },
  read: { minHeight: 45, flexDirection: 'row', gap: 9, alignItems: 'center', paddingHorizontal: 17, borderRadius: 15, backgroundColor: '#fff7f5' },
  readText: { color: '#241217', fontSize: 14, lineHeight: 20, fontWeight: '700' },
  next: { width: 45, height: 45, alignItems: 'center', justifyContent: 'center', borderRadius: 23, borderWidth: 1, borderColor: '#ffffff58', backgroundColor: '#ffffff17' },
  state: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 25, gap: 14 },
  stateIcon: { width: 60, height: 60, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  retry: { position: 'absolute', alignSelf: 'center', top: 11 },
  back: { minHeight: 45, flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'flex-start', paddingHorizontal: 20, marginTop: 4 },
  article: { paddingHorizontal: 20, paddingBottom: 30, gap: 13 },
  articleTitle: { fontSize: 30, lineHeight: 38, fontWeight: '800', letterSpacing: -0.8 },
  lead: { fontSize: 16, lineHeight: 24 },
  articleCover: { width: '100%', aspectRatio: 1.18, borderRadius: 21, overflow: 'hidden', marginVertical: 5 },
});
