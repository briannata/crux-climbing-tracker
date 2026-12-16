/**
 * Everything you have logged, newest first, grouped by the day it happened.
 *
 * The day is the unit that matters in a logbook: you remember "that Tuesday
 * at the Depot", not climb #412. Each heading carries the day's volume and
 * its hardest send so the list can be skimmed without opening anything.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  View, Text, Pressable, SectionList, StyleSheet, ActivityIndicator,
  RefreshControl, type ViewStyle, type TextStyle, type ImageStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';

import { useTheme } from '@/src/theme-context';
import { useClimbs } from '@/src/use-climbs';
import { formatGrade } from '@/src/grades';
import { byDay, withinLens, prettyDay, type ClimbRow, type Lens } from '@/src/stats';
import { useAllMedia, useOrphanSweep } from '@/src/use-media';
import { useAuth } from '@/src/auth-context';
import {
  nextVisibility, cleanVisibility, VISIBILITY_ICON, AUDIENCE_LABEL,
  type Visibility,
} from '@/src/public-profile';
import type { MediaRow } from '@/src/media';

const MONO = 'monospace';
const LENSES: [Lens, string][] = [['all', 'All'], ['boulder', 'Boulder'], ['rope', 'Rope']];

const DISCIPLINE_LABEL: Record<string, string> = {
  boulder: 'Boulder', top_rope: 'Top rope', lead: 'Lead',
};

export default function HistoryScreen() {
  const router = useRouter();
  const { theme } = useTheme();
  const { rows, error, refreshing, capped, reload } = useClimbs();
  const { api } = useAuth();

  // Kept here rather than in the row so a change survives the list
  // re-rendering, and so one tap does not wait on a round trip before it
  // shows. The database is still the truth; this is the optimism on top.
  const [overrides, setOverrides] = useState<Record<string, Visibility>>({});

  const changeVisibility = async (id: string, next: Visibility) => {
    setOverrides(o => ({ ...o, [id]: next }));
    try {
      const changed = await api.update('climbs', { id: `eq.${id}` }, { visibility: next });
      // RLS turns a forbidden update into a no-op rather than an error, so
      // an empty result means it did not happen.
      if (!Array.isArray(changed) || changed.length === 0) throw new Error('not updated');
    } catch {
      setOverrides(o => {
        const { [id]: _dropped, ...rest } = o;
        return rest;
      });
    }
  };
  const media = useAllMedia();

  // Files the database no longer claims: a crash between copying a file and
  // writing its row, or a climb deleted on another phone so the rows
  // cascaded away while this one kept the bytes. Invisible either way, so
  // it is swept here rather than asked about. Once per visit, best effort.
  const sweep = useOrphanSweep();
  const swept = useRef(false);
  useEffect(() => {
    if (swept.current) return;
    swept.current = true;
    void sweep().catch(() => {});
  }, [sweep]);
  const [lens, setLens] = useState<Lens>('all');

  const s = StyleSheet.create(styles(theme));

  const sections = useMemo(() => {
    if (!rows) return [];
    return byDay(withinLens(rows, lens)).map(g => ({
      title: prettyDay(g.day),
      climbs: g.climbs,
      hardest: g.hardestLabel,
      data: g.rows,
    }));
  }, [rows, lens]);

  return (
    <SafeAreaView style={s.screen} edges={['top']}>
      <View style={s.bar}>
        <Pressable onPress={() => router.back()} accessibilityRole="button" hitSlop={10} style={s.back}>
          <Ionicons name="chevron-back" size={18} color={theme.accent} />
          <Text style={s.backLabel}>Stats</Text>
        </Pressable>
        <Text style={s.barTitle}>History</Text>
        <View style={{ width: 54 }} />
      </View>

      <View style={s.segmented}>
        {LENSES.map(([key, label]) => {
          const on = lens === key;
          return (
            <Pressable
              key={key}
              onPress={() => setLens(key)}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              style={[s.segment, on && { backgroundColor: theme.accent }]}
            >
              <Text style={[s.segmentLabel, { color: on ? theme.onAccent : theme.body }]}>{label}</Text>
            </Pressable>
          );
        })}
      </View>

      {rows === null ? (
        <View style={s.centre}><ActivityIndicator color={theme.accent} /></View>
      ) : (
        <SectionList
          sections={sections}
          keyExtractor={item => item.id}
          stickySectionHeadersEnabled={false}
          contentContainerStyle={{ paddingBottom: 28, paddingTop: 4 }}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={reload} tintColor={theme.accent} />
          }
          ListHeaderComponent={
            error ? (
              <View style={s.error} accessibilityLiveRegion="polite">
                <Text style={s.errorText}>{error}</Text>
              </View>
            ) : null
          }
          ListFooterComponent={
            capped ? (
              <Text style={s.note}>Showing your most recent 2,000 climbs.</Text>
            ) : null
          }
          renderSectionHeader={({ section }) => (
            <View style={s.dayHead}>
              <Text style={s.dayTitle}>{section.title}</Text>
              <Text style={s.dayMeta}>
                {section.climbs} climb{section.climbs === 1 ? '' : 's'}
                {section.hardest !== '—' ? `  ·  ${section.hardest}` : ''}
              </Text>
            </View>
          )}
          renderItem={({ item }) => (
            <Row
              theme={theme}
              climb={item}
              media={media.byClimb.get(item.id) ?? []}
              uriFor={media.uriFor}
              visibility={overrides[item.id] ?? cleanVisibility(item.visibility)}
              onCycleVisibility={next => void changeVisibility(item.id, next)}
            />
          )}
        />
      )}
    </SafeAreaView>
  );
}

function Row({ theme, climb, media, uriFor, visibility, onCycleVisibility }: {
  theme: ReturnType<typeof useTheme>['theme'];
  climb: ClimbRow;
  media: MediaRow[];
  uriFor: (name: string) => string;
  visibility: Visibility;
  onCycleVisibility: (next: Visibility) => void;
}) {
  const s = StyleSheet.create(styles(theme));
  const n = climb.count > 0 ? climb.count : 1;
  const detail = [
    climb.route_name,
    DISCIPLINE_LABEL[climb.discipline],
    n > 1 ? `×${n}` : null,
    climb.attempts ? `${climb.attempts} attempt${climb.attempts === 1 ? '' : 's'}` : null,
  ].filter(Boolean).join('  ·  ');

  return (
    <View style={s.row}>
      {/* Unsent climbs are drawn as outlines. At a glance the solid blocks
          are what you did and the hollow ones are what you are still on. */}
      <View style={[s.gradeChip, climb.sent ? { backgroundColor: theme.accent } : { borderColor: theme.accent, borderWidth: 1 }]}>
        <Text style={[s.gradeText, { color: climb.sent ? theme.onAccent : theme.accent }]}>
          {formatGrade(climb.grade_base, climb.grade_mod)}
        </Text>
      </View>
      <View style={{ flex: 1 }}>
        <Text style={s.rowTitle} numberOfLines={1}>
          {climb.sent ? 'Sent' : 'Working'}
          {climb.starred ? '  ★' : ''}
        </Text>
        {!!detail && <Text style={s.rowMeta} numberOfLines={1}>{detail}</Text>}
        {media.length > 0 && (
          <View style={s.shots}>
            {media.map(m => (
              <View key={m.id} style={s.shot}>
                <Image
                  source={{ uri: uriFor(m.local_name!) }}
                  style={s.shotImage}
                  contentFit="cover"
                  accessibilityLabel={m.kind === 'video' ? 'Video of this climb' : 'Photo of this climb'}
                />
                {m.kind === 'video' ? (
                  <View style={s.shotBadge}>
                    <Ionicons name="play" size={9} color={theme.onAccent} />
                  </View>
                ) : null}
              </View>
            ))}
          </View>
        )}
      </View>
      {/* One tap cycles. Three states and the current one always on screen
          beats a menu that covers the list you are deciding about. */}
      <Pressable
        onPress={() => onCycleVisibility(nextVisibility(visibility))}
        accessibilityRole="button"
        accessibilityLabel={`Visible to ${AUDIENCE_LABEL[visibility]}. Change to ${AUDIENCE_LABEL[nextVisibility(visibility)]}.`}
        hitSlop={8}
        style={s.visBtn}
      >
        <Ionicons
          name={VISIBILITY_ICON[visibility] as never}
          size={14}
          color={visibility === 'public' ? theme.accent : theme.muted}
        />
      </Pressable>
    </View>
  );
}

const styles = (t: ReturnType<typeof useTheme>['theme']) => ({
  screen: { flex: 1, backgroundColor: t.bg, paddingHorizontal: 18 } as ViewStyle,
  centre: { flex: 1, alignItems: 'center', justifyContent: 'center' } as ViewStyle,

  bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 12 } as ViewStyle,
  back: { flexDirection: 'row', alignItems: 'center', gap: 1, width: 54 } as ViewStyle,
  backLabel: { color: t.accent, fontSize: 13, fontWeight: '600' } as TextStyle,
  barTitle: { color: t.text, fontSize: 15, fontWeight: '600' } as TextStyle,

  segmented: { flexDirection: 'row', backgroundColor: t.surface, borderWidth: 1, borderColor: t.line, borderRadius: 10, padding: 3, gap: 3, marginBottom: 6 } as ViewStyle,
  segment: { flex: 1, paddingVertical: 7, borderRadius: 7, alignItems: 'center' } as ViewStyle,
  segmentLabel: { fontSize: 12, fontWeight: '600' } as TextStyle,

  dayHead: { paddingTop: 16, paddingBottom: 7 } as ViewStyle,
  dayTitle: { color: t.text, fontSize: 14, fontWeight: '700' } as TextStyle,
  dayMeta: { fontFamily: MONO, fontSize: 10, letterSpacing: 0.8, color: t.muted, marginTop: 2 } as TextStyle,

  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 11, paddingVertical: 7 } as ViewStyle,

  visBtn: { paddingTop: 3, paddingLeft: 2 } as ViewStyle,

  shots: { flexDirection: 'row', flexWrap: 'wrap', gap: 5, marginTop: 6 } as ViewStyle,
  shot: { width: 46, height: 46, borderRadius: 7, overflow: 'hidden', backgroundColor: t.surface } as ViewStyle,
  shotImage: { width: '100%' as const, height: '100%' as const } as ImageStyle,
  shotBadge: {
    position: 'absolute', left: 3, bottom: 3, width: 15, height: 15, borderRadius: 8,
    backgroundColor: t.accent, alignItems: 'center', justifyContent: 'center',
  } as ViewStyle,
  gradeChip: { minWidth: 48, paddingHorizontal: 8, paddingVertical: 6, borderRadius: 7, alignItems: 'center' } as ViewStyle,
  gradeText: { fontFamily: MONO, fontSize: 12, fontWeight: '700' } as TextStyle,
  rowTitle: { color: t.text, fontSize: 13, fontWeight: '600' } as TextStyle,
  rowMeta: { color: t.muted, fontSize: 11, marginTop: 1 } as TextStyle,

  error: { backgroundColor: t.surface, borderWidth: 1, borderColor: t.accent, borderRadius: 10, padding: 12, marginTop: 8 } as ViewStyle,
  errorText: { color: t.text, fontSize: 13 } as TextStyle,
  note: { color: t.muted, fontSize: 11, marginTop: 18 } as TextStyle,
});
