/**
 * A screen that is honestly not built yet.
 *
 * Says what will live here rather than showing empty chrome that looks
 * broken, so a tab that is still a stub reads as "coming" and not "failed".
 */
import React from 'react';
import { View, Text, StyleSheet, type ViewStyle, type TextStyle } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import { useTheme } from './theme-context.tsx';

export function Placeholder({
  icon, title, body, children,
}: {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  title: string;
  body: string;
  children?: React.ReactNode;
}) {
  const { theme } = useTheme();
  const s = StyleSheet.create(styles(theme));
  return (
    <SafeAreaView style={s.screen} edges={['top']}>
      <View style={s.inner}>
        <View style={s.badge}>
          <Ionicons name={icon} size={26} color={theme.accent} />
        </View>
        <Text style={s.title}>{title}</Text>
        <Text style={s.body}>{body}</Text>
        {children}
      </View>
    </SafeAreaView>
  );
}

const styles = (t: ReturnType<typeof useTheme>['theme']) => ({
  screen: { flex: 1, backgroundColor: t.bg, paddingHorizontal: 24 } as ViewStyle,
  inner: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 11 } as ViewStyle,
  badge: {
    width: 58, height: 58, borderRadius: 29, backgroundColor: t.surface,
    borderWidth: 1, borderColor: t.line, alignItems: 'center', justifyContent: 'center',
    marginBottom: 4,
  } as ViewStyle,
  title: { color: t.text, fontSize: 20, fontWeight: '700' } as TextStyle,
  body: { color: t.muted, fontSize: 14, lineHeight: 20, textAlign: 'center', maxWidth: 290 } as TextStyle,
});
