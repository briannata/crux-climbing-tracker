import { useCallback, useEffect, useState } from 'react';

import { useAuth } from './auth-context.tsx';
import { PUBLIC_PROFILE_FIELDS, type PublicProfile } from './public-profile.ts';
import type { ClimbRow } from './stats.ts';

export type PublicState = 'loading' | 'found' | 'missing' | 'failed';

/** The same columns the owner's own screens read, so the maths matches. */
/**
 * `count` is quoted on purpose, and must stay quoted.
 *
 * PostgREST reads a bare `count` in a select list as the aggregate
 * function, not as our column, and answers 1 for every row — no error, no
 * warning, just a column of ones. Every tally row then counts as a single
 * climb, so "6 V0s" reads as one. Quoting it names the column.
 */
const CLIMB_FIELDS =
  'id,discipline,grade_base,grade_mod,sent,"count",detailed,starred,route_name,attempts,climbed_on';

/**
 * A profile by username, read exactly as a stranger would read it.
 *
 * Everything here goes through `publicApi`, which always uses the guest
 * token even when someone is signed in. That is what makes this screen an
 * honest preview of your own page: if you can see it here, so can anyone.
 *
 * The climbs are not filtered by this code. They cannot be — the row-level
 * policy on `climbs` returns only public ones to a guest, so whatever comes
 * back is already what a visitor is allowed to see.
 */
export function usePublicProfile(username: string | null) {
  const { publicApi } = useAuth();
  const [state, setState] = useState<PublicState>('loading');
  const [profile, setProfile] = useState<PublicProfile | null>(null);
  const [climbs, setClimbs] = useState<ClimbRow[]>([]);

  const load = useCallback(async () => {
    if (!username) { setState('missing'); return; }
    setState('loading');
    try {
      const found = await publicApi.selectOne<PublicProfile>('public_profiles', {
        select: PUBLIC_PROFILE_FIELDS,
        // citext, so the column already matches case-insensitively; eq is
        // enough and avoids ilike's wildcard characters entirely.
        where: { username: `eq.${username.toLowerCase()}` },
      });
      if (!found) { setProfile(null); setClimbs([]); setState('missing'); return; }
      setProfile(found);
      setState('found');

      if (!found.shows_stats) { setClimbs([]); return; }
      const rows = await publicApi.select<ClimbRow>('climbs', {
        select: CLIMB_FIELDS,
        where: { user_id: `eq.${found.user_id}` },
        order: 'climbed_on.desc',
        limit: 2000,
      });
      setClimbs(rows);
    } catch {
      // A profile that will not load is not the same as one that is not
      // there, and telling someone "no such climber" when the network
      // dropped would be a lie.
      setState('failed');
    }
  }, [publicApi, username]);

  useEffect(() => { void load(); }, [load]);

  return { state, profile, climbs, reload: load };
}
