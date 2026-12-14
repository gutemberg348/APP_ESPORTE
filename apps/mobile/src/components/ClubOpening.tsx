import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Image, Platform, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { LinearGradient } from 'expo-linear-gradient';
import { ChevronRight } from 'lucide-react-native';
import { ClubOpeningVideo } from './ClubOpeningVideo';

const posterStart = require('../../assets/esporte-abertura-inicio.jpg');
const posterEnd = require('../../assets/esporte-abertura-final.jpg');

export function ClubOpening({ animate, onComplete, onSkip }: {
  animate: boolean;
  onComplete: () => void;
  onSkip: () => void;
}) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [playing, setPlaying] = useState(false);
  const stageWidth = Math.min(width, height * 9 / 16);

  useEffect(() => {
    if (!animate) return;
    const deadline = setTimeout(onComplete, playing ? 6900 : 2800);
    return () => clearTimeout(deadline);
  }, [animate, playing, onComplete]);

  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const existing = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    const theme = existing ?? document.createElement('meta');
    const previous = theme.content;
    theme.name = 'theme-color';
    theme.content = '#a81d26';
    if (!existing) document.head.append(theme);
    return () => { if (existing) theme.content = previous; else theme.remove(); };
  }, []);

  return <View style={styles.screen}>
    {Platform.OS !== 'web' && <StatusBar style="light" />}
    {stageWidth < width && <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <Image source={posterStart} resizeMode="cover" blurRadius={20} accessible={false} style={styles.poster} />
      <LinearGradient colors={['#53091180', '#570c15aa', '#330810e5']} style={StyleSheet.absoluteFill} />
    </View>}
    <View style={{ width: stageWidth, height }} pointerEvents="none">
      <Image source={animate ? posterStart : posterEnd} resizeMode="cover" accessible={false} style={styles.poster} />
      {animate && <ClubOpeningVideo playing={playing} onPlaying={() => setPlaying(true)} onComplete={onComplete} />}
    </View>
    {animate ? <Pressable accessibilityRole="button" onPress={onSkip}
      style={({ pressed }) => [styles.skip, { top: Math.max(insets.top, 12) + 6, right: Math.max((width - stageWidth) / 2 + 14, insets.right + 14), opacity: pressed ? 0.76 : 1 }]}>
      <Text style={styles.label}>Pular abertura</Text><ChevronRight size={16} color="#fff" />
    </Pressable> : <View accessibilityRole="progressbar" accessibilityLabel="Carregando Sócio Esporte"
      style={[styles.progress, { bottom: Math.max(insets.bottom, 12) + 14 }]}>
      <ActivityIndicator size="small" color="#fff" /><Text style={styles.label}>Carregando Sócio Esporte…</Text>
    </View>}
  </View>;
}

const styles = StyleSheet.create({
  screen: { ...StyleSheet.absoluteFill, backgroundColor: '#7c1019', alignItems: 'center', justifyContent: 'center' },
  poster: { ...StyleSheet.absoluteFill, width: '100%', height: '100%' },
  skip: {
    position: 'absolute', flexDirection: 'row', gap: 4, alignItems: 'center', paddingHorizontal: 13,
    minHeight: 44, backgroundColor: '#330710c9', borderColor: '#ffffff45', borderWidth: 1, borderRadius: 24,
  },
  progress: { position: 'absolute', flexDirection: 'row', gap: 9, alignItems: 'center', paddingHorizontal: 14, paddingVertical: 9, borderRadius: 20, backgroundColor: '#330710c9' },
  label: { color: '#fff', fontSize: 13, fontWeight: '700', lineHeight: 19 },
});
