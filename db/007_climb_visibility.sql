-- ─── Making a climb public ─────────────────────────────────────────────────
-- 006 gave the profile a per-section privacy control, including one for
-- "Climbing". It gates a block that can never have anything in it: every
-- climb defaults to 'friends', nothing in the app can change that, and
-- 'friends' behaves as private until follows exists. So the toggle was real
-- and the thing it toggled was always empty.
--
-- The column already exists on climbs and sessions and the policies already
-- read it. What was missing is a way to choose — and, more useful than
-- choosing one at a time, a way to say what new climbs should be.

alter table user_settings
  add column if not exists default_visibility visibility not null default 'friends';

comment on column user_settings.default_visibility is
  'What a newly logged climb is set to. The app reads it when creating a climb; the database does not apply it, so changing it never alters a climb already logged.';

-- Deliberately NOT a column default on `climbs`, and deliberately not applied
-- by a trigger. A climber who later decides to go public should not find
-- that every climb they ever logged went public with them — the setting
-- answers "what next", never "what already happened".
