import { Stack, useRouter, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import 'react-native-reanimated';

import { ThemeProvider, useTheme } from '@/src/theme-context';
import { AuthProvider, useAuth } from '@/src/auth-context';
import { useSettingsSync } from '@/src/use-settings';

export const unstable_settings = {
  anchor: '(tabs)',
};

/** Reachable without being signed in. */
const PUBLIC = new Set(['sign-in', 'u']);
/** Steps on the way in. Once a climber is set up these are dead ends, so
 *  being 'ready' on one has to send them onward - otherwise claiming a
 *  username leaves you stranded on the screen you just finished. */
const ONBOARDING = new Set(['sign-in', 'claim-username']);

function Gate() {
  const { status } = useAuth();
  useSettingsSync();
  const { theme } = useTheme();
  const segments = useSegments();
  const router = useRouter();

  const first = (segments[0] as string | undefined) ?? '';

  useEffect(() => {
    if (status === 'loading') return;
    if (status === 'signed-out' && !PUBLIC.has(first)) {
      router.replace('/sign-in');
    } else if (status === 'needs-username' && first !== 'claim-username') {
      router.replace('/claim-username');
    } else if (status === 'ready' && ONBOARDING.has(first)) {
      router.replace('/');
    }
  }, [status, first, router]);

  if (status === 'loading') {
    return (
      <View style={{ flex: 1, backgroundColor: theme.bg, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator color={theme.accent} />
      </View>
    );
  }

  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="(tabs)" />
      <Stack.Screen name="history" />
      <Stack.Screen name="settings" />
      <Stack.Screen name="u/[username]" />
      <Stack.Screen name="wrapped" />
      {/* Full-screen: the cards are the whole surface, so no header. */}
      <Stack.Screen name="wrapped/[period]" options={{ presentation: 'fullScreenModal' }} />
      <Stack.Screen name="session" />
      <Stack.Screen name="sign-in" />
      <Stack.Screen name="claim-username" />
      <Stack.Screen name="log-climb" options={{ presentation: 'modal' }} />
      <Stack.Screen name="edit-profile" options={{ presentation: 'modal' }} />
      <Stack.Screen name="change-username" options={{ presentation: 'modal' }} />
    </Stack>
  );
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <AuthProvider>
          <Gate />
          <StatusBar style="auto" />
        </AuthProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
