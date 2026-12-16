/**
 * Someone's profile, at /u/their-username.
 *
 * This is the page you send to a person who has never heard of Crux, so it
 * reads as a guest even when you are signed in: everything comes through
 * `publicApi`, which uses an anonymous token regardless. Looking at your
 * own page here is therefore a true preview — if you can see it, so can
 * they.
 *
 * Hidden and empty look the same on purpose. A section that says "hidden"
 * tells a visitor there is something to find, which is the opposite of what
 * hiding it was for.
 */
import React, { useMemo } from 'react';
import {
  View, Text, Pressable, ScrollView, StyleSheet, ActivityIndicator, Linking,
  type ViewStyle, type TextStyle, type ImageStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';

import { useTheme } from '../../src/theme-context.tsx';
import { usePublicProfile } from '../../src/use-public-profile.ts';
import { isBare } from '../../src/public-profile.ts';
import { isDisplayableAvatar, initialFor } from '../../src/avatar.ts';
import { summarise, gradeSections } from '../../src/stats.ts';
import { formatHeight, formatApe, apeInches } from '../../src/body.ts';
import { linkUrl, LINK_LABEL, type LinkKind } from '../../src/links.ts';

const MONO = 'monospace';

export default function PublicProfileScreen() {
  const router = useRouter();
  const { theme, ramp } = useTheme();
  const { username } = useLocalSearchParams<{ username: string }>();
  const { state, profile, climbs } = usePublicProfile(username ?? null);

  const s = StyleSheet.create(styles(theme));

  const total = useMemo(() => summarise(climbs), [climbs]);
  const sections = useMemo(() => gradeSections(climbs), [climbs]);
  const ape = profile ? apeInches(profile.height_cm, profile.wingspan_cm) : null;

  const chips = useMemo(() => {
    if (!profile) return [];
    const out: { key: string; text: string; url: string | null }[] = [];
    if (profile.height_cm !== null) out.push({ key: 'height', text: formatHeight(profile.height_cm), url: null });
    if (ape !== null) out.push({ key: 'ape', text: formatApe(ape), url: null });
    for (const kind of ['instagram', 'kilter', 'tension'] as LinkKind[]) {
      const handle = profile[kind];
      if (handle) out.push({ key: kind, text: LINK_LABEL[kind].toUpperCase(), url: linkUrl(kind, handle) });
    }
    return out;
  }, [profile, ape]);

  if (state === 'loading') {
    return (
      <SafeAreaView style={s.screen} edges={['top']}>
        <View style={s.centre}><ActivityIndicator color={theme.accent} /></View>
      </SafeAreaView>
    );
  }

  if (state !== 'found' || !profile) {
    return (
      <SafeAreaView style={s.screen} edges={['top']}>
        <Bar theme={theme} onBack={() => router.back()} />
        <View style={s.centre}>
          <Text style={s.missingTitle}>
            {state === 'failed' ? 'That did not load' : `No climber at @${username}`}
          </Text>
          <Text style={s.missingBody}>
            {state === 'failed'
              ? 'Check your connection and try again.'
              : 'The handle may have changed, or the link may be wrong.'}
          </Text>
        </View>
      </SafeAreaView>
    );
  }

  const name = profile.display_name?.trim() || `@${profile.username}`;
  const initial = initialFor(profile.display_name, profile.username);

  return (
    <SafeAreaView style={s.screen} edges={['top']}>
      <Bar theme={theme} onBack={() => router.back()} />
      <ScrollView contentContainerStyle={{ paddingBottom: 40, gap: 18 }}>
        <View style={s.head}>
          <View style={s.avatar}>
            {/* Null when there is no photo AND when the photo is hidden —
                006 nulls the column in the view, so this screen cannot
                tell the two apart, which is the point. */}
            {isDisplayableAvatar(profile.avatar_url) ? (
              <Image source={{ uri: profile.avatar_url }} style={s.avatarImage} contentFit="cover" />
            ) : (
              <Text style={s.avatarLetter}>{initial}</Text>
            )}
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={s.name} numberOfLines={1}>{name}</Text>
            <Text style={s.handle}>@{profile.username}</Text>
            {!!profile.pronouns && <Text style={s.pronouns}>{profile.pronouns}</Text>}
          </View>
        </View>

        {!!profile.bio && <Text style={s.bio}>{profile.bio}</Text>}

        {chips.length > 0 && (
          <View style={s.chips}>
            {chips.map(c => (
              <Pressable
                key={c.key}
                onPress={c.url ? () => void Linking.openURL(c.url!) : undefined}
                disabled={!c.url}
                accessibilityRole={c.url ? 'link' : 'text'}
                style={s.chip}
              >
                <Text style={s.chipText}>{c.text}</Text>
              </Pressable>
            ))}
          </View>
        )}

        {profile.shows_stats && total.climbs > 0 && (
          <>
            <View style={s.strip}>
              <Figure theme={theme} value={total.climbs.toLocaleString()} label="climbs" />
              <Figure theme={theme} value={total.hardestLabel} label="hardest" accent />
            </View>

            {sections.map(sec => {
              const peak = Math.max(1, ...sec.rows.map(r => r.n));
              const colours = ramp(Math.max(sec.rows.length, 1));
              return (
                <View key={sec.title}>
                  <Text style={s.sectionLabel}>{sec.title}</Text>
                  <View style={{ gap: 4 }}>
                    {sec.rows.map((r, i) => (
                      <View key={r.label} style={s.barRow}>
                        <Text style={s.barGrade}>{r.label}</Text>
                        <View style={s.barTrack}>
                          <View style={{
                            width: `${(r.n / peak) * 100}%`, height: 12,
                            borderRadius: 4, backgroundColor: colours[i],
                          }} />
                        </View>
                        <Text style={s.barCount}>{r.n}</Text>
                      </View>
                    ))}
                  </View>
                </View>
              );
            })}
          </>
        )}

        {/* A profile with a name and nothing else is a real state — a new
            climber, or one who shares nothing. It gets the name and the
            handle and stops there, rather than an apology for being
            empty. */}
        {isBare(profile) && (!profile.shows_stats || total.climbs === 0) ? <View style={{ height: 8 }} /> : null}
      </ScrollView>
    </SafeAreaView>
  );
}

function Bar({ theme, onBack }: { theme: ReturnType<typeof useTheme>['theme']; onBack: () => void }) {
  const s = StyleSheet.create(styles(theme));
  return (
    <View style={s.bar}>
      <Pressable onPress={onBack} accessibilityRole="button" hitSlop={10} style={s.back}>
        <Ionicons name="chevron-back" size={18} color={theme.accent} />
      </Pressable>
      <Text style={s.barTitle}>Crux</Text>
      <View style={{ width: 24 }} />
    </View>
  );
}

function Figure({ theme, value, label, accent }: {
  theme: ReturnType<typeof useTheme>['theme']; value: string; label: string; accent?: boolean;
}) {
  const s = StyleSheet.create(styles(theme));
  return (
    <View style={s.figure}>
      <Text style={[s.figureValue, accent && { color: theme.accent }]}>{value}</Text>
      <Text style={s.figureLabel}>{label}</Text>
    </View>
  );
}

const styles = (t: ReturnType<typeof useTheme>['theme']) => ({
  screen: { flex: 1, backgroundColor: t.bg, paddingHorizontal: 18 } as ViewStyle,
  centre: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 24 } as ViewStyle,
  bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 14 } as ViewStyle,
  back: { width: 24 } as ViewStyle,
  barTitle: { color: t.muted, fontFamily: MONO, fontSize: 11, letterSpacing: 2 } as TextStyle,

  missingTitle: { color: t.text, fontSize: 15, fontWeight: '600', textAlign: 'center' } as TextStyle,
  missingBody: { color: t.muted, fontSize: 13, textAlign: 'center', lineHeight: 19 } as TextStyle,

  head: { flexDirection: 'row', alignItems: 'center', gap: 13 } as ViewStyle,
  avatar: {
    width: 58, height: 58, borderRadius: 29, backgroundColor: t.surface, overflow: 'hidden',
    alignItems: 'center', justifyContent: 'center',
  } as ViewStyle,
  avatarLetter: { color: t.accent, fontSize: 22, fontWeight: '700' } as TextStyle,
  avatarImage: { width: '100%' as const, height: '100%' as const } as ImageStyle,
  name: { color: t.text, fontSize: 19, fontWeight: '700' } as TextStyle,
  handle: { fontFamily: MONO, fontSize: 12, color: t.muted, marginTop: 1 } as TextStyle,
  pronouns: { fontFamily: MONO, fontSize: 11, color: t.muted, marginTop: 3 } as TextStyle,

  bio: { color: t.body, fontSize: 13, lineHeight: 19 } as TextStyle,

  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 } as ViewStyle,
  chip: {
    borderWidth: 1, borderColor: t.line, borderRadius: 99,
    paddingHorizontal: 11, paddingVertical: 5, backgroundColor: t.surface,
  } as ViewStyle,
  chipText: { fontFamily: MONO, fontSize: 10, letterSpacing: 1, color: t.body } as TextStyle,

  strip: { flexDirection: 'row', gap: 9 } as ViewStyle,
  figure: { flex: 1, backgroundColor: t.surface, borderRadius: 11, paddingVertical: 13, paddingHorizontal: 12 } as ViewStyle,
  figureValue: { color: t.text, fontSize: 19, fontWeight: '700' } as TextStyle,
  figureLabel: { fontFamily: MONO, fontSize: 9, letterSpacing: 1.3, textTransform: 'uppercase', color: t.muted, marginTop: 2 } as TextStyle,

  sectionLabel: {
    fontFamily: MONO, fontSize: 10, letterSpacing: 1.6, textTransform: 'uppercase',
    color: t.muted, marginBottom: 8,
  } as TextStyle,
  barRow: { flexDirection: 'row', alignItems: 'center', gap: 9 } as ViewStyle,
  barGrade: { fontFamily: MONO, fontSize: 11, color: t.body, width: 38 } as TextStyle,
  barTrack: { flex: 1, height: 12, borderRadius: 4, backgroundColor: t.surface, overflow: 'hidden' } as ViewStyle,
  barCount: { fontFamily: MONO, fontSize: 10, color: t.muted, width: 26, textAlign: 'right' } as TextStyle,
});
