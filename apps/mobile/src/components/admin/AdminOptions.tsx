import React, { useState } from 'react';
import { Pressable, View } from 'react-native';
import { ChevronDown, ChevronUp } from 'lucide-react-native';
import { useTheme } from '../../theme/ThemeProvider';
import { Text } from '../Typography';

export function AdminOptions({ title, description, children }: React.PropsWithChildren<{ title: string; description?: string }>) {
  const { colors } = useTheme();
  const [expanded, setExpanded] = useState(false);
  const Icon = expanded ? ChevronUp : ChevronDown;
  return <View style={{ borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface }}>
    <Pressable accessibilityRole="button" accessibilityLabel={title} accessibilityState={{ expanded }} onPress={() => setExpanded(value => !value)}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48, padding: 12, opacity: pressed ? 0.72 : 1 })}>
      <View style={{ flex: 1, gap: 3 }}>
        <Text style={{ color: colors.text, fontSize: 14, lineHeight: 20, fontWeight: '700' }}>{title}</Text>
        {!!description && <Text style={{ color: colors.muted, fontSize: 12, lineHeight: 17 }}>{description}</Text>}
      </View>
      <Icon size={18} color={colors.muted} />
    </Pressable>
    {expanded && <View style={{ padding: 12, gap: 12, borderTopWidth: 1, borderColor: colors.border }}>{children}</View>}
  </View>;
}
