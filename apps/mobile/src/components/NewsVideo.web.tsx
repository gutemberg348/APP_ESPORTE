import React, { useState } from 'react';
import { NewsVideoError } from './NewsVideoError';

export function NewsVideo({ url, preview }: { url: string; preview: boolean }) {
  const [visible, setVisible] = useState(false);
  const [failed, setFailed] = useState(false);
  if (failed) return preview ? null : <NewsVideoError />;
  return <video src={url} muted={preview} loop={preview} autoPlay={preview} playsInline
    disablePictureInPicture controls={!preview} preload={preview ? 'auto' : 'metadata'}
    onPlaying={() => setVisible(true)} onError={() => setFailed(true)}
    style={{
      position: 'absolute',
      inset: 0,
      display: 'block',
      width: '100%',
      height: '100%',
      objectFit: preview ? 'cover' : 'contain',
      opacity: preview && !visible ? 0 : 1,
    }} />;
}
