/**
 * Pick a gym or crag.
 *
 * A sheet rather than a route, so the screen underneath keeps whatever was
 * half-typed into it. Every caller treats the answer as optional: climbing
 * somewhere you cannot be bothered to name is still climbing, so "No gym"
 * is a first-class choice and not a failure to choose.
 *
 * Three sources, in the order they can be trusted:
 *
 *   1. Crux's own venues, ranked by distance when the phone knows where it
 *      is. These are instant, work with no signal, and are the gyms you
 *      and everyone else here actually climb at.
 *   2. "Are you near X?" — a question, never an assumption. A first fix
 *      indoors can be a few hundred metres out, so the app offers and the
 *      climber decides.
 *   3. OpenStreetMap, for everything not in Crux yet. Picking one adds it
 *      to the shared registry with its coordinates, which is how (1) gets
 *      better over time.
 *
 * None of the network parts are load-bearing. Both services are volunteer
 * run; when they are down the picker is exactly what it was before.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View, Text, TextInput, Pressable, Modal, FlatList, StyleSheet,
  ActivityIndicator, type ViewStyle, type TextStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import { useTheme } from './theme-context.tsx';
import { useVenues } from './use-venues.ts';
import { useLocation } from './use-location.ts';
import { searchPlaces, climbingNear, type Place } from './places.ts';
import { located, byDistance, atVenue, formatDistance, type Point } from './geo.ts';
import {
  matchesVenue, normaliseVenueName, sameVenueName, type Venue, type VenueKind,
} from './venues.ts';

const MONO = 'monospace';

/** Long enough that a search is not fired off on every keystroke. */
const TYPING_PAUSE = 350;

export function VenuePicker({
  visible, selectedId, onPick, onClose,
}: {
  visible: boolean;
  selectedId: string | null;
  /** null clears the venue. */
  onPick: (venue: Venue | null) => void;
  onClose: () => void;
}) {
  const { theme } = useTheme();
  const { venues, loading, error, add } = useVenues();
  const { state: locationState, point, request: requestLocation } = useLocation();

  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<VenueKind>('gym');
  const [busy, setBusy] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);
  const [found, setFound] = useState<Place[]>([]);
  const [searching, setSearching] = useState(false);
  const [nearby, setNearby] = useState<Place[]>([]);
  const [dismissedPrompt, setDismissedPrompt] = useState(false);

  const s = StyleSheet.create(styles(theme));

  // ── where you are ────────────────────────────────────────────────────
  // Asked once, when the sheet opens, because that is the moment it pays
  // for itself. Declining costs nothing and is not asked about again.
  useEffect(() => {
    if (!visible) return;
    void requestLocation();
  }, [visible, requestLocation]);

  const withCoords = useMemo(() => located(venues), [venues]);
  const here = useMemo(
    () => (point ? atVenue(withCoords, point) : null),
    [withCoords, point],
  );

  // Climbing gyms around here that Crux has never heard of. Best effort:
  // Overpass is often at capacity, and an empty answer is a fine answer.
  useEffect(() => {
    if (!visible || !point) return;
    const ctrl = new AbortController();
    climbingNear(point, ctrl.signal)
      .then(places => setNearby(places))
      .catch(() => { /* offline, or Overpass busy. Nothing to say. */ });
    return () => ctrl.abort();
  }, [visible, point]);

  /**
   * The suggestion, if there is one worth making: a gym you are standing
   * at. Crux's own first — it is already a venue — then the nearest
   * climbing gym from the map.
   */
  const suggestion: { name: string; take: () => void } | null = useMemo(() => {
    if (dismissedPrompt || selectedId) return null;
    if (here) return { name: here.name, take: () => onPick(here) };
    const [closest] = nearby;
    if (closest && point) {
      const km = byDistance(
        [{ id: '', kind: closest.kind, name: closest.name, address: null, lat: closest.lat, lng: closest.lng }],
        point,
      )[0].km;
      if (km <= 1.2) return { name: closest.name, take: () => void take(closest) };
    }
    return null;
    // `take` is stable enough for this: it only reads refs and setState.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dismissedPrompt, selectedId, here, nearby, point, onPick]);

  // ── searching ────────────────────────────────────────────────────────
  const typed = normaliseVenueName(query);

  const mine = useMemo(() => {
    const matching = venues.filter(v => matchesVenue(v, query));
    if (!point) return matching.map(v => ({ venue: v, km: null as number | null }));
    // Ranked by distance where possible, with the unplaceable ones after.
    const ranked = byDistance(located(matching), point);
    const placed = new Set(ranked.map(v => v.id));
    return [
      ...ranked.map(v => ({ venue: v as Venue, km: v.km as number | null })),
      ...matching.filter(v => !placed.has(v.id)).map(v => ({ venue: v, km: null })),
    ];
  }, [venues, query, point]);

  useEffect(() => {
    if (typed.length < 3) { setFound([]); return; }
    const ctrl = new AbortController();
    const id = setTimeout(async () => {
      setSearching(true);
      try {
        setFound(await searchPlaces(typed, point, ctrl.signal));
      } catch {
        setFound([]);
      } finally {
        setSearching(false);
      }
    }, TYPING_PAUSE);
    return () => { ctrl.abort(); clearTimeout(id); };
  }, [typed, point]);

  // Anything already in Crux is not offered again from the map.
  const fromMap = useMemo(
    () => found.filter(p => !venues.some(v => sameVenueName(v.name, p.name))),
    [found, venues],
  );

  // ── choosing ─────────────────────────────────────────────────────────
  const take = useCallback(async (place: Place) => {
    setBusy(true);
    setAddError(null);
    try {
      onPick(await add(place.name, place.kind, {
        lat: place.lat, lng: place.lng, address: place.where,
      }));
      setQuery('');
    } catch (err) {
      setAddError(err instanceof Error ? err.message : 'Could not add that one.');
    } finally {
      setBusy(false);
    }
  }, [add, onPick]);

  const createByHand = async () => {
    setBusy(true);
    setAddError(null);
    try {
      onPick(await add(typed, kind));
      setQuery('');
    } catch (err) {
      setAddError(err instanceof Error ? err.message : 'Could not add that one.');
    } finally {
      setBusy(false);
    }
  };

  // Only offer a hand-typed venue once the map has had its say, so the
  // easy path is picking a real place rather than inventing a name.
  const canAddByHand =
    typed.length >= 2 &&
    !searching &&
    fromMap.length === 0 &&
    !venues.some(v => sameVenueName(v.name, typed));

  const rows = [
    ...mine.map(m => ({ key: `v:${m.venue.id}`, kind: 'venue' as const, ...m })),
    ...fromMap.map(p => ({ key: `p:${p.ref}`, kind: 'place' as const, place: p })),
  ];

  return (
    <Modal visible={visible} animationType="slide" transparent={false} onRequestClose={onClose}>
      <SafeAreaView style={s.screen}>
        <View style={s.bar}>
          <Pressable onPress={onClose} accessibilityRole="button" hitSlop={10}>
            <Text style={s.cancel}>Close</Text>
          </Pressable>
          <Text style={s.barTitle}>Where are you climbing?</Text>
          <View style={{ width: 40 }} />
        </View>

        {suggestion && (
          <View style={s.prompt}>
            <Text style={s.promptText} numberOfLines={2}>
              Are you near {suggestion.name}?
            </Text>
            <View style={s.promptRow}>
              <Pressable
                onPress={() => setDismissedPrompt(true)}
                accessibilityRole="button"
                style={[s.promptBtn, { borderColor: theme.line }]}
              >
                <Text style={[s.promptBtnLabel, { color: theme.body }]}>No</Text>
              </Pressable>
              <Pressable
                onPress={suggestion.take}
                accessibilityRole="button"
                style={[s.promptBtn, { backgroundColor: theme.accent, borderColor: theme.accent }]}
              >
                <Text style={[s.promptBtnLabel, { color: theme.onAccent }]}>Yes</Text>
              </Pressable>
            </View>
          </View>
        )}

        <TextInput
          value={query}
          onChangeText={t => { setQuery(t); setAddError(null); }}
          placeholder="Search for a gym or crag"
          placeholderTextColor={theme.muted}
          style={s.input}
          autoCapitalize="words"
          autoCorrect={false}
          accessibilityLabel="Search venues"
        />

        {(addError || error) && (
          <View style={s.error} accessibilityLiveRegion="polite">
            <Text style={s.errorText}>{addError ?? error}</Text>
          </View>
        )}

        {canAddByHand && (
          <View style={s.addBlock}>
            <View style={s.kindRow}>
              {(['gym', 'crag'] as VenueKind[]).map(k => {
                const on = kind === k;
                return (
                  <Pressable
                    key={k}
                    onPress={() => setKind(k)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: on }}
                    style={[s.kind, { borderColor: on ? theme.accent : theme.line, backgroundColor: on ? theme.accent : 'transparent' }]}
                  >
                    <Text style={[s.kindLabel, { color: on ? theme.onAccent : theme.body }]}>
                      {k === 'gym' ? 'Gym' : 'Crag'}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            <Pressable onPress={createByHand} disabled={busy} accessibilityRole="button" style={s.add}>
              {busy
                ? <ActivityIndicator color={theme.onAccent} />
                : <Text style={s.addLabel}>Add “{typed}” myself</Text>}
            </Pressable>
          </View>
        )}

        <FlatList
          data={rows}
          keyExtractor={r => r.key}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingBottom: 24 }}
          ListHeaderComponent={
            <Pressable onPress={() => onPick(null)} accessibilityRole="button" style={s.row}>
              <Ionicons
                name={selectedId === null ? 'radio-button-on' : 'radio-button-off'}
                size={16}
                color={selectedId === null ? theme.accent : theme.muted}
              />
              <Text style={s.rowName}>No gym</Text>
            </Pressable>
          }
          ListFooterComponent={
            <View>
              {(loading || searching) && (
                <ActivityIndicator color={theme.accent} style={{ marginTop: 14 }} />
              )}
              {/* OpenStreetMap is ODbL: using its data means crediting it. */}
              {(fromMap.length > 0 || nearby.length > 0) && (
                <Text style={s.credit}>Place data © OpenStreetMap contributors</Text>
              )}
            </View>
          }
          renderItem={({ item }) => {
            if (item.kind === 'venue') {
              const on = item.venue.id === selectedId;
              return (
                <Pressable onPress={() => onPick(item.venue)} accessibilityRole="button" style={s.row}>
                  <Ionicons
                    name={on ? 'radio-button-on' : 'radio-button-off'}
                    size={16}
                    color={on ? theme.accent : theme.muted}
                  />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={s.rowName} numberOfLines={1}>{item.venue.name}</Text>
                    {!!item.venue.address && (
                      <Text style={s.rowMeta} numberOfLines={1}>{item.venue.address}</Text>
                    )}
                  </View>
                  {item.km != null && <Text style={s.rowKind}>{formatDistance(item.km)}</Text>}
                </Pressable>
              );
            }
            const p = item.place;
            return (
              <Pressable onPress={() => void take(p)} disabled={busy} accessibilityRole="button" style={s.row}>
                <Ionicons name="add-circle-outline" size={16} color={theme.muted} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={s.rowName} numberOfLines={1}>{p.name}</Text>
                  <Text style={s.rowMeta} numberOfLines={1}>
                    {[p.category, p.where].filter(Boolean).join(' · ')}
                  </Text>
                </View>
                <Text style={s.rowKind}>{p.kind === 'crag' ? 'CRAG' : 'GYM'}</Text>
              </Pressable>
            );
          }}
        />
      </SafeAreaView>
    </Modal>
  );
}

/**
 * The row that opens the picker. Shared so the session screen and the log
 * form cannot drift into describing the same choice two different ways.
 */
export function VenueField({
  name, onPress, label = 'Gym',
}: {
  name: string | null;
  onPress: () => void;
  label?: string;
}) {
  const { theme } = useTheme();
  const s = StyleSheet.create(styles(theme));
  return (
    <View>
      <Text style={s.fieldLabel}>{label}</Text>
      <Pressable onPress={onPress} accessibilityRole="button" style={s.field}>
        <Ionicons name="location-outline" size={15} color={theme.muted} />
        <Text style={[s.fieldValue, !name && { color: theme.muted }]} numberOfLines={1}>
          {name ?? 'Not set'}
        </Text>
        <Ionicons name="chevron-forward" size={14} color={theme.muted} />
      </Pressable>
    </View>
  );
}

const styles = (t: ReturnType<typeof useTheme>['theme']) => ({
  screen: { flex: 1, backgroundColor: t.bg, paddingHorizontal: 18 } as ViewStyle,
  bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 14 } as ViewStyle,
  barTitle: { color: t.text, fontSize: 15, fontWeight: '600' } as TextStyle,
  cancel: { color: t.muted, fontSize: 13, width: 40 } as TextStyle,

  prompt: {
    backgroundColor: t.surface, borderWidth: 1, borderColor: t.accent,
    borderRadius: 11, padding: 13, gap: 10, marginBottom: 10,
  } as ViewStyle,
  promptText: { color: t.text, fontSize: 15, fontWeight: '600' } as TextStyle,
  promptRow: { flexDirection: 'row', gap: 8 } as ViewStyle,
  promptBtn: { flex: 1, paddingVertical: 9, borderRadius: 8, borderWidth: 1, alignItems: 'center' } as ViewStyle,
  promptBtnLabel: { fontSize: 13, fontWeight: '700' } as TextStyle,

  input: {
    backgroundColor: t.surface, borderWidth: 1, borderColor: t.line, borderRadius: 9,
    paddingHorizontal: 11, paddingVertical: 10, fontSize: 13, color: t.text,
  } as TextStyle,

  addBlock: { marginTop: 10, gap: 8 } as ViewStyle,
  kindRow: { flexDirection: 'row', gap: 6 } as ViewStyle,
  kind: { flex: 1, paddingVertical: 8, borderRadius: 8, borderWidth: 1, alignItems: 'center' } as ViewStyle,
  kindLabel: { fontSize: 12, fontWeight: '600' } as TextStyle,
  add: { backgroundColor: t.accent, borderRadius: 9, paddingVertical: 12, alignItems: 'center' } as ViewStyle,
  addLabel: { color: t.onAccent, fontSize: 13, fontWeight: '700' } as TextStyle,

  row: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: t.line,
  } as ViewStyle,
  rowName: { color: t.text, fontSize: 14 } as TextStyle,
  rowMeta: { color: t.muted, fontSize: 11, marginTop: 1 } as TextStyle,
  rowKind: { fontFamily: MONO, fontSize: 9, color: t.muted } as TextStyle,
  credit: { fontFamily: MONO, fontSize: 9, color: t.muted, marginTop: 14, textAlign: 'center' } as TextStyle,

  fieldLabel: {
    fontFamily: MONO, fontSize: 10, letterSpacing: 1.6, textTransform: 'uppercase',
    color: t.muted, marginBottom: 6,
  } as TextStyle,
  field: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    backgroundColor: t.surface, borderWidth: 1, borderColor: t.line, borderRadius: 9,
    paddingHorizontal: 11, paddingVertical: 11,
  } as ViewStyle,
  fieldValue: { flex: 1, minWidth: 0, color: t.text, fontSize: 13 } as TextStyle,

  error: { backgroundColor: t.surface, borderWidth: 1, borderColor: t.accent, borderRadius: 10, padding: 12, marginTop: 10 } as ViewStyle,
  errorText: { color: t.text, fontSize: 13 } as TextStyle,
});
