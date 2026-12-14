import React, { useEffect, useState } from 'react';
import { StyleSheet } from 'react-native';
import { useEvent } from 'expo';
import { useVideoPlayer, VideoView } from 'expo-video';
import { NewsVideoError } from './NewsVideoError';

export function NewsVideo({ url, preview }: { url: string; preview: boolean }) {
  const [visible, setVisible] = useState(false);
  const player = useVideoPlayer(url, video => {
    video.muted = preview;
    video.loop = preview;
  });
  const { status } = useEvent(player, 'statusChange', { status: player.status });
  useEffect(() => { if (preview) player.play(); }, [player, preview]);
  if (status === 'error') return preview ? null : <NewsVideoError />;
  return <VideoView player={player} nativeControls={!preview} contentFit={preview ? 'cover' : 'contain'}
    allowsPictureInPicture={false} playsInline surfaceType="textureView" onFirstFrameRender={() => setVisible(true)}
    style={[StyleSheet.absoluteFill, { width: '100%', height: '100%', opacity: preview && !visible ? 0 : 1 }]} />;
}
