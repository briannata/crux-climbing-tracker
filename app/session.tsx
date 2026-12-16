/**
 * Live session — the fast logging screen.
 *
 * One tap on a grade's bar logs a climb at that grade. This is used mid-
 * session, often with chalky hands and a pump, so the tap targets are whole
 * rows rather than small buttons, and nothing here opens a dialog or asks for
 * confirmation. Undo is the safety net instead.
 */
import React, { useEffect, useMemo, useState } from 'react';
import {
  View, Text, Pressable, ScrollView, StyleSheet, ActivityIndicator,
  type ViewStyle, type TextStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';

import { useTheme } from '../src/theme-context.tsx';
import { useAuth } from '../src/auth-context.tsx';
import {
  useSession, totalClimbs, formatElapsed, tallyRows, newSession, type Mode,
} from '../src/use-session.ts';
import {
  visibleScale, hiddenScale, rangeIncluding, modifiersFor, modifierLabel,
  type Discipline,
} from '../src/grades.ts';
import { VenuePicker } from '../src/venue-picker.tsx';
import { usePrivacy } from '../src/use-settings.ts';

const MONO = 'monospace';

/** Stand-in before the first tap. Stable so it does not churn renders. */
const blank = newSession();

export default function SessionScreen() {
  const router = useRouter();
  const { theme, ramp } = useTheme();
  const { session, loading, start, end, add, undo, set } = useSession();
  const [pickingVenue, setPickingVenue] = useState(false);
  // True when the picker was opened on the way into a session rather than
  // to change the gym of one already running.
  const [startingHere, setStartingHere] = useState(false);
  const { user, api } = useAuth();
  const privacy = usePrivacy();
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [picker, setPicker] = useState<'boulder' | 'rope' | null>(null);
  const [now, setNow] = useState(Date.now());

  // The clock only needs to be right to the second it shows, and only
  // ticks while a session is running.
  const ticking = session?.startedAt != null;
  useEffect(() => {
    if (!ticking) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [ticking]);

  const s = StyleSheet.create(styles(theme));

  if (loading) {
    return <SafeAreaView style={s.screen}><Text style={s.muted}>Loading…</Text></SafeAreaView>;
  }

  // Before the first tap there is no stored tally yet. Render against a
  // blank one so the pyramid is usable immediately; tapping creates the
  // real thing.
  const view = session ?? blank;
  const total = totalClimbs(view);
  const running = view.startedAt !== null;
  const mods = modifiersFor(view.mode === 'rope' ? view.ropeStyle : 'boulder');

  const groups: { key: 'boulder' | 'rope'; title: string; discipline: Discipline }[] = [];
  if (view.mode === 'boulder' || view.mode === 'both') {
    groups.push({ key: 'boulder', title: 'Boulder', discipline: 'boulder' });
  }
  if (view.mode === 'rope' || view.mode === 'both') {
    groups.push({ key: 'rope', title: 'Sport', discipline: view.ropeStyle });
  }

  /**
   * Ending a session puts you back on home. Staying on a freshly emptied
   * pyramid gives no sign the save worked and no obvious way out of a screen
   * you are no longer in a session on.
   */
  const leave = () => {
    end();
    router.replace('/');
  };

  /**
   * Write the session up and only then clear it. If the save fails the
   * tally stays exactly where it was, because throwing away an evening's
   * climbs to a flaky connection is not an acceptable failure mode.
   */
  const saveAll = async () => {
    if (!session || saving) return;
    setSaveError(null);

    if (total === 0) { leave(); return; }
    if (!user) { setSaveError('Sign in to save these climbs.'); return; }

    setSaving(true);
    try {
      // A session row only exists when one was actually started. Climbs
      // logged outside a session keep a null session_id rather than being
      // wrapped in an invented one, so the history stays honest.
      let sessionId: string | null = null;
      if (view.startedAt !== null) {
        const [row] = await api.insert<{ id: string }>('sessions', {
          user_id: user.id,
          venue_id: view.venueId,
          mode: view.mode,
          started_at: new Date(view.startedAt).toISOString(),
          ended_at: new Date().toISOString(),
        });
        sessionId = row.id;
      }
      const rows = tallyRows(session, user.id, sessionId, privacy.defaultVisibility);
      if (rows.length) await api.insert('climbs', rows);
      leave();
    } catch (err) {
      setSaveError(
        err instanceof Error
          ? `Could not save: ${err.message} Your climbs are still here.`
          : 'Could not save. Your climbs are still here.',
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <SafeAreaView style={s.screen} edges={['top', 'bottom']}>
      {/* A clock while a session runs; otherwise an invitation to start one.
          Logging works either way. */}
      <View style={s.header}>
        {running ? (
          <View>
            <Text style={s.clock}>{formatElapsed(now - (view.startedAt ?? now))}</Text>
            <Pressable
              onPress={() => setPickingVenue(true)}
              accessibilityRole="button"
              accessibilityLabel="Set the gym for this session"
              hitSlop={8}
            >
              <Text style={[s.caption, s.captionLink]}>{view.venueName ?? 'Set a gym'}</Text>
            </Pressable>
          </View>
        ) : (
          <View style={{ gap: 7 }}>
            <Text style={s.caption}>Not in a session</Text>
            <Pressable
              onPress={() => { setStartingHere(true); setPickingVenue(true); }}
              accessibilityRole="button"
              style={s.startPill}
            >
              <Text style={s.startPillLabel}>Start a session</Text>
            </Pressable>
          </View>
        )}
        <View style={{ alignItems: 'flex-end' }}>
          <Text style={[s.clock, { color: theme.accent }]}>{total}</Text>
          <Text style={s.caption}>climbs</Text>
        </View>
      </View>

      <View style={s.segmented}>
        {([
          ['boulder', 'Boulder'],
          ['rope', 'Sport'],
          ['both', 'Both'],
        ] as [Mode, string][]).map(([key, label]) => {
          const on = view.mode === key;
          return (
            <Pressable
              key={key}
              onPress={() => { set({ mode: key, mod: '' }); setPicker(null); }}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              style={[s.segment, on && { backgroundColor: theme.accent }]}
            >
              <Text style={[s.segmentLabel, { color: on ? theme.onAccent : theme.body }]}>
                {label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ gap: 13, paddingBottom: 8 }}>
        {groups.map(group => {
          const range = group.key === 'boulder' ? view.boulderRange : view.ropeRange;
          const visible = visibleScale(group.discipline, range);
          const hidden = hiddenScale(group.discipline, range);
          const colours = ramp(Math.max(visible.length, 2));

          // A bar's length is relative to the busiest grade, with a floor so
          // a single climb does not fill the row.
          const totals = visible.map(base =>
            Object.entries(view.counts).reduce((sum, [key, n]) => {
              const [d, b] = key.split('|');
              return d === group.discipline && b === base ? sum + n : sum;
            }, 0));
          const max = Math.max(4, ...totals);

          return (
            <View key={group.key} style={{ gap: 7 }}>
              <View style={s.groupHead}>
                <Text style={s.groupTitle}>{group.title}</Text>
                {group.key === 'rope' && (
                  <View style={s.styleToggle}>
                    {(['lead', 'top_rope'] as const).map(style => {
                      const on = view.ropeStyle === style;
                      return (
                        <Pressable
                          key={style}
                          onPress={() => set({ ropeStyle: style, mod: '' })}
                          accessibilityRole="button"
                          accessibilityState={{ selected: on }}
                          style={[s.stylePill, on && { backgroundColor: theme.accent, borderColor: theme.accent }]}
                        >
                          <Text style={[s.stylePillLabel, { color: on ? theme.onAccent : theme.muted }]}>
                            {style === 'lead' ? 'Lead' : 'Top rope'}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                )}
              </View>

              {visible.map((base, i) => {
                const count = totals[i];
                const pct = count === 0 ? 0 : Math.round((count / max) * 100);
                return (
                  <Pressable
                    key={base}
                    onPress={() => {
                      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
                      add(group.discipline, base);
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={`Log ${base}${view.mod}. ${count} so far.`}
                    style={s.bar}
                  >
                    <Text style={[s.barLabel, { color: count ? theme.text : theme.muted }]}>
                      {base}
                    </Text>
                    <View style={[s.track, { borderColor: count ? theme.line : theme.line }]}>
                      <View
                        style={{
                          height: '100%',
                          width: `${pct}%`,
                          borderRadius: 9,
                          backgroundColor: colours[i],
                        }}
                      />
                    </View>
                    <Text style={[s.barCount, { color: count ? theme.text : theme.muted }]}>
                      {count === 0 ? '·' : count}
                    </Text>
                  </Pressable>
                );
              })}

              <Pressable
                onPress={() => setPicker(p => (p === group.key ? null : group.key))}
                accessibilityRole="button"
                style={s.addGrade}
              >
                <Text style={s.addGradeLabel}>
                  {picker === group.key ? 'Close' : '+  Add a grade'}
                </Text>
              </Pressable>

              {picker === group.key && (
                <View style={s.picker}>
                  <Text style={s.pickerHint}>
                    {hidden.length ? 'Easier and harder grades' : 'Whole scale already shown'}
                  </Text>
                  <View style={s.pickerRow}>
                    {hidden.map(label => (
                      <Pressable
                        key={label}
                        onPress={() => {
                          const next = rangeIncluding(group.discipline, range, label);
                          set(group.key === 'boulder' ? { boulderRange: next } : { ropeRange: next });
                          setPicker(null);
                        }}
                        accessibilityRole="button"
                        style={s.pickerChip}
                      >
                        <Text style={s.pickerChipLabel}>{label}</Text>
                      </Pressable>
                    ))}
                  </View>
                </View>
              )}
            </View>
          );
        })}
      </ScrollView>

      <View style={{ gap: 6 }}>
        <Text style={s.groupTitle}>Modifiers</Text>
        <View style={{ flexDirection: 'row', gap: 6 }}>
          {mods.map(m => {
            const on = view.mod === m;
            return (
              <Pressable
                key={m || 'none'}
                onPress={() => set({ mod: m })}
                accessibilityRole="button"
                accessibilityLabel={modifierLabel(m)}
                accessibilityState={{ selected: on }}
                style={[
                  s.mod,
                  { borderColor: on ? theme.accent : theme.line },
                  on && { backgroundColor: theme.accent },
                ]}
              >
                <Text style={[s.modLabel, { color: on ? theme.onAccent : theme.body }]}>{m}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Pressable
          onPress={undo}
          disabled={view.log.length === 0}
          accessibilityRole="button"
          style={[s.secondary, view.log.length === 0 && { opacity: 0.4 }]}
        >
          <Text style={s.secondaryLabel}>Undo</Text>
        </Pressable>
        <Pressable
          onPress={() => router.push('/log-climb')}
          accessibilityRole="button"
          style={[s.secondary, { flex: 1, backgroundColor: theme.surface }]}
        >
          <Text style={s.secondaryLabel}>Log a climb  ›</Text>
        </Pressable>
      </View>

      {saveError && (
        <View style={s.saveError} accessibilityLiveRegion="polite">
          <Text style={s.saveErrorText}>{saveError}</Text>
        </View>
      )}

      <Pressable
        onPress={saveAll}
        disabled={saving || (!running && total === 0)}
        accessibilityRole="button"
        style={[s.primary, (saving || (!running && total === 0)) && { opacity: 0.45 }]}
      >
        {saving
          ? <ActivityIndicator color={theme.onAccent} />
          : <Text style={s.primaryLabel}>
              {running ? 'End session' : total > 0 ? 'Save climbs' : 'Nothing to save'}
            </Text>}
      </Pressable>

      <VenuePicker
        visible={pickingVenue}
        selectedId={view.venueId}
        onPick={venue => {
          const where = { venueId: venue?.id ?? null, venueName: venue?.name ?? null };
          // Picking is how you start from here, so the choice and the
          // session begin in the same write rather than one after it.
          if (startingHere) start(where);
          else set(where);
          setStartingHere(false);
          setPickingVenue(false);
        }}
        onClose={() => { setStartingHere(false); setPickingVenue(false); }}
      />
    </SafeAreaView>
  );
}

const styles = (t: ReturnType<typeof useTheme>['theme']) => ({
  screen: { flex: 1, backgroundColor: t.bg, paddingHorizontal: 18, paddingBottom: 12, gap: 12 } as ViewStyle,
  header: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' } as ViewStyle,
  clock: { fontSize: 30, fontWeight: '600', color: t.text, letterSpacing: -0.5, fontVariant: ['tabular-nums'] } as TextStyle,
  caption: { fontFamily: MONO, fontSize: 10, letterSpacing: 1, textTransform: 'uppercase', color: t.muted, marginTop: 6 } as TextStyle,
  muted: { color: t.muted } as TextStyle,

  segmented: { flexDirection: 'row', backgroundColor: t.surface, borderWidth: 1, borderColor: t.line, borderRadius: 11, padding: 3, gap: 3 } as ViewStyle,
  segment: { flex: 1, paddingVertical: 8, borderRadius: 8, alignItems: 'center' } as ViewStyle,
  segmentLabel: { fontSize: 13, fontWeight: '600' } as TextStyle,

  groupHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' } as ViewStyle,
  groupTitle: { fontFamily: MONO, fontSize: 10, letterSpacing: 1.6, textTransform: 'uppercase', color: t.muted } as TextStyle,
  styleToggle: { flexDirection: 'row', gap: 4 } as ViewStyle,
  stylePill: { paddingHorizontal: 9, paddingVertical: 4, borderRadius: 7, borderWidth: 1, borderColor: t.line } as ViewStyle,
  stylePillLabel: { fontSize: 11, fontWeight: '600' } as TextStyle,

  bar: { flexDirection: 'row', alignItems: 'center', gap: 11 } as ViewStyle,
  barLabel: { width: 38, fontFamily: MONO, fontSize: 13, fontWeight: '500' } as TextStyle,
  track: { flex: 1, height: 38, borderRadius: 10, backgroundColor: t.surface, borderWidth: 1, overflow: 'hidden' } as ViewStyle,
  barCount: { width: 26, textAlign: 'right', fontSize: 17, fontWeight: '600', fontVariant: ['tabular-nums'] } as TextStyle,

  addGrade: { marginLeft: 49, paddingVertical: 8, borderRadius: 9, borderWidth: 1, borderStyle: 'dashed', borderColor: t.line, alignItems: 'center' } as ViewStyle,
  addGradeLabel: { color: t.muted, fontSize: 12, fontWeight: '600' } as TextStyle,
  picker: { marginLeft: 49, backgroundColor: t.surface, borderWidth: 1, borderColor: t.line, borderRadius: 10, padding: 10 } as ViewStyle,
  pickerHint: { fontSize: 10, letterSpacing: 1, textTransform: 'uppercase', color: t.muted, marginBottom: 7 } as TextStyle,
  pickerRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 5 } as ViewStyle,
  pickerChip: { paddingHorizontal: 11, paddingVertical: 7, borderRadius: 7, borderWidth: 1, borderColor: t.line, backgroundColor: t.bg } as ViewStyle,
  pickerChipLabel: { color: t.text, fontFamily: MONO, fontSize: 12, fontWeight: '500' } as TextStyle,

  mod: { flex: 1, minHeight: 34, borderRadius: 8, borderWidth: 1, alignItems: 'center', justifyContent: 'center' } as ViewStyle,
  modLabel: { fontSize: 12, fontWeight: '600', fontFamily: MONO } as TextStyle,

  primary: { borderRadius: 11, paddingVertical: 14, backgroundColor: t.accent, alignItems: 'center' } as ViewStyle,
  primaryLabel: { color: t.onAccent, fontSize: 14, fontWeight: '700' } as TextStyle,
  secondary: { paddingVertical: 13, paddingHorizontal: 16, borderRadius: 11, borderWidth: 1, borderColor: t.line, alignItems: 'center' } as ViewStyle,
  secondaryLabel: { color: t.text, fontSize: 13, fontWeight: '600' } as TextStyle,

  captionLink: { color: t.accent } as TextStyle,
  startPill: { alignSelf: 'flex-start', paddingHorizontal: 12, paddingVertical: 7, borderRadius: 9, borderWidth: 1, borderColor: t.accent } as ViewStyle,
  startPillLabel: { color: t.accent, fontSize: 13, fontWeight: '700' } as TextStyle,
  saveError: { backgroundColor: t.surface, borderWidth: 1, borderColor: t.accent, borderRadius: 10, padding: 11 } as ViewStyle,
  saveErrorText: { color: t.text, fontSize: 12, lineHeight: 17 } as TextStyle,
  empty: { flex: 1, justifyContent: 'center', gap: 12 } as ViewStyle,
  emptyTitle: { color: t.text, fontSize: 22, fontWeight: '600' } as TextStyle,
  emptyBody: { color: t.muted, fontSize: 14, lineHeight: 20, marginBottom: 8 } as TextStyle,
});
