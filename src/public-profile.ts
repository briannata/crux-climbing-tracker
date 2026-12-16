/**
 * The shape of a profile as a stranger sees it.
 *
 * Every field here can be null for two different reasons — never filled in,
 * or deliberately hidden — and the page must not distinguish them. "No bio"
 * and "bio hidden" look identical to a visitor, which is the point: a
 * hidden section should not announce that something is being hidden.
 */
export type PublicProfile = {
  user_id: string;
  username: string;
  display_name: string | null;
  avatar_url: string | null;
  bio: string | null;
  pronouns: string | null;
  height_cm: number | null;
  wingspan_cm: number | null;
  instagram: string | null;
  kilter: string | null;
  tension: string | null;
  shows_stats: boolean;
  created_at: string;
};

export const PUBLIC_PROFILE_FIELDS =
  'user_id,username,display_name,avatar_url,bio,pronouns,height_cm,wingspan_cm,instagram,kilter,tension,shows_stats,created_at';

/** The sections a climber can hide, in the order the settings screen lists them. */
export type Section = 'photo' | 'bio' | 'body' | 'links' | 'stats';

export type Audience = 'public' | 'friends' | 'private';

export const SECTIONS: { key: Section; label: string; detail: string }[] = [
  { key: 'photo', label: 'Photo', detail: 'Your profile picture' },
  { key: 'bio', label: 'Bio', detail: 'Your bio and pronouns' },
  { key: 'body', label: 'Measurements', detail: 'Height and ape index' },
  { key: 'links', label: 'Links', detail: 'Instagram, Kilter and Tension' },
  { key: 'stats', label: 'Climbing', detail: 'Totals, grades and public climbs' },
];

export const AUDIENCES: Audience[] = ['public', 'friends', 'private'];

export const AUDIENCE_LABEL: Record<Audience, string> = {
  public: 'Everyone',
  friends: 'Friends',
  private: 'Only me',
};

/**
 * What a section is set to.
 *
 * Unset means public, matching profile_section_is_public in
 * db/006_public_profile.sql. The two have to agree: this one decides what
 * the settings screen shows, and that one decides what actually leaves the
 * database. If they ever disagree, the database wins and the screen lies.
 */
export function audienceOf(privacy: unknown, section: Section): Audience {
  if (!privacy || typeof privacy !== 'object') return 'public';
  const value = (privacy as Record<string, unknown>)[section];
  return value === 'friends' || value === 'private' ? value : 'public';
}

export function withAudience(
  privacy: unknown, section: Section, audience: Audience,
): Record<string, Audience> {
  const base: Record<string, Audience> = {};
  for (const { key } of SECTIONS) base[key] = audienceOf(privacy, key);
  base[section] = audience;
  return base;
}

/**
 * The address to hand someone.
 *
 * A username is already constrained to [a-z0-9_], so it needs no escaping —
 * but it is still encoded, because the day that constraint is relaxed is
 * not the day anyone will remember this line.
 */
export function profileUrl(origin: string, username: string): string {
  return `${origin.replace(/\/$/, '')}/u/${encodeURIComponent(username)}`;
}

/** True when a profile has nothing at all to show beyond its name. */
export function isBare(p: PublicProfile): boolean {
  return !p.bio && !p.pronouns && p.height_cm === null && p.wingspan_cm === null
    && !p.instagram && !p.kilter && !p.tension;
}
