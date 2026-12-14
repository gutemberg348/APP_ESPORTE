import React from 'react';
import { View } from 'react-native';
import { Text } from './Typography';

export function NewsVideoError() {
  return <View style={{ position: 'absolute', bottom: 0, left: 0, right: 0, padding: 12, backgroundColor: '#080506bb' }}>
    <Text style={{ color: '#fff', fontSize: 14, textAlign: 'center' }}>Vídeo indisponível no momento.</Text>
  </View>;
}
