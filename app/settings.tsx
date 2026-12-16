/**
 * Settings.
 *
 * The palette is the whole point of this screen. Every colour in the app is
 * derived from it — background, ink, accent, and the grade ramp on the
 * pyramid — so changing it here repaints everything at once, including this
 * screen while you are looking at it. That is the preview: there is no
 * separate swatch to squint at, because the app itself is the swatch.
 *
 * Changes apply on the spot and save in the background. A palette is not a
 * form: making someone pick a colour, press Save, and then go and look is a
 * worse way to find out they do not like it.
 */
import React, { useState } from 'react';
import {
  View, Text, TextInput, Pressable, ScrollView, StyleSheet, ActivityIndicator,
  type ViewStyle, type TextStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { useTheme } from '../src/theme-context.tsx';
import { useSettings, usePrivacy } from '../src/use-settings.ts';
import { SECTIONS, AUDIENCES, AUDIENCE_LABEL, audienceOf } from '../src/public-profile.ts';
import { isDefaultPalette, samePalette, SCHEMES, SCHEME_LABEL } from '../src/settings.ts';
import { parseCoolorsUrl, DEFAULT_PALETTE } from '../src/theme.ts';

const MONO = 'monospace';

export default function SettingsScreen() {
  const router = useRouter();
  const { theme, scheme } = useTheme();
  const { palette, preference, choosePalette, chooseScheme, saving, error } = useSettings();
  const privacy = usePrivacy();
  const [url, setUrl] = useState('');
  const [problem, setProblem] = useState<string | null>(null);

  const s = StyleSheet.create(styles(theme));

  const apply = () => {
    const stops = parseCoolorsUrl(url);
    if (!stops) {
      // Named rather than vague: the paste is nearly always a coolors link
      // with something small wrong, and "that is not a palette" does not
      // help anyone fix it.
      setProblem('That is not a coolors link. Open a palette on coolors.co and copy the address.');
      return;
    }
    setProblem(null);
    setUrl('');
    choosePalette(stops);
  };

  return (
    <SafeAreaView style={s.screen} edges={['top']}>
      <View style={s.bar}>
        <Pressable onPress={() => router.back()} accessibilityRole="button" hitSlop={10} style={s.back}>
          <Ionicons name="chevron-back" size={18} color={theme.accent} />
          <Text style={s.backLabel}>Profile</Text>
        </Pressable>
        <Text style={s.barTitle}>Settings</Text>
        <View style={{ width: 58, alignItems: 'flex-end' }}>
          {saving ? <ActivityIndicator size="small" color={theme.muted} /> : null}
        </View>
      </View>

      <ScrollView contentContainerStyle={{ paddingBottom: 36, gap: 26 }} keyboardShouldPersistTaps="handled">
        <View>
          <Text style={s.label}>Appearance</Text>
          <View style={s.segmented}>
            {SCHEMES.map(option => {
              const on = preference === option;
              return (
                <Pressable
                  key={option}
                  onPress={() => chooseScheme(option)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                  style={[s.segment, on && { backgroundColor: theme.accent }]}
                >
                  <Text style={[s.segmentLabel, { color: on ? theme.onAccent : theme.body }]}>
                    {SCHEME_LABEL[option]}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          {preference === 'system' ? (
            <Text style={s.hint}>Following your phone, which is {scheme} right now.</Text>
          ) : null}
        </View>

        <View>
          <Text style={s.label}>Who sees your profile</Text>
          {/* Enforced in the database, not here. public_profiles nulls each
              section before it leaves Postgres, so these controls change
              what exists in the response rather than what the app draws. */}
          {SECTIONS.map(section => {
            const current = audienceOf(privacy.privacy, section.key);
            return (
              <View key={section.key} style={s.privacyRow}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={s.privacyName}>{section.label}</Text>
                  <Text style={s.privacyDetail}>{section.detail}</Text>
                </View>
                <View style={s.audience}>
                  {AUDIENCES.map(option => {
                    const on = current === option;
                    return (
                      <Pressable
                        key={option}
                        onPress={() => void privacy.choose(section.key, option)}
                        accessibilityRole="button"
                        accessibilityState={{ selected: on }}
                        accessibilityLabel={`${section.label}: ${AUDIENCE_LABEL[option]}`}
                        style={[s.audienceOption, on && { backgroundColor: theme.accent }]}
                      >
                        <Text style={[s.audienceLabel, { color: on ? theme.onAccent : theme.muted }]}>
                          {AUDIENCE_LABEL[option]}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            );
          })}
          <View style={s.privacyRow}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={s.privacyName}>New climbs</Text>
              <Text style={s.privacyDetail}>What each climb starts as</Text>
            </View>
            <View style={s.audience}>
              {AUDIENCES.map(option => {
                const on = privacy.defaultVisibility === option;
                return (
                  <Pressable
                    key={option}
                    onPress={() => void privacy.chooseDefaultVisibility(option)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: on }}
                    accessibilityLabel={`New climbs: ${AUDIENCE_LABEL[option]}`}
                    style={[s.audienceOption, on && { backgroundColor: theme.accent }]}
                  >
                    <Text style={[s.audienceLabel, { color: on ? theme.onAccent : theme.muted }]}>
                      {AUDIENCE_LABEL[option]}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          {/* Friends are stored and honoured as private until the follows
              table exists, which is the safe direction to be wrong in.
              Changing "New climbs" never touches a climb already logged. */}
          <Text style={s.hint}>
            Friends shows nothing to anyone but you for now. Changing what new climbs start as leaves the ones you have already logged alone.
          </Text>
          {privacy.error ? <Text style={s.problem}>{privacy.error}</Text> : null}
        </View>

        <View>
          <Text style={s.label}>Palette</Text>
          {/* Sorted the way buildTheme sorts them, so the strip reads the
              same way the app does: ground on one end, ink on the other. */}
          <View style={s.strip}>
            {palette.map((hex, i) => (
              <View
                key={`${hex}-${i}`}
                style={[s.stop, { backgroundColor: `#${hex}` }]}
                accessibilityLabel={`Colour ${i + 1}, hash ${hex}`}
              />
            ))}
          </View>
          <View style={s.hexRow}>
            {palette.map((hex, i) => (
              <Text key={`${hex}-${i}`} style={s.hex}>{hex}</Text>
            ))}
          </View>

          <View style={s.pasteRow}>
            <TextInput
              value={url}
              onChangeText={text => { setUrl(text); setProblem(null); }}
              onSubmitEditing={apply}
              placeholder="coolors.co/..."
              placeholderTextColor={theme.muted}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              returnKeyType="done"
              style={s.input}
              accessibilityLabel="Coolors palette link"
            />
            <Pressable
              onPress={apply}
              disabled={url.trim() === ''}
              accessibilityRole="button"
              style={[s.apply, url.trim() === '' && { opacity: 0.4 }]}
            >
              <Text style={s.applyLabel}>Use</Text>
            </Pressable>
          </View>
          {problem ? <Text style={s.problem}>{problem}</Text> : null}

          <View style={s.presets}>
            {PRESETS.map(preset => {
              const on = samePalette(palette, preset.stops);
              return (
                <Pressable
                  key={preset.name}
                  onPress={() => choosePalette(preset.stops)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                  accessibilityLabel={preset.name}
                  style={[s.preset, on && { borderColor: theme.accent }]}
                >
                  <View style={s.presetStrip}>
                    {preset.stops.map((hex, i) => (
                      <View key={i} style={[s.presetStop, { backgroundColor: `#${hex}` }]} />
                    ))}
                  </View>
                  <Text style={s.presetName}>{preset.name}</Text>
                </Pressable>
              );
            })}
          </View>

          {!isDefaultPalette(palette) ? (
            <Pressable onPress={() => choosePalette(DEFAULT_PALETTE)} accessibilityRole="button" style={s.reset}>
              <Text style={s.resetLabel}>Back to the original</Text>
            </Pressable>
          ) : null}
        </View>

        {error ? (
          <View style={s.error} accessibilityLiveRegion="polite">
            <Text style={s.errorText}>{error}</Text>
          </View>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

/**
 * A few to start from, so the screen is usable without leaving the app to
 * go and find a link. Each is a real coolors palette, and the app derives
 * everything else — nothing here is a hand-picked background or ink.
 */
const PRESETS: { name: string; stops: string[] }[] = [
  { name: 'Original', stops: DEFAULT_PALETTE },
  { name: 'Chalk', stops: ['f8f9fa', 'dee2e6', 'adb5bd', '495057', '212529'] },
  { name: 'Granite', stops: ['edf2f4', '8d99ae', '2b2d42', 'ef233c', 'd90429'] },
  { name: 'Sandstone', stops: ['fec89a', 'f9dcc4', 'd4a373', 'a5714a', '6b4423'] },
  { name: 'Alpine', stops: ['caf0f8', '90e0ef', '00b4d8', '0077b6', '03045e'] },
];

const styles = (t: ReturnType<typeof useTheme>['theme']) => ({
  screen: { flex: 1, backgroundColor: t.bg, paddingHorizontal: 18 } as ViewStyle,
  bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 14 } as ViewStyle,
  back: { flexDirection: 'row', alignItems: 'center', width: 58 } as ViewStyle,
  backLabel: { color: t.accent, fontSize: 13 } as TextStyle,
  barTitle: { color: t.text, fontSize: 15, fontWeight: '600' } as TextStyle,

  label: {
    fontFamily: MONO, fontSize: 10, letterSpacing: 1.6, textTransform: 'uppercase',
    color: t.muted, marginBottom: 8,
  } as TextStyle,
  hint: { fontFamily: MONO, fontSize: 11, color: t.muted, marginTop: 8 } as TextStyle,

  segmented: { flexDirection: 'row', backgroundColor: t.surface, borderRadius: 10, padding: 3, gap: 3 } as ViewStyle,
  segment: { flex: 1, paddingVertical: 9, borderRadius: 8, alignItems: 'center' } as ViewStyle,
  segmentLabel: { fontSize: 13, fontWeight: '600' } as TextStyle,

  // One bar, not five swatches: the palette is a continuum and the grade
  // ramp reads it as one.
  strip: { flexDirection: 'row', height: 54, borderRadius: 10, overflow: 'hidden' } as ViewStyle,
  stop: { flex: 1 } as ViewStyle,
  hexRow: { flexDirection: 'row', marginTop: 6 } as ViewStyle,
  hex: { flex: 1, fontFamily: MONO, fontSize: 9, color: t.muted, textAlign: 'center' } as TextStyle,

  pasteRow: { flexDirection: 'row', gap: 8, marginTop: 14 } as ViewStyle,
  input: {
    flex: 1, minWidth: 0, backgroundColor: t.surface, borderWidth: 1, borderColor: t.line,
    borderRadius: 9, paddingHorizontal: 11, paddingVertical: 10, fontSize: 13, color: t.text,
  } as TextStyle,
  apply: { paddingHorizontal: 18, borderRadius: 9, backgroundColor: t.accent, alignItems: 'center', justifyContent: 'center' } as ViewStyle,
  applyLabel: { color: t.onAccent, fontSize: 13, fontWeight: '700' } as TextStyle,
  problem: { fontSize: 12, color: t.body, marginTop: 8, lineHeight: 17 } as TextStyle,

  privacyRow: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    borderTopWidth: 1, borderTopColor: t.line, paddingVertical: 11,
  } as ViewStyle,
  privacyName: { color: t.text, fontSize: 13, fontWeight: '600' } as TextStyle,
  privacyDetail: { fontFamily: MONO, fontSize: 10, color: t.muted, marginTop: 2 } as TextStyle,
  audience: { flexDirection: 'row', backgroundColor: t.surface, borderRadius: 8, padding: 2, gap: 2 } as ViewStyle,
  audienceOption: { paddingHorizontal: 8, paddingVertical: 5, borderRadius: 6 } as ViewStyle,
  audienceLabel: { fontFamily: MONO, fontSize: 9, letterSpacing: 0.4 } as TextStyle,

  presets: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 16 } as ViewStyle,
  preset: {
    borderWidth: 1, borderColor: t.line, borderRadius: 9, padding: 6, gap: 5,
    width: 96, backgroundColor: t.surface,
  } as ViewStyle,
  presetStrip: { flexDirection: 'row', height: 20, borderRadius: 5, overflow: 'hidden' } as ViewStyle,
  presetStop: { flex: 1 } as ViewStyle,
  presetName: { fontFamily: MONO, fontSize: 10, color: t.body, textAlign: 'center' } as TextStyle,

  reset: { marginTop: 16, alignSelf: 'flex-start' } as ViewStyle,
  resetLabel: { color: t.accent, fontSize: 13, fontWeight: '600' } as TextStyle,

  error: { backgroundColor: t.surface, borderWidth: 1, borderColor: t.accent, borderRadius: 10, padding: 12 } as ViewStyle,
  errorText: { color: t.text, fontSize: 13, lineHeight: 18 } as TextStyle,
});
