import React, { createContext, useContext, useRef } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import { BlurTargetView, BlurView } from 'expo-blur';
import { useTheme } from '../../theme/ThemeProvider';

const BlurTarget = createContext<React.RefObject<React.ComponentRef<typeof View> | null> | undefined>(undefined);

export function AdminModalScope({ children }: React.PropsWithChildren) {
  const target = useRef<React.ComponentRef<typeof View>>(null);
  return <BlurTarget.Provider value={target}>
    {Platform.OS === 'android' ? <BlurTargetView ref={target} style={styles.background}>{children}</BlurTargetView> : children}
  </BlurTarget.Provider>;
}

export function useAdminModalBackdrop() {
  return useContext(BlurTarget) !== undefined;
}

export function AdminModalBackdrop({ onDismiss, light = false }: { onDismiss?: () => void; light?: boolean }) {
  const { isDark } = useTheme();
  const scopedTarget = useContext(BlurTarget);
  const target = Platform.OS === 'android' ? scopedTarget : undefined;
  const scrim = light ? (isDark ? '#09060960' : '#1b10154d') : (isDark ? '#090609bc' : '#1b101583');
  return <>
    <BlurView pointerEvents="none" intensity={light ? 27 : 40} tint={isDark ? 'dark' : 'light'} blurTarget={target}
      blurMethod={target ? 'dimezisBlurView' : 'none'} style={StyleSheet.absoluteFill} />
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: scrim }]} />
    {onDismiss && <Pressable accessible={false} focusable={false} onPress={onDismiss} style={StyleSheet.absoluteFill} />}
  </>;
}

const styles = StyleSheet.create({ background: { flex: 1, minHeight: 0 } });
