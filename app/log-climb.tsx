/**
 * Log a single climb in detail.
 *
 * The counterpart to the pyramid: that screen is one tap and no detail,
 * this one is everything you might want to remember about a particular
 * problem. Both write to `climbs`; this one sets detailed = true, which is
 * what the schema's tally_has_no_detail constraint keys off.
 *
 * It has two modes. A new climb writes a `climbs` row. "Add to a project"
 * writes a `climb_visits` row against a climb you already have, which is how
 * one boulder accumulates six attempts on a Tuesday and the send a fortnight
 * later without pretending to be two separate climbs.
 *
 * Photos and videos are not here yet. Uploads need short-lived presigned
 * URLs from a server-side function that does not exist, and a picker that
 * cannot finish the job would be worse than no picker at all.
 */
import React, { useEffect, useState } from 'react';
import {
  View, Text, TextInput, Pressable, ScrollView, StyleSheet, ActivityIndicator,
  KeyboardAvoidingView, Platform, type ViewStyle, type TextStyle, type ImageStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';

import { useTheme } from '../src/theme-context.tsx';
import { useAuth } from '../src/auth-context.tsx';
import {
  scaleFor, modifiersFor, modifierLabel, formatGrade, type Discipline,
} from '../src/grades.ts';
import { isoDay } from '../src/stats.ts';
import { useSession } from '../src/use-session.ts';
import { VenuePicker } from '../src/venue-picker.tsx';
import { useMediaDraft } from '../src/use-media.ts';
import { usePrivacy } from '../src/use-settings.ts';
import { AUDIENCES, AUDIENCE_LABEL, type Visibility } from '../src/public-profile.ts';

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

const TAGS = ['slab', 'overhang', 'roof', 'crimp', 'sloper', 'dyno', 'heel hook'];

type Project = {
  id: string;
  discipline: Discipline;
  grade_base: string;
  grade_mod: string | null;
  route_name: string | null;
  attempts: number | null;
  session_count: number | null;
};

type Visit = {
  id: string;
  visited_on: string;
  attempts: number | null;
  sent: boolean;
  notes: string | null;
};

const DATE_SHAPE = /^\d{4}-\d{2}-\d{2}$/;

export default function LogClimbScreen() {
  const router = useRouter();
  const { theme } = useTheme();
  const { user, api } = useAuth();

  const [discipline, setDiscipline] = useState<Discipline>('boulder');
  const [base, setBase] = useState('V4');
  const [mod, setMod] = useState('');
  const [sent, setSent] = useState(true);
  const [routeName, setRouteName] = useState('');
  const [venue, setVenue] = useState<{ id: string; name: string } | null>(null);
  const [pickingVenue, setPickingVenue] = useState(false);
  const { session } = useSession();

  // A climb logged during a session is almost always at that session's
  // gym, so it starts there — and can still be changed.
  useEffect(() => {
    if (venue || !session?.venueId || !session.venueName) return;
    setVenue({ id: session.venueId, name: session.venueName });
  }, [session, venue]);
  const [setter, setSetter] = useState('');
  const [hold, setHold] = useState<string | null>(null);
  const [tags, setTags] = useState<string[]>([]);
  const [attempts, setAttempts] = useState('');
  const [sessionCount, setSessionCount] = useState('');
  const [notes, setNotes] = useState('');
  const [starred, setStarred] = useState(false);

  const [recentSetters, setRecentSetters] = useState<string[]>([]);
  // Projects: a climb you have not sent yet, which you come back to.
  const [mode, setMode] = useState<'new' | 'project'>('new');
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [project, setProject] = useState<Project | null>(null);
  const [visits, setVisits] = useState<Visit[] | null>(null);
  const [visitDate, setVisitDate] = useState(isoDay());

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const media = useMediaDraft();
  const privacy = usePrivacy();
  // null until the climber touches it, so the saved default can arrive late
  // without overwriting a choice they already made on this form.
  const [visibility, setVisibility] = useState<Visibility | null>(null);
  const showsTo = visibility ?? privacy.defaultVisibility;

  const toInt = (v: string) => {
    const n = parseInt(v, 10);
    return Number.isFinite(n) && n > 0 ? n : null;
  };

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

  // Your open projects: detailed climbs you have logged but not yet sent.
  useEffect(() => {
    if (!user || mode !== 'project' || projects !== null) return;
    let cancelled = false;
    (async () => {
      try {
        const rows = await api.select<Project>('climbs', {
          select: 'id,discipline,grade_base,grade_mod,route_name,attempts,session_count',
          where: { user_id: `eq.${user.id}`, detailed: 'eq.true', sent: 'eq.false' },
          order: 'updated_at.desc',
          limit: 40,
        });
        if (!cancelled) setProjects(rows);
      } catch (err) {
        if (!cancelled) {
          setProjects([]);
          setError(err instanceof Error ? err.message : 'Could not load your projects.');
        }
      }
    })();
    return () => { cancelled = true; };
  }, [user, api, mode, projects]);

  // The history of the selected project, so you can see what you already did.
  useEffect(() => {
    if (!project) { setVisits(null); return; }
    let cancelled = false;
    (async () => {
      try {
        const rows = await api.select<Visit>('climb_visits', {
          select: 'id,visited_on,attempts,sent,notes',
          where: { climb_id: `eq.${project.id}` },
          order: 'visited_on.desc',
          limit: 30,
        });
        if (!cancelled) setVisits(rows);
      } catch {
        // An unreadable history is not a reason to block adding to it.
        if (!cancelled) setVisits([]);
      }
    })();
    return () => { cancelled = true; };
  }, [project, api]);

  /**
   * Add one more day's work to an existing project.
   *
   * Unlike the new-climb path this failing is fatal and must be said: the
   * visit IS the whole operation, so swallowing the error would show a
   * success that never happened.
   */
  const addVisit = async () => {
    if (saving || !project) return;
    setError(null);
    if (!user) { setError('Sign in to add to this project.'); return; }
    if (!DATE_SHAPE.test(visitDate)) { setError('Date needs to look like 2026-12-14.'); return; }

    setSaving(true);
    try {
      await api.insert('climb_visits', {
        climb_id: project.id,
        user_id: user.id,
        visited_on: visitDate,
        attempts: toInt(attempts),
        sent,
        notes: notes.trim() || null,
      });
      router.back();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add this session.');
    } finally {
      setSaving(false);
    }
  };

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

    setSaving(true);
    try {
      const [row] = await api.insert<{ id: string }>('climbs', {
        user_id: user.id,
        discipline,
        grade_base: base,
        grade_mod: mod === '' ? null : mod,
        sent,
        count: 1,
        detailed: true,
        starred,
        venue_id: venue?.id ?? null,
        route_name: routeName.trim() || null,
        setter: setter.trim() || null,
        hold_color: hold,
        tags,
        attempts: toInt(attempts),
        session_count: toInt(sessionCount),
        climbed_on: isoDay(),
        visibility: showsTo,
        notes: notes.trim() || null,
      });

      // Open the climb's history with its first visit, so that coming back
      // to it later is just another row rather than a recount of the totals.
      // Best effort on purpose: the climb is already saved with its own
      // attempt and session counts, and the totals trigger leaves those
      // alone while a climb has no visits. Failing here costs the per-day
      // breakdown, not the climb.
      if (row?.id) {
        await media.attachTo(row.id, user.id, rows => api.insert('climb_media', rows));
        try {
          await api.insert('climb_visits', {
            climb_id: row.id,
            user_id: user.id,
            visited_on: isoDay(),
            attempts: toInt(attempts),
            sent,
            notes: notes.trim() || null,
          });
        } catch (err) {
          console.warn('climb saved, but its first visit was not recorded:', err);
        }
      }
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
          <View style={s.segmented}>
            {([['new', 'New climb'], ['project', 'Add to a project']] as const).map(([key, label]) => {
              const on = mode === key;
              return (
                <Pressable
                  key={key}
                  onPress={() => { setMode(key); setError(null); }}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                  style={[s.segment, on && { backgroundColor: theme.accent }]}
                >
                  <Text style={[s.segmentLabel, pillText(on)]}>{label}</Text>
                </Pressable>
              );
            })}
          </View>

          {mode === 'project' ? (
            <>
              {!project && (
                <Section theme={theme} label="Your projects">
                  {projects === null ? (
                    <ActivityIndicator color={theme.accent} />
                  ) : projects.length === 0 ? (
                    <Text style={s.empty}>
                      Nothing open. A climb becomes a project when you log it as an
                      attempt rather than a send.
                    </Text>
                  ) : (
                    <View style={{ gap: 7 }}>
                      {projects.map(p => (
                        <Pressable
                          key={p.id}
                          onPress={() => { setProject(p); setSent(false); setAttempts(''); setNotes(''); }}
                          accessibilityRole="button"
                          style={s.projectRow}
                        >
                          <View style={{ flex: 1 }}>
                            <Text style={s.projectName}>
                              {p.route_name || 'Unnamed'}
                            </Text>
                            <Text style={s.projectMeta}>
                              {[
                                p.attempts ? `${p.attempts} attempt${p.attempts === 1 ? '' : 's'}` : null,
                                p.session_count ? `${p.session_count} session${p.session_count === 1 ? '' : 's'}` : null,
                              ].filter(Boolean).join(' · ') || 'No sessions logged yet'}
                            </Text>
                          </View>
                          <Text style={s.projectGrade}>{formatGrade(p.grade_base, p.grade_mod)}</Text>
                        </Pressable>
                      ))}
                    </View>
                  )}
                </Section>
              )}

              {project && (
                <>
                  <Section theme={theme} label="Project" trailing={formatGrade(project.grade_base, project.grade_mod)}>
                    <View style={s.projectRow}>
                      <Text style={[s.projectName, { flex: 1 }]}>{project.route_name || 'Unnamed'}</Text>
                      <Pressable onPress={() => setProject(null)} accessibilityRole="button" hitSlop={8}>
                        <Text style={s.change}>Change</Text>
                      </Pressable>
                    </View>
                  </Section>

                  <Section theme={theme} label="So far">
                    {visits === null ? (
                      <ActivityIndicator color={theme.accent} />
                    ) : visits.length === 0 ? (
                      <Text style={s.empty}>No earlier sessions recorded on this one.</Text>
                    ) : (
                      <View style={{ gap: 5 }}>
                        {visits.map(v => (
                          <View key={v.id} style={s.visitRow}>
                            <Text style={s.visitDate}>{v.visited_on}</Text>
                            <Text style={s.visitMeta}>
                              {v.attempts ? `${v.attempts} attempt${v.attempts === 1 ? '' : 's'}` : '—'}
                              {v.sent ? '  ·  sent' : ''}
                            </Text>
                          </View>
                        ))}
                      </View>
                    )}
                  </Section>

                  <Section theme={theme} label="Date">
                    <TextInput
                      value={visitDate}
                      onChangeText={setVisitDate}
                      placeholder="2026-12-14"
                      placeholderTextColor={theme.muted}
                      autoCapitalize="none"
                      style={[s.input, { fontFamily: MONO }]}
                      accessibilityLabel="Date of this session"
                    />
                  </Section>

                  <Section theme={theme} label="Result">
                    <View style={{ flexDirection: 'row', gap: 8 }}>
                      {([[true, 'Sent it'], [false, 'Still working']] as const).map(([val, label]) => (
                        <Pressable
                          key={label}
                          onPress={() => setSent(val)}
                          accessibilityRole="button"
                          accessibilityState={{ selected: sent === val }}
                          style={[s.result, pill(sent === val)]}
                        >
                          <Text style={[s.resultLabel, pillText(sent === val)]}>{label}</Text>
                        </Pressable>
                      ))}
                    </View>
                  </Section>

                  <Section theme={theme} label="Attempts today">
                    <TextInput
                      value={attempts}
                      onChangeText={t => setAttempts(t.replace(/[^0-9]/g, ''))}
                      placeholder="—"
                      placeholderTextColor={theme.muted}
                      keyboardType="number-pad"
                      style={[s.input, { fontFamily: MONO }]}
                      accessibilityLabel="Attempts today"
                    />
                  </Section>

                  <Section theme={theme} label="Notes">
                    <TextInput
                      value={notes}
                      onChangeText={setNotes}
                      placeholder="How did it feel?"
                      placeholderTextColor={theme.muted}
                      multiline
                      numberOfLines={3}
                      style={[s.input, { minHeight: 76, textAlignVertical: 'top' }]}
                      accessibilityLabel="Notes"
                    />
                  </Section>
                </>
              )}
            </>
          ) : (
            <>
          <Section theme={theme} label="Type">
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
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 5, marginTop: 7 }}>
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

          <Section theme={theme} label="Gym or crag">
            <Pressable onPress={() => setPickingVenue(true)} accessibilityRole="button" style={s.venue}>
              <Ionicons name="location-outline" size={15} color={theme.muted} />
              <Text style={[s.venueValue, !venue && { color: theme.muted }]} numberOfLines={1}>
                {venue?.name ?? 'Not set'}
              </Text>
              <Ionicons name="chevron-forward" size={14} color={theme.muted} />
            </Pressable>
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

          <Section theme={theme} label="Color">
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

          <Section theme={theme} label="Who sees this">
            <View style={s.segmented}>
              {AUDIENCES.map(option => {
                const on = showsTo === option;
                return (
                  <Pressable
                    key={option}
                    onPress={() => setVisibility(option)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: on }}
                    style={[s.segment, on && { backgroundColor: theme.accent }]}
                  >
                    <Text style={[s.segmentLabel, { color: on ? theme.onAccent : theme.body }]}>
                      {AUDIENCE_LABEL[option]}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </Section>

          <Section theme={theme} label="Photos and video">
            <View style={s.mediaRow}>
              {media.staged.map(m => (
                <Pressable
                  key={m.name}
                  onPress={() => media.remove(m.name)}
                  accessibilityRole="button"
                  accessibilityLabel={`Remove this ${m.kind === 'video' ? 'video' : 'photo'}`}
                  style={s.thumb}
                >
                  <Image source={{ uri: media.uriFor(m.name) }} style={s.thumbImage} contentFit="cover" />
                  {m.kind === 'video' ? (
                    <View style={s.thumbBadge}>
                      <Ionicons name="play" size={11} color={theme.onAccent} />
                    </View>
                  ) : null}
                  <View style={s.thumbClear}>
                    <Ionicons name="close" size={12} color={theme.onAccent} />
                  </View>
                </Pressable>
              ))}
              <Pressable
                onPress={() => void media.add('image')}
                disabled={media.busy}
                accessibilityRole="button"
                accessibilityLabel="Add a photo"
                style={s.thumbAdd}
              >
                <Ionicons name="image-outline" size={18} color={theme.muted} />
              </Pressable>
              <Pressable
                onPress={() => void media.add('video')}
                disabled={media.busy}
                accessibilityRole="button"
                accessibilityLabel="Add a video"
                style={s.thumbAdd}
              >
                <Ionicons name="videocam-outline" size={18} color={theme.muted} />
              </Pressable>
            </View>
            {media.error ? <Text style={s.mediaError}>{media.error}</Text> : null}
          </Section>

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
            </>
          )}

          {error && (
            <View style={s.error} accessibilityLiveRegion="polite">
              <Text style={s.errorText}>{error}</Text>
            </View>
          )}

          <Pressable
            onPress={mode === 'project' ? addVisit : save}
            disabled={saving || (mode === 'project' && !project)}
            accessibilityRole="button"
            style={[s.primary, (saving || (mode === 'project' && !project)) && { opacity: 0.45 }]}
          >
            {saving
              ? <ActivityIndicator color={theme.onAccent} />
              : <Text style={s.primaryLabel}>
                  {mode === 'project'
                    ? project ? 'Add this session' : 'Pick a project'
                    : 'Save climb'}
                </Text>}
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>

      <VenuePicker
        visible={pickingVenue}
        selectedId={venue?.id ?? null}
        onPick={v => { setVenue(v ? { id: v.id, name: v.name } : null); setPickingVenue(false); }}
        onClose={() => setPickingVenue(false)}
      />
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
  // flexGrow rather than flex, with a floor: rope offers seven modifiers and
  // they have to wrap onto a second line rather than squeeze to nothing.
  modBtn: { flexGrow: 1, minWidth: 44, minHeight: 32, borderRadius: 8, borderWidth: 1, alignItems: 'center', justifyContent: 'center' } as ViewStyle,

  result: { flex: 1, paddingVertical: 11, borderRadius: 9, borderWidth: 1, alignItems: 'center' } as ViewStyle,
  resultLabel: { fontSize: 13, fontWeight: '600' } as TextStyle,

  projectRow: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    backgroundColor: t.surface, borderWidth: 1, borderColor: t.line,
    borderRadius: 10, paddingHorizontal: 12, paddingVertical: 11,
  } as ViewStyle,
  projectName: { color: t.text, fontSize: 14, fontWeight: '600' } as TextStyle,
  projectMeta: { color: t.muted, fontSize: 11, marginTop: 2 } as TextStyle,
  projectGrade: { fontFamily: MONO, fontSize: 14, fontWeight: '700', color: t.accent } as TextStyle,
  change: { color: t.accent, fontSize: 12, fontWeight: '700' } as TextStyle,
  empty: { color: t.muted, fontSize: 13, lineHeight: 19 } as TextStyle,
  visitRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: t.line,
  } as ViewStyle,
  visitDate: { fontFamily: MONO, fontSize: 12, color: t.body } as TextStyle,
  visitMeta: { fontSize: 12, color: t.muted } as TextStyle,

  smallChip: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 7, borderWidth: 1 } as ViewStyle,
  smallChipLabel: { fontSize: 11, fontWeight: '600' } as TextStyle,
  tag: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 14, borderWidth: 1 } as ViewStyle,
  hold: { width: 30, height: 30, borderRadius: 15 } as ViewStyle,

  venue: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    backgroundColor: t.surface, borderWidth: 1, borderColor: t.line, borderRadius: 9,
    paddingHorizontal: 11, paddingVertical: 11,
  } as ViewStyle,
  venueValue: { flex: 1, minWidth: 0, color: t.text, fontSize: 13 } as TextStyle,
  input: {
    backgroundColor: t.surface, borderWidth: 1, borderColor: t.line, borderRadius: 9,
    paddingHorizontal: 11, paddingVertical: 10, fontSize: 13, color: t.text,
  } as TextStyle,

  error: { backgroundColor: t.surface, borderWidth: 1, borderColor: t.accent, borderRadius: 10, padding: 12 } as ViewStyle,
  errorText: { color: t.text, fontSize: 13, lineHeight: 18 } as TextStyle,
  mediaError: { color: t.muted, fontSize: 12, marginTop: 8 } as TextStyle,

  mediaRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 } as ViewStyle,
  thumb: { width: 64, height: 64, borderRadius: 10, overflow: 'hidden', backgroundColor: t.surface } as ViewStyle,
  thumbImage: { width: '100%' as const, height: '100%' as const } as ImageStyle,
  // Bottom-left, so it never sits under the clear button.
  thumbBadge: {
    position: 'absolute', left: 4, bottom: 4, width: 18, height: 18, borderRadius: 9,
    backgroundColor: t.accent, alignItems: 'center', justifyContent: 'center',
  } as ViewStyle,
  thumbClear: {
    position: 'absolute', right: 3, top: 3, width: 18, height: 18, borderRadius: 9,
    backgroundColor: t.accent, alignItems: 'center', justifyContent: 'center',
  } as ViewStyle,
  thumbAdd: {
    width: 64, height: 64, borderRadius: 10, borderWidth: 1, borderColor: t.line,
    borderStyle: 'dashed', alignItems: 'center', justifyContent: 'center',
  } as ViewStyle,
  primary: { borderRadius: 11, paddingVertical: 14, backgroundColor: t.accent, alignItems: 'center' } as ViewStyle,
  primaryLabel: { color: t.onAccent, fontSize: 14, fontWeight: '700' } as TextStyle,
});
