/**
 * A climbing session in progress.
 *
 * Persisted to device storage on every change. A session runs for hours in a
 * gym, on a phone that gets locked, backgrounded and sometimes killed by the
 * OS; losing an evening's tally to a restart would be the worst bug this
 * screen could have, so in-memory state alone is not good enough.
 *
 * Tallies are kept as counts per grade, not as one row per tap. The pyramid
 * only ever shows totals, and sending one row per tap would turn a hundred
 * taps into a hundred inserts.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { type Discipline, formatGrade } from './grades.ts';
import { isoDay } from './stats.ts';
import type { Visibility } from './public-profile.ts';

export type Mode = 'boulder' | 'rope' | 'both';

/** A single tap, kept so undo can take back exactly what was added. */
export type Tally = { discipline: Discipline; base: string; mod: string };

export type SessionState = {
  /** When a timed session was started. null means the climber is just
   *  logging - the pyramid works without a session, and these climbs save
   *  with no session_id rather than being forced into an invented one. */
  startedAt: number | null;
  venueId: string | null;
  venueName: string | null;
  mode: Mode;
  /** Which rope discipline new rope taps are logged as. */
  ropeStyle: 'lead' | 'top_rope';
  mod: string;
  boulderRange: [string, string];
  ropeRange: [string, string];
  /** key is `${discipline}|${base}|${mod}` */
  counts: Record<string, number>;
  /** Append-only tap history, newest last. Undo pops from here. */
  log: Tally[];
};

const KEY = 'crux.session.active';

export const tallyKey = (t: Tally) => `${t.discipline}|${t.base}|${t.mod}`;

export function parseTallyKey(key: string): Tally {
  const [discipline, base, mod = ''] = key.split('|');
  return { discipline: discipline as Discipline, base, mod };
}

export function newSession(partial: Partial<SessionState> = {}): SessionState {
  return {
    startedAt: null,
    venueId: null,
    venueName: null,
    mode: 'boulder',
    ropeStyle: 'lead',
    mod: '',
    boulderRange: ['V1', 'V8'],
    ropeRange: ['5.8', '5.13'],
    counts: {},
    log: [],
    ...partial,
  };
}

export function useSession() {
  const [session, setSession] = useState<SessionState | null>(null);
  const [loading, setLoading] = useState(true);

  // Writes are serialised through a ref so a burst of taps cannot interleave
  // and write a stale snapshot last.
  const latest = useRef<SessionState | null>(null);

  const persist = useCallback(async (next: SessionState | null) => {
    latest.current = next;
    try {
      if (next) await AsyncStorage.setItem(KEY, JSON.stringify(next));
      else await AsyncStorage.removeItem(KEY);
    } catch {
      // Storage failing must not take the session down with it; the in-memory
      // copy is still correct and the next write may well succeed.
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const raw = await AsyncStorage.getItem(KEY);
        if (!cancelled && raw) {
          const parsed = JSON.parse(raw) as SessionState;
          latest.current = parsed;
          setSession(parsed);
        }
      } catch {
        // A corrupt blob should not wedge the screen on every launch.
        await AsyncStorage.removeItem(KEY).catch(() => {});
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  /** Apply a change to the live session and persist the result. */
  const mutate = useCallback((fn: (s: SessionState) => SessionState) => {
    setSession(current => {
      const base = latest.current ?? current;
      if (!base) return current;
      const next = fn(base);
      void persist(next);
      return next;
    });
  }, [persist]);

  /** Begin a timed session, keeping anything already tallied. */
  const start = useCallback((partial: Partial<SessionState> = {}) => {
    const next = { ...(latest.current ?? newSession()), startedAt: Date.now(), ...partial };
    void persist(next);
    setSession(next);
    return next;
  }, [persist]);

  const end = useCallback(() => {
    const finished = latest.current;
    void persist(null);
    setSession(null);
    return finished;
  }, [persist]);

  const add = useCallback((discipline: Discipline, base: string) => {
    // Logging works with no session running, so the first tap creates the
    // tally rather than being dropped on the floor.
    if (!latest.current) {
      const fresh = newSession();
      latest.current = fresh;
      setSession(fresh);
    }
    mutate(s => {
      const tally: Tally = { discipline, base, mod: s.mod };
      const key = tallyKey(tally);
      return {
        ...s,
        counts: { ...s.counts, [key]: (s.counts[key] ?? 0) + 1 },
        log: [...s.log, tally],
      };
    });
  }, [mutate]);

  const undo = useCallback(() => {
    mutate(s => {
      if (s.log.length === 0) return s;
      const last = s.log[s.log.length - 1];
      const key = tallyKey(last);
      const nextCount = Math.max(0, (s.counts[key] ?? 0) - 1);
      const counts = { ...s.counts };
      if (nextCount === 0) delete counts[key];
      else counts[key] = nextCount;
      return { ...s, counts, log: s.log.slice(0, -1) };
    });
  }, [mutate]);

  const set = useCallback((patch: Partial<SessionState>) => {
    // Changing mode or range before the first tap must stick, so this
    // creates the tally too rather than silently doing nothing.
    if (!latest.current) {
      const fresh = newSession();
      latest.current = fresh;
      setSession(fresh);
    }
    mutate(s => ({ ...s, ...patch }));
  }, [mutate]);

  return { session, loading, start, end, add, undo, set, mutate };
}

/**
 * Turn the tallies into rows for the `climbs` table.
 *
 * One row per distinct grade with its count, matching the schema's
 * detailed=false tally shape, so the pyramid and the year total are read from
 * the same rows and cannot disagree.
 */
export function tallyRows(
  session: SessionState,
  userId: string,
  sessionId: string | null,
  visibility: Visibility = 'friends',
) {
  return Object.entries(session.counts)
    .filter(([, count]) => count > 0)
    .map(([key, count]) => {
      const { discipline, base, mod } = parseTallyKey(key);
      return {
        user_id: userId,
        session_id: sessionId,
        discipline,
        grade_base: base,
        grade_mod: mod === '' ? null : mod,
        count,
        detailed: false,
        sent: true,
        // Explicitly the local date. The column defaults to Postgres
        // current_date, which is UTC, so an evening session west of
        // Greenwich was being filed under tomorrow.
        climbed_on: isoDay(),
        // Passed in rather than left to the column default, so a tallied
        // climb and a fully logged one answer "who sees this" the same way.
        // The fallback matches the database default, which keeps a caller
        // that has not loaded the setting yet on the private side.
        visibility,
      };
    });
}

export const totalClimbs = (s: SessionState) =>
  Object.values(s.counts).reduce((a, b) => a + b, 0);

export const formatElapsed = (ms: number) => {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const sec = total % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(sec)}` : `${m}:${pad(sec)}`;
};

export const describeTally = (t: Tally) => formatGrade(t.base, t.mod);
