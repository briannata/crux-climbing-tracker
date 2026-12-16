/**
 * The whole profile row, for the one screen that shows all of it.
 *
 * Kept apart from auth-context deliberately: auth needs to know who you
 * are on every screen, and that question should not drag your height and
 * your bio along with it.
 */
import { useCallback, useEffect, useRef, useState } from 'react';

import { useAuth } from './auth-context.tsx';

export type FullProfile = {
  user_id: string;
  username: string;
  display_name: string | null;
  bio: string | null;
  pronouns: string | null;
  height_cm: number | null;
  wingspan_cm: number | null;
  instagram: string | null;
  kilter: string | null;
  tension: string | null;
  /** An https URL or a small data:image URI. See db/008_avatar.sql. */
  avatar_url: string | null;
};

export const PROFILE_FIELDS =
  'user_id,username,display_name,bio,pronouns,height_cm,wingspan_cm,instagram,kilter,tension,avatar_url';

export function useProfile() {
  const { user, api } = useAuth();
  const [full, setFull] = useState<FullProfile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const generation = useRef(0);

  const load = useCallback(async () => {
    if (!user) { setFull(null); return; }
    const mine = ++generation.current;
    try {
      const row = await api.selectOne<FullProfile>('profiles', {
        select: PROFILE_FIELDS,
        where: { user_id: `eq.${user.id}` },
      });
      if (generation.current !== mine) return;
      setFull(row);
      setError(null);
    } catch (err) {
      if (generation.current !== mine) return;
      setError(err instanceof Error ? err.message : 'Could not load your profile.');
    }
  }, [user, api]);

  useEffect(() => { void load(); }, [load]);

  return { full, error, reload: load };
}
