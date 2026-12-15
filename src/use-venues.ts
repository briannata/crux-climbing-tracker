/**
 * Loading and adding venues.
 *
 * Split from src/venues.ts so the pure helpers there — the ones that decide
 * what counts as the same venue — can be tested without pulling React and
 * React Native into the test run.
 */
import { useCallback, useEffect, useRef, useState } from 'react';

import { useAuth } from './auth-context.tsx';
import { ApiError } from './api.ts';
import { normaliseVenueName, type Venue, type VenueKind } from './venues.ts';

/** Enough for any one city's worth; the search filters locally. */
const CAP = 500;

export function useVenues() {
  const { user, api } = useAuth();
  const [venues, setVenues] = useState<Venue[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const generation = useRef(0);

  const load = useCallback(async () => {
    const mine = ++generation.current;
    setLoading(true);
    try {
      const rows = await api.select<Venue>('venues', {
        select: 'id,kind,name,address,lat,lng',
        order: 'name.asc',
        limit: CAP,
      });
      if (generation.current !== mine) return;
      setVenues(rows);
      setError(null);
    } catch (err) {
      if (generation.current !== mine) return;
      setError(err instanceof Error ? err.message : 'Could not load venues.');
    } finally {
      if (generation.current === mine) setLoading(false);
    }
  }, [api]);

  useEffect(() => { void load(); }, [load]);

  /**
   * Adds a venue and returns it. If someone else added the same name
   * first the unique index rejects it, and rather than surfacing a
   * conflict this fetches theirs and hands that back: the climber asked
   * for a venue with that name, and now there is one.
   */
  const add = useCallback(async (
    name: string,
    kind: VenueKind,
    place: { lat: number; lng: number; address: string | null } | null = null,
  ): Promise<Venue> => {
    if (!user) throw new Error('Not signed in.');
    const clean = normaliseVenueName(name);
    if (clean.length < 2) throw new Error('That name is too short.');
    try {
      const [row] = await api.insert<Venue>('venues', {
        name: clean,
        kind,
        created_by: user.id,
        lat: place?.lat ?? null,
        lng: place?.lng ?? null,
        address: place?.address ?? null,
      });
      setVenues(list => [...list, row].sort((a, b) => a.name.localeCompare(b.name)));
      return row;
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        const existing = await api.selectOne<Venue>('venues', {
          select: 'id,kind,name,address,lat,lng',
          where: { name: `ilike.${clean}`, kind: `eq.${kind}` },
        });
        if (existing) {
          setVenues(list => (list.some(v => v.id === existing.id) ? list : [...list, existing]));
          return existing;
        }
      }
      throw err;
    }
  }, [api, user]);

  return { venues, loading, error, reload: load, add };
}
