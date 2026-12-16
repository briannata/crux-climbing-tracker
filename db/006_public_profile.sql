-- ─── The shareable profile ─────────────────────────────────────────────────
-- 002_rls.sql left this gap on purpose and described the fix:
--
--   "Per-section profile privacy cannot be expressed in row-level security,
--    because it hides COLUMNS of a row the caller may legitimately read.
--    Enforcing it in the client would be theatre: the Data API would still
--    return the hidden fields. The fix is a view that nulls each field
--    according to user_settings.privacy, with the base table readable only
--    by its owner."
--
-- A link you can send to someone is exactly what makes that gap matter, so
-- it closes here rather than later. Two things change:
--
--   1. `profiles` stops being world-readable. Only the owner reads the base
--      table, so there is no longer any route to another climber's raw row.
--   2. `public_profiles` is the only public face, and it nulls each section
--      according to the owner's settings before the data leaves Postgres.
--
-- 'friends' is accepted and stored, and behaves as private until the follows
-- table exists — the same direction 002 chose for climbs. Being wrong this
-- way never over-shares.

-- ─── Which sections a profile shows ────────────────────────────────────────
-- Missing means public: a climber who has never opened the privacy settings
-- has a profile that works, and a section is only populated if they chose to
-- fill it in. Anything that is not exactly 'public' hides, so a typo or a
-- value from a future version fails closed.
create or replace function profile_section_is_public(privacy jsonb, section text)
returns boolean
language sql
immutable
parallel safe
as $$
  select coalesce(privacy ->> section, 'public') = 'public';
$$;

comment on function profile_section_is_public(jsonb, text) is
  'True when a profile section is shown to everyone. Unset means public; anything other than ''public'' hides.';

-- ─── The public face ───────────────────────────────────────────────────────
-- Deliberately NOT security_invoker: the view must read every climber's row
-- to serve anyone's profile, so it runs with the owner's rights and does the
-- filtering itself. Everything it exposes is listed here explicitly — a
-- `select *` would silently publish any column added later.
create or replace view public_profiles
with (security_barrier = true) as
select
  p.user_id,
  p.username,
  p.display_name,
  case when profile_section_is_public(s.privacy, 'photo') then p.avatar_url end as avatar_url,

  case when profile_section_is_public(s.privacy, 'bio') then p.bio end       as bio,
  case when profile_section_is_public(s.privacy, 'bio') then p.pronouns end  as pronouns,

  case when profile_section_is_public(s.privacy, 'body') then p.height_cm end   as height_cm,
  case when profile_section_is_public(s.privacy, 'body') then p.wingspan_cm end as wingspan_cm,

  case when profile_section_is_public(s.privacy, 'links') then p.instagram end as instagram,
  case when profile_section_is_public(s.privacy, 'links') then p.kilter end    as kilter,
  case when profile_section_is_public(s.privacy, 'links') then p.tension end   as tension,

  -- Not a column but a gate: whether the page may show their climbing at
  -- all. The climbs themselves are still filtered by their own row-level
  -- policy, so this hides a summary rather than guarding the data.
  profile_section_is_public(s.privacy, 'stats') as shows_stats,

  p.created_at
from profiles p
left join user_settings s on s.user_id = p.user_id;

comment on view public_profiles is
  'The only public face of a profile. Sections are nulled per user_settings.privacy before leaving the database.';

-- ─── Who may read what ─────────────────────────────────────────────────────
-- The base table loses its world-readable policy. Owners keep full access
-- through the policies in 002_rls.sql.
drop policy if exists profiles_read on profiles;
create policy profiles_read on profiles
  for select using (user_id = auth.uid());

-- A profile link is for sending to people, and most of them do not have an
-- account. `anonymous` has had no grants at all until now, so a signed-out
-- visitor saw nothing at all; this view is the single thing they may read,
-- and it is never the table.
-- A guest reaches the Data API with a short-lived token from Neon Auth's
-- /token/anonymous, carrying "role": "anonymous" and no subject. It is still
-- a JWT — the Data API rejects a request with no Authorization header
-- outright — but it needs no account, which is what makes a profile link
-- work for someone who has never heard of Crux.
--
-- The role starts with no permissions at all, including no access to the
-- schema itself, so each line below is a deliberate decision about what a
-- stranger may read.
grant usage on schema public to anonymous;

-- Read only, and said twice. Neon grants a new relation to `authenticated`
-- by default, which handed out INSERT, UPDATE and DELETE on this view. The
-- writes happen to fail today because a view over a join is not
-- auto-updatable — but that is Postgres declining, not us. This view runs
-- with the owner's rights and does not consult the policies on `profiles`,
-- so a writable version of it would be a way around row-level security
-- entirely. Revoke first, then grant exactly what is wanted.
revoke all on public_profiles from anonymous, authenticated;
grant select on public_profiles to anonymous, authenticated;

-- Their climbing, still filtered by the climbs policy from 002: auth.uid()
-- is null for a guest, so `user_id = auth.uid()` never matches and only
-- `visibility = 'public'` rows come back. The grant opens the table; the
-- policy decides the rows.
grant select on climbs to anonymous;

-- The venue registry is already world-readable to members and carries no
-- personal data — without it a public climb has a gym id and no name.
grant select on venues to anonymous;

-- Deliberately no grant on `profiles` for anonymous, not even one column.
-- Claiming a username needs to know what is taken, and that check runs
-- before there is a session to run it with — so it asks the view, which
-- lists every username and nothing else that is not already public.
