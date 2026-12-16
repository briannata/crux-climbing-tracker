/**
 * Everything the stats screen shows, as pure functions over rows.
 *
 * Kept out of the component deliberately: these are the numbers the app
 * makes claims about, and a claim about your hardest send is worth being
 * able to test without rendering anything. src/checks.ts exercises the lot.
 *
 * Two things that are easy to get wrong and are handled here once:
 *
 *  - A row is not a climb. Tally rows carry `count`, so five V3s logged
 *    from the pyramid are one row with count = 5. Everything that counts
 *    climbs sums `count` rather than measuring the array.
 *
 *  - Dates are plain `YYYY-MM-DD` strings from the database and are
 *    compared as strings. Parsing them into Date would drag the device's
 *    timezone in and can shift a late evening session onto the next day.
 */
import { gradeOrder, formatGrade, type Discipline } from './grades.ts';

export type ClimbRow = {
  id: string;
  discipline: Discipline;
  grade_base: string;
  grade_mod: string | null;
  sent: boolean;
  count: number;
  detailed: boolean;
  route_name: string | null;
  attempts: number | null;
  climbed_on: string;
  starred: boolean;
  /** Who can see this climb. Absent on rows fetched before 007. */
  visibility?: 'public' | 'friends' | 'private';
};

/**
 * A session is one trip to the wall. Climbs logged outside a session have
 * no row here, so this counts times you went out, not times you logged.
 */
export type SessionRow = {
  id: string;
  mode: string;
  started_at: string;
  /** Null while a session is still running, or if it was never ended. */
  ended_at: string | null;
};

export type Range = 'month' | 'year' | 'all';
// 'rope' covers top rope and lead together: they share the YDS scale, and
// nobody thinks of their rope pyramid as two separate pyramids.
export type Lens = Discipline | 'all' | 'rope';

// ─── date helpers ──────────────────────────────────────────────────────────

/** Local `YYYY-MM-DD`; never toISOString, which is UTC and shifts evenings. */
export function isoDay(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** The inclusive lower bound of a range, or null for all time. */
export function rangeStart(range: Range, now = new Date()): string | null {
  if (range === 'all') return null;
  const p = (n: number) => String(n).padStart(2, '0');
  return range === 'month'
    ? `${now.getFullYear()}-${p(now.getMonth() + 1)}-01`
    : `${now.getFullYear()}-01-01`;
}

/** ' 2026-12-14' → '2026-12'. */
export function monthOf(day: string): string {
  return day.slice(0, 7);
}

// ─── filtering ─────────────────────────────────────────────────────────────

export function withinLens(rows: ClimbRow[], lens: Lens): ClimbRow[] {
  if (lens === 'all') return rows;
  if (lens === 'rope') return rows.filter(r => r.discipline !== 'boulder');
  return rows.filter(r => r.discipline === lens);
}

export function withinRange(rows: ClimbRow[], range: Range, now = new Date()): ClimbRow[] {
  const from = rangeStart(range, now);
  return from === null ? rows : rows.filter(r => r.climbed_on >= from);
}

/**
 * How many sessions fall in the range, as the lens sees them.
 *
 * `started_at` is a timestamp rather than a plain day, so it has to be
 * parsed — but into the device's local day, matching how the climbs in
 * that session were filed.
 *
 * A session set to 'both' belongs to every lens: you were on the rope and
 * on the boulders, so it counts under either.
 */
export function countSessions(
  sessions: SessionRow[], range: Range, lens: Lens, now = new Date(),
): number {
  const from = rangeStart(range, now);
  return sessions.filter(s => {
    if (from !== null && isoDay(new Date(s.started_at)) < from) return false;
    if (lens === 'all' || s.mode === 'both') return true;
    return lens === 'boulder' ? s.mode === 'boulder' : s.mode === 'rope';
  }).length;
}

// ─── summary ───────────────────────────────────────────────────────────────

export type Summary = {
  climbs: number;
  sends: number;
  attempts: number;
  days: number;
  projects: number;
  hardest: { base: string; mod: string | null } | null;
  hardestLabel: string;
};

export function summarise(rows: ClimbRow[]): Summary {
  let climbs = 0;
  let sends = 0;
  const days = new Set<string>();
  let hardest: { base: string; mod: string | null } | null = null;

  for (const r of rows) {
    const n = r.count > 0 ? r.count : 1;
    climbs += n;
    if (r.sent) sends += n;
    days.add(r.climbed_on);
    // Only a send counts towards your hardest. An attempt on V10 is not a
    // V10, and a grade pyramid that says otherwise is flattering nonsense.
    if (r.sent) {
      if (!hardest || gradeOrder(r.grade_base, r.grade_mod) > gradeOrder(hardest.base, hardest.mod)) {
        hardest = { base: r.grade_base, mod: r.grade_mod };
      }
    }
  }

  return {
    climbs,
    sends,
    attempts: climbs - sends,
    days: days.size,
    // A project is a named climb you have worked and not yet sent. Tally
    // rows have no identity to come back to, so they are never projects.
    projects: rows.filter(r => r.detailed && !r.sent).length,
    hardest,
    hardestLabel: hardest ? formatGrade(hardest.base, hardest.mod) : '—',
  };
}

// ─── pyramid ───────────────────────────────────────────────────────────────

export type Bar = { grade: string; base: string; mod: string | null; sends: number; attempts: number };

/**
 * One bar per grade you have actually touched, hardest first.
 *
 * Empty grades are left out rather than drawn at zero: a pyramid padded with
 * every rung of the scale is mostly blank space, and the shape of what you
 * climb is the thing worth seeing.
 */
export function pyramid(rows: ClimbRow[]): Bar[] {
  const byGrade = new Map<string, Bar>();
  for (const r of rows) {
    const grade = formatGrade(r.grade_base, r.grade_mod);
    const key = `${r.discipline}|${grade}`;
    let bar = byGrade.get(key);
    if (!bar) {
      bar = { grade, base: r.grade_base, mod: r.grade_mod, sends: 0, attempts: 0 };
      byGrade.set(key, bar);
    }
    const n = r.count > 0 ? r.count : 1;
    if (r.sent) bar.sends += n;
    else bar.attempts += n;
  }
  return [...byGrade.values()].sort(
    (a, b) => gradeOrder(b.base, b.mod) - gradeOrder(a.base, a.mod),
  );
}

// ─── progress over time ────────────────────────────────────────────────────

export type MonthStat = { month: string; label: string; climbs: number; hardestLabel: string };

const MONTH_INITIALS = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];

/**
 * The last `span` months up to and including this one, including the empty
 * ones. A gap in the chart is information - it says you did not climb - so
 * dropping blank months would quietly redraw a lay-off as continuous.
 */
export function byMonth(rows: ClimbRow[], span = 12, now = new Date()): MonthStat[] {
  const buckets = new Map<string, ClimbRow[]>();
  for (const r of rows) {
    const m = monthOf(r.climbed_on);
    const list = buckets.get(m);
    if (list) list.push(r); else buckets.set(m, [r]);
  }

  const out: MonthStat[] = [];
  for (let i = span - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const inMonth = buckets.get(key) ?? [];
    const s = summarise(inMonth);
    out.push({ month: key, label: MONTH_INITIALS[d.getMonth()], climbs: s.climbs, hardestLabel: s.hardestLabel });
  }
  return out;
}

// ─── history ───────────────────────────────────────────────────────────────

export type DayGroup = { day: string; rows: ClimbRow[]; climbs: number; hardestLabel: string };

/** Climbs grouped by the day they happened, most recent first. */
export function byDay(rows: ClimbRow[]): DayGroup[] {
  const buckets = new Map<string, ClimbRow[]>();
  for (const r of rows) {
    const list = buckets.get(r.climbed_on);
    if (list) list.push(r); else buckets.set(r.climbed_on, [r]);
  }
  return [...buckets.entries()]
    .sort((a, b) => (a[0] < b[0] ? 1 : -1))
    .map(([day, group]) => {
      const s = summarise(group);
      return { day, rows: group, climbs: s.climbs, hardestLabel: s.hardestLabel };
    });
}

/** '2026-12-14' → 'Sun 14 Dec 2026'. Built from the parts, so no timezone. */
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function prettyDay(day: string, today = isoDay()): string {
  const [y, m, d] = day.split('-').map(Number);
  if (!y || !m || !d) return day;
  if (day === today) return 'Today';
  const weekday = DAYS[new Date(y, m - 1, d).getDay()];
  return `${weekday} ${d} ${MONTHS[m - 1]} ${y}`;
}

// ─── profile ───────────────────────────────────────────────────────────────

/**
 * Hours spent at the wall, from sessions that were actually ended.
 *
 * A session still running, or one left open because the phone died, has no
 * length to measure — counting "now minus started_at" for those would make
 * the total creep upwards on its own, which is worse than leaving it out.
 */
export function hoursOnWall(sessions: SessionRow[]): number {
  let ms = 0;
  for (const s of sessions) {
    if (!s.ended_at) continue;
    const span = new Date(s.ended_at).getTime() - new Date(s.started_at).getTime();
    if (span > 0) ms += span;
  }
  return ms / 3_600_000;
}

/** '38h', or '45m' while there is less than an hour to show. */
export function formatHours(hours: number): string {
  if (hours >= 1) return `${Math.round(hours)}h`;
  const mins = Math.round(hours * 60);
  return mins > 0 ? `${mins}m` : '0h';
}

export type GradeCount = { label: string; n: number };
export type GradeSection = { title: string; rows: GradeCount[] };

/**
 * Lifetime volume per grade, easiest first, split the way the profile
 * reads it: boulders in one section, anything on a rope in the other.
 *
 * Unlike the pyramid this counts every climb, sent or not. The pyramid is
 * a training tool and has to be honest about sends; this is a portrait of
 * what you spend your time on.
 */
export function gradeSections(rows: ClimbRow[]): GradeSection[] {
  const make = (title: string, kept: ClimbRow[]): GradeSection | null => {
    if (kept.length === 0) return null;
    const tally = new Map<string, number>();
    for (const r of kept) {
      tally.set(r.grade_base, (tally.get(r.grade_base) ?? 0) + (r.count > 0 ? r.count : 1));
    }
    const list = [...tally.entries()].map(([label, n]) => ({ label, n }));
    // Easiest first: the shape of a climbing life is a wedge, and it reads
    // as one when the long bars are at the top.
    list.sort((a, b) => gradeOrder(a.label, null) - gradeOrder(b.label, null));
    return { title, rows: list };
  };

  return [
    make('Bouldering', rows.filter(r => r.discipline === 'boulder')),
    make('Sport · lead and top rope', rows.filter(r => r.discipline !== 'boulder')),
  ].filter((s): s is GradeSection => s !== null);
}
