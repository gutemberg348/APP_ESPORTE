import React from 'react';
import { Modal, View, Pressable, ScrollView, KeyboardAvoidingView, Platform, StyleSheet, useWindowDimensions } from 'react-native';
import { Text } from './Typography';
import { X } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../theme/ThemeProvider';
import { AdminButton } from './admin/AdminControls';
export function Sheet({ visible, title, onClose, children, footer, closeDisabled = false, centered = false }: React.PropsWithChildren<{
  visible: boolean; title: string; onClose: () => void; footer?: React.ReactNode; closeDisabled?: boolean; centered?: boolean;
}>) {
  const { colors, variant } = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const desktop = width >= 768 && (Platform.OS === 'web' || variant === 'admin');
  const dialog = centered || desktop;
  const radius = variant === 'admin' ? 12 : 20;
  const close = () => { if (!closeDisabled) onClose(); };
  return <Modal visible={visible} animationType={dialog || variant === 'admin' ? 'fade' : 'slide'} presentationStyle="overFullScreen" transparent onRequestClose={close}>
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, justifyContent: dialog ? 'center' : 'flex-end', padding: desktop ? 24 : centered ? 16 : 0 }}>
      <Pressable onPress={close} disabled={closeDisabled} accessibilityLabel="Fechar janela" style={[StyleSheet.absoluteFill, { backgroundColor: variant === 'admin' ? '#11111155' : '#000a' }]} />
      <View accessibilityViewIsModal style={{ width: '100%', maxWidth: centered ? 620 : desktop ? 720 : 640, alignSelf: 'center', backgroundColor: variant === 'admin' ? colors.surface : colors.background, borderColor: colors.border, borderWidth: 1, borderRadius: dialog ? radius : undefined, borderTopLeftRadius: dialog || variant === 'admin' ? radius : 32, borderTopRightRadius: dialog || variant === 'admin' ? radius : 32, padding: desktop ? 24 : variant === 'admin' ? 16 : 24, paddingBottom: centered ? 18 : Math.max(insets.bottom, variant === 'admin' ? 16 : 24), maxHeight: dialog ? '90%' : variant === 'admin' ? '92%' : '88%' }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: variant === 'admin' ? 14 : 20, paddingBottom: variant === 'admin' ? 16 : 0, borderBottomWidth: variant === 'admin' ? 1 : 0, borderColor: colors.border }}><Text accessibilityRole="header" style={{ fontSize: variant === 'admin' ? 19 : 22, lineHeight: 28, fontWeight: variant === 'admin' ? '600' : '700', color: colors.text, flex: 1 }}>{title}</Text>{variant === 'admin' ? <AdminButton label="Fechar janela" icon={X} iconOnly variant="ghost" disabled={closeDisabled} onPress={close} /> : <Pressable onPress={close} disabled={closeDisabled} accessibilityRole="button" accessibilityLabel="Fechar" hitSlop={12}><X color={colors.muted} size={24} /></Pressable>}</View>
        <ScrollView style={{ flexShrink: 1 }} keyboardShouldPersistTaps="handled" nestedScrollEnabled showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: 16 }}>{children}</ScrollView>
        {footer && <View style={{ flexShrink: 0, marginTop: 16 }}>{footer}</View>}
      </View>
    </KeyboardAvoidingView>
  </Modal>;
}
