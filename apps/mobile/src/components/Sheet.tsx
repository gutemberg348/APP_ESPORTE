import React from 'react';
import { Modal, View, Pressable, ScrollView, KeyboardAvoidingView, Platform, StyleSheet, useWindowDimensions } from 'react-native';
import { Text } from './Typography';
import { X } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../theme/ThemeProvider';
import { AdminButton } from './admin/AdminControls';
import { AdminModalBackdrop, useAdminModalBackdrop } from './admin/AdminModalBackdrop';
export function Sheet({ visible, title, titleIcon, description, onClose, children, footer, closeDisabled = false, centered = false, editor = false, dialogHeight, scrollRef, onContentSizeChange }: React.PropsWithChildren<{
  visible: boolean; title: string; description?: string; onClose: () => void; footer?: React.ReactNode; closeDisabled?: boolean; centered?: boolean; editor?: boolean;
  titleIcon?: React.ReactNode; dialogHeight?: number;
  scrollRef?: React.Ref<React.ComponentRef<typeof ScrollView>>; onContentSizeChange?: (width: number, height: number) => void;
}>) {
  const { colors, variant, isDark } = useTheme();
  const adminBackdrop = useAdminModalBackdrop();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const desktop = width >= 768 && (Platform.OS === 'web' || variant === 'admin');
  const dialog = centered || desktop;
  const radius = variant === 'admin' ? 12 : 20;
  const close = () => { if (!closeDisabled) onClose(); };
  const fillScroll = dialogHeight !== undefined ? { flexGrow: 1 } : undefined;
  if (adminBackdrop) return <Modal visible={visible} presentationStyle="overFullScreen" transparent hardwareAccelerated
    animationType="none" onRequestClose={close}>
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={[editorStyles.overlay, { paddingTop: Math.max(insets.top, 12), paddingBottom: Math.max(insets.bottom, 12) }]}>
      <AdminModalBackdrop onDismiss={!editor && !closeDisabled ? onClose : undefined} />
      <View role="dialog" aria-modal accessibilityLabel={title} accessibilityViewIsModal
        style={[editorStyles.card, { height: dialogHeight, backgroundColor: colors.surface, borderColor: colors.border }]}>
        <View style={[editorStyles.header, { borderColor: colors.border }]}>
          {titleIcon}
          <View style={editorStyles.heading}>
            <Text heading accessibilityRole="header" style={{ fontSize: 23, lineHeight: 29, fontWeight: '700', color: colors.text }}>{title}</Text>
            {!!description && <Text style={{ color: colors.muted, fontSize: 13, lineHeight: 19 }}>{description}</Text>}
          </View>
          <AdminButton label="Fechar janela" icon={X} iconOnly variant="ghost" disabled={closeDisabled} onPress={close} />
        </View>
        <ScrollView ref={scrollRef} onContentSizeChange={onContentSizeChange} style={[editorStyles.scroll, fillScroll, Platform.OS === 'web' && { colorScheme: isDark ? 'dark' : 'light' } as object]}
          contentContainerStyle={editorStyles.content} keyboardShouldPersistTaps="handled" nestedScrollEnabled>
          {children}
        </ScrollView>
        {!!footer && <View style={[editorStyles.footer, { borderColor: colors.border, backgroundColor: colors.surface }]}>{footer}</View>}
      </View>
    </KeyboardAvoidingView>
  </Modal>;
  return <Modal visible={visible} animationType={dialog || variant === 'admin' ? 'fade' : 'slide'} presentationStyle="overFullScreen" transparent onRequestClose={close}>
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, justifyContent: dialog ? 'center' : 'flex-end', padding: desktop ? 24 : centered ? 16 : 0 }}>
      <Pressable onPress={close} disabled={closeDisabled} accessibilityLabel="Fechar janela" style={[StyleSheet.absoluteFill, { backgroundColor: variant === 'admin' ? '#11111155' : '#000a' }]} />
      <View accessibilityViewIsModal style={{ width: '100%', height: dialogHeight, maxWidth: centered ? 620 : desktop ? 720 : 640, alignSelf: 'center', backgroundColor: variant === 'admin' ? colors.surface : colors.background, borderColor: colors.border, borderWidth: 1, borderRadius: dialog ? radius : undefined, borderTopLeftRadius: dialog || variant === 'admin' ? radius : 32, borderTopRightRadius: dialog || variant === 'admin' ? radius : 32, padding: desktop ? 24 : variant === 'admin' ? 16 : 24, paddingBottom: centered ? 18 : Math.max(insets.bottom, variant === 'admin' ? 16 : 24), maxHeight: dialog ? '90%' : variant === 'admin' ? '92%' : '88%' }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: variant === 'admin' ? 14 : 20, paddingBottom: variant === 'admin' ? 16 : 0, borderBottomWidth: variant === 'admin' ? 1 : 0, borderColor: colors.border }}>
          {titleIcon}
          <Text accessibilityRole="header" style={{ fontSize: variant === 'admin' ? 19 : 22, lineHeight: 28, fontWeight: variant === 'admin' ? '600' : '700', color: colors.text, flex: 1 }}>{title}</Text>
          {variant === 'admin' ? <AdminButton label="Fechar janela" icon={X} iconOnly variant="ghost" disabled={closeDisabled} onPress={close} /> : <Pressable onPress={close} disabled={closeDisabled} accessibilityRole="button" accessibilityLabel="Fechar" hitSlop={12}><X color={colors.muted} size={24} /></Pressable>}
        </View>
        <ScrollView ref={scrollRef} onContentSizeChange={onContentSizeChange} style={[{ flexShrink: 1 }, fillScroll]} keyboardShouldPersistTaps="handled" nestedScrollEnabled showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: 16 }}>{children}</ScrollView>
        {footer && <View style={{ flexShrink: 0, marginTop: 16 }}>{footer}</View>}
      </View>
    </KeyboardAvoidingView>
  </Modal>;
}

const editorStyles = StyleSheet.create({
  overlay: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14 },
  card: {
    width: '100%', maxWidth: 760, maxHeight: '94%', borderRadius: 20, borderWidth: 1,
    shadowColor: '#080507', shadowOffset: { width: 0, height: 12 }, shadowRadius: 36, shadowOpacity: 0.42, elevation: 16,
  },
  header: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, padding: 16, borderBottomWidth: 1 },
  heading: { flex: 1, gap: 4 },
  scroll: { flexGrow: 0, flexShrink: 1 },
  content: { padding: 16, gap: 16 },
  footer: { flexShrink: 0, borderTopWidth: 1, paddingHorizontal: 16, paddingVertical: 12, gap: 9, borderBottomLeftRadius: 20, borderBottomRightRadius: 20 },
});
