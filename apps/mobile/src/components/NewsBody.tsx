import React, { useState } from 'react';
import { Image, View } from 'react-native';
import type { NewsContentBlock } from '@nacional/shared/types';
import { config } from '../config/env';
import { useTheme } from '../theme/ThemeProvider';
import { resolveShopImage } from '../utils/shop-image';
import { Text } from './Typography';

function ArticlePhoto({ url, caption }: Extract<NewsContentBlock, { type: 'image' }>) {
  const { colors } = useTheme();
  const [aspectRatio, setAspectRatio] = useState(1.5);
  const [failed, setFailed] = useState(false);
  const uri = resolveShopImage(url, config.apiUrl);
  return <View style={{ gap: 7, marginVertical: 3 }}>
    {uri && !failed ? <Image source={{ uri }} resizeMode="contain" accessible={!caption} accessibilityLabel="Foto da notícia"
      onLoad={({ nativeEvent }) => {
        const { width, height } = nativeEvent.source || {};
        if (width && height) setAspectRatio(Math.max(0.75, width / height));
      }} onError={() => setFailed(true)}
      style={{ width: '100%', aspectRatio, maxHeight: 600, borderRadius: 14, backgroundColor: colors.soft }} />
      : <Text style={{ color: colors.muted, fontSize: 13 }}>Foto indisponível.</Text>}
    {!!caption && <Text style={{ color: colors.muted, fontSize: 13, lineHeight: 19 }}>{caption}</Text>}
  </View>;
}

export function NewsBody({ body, blocks }: { body: string; blocks?: NewsContentBlock[] }) {
  const { colors } = useTheme();
  const content = blocks?.length ? blocks : [{ type: 'paragraph' as const, text: body }];
  return <View style={{ gap: 14 }}>
    {content.map((block, index) => block.type === 'image'
      ? <ArticlePhoto key={`${index}:${block.url}`} {...block} />
      : block.type === 'heading'
        ? <Text key={index} heading accessibilityRole="header" style={{ color: colors.text, fontSize: 22, lineHeight: 29, fontWeight: '800', marginTop: 6 }}>{block.text}</Text>
        : <Text key={index} selectable style={{ color: colors.text, fontSize: 16, lineHeight: 27 }}>{block.text}</Text>)}
  </View>;
}
