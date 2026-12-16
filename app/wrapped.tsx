/**
 * The archive: every year you have climbed, and every month inside it.
 *
 * Only periods with climbs appear. An empty month is not a month you can
 * replay, and listing one would promise a story that is not there.
 */
import { useMemo } from 'react';
import { useRouter } from 'expo-router';
import {
  View, Text, Pressable, ScrollView, StyleSheet,
  type ViewStyle, type TextStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import { useTheme } from '../src/theme-context.tsx';
import { useClimbs } from '../src/use-climbs.ts';
import { useVenues } from '../src/use-venues.ts';
import { archive } from '../src/wrapped.ts';

export default function WrappedArchive() {
  const { theme } = useTheme();
  const { rows } = useClimbs();
  const { venues } = useVenues();
  const router = useRouter();
  const s = StyleSheet.create(styles(theme));

  const names = useMemo(() => new Map(venues.map(v => [v.id, v.name])), [venues]);
  const years = useMemo(() => archive(rows ?? [], names), [rows, names]);

  const open = (key: string) =>
    router.push({ pathname: '/wrapped/[period]', params: { period: key } });

  return (
    <SafeAreaView style={s.root} edges={['top', 'bottom']}>
      <View style={s.bar}>
        <Pressable onPress={() => router.back()} hitSlop={10} accessibilityRole="button" accessibilityLabel="Back">
          <Ionicons name="chevron-back" size={22} color={theme.text} />
        </Pressable>
        <Text style={s.barTitle}>Wrapped</Text>
        <View style={{ width: 22 }} />
      </View>

      <ScrollView contentContainerStyle={{ padding: 16, gap: 22, paddingBottom: 32 }}>
        {years.map(({ year, months }) => (
          <View key={year.key} style={{ gap: 10 }}>
            <Pressable
              onPress={() => open(year.key)}
              style={s.yearCard}
              accessibilityRole="button"
              accessibilityLabel={`${year.label} wrapped, ${year.sends} sends`}
            >
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={s.yearTitle}>{year.key}</Text>
                <Text style={s.yearMeta}>
                  {year.sends} send{year.sends === 1 ? '' : 's'} · {year.sessions} session
                  {year.sessions === 1 ? '' : 's'}
                  {year.hardBoulder || year.hardRoute
                    ? ` · up to ${year.hardBoulder ?? year.hardRoute}`
                    : ''}
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={theme.onAccent} />
            </Pressable>

            <View style={s.monthWrap}>
              {months.map(m => (
                <Pressable
                  key={m.key}
                  onPress={() => open(m.key)}
                  style={s.monthChip}
                  accessibilityRole="button"
                  accessibilityLabel={`${m.label} wrapped, ${m.sends} sends`}
                >
                  <Text style={s.monthShort}>{m.short}</Text>
                  <Text style={s.monthSends}>{m.sends}</Text>
                </Pressable>
              ))}
            </View>
          </View>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = (t: ReturnType<typeof useTheme>['theme']) => ({
  root: { flex: 1, backgroundColor: t.bg } as ViewStyle,
  bar: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 16, paddingVertical: 12,
  } as ViewStyle,
  barTitle: { color: t.text, fontSize: 16, fontWeight: '700' } as TextStyle,

  yearCard: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    backgroundColor: t.accent, borderRadius: 16, padding: 16,
  } as ViewStyle,
  yearTitle: { color: t.onAccent, fontSize: 26, fontWeight: '800', letterSpacing: -0.5 } as TextStyle,
  yearMeta: { color: t.onAccent, fontSize: 12, opacity: 0.85, marginTop: 2 } as TextStyle,

  monthWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 } as ViewStyle,
  monthChip: {
    borderWidth: 1, borderColor: t.line, borderRadius: 12,
    paddingVertical: 9, paddingHorizontal: 12, alignItems: 'center', minWidth: 62,
  } as ViewStyle,
  monthShort: { color: t.muted, fontSize: 10, fontWeight: '700', letterSpacing: 1.1 } as TextStyle,
  monthSends: { color: t.text, fontSize: 16, fontWeight: '800' } as TextStyle,
});
