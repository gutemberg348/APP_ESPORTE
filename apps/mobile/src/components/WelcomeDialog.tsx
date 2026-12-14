import React from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { X } from 'lucide-react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useReducedMotion } from 'react-native-reanimated';
import { useTheme } from '../theme/ThemeProvider';
import { Crest } from './Crest';
import { Text } from './Typography';
import { Button } from './ui';

export function WelcomeDialog({ onClose, onLogin, onRegister }: {
  onClose: () => void;
  onLogin: () => void;
  onRegister: () => void;
}) {
  const { colors, isDark } = useTheme();
  const reducedMotion = useReducedMotion();
  return <Modal visible transparent presentationStyle="overFullScreen" animationType={reducedMotion ? 'none' : 'fade'} onRequestClose={onClose}>
    <View style={styles.overlay}>
      <Pressable accessible={false} focusable={false} onPress={onClose} style={[StyleSheet.absoluteFill, { backgroundColor: isDark ? '#10040575' : '#1a0c1455' }]} />
      <View accessibilityViewIsModal role="dialog" aria-modal accessibilityLabel="Sua conta de torcedor"
        style={[styles.card, { backgroundColor: colors.background, borderColor: colors.brandBorder }]}>
        <ScrollView bounces={false} showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Fechar convite"
            style={({ pressed }) => [styles.close, { backgroundColor: colors.soft, borderColor: colors.border, opacity: pressed ? 0.7 : 1 }]}>
            <X size={20} color={colors.text} />
          </Pressable>
          <LinearGradient colors={[colors.primarySoft, colors.surface]} style={[styles.badge, { borderColor: colors.brandBorder }]}>
            <Crest size={51} />
          </LinearGradient>
          <View style={styles.copy}>
            <Text heading accessibilityRole="header" style={[styles.title, { color: colors.text }]}>Sua conta de torcedor</Text>
            <Text style={[styles.subtitle, { color: colors.muted }]}>Entre para comprar ingressos, acessar sua carteirinha e acompanhar seus pedidos.</Text>
          </View>
          <View style={styles.actions}>
            <Button label="Fazer login" onPress={onLogin} />
            <Button secondary label="Criar conta" onPress={onRegister} />
            <Pressable accessibilityRole="button" onPress={onClose} style={styles.skip}>
              <Text style={{ color: colors.muted, fontWeight: '600', fontSize: 13 }}>Agora não</Text>
            </Pressable>
          </View>
        </ScrollView>
      </View>
    </View>
  </Modal>;
}

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 20, paddingVertical: 28 },
  card: {
    width: '100%', maxWidth: 386, maxHeight: '100%', borderWidth: 1, borderRadius: 28, overflow: 'hidden',
    shadowColor: '#160509', shadowOffset: { width: 0, height: 18 }, shadowRadius: 42, shadowOpacity: 0.24, elevation: 18,
  },
  content: { padding: 24, paddingBottom: 16, alignItems: 'center', gap: 18 },
  close: { position: 'absolute', right: 12, top: 12, zIndex: 1, width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderRadius: 22 },
  badge: { width: 76, height: 76, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderRadius: 24 },
  copy: { alignItems: 'center', gap: 8 },
  title: { fontSize: 26, lineHeight: 34, fontWeight: '800', textAlign: 'center' },
  subtitle: { fontSize: 14, lineHeight: 21, textAlign: 'center', maxWidth: 285 },
  actions: { alignSelf: 'stretch', gap: 9 },
  skip: { alignItems: 'center', justifyContent: 'center', minHeight: 44 },
});
