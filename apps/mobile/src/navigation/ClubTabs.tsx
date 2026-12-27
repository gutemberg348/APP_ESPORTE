import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, PanResponder, Platform, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BlurTargetView, BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import { useReducedMotion } from 'react-native-reanimated';
import { Newspaper, Home, QrCode, ShoppingBag, User } from 'lucide-react-native';
import type { Tab } from '@nacional/shared/types';
import { Text } from '../components/Typography';
import { useTheme } from '../theme/ThemeProvider';

const tabs = [
  { id: 'home', icon: Home, label: 'Início' },
  { id: 'news', icon: Newspaper, label: 'Notícias' },
  { id: 'card', icon: QrCode, label: 'Carteira' },
  { id: 'shop', icon: ShoppingBag, label: 'Loja' },
  { id: 'profile', icon: User, label: 'Perfil' },
] as const;

type ClubTab = typeof tabs[number]['id'];
const barPadding = 5;
const tabInset = createContext(0);
export const useClubTabInset = () => useContext(tabInset);

export function ClubTabs({ active, onChange, children }: React.PropsWithChildren<{ active: Tab | null; onChange: (tab: ClubTab) => void }>) {
  const { colors, isDark } = useTheme();
  const { bottom } = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const reduceMotion = useReducedMotion();
  const target = useRef<React.ComponentRef<typeof View>>(null);
  const track = useRef<React.ComponentRef<typeof View>>(null);
  const trackLeft = useRef(0);
  const changeTab = useRef(onChange);
  changeTab.current = onChange;
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [preview, setPreview] = useState<number | null>(null);
  const selected = tabs.findIndex(tab => tab.id === active);
  const position = useRef(new Animated.Value(Math.max(0, selected))).current;
  const lift = useRef(new Animated.Value(0)).current;
  const tabWidth = Math.max(0, (size.width - 2 * barPadding) / tabs.length);
  const rowHeight = height < 720 ? 53 : 57;
  const clearance = Math.max(bottom, 9);
  const nativeDriver = Platform.OS !== 'web';

  function measureTrack() {
    track.current?.measureInWindow(x => { trackLeft.current = x; });
  }

  const gesture = useMemo(() => {
    function indexAt(x: number) {
      return Math.max(0, Math.min(tabs.length - 1, (x - trackLeft.current - barPadding) / tabWidth - 0.5));
    }
    function moveLens(x: number) {
      const index = indexAt(x);
      position.setValue(index);
      setPreview(Math.round(index));
    }
    return PanResponder.create({
      onStartShouldSetPanResponderCapture: () => {
        track.current?.measureInWindow(x => { trackLeft.current = x; });
        return false;
      },
      onMoveShouldSetPanResponderCapture: (_, { dx, dy }) => tabWidth > 0 && Math.abs(dx) > 7 && Math.abs(dx) > Math.abs(dy) * 1.25,
      onPanResponderGrant: (_, { moveX, x0 }) => moveLens(moveX || x0),
      onPanResponderMove: (_, { moveX }) => moveLens(moveX),
      onPanResponderRelease: (_, { moveX }) => {
        setPreview(null);
        const next = tabs[Math.round(indexAt(moveX))];
        if (next) changeTab.current(next.id);
      },
      onPanResponderTerminate: () => setPreview(null),
    });
  }, [position, tabWidth]);

  const tracking = preview !== null;
  useEffect(() => {
    if (tracking || selected < 0) return;
    if (reduceMotion) { position.setValue(selected); return; }
    const animation = Animated.spring(position, { toValue: selected, damping: 20, stiffness: 245, mass: 0.65, useNativeDriver: nativeDriver });
    animation.start();
    return () => animation.stop();
  }, [position, selected, tracking, nativeDriver, reduceMotion]);

  useEffect(() => {
    const value = tracking && !reduceMotion ? 1 : 0;
    if (reduceMotion) { lift.setValue(value); return; }
    const animation = Animated.spring(lift, { toValue: value, damping: 18, stiffness: 260, useNativeDriver: nativeDriver });
    animation.start();
    return () => animation.stop();
  }, [lift, tracking, nativeDriver, reduceMotion]);

  return <View style={styles.frame}>
    <BlurTargetView ref={target} style={styles.frame}>
      <tabInset.Provider value={(size.height || rowHeight + 2 * barPadding) + clearance}>
        {children}
      </tabInset.Provider>
    </BlurTargetView>
    <View ref={track} collapsable={false} accessibilityRole="tablist" accessibilityLabel="Navegação principal"
      onLayout={({ nativeEvent: { layout } }) => {
        setSize(current => current.width === layout.width && current.height === layout.height ? current : { width: layout.width, height: layout.height });
        measureTrack();
      }}
      style={[styles.track, { bottom: clearance }, Platform.OS === 'web' && { touchAction: 'pan-y' } as object]} {...gesture.panHandlers}>
      <View pointerEvents="none" style={[styles.glass, { borderColor: isDark ? '#ffffff23' : '#ffffffd9', backgroundColor: colors.nav + (isDark ? 'c9' : 'b8') }]}>
        <BlurView blurTarget={target} blurMethod="dimezisBlurViewSdk31Plus" intensity={isDark ? 32 : 40}
          tint={isDark ? 'dark' : 'light'} style={StyleSheet.absoluteFill} />
        <LinearGradient colors={isDark ? ['#ffffff14', '#ffffff04', '#00000023'] : ['#ffffff96', '#ffffff1c', colors.primary + '12']}
          style={StyleSheet.absoluteFill} />
      </View>
      {tabWidth > 0 && (selected >= 0 || tracking) && <Animated.View pointerEvents="none" accessible={false}
        style={[styles.lens, { width: tabWidth - 2, shadowColor: colors.primaryStrong, transform: [
          { translateX: Animated.multiply(position, tabWidth) },
          { scaleX: lift.interpolate({ inputRange: [0, 1], outputRange: [1, 1.13] }) },
          { scaleY: lift.interpolate({ inputRange: [0, 1], outputRange: [1, 1.11] }) },
        ] }]}>
        <LinearGradient colors={isDark ? [colors.primary + '52', colors.navActive + 'eb', colors.primaryEnd + '95'] : ['#ffffffdd', colors.navActive + 'da', colors.primary + '32']}
          style={[styles.lensGlass, { borderColor: isDark ? colors.primary + '7a' : '#fffffff0' }]} />
        <View style={[styles.reflection, { backgroundColor: isDark ? '#ffffff53' : '#ffffffda' }]} />
      </Animated.View>}
      {tabs.map(({ id, icon: Icon, label }, index) => {
        const highlighted = (preview ?? selected) === index;
        const ink = highlighted ? colors.primary : colors.muted;
        return <Pressable key={id} onPress={() => onChange(id)} accessibilityRole="tab" accessibilityLabel={label}
          aria-selected={selected === index}
          style={({ pressed }) => [styles.tab, { minHeight: rowHeight, opacity: pressed && !tracking ? 0.68 : 1 }]}>
          <Icon size={22} color={ink} strokeWidth={highlighted ? 2.1 : 1.7} />
          <Text maxFontSizeMultiplier={1.35} numberOfLines={1} style={{ fontSize: width <= 360 ? 10 : 11, lineHeight: 16, fontWeight: highlighted ? '700' : '500', color: ink }}>{label}</Text>
        </Pressable>;
      })}
    </View>
  </View>;
}

const styles = StyleSheet.create({
  frame: { flex: 1, minHeight: 0 },
  track: {
    position: 'absolute', left: 12, right: 12, flexDirection: 'row', padding: barPadding, borderRadius: 999,
    shadowColor: '#000', shadowOffset: { width: 0, height: 6 }, shadowOpacity: 0.23, shadowRadius: 15, elevation: 5,
  },
  glass: { ...StyleSheet.absoluteFill, overflow: 'hidden', borderRadius: 999, borderWidth: 1 },
  lens: {
    position: 'absolute', top: barPadding, bottom: barPadding, left: barPadding + 1, borderRadius: 999,
    shadowOpacity: 0.28, shadowOffset: { width: 0, height: 2 }, shadowRadius: 8,
  },
  lensGlass: { ...StyleSheet.absoluteFill, borderRadius: 999, borderWidth: 1 },
  reflection: { position: 'absolute', left: '21%', right: '21%', height: 1, top: 2, borderRadius: 1 },
  tab: { flex: 1, minWidth: 0, justifyContent: 'center', alignItems: 'center', gap: 2, paddingVertical: 5, borderRadius: 999 },
});
