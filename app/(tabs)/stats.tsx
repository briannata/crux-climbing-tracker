/**
 * Stats.
 *
 * What the logbook has to say back. Everything on this screen is computed
 * by src/stats.ts from one snapshot of your climbs, so the pyramid, the
 * counters and the chart can never disagree with each other.
 *
 * The honest-numbers rule throughout: only a send counts towards a grade.
 * An attempt on V10 is not a V10, and a pyramid that implies otherwise is
 * a worse than useless thing to train off.
 */
import React, { useMemo, useState } from 'react';
import {
  View, Text, Pressable, ScrollView, StyleSheet, ActivityIndicator,
  RefreshControl, type ViewStyle, type TextStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { useTheme } from '@/src/theme-context';
import { useClimbs } from '@/src/use-climbs';
import {
  summarise, pyramid, byMonth, withinLens, withinRange, countSessions,
  type Lens, type Range,
} from '@/src/stats';

const MONO = 'monospace';

const LENSES: [Lens, string][] = [['all', 'All'], ['boulder', 'Boulder'], ['rope', 'Rope']];
const RANGES: [Range, string][] = [['month', 'Month'], ['year', 'Year'], ['all', 'All time']];

export default function StatsScreen() {
  const router = useRouter();
  const { theme, ramp } = useTheme();
  const { rows, sessions, error, refreshing, capped, reload } = useClimbs();
  const [lens, setLens] = useState<Lens>('all');
  const [range, setRange] = useState<Range>('month');

  const s = StyleSheet.create(styles(theme));

  const view = useMemo(
    () => (rows ? withinRange(withinLens(rows, lens), range) : []),
    [rows, lens, range],
  );
  const total = useMemo(() => summarise(view), [view]);
  const sessionCount = useMemo(
    () => countSessions(sessions, range, lens),
    [sessions, range, lens],
  );
  const bars = useMemo(() => pyramid(view), [view]);
  const months = useMemo(
    () => (rows ? byMonth(withinLens(rows, lens), 12) : []),
    [rows, lens],
  );

  // One colour per bar, reversed because the ramp runs light to dark and
  // bars run hardest first: colour intensity should climb with difficulty,
  // not fade out at the grade you are proudest of.
  const colours = ramp(Math.max(bars.length, 1)).slice().reverse();
  const peak = Math.max(1, ...bars.map(b => b.sends + b.attempts));
  const monthPeak = Math.max(1, ...months.map(m => m.climbs));

  const segmented = <T extends string>(
    options: [T, string][], value: T, onChange: (v: T) => void,
  ) => (
    <View style={s.segmented}>
      {options.map(([key, label]) => {
        const on = value === key;
        return (
          <Pressable
            key={key}
            onPress={() => onChange(key)}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            style={[s.segment, on && { backgroundColor: theme.accent }]}
          >
            <Text style={[s.segmentLabel, { color: on ? theme.onAccent : theme.body }]}>{label}</Text>
          </Pressable>
        );
      })}
    </View>
  );

  if (rows === null) {
    return (
      <SafeAreaView style={[s.screen, { justifyContent: 'center' }]} edges={['top']}>
        <ActivityIndicator color={theme.accent} />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={s.screen} edges={['top']}>
      <ScrollView
        contentContainerStyle={{ gap: 16, paddingBottom: 28 }}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={reload} tintColor={theme.accent} />
        }
      >
        <View style={s.header}>
          <Text style={s.title}>Stats</Text>
          <Pressable onPress={() => router.push('/history')} accessibilityRole="button" hitSlop={8} style={s.historyLink}>
            <Text style={s.historyLabel}>History</Text>
            <Ionicons name="chevron-forward" size={14} color={theme.accent} />
          </Pressable>
        </View>

        {segmented(LENSES, lens, setLens)}
        {segmented(RANGES, range, setRange)}

        {error && (
          <View style={s.error} accessibilityLiveRegion="polite">
            <Text style={s.errorText}>{error}</Text>
          </View>
        )}

        <View style={s.grid}>
          <Stat theme={theme} label="Climbs" value={String(total.climbs)} />
          <Stat theme={theme} label="Sends" value={String(total.sends)} />
          <Stat theme={theme} label="Hardest" value={total.hardestLabel} accent />
          <Stat theme={theme} label="Sessions" value={String(sessionCount)} />
          <Stat theme={theme} label="Attempts" value={String(total.attempts)} />
          <Stat theme={theme} label="Projects" value={String(total.projects)} />
        </View>

        {bars.length > 0 && (
          <>
            <View>
              <Text style={s.sectionLabel}>Pyramid</Text>
              <View style={{ gap: 6 }}>
                {bars.map((b, i) => {
                  const width = ((b.sends + b.attempts) / peak) * 100;
                  const sendShare = b.sends / (b.sends + b.attempts);
                  return (
                    <View key={b.grade} style={s.barRow}>
                      <Text style={s.barGrade}>{b.grade}</Text>
                      <View style={s.barTrack}>
                        <View style={[s.barFill, { width: `${width}%` }]}>
                          {/* Sends solid, attempts the faded remainder, so a
                              grade you are working reads differently from one
                              you own. */}
                          <View style={{ flex: sendShare, backgroundColor: colours[i] }} />
                          <View style={{ flex: 1 - sendShare, backgroundColor: colours[i], opacity: 0.32 }} />
                        </View>
                      </View>
                      <Text style={s.barCount}>
                        {b.sends}{b.attempts > 0 ? ` / ${b.sends + b.attempts}` : ''}
                      </Text>
                    </View>
                  );
                })}
              </View>
              {bars.some(b => b.attempts > 0) && (
                <Text style={s.legend}>sends / total — the faded part is attempts</Text>
              )}
            </View>
          </>
        )}

        <View>
          <View style={s.monthsHead}>
            <Text style={s.sectionLabel}>Last 12 months</Text>
            <Pressable
              onPress={() => router.push('/wrapped')}
              accessibilityRole="button"
              accessibilityLabel="All wrapped"
            >
              <Text style={s.allWrapped}>All wrapped</Text>
            </Pressable>
          </View>
          <View style={s.chart}>
            {months.map(m => (
              <Pressable
                key={m.month}
                onPress={() => m.climbs > 0 && router.push({ pathname: '/wrapped/[period]', params: { period: m.month } })}
                disabled={m.climbs === 0}
                accessibilityRole="button"
                accessibilityLabel={`${m.label} wrapped`}
                style={s.chartCol}
              >
                <Text style={s.chartValue}>{m.climbs || ''}</Text>
                <View
                  style={[
                    s.chartBar,
                    {
                      height: Math.max(2, (m.climbs / monthPeak) * 86),
                      backgroundColor: m.climbs > 0 ? theme.accent : theme.line,
                    },
                  ]}
                />
                <Text style={s.chartLabel}>{m.label}</Text>
              </Pressable>
            ))}
          </View>
        </View>

        {capped && (
          <Text style={s.note}>
            Showing your most recent 2,000 climbs. Older ones are not counted here yet.
          </Text>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function Stat({
  theme, label, value, accent,
}: {
  theme: ReturnType<typeof useTheme>['theme'];
  label: string;
  value: string;
  accent?: boolean;
}) {
  const s = StyleSheet.create(styles(theme));
  return (
    <View style={s.stat}>
      <Text style={[s.statValue, accent && { color: theme.accent }]} numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Text>
      <Text style={s.statLabel}>{label}</Text>
    </View>
  );
}

const styles = (t: ReturnType<typeof useTheme>['theme']) => ({
  screen: { flex: 1, backgroundColor: t.bg, paddingHorizontal: 18 } as ViewStyle,
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: 10 } as ViewStyle,
  title: { color: t.text, fontSize: 26, fontWeight: '700', letterSpacing: -0.5 } as TextStyle,
  historyLink: { flexDirection: 'row', alignItems: 'center', gap: 2 } as ViewStyle,
  historyLabel: { color: t.accent, fontSize: 13, fontWeight: '700' } as TextStyle,

  segmented: { flexDirection: 'row', backgroundColor: t.surface, borderWidth: 1, borderColor: t.line, borderRadius: 10, padding: 3, gap: 3 } as ViewStyle,
  segment: { flex: 1, paddingVertical: 7, borderRadius: 7, alignItems: 'center' } as ViewStyle,
  segmentLabel: { fontSize: 12, fontWeight: '600' } as TextStyle,

  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 } as ViewStyle,
  stat: {
    // Three to a row at any sensible width, without hard-coding a number.
    flexBasis: '31%', flexGrow: 1,
    backgroundColor: t.surface, borderWidth: 1, borderColor: t.line,
    borderRadius: 11, paddingVertical: 12, paddingHorizontal: 10, gap: 3,
  } as ViewStyle,
  statValue: { fontFamily: MONO, color: t.text, fontSize: 20, fontWeight: '700' } as TextStyle,
  statLabel: { fontFamily: MONO, fontSize: 9, letterSpacing: 1.1, textTransform: 'uppercase', color: t.muted } as TextStyle,

  monthsHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' } as ViewStyle,
  allWrapped: { color: t.accent, fontSize: 12, fontWeight: '700' } as TextStyle,
  sectionLabel: { fontFamily: MONO, fontSize: 10, letterSpacing: 1.6, textTransform: 'uppercase', color: t.muted, marginBottom: 8 } as TextStyle,

  barRow: { flexDirection: 'row', alignItems: 'center', gap: 9 } as ViewStyle,
  barGrade: { fontFamily: MONO, fontSize: 12, fontWeight: '700', color: t.body, width: 42 } as TextStyle,
  barTrack: { flex: 1, height: 20, backgroundColor: t.surface, borderRadius: 5, overflow: 'hidden' } as ViewStyle,
  barFill: { flexDirection: 'row', height: '100%', borderRadius: 5, overflow: 'hidden' } as ViewStyle,
  barCount: { fontFamily: MONO, fontSize: 11, color: t.muted, width: 52, textAlign: 'right' } as TextStyle,
  legend: { fontSize: 10, color: t.muted, marginTop: 7 } as TextStyle,

  chart: { flexDirection: 'row', alignItems: 'flex-end', gap: 4, height: 124 } as ViewStyle,
  chartCol: { flex: 1, alignItems: 'center', gap: 3 } as ViewStyle,
  chartValue: { fontFamily: MONO, fontSize: 9, color: t.muted } as TextStyle,
  chartBar: { width: '72%', borderRadius: 3 } as ViewStyle,
  chartLabel: { fontFamily: MONO, fontSize: 9, color: t.muted } as TextStyle,

  error: { backgroundColor: t.surface, borderWidth: 1, borderColor: t.accent, borderRadius: 10, padding: 12 } as ViewStyle,
  errorText: { color: t.text, fontSize: 13 } as TextStyle,
  note: { color: t.muted, fontSize: 11, lineHeight: 16 } as TextStyle,
});
