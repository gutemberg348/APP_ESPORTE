import React from 'react';
import { Asset } from 'expo-asset';
import type { ClubOpeningVideoProps } from './ClubOpeningVideo';

const openingVideoAsset: number = require('../../assets/esporte-abertura.mp4');
const url = Asset.fromModule(openingVideoAsset).uri;

export function ClubOpeningVideo({ playing, onPlaying, onComplete }: ClubOpeningVideoProps) {
  return <video src={url} autoPlay muted playsInline preload="auto"
    disablePictureInPicture aria-hidden="true" onPlaying={onPlaying} onEnded={onComplete} onError={onComplete}
    style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', opacity: playing ? 1 : 0 }} />;
}
