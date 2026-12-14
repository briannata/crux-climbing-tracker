/**
 * Pick a username.
 *
 * Shown once, between creating an account and using the app: every table
 * keys off profiles.user_id, so a climber with no profile row cannot own
 * anything yet. Uniqueness is the database's unique index — this screen only
 * catches the shape early and translates the conflict into plain words.
 */
import React, { useState } from 'react';
import {
  View, Text, TextInput, Pressable, StyleSheet, ActivityIndicator,
  KeyboardAvoidingView, Platform, type ViewStyle, type TextStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useTheme } from '../src/theme-context.tsx';
import { useAuth, describeUsernameProblem, authMessage } from '../src/auth-context.tsx';

export default function ClaimUsernameScreen() {
  const { theme } = useTheme();
  const { claimUsername, signOut } = useAuth();

  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const s = StyleSheet.create(styles(theme));

  // Only nag once they have typed enough to mean it.
  const problem = value.length >= 3 ? describeUsernameProblem(value) : null;
  const canSubmit = !problem && value.trim().length >= 3 && !busy;

  const submit = async () => {
    if (!canSubmit) return;
    setError(null);
    setBusy(true);
    try {
      await claimUsername(value);
    } catch (err) {
      setError(authMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={s.screen}>
      <KeyboardAvoidingView
        style={s.body}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={{ gap: 6 }}>
          <Text style={s.title}>Pick a username</Text>
          <Text style={s.subtitle}>
            This is how other climbers find you. Lower case letters, numbers and
            underscores.
          </Text>
        </View>

        <View style={{ gap: 5 }}>
          <Text style={s.fieldLabel}>Username</Text>
          <View style={s.inputRow}>
            <Text style={s.at}>@</Text>
            <TextInput
              value={value}
              // Normalise as they type so the preview matches what is stored.
              onChangeText={t => setValue(t.toLowerCase().replace(/\s+/g, '_'))}
              placeholder="crimp_goblin"
              placeholderTextColor={theme.muted}
              autoCapitalize="none"
              autoCorrect={false}
              maxLength={30}
              style={s.input}
              accessibilityLabel="Username"
              onSubmitEditing={submit}
              returnKeyType="done"
            />
          </View>
          <Text style={[s.hint, problem ? { color: theme.accent } : null]}>
            {problem ?? `${value.length}/30`}
          </Text>
        </View>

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
            : <Text style={s.primaryLabel}>Continue</Text>}
        </Pressable>

        <Pressable
          onPress={() => void signOut()}
          accessibilityRole="button"
          style={{ alignItems: 'center', paddingVertical: 10 }}
        >
          <Text style={s.switchLabel}>Sign out</Text>
        </Pressable>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = (t: ReturnType<typeof useTheme>['theme']) => ({
  screen: { flex: 1, backgroundColor: t.bg } as ViewStyle,
  body: { flex: 1, justifyContent: 'center', paddingHorizontal: 22, gap: 20 } as ViewStyle,
  title: { color: t.text, fontSize: 28, fontWeight: '700', letterSpacing: -0.6 } as TextStyle,
  subtitle: { color: t.muted, fontSize: 15, lineHeight: 21 } as TextStyle,
  fieldLabel: { fontFamily: 'monospace', fontSize: 10, letterSpacing: 1.4, textTransform: 'uppercase', color: t.muted } as TextStyle,
  inputRow: {
    flexDirection: 'row', alignItems: 'center', backgroundColor: t.surface,
    borderWidth: 1, borderColor: t.line, borderRadius: 11, paddingHorizontal: 14,
  } as ViewStyle,
  at: { color: t.muted, fontSize: 16, marginRight: 2 } as TextStyle,
  input: { flex: 1, paddingVertical: 13, fontSize: 16, color: t.text } as TextStyle,
  hint: { color: t.muted, fontSize: 12 } as TextStyle,
  error: { backgroundColor: t.surface, borderWidth: 1, borderColor: t.accent, borderRadius: 10, padding: 12 } as ViewStyle,
  errorText: { color: t.text, fontSize: 13, lineHeight: 18 } as TextStyle,
  primary: { borderRadius: 11, paddingVertical: 15, backgroundColor: t.accent, alignItems: 'center' } as ViewStyle,
  primaryLabel: { color: t.onAccent, fontSize: 15, fontWeight: '700' } as TextStyle,
  switchLabel: { color: t.body, fontSize: 13, fontWeight: '600' } as TextStyle,
});
