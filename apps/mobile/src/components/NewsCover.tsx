import React, { useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useReducedMotion } from 'react-native-reanimated';
import type { NewsPreview } from '@nacional/shared/types';
import { config } from '../config/env';
import { useTheme } from '../theme/ThemeProvider';
import { resolveShopImage } from '../utils/shop-image';
import { Crest } from './Crest';
import { NewsVideo } from './NewsVideo';

export function NewsCover({ item, play, preview = true }: {
  item: Pick<NewsPreview, 'imageUrl' | 'videoUrl'>;
  play: boolean;
  preview?: boolean;
}) {
  const { colors } = useTheme();
  const reducedMotion = useReducedMotion();
  const [failed, setFailed] = useState('');
  const image = item.imageUrl && resolveShopImage(item.imageUrl, config.apiUrl);
  return <View style={StyleSheet.absoluteFill}>
    <LinearGradient colors={[colors.cardStart, colors.cardEnd]} style={styles.fallback}>
      <View style={{ opacity: 0.38 }}><Crest size={133} /></View>
    </LinearGradient>
    {!!image && image !== failed && <Image source={{ uri: image }} resizeMode={preview ? 'cover' : 'contain'}
      style={[StyleSheet.absoluteFill, styles.media]} onError={() => setFailed(image)} accessible={false} />}
    {!!item.videoUrl && play && (!preview || !reducedMotion) && <NewsVideo key={item.videoUrl} url={item.videoUrl} preview={preview} />}
  </View>;
}

const styles = StyleSheet.create({
  fallback: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', paddingBottom: '12%' },
  media: { width: '100%', height: '100%' },
});
