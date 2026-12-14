/**
 * Sign in / create account.
 *
 * One screen for both, because the only difference is a name field and which
 * call it makes, and two near-identical screens would drift apart.
 */
import React, { useState } from 'react';
import {
  View, Text, TextInput, Pressable, StyleSheet, ActivityIndicator,
  KeyboardAvoidingView, Platform, ScrollView, type ViewStyle, type TextStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useTheme } from '../src/theme-context.tsx';
import { useAuth, authMessage } from '../src/auth-context.tsx';

export default function SignInScreen() {
  const { theme } = useTheme();
  const { signIn, signUp } = useAuth();

  const [mode, setMode] = useState<'in' | 'up'>('in');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const s = StyleSheet.create(styles(theme));
  const creating = mode === 'up';

  const submit = async () => {
    if (busy) return;
    setError(null);
    setBusy(true);
    try {
      if (creating) await signUp(email, password, name || email.split('@')[0]);
      else await signIn(email, password);
      // On success the provider flips status and the router moves us on.
    } catch (err) {
      setError(authMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const canSubmit = email.trim().length > 3 && password.length >= 8 && !busy;

  return (
    <SafeAreaView style={s.screen}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView contentContainerStyle={s.body} keyboardShouldPersistTaps="handled">
          <View style={{ gap: 6 }}>
            <Text style={s.title}>Crux</Text>
            <Text style={s.subtitle}>
              {creating ? 'Make an account to keep your climbs.' : 'Welcome back.'}
            </Text>
          </View>

          <View style={{ gap: 10 }}>
            {creating && (
              <Field
                theme={theme}
                label="Name"
                value={name}
                onChangeText={setName}
                placeholder="What should we call you?"
                autoCapitalize="words"
                textContentType="name"
              />
            )}
            <Field
              theme={theme}
              label="Email"
              value={email}
              onChangeText={setEmail}
              placeholder="you@example.com"
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="email-address"
              textContentType="emailAddress"
            />
            <Field
              theme={theme}
              label="Password"
              value={password}
              onChangeText={setPassword}
              placeholder={creating ? 'At least 8 characters' : ''}
              secureTextEntry
              autoCapitalize="none"
              textContentType={creating ? 'newPassword' : 'password'}
            />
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
              : <Text style={s.primaryLabel}>{creating ? 'Create account' : 'Sign in'}</Text>}
          </Pressable>

          <Pressable
            onPress={() => { setMode(creating ? 'in' : 'up'); setError(null); }}
            accessibilityRole="button"
            style={{ alignItems: 'center', paddingVertical: 10 }}
          >
            <Text style={s.switchLabel}>
              {creating ? 'Already have an account? Sign in' : 'New here? Create an account'}
            </Text>
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function Field({
  theme, label, ...props
}: { theme: ReturnType<typeof useTheme>['theme']; label: string } &
   React.ComponentProps<typeof TextInput>) {
  const s = StyleSheet.create(styles(theme));
  return (
    <View style={{ gap: 5 }}>
      <Text style={s.fieldLabel}>{label}</Text>
      <TextInput
        {...props}
        style={s.input}
        placeholderTextColor={theme.muted}
        accessibilityLabel={label}
      />
    </View>
  );
}

const styles = (t: ReturnType<typeof useTheme>['theme']) => ({
  screen: { flex: 1, backgroundColor: t.bg } as ViewStyle,
  body: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: 22, paddingVertical: 32, gap: 22 } as ViewStyle,
  title: { color: t.text, fontSize: 34, fontWeight: '700', letterSpacing: -0.8 } as TextStyle,
  subtitle: { color: t.muted, fontSize: 15, lineHeight: 21 } as TextStyle,
  fieldLabel: { fontFamily: 'monospace', fontSize: 10, letterSpacing: 1.4, textTransform: 'uppercase', color: t.muted } as TextStyle,
  input: {
    backgroundColor: t.surface, borderWidth: 1, borderColor: t.line, borderRadius: 11,
    paddingHorizontal: 14, paddingVertical: 13, fontSize: 16, color: t.text,
  } as TextStyle,
  error: { backgroundColor: t.surface, borderWidth: 1, borderColor: t.accent, borderRadius: 10, padding: 12 } as ViewStyle,
  errorText: { color: t.text, fontSize: 13, lineHeight: 18 } as TextStyle,
  primary: { borderRadius: 11, paddingVertical: 15, backgroundColor: t.accent, alignItems: 'center' } as ViewStyle,
  primaryLabel: { color: t.onAccent, fontSize: 15, fontWeight: '700' } as TextStyle,
  switchLabel: { color: t.body, fontSize: 13, fontWeight: '600' } as TextStyle,
});
