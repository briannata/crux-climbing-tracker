/**
 * Log a single climb in detail.
 *
 * The counterpart to the pyramid: that screen is one tap and no detail,
 * this one is everything you might want to remember about a particular
 * problem. Both write to `climbs`; this one sets detailed = true, which is
 * what the schema's tally_has_no_detail constraint keys off.
 *
 * Photos and videos are not here yet. Uploads need short-lived presigned
 * URLs from a server-side function that does not exist, and a picker that
 * cannot finish the job would be worse than no picker at all.
 */
import React, { useEffect, useState } from 'react';
import {
  View, Text, TextInput, Pressable, ScrollView, StyleSheet, ActivityIndicator,
  KeyboardAvoidingView, Platform, type ViewStyle, type TextStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';

import { useTheme } from '../src/theme-context.tsx';
import { useAuth } from '../src/auth-context.tsx';
import {
  scaleFor, modifiersFor, modifierLabel, formatGrade, type Discipline,
} from '../src/grades.ts';

const MONO = 'monospace';

const DISCIPLINES: [Discipline, string][] = [
  ['boulder', 'Boulder'],
  ['top_rope', 'Top rope'],
  ['lead', 'Lead'],
];

const HOLDS = [
  ['red', '#ef4444'], ['orange', '#f97316'], ['yellow', '#eab308'],
  ['green', '#22c55e'], ['blue', '#3b82f6'], ['purple', '#a855f7'],
  ['pink', '#ec4899'], ['black', '#1f2937'],
] as const;

const TAGS = ['slab', 'overhung', 'roof', 'crimp', 'sloper', 'dyno', 'heel hook', 'techy'];

export default function LogClimbScreen() {
  const router = useRouter();
  const { theme } = useTheme();
  const { user, api } = useAuth();

  const [discipline, setDiscipline] = useState<Discipline>('boulder');
  const [base, setBase] = useState('V4');
  const [mod, setMod] = useState('');
  const [sent, setSent] = useState(true);
  const [routeName, setRouteName] = useState('');
  const [setter, setSetter] = useState('');
  const [hold, setHold] = useState<string | null>(null);
  const [tags, setTags] = useState<string[]>([]);
  const [attempts, setAttempts] = useState('');
  const [sessionCount, setSessionCount] = useState('');
  const [notes, setNotes] = useState('');
  const [starred, setStarred] = useState(false);

  const [recentSetters, setRecentSetters] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const s = StyleSheet.create(styles(theme));
  const scale = scaleFor(discipline);
  const mods = modifiersFor(discipline);

  // Setters you have used before, so a regular gym is a tap not a retype.
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    (async () => {
      try {
        const rows = await api.select<{ setter: string | null }>('climbs', {
          select: 'setter',
          where: { user_id: `eq.${user.id}`, setter: 'not.is.null' },
          order: 'created_at.desc',
          limit: 60,
        });
        if (cancelled) return;
        const seen: string[] = [];
        for (const r of rows) {
          const v = r.setter?.trim();
          if (v && !seen.includes(v)) seen.push(v);
          if (seen.length >= 6) break;
        }
        setRecentSetters(seen);
      } catch {
        // Autofill is a convenience; failing to load it is not worth saying.
      }
    })();
    return () => { cancelled = true; };
  }, [user, api]);

  const pickDiscipline = (d: Discipline) => {
    setDiscipline(d);
    setMod('');
    // The scales do not overlap, so carrying V5 into a rope climb would be
    // nonsense. Jump to a sensible middle of the new scale instead.
    setBase(d === 'boulder' ? 'V4' : '5.10');
  };

  const save = async () => {
    if (saving) return;
    setError(null);
    if (!user) { setError('Sign in to save this climb.'); return; }

    const toInt = (v: string) => {
      const n = parseInt(v, 10);
      return Number.isFinite(n) && n > 0 ? n : null;
    };

    setSaving(true);
    try {
      await api.insert('climbs', {
        user_id: user.id,
        discipline,
        grade_base: base,
        grade_mod: mod === '' ? null : mod,
        sent,
        count: 1,
        detailed: true,
        starred,
        route_name: routeName.trim() || null,
        setter: setter.trim() || null,
        hold_color: hold,
        tags,
        attempts: toInt(attempts),
        session_count: toInt(sessionCount),
        notes: notes.trim() || null,
      });
      router.back();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save this climb.');
    } finally {
      setSaving(false);
    }
  };

  const pill = (on: boolean) => ({
    backgroundColor: on ? theme.accent : 'transparent',
    borderColor: on ? theme.accent : theme.line,
  });
  const pillText = (on: boolean) => ({ color: on ? theme.onAccent : theme.body });

  return (
    <SafeAreaView style={s.screen}>
      <View style={s.bar}>
        <Pressable onPress={() => router.back()} accessibilityRole="button" hitSlop={10}>
          <Text style={s.cancel}>Cancel</Text>
        </Pressable>
        <Text style={s.barTitle}>Log a climb</Text>
        <Pressable onPress={save} disabled={saving} accessibilityRole="button" hitSlop={10}>
          {saving ? <ActivityIndicator color={theme.accent} /> : <Text style={s.save}>Save</Text>}
        </Pressable>
      </View>

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={{ gap: 14, paddingBottom: 28 }} keyboardShouldPersistTaps="handled">
          <Section theme={theme} label="Discipline">
            <View style={s.segmented}>
              {DISCIPLINES.map(([key, label]) => {
                const on = discipline === key;
                return (
                  <Pressable
                    key={key}
                    onPress={() => pickDiscipline(key)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: on }}
                    style={[s.segment, on && { backgroundColor: theme.accent }]}
                  >
                    <Text style={[s.segmentLabel, pillText(on)]}>{label}</Text>
                  </Pressable>
                );
              })}
            </View>
          </Section>

          <Section theme={theme} label="Grade" trailing={formatGrade(base, mod)}>
            <View style={s.wrap}>
              {scale.map(g => {
                const on = base === g;
                return (
                  <Pressable
                    key={g}
                    onPress={() => setBase(g)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: on }}
                    style={[s.chip, pill(on)]}
                  >
                    <Text style={[s.chipMono, pillText(on)]}>{g}</Text>
                  </Pressable>
                );
              })}
            </View>
            <View style={{ flexDirection: 'row', gap: 5, marginTop: 7 }}>
              {mods.map(m => {
                const on = mod === m;
                return (
                  <Pressable
                    key={m || 'none'}
                    onPress={() => setMod(m)}
                    accessibilityRole="button"
                    accessibilityLabel={modifierLabel(m)}
                    accessibilityState={{ selected: on }}
                    style={[s.modBtn, pill(on)]}
                  >
                    <Text style={[s.chipMono, pillText(on)]}>{m}</Text>
                  </Pressable>
                );
              })}
            </View>
          </Section>

          <Section theme={theme} label="Result">
            <View style={{ flexDirection: 'row', gap: 6 }}>
              {([[true, 'Sent'], [false, 'Attempt']] as [boolean, string][]).map(([v, label]) => {
                const on = sent === v;
                return (
                  <Pressable
                    key={label}
                    onPress={() => setSent(v)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: on }}
                    style={[s.result, pill(on)]}
                  >
                    <Text style={[s.resultLabel, pillText(on)]}>{label}</Text>
                  </Pressable>
                );
              })}
            </View>
          </Section>

          <Section theme={theme} label="Route name">
            <TextInput
              value={routeName}
              onChangeText={setRouteName}
              placeholder="The Traverse"
              placeholderTextColor={theme.muted}
              style={s.input}
              accessibilityLabel="Route name"
            />
          </Section>

          <Section theme={theme} label="Set by">
            <TextInput
              value={setter}
              onChangeText={setSetter}
              placeholder="Who set it?"
              placeholderTextColor={theme.muted}
              style={s.input}
              accessibilityLabel="Set by"
            />
            {recentSetters.length > 0 && (
              <View style={[s.wrap, { marginTop: 6 }]}>
                {recentSetters.map(name => {
                  const on = setter.trim() === name;
                  return (
                    <Pressable
                      key={name}
                      onPress={() => setSetter(on ? '' : name)}
                      accessibilityRole="button"
                      style={[s.smallChip, pill(on)]}
                    >
                      <Text style={[s.smallChipLabel, pillText(on)]}>{name}</Text>
                    </Pressable>
                  );
                })}
              </View>
            )}
          </Section>

          <Section theme={theme} label="Hold colour">
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7 }}>
              {HOLDS.map(([name, hex]) => {
                const on = hold === name;
                return (
                  <Pressable
                    key={name}
                    onPress={() => setHold(on ? null : name)}
                    accessibilityRole="button"
                    accessibilityLabel={name}
                    accessibilityState={{ selected: on }}
                    style={[
                      s.hold,
                      { backgroundColor: hex, borderColor: on ? theme.accent : theme.line, borderWidth: on ? 3 : 1 },
                    ]}
                  />
                );
              })}
            </View>
          </Section>

          <Section theme={theme} label="Tags">
            <View style={s.wrap}>
              {TAGS.map(tag => {
                const on = tags.includes(tag);
                return (
                  <Pressable
                    key={tag}
                    onPress={() => setTags(t => (on ? t.filter(x => x !== tag) : [...t, tag]))}
                    accessibilityRole="button"
                    accessibilityState={{ selected: on }}
                    style={[s.tag, pill(on)]}
                  >
                    <Text style={[s.smallChipLabel, pillText(on)]}>{tag}</Text>
                  </Pressable>
                );
              })}
            </View>
          </Section>

          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1 }}>
              <Section theme={theme} label="Attempts">
                <TextInput
                  value={attempts}
                  onChangeText={t => setAttempts(t.replace(/[^0-9]/g, ''))}
                  placeholder="—"
                  placeholderTextColor={theme.muted}
                  keyboardType="number-pad"
                  style={[s.input, { fontFamily: MONO }]}
                  accessibilityLabel="Attempts"
                />
              </Section>
            </View>
            <View style={{ flex: 1 }}>
              <Section theme={theme} label="Sessions">
                <TextInput
                  value={sessionCount}
                  onChangeText={t => setSessionCount(t.replace(/[^0-9]/g, ''))}
                  placeholder="—"
                  placeholderTextColor={theme.muted}
                  keyboardType="number-pad"
                  style={[s.input, { fontFamily: MONO }]}
                  accessibilityLabel="Sessions"
                />
              </Section>
            </View>
          </View>

          <Section theme={theme} label="Notes">
            <TextInput
              value={notes}
              onChangeText={setNotes}
              placeholder="What made it go?"
              placeholderTextColor={theme.muted}
              multiline
              numberOfLines={3}
              style={[s.input, { minHeight: 76, textAlignVertical: 'top' }]}
              accessibilityLabel="Notes"
            />
          </Section>

          <Pressable
            onPress={() => setStarred(v => !v)}
            accessibilityRole="button"
            accessibilityState={{ selected: starred }}
            style={[s.result, pill(starred), { alignSelf: 'flex-start', paddingHorizontal: 16 }]}
          >
            <Text style={[s.resultLabel, pillText(starred)]}>
              {starred ? '★  One to remember' : '☆  Star this climb'}
            </Text>
          </Pressable>

          {error && (
            <View style={s.error} accessibilityLiveRegion="polite">
              <Text style={s.errorText}>{error}</Text>
            </View>
          )}

          <Pressable
            onPress={save}
            disabled={saving}
            accessibilityRole="button"
            style={[s.primary, saving && { opacity: 0.6 }]}
          >
            {saving
              ? <ActivityIndicator color={theme.onAccent} />
              : <Text style={s.primaryLabel}>Save climb</Text>}
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function Section({
  theme, label, trailing, children,
}: {
  theme: ReturnType<typeof useTheme>['theme'];
  label: string;
  trailing?: string;
  children: React.ReactNode;
}) {
  const s = StyleSheet.create(styles(theme));
  return (
    <View>
      <View style={s.sectionHead}>
        <Text style={s.sectionLabel}>{label}</Text>
        {trailing ? <Text style={s.sectionTrailing}>{trailing}</Text> : null}
      </View>
      {children}
    </View>
  );
}

const styles = (t: ReturnType<typeof useTheme>['theme']) => ({
  screen: { flex: 1, backgroundColor: t.bg, paddingHorizontal: 18 } as ViewStyle,
  bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 14 } as ViewStyle,
  barTitle: { color: t.text, fontSize: 15, fontWeight: '600' } as TextStyle,
  cancel: { color: t.muted, fontSize: 13 } as TextStyle,
  save: { color: t.accent, fontSize: 13, fontWeight: '700' } as TextStyle,

  sectionHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginBottom: 6 } as ViewStyle,
  sectionLabel: { fontFamily: MONO, fontSize: 10, letterSpacing: 1.6, textTransform: 'uppercase', color: t.muted } as TextStyle,
  sectionTrailing: { fontFamily: MONO, fontSize: 13, fontWeight: '700', color: t.accent } as TextStyle,

  segmented: { flexDirection: 'row', backgroundColor: t.surface, borderWidth: 1, borderColor: t.line, borderRadius: 10, padding: 3, gap: 3 } as ViewStyle,
  segment: { flex: 1, paddingVertical: 8, borderRadius: 7, alignItems: 'center' } as ViewStyle,
  segmentLabel: { fontSize: 12, fontWeight: '600' } as TextStyle,

  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 5 } as ViewStyle,
  chip: { paddingHorizontal: 11, paddingVertical: 8, borderRadius: 8, borderWidth: 1 } as ViewStyle,
  chipMono: { fontFamily: MONO, fontSize: 12, fontWeight: '500' } as TextStyle,
  modBtn: { flex: 1, minHeight: 32, borderRadius: 8, borderWidth: 1, alignItems: 'center', justifyContent: 'center' } as ViewStyle,

  result: { flex: 1, paddingVertical: 11, borderRadius: 9, borderWidth: 1, alignItems: 'center' } as ViewStyle,
  resultLabel: { fontSize: 13, fontWeight: '600' } as TextStyle,

  smallChip: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 7, borderWidth: 1 } as ViewStyle,
  smallChipLabel: { fontSize: 11, fontWeight: '600' } as TextStyle,
  tag: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 14, borderWidth: 1 } as ViewStyle,
  hold: { width: 30, height: 30, borderRadius: 15 } as ViewStyle,

  input: {
    backgroundColor: t.surface, borderWidth: 1, borderColor: t.line, borderRadius: 9,
    paddingHorizontal: 11, paddingVertical: 10, fontSize: 13, color: t.text,
  } as TextStyle,

  error: { backgroundColor: t.surface, borderWidth: 1, borderColor: t.accent, borderRadius: 10, padding: 12 } as ViewStyle,
  errorText: { color: t.text, fontSize: 13, lineHeight: 18 } as TextStyle,
  primary: { borderRadius: 11, paddingVertical: 14, backgroundColor: t.accent, alignItems: 'center' } as ViewStyle,
  primaryLabel: { color: t.onAccent, fontSize: 14, fontWeight: '700' } as TextStyle,
});
