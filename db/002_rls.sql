-- Crux 2.0 — row-level security
--
-- Identity comes from auth.uid() (pg_session_jwt), which returns the uuid in
-- the request JWT's `sub`. With no valid JWT it is null, so every policy
-- below fails closed for an anonymous caller.
--
-- Scope note: "friends" visibility is accepted and stored, but until the
-- follows table exists it behaves as private to everyone but the owner. That
-- is the safe direction to be wrong in — it never over-shares — and the
-- friends clauses get added in the same migration that adds follows.

-- ─── Profiles ──────────────────────────────────────────────────────────────
-- Profiles are readable by anyone: the whole point is a shareable username
-- page. Per-section privacy (bio, photo, stats) is column-level, not
-- row-level, so it is NOT enforced here — see the note at the foot.
drop policy if exists profiles_read on profiles;
create policy profiles_read on profiles
  for select using (true);

drop policy if exists profiles_insert_own on profiles;
create policy profiles_insert_own on profiles
  for insert with check (user_id = auth.uid());

drop policy if exists profiles_update_own on profiles;
create policy profiles_update_own on profiles
  for update using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists profiles_delete_own on profiles;
create policy profiles_delete_own on profiles
  for delete using (user_id = auth.uid());

-- ─── Venues ────────────────────────────────────────────────────────────────
-- A shared registry: everyone reads, signed-in users may add one that is
-- missing, but only the creator can edit their own unverified entry. Nobody
-- deletes a venue from the client — other people's sessions point at it.
drop policy if exists venues_read on venues;
create policy venues_read on venues
  for select using (true);

drop policy if exists venues_insert_signed_in on venues;
create policy venues_insert_signed_in on venues
  for insert with check (auth.uid() is not null and created_by = auth.uid());

drop policy if exists venues_update_own_unverified on venues;
create policy venues_update_own_unverified on venues
  for update using (created_by = auth.uid() and not verified)
  with check (created_by = auth.uid());

-- ─── Sessions ──────────────────────────────────────────────────────────────
drop policy if exists sessions_read on sessions;
create policy sessions_read on sessions
  for select using (user_id = auth.uid() or visibility = 'public');

drop policy if exists sessions_insert_own on sessions;
create policy sessions_insert_own on sessions
  for insert with check (user_id = auth.uid());

drop policy if exists sessions_update_own on sessions;
create policy sessions_update_own on sessions
  for update using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists sessions_delete_own on sessions;
create policy sessions_delete_own on sessions
  for delete using (user_id = auth.uid());

-- ─── Climbs ────────────────────────────────────────────────────────────────
drop policy if exists climbs_read on climbs;
create policy climbs_read on climbs
  for select using (user_id = auth.uid() or visibility = 'public');

drop policy if exists climbs_insert_own on climbs;
create policy climbs_insert_own on climbs
  for insert with check (user_id = auth.uid());

drop policy if exists climbs_update_own on climbs;
create policy climbs_update_own on climbs
  for update using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists climbs_delete_own on climbs;
create policy climbs_delete_own on climbs
  for delete using (user_id = auth.uid());

-- ─── Climb media ───────────────────────────────────────────────────────────
-- Media follows its climb: visible exactly when the climb is, so a public
-- climb's photos are public and a private climb's are not.
drop policy if exists climb_media_read on climb_media;
create policy climb_media_read on climb_media
  for select using (
    exists (
      select 1 from climbs c
      where c.id = climb_media.climb_id
        and (c.user_id = auth.uid() or c.visibility = 'public')
    )
  );

drop policy if exists climb_media_insert_own on climb_media;
create policy climb_media_insert_own on climb_media
  for insert with check (
    user_id = auth.uid()
    and exists (select 1 from climbs c where c.id = climb_id and c.user_id = auth.uid())
  );

drop policy if exists climb_media_update_own on climb_media;
create policy climb_media_update_own on climb_media
  for update using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists climb_media_delete_own on climb_media;
create policy climb_media_delete_own on climb_media
  for delete using (user_id = auth.uid());

-- ─── Settings ──────────────────────────────────────────────────────────────
-- Nobody else reads your settings: they carry privacy choices and would leak
-- what you are hiding.
drop policy if exists settings_own on user_settings;
create policy settings_own on user_settings
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ─── Known gap, deliberately left ──────────────────────────────────────────
-- Per-section profile privacy (bio / photo / stats shown to public, friends or
-- nobody) cannot be expressed in row-level security, because it hides COLUMNS
-- of a row the caller may legitimately read. Enforcing it in the client would
-- be theatre: the Data API would still return the hidden fields.
--
-- The fix is a view that nulls each field according to user_settings.privacy,
-- with the base table readable only by its owner. That lands with the follows
-- table, since "friends" needs both. Until then `profiles` is fully readable
-- and the settings are stored but not enforced.
