/**
 * Profile.
 *
 * Only shows what actually exists today: who you are, and the way out.
 * The full page - sections per discipline, visibility per section, links,
 * height and ape index - comes with the profile work.
 */
import React from 'react';
import { View, Text, Pressable, StyleSheet, type ViewStyle, type TextStyle } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import { useTheme } from '@/src/theme-context';
import { useAuth } from '@/src/auth-context';

export default function ProfileScreen() {
  const { theme } = useTheme();
  const { profile, user, signOut } = useAuth();
  const s = StyleSheet.create(styles(theme));

  const initial = (profile?.display_name || profile?.username || '?').charAt(0).toUpperCase();

  return (
    <SafeAreaView style={s.screen} edges={['top']}>
      <View style={s.head}>
        <View style={s.avatar}><Text style={s.avatarText}>{initial}</Text></View>
        <View style={{ flex: 1 }}>
          <Text style={s.name}>{profile?.display_name || profile?.username || 'Climber'}</Text>
          {profile?.username && <Text style={s.handle}>@{profile.username}</Text>}
        </View>
      </View>

      <View style={s.card}>
        <Text style={s.cardTitle}>Still to come</Text>
        <Text style={s.cardBody}>
          Boulder and sport sections, what each one is visible to, your gyms,
          height and ape index, pronouns, and links to Instagram, Kilter and
          Tension.
        </Text>
      </View>

      <View style={{ flex: 1 }} />

      {user?.email && <Text style={s.email}>Signed in as {user.email}</Text>}
      <Pressable onPress={() => void signOut()} accessibilityRole="button" style={s.signOut}>
        <Ionicons name="log-out-outline" size={18} color={theme.accent} />
        <Text style={s.signOutLabel}>Sign out</Text>
      </Pressable>
    </SafeAreaView>
  );
}

const styles = (t: ReturnType<typeof useTheme>['theme']) => ({
  screen: { flex: 1, backgroundColor: t.bg, paddingHorizontal: 20, paddingBottom: 16, gap: 16 } as ViewStyle,
  head: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingTop: 14 } as ViewStyle,
  avatar: {
    width: 62, height: 62, borderRadius: 31, backgroundColor: t.accent,
    alignItems: 'center', justifyContent: 'center',
  } as ViewStyle,
  avatarText: { color: t.onAccent, fontSize: 25, fontWeight: '700' } as TextStyle,
  name: { color: t.text, fontSize: 22, fontWeight: '700' } as TextStyle,
  handle: { color: t.muted, fontSize: 14, marginTop: 2 } as TextStyle,

  card: { backgroundColor: t.surface, borderWidth: 1, borderColor: t.line, borderRadius: 13, padding: 15, gap: 6 } as ViewStyle,
  cardTitle: { fontFamily: 'monospace', fontSize: 10, letterSpacing: 1.5, textTransform: 'uppercase', color: t.muted } as TextStyle,
  cardBody: { color: t.body, fontSize: 14, lineHeight: 20 } as TextStyle,

  email: { color: t.muted, fontSize: 12, textAlign: 'center' } as TextStyle,
  signOut: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    borderRadius: 11, paddingVertical: 14, borderWidth: 1, borderColor: t.line,
  } as ViewStyle,
  signOutLabel: { color: t.accent, fontSize: 14, fontWeight: '700' } as TextStyle,
});
