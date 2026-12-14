import React, { useEffect } from 'react';
import { StyleSheet } from 'react-native';
import { useEventListener } from 'expo';
import { useVideoPlayer, VideoView } from 'expo-video';

const openingVideoAsset: number = require('../../assets/esporte-abertura.mp4');

export type ClubOpeningVideoProps = {
  playing: boolean;
  onPlaying: () => void;
  onComplete: () => void;
};

export function ClubOpeningVideo({ playing, onPlaying, onComplete }: ClubOpeningVideoProps) {
  const player = useVideoPlayer(openingVideoAsset, video => { video.muted = true; });
  useEventListener(player, 'playToEnd', onComplete);
  useEventListener(player, 'statusChange', event => { if (event.status === 'error') onComplete(); });
  useEffect(() => { player.play(); }, [player]);
  return <VideoView player={player} nativeControls={false} allowsPictureInPicture={false}
    contentFit="cover" surfaceType="textureView" onFirstFrameRender={onPlaying}
    style={[StyleSheet.absoluteFill, { opacity: playing ? 1 : 0 }]} />;
}
