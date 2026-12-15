/**
 * Pick a gym or crag.
 *
 * A sheet rather than a route, so the screen underneath keeps whatever was
 * half-typed into it. Every caller treats the answer as optional: climbing
 * somewhere you cannot be bothered to name is still climbing, so "No gym"
 * is a first-class choice and not a failure to choose.
 */
import React, { useMemo, useState } from 'react';
import {
  View, Text, TextInput, Pressable, Modal, FlatList, StyleSheet,
  ActivityIndicator, type ViewStyle, type TextStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import { useTheme } from './theme-context.tsx';
import { useVenues } from './use-venues.ts';
import { matchesVenue, normaliseVenueName, sameVenueName, type Venue, type VenueKind } from './venues.ts';

const MONO = 'monospace';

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
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<VenueKind>('gym');
  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);

  const s = StyleSheet.create(styles(theme));

  const matches = useMemo(
    () => venues.filter(v => matchesVenue(v, query)),
    [venues, query],
  );

  // Offer to add only what is not already there, so the list cannot grow a
  // second "TRC Durham" through this screen.
  const typed = normaliseVenueName(query);
  const canAdd = typed.length >= 2 && !venues.some(v => sameVenueName(v.name, typed));

  const create = async () => {
    setAdding(true);
    setAddError(null);
    try {
      const venue = await add(typed, kind);
      onPick(venue);
      setQuery('');
    } catch (err) {
      setAddError(err instanceof Error ? err.message : 'Could not add that one.');
    } finally {
      setAdding(false);
    }
  };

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

        <TextInput
          value={query}
          onChangeText={t => { setQuery(t); setAddError(null); }}
          placeholder="Search, or type a new name"
          placeholderTextColor={theme.muted}
          style={s.input}
          autoCapitalize="words"
          autoCorrect={false}
          accessibilityLabel="Search venues"
        />

        {addError && (
          <View style={s.error} accessibilityLiveRegion="polite">
            <Text style={s.errorText}>{addError}</Text>
          </View>
        )}
        {error && !addError && (
          <View style={s.error} accessibilityLiveRegion="polite">
            <Text style={s.errorText}>{error}</Text>
          </View>
        )}

        {canAdd && (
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
            <Pressable onPress={create} disabled={adding} accessibilityRole="button" style={s.add}>
              {adding
                ? <ActivityIndicator color={theme.onAccent} />
                : <Text style={s.addLabel}>Add “{typed}”</Text>}
            </Pressable>
          </View>
        )}

        <FlatList
          data={matches}
          keyExtractor={v => v.id}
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
          ListFooterComponent={loading ? <ActivityIndicator color={theme.accent} style={{ marginTop: 14 }} /> : null}
          renderItem={({ item }) => {
            const on = item.id === selectedId;
            return (
              <Pressable onPress={() => onPick(item)} accessibilityRole="button" style={s.row}>
                <Ionicons
                  name={on ? 'radio-button-on' : 'radio-button-off'}
                  size={16}
                  color={on ? theme.accent : theme.muted}
                />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={s.rowName} numberOfLines={1}>{item.name}</Text>
                  {!!item.address && <Text style={s.rowMeta} numberOfLines={1}>{item.address}</Text>}
                </View>
                <Text style={s.rowKind}>{item.kind === 'crag' ? 'CRAG' : 'GYM'}</Text>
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
