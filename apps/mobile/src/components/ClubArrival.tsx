import React from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { Text } from './Typography';

export function ClubLoading({ label }: { label: string }) {
  const { colors } = useTheme();
  return <View style={styles.loading} accessibilityLiveRegion="polite">
    <ActivityIndicator size="small" color={colors.primary} />
    <Text style={{ color: colors.muted, fontSize: 13 }}>{label}</Text>
  </View>;
}

const styles = StyleSheet.create({
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10 },
});
