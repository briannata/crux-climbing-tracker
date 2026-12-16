/**
 * Profile.
 *
 * A portrait of a climbing life rather than a settings page: who you are,
 * how much you have climbed, and the shape of it per grade.
 *
 * Everything here is real. Nothing is drawn from a field that cannot yet
 * hold a value, and a section with nothing in it is not drawn at all —
 * an empty wedge of grades says less than no wedge.
 */
import React, { useMemo } from 'react';
import {
  View, Text, Pressable, ScrollView, StyleSheet, RefreshControl, Linking,
  type ViewStyle, type TextStyle, type ImageStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { useTheme } from '@/src/theme-context';
import { shareProfile, linkFor } from '@/src/share-profile';
import { isDisplayableAvatar } from '@/src/avatar';
import { Image } from 'expo-image';
import { useAuth } from '@/src/auth-context';
import { useClimbs } from '@/src/use-climbs';
import { useProfile } from '@/src/use-profile';
import { apeInches, formatApe, formatHeight } from '@/src/body';
import { linkUrl, LINK_LABEL, type LinkKind } from '@/src/links';
import { summarise, gradeSections, hoursOnWall, formatHours } from '@/src/stats';

const MONO = 'monospace';

export default function ProfileScreen() {
  const router = useRouter();
  const { theme, ramp } = useTheme();
  const { profile, user, signOut } = useAuth();
  const { full, reload: reloadProfile } = useProfile();
  const { rows, sessions, refreshing, reload } = useClimbs();
  const s = StyleSheet.create(styles(theme));

  const total = useMemo(() => summarise(rows ?? []), [rows]);
  const sections = useMemo(() => gradeSections(rows ?? []), [rows]);
  const hours = useMemo(() => hoursOnWall(sessions), [sessions]);

  const name = full?.display_name || profile?.display_name || profile?.username || 'Climber';
  const initial = name.charAt(0).toUpperCase();
  const ape = apeInches(full?.height_cm ?? null, full?.wingspan_cm ?? null);

  // Measurements first, then the places you exist elsewhere. Only the
  // Instagram chip opens anything — see linkUrl for why.
  type Chip = { key: string; text: string; url: string | null };
  const chips: Chip[] = [
    full?.height_cm != null ? { key: 'height', text: formatHeight(full.height_cm), url: null } : null,
    ape != null ? { key: 'ape', text: formatApe(ape), url: null } : null,
    ...(['instagram', 'kilter', 'tension'] as LinkKind[]).map<Chip | null>(kind => {
      const handle = full?.[kind] ?? null;
      if (!handle) return null;
      return { key: kind, text: LINK_LABEL[kind].toUpperCase(), url: linkUrl(kind, handle) };
    }),
  ].filter((c): c is Chip => c !== null);

  // One colour per bar within a section. The ramp runs light to dark and
  // these rows run easiest first, so it is used as it comes: the wedge
  // darkens towards the hard end.
  const hues = (count: number) => ramp(Math.max(count, 1));

  return (
    <SafeAreaView style={s.screen} edges={['top']}>
      <ScrollView
        contentContainerStyle={s.body}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => { reload(); void reloadProfile(); }}
            tintColor={theme.accent}
          />
        }
      >
        <View style={s.head}>
          <View style={s.avatar}>
            {isDisplayableAvatar(full?.avatar_url) ? (
              <Image source={{ uri: full!.avatar_url! }} style={s.avatarImage} contentFit="cover" />
            ) : (
              <Text style={s.avatarText}>{initial}</Text>
            )}
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={s.name} numberOfLines={1}>{name}</Text>
            {profile?.username && <Text style={s.handle}>@{profile.username}</Text>}
            {!!full?.pronouns && <Text style={s.pronouns}>{full.pronouns}</Text>}
          </View>
          <Pressable
            onPress={() => router.push('/edit-profile')}
            accessibilityRole="button"
            accessibilityLabel="Edit profile"
            style={s.iconBtn}
          >
            <Ionicons name="create-outline" size={16} color={theme.accent} />
          </Pressable>
          <Pressable
            onPress={() => { if (profile?.username) void shareProfile(profile.username); }}
            disabled={!profile?.username}
            accessibilityRole="button"
            accessibilityLabel="Share your profile"
            style={s.iconBtn}
          >
            <Ionicons name="share-outline" size={16} color={theme.accent} />
          </Pressable>
          <Pressable
            onPress={() => router.push('/settings')}
            accessibilityRole="button"
            accessibilityLabel="Settings"
            style={s.iconBtn}
          >
            <Ionicons name="options-outline" size={16} color={theme.accent} />
          </Pressable>
        </View>

        {profile?.username ? (
          <Pressable
            onPress={() => router.push({ pathname: '/u/[username]', params: { username: profile.username } })}
            accessibilityRole="button"
            style={s.publicRow}
          >
            <Ionicons name="eye-outline" size={14} color={theme.muted} />
            <Text style={s.publicRowText} numberOfLines={1}>
              {linkFor(profile.username) ?? `@${profile.username}`}
            </Text>
            <Ionicons name="chevron-forward" size={14} color={theme.muted} />
          </Pressable>
        ) : null}

        {!!full?.bio && <Text style={s.bio}>{full.bio}</Text>}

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

        <View style={s.strip}>
          <Figure theme={theme} value={String(sessions.length)} label="sessions" />
          <Figure theme={theme} value={total.climbs.toLocaleString()} label="climbs" />
          <Figure theme={theme} value={formatHours(hours)} label="on the wall" accent />
        </View>

        {sections.map(sec => {
          const peak = Math.max(1, ...sec.rows.map(r => r.n));
          const colours = hues(sec.rows.length);
          return (
            <View key={sec.title}>
              <Text style={s.sectionLabel}>{sec.title}</Text>
              <View style={{ gap: 4 }}>
                {sec.rows.map((r, i) => (
                  <View key={r.label} style={s.barRow}>
                    <Text style={s.barGrade}>{r.label}</Text>
                    <View style={s.barTrack}>
                      <View
                        style={{
                          width: `${(r.n / peak) * 100}%`,
                          height: 12,
                          borderRadius: 4,
                          backgroundColor: colours[i],
                        }}
                      />
                    </View>
                    <Text style={s.barCount}>{r.n}</Text>
                  </View>
                ))}
              </View>
            </View>
          );
        })}

        <View style={{ flex: 1 }} />

        {user?.email && <Text style={s.email}>Signed in as {user.email}</Text>}
        <Pressable onPress={() => void signOut()} accessibilityRole="button" style={s.signOut}>
          <Ionicons name="log-out-outline" size={18} color={theme.accent} />
          <Text style={s.signOutLabel}>Sign out</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

function Figure({
  theme, value, label, accent,
}: {
  theme: ReturnType<typeof useTheme>['theme'];
  value: string;
  label: string;
  accent?: boolean;
}) {
  const s = StyleSheet.create(styles(theme));
  return (
    <View style={{ flex: 1 }}>
      <Text style={[s.figure, accent && { color: theme.accent }]}>{value}</Text>
      <Text style={s.figureLabel}>{label}</Text>
    </View>
  );
}

const styles = (t: ReturnType<typeof useTheme>['theme']) => ({
  screen: { flex: 1, backgroundColor: t.bg } as ViewStyle,
  // flexGrow so the spacer above sign-out has room to push it to the
  // bottom on a short profile, without pinning it over the content on a
  // long one.
  body: { flexGrow: 1, paddingHorizontal: 20, paddingTop: 14, paddingBottom: 18, gap: 14 } as ViewStyle,

  head: { flexDirection: 'row', alignItems: 'center', gap: 13 } as ViewStyle,
  avatar: {
    width: 62, height: 62, borderRadius: 15, backgroundColor: t.accent, overflow: 'hidden',
    alignItems: 'center', justifyContent: 'center',
  } as ViewStyle,
  avatarText: { color: t.onAccent, fontSize: 25, fontWeight: '700' } as TextStyle,
  avatarImage: { width: '100%' as const, height: '100%' as const } as ImageStyle,
  name: { color: t.text, fontSize: 20, fontWeight: '700' } as TextStyle,
  handle: { fontFamily: MONO, color: t.accent, fontSize: 12, marginTop: 2 } as TextStyle,
  pronouns: { color: t.muted, fontSize: 11, marginTop: 3 } as TextStyle,
  iconBtn: {
    width: 34, height: 34, borderRadius: 10, borderWidth: 1, borderColor: t.line,
    backgroundColor: t.surface, alignItems: 'center', justifyContent: 'center',
  } as ViewStyle,

  publicRow: {
    flexDirection: 'row', alignItems: 'center', gap: 7,
    backgroundColor: t.surface, borderRadius: 9, paddingHorizontal: 11, paddingVertical: 9,
  } as ViewStyle,
  publicRowText: { flex: 1, minWidth: 0, fontFamily: MONO, fontSize: 11, color: t.muted } as TextStyle,

  bio: { color: t.body, fontSize: 13, lineHeight: 19 } as TextStyle,

  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 5 } as ViewStyle,
  chip: { backgroundColor: t.accent, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 3 } as ViewStyle,
  chipText: { fontFamily: MONO, fontSize: 10, color: t.onAccent } as TextStyle,

  strip: {
    flexDirection: 'row', gap: 13, paddingVertical: 11,
    borderTopWidth: 1, borderBottomWidth: 1, borderColor: t.line,
  } as ViewStyle,
  figure: { fontFamily: MONO, fontSize: 19, color: t.text } as TextStyle,
  figureLabel: {
    fontSize: 9, letterSpacing: 1, textTransform: 'uppercase',
    color: t.muted, marginTop: 3,
  } as TextStyle,

  sectionLabel: {
    fontFamily: MONO, fontSize: 10, letterSpacing: 1.5, textTransform: 'uppercase',
    color: t.muted, marginBottom: 7,
  } as TextStyle,
  barRow: { flexDirection: 'row', alignItems: 'center', gap: 9 } as ViewStyle,
  barGrade: { width: 34, fontFamily: MONO, fontSize: 11, color: t.body } as TextStyle,
  barTrack: { flex: 1, height: 12, borderRadius: 4, backgroundColor: t.surface, overflow: 'hidden' } as ViewStyle,
  barCount: { width: 32, textAlign: 'right', fontFamily: MONO, fontSize: 10, color: t.muted } as TextStyle,

  email: { color: t.muted, fontSize: 12, textAlign: 'center', marginTop: 8 } as TextStyle,
  signOut: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    borderRadius: 11, paddingVertical: 14, borderWidth: 1, borderColor: t.line,
  } as ViewStyle,
  signOutLabel: { color: t.accent, fontSize: 14, fontWeight: '700' } as TextStyle,
});
