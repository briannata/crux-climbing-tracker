/**
 * The climber's own climbs, fetched once and shared by stats and history.
 *
 * Aggregation happens on the device rather than in SQL. For a personal
 * logbook that is the right trade: one request answers every question the
 * stats screen asks, instead of a round trip per lens and range, and the
 * numbers stay consistent with each other because they all come from the
 * same snapshot. It does not scale forever, hence the cap below.
 */
import { useCallback, useEffect, useRef, useState } from 'react';

import { useAuth } from './auth-context.tsx';
import type { ClimbRow, SessionRow } from './stats.ts';

/**
 * Enough for years of climbing, and a hard stop rather than a silent
 * truncation: `capped` is surfaced so the screen can say so instead of
 * quietly under-reporting a total.
 */
const CAP = 2000;

const FIELDS =
  'id,discipline,grade_base,grade_mod,sent,count,detailed,route_name,attempts,climbed_on,starred,visibility';

export function useClimbs() {
  const { user, api } = useAuth();
  const [rows, setRows] = useState<ClimbRow[] | null>(null);
  const [sessions, setSessions] = useState<SessionRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const generation = useRef(0);

  const load = useCallback(async (quiet = false) => {
    if (!user) { setRows([]); setSessions([]); return; }
    const mine = ++generation.current;
    if (quiet) setRefreshing(true);
    try {
      // Fetched together so the session count and the climbs it counts
      // come from the same moment.
      const [data, visits] = await Promise.all([
        api.select<ClimbRow>('climbs', {
          select: FIELDS,
          where: { user_id: `eq.${user.id}` },
          order: 'climbed_on.desc',
          limit: CAP,
        }),
        api.select<SessionRow>('sessions', {
          select: 'id,mode,started_at,ended_at',
          where: { user_id: `eq.${user.id}` },
          order: 'started_at.desc',
          limit: CAP,
        }),
      ]);
      // A slow response from a previous identity must not overwrite the
      // current one's data.
      if (generation.current !== mine) return;
      setRows(data);
      setSessions(visits);
      setError(null);
    } catch (err) {
      if (generation.current !== mine) return;
      setRows([]);
      setSessions([]);
      setError(err instanceof Error ? err.message : 'Could not load your climbs.');
    } finally {
      if (generation.current === mine) setRefreshing(false);
    }
  }, [user, api]);

  useEffect(() => { load(); }, [load]);

  return {
    rows,
    sessions,
    error,
    refreshing,
    capped: (rows?.length ?? 0) >= CAP,
    reload: () => load(true),
  };
}
