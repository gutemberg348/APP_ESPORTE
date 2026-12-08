import React, { useState } from 'react';
import { Linking, Pressable, View } from 'react-native';
import { config } from '../config/env';
import { useTheme } from '../theme/ThemeProvider';
import { Text } from './Typography';

export function PrivacyLink() {
  const { colors } = useTheme();
  const [error, setError] = useState(false);

  async function open() {
    setError(false);
    try { await Linking.openURL(`${config.apiUrl}/privacy`); }
    catch { setError(true); }
  }

  return <View>
    <Pressable accessibilityRole="link" onPress={() => void open()} style={{ minHeight: 44, justifyContent: 'center' }}>
      <Text style={{ color: colors.primary, fontSize: 14 }}>Política de privacidade</Text>
    </Pressable>
    {error && <Text accessibilityRole="alert" style={{ color: colors.danger }}>Não foi possível abrir a política. Tente novamente.</Text>}
  </View>;
}
