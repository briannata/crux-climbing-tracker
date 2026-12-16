/**
 * Wrapped, as a run of story cards you tap through.
 *
 * The v1 screen, ported. The card order, the copy and the layout are the
 * same; the colours are not, because v2 lets the climber pick the palette,
 * so nothing here may hard-code a hex. Grade colours come from the theme's
 * ramp, which is why the chart repaints when the palette changes.
 *
 * One route serves both monthly and yearly: a wrapped is a wrapped, and
 * the only difference is that a year earns one extra card.
 */
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import {
  Pressable, Share, StyleSheet, Text, useWindowDimensions, View,
  type ViewStyle, type TextStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { GradientBg } from '../../components/gradient-bg';
import { useTheme } from '../../src/theme-context.tsx';
import { useClimbs } from '../../src/use-climbs.ts';
import { useVenues } from '../../src/use-venues.ts';
import {
  cardsFor, shareText, wrappedFor, parsePeriod,
  nameList,
  type Wrapped, type WrappedCard, type SetterStat,
} from '../../src/wrapped.ts';

/** Session dots stop being readable past a month's worth. */
const MAX_DOTS = 31;
/** More gyms than this and the bars get too thin to read. */
const MAX_GYM_ROWS = 6;

type Theme = ReturnType<typeof useTheme>['theme'];

/**
 * The cards were drawn against a 390x844 frame. Everything scales off that
 * so a taller phone gets bigger type instead of a taller void.
 */
type Scale = {
  s: number; mega: number; hero: number; big: number; grade: number;
  h2: number; h2Big: number; body: number; gap: number;
};

function useScale(): Scale {
  const { height } = useWindowDimensions();
  const s = Math.min(Math.max(height / 844, 0.9), 1.35);
  const r = (n: number) => Math.round(n * s);
  return {
    s, mega: r(96), hero: r(44), big: r(72), grade: r(68),
    h2: r(24), h2Big: r(26), body: Math.round(14 * Math.min(s, 1.15)), gap: r(12),
  };
}

/**
 * A colour per grade, from the climber's own palette.
 *
 * The ramp is ordered easiest to hardest, so the bars of a chart read as a
 * progression rather than a set of unrelated colours.
 */
function useGradeColour(grades: string[]) {
  const { ramp } = useTheme();
  return useMemo(() => {
    const unique = [...new Set(grades)];
    const colours = ramp(Math.max(unique.length, 2));
    const map = new Map(unique.map((g, i) => [g, colours[i] ?? colours[colours.length - 1]]));
    return (grade: string | null) => (grade ? map.get(grade) ?? colours[colours.length - 1] : colours[0]);
  }, [grades.join('|'), ramp]);
}

export default function WrappedScreen() {
  const { period: key } = useLocalSearchParams<{ period: string }>();
  const { theme } = useTheme();
  const { rows } = useClimbs();
  const { venues } = useVenues();
  const router = useRouter();
  const z = useScale();
  const s = StyleSheet.create(styles(theme));

  const names = useMemo(() => new Map(venues.map(v => [v.id, v.name])), [venues]);
  const period = parsePeriod(key);
  const wrapped = useMemo(
    () => (period ? wrappedFor(rows ?? [], period.key, names) : null),
    [rows, period?.key, names],
  );
  const cards = useMemo<WrappedCard[]>(() => (wrapped ? cardsFor(wrapped) : []), [wrapped]);
  const [i, setI] = useState(0);

  const close = () => router.back();

  if (!wrapped) {
    return (
      <SafeAreaView style={s.root}>
        <View style={s.topBar}>
          <Pressable onPress={close} hitSlop={10} accessibilityRole="button" accessibilityLabel="Close">
            <Text style={s.close}>×</Text>
          </Pressable>
        </View>
        <Text style={s.notFound}>Nothing logged for this one.</Text>
      </SafeAreaView>
    );
  }

  const idx = Math.min(i, cards.length - 1);
  const card = cards[idx];
  const isSummary = card === 'summary';

  const next = () => (idx < cards.length - 1 ? setI(idx + 1) : close());
  const prev = () => (idx > 0 ? setI(idx - 1) : close());

  const onShare = () => { Share.share({ message: shareText(wrapped) }).catch(() => {}); };

  return (
    <SafeAreaView style={s.root} edges={['top', 'bottom']}>
      <View style={s.segRow}>
        {cards.map((k, n) => (
          <View key={k} style={[s.seg, { opacity: n <= idx ? 1 : 0.22 }]} />
        ))}
      </View>

      <View style={s.topBar}>
        <Text style={s.kickerMuted}>{wrapped.label} · Wrapped</Text>
        <Pressable onPress={close} hitSlop={10} style={s.closeBtn} accessibilityRole="button" accessibilityLabel="Close">
          <Text style={s.close}>×</Text>
        </Pressable>
      </View>

      <View style={s.stage}>
        <CardBody card={card} m={wrapped} z={z} theme={theme} />

        {/* Tap zones sit above the card art; on the summary they stop short
            of the action row so its buttons stay reachable. */}
        <Pressable
          onPress={prev}
          accessibilityRole="button"
          accessibilityLabel="Previous card"
          style={[s.tapZone, { left: 0, width: '30%', bottom: isSummary ? 76 : 0 }]}
        />
        <Pressable
          onPress={next}
          accessibilityRole="button"
          accessibilityLabel="Next card"
          style={[s.tapZone, { right: 0, width: '70%', bottom: isSummary ? 76 : 0 }]}
        />

        {isSummary && (
          <View style={s.summaryActions}>
            <Pressable onPress={onShare} style={[s.btn, s.btnPrimary]} accessibilityRole="button">
              <Text style={s.btnPrimaryText}>Share this</Text>
            </Pressable>
            <Pressable
              onPress={() => router.push('/wrapped')}
              style={[s.btn, s.btnSecondary]}
              accessibilityRole="button"
            >
              <Text style={s.btnSecondaryText}>All wrapped</Text>
            </Pressable>
          </View>
        )}
      </View>

      <Text style={s.footer}>{idx + 1} / {cards.length} — tap to keep going</Text>
    </SafeAreaView>
  );
}

/**
 * Shared card frame: kicker pinned top, body centred in whatever space is
 * left, footer pinned bottom. This is what keeps a thin month (one session,
 * one gym) from collapsing into the top third of a tall screen.
 */
function Card({
  kicker, footer, children, z, theme, align = 'center',
}: {
  kicker?: string; footer?: React.ReactNode; children: React.ReactNode;
  z: Scale; theme: Theme; align?: 'center' | 'top';
}) {
  const s = StyleSheet.create(styles(theme));
  return (
    <View style={s.card}>
      <View style={[s.cardInner, { paddingBottom: Math.round(26 * z.s) }]}>
        {!!kicker && <Text style={s.kicker}>{kicker}</Text>}
        <View style={[s.cardMain, { gap: z.gap, justifyContent: align === 'center' ? 'center' : 'flex-start' }]}>
          {children}
        </View>
        {!!footer && <View>{footer}</View>}
      </View>
    </View>
  );
}

type CardProps = { m: Wrapped; z: Scale; theme: Theme };

function CardBody({ card, m, z, theme }: { card: WrappedCard } & CardProps) {
  switch (card) {
    case 'opener': return <Opener m={m} z={z} theme={theme} />;
    case 'sessions': return <Sessions m={m} z={z} theme={theme} />;
    case 'sends': return <Sends m={m} z={z} theme={theme} />;
    case 'split': return <Split m={m} z={z} theme={theme} />;
    case 'months': return <Months m={m} z={z} theme={theme} />;
    case 'gyms': return <Gyms m={m} z={z} theme={theme} />;
    case 'setters': return <Setters m={m} z={z} theme={theme} />;
    case 'hardest': return <Hardest m={m} z={z} theme={theme} />;
    case 'summary': return <Summary m={m} z={z} theme={theme} />;
  }
}

function Opener({ m, z, theme }: CardProps) {
  const s = StyleSheet.create(styles(theme));
  return (
    <View style={s.card}>
      <GradientBg from={theme.surface} to={theme.bg} />
      <View style={[s.openerInner, { paddingBottom: Math.round(26 * z.s), gap: z.gap + 2 }]}>
        <View style={s.accentRule} />
        <Text style={[s.hero, { fontSize: z.hero, lineHeight: Math.round(z.hero * 1.05) }]}>
          {m.kind === 'year' ? `Your year\non the wall.` : `Your month\non the wall.`}
        </Text>
        <Text style={[s.lede, { fontSize: Math.round(z.body * 1.07) }]}>{m.openerLine}</Text>
        <View style={s.hairline} />
        <View style={s.statTriple}>
          <BigStat value={String(m.sends)} label="sends" z={z} theme={theme} />
          <BigStat value={String(m.sessions)} label="sessions" z={z} theme={theme} />
          <BigStat value={`${m.rate}%`} label="send rate" z={z} theme={theme} accent />
        </View>
      </View>
    </View>
  );
}

function Sessions({ m, z, theme }: CardProps) {
  const s = StyleSheet.create(styles(theme));
  const dots = Array.from({ length: Math.min(m.sessions, MAX_DOTS) });
  const dot = Math.round(16 * z.s);
  return (
    <Card
      kicker="Showing up"
      z={z}
      theme={theme}
      footer={
        <View style={s.tagRow}>
          <Tag label={`${m.visits} gym visit${m.visits === 1 ? '' : 's'}`} theme={theme} />
          <Tag label={`${m.perWeek} per week`} theme={theme} outline />
        </View>
      }>
      <Text style={[s.megaNumber, { fontSize: z.mega, lineHeight: Math.round(z.mega * 0.94) }]}>
        {m.sessions}
      </Text>
      <Text style={[s.h2, { fontSize: z.h2 }]}>session{m.sessions === 1 ? '' : 's'} logged</Text>
      <View style={s.dotWrap}>
        {dots.map((_, n) => <View key={n} style={[s.dot, { width: dot, height: dot }]} />)}
      </View>
      <Text style={[s.body, { fontSize: z.body }]}>{m.sessionLine}</Text>
    </Card>
  );
}

function Sends({ m, z, theme }: CardProps) {
  const s = StyleSheet.create(styles(theme));
  return (
    <Card
      kicker="Sends vs. tries"
      z={z}
      theme={theme}
      footer={
        <Text style={[s.body, { fontSize: z.body }]}>
          Every burn you lost is a rep you kept. That is the whole trick.
        </Text>
      }>
      <Text style={[s.h2Big, { fontSize: z.h2Big, lineHeight: Math.round(z.h2Big * 1.15) }]}>
        You stuck the top {m.rate}% of the time
      </Text>
      <View style={s.sendsRow}>
        <Text style={[s.bigNumber, { fontSize: z.big, lineHeight: Math.round(z.big * 0.97) }]}>
          {m.sends}
        </Text>
        <Text style={s.bigNumberUnit}>sends</Text>
      </View>
      <View style={[s.rateTrack, { height: Math.round(26 * z.s) }]}>
        <View style={[s.rateFill, { width: `${Math.min(100, m.rate)}%` }]} />
      </View>
      <View style={s.spread}>
        <Text style={s.meta}>{m.tries} attempts</Text>
        <Text style={s.meta}>{m.misses} that said no</Text>
      </View>
    </Card>
  );
}

function Split({ m, z, theme }: CardProps) {
  const s = StyleSheet.create(styles(theme));
  const max = Math.max(1, ...m.disciplines.map(d => d.sends));
  return (
    <Card kicker="How you climbed" z={z} theme={theme}>
      <Text style={[s.h2Big, { fontSize: z.h2Big, lineHeight: Math.round(z.h2Big * 1.15) }]}>
        {m.splitLine}
      </Text>
      <View style={{ gap: Math.round(16 * z.s), marginTop: 6 }}>
        {m.disciplines.map(d => (
          <View key={d.key} style={{ gap: 5 }}>
            <View style={s.spread}>
              <Text style={s.rowName}>{d.key}</Text>
              <Text style={s.meta}>hardest {d.hardest ?? '—'}</Text>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <View style={[s.barTrack, { height: Math.round(14 * z.s) }]}>
                <View style={[s.barFill, { width: `${(d.sends / max) * 100}%` }]} />
              </View>
              <Text style={s.barValue}>{d.sends}</Text>
            </View>
          </View>
        ))}
      </View>
    </Card>
  );
}

/**
 * A year's shape, month by month. Empty months are drawn as empty rather
 * than dropped: a gap says you did not climb, and closing it would redraw
 * a lay-off as continuous.
 */
function Months({ m, z, theme }: CardProps) {
  const s = StyleSheet.create(styles(theme));
  const months = m.months ?? [];
  const max = Math.max(1, ...months.map(x => x.sends));
  return (
    <Card
      kicker="The shape of the year"
      z={z}
      theme={theme}
      footer={
        m.bestMonth ? (
          <Text style={[s.body, { fontSize: z.body }]}>
            {m.bestMonth.short} was the biggest — {m.bestMonth.sends} send
            {m.bestMonth.sends === 1 ? '' : 's'}
            {m.bestMonth.hardest ? `, up to ${m.bestMonth.hardest}` : ''}.
          </Text>
        ) : null
      }>
      <View style={[s.yearChart, { height: Math.round(210 * z.s) }]}>
        {months.map(x => (
          <View key={x.key} style={s.yearCol}>
            <View
              style={[
                s.yearBar,
                {
                  height: `${Math.max(1.5, (x.sends / max) * 100)}%`,
                  backgroundColor: x.sends > 0 ? theme.accent : theme.line,
                },
              ]}
            />
            <Text style={s.yearLabel}>{x.short.slice(0, 1)}</Text>
          </View>
        ))}
      </View>
    </Card>
  );
}

function Gyms({ m, z, theme }: CardProps) {
  const s = StyleSheet.create(styles(theme));
  const rows = m.gyms.slice(0, MAX_GYM_ROWS);
  const max = Math.max(1, ...rows.map(g => g.visits));
  return (
    <Card
      kicker="Where you were"
      z={z}
      theme={theme}
      footer={
        <View style={s.tagRow}>
          <Tag label={`${m.gymCount} gym${m.gymCount === 1 ? '' : 's'}`} theme={theme} />
          <Tag label={`${m.visits} visit${m.visits === 1 ? '' : 's'} total`} theme={theme} outline />
        </View>
      }>
      {!!m.topGym && (
        <View style={s.panel}>
          <Text style={s.panelKicker}>Home wall</Text>
          <Text style={[s.panelTitle, { fontSize: Math.round(22 * z.s) }]}>{m.topGym.name}</Text>
          <Text style={s.panelAccent}>
            {m.topGym.visits} visit{m.topGym.visits === 1 ? '' : 's'}
          </Text>
        </View>
      )}

      {!!m.leastGym && (
        <View style={s.panelDashed}>
          <Text style={s.panelKickerDim}>Least visited</Text>
          <Text style={s.panelTitleSm}>{m.leastGym.name}</Text>
          <Text style={s.meta}>
            {m.leastGym.visits} visit{m.leastGym.visits === 1 ? '' : 's'} — it misses you
          </Text>
        </View>
      )}

      {/* Only worth drawing the comparison bars when there's more than one gym. */}
      {rows.length > 1 && (
        <View style={{ gap: 7, marginTop: 2 }}>
          {rows.map(g => (
            <View key={g.name} style={s.gymRow}>
              <Text style={s.gymName} numberOfLines={1}>{g.name}</Text>
              <View style={s.gymTrack}>
                <View style={[s.gymFill, { width: `${(g.visits / max) * 100}%` }]} />
              </View>
              <Text style={s.gymCount}>{g.visits}</Text>
            </View>
          ))}
        </View>
      )}
    </Card>
  );
}

function Setters({ m, z, theme }: CardProps) {
  const s = StyleSheet.create(styles(theme));
  const av = Math.round(48 * z.s);
  return (
    <Card
      kicker="Setters you tagged"
      z={z}
      theme={theme}
      footer={<Text style={s.metaBody}>{m.setterNote}</Text>}>
      <Text style={[s.h2Big, { fontSize: z.h2Big, lineHeight: Math.round(z.h2Big * 1.15) }]}>
        {m.setterHeadline}
      </Text>

      {m.setMost.length > 0 && (
        <SetterGroup group={m.setMost} kicker="Most sent" av={av} theme={theme} />
      )}

      {m.setLeast.length > 0 && (
        <SetterGroup group={m.setLeast} kicker="Least sent" av={av} theme={theme} dim />
      )}
    </Card>
  );
}

/**
 * One end of the setter list — everyone level there, not just the first.
 *
 * Tied setters share a count by definition, so the number is said once
 * for the group rather than repeated against each name. The avatar shows
 * how many are tied when there is more than one, because two sets of
 * initials in one circle is a smudge.
 */
function SetterGroup({ group, kicker, av, theme, dim }: {
  group: SetterStat[]; kicker: string; av: number; theme: Theme; dim?: boolean;
}) {
  const s = StyleSheet.create(styles(theme));
  const tied = group.length > 1;
  return (
    <View style={dim ? s.setterCardDim : s.setterCard}>
      <View style={[dim ? s.avatarDim : s.avatar, { width: av, height: av }]}>
        <Text style={dim ? s.avatarTextDim : s.avatarText}>
          {tied ? group.length : initials(group[0].name)}
        </Text>
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={dim ? s.panelKickerDim : s.panelKicker}>
          {kicker}{tied ? ` · ${group.length} level` : ''}
        </Text>
        <Text style={dim ? s.setterNameSm : s.setterName} numberOfLines={2}>
          {nameList(group)}
        </Text>
        <Text style={s.meta}>
          {group[0].sends} send{group[0].sends === 1 ? '' : 's'}{tied ? ' each' : ''}
        </Text>
      </View>
    </View>
  );
}

function Hardest({ m, z, theme }: CardProps) {
  const s = StyleSheet.create(styles(theme));
  const colourFor = useGradeColour(m.grades.map(g => g.grade));
  const max = Math.max(1, ...m.grades.map(g => g.n));
  const headline = m.hardBoulder ?? m.hardRoute ?? '—';
  const second = m.hardBoulder ? m.hardLead ?? m.hardTopRope ?? m.hardRoute : null;
  const secondLabel = m.hardLead ? 'hardest lead' : m.hardTopRope ? 'hardest top rope' : 'hardest route';

  return (
    <Card
      kicker="Your ceiling moved"
      z={z}
      theme={theme}
      footer={
        m.grades.length > 0 ? (
          <View style={[s.gradeChart, { height: Math.round(150 * z.s) }]}>
            {m.grades.map(g => (
              <View key={g.grade} style={s.gradeCol}>
                <Text style={s.meta}>{g.n}</Text>
                <View
                  style={[
                    s.gradeBar,
                    { height: `${Math.max(4, (g.n / max) * 100)}%`, backgroundColor: colourFor(g.grade) },
                  ]}
                />
                <Text style={s.gradeLabel}>{g.grade}</Text>
              </View>
            ))}
          </View>
        ) : null
      }>
      <View style={s.hardestRow}>
        <Text
          style={[
            s.megaGrade,
            { color: theme.accent, fontSize: z.grade, lineHeight: Math.round(z.grade * 1.1) },
          ]}>
          {headline}
        </Text>
        {!!second && (
          <View style={{ paddingBottom: Math.round(10 * z.s) }}>
            <Text style={s.secondGrade}>{second}</Text>
            <Text style={s.microLabel}>{secondLabel}</Text>
          </View>
        )}
      </View>
      <Text style={[s.body, { fontSize: z.body }]}>{m.progressLine}</Text>
    </Card>
  );
}

/** The one card built to be screenshotted and sent to someone. */
function Summary({ m, z, theme }: CardProps) {
  const s = StyleSheet.create(styles(theme));
  const rows: { label: string; value: string }[] = [];
  if (m.boulderSends) rows.push({ label: 'Boulders', value: `${m.boulderSends} · hardest ${m.hardBoulder ?? '—'}` });
  if (m.topRopeSends) rows.push({ label: 'Top rope', value: `${m.topRopeSends} · hardest ${m.hardTopRope ?? '—'}` });
  if (m.leadSends) rows.push({ label: 'Lead', value: `${m.leadSends} · hardest ${m.hardLead ?? '—'}` });
  if (m.bestMonth) rows.push({ label: 'Biggest month', value: `${m.bestMonth.short} · ${m.bestMonth.sends}` });
  if (m.gymCount) rows.push({ label: 'Gyms · visits', value: `${m.gymCount} · ${m.visits}` });
  if (m.topGym) rows.push({ label: 'Home wall', value: m.topGym.name });
  if (m.setMost.length > 0) {
    rows.push({
      label: m.setMost.length > 1 ? 'Most sent setters' : 'Most sent setter',
      value: `${nameList(m.setMost)} · ${m.setMost[0].sends}`,
    });
  }
  if (m.setLeast.length > 0) {
    rows.push({
      label: m.setLeast.length > 1 ? 'Least sent setters' : 'Least sent setter',
      value: `${nameList(m.setLeast)} · ${m.setLeast[0].sends}`,
    });
  }

  return (
    <View style={s.summaryOuter}>
      <View style={s.summaryCard}>
        <GradientBg from={theme.surface} to={theme.bg} stop={0.72} />
        <View style={s.summaryInner}>
          <View style={s.spread}>
            <Text style={s.summaryTitle}>{m.label}</Text>
            <Text style={s.kicker}>Crux wrapped</Text>
          </View>

          <View style={s.grid}>
            <GridCell value={String(m.sends)} label="sends" z={z} theme={theme} />
            <GridCell value={String(m.tries)} label="attempts" z={z} theme={theme} />
            <GridCell value={String(m.sessions)} label="sessions" z={z} theme={theme} />
            <GridCell value={`${m.rate}%`} label="send rate" z={z} theme={theme} accent />
          </View>

          {/* Spread the detail rows through whatever height is left rather
              than stacking them tight under the grid. */}
          <View style={s.summaryRows}>
            {rows.map(r => (
              <View key={r.label} style={s.spread}>
                <Text style={s.summaryRowLabel}>{r.label}</Text>
                <Text style={s.summaryRowValue}>{r.value}</Text>
              </View>
            ))}
          </View>
        </View>
      </View>
    </View>
  );
}

// ─── bits ──────────────────────────────────────────────────────────────────

const initials = (name: string) =>
  name.split(/\s+/).slice(0, 2).map(w => w[0]?.toUpperCase() ?? '').join('') || '?';

function BigStat({ value, label, z, theme, accent }: {
  value: string; label: string; z: Scale; theme: Theme; accent?: boolean;
}) {
  const s = StyleSheet.create(styles(theme));
  return (
    <View>
      <Text style={[s.tripleValue, { fontSize: Math.round(26 * z.s) }, accent && { color: theme.accent }]}>
        {value}
      </Text>
      <Text style={s.microLabel}>{label}</Text>
    </View>
  );
}

function GridCell({ value, label, z, theme, accent }: {
  value: string; label: string; z: Scale; theme: Theme; accent?: boolean;
}) {
  const s = StyleSheet.create(styles(theme));
  return (
    <View style={s.gridCell}>
      <Text style={[s.gridValue, { fontSize: Math.round(28 * z.s) }, accent && { color: theme.accent }]}>
        {value}
      </Text>
      <Text style={s.gridLabel}>{label}</Text>
    </View>
  );
}

function Tag({ label, theme, outline }: { label: string; theme: Theme; outline?: boolean }) {
  const s = StyleSheet.create(styles(theme));
  return <Text style={[s.tag, outline ? s.tagOutline : s.tagNeutral]}>{label}</Text>;
}

const styles = (t: Theme) => ({
  root: { flex: 1, backgroundColor: t.bg } as ViewStyle,

  segRow: { flexDirection: 'row', gap: 3, paddingHorizontal: 18, paddingTop: 8 } as ViewStyle,
  seg: { flex: 1, height: 2, borderRadius: 2, backgroundColor: t.accent } as ViewStyle,

  topBar: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 18, paddingTop: 10,
  } as ViewStyle,
  closeBtn: {
    width: 32, height: 32, borderRadius: 8, borderWidth: 1, borderColor: t.line,
    alignItems: 'center', justifyContent: 'center',
  } as ViewStyle,
  close: { color: t.text, fontSize: 20, lineHeight: 22 } as TextStyle,
  notFound: { color: t.muted, textAlign: 'center', marginTop: 60 } as TextStyle,

  stage: { flex: 1, position: 'relative', minHeight: 0 } as ViewStyle,
  tapZone: { position: 'absolute', top: 0 } as ViewStyle,

  card: { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, overflow: 'hidden' } as ViewStyle,
  cardInner: { flex: 1, paddingHorizontal: 20, paddingTop: 18 } as ViewStyle,
  cardMain: { flex: 1 } as ViewStyle,

  openerInner: { flex: 1, paddingHorizontal: 20, justifyContent: 'flex-end' } as ViewStyle,
  accentRule: { width: 44, height: 3, borderRadius: 2, backgroundColor: t.accent } as ViewStyle,
  hero: { color: t.text, fontWeight: '800', letterSpacing: -0.5 } as TextStyle,
  lede: { color: t.body, lineHeight: 21 } as TextStyle,
  hairline: { height: 1, backgroundColor: t.line, marginVertical: 4 } as ViewStyle,
  statTriple: { flexDirection: 'row', justifyContent: 'space-between' } as ViewStyle,
  tripleValue: { color: t.text, fontWeight: '800' } as TextStyle,

  kicker: { color: t.accent, fontSize: 11, fontWeight: '700', letterSpacing: 1.4, textTransform: 'uppercase' } as TextStyle,
  kickerMuted: { color: t.muted, fontSize: 11, fontWeight: '600', letterSpacing: 1.2, textTransform: 'uppercase' } as TextStyle,
  microLabel: { color: t.muted, fontSize: 10, letterSpacing: 1.1, textTransform: 'uppercase', marginTop: 2 } as TextStyle,

  megaNumber: { color: t.text, fontWeight: '800', letterSpacing: -2 } as TextStyle,
  h2: { color: t.text, fontWeight: '700' } as TextStyle,
  h2Big: { color: t.text, fontWeight: '800', letterSpacing: -0.3 } as TextStyle,
  body: { color: t.body, lineHeight: 20 } as TextStyle,
  meta: { color: t.muted, fontSize: 12 } as TextStyle,
  metaBody: { color: t.muted, fontSize: 12, lineHeight: 17 } as TextStyle,

  dotWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginVertical: 4 } as ViewStyle,
  dot: { borderRadius: 999, backgroundColor: t.accent } as ViewStyle,

  tagRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 } as ViewStyle,
  tag: { fontSize: 12, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, overflow: 'hidden' } as TextStyle,
  tagNeutral: { backgroundColor: t.surface, color: t.body } as TextStyle,
  tagOutline: { borderWidth: 1, borderColor: t.line, color: t.muted } as TextStyle,

  sendsRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 } as ViewStyle,
  bigNumber: { color: t.text, fontWeight: '800', letterSpacing: -1.5 } as TextStyle,
  bigNumberUnit: { color: t.muted, fontSize: 14, paddingBottom: 10 } as TextStyle,
  rateTrack: { backgroundColor: t.surface, borderRadius: 999, overflow: 'hidden' } as ViewStyle,
  rateFill: { height: '100%' as const, backgroundColor: t.accent, borderRadius: 999 } as ViewStyle,
  spread: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' } as ViewStyle,

  rowName: { color: t.text, fontSize: 14, fontWeight: '700' } as TextStyle,
  barTrack: { flex: 1, backgroundColor: t.surface, borderRadius: 999, overflow: 'hidden' } as ViewStyle,
  barFill: { height: '100%' as const, backgroundColor: t.accent, borderRadius: 999 } as ViewStyle,
  barValue: { color: t.text, fontSize: 13, fontWeight: '700', minWidth: 26, textAlign: 'right' } as TextStyle,

  yearChart: { flexDirection: 'row', alignItems: 'flex-end', gap: 5 } as ViewStyle,
  yearCol: { flex: 1, alignItems: 'center', gap: 5, height: '100%' as const, justifyContent: 'flex-end' } as ViewStyle,
  yearBar: { width: '100%' as const, borderRadius: 4 } as ViewStyle,
  yearLabel: { color: t.muted, fontSize: 10, fontWeight: '600' } as TextStyle,

  panel: { backgroundColor: t.surface, borderRadius: 14, padding: 14, gap: 2 } as ViewStyle,
  panelDashed: { borderWidth: 1, borderStyle: 'dashed', borderColor: t.line, borderRadius: 14, padding: 14, gap: 2 } as ViewStyle,
  panelKicker: { color: t.accent, fontSize: 10, fontWeight: '700', letterSpacing: 1.2, textTransform: 'uppercase' } as TextStyle,
  panelKickerDim: { color: t.muted, fontSize: 10, fontWeight: '700', letterSpacing: 1.2, textTransform: 'uppercase' } as TextStyle,
  panelTitle: { color: t.text, fontWeight: '800' } as TextStyle,
  panelTitleSm: { color: t.text, fontSize: 15, fontWeight: '700' } as TextStyle,
  panelAccent: { color: t.accent, fontSize: 13, fontWeight: '700' } as TextStyle,

  gymRow: { flexDirection: 'row', alignItems: 'center', gap: 9 } as ViewStyle,
  gymName: { color: t.body, fontSize: 12, width: 104 } as TextStyle,
  gymTrack: { flex: 1, height: 8, backgroundColor: t.surface, borderRadius: 999, overflow: 'hidden' } as ViewStyle,
  gymFill: { height: '100%' as const, backgroundColor: t.accent, borderRadius: 999 } as ViewStyle,
  gymCount: { color: t.muted, fontSize: 11, minWidth: 16, textAlign: 'right' } as TextStyle,

  setterCard: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: t.surface, borderRadius: 14, padding: 12 } as ViewStyle,
  setterCardDim: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderStyle: 'dashed', borderColor: t.line, borderRadius: 14, padding: 12 } as ViewStyle,
  avatar: { borderRadius: 999, backgroundColor: t.accent, alignItems: 'center', justifyContent: 'center' } as ViewStyle,
  avatarDim: { borderRadius: 999, backgroundColor: t.line, alignItems: 'center', justifyContent: 'center' } as ViewStyle,
  avatarText: { color: t.onAccent, fontWeight: '800', fontSize: 16 } as TextStyle,
  avatarTextDim: { color: t.muted, fontWeight: '800', fontSize: 16 } as TextStyle,
  setterName: { color: t.text, fontSize: 18, fontWeight: '800' } as TextStyle,
  setterNameSm: { color: t.text, fontSize: 15, fontWeight: '700' } as TextStyle,

  hardestRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 14 } as ViewStyle,
  megaGrade: { fontWeight: '800', letterSpacing: -2 } as TextStyle,
  secondGrade: { color: t.body, fontSize: 22, fontWeight: '800' } as TextStyle,

  gradeChart: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 } as ViewStyle,
  gradeCol: { flex: 1, alignItems: 'center', gap: 4, height: '100%' as const, justifyContent: 'flex-end' } as ViewStyle,
  gradeBar: { width: '100%' as const, borderRadius: 5 } as ViewStyle,
  gradeLabel: { color: t.body, fontSize: 11, fontWeight: '700' } as TextStyle,

  summaryOuter: { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, padding: 16, paddingBottom: 84 } as ViewStyle,
  summaryCard: { flex: 1, borderRadius: 20, overflow: 'hidden', borderWidth: 1, borderColor: t.line } as ViewStyle,
  summaryInner: { flex: 1, padding: 18, gap: 16 } as ViewStyle,
  summaryTitle: { color: t.text, fontSize: 20, fontWeight: '800' } as TextStyle,
  grid: { flexDirection: 'row', flexWrap: 'wrap' } as ViewStyle,
  gridCell: { width: '50%' as const, paddingVertical: 8 } as ViewStyle,
  gridValue: { color: t.text, fontWeight: '800', letterSpacing: -1 } as TextStyle,
  gridLabel: { color: t.muted, fontSize: 10, letterSpacing: 1.1, textTransform: 'uppercase' } as TextStyle,
  summaryRows: { flex: 1, justifyContent: 'space-evenly' } as ViewStyle,
  summaryRowLabel: { color: t.muted, fontSize: 12 } as TextStyle,
  summaryRowValue: { color: t.text, fontSize: 13, fontWeight: '700', flexShrink: 1, textAlign: 'right' } as TextStyle,

  summaryActions: { position: 'absolute', left: 16, right: 16, bottom: 14, flexDirection: 'row', gap: 10 } as ViewStyle,
  btn: { flex: 1, height: 46, borderRadius: 12, alignItems: 'center', justifyContent: 'center' } as ViewStyle,
  btnPrimary: { backgroundColor: t.accent } as ViewStyle,
  btnPrimaryText: { color: t.onAccent, fontWeight: '800' } as TextStyle,
  btnSecondary: { borderWidth: 1, borderColor: t.line } as ViewStyle,
  btnSecondaryText: { color: t.text, fontWeight: '700' } as TextStyle,

  footer: { color: t.muted, fontSize: 11, textAlign: 'center', paddingVertical: 10 } as TextStyle,
});
