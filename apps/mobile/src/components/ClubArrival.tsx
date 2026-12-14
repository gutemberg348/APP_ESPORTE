import React, { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { useVideoPlayer, VideoView } from 'expo-video';
import { club } from '../config/club';
import { useTheme } from '../theme/ThemeProvider';
import { Crest } from './Crest';
import { Text } from './Typography';

const opening = require('../../assets/esporte-abertura.mp4');

function AnimatedMark({ size }: { size: number }) {
  const [visible, setVisible] = useState(false);
  const player = useVideoPlayer(opening, video => {
    video.muted = true;
  });
  useEffect(() => { player.play(); }, [player]);
  return <View pointerEvents="none" style={[styles.mark, { width: size, height: size, borderRadius: size * 0.26 }]}>
    <Crest size={size * 0.78} />
    <VideoView player={player} nativeControls={false} playsInline contentFit="cover"
      surfaceType="textureView" allowsPictureInPicture={false} onFirstFrameRender={() => setVisible(true)}
      style={[StyleSheet.absoluteFill, { width: size, height: size, opacity: visible ? 1 : 0 }]} />
  </View>;
}

export function ClubArrivalMark({ size }: { size: number }) {
  const reducedMotion = useReducedMotion();
  return reducedMotion || club.id !== 'esporte' ? <Crest size={size * 0.78} /> : <AnimatedMark size={size} />;
}

export function ClubLoading({ label }: { label: string }) {
  const { colors } = useTheme();
  return <View style={styles.loading} accessibilityLiveRegion="polite">
    <ClubArrivalMark size={118} />
    <View style={styles.progress}>
      <ActivityIndicator size="small" color={colors.primary} />
      <Text style={{ color: colors.muted, fontSize: 13 }}>{label}</Text>
    </View>
  </View>;
}

const styles = StyleSheet.create({
  mark: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 18 },
  progress: { flexDirection: 'row', alignItems: 'center', gap: 9 },
});
