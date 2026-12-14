import React from 'react';
import { Pressable, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Newspaper, Home, QrCode, ShoppingBag, User } from 'lucide-react-native';
import type { Tab } from '@nacional/shared/types';
import { Text } from '../components/Typography';
import { useTheme } from '../theme/ThemeProvider';

const tabs = [
  { id: 'home', icon: Home, label: 'Início' },
  { id: 'news', icon: Newspaper, label: 'Notícias' },
  { id: 'card', icon: QrCode, label: 'Carteira' },
  { id: 'shop', icon: ShoppingBag, label: 'Loja' },
  { id: 'profile', icon: User, label: 'Perfil' },
] as const;

export function ClubTabs({ active, onChange }: { active: Tab | null; onChange: (tab: typeof tabs[number]['id']) => void }) {
  const { colors } = useTheme();
  const { bottom } = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  return <View style={{ marginHorizontal: 12, marginBottom: Math.max(bottom, 10), padding: 7, borderRadius: 40, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.nav, flexDirection: 'row', alignItems: 'center', shadowColor: '#000', shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.15, shadowRadius: 18, elevation: 5 }}>
    {tabs.map(({ id, icon: Icon, label }) => {
      const selected = active === id;
      return <Pressable key={id} onPress={() => onChange(id)} accessibilityRole="tab" accessibilityLabel={label}
        accessibilityState={{ selected }} style={{ flex: 1, minHeight: height < 720 ? 56 : 60, justifyContent: 'center', alignItems: 'center', paddingVertical: 5, gap: 4, borderRadius: 30, borderWidth: 1, borderColor: selected ? colors.brandBorder : 'transparent', backgroundColor: selected ? colors.navActive : 'transparent' }}>
        <Icon size={24} color={selected ? colors.primary : colors.muted} fill={id === 'home' && selected ? colors.primary : 'none'} strokeWidth={1.7} />
        <Text style={{ fontSize: width <= 360 ? 10 : 11, lineHeight: 16, fontWeight: selected ? '700' : '500', color: selected ? colors.primary : colors.muted }}>{label}</Text>
      </Pressable>;
    })}
  </View>;
}
