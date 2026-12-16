/**
 * Home.
 *
 * Two things you actually came to do, large and unmissable: start a session,
 * or log one climb. Everything else on this screen is secondary to those.
 */
import React, { useEffect, useState } from 'react';
import {
  View, Text, Pressable, StyleSheet,
  type ViewStyle, type TextStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { useTheme } from '@/src/theme-context';
import { useAuth } from '@/src/auth-context';
import { useSession, totalClimbs, formatElapsed } from '@/src/use-session';
import { MountainScene } from '@/src/mountain-scene';
import { VenuePicker } from '@/src/venue-picker';
import { useWrappedPrompt } from '@/src/use-wrapped-prompt';
import { periodLabel } from '@/src/wrapped';

export default function HomeScreen() {
  const router = useRouter();
  const { theme, palette, scheme } = useTheme();
  const wrapped = useWrappedPrompt();
  const { profile } = useAuth();
  const { session, start } = useSession();
  const [now, setNow] = useState(Date.now());
  const [pickingVenue, setPickingVenue] = useState(false);

  const s = StyleSheet.create(styles(theme));

  const running = session?.startedAt != null;
  const pending = session ? totalClimbs(session) : 0;

  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [running]);

  /**
   * Going back to a running session is immediate. Starting a new one asks
   * where first — optional, and "No gym" is the top of that list, but the
   * gym is far easier to say now than to remember afterwards.
   */
  const beginSession = () => {
    if (running) router.push('/session');
    else setPickingVenue(true);
  };

  return (
    <SafeAreaView style={s.screen} edges={['top']}>
      <View style={s.header}>
        <Text style={s.hello}>
          {profile?.display_name || (profile ? `@${profile.username}` : 'Crux')}
        </Text>
        <Text style={s.caption}>
          {running
            ? `Session running — ${formatElapsed(now - (session?.startedAt ?? now))}`
            : 'Ready when you are'}
        </Text>
      </View>

      <MountainScene palette={palette} scheme={scheme} style={s.scene} />

      {wrapped.offer && (
        <View style={s.wrapped}>
          <Pressable
            style={s.wrappedBody}
            onPress={() => {
              // Dismissed on open as well as on ×: having seen it is
              // what "seen" means, and coming back to a card offering
              // what you just read is the app forgetting.
              const key = wrapped.offer!.key;
              wrapped.dismiss();
              router.push({ pathname: '/wrapped/[period]', params: { period: key } });
            }}
            accessibilityRole="button"
            accessibilityLabel={`Open your ${periodLabel(wrapped.offer)} wrapped`}
          >
            <Text style={s.wrappedKicker}>
              {wrapped.offer.kind === 'year' ? 'Your year' : 'Your month'} on the wall
            </Text>
            <Text style={s.wrappedTitle}>{periodLabel(wrapped.offer)}</Text>
          </Pressable>
          <Pressable
            onPress={wrapped.dismiss}
            hitSlop={10}
            style={s.wrappedClose}
            accessibilityRole="button"
            accessibilityLabel="Dismiss"
          >
            <Ionicons name="close" size={16} color={theme.onAccent} />
          </Pressable>
        </View>
      )}

      {pending > 0 && !running && (
        <Pressable onPress={() => router.push('/session')} style={s.pending} accessibilityRole="button">
          <Text style={s.pendingText}>
            {pending} climb{pending === 1 ? '' : 's'} logged but not saved yet
          </Text>
          <Ionicons name="chevron-forward" size={15} color={theme.accent} />
        </Pressable>
      )}

      <View style={s.actions}>
        <Pressable onPress={beginSession} accessibilityRole="button" style={s.primary}>
          <Ionicons name={running ? 'play' : 'timer-outline'} size={19} color={theme.onAccent} />
          <Text style={s.primaryLabel}>{running ? 'Back to session' : 'Start a session'}</Text>
        </Pressable>

        <Pressable
          onPress={() => router.push('/log-climb')}
          accessibilityRole="button"
          style={s.secondary}
        >
          <Ionicons name="add-circle-outline" size={19} color={theme.accent} />
          <Text style={s.secondaryLabel}>Log a climb</Text>
        </Pressable>
      </View>
    
      <VenuePicker
        visible={pickingVenue}
        selectedId={session?.venueId ?? null}
        onPick={venue => {
          start({ venueId: venue?.id ?? null, venueName: venue?.name ?? null });
          setPickingVenue(false);
          router.push('/session');
        }}
        onClose={() => setPickingVenue(false)}
      />
    </SafeAreaView>
  );
}

const styles = (t: ReturnType<typeof useTheme>['theme']) => ({
  screen: { flex: 1, backgroundColor: t.bg, paddingHorizontal: 20, paddingBottom: 16, gap: 16 } as ViewStyle,
  header: { paddingTop: 10, gap: 4 } as ViewStyle,
  hello: { color: t.text, fontSize: 28, fontWeight: '700', letterSpacing: -0.6 } as TextStyle,
  caption: { fontFamily: 'monospace', fontSize: 10, letterSpacing: 1.3, textTransform: 'uppercase', color: t.muted } as TextStyle,

  scene: {
    flex: 1, minHeight: 170, borderRadius: 16,
    borderWidth: 1, borderColor: t.line, overflow: 'hidden',
  } as ViewStyle,

  wrapped: {
    flexDirection: 'row', alignItems: 'center',
    backgroundColor: t.accent, borderRadius: 14,
    marginHorizontal: 16, marginBottom: 10, paddingRight: 6,
  } as ViewStyle,
  wrappedBody: { flex: 1, paddingVertical: 13, paddingLeft: 16, gap: 1 } as ViewStyle,
  wrappedKicker: {
    color: t.onAccent, fontSize: 10, fontWeight: '700',
    letterSpacing: 1.2, textTransform: 'uppercase', opacity: 0.8,
  } as TextStyle,
  wrappedTitle: { color: t.onAccent, fontSize: 17, fontWeight: '800' } as TextStyle,
  wrappedClose: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' } as ViewStyle,

  pending: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    backgroundColor: t.surface, borderWidth: 1, borderColor: t.accent,
    borderRadius: 11, paddingHorizontal: 14, paddingVertical: 12,
  } as ViewStyle,
  pendingText: { color: t.text, fontSize: 13, fontWeight: '600' } as TextStyle,

  actions: { gap: 10 } as ViewStyle,
  primary: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9,
    borderRadius: 13, paddingVertical: 17, backgroundColor: t.accent,
  } as ViewStyle,
  primaryLabel: { color: t.onAccent, fontSize: 15, fontWeight: '700' } as TextStyle,
  secondary: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9,
    borderRadius: 13, paddingVertical: 17, backgroundColor: t.surface,
    borderWidth: 1, borderColor: t.line,
  } as ViewStyle,
  secondaryLabel: { color: t.text, fontSize: 15, fontWeight: '700' } as TextStyle,
});
