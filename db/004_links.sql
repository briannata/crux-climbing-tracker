-- ─── Profile links ─────────────────────────────────────────────────────────
-- Handles, not URLs. Storing "briannata" rather than a full link keeps the
-- display short, survives the sites changing their URL shape, and means a
-- pasted link cannot smuggle a different destination into someone's profile.
alter table profiles add column if not exists instagram text;
alter table profiles add column if not exists kilter    text;
alter table profiles add column if not exists tension   text;

-- Instagram's own rule: letters, digits, dots and underscores, up to 30.
alter table profiles drop constraint if exists instagram_shape;
alter table profiles add constraint instagram_shape
  check (instagram is null or instagram ~ '^[A-Za-z0-9._]{1,30}$');

-- The board apps are looser about names, so this only rules out the things
-- that would break a link: whitespace, slashes and at-signs.
alter table profiles drop constraint if exists kilter_shape;
alter table profiles add constraint kilter_shape
  check (kilter is null or kilter ~ '^[^\s@/]{1,40}$');

alter table profiles drop constraint if exists tension_shape;
alter table profiles add constraint tension_shape
  check (tension is null or tension ~ '^[^\s@/]{1,40}$');

-- ─── Venues ────────────────────────────────────────────────────────────────
-- Two climbers adding "TRC Durham" on the same evening should end up at one
-- venue, not two. Case-insensitive, so "trc durham" collides as well.
create unique index if not exists venues_name_kind_idx on venues (lower(name), kind);

-- profiles already has RLS and policies from 001/002; adding columns to it
-- changes neither. No new table here, so nothing new to secure.
