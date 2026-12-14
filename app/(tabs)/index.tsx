/**
 * Home.
 *
 * Two things you actually came to do, large and unmissable: start a session,
 * or log one climb. Everything else on this screen is secondary to those.
 */
import React, { useEffect, useRef, useState } from 'react';
import {
  View, Text, Pressable, StyleSheet, Animated, Easing, AccessibilityInfo,
  type ViewStyle, type TextStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { useTheme } from '@/src/theme-context';
import { useAuth } from '@/src/auth-context';
import { useSession, totalClimbs, formatElapsed } from '@/src/use-session';

export default function HomeScreen() {
  const router = useRouter();
  const { theme } = useTheme();
  const { profile } = useAuth();
  const { session, start } = useSession();
  const [now, setNow] = useState(Date.now());

  const s = StyleSheet.create(styles(theme));

  const running = session?.startedAt != null;
  const pending = session ? totalClimbs(session) : 0;

  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [running]);

  const beginSession = () => {
    if (!running) start();
    router.push('/session');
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

      <ClimbingAnimation theme={theme} />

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
    </SafeAreaView>
  );
}

/**
 * Placeholder: a climber working up a wall of holds, on a loop.
 *
 * Deliberately simple shapes rather than a canned animation file, so it
 * costs nothing and takes the climber's own palette. Honours the system's
 * reduce-motion setting - a looping animation someone cannot turn off is a
 * problem for anyone prone to motion sickness or distraction.
 */
function ClimbingAnimation({ theme }: { theme: ReturnType<typeof useTheme>['theme'] }) {
  const progress = useRef(new Animated.Value(0)).current;
  const [reduceMotion, setReduceMotion] = useState(false);
  const s = StyleSheet.create(styles(theme));

  useEffect(() => {
    let alive = true;
    AccessibilityInfo.isReduceMotionEnabled().then(v => { if (alive) setReduceMotion(v); });
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduceMotion);
    return () => { alive = false; sub?.remove?.(); };
  }, []);

  useEffect(() => {
    if (reduceMotion) { progress.setValue(0.5); return; }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(progress, {
          toValue: 1, duration: 3200, easing: Easing.inOut(Easing.ease), useNativeDriver: true,
        }),
        Animated.timing(progress, {
          toValue: 0, duration: 0, useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [progress, reduceMotion]);

  const HOLDS = [
    { left: 0.18, bottom: 0.08 }, { left: 0.62, bottom: 0.2 },
    { left: 0.3, bottom: 0.34 }, { left: 0.72, bottom: 0.5 },
    { left: 0.26, bottom: 0.62 }, { left: 0.58, bottom: 0.78 },
  ];

  const translateY = progress.interpolate({ inputRange: [0, 1], outputRange: [0, -118] });
  const translateX = progress.interpolate({
    inputRange: [0, 0.25, 0.5, 0.75, 1],
    outputRange: [0, 26, -8, 22, 4],
  });
  const opacity = progress.interpolate({
    inputRange: [0, 0.1, 0.9, 1],
    outputRange: [0, 1, 1, 0],
  });

  return (
    <View style={s.wall} accessibilityLabel="Decorative climbing animation" accessible={false}>
      {HOLDS.map((h, i) => (
        <View
          key={i}
          style={[
            s.hold,
            { left: `${h.left * 100}%`, bottom: `${h.bottom * 100}%`, opacity: 0.35 + (i % 3) * 0.2 },
          ]}
        />
      ))}
      <Animated.View style={[s.climber, { opacity, transform: [{ translateX }, { translateY }] }]}>
        <View style={s.climberBody} />
      </Animated.View>
      <Text style={s.wallNote}>placeholder</Text>
    </View>
  );
}

const styles = (t: ReturnType<typeof useTheme>['theme']) => ({
  screen: { flex: 1, backgroundColor: t.bg, paddingHorizontal: 20, paddingBottom: 16, gap: 16 } as ViewStyle,
  header: { paddingTop: 10, gap: 4 } as ViewStyle,
  hello: { color: t.text, fontSize: 28, fontWeight: '700', letterSpacing: -0.6 } as TextStyle,
  caption: { fontFamily: 'monospace', fontSize: 10, letterSpacing: 1.3, textTransform: 'uppercase', color: t.muted } as TextStyle,

  wall: {
    flex: 1, minHeight: 190, borderRadius: 16, backgroundColor: t.surface,
    borderWidth: 1, borderColor: t.line, overflow: 'hidden', justifyContent: 'flex-end',
  } as ViewStyle,
  hold: { position: 'absolute', width: 13, height: 13, borderRadius: 7, backgroundColor: t.accent } as ViewStyle,
  climber: { position: 'absolute', left: '36%', bottom: 26 } as ViewStyle,
  climberBody: { width: 17, height: 17, borderRadius: 9, backgroundColor: t.accent } as ViewStyle,
  wallNote: {
    position: 'absolute', right: 10, bottom: 8, fontFamily: 'monospace',
    fontSize: 9, letterSpacing: 1, textTransform: 'uppercase', color: t.muted, opacity: 0.7,
  } as TextStyle,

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
