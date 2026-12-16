/**
 * Wrapped — the climb log turned into one story per month, and per year.
 *
 * A port of the v1 wrapped onto the v2 data model. The numbers and the copy
 * are deliberately the same, because the point of a wrapped is that it reads
 * the way you remember it reading. What changed is underneath: grades are
 * now (base, mod) pairs rather than parsed strings, gyms are rows rather
 * than free text, and disciplines are an enum.
 *
 * Nothing is stored. The plan called for a `wrapped_cache` table so the
 * archive would be cheap, and that turned out to be solving a problem the
 * app does not have: useClimbs already holds every climb in memory, so a
 * wrapped is arithmetic over rows that are sitting right there. A cache
 * would add a table, a write path, and an invalidation bug waiting to
 * happen the first time a grade is corrected.
 *
 * Two v1 definitions kept on purpose, because changing them would change
 * numbers the climber has already seen:
 *
 *  - A session is a distinct day with climbs on it, not a row in the
 *    sessions table. v2 can track a real timer, but climbs logged without
 *    starting one would vanish from the count, and a wrapped that says you
 *    climbed eight times when you went eleven is wrong in the direction
 *    that stings.
 *  - A visit is one day at one gym. Twenty climbs in an evening is one
 *    visit, which is what makes "home wall" mean anything.
 */
import {
  gradeOrder, formatGrade, type Discipline,
} from './grades.ts';
import type { ClimbRow } from './stats.ts';

/** A climb as wrapped needs it: the stats row plus where and who set it. */
export type WrappedClimb = ClimbRow & {
  venue_id?: string | null;
  setter?: string | null;
};

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
const MONTH_SHORT = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

// ─── periods ───────────────────────────────────────────────────────────────

export type PeriodKind = 'month' | 'year';
export type Period = { kind: PeriodKind; key: string };

/** '2026-07' is a month, '2026' is a year, anything else is not a period. */
export function parsePeriod(key: string | undefined | null): Period | null {
  if (!key) return null;
  if (/^\d{4}$/.test(key)) return { kind: 'year', key };
  if (/^\d{4}-(0[1-9]|1[0-2])$/.test(key)) return { kind: 'month', key };
  return null;
}

export const monthKeyOf = (day: string) => day.slice(0, 7);
export const yearKeyOf = (day: string) => day.slice(0, 4);

export function periodLabel(p: Period): string {
  if (p.kind === 'year') return p.key;
  const [y, m] = p.key.split('-');
  return `${MONTH_NAMES[Number(m) - 1] ?? p.key} ${y}`;
}

export function periodShort(p: Period): string {
  if (p.kind === 'year') return p.key;
  return MONTH_SHORT[Number(p.key.split('-')[1]) - 1] ?? p.key;
}

export function inPeriod(day: string, p: Period): boolean {
  return p.kind === 'year' ? yearKeyOf(day) === p.key : monthKeyOf(day) === p.key;
}

/** Weeks in the period, for the per-week rate. */
const weeksIn = (p: Period) => (p.kind === 'year' ? 52 : 4.3);

// ─── pieces ────────────────────────────────────────────────────────────────

export type GymStat = { name: string; visits: number };
export type SetterStat = { name: string; sends: number };
export type GradeBar = { grade: string; n: number };
export type DisciplineStat = { key: string; discipline: Discipline; sends: number; hardest: string | null };
export type MonthBar = { key: string; short: string; sends: number; hardest: string | null };

const countOf = (c: WrappedClimb) => (c.count > 0 ? c.count : 1);
const sumCount = (climbs: WrappedClimb[]) => climbs.reduce((a, c) => a + countOf(c), 0);

/**
 * How many goes a climb represents. An explicit `attempts` wins; otherwise
 * every logged climb counts as one go, so a bulk-logged "6 V0s" is 6 goes.
 */
const triesFor = (c: WrappedClimb) => Math.max(c.attempts ?? 0, countOf(c));

/** Hardest send in a list, or null. Attempts never count — see summarise(). */
function hardestOf(climbs: WrappedClimb[]): string | null {
  let best: WrappedClimb | null = null;
  for (const c of climbs) {
    if (!best || gradeOrder(c.grade_base, c.grade_mod) > gradeOrder(best.grade_base, best.grade_mod)) {
      best = c;
    }
  }
  return best ? formatGrade(best.grade_base, best.grade_mod) : null;
}

/** Gyms by visit, busiest first. `names` maps venue_id to a display name. */
export function buildGyms(climbs: WrappedClimb[], names: Map<string, string>): GymStat[] {
  const byGym = new Map<string, Set<string>>();
  for (const c of climbs) {
    if (!c.venue_id) continue;
    const name = names.get(c.venue_id);
    if (!name) continue;
    let days = byGym.get(name);
    if (!days) { days = new Set(); byGym.set(name, days); }
    days.add(c.climbed_on);
  }
  return [...byGym.entries()]
    .map(([name, days]) => ({ name, visits: days.size }))
    .sort((a, b) => b.visits - a.visits || a.name.localeCompare(b.name));
}

export function buildSetters(sent: WrappedClimb[]): SetterStat[] {
  const bySetter = new Map<string, number>();
  for (const c of sent) {
    const name = c.setter?.trim();
    if (!name) continue;
    bySetter.set(name, (bySetter.get(name) ?? 0) + countOf(c));
  }
  return [...bySetter.entries()]
    .map(([name, sends]) => ({ name, sends }))
    .sort((a, b) => b.sends - a.sends || a.name.localeCompare(b.name));
}

/**
 * Everyone level at the top of a setter list, and everyone level at the
 * bottom.
 *
 * Ties are common and were being thrown away: taking the first and last
 * of a sorted list names one person and silently drops whoever matched
 * them. With small numbers — a quiet month, two setters on four sends
 * each — that is most of the time.
 *
 * When every setter is level there is no bottom to name. "Most sent" and
 * "least sent" listing the same people says nothing, so the bottom comes
 * back empty and the card shows one group.
 */
export function tiedEnds(setters: SetterStat[]): { most: SetterStat[]; least: SetterStat[] } {
  if (setters.length === 0) return { most: [], least: [] };
  const top = setters[0].sends;
  const bottom = setters[setters.length - 1].sends;
  const most = setters.filter(s => s.sends === top);
  return { most, least: top === bottom ? [] : setters.filter(s => s.sends === bottom) };
}

/** 'Ana', 'Ana and Bo', 'Ana, Bo and Cass'. */
export function nameList(setters: SetterStat[]): string {
  const names = setters.map(s => s.name);
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** Grade bars for the chart — boulders if there are any, else ropes. */
export function buildGrades(sent: WrappedClimb[]): { grades: GradeBar[]; systemLabel: string } {
  const boulders = sent.filter(c => c.discipline === 'boulder');
  const useBoulders = boulders.length > 0;
  const pool = useBoulders ? boulders : sent;

  const counts = new Map<string, number>();
  const order = new Map<string, number>();
  for (const c of pool) {
    // Bucketed on the base grade: a pyramid that splits V4 from V4+ is a
    // pyramid with twice as many bars and half the shape.
    const label = c.grade_base;
    counts.set(label, (counts.get(label) ?? 0) + countOf(c));
    order.set(label, gradeOrder(c.grade_base, null));
  }
  const grades = [...counts.entries()]
    .map(([grade, n]) => ({ grade, n }))
    .sort((a, b) => (order.get(a.grade) ?? 0) - (order.get(b.grade) ?? 0))
    .slice(-6); // the chart fits about six bars
  return { grades, systemLabel: useBoulders ? 'Boulder' : 'Route' };
}

// ─── copy ──────────────────────────────────────────────────────────────────
// Generated from the numbers so a quiet month reads differently from a big
// one. A wrapped that says "what a year!" over four sends is a wrapped
// nobody believes twice.

function openerLine(sessions: number, tries: number, sends: number, kind: PeriodKind): string {
  const unit = kind === 'year' ? 'year' : 'month';
  if (sessions === 0) return `Nothing logged this ${unit}. The wall is still there.`;
  const quiet = kind === 'year' ? 12 : 3;
  const lots = kind === 'year' ? 100 : 12;
  if (sessions <= quiet) {
    return `A quiet one — ${sessions} session${sessions === 1 ? '' : 's'} and ${sends} send${sends === 1 ? '' : 's'}. That still counts.`;
  }
  if (sessions >= lots) return `${sessions} sessions and ${tries} goes. You did not come to hang out.`;
  return `${sessions} sessions, ${tries} goes, ${sends} of them stuck.`;
}

function sessionLine(perWeek: number): string {
  if (perWeek >= 3.5) return 'That is most nights of the week on the wall.';
  if (perWeek >= 2.5) return `About ${perWeek.toFixed(1)} nights a week, steady as a metronome.`;
  if (perWeek >= 1.5) return 'Roughly twice a week, mostly after work.';
  if (perWeek > 0) return 'Life happened. The wall waited.';
  return 'No sessions logged.';
}

function splitLine(b: number, tr: number, lead: number): string {
  const rope = tr + lead;
  if (b > 0 && rope === 0) return 'All boulders this time — the ropes stayed coiled.';
  if (rope > 0 && b === 0) return 'All rope. The pads got a break.';
  if (b > rope * 2) return 'Boulders carried it; rope was a cameo.';
  if (rope > b * 2) return 'Rope volume was the story here.';
  return 'A real mixed diet — boulders and rope traded off.';
}

function progressLine(
  hardBoulder: string | null,
  hardRoute: string | null,
  prevBest: { boulder: string | null; route: string | null },
  kind: PeriodKind,
): string {
  const unit = kind === 'year' ? 'year' : 'month';
  const beatB = hardBoulder && (!prevBest.boulder || gradeOrder(hardBoulder, null) > gradeOrder(prevBest.boulder, null));
  const beatR = hardRoute && (!prevBest.route || gradeOrder(hardRoute, null) > gradeOrder(prevBest.route, null));
  if (beatB && beatR) return `${hardBoulder} and ${hardRoute} — both ceilings moved this ${unit}.`;
  if (beatB) return `${hardBoulder} is a new high point. The ceiling gave.`;
  if (beatR) return `${hardRoute} on rope is a new high point.`;
  const top = hardBoulder ?? hardRoute;
  if (!top) return `No sends logged this ${unit}.`;
  return `${top} was the high point — a base ${unit}, not a peak ${unit}.`;
}

function setterCopy(setters: SetterStat[], taggedSends: number) {
  if (setters.length === 0) return { headline: '', note: '' };
  const { most, least } = tiedEnds(setters);

  if (setters.length === 1) {
    return {
      headline: 'Most sent setter',
      note: `Only ${setters[0].name} got tagged, so there is no least-sent to name.`,
    };
  }
  // Everyone level: one group, and saying so is the whole story.
  if (least.length === 0) {
    return {
      headline: most.length > 1 ? 'All square' : 'Most sent setter',
      note: `${setters.length} setters tagged across ${taggedSends} of your sends, all on ${most[0].sends}.`,
    };
  }
  return {
    headline: 'Most sent, and least sent',
    note: `${setters.length} setters tagged across ${taggedSends} of your sends.`,
  };
}

// ─── the wrapped ───────────────────────────────────────────────────────────

export type Wrapped = {
  kind: PeriodKind;
  /** 'YYYY-MM' or 'YYYY' */
  key: string;
  /** 'July 2026' or '2026' */
  label: string;
  /** 'JUL' or '2026' */
  short: string;

  sends: number;
  tries: number;
  misses: number;
  /** Whole-number percentage, 0–100. */
  rate: number;
  sessions: number;
  visits: number;
  perWeek: string;

  boulderSends: number;
  topRopeSends: number;
  leadSends: number;
  disciplines: DisciplineStat[];

  hardBoulder: string | null;
  hardTopRope: string | null;
  hardLead: string | null;
  hardRoute: string | null;

  gyms: GymStat[];
  gymCount: number;
  topGym: GymStat | null;
  leastGym: GymStat | null;

  setters: SetterStat[];
  /** Everyone level at the top. Never empty when `setters` is not. */
  setMost: SetterStat[];
  /** Everyone level at the bottom, or empty when every setter is level. */
  setLeast: SetterStat[];
  taggedSends: number;

  grades: GradeBar[];
  gradeSystemLabel: string;

  /** Month-by-month bars. Years only; null for a month. */
  months: MonthBar[] | null;
  /** The month with the most sends. Years only. */
  bestMonth: MonthBar | null;

  openerLine: string;
  sessionLine: string;
  splitLine: string;
  progressLine: string;
  setterHeadline: string;
  setterNote: string;
};

function build(
  period: Period,
  climbs: WrappedClimb[],
  names: Map<string, string>,
  prevBest: { boulder: string | null; route: string | null },
): Wrapped {
  const sent = climbs.filter(c => c.sent);

  const sends = sumCount(sent);
  const tries = climbs.reduce((a, c) => a + triesFor(c), 0);
  const misses = Math.max(0, tries - sends);
  const rate = tries > 0 ? Math.round((sends / tries) * 100) : 0;

  const sessions = new Set(climbs.map(c => c.climbed_on)).size;
  const gyms = buildGyms(climbs, names);
  const visits = gyms.reduce((a, g) => a + g.visits, 0) || sessions;
  const perWeekNum = sessions / weeksIn(period);

  const of = (d: Discipline) => sent.filter(c => c.discipline === d);
  const boulder = of('boulder');
  const topRope = of('top_rope');
  const lead = of('lead');
  const rope = sent.filter(c => c.discipline !== 'boulder');

  const hardBoulder = hardestOf(boulder);
  const hardTopRope = hardestOf(topRope);
  const hardLead = hardestOf(lead);
  const hardRoute = hardestOf(rope);

  const disciplines: DisciplineStat[] = ([
    { key: 'Boulder', discipline: 'boulder' as const, sends: sumCount(boulder), hardest: hardBoulder },
    { key: 'Top rope', discipline: 'top_rope' as const, sends: sumCount(topRope), hardest: hardTopRope },
    { key: 'Lead', discipline: 'lead' as const, sends: sumCount(lead), hardest: hardLead },
  ]).filter(d => d.sends > 0);

  const setters = buildSetters(sent);
  const ends = tiedEnds(setters);
  const taggedSends = setters.reduce((a, s) => a + s.sends, 0);
  const { headline, note } = setterCopy(setters, taggedSends);
  const { grades, systemLabel } = buildGrades(sent);

  // A year gets its shape drawn month by month. A month has no equivalent
  // worth drawing: twenty-eight bars of one or two climbs is noise.
  let months: MonthBar[] | null = null;
  let bestMonth: MonthBar | null = null;
  if (period.kind === 'year') {
    months = Array.from({ length: 12 }, (_, i) => {
      const key = `${period.key}-${String(i + 1).padStart(2, '0')}`;
      const inMonth = sent.filter(c => monthKeyOf(c.climbed_on) === key);
      return { key, short: MONTH_SHORT[i], sends: sumCount(inMonth), hardest: hardestOf(inMonth) };
    });
    bestMonth = months.reduce<MonthBar | null>(
      (best, m) => (m.sends > 0 && (!best || m.sends > best.sends) ? m : best), null,
    );
  }

  return {
    kind: period.kind,
    key: period.key,
    label: periodLabel(period),
    short: periodShort(period),

    sends, tries, misses, rate, sessions, visits,
    perWeek: perWeekNum.toFixed(1),

    boulderSends: sumCount(boulder),
    topRopeSends: sumCount(topRope),
    leadSends: sumCount(lead),
    disciplines,

    hardBoulder, hardTopRope, hardLead, hardRoute,

    gyms,
    gymCount: gyms.length,
    topGym: gyms[0] ?? null,
    leastGym: gyms.length > 1 ? gyms[gyms.length - 1] : null,

    setters,
    setMost: ends.most,
    setLeast: ends.least,
    taggedSends,

    grades,
    gradeSystemLabel: systemLabel,
    months,
    bestMonth,

    openerLine: openerLine(sessions, tries, sends, period.kind),
    sessionLine: sessionLine(perWeekNum),
    splitLine: splitLine(sumCount(boulder), sumCount(topRope), sumCount(lead)),
    progressLine: progressLine(hardBoulder, hardRoute, prevBest, period.kind),
    setterHeadline: headline,
    setterNote: note,
  };
}

/**
 * Every period that has climbs, newest first.
 *
 * Built oldest-first inside so each one can compare itself to the best that
 * came before it: "a new high point" has to mean new, and that needs the
 * running best rather than the whole log.
 */
export function allWrapped(
  climbs: WrappedClimb[], names: Map<string, string> = new Map(),
): Wrapped[] {
  const buckets = new Map<string, WrappedClimb[]>();
  const add = (key: string, c: WrappedClimb) => {
    const list = buckets.get(key);
    if (list) list.push(c); else buckets.set(key, [c]);
  };
  for (const c of climbs) {
    add(monthKeyOf(c.climbed_on), c);
    add(yearKeyOf(c.climbed_on), c);
  }

  // Oldest first as plain strings, which puts '2026' ahead of '2026-01'
  // because a prefix sorts first. That is what we want: a year is built
  // before its own months, so it is measured against the years behind it
  // rather than against the months inside it — which it would always tie.
  const keys = [...buckets.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

  const best = { boulder: null as string | null, route: null as string | null };
  const out: Wrapped[] = [];

  for (const key of keys) {
    const period = parsePeriod(key);
    if (!period) continue;
    const rows = buckets.get(key)!;
    out.push(build(period, rows, names, { ...best }));

    // Only months roll the running best forward. A year contains its own
    // months, so letting it contribute too would have every year beaten
    // by itself and no ceiling would ever read as new.
    if (period.kind === 'month') {
      const sent = rows.filter(c => c.sent);
      const b = hardestOf(sent.filter(c => c.discipline === 'boulder'));
      const r = hardestOf(sent.filter(c => c.discipline !== 'boulder'));
      if (b && (!best.boulder || gradeOrder(b, null) > gradeOrder(best.boulder, null))) best.boulder = b;
      if (r && (!best.route || gradeOrder(r, null) > gradeOrder(best.route, null))) best.route = r;
    }
  }

  return out.reverse();
}

export function wrappedFor(
  climbs: WrappedClimb[], key: string, names: Map<string, string> = new Map(),
): Wrapped | null {
  return allWrapped(climbs, names).find(w => w.key === key) ?? null;
}

/** The archive: years newest first, each with its months newest first. */
export type ArchiveYear = { year: Wrapped; months: Wrapped[] };

export function archive(
  climbs: WrappedClimb[], names: Map<string, string> = new Map(),
): ArchiveYear[] {
  const all = allWrapped(climbs, names);
  return all
    .filter(w => w.kind === 'year')
    .map(year => ({
      year,
      months: all.filter(w => w.kind === 'month' && w.key.startsWith(`${year.key}-`)),
    }));
}

// ─── what to offer when the app opens ──────────────────────────────────────

/** The month before `now`, as 'YYYY-MM'. */
export function previousMonthKey(now = new Date()): string {
  const d = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

/**
 * The wrapped worth putting in front of someone when they open the app,
 * or null.
 *
 * This is the plan's "generated on the 1st" without the push notification:
 * the same moment, surfaced where they already are rather than on the lock
 * screen. A notification you cannot send twice has to be timed perfectly;
 * a card on the home screen just waits.
 *
 * Only a period that has *finished* is offered. A wrapped for the month
 * you are standing in is a half-told story, and offering it on the 3rd
 * would spend the moment on three sessions.
 *
 * Only the period that just ended, too. Opening the app in March should
 * not produce a queue of every month since you joined, so a wrapped that
 * went unopened stays in the archive rather than following you around.
 *
 * In January the year outranks December — it is the bigger story, and
 * December is still one tap away in the archive. If the year has already
 * been seen, December gets its turn.
 */
export function wrappedToOffer(
  climbs: WrappedClimb[],
  seen: readonly string[],
  now = new Date(),
): Period | null {
  const dismissed = new Set(seen);
  const hasClimbs = (key: string) => climbs.some(c => c.climbed_on.startsWith(key));

  const offer = (key: string, kind: PeriodKind): Period | null =>
    !dismissed.has(key) && hasClimbs(key) ? { kind, key } : null;

  // January: last year first, then last December.
  if (now.getMonth() === 0) {
    const year = offer(String(now.getFullYear() - 1), 'year');
    if (year) return year;
  }
  return offer(previousMonthKey(now), 'month');
}

// ─── cards ─────────────────────────────────────────────────────────────────

/** Which story cards this period has enough data to show. */
export type WrappedCard =
  | 'opener' | 'sessions' | 'sends' | 'split' | 'months' | 'gyms' | 'setters' | 'hardest' | 'summary';

export function cardsFor(w: Wrapped): WrappedCard[] {
  const cards: WrappedCard[] = ['opener', 'sessions', 'sends'];
  if (w.disciplines.length > 0) cards.push('split');
  if (w.months && w.months.some(m => m.sends > 0)) cards.push('months');
  if (w.gyms.length > 0) cards.push('gyms');
  if (w.setters.length > 0) cards.push('setters');
  if (w.grades.length > 0 || w.hardBoulder || w.hardRoute) cards.push('hardest');
  cards.push('summary');
  return cards;
}

/** Plain-text recap for the share sheet. */
export function shareText(w: Wrapped): string {
  const lines = [
    `${w.label} — Crux Wrapped`,
    ``,
    `${w.sends} sends across ${w.sessions} session${w.sessions === 1 ? '' : 's'} (${w.rate}% send rate)`,
  ];
  if (w.hardBoulder) lines.push(`Hardest boulder: ${w.hardBoulder}`);
  if (w.hardRoute) lines.push(`Hardest route: ${w.hardRoute}`);
  if (w.topGym) lines.push(`Home wall: ${w.topGym.name} (${w.topGym.visits} visits)`);
  if (w.setMost.length > 0) {
    lines.push(`Most sent setter${w.setMost.length > 1 ? 's' : ''}: ${nameList(w.setMost)} (${w.setMost[0].sends})`);
  }
  if (w.setLeast.length > 0) {
    lines.push(`Least sent setter${w.setLeast.length > 1 ? 's' : ''}: ${nameList(w.setLeast)} (${w.setLeast[0].sends})`);
  }
  if (w.bestMonth) lines.push(`Biggest month: ${w.bestMonth.short} (${w.bestMonth.sends} sends)`);
  return lines.join('\n');
}
