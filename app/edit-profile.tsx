/**
 * Edit your profile.
 *
 * The profile screen can only show what you have told it, so the two ship
 * together: fields nobody can fill are decoration.
 *
 * Height and wingspan are entered in feet and inches and stored in
 * centimetres, which is what the column holds. Ape index is never entered
 * or stored — it is span minus height, derived on the way out, so the two
 * numbers cannot disagree with the index.
 *
 * Username is not here. Changing a handle breaks every link to it, and
 * that deserves its own flow with its own warning rather than a quiet
 * text field among the measurements.
 */
import React, { useEffect, useState } from 'react';
import {
  View, Text, TextInput, Pressable, ScrollView, StyleSheet, ActivityIndicator,
  KeyboardAvoidingView, Platform, type ViewStyle, type TextStyle, type ImageStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';

import { useTheme } from '../src/theme-context.tsx';
import { useAuth } from '../src/auth-context.tsx';
import { useProfile } from '../src/use-profile.ts';
import { useAvatar } from '../src/use-avatar.ts';
import { isDisplayableAvatar, initialFor } from '../src/avatar.ts';
import { cmFromFeetInches, feetInchesFromCm, apeInches, formatApe } from '../src/body.ts';
import { cleanHandle, describeHandleProblem, LINK_LABEL, type LinkKind } from '../src/links.ts';

const MONO = 'monospace';

/** Blank fields are allowed; anything present has to be a whole number. */
function digits(v: string): number | null {
  const t = v.trim();
  if (t === '') return null;
  return /^\d+$/.test(t) ? Number(t) : NaN;
}

/** Feet and inches back to centimetres, or null when both are blank. */
function toCm(feet: string, inches: string): number | null | 'bad' {
  const f = digits(feet);
  const i = digits(inches);
  if (Number.isNaN(f) || Number.isNaN(i)) return 'bad';
  if (f === null && i === null) return null;
  const cm = cmFromFeetInches(f ?? 0, i ?? 0);
  // 9999.9 is the column's ceiling, but a climber outside this range is a
  // typo rather than a record.
  return cm < 60 || cm > 260 ? 'bad' : cm;
}

export default function EditProfileScreen() {
  const router = useRouter();
  const { theme } = useTheme();
  const { api, refresh } = useAuth();
  const { full, reload: reloadProfile } = useProfile();
  const avatar = useAvatar(() => void reloadProfile());
  const s = StyleSheet.create(styles(theme));

  const [name, setName] = useState('');
  const [bio, setBio] = useState('');
  const [pronouns, setPronouns] = useState('');
  const [hFeet, setHFeet] = useState('');
  const [hInch, setHInch] = useState('');
  const [wFeet, setWFeet] = useState('');
  const [wInch, setWInch] = useState('');
  const [links, setLinks] = useState<Record<LinkKind, string>>({ instagram: '', kilter: '', tension: '' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  // Fill the form once. Re-filling on every fetch would snatch back
  // whatever had been typed in the meantime.
  useEffect(() => {
    if (!full || loaded) return;
    setName(full.display_name ?? '');
    setBio(full.bio ?? '');
    setPronouns(full.pronouns ?? '');
    if (full.height_cm != null) {
      const { feet, inches } = feetInchesFromCm(full.height_cm);
      setHFeet(String(feet));
      setHInch(String(inches));
    }
    if (full.wingspan_cm != null) {
      const { feet, inches } = feetInchesFromCm(full.wingspan_cm);
      setWFeet(String(feet));
      setWInch(String(inches));
    }
    setLinks({
      instagram: full.instagram ?? '',
      kilter: full.kilter ?? '',
      tension: full.tension ?? '',
    });
    setLoaded(true);
  }, [full, loaded]);

  const height = toCm(hFeet, hInch);
  const wingspan = toCm(wFeet, wInch);
  const preview = height !== 'bad' && wingspan !== 'bad' ? apeInches(height, wingspan) : null;

  const save = async () => {
    if (!full) return;
    if (height === 'bad' || wingspan === 'bad') {
      setError('Height and span want whole feet and inches.');
      return;
    }
    const badLink = (['instagram', 'kilter', 'tension'] as LinkKind[])
      .map(k => describeHandleProblem(k, links[k]))
      .find(m => m !== null);
    if (badLink) { setError(badLink); return; }

    setSaving(true);
    setError(null);
    try {
      const blank = (v: string) => (v.trim() === '' ? null : v.trim());
      const changed = await api.update<{ user_id: string }>(
        'profiles',
        { user_id: `eq.${full.user_id}` },
        {
          display_name: blank(name),
          bio: blank(bio),
          pronouns: blank(pronouns),
          instagram: cleanHandle(links.instagram) || null,
          kilter: cleanHandle(links.kilter) || null,
          tension: cleanHandle(links.tension) || null,
          height_cm: height,
          wingspan_cm: wingspan,
          updated_at: new Date().toISOString(),
        },
      );
      // RLS turns a forbidden update into a silent no-op, so an empty
      // result means the row was not ours to change, not that it worked.
      if (changed.length === 0) throw new Error('That profile is not yours to edit.');
      await refresh();
      router.back();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save your profile.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <SafeAreaView style={s.screen}>
      <View style={s.bar}>
        <Pressable onPress={() => router.back()} accessibilityRole="button" hitSlop={10}>
          <Text style={s.cancel}>Cancel</Text>
        </Pressable>
        <Text style={s.barTitle}>Edit profile</Text>
        <Pressable onPress={save} disabled={saving || !full} accessibilityRole="button" hitSlop={10}>
          {saving ? <ActivityIndicator color={theme.accent} /> : <Text style={s.save}>Save</Text>}
        </Pressable>
      </View>

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={{ gap: 14, paddingBottom: 28 }} keyboardShouldPersistTaps="handled">
          {error && (
            <View style={s.error} accessibilityLiveRegion="polite">
              <Text style={s.errorText}>{error}</Text>
            </View>
          )}

          <View style={s.photoRow}>
            <Pressable
              onPress={() => void avatar.pick()}
              disabled={avatar.busy}
              accessibilityRole="button"
              accessibilityLabel={full?.avatar_url ? 'Change your photo' : 'Add a photo'}
              style={s.photo}
            >
              {isDisplayableAvatar(full?.avatar_url) ? (
                <Image source={{ uri: full!.avatar_url! }} style={s.photoImage} contentFit="cover" />
              ) : (
                <Text style={s.photoLetter}>
                  {initialFor(full?.display_name ?? null, full?.username ?? '?')}
                </Text>
              )}
              {avatar.busy ? (
                <View style={s.photoBusy}><ActivityIndicator size="small" color={theme.onAccent} /></View>
              ) : null}
            </Pressable>
            <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
              <Pressable onPress={() => void avatar.pick()} disabled={avatar.busy} accessibilityRole="button">
                <Text style={s.photoAction}>
                  {isDisplayableAvatar(full?.avatar_url) ? 'Change photo' : 'Add a photo'}
                </Text>
              </Pressable>
              {isDisplayableAvatar(full?.avatar_url) ? (
                <Pressable onPress={() => void avatar.remove()} disabled={avatar.busy} accessibilityRole="button">
                  <Text style={s.photoRemove}>Remove</Text>
                </Pressable>
              ) : null}
            </View>
          </View>
          {avatar.error ? <Text style={s.photoProblem}>{avatar.error}</Text> : null}

          <View>
            <Text style={s.label}>Name</Text>
            <TextInput
              value={name}
              onChangeText={setName}
              placeholder="What people call you"
              placeholderTextColor={theme.muted}
              style={s.input}
              maxLength={60}
            />
          </View>

          <View>
            <Text style={s.label}>Pronouns</Text>
            <TextInput
              value={pronouns}
              onChangeText={setPronouns}
              placeholder="she/her"
              placeholderTextColor={theme.muted}
              style={s.input}
              maxLength={30}
              autoCapitalize="none"
            />
          </View>

          <View>
            <Text style={s.label}>Bio</Text>
            <TextInput
              value={bio}
              onChangeText={setBio}
              placeholder="What you are working on"
              placeholderTextColor={theme.muted}
              style={[s.input, s.multiline]}
              multiline
              maxLength={280}
            />
          </View>

          <View>
            <Text style={s.label}>Height</Text>
            <View style={s.measure}>
              <Unit theme={theme} value={hFeet} onChange={setHFeet} unit="ft" />
              <Unit theme={theme} value={hInch} onChange={setHInch} unit="in" />
            </View>
          </View>

          <View>
            <Text style={s.label}>Arm span</Text>
            <View style={s.measure}>
              <Unit theme={theme} value={wFeet} onChange={setWFeet} unit="ft" />
              <Unit theme={theme} value={wInch} onChange={setWInch} unit="in" />
            </View>
            {preview !== null && (
              <Text style={s.derived}>{formatApe(preview)}</Text>
            )}
          </View>

          {(['instagram', 'kilter', 'tension'] as LinkKind[]).map(kind => (
            <View key={kind}>
              <Text style={s.label}>{LINK_LABEL[kind]}</Text>
              <TextInput
                value={links[kind]}
                onChangeText={v => setLinks(l => ({ ...l, [kind]: v }))}
                placeholder={kind === 'instagram' ? 'handle, or paste the link' : 'your name on the board'}
                placeholderTextColor={theme.muted}
                style={s.input}
                autoCapitalize="none"
                autoCorrect={false}
                maxLength={120}
              />
            </View>
          ))}

          <Pressable
            onPress={() => router.push('/change-username')}
            accessibilityRole="button"
            style={s.rowLink}
          >
            <Text style={s.rowLinkLabel}>Change username</Text>
            <Text style={s.rowLinkValue}>@{full?.username ?? ''}</Text>
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function Unit({
  theme, value, onChange, unit,
}: {
  theme: ReturnType<typeof useTheme>['theme'];
  value: string;
  onChange: (v: string) => void;
  unit: string;
}) {
  const s = StyleSheet.create(styles(theme));
  return (
    <View style={s.unit}>
      <TextInput
        value={value}
        onChangeText={onChange}
        placeholder="—"
        placeholderTextColor={theme.muted}
        style={s.unitInput}
        keyboardType="number-pad"
        maxLength={3}
        accessibilityLabel={unit === 'ft' ? 'feet' : 'inches'}
      />
      <Text style={s.unitLabel}>{unit}</Text>
    </View>
  );
}

const styles = (t: ReturnType<typeof useTheme>['theme']) => ({
  screen: { flex: 1, backgroundColor: t.bg, paddingHorizontal: 18 } as ViewStyle,
  bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 14 } as ViewStyle,
  barTitle: { color: t.text, fontSize: 15, fontWeight: '600' } as TextStyle,
  cancel: { color: t.muted, fontSize: 13 } as TextStyle,
  save: { color: t.accent, fontSize: 13, fontWeight: '700' } as TextStyle,

  label: {
    fontFamily: MONO, fontSize: 10, letterSpacing: 1.6, textTransform: 'uppercase',
    color: t.muted, marginBottom: 6,
  } as TextStyle,
  input: {
    backgroundColor: t.surface, borderWidth: 1, borderColor: t.line, borderRadius: 9,
    paddingHorizontal: 11, paddingVertical: 10, fontSize: 13, color: t.text,
  } as TextStyle,
  multiline: { minHeight: 76, textAlignVertical: 'top' } as TextStyle,

  photoRow: { flexDirection: 'row', alignItems: 'center', gap: 14 } as ViewStyle,
  photo: {
    width: 68, height: 68, borderRadius: 34, backgroundColor: t.accent,
    alignItems: 'center', justifyContent: 'center', overflow: 'hidden',
  } as ViewStyle,
  photoImage: { width: '100%' as const, height: '100%' as const } as ImageStyle,
  photoLetter: { color: t.onAccent, fontSize: 26, fontWeight: '700' } as TextStyle,
  photoBusy: {
    position: 'absolute', left: 0, top: 0, right: 0, bottom: 0,
    alignItems: 'center', justifyContent: 'center', backgroundColor: t.accent,
  } as ViewStyle,
  photoAction: { color: t.accent, fontSize: 13, fontWeight: '700' } as TextStyle,
  photoRemove: { color: t.muted, fontSize: 12 } as TextStyle,
  photoProblem: { color: t.body, fontSize: 12, lineHeight: 17 } as TextStyle,

  measure: { flexDirection: 'row', gap: 8 } as ViewStyle,
  unit: {
    flex: 1, flexDirection: 'row', alignItems: 'center',
    backgroundColor: t.surface, borderWidth: 1, borderColor: t.line, borderRadius: 9,
    paddingHorizontal: 11,
  } as ViewStyle,
  // minWidth 0 or the input keeps its intrinsic width and shoves the unit
  // label out past the edge of its own box.
  unitInput: { flex: 1, minWidth: 0, paddingVertical: 10, fontFamily: MONO, fontSize: 13, color: t.text } as TextStyle,
  unitLabel: { fontFamily: MONO, fontSize: 11, color: t.muted, flexShrink: 0 } as TextStyle,
  derived: { fontFamily: MONO, fontSize: 11, color: t.accent, marginTop: 6 } as TextStyle,

  rowLink: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    borderTopWidth: 1, borderTopColor: t.line, paddingTop: 14, marginTop: 4,
  } as ViewStyle,
  rowLinkLabel: { color: t.accent, fontSize: 13, fontWeight: '700' } as TextStyle,
  rowLinkValue: { fontFamily: MONO, fontSize: 12, color: t.muted } as TextStyle,

  error: { backgroundColor: t.surface, borderWidth: 1, borderColor: t.accent, borderRadius: 10, padding: 12 } as ViewStyle,
  errorText: { color: t.text, fontSize: 13 } as TextStyle,
});
