/**
 * Change your username.
 *
 * Separate from the rest of the profile on purpose. A handle is an address
 * other people use, so changing it is not the same kind of edit as fixing
 * your bio, and it should not sit in a list of text fields where it can be
 * changed by accident.
 *
 * The old handle is released rather than kept: Crux does not reserve it,
 * so somebody else may take it and inherit anything pointing at it. That
 * is stated on the screen rather than buried here.
 */
import React, { useEffect, useState } from 'react';
import {
  View, Text, TextInput, Pressable, StyleSheet, ActivityIndicator,
  KeyboardAvoidingView, Platform, type ViewStyle, type TextStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';

import { useTheme } from '../src/theme-context.tsx';
import { useAuth, describeUsernameProblem, authMessage } from '../src/auth-context.tsx';

const MONO = 'monospace';

type Availability = 'idle' | 'checking' | 'free' | 'taken' | 'unknown';

export default function ChangeUsernameScreen() {
  const router = useRouter();
  const { theme } = useTheme();
  const { profile, changeUsername, usernameTaken } = useAuth();

  const current = profile?.username ?? '';
  const [value, setValue] = useState(current);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [availability, setAvailability] = useState<Availability>('idle');

  const s = StyleSheet.create(styles(theme));

  const trimmed = value.trim().toLowerCase();
  const unchanged = trimmed === current.toLowerCase();
  const problem = trimmed.length >= 3 ? describeUsernameProblem(trimmed) : null;

  /**
   * Ask the database whether it is free, a beat after typing stops. The
   * answer is advice: the unique index decides, and someone else can take
   * it between this check and the save.
   */
  useEffect(() => {
    if (problem || trimmed.length < 3 || unchanged) {
      setAvailability('idle');
      return;
    }
    let live = true;
    setAvailability('checking');
    const id = setTimeout(async () => {
      try {
        const taken = await usernameTaken(trimmed);
        if (live) setAvailability(taken ? 'taken' : 'free');
      } catch {
        // Not worth an error banner: the save will say for certain.
        if (live) setAvailability('unknown');
      }
    }, 400);
    return () => { live = false; clearTimeout(id); };
  }, [trimmed, problem, unchanged, usernameTaken]);

  const canSubmit = !problem && trimmed.length >= 3 && !unchanged && availability !== 'taken' && !busy;

  const submit = async () => {
    if (!canSubmit) return;
    setError(null);
    setBusy(true);
    try {
      await changeUsername(trimmed);
      router.back();
    } catch (err) {
      setError(authMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const note = (): { text: string; warn: boolean } => {
    if (problem) return { text: problem, warn: true };
    if (unchanged) return { text: 'This is your username now.', warn: false };
    if (availability === 'checking') return { text: 'Checking…', warn: false };
    if (availability === 'taken') return { text: `"${trimmed}" is taken.`, warn: true };
    if (availability === 'free') return { text: `"${trimmed}" is free.`, warn: false };
    return { text: `${value.length}/30`, warn: false };
  };
  const hint = note();

  return (
    <SafeAreaView style={s.screen}>
      <View style={s.bar}>
        <Pressable onPress={() => router.back()} accessibilityRole="button" hitSlop={10}>
          <Text style={s.cancel}>Cancel</Text>
        </Pressable>
        <Text style={s.barTitle}>Change username</Text>
        <View style={{ width: 44 }} />
      </View>

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={{ gap: 16 }}>
          <View style={s.inputRow}>
            <Text style={s.at}>@</Text>
            <TextInput
              value={value}
              onChangeText={t => { setValue(t.toLowerCase().replace(/\s+/g, '_')); setError(null); }}
              placeholder="crimp_goblin"
              placeholderTextColor={theme.muted}
              autoCapitalize="none"
              autoCorrect={false}
              maxLength={30}
              style={s.input}
              accessibilityLabel="New username"
              onSubmitEditing={submit}
              returnKeyType="done"
            />
          </View>
          <Text style={[s.hint, hint.warn && { color: theme.accent }]} accessibilityLiveRegion="polite">
            {hint.text}
          </Text>

          <Text style={s.warning}>
            Your old username goes back into the pool. Anyone can take it, and
            links to it will then lead to them instead of you.
          </Text>

          {error && (
            <View style={s.error} accessibilityLiveRegion="polite">
              <Text style={s.errorText}>{error}</Text>
            </View>
          )}

          <Pressable
            onPress={submit}
            disabled={!canSubmit}
            accessibilityRole="button"
            style={[s.primary, !canSubmit && { opacity: 0.45 }]}
          >
            {busy
              ? <ActivityIndicator color={theme.onAccent} />
              : <Text style={s.primaryLabel}>Change it</Text>}
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = (t: ReturnType<typeof useTheme>['theme']) => ({
  screen: { flex: 1, backgroundColor: t.bg, paddingHorizontal: 18 } as ViewStyle,
  bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 14 } as ViewStyle,
  barTitle: { color: t.text, fontSize: 15, fontWeight: '600' } as TextStyle,
  cancel: { color: t.muted, fontSize: 13, width: 44 } as TextStyle,

  inputRow: {
    flexDirection: 'row', alignItems: 'center', backgroundColor: t.surface,
    borderWidth: 1, borderColor: t.line, borderRadius: 11, paddingHorizontal: 14,
  } as ViewStyle,
  at: { color: t.muted, fontSize: 16, marginRight: 2 } as TextStyle,
  input: { flex: 1, minWidth: 0, paddingVertical: 13, fontSize: 16, color: t.text } as TextStyle,
  hint: { fontFamily: MONO, color: t.muted, fontSize: 12, marginTop: -8 } as TextStyle,
  warning: { color: t.body, fontSize: 13, lineHeight: 19 } as TextStyle,

  error: { backgroundColor: t.surface, borderWidth: 1, borderColor: t.accent, borderRadius: 10, padding: 12 } as ViewStyle,
  errorText: { color: t.text, fontSize: 13, lineHeight: 18 } as TextStyle,
  primary: { borderRadius: 11, paddingVertical: 15, backgroundColor: t.accent, alignItems: 'center' } as ViewStyle,
  primaryLabel: { color: t.onAccent, fontSize: 15, fontWeight: '700' } as TextStyle,
});
