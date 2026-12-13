-- Crux 2.0 — core schema (Neon Postgres 18)
--
--   node db/migrate.mjs db/001_core.sql db/002_rls.sql
--
-- Shaped by the design work: grades are base + optional modifier + discipline,
-- sport splits into lead and top rope, and the two logging paths (pyramid
-- tally, detailed form) share one table so counts can never disagree.
--
-- Identity comes from Neon Auth, whose users live in neon_auth.user with a
-- uuid primary key. Every user_id here is a real foreign key to that table,
-- and auth.uid() (from pg_session_jwt) returns the same uuid, so RLS compares
-- like for like with no casting.

create extension if not exists "pgcrypto";
create extension if not exists "citext";
-- Supplies auth.uid() / auth.user_id() from the request's JWT. Without it
-- every policy in 002_rls.sql would fail closed.
create extension if not exists "pg_session_jwt";

-- ─── Enums ─────────────────────────────────────────────────────────────────
do $$ begin
  create type discipline as enum ('boulder', 'top_rope', 'lead');
exception when duplicate_object then null; end $$;

do $$ begin
  create type venue_kind as enum ('gym', 'crag');
exception when duplicate_object then null; end $$;

do $$ begin
  create type visibility as enum ('public', 'friends', 'private');
exception when duplicate_object then null; end $$;

-- ─── Profiles ──────────────────────────────────────────────────────────────
create table if not exists profiles (
  user_id        uuid primary key references neon_auth."user"(id) on delete cascade,
  username       citext not null unique,
  display_name   text,
  bio            text,
  pronouns       text,
  avatar_url     text,
  height_cm      numeric(5,1),
  -- The span, not the index: ape index is span minus height, and deriving it
  -- keeps the two from drifting apart.
  wingspan_cm    numeric(5,1),
  home_venue_id  uuid,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint username_shape check (username ~ '^[a-z0-9_]{3,30}$')
);

-- ─── Venues ────────────────────────────────────────────────────────────────
-- Gyms and crags in one table; `kind` separates them. Outdoor tagging in the
-- yearly wrapped depends on crags living here too.
create table if not exists venues (
  id          uuid primary key default gen_random_uuid(),
  kind        venue_kind not null default 'gym',
  name        text not null,
  address     text,
  lat         double precision,
  lng         double precision,
  created_by  uuid references profiles(user_id) on delete set null,
  verified    boolean not null default false,
  created_at  timestamptz not null default now()
);

-- Bounding-box prefilter for "which gym am I at" — cheap, no PostGIS needed.
create index if not exists venues_latlng_idx on venues (lat, lng);
create index if not exists venues_name_idx on venues (lower(name));

alter table profiles drop constraint if exists profiles_home_venue_fk;
alter table profiles add constraint profiles_home_venue_fk
  foreign key (home_venue_id) references venues(id) on delete set null;

-- ─── Sessions ──────────────────────────────────────────────────────────────
create table if not exists sessions (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references profiles(user_id) on delete cascade,
  venue_id    uuid references venues(id) on delete set null,
  -- Which pyramids the session screen showed.
  mode        text not null default 'boulder',
  started_at  timestamptz not null default now(),
  ended_at    timestamptz,
  notes       text,
  visibility  visibility not null default 'friends',
  created_at  timestamptz not null default now(),
  constraint session_mode check (mode in ('boulder', 'rope', 'both')),
  constraint session_ends_after_start check (ended_at is null or ended_at >= started_at)
);

create index if not exists sessions_user_started_idx on sessions (user_id, started_at desc);
create index if not exists sessions_venue_idx on sessions (venue_id);

-- ─── Climbs ────────────────────────────────────────────────────────────────
-- ONE table for both logging paths, so the pyramid and the year total can
-- never disagree:
--   • pyramid tap   → detailed = false, count = N, no media
--   • "Log a climb" → detailed = true,  count = 1, media and notes allowed
-- Volume sums `count`; anything that displays a climb reads detailed rows.
create table if not exists climbs (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references profiles(user_id) on delete cascade,
  -- Null when logged outside a session: logging still works without one.
  session_id    uuid references sessions(id) on delete set null,
  venue_id      uuid references venues(id) on delete set null,

  discipline    discipline not null,
  -- 'V5' or '5.11'. Base only, so the pyramid groups V5/V5+/V5− into one bar
  -- without parsing strings.
  grade_base    text not null,
  -- '+', '-', or 'a'..'d'. Null is plain — the blank modifier button.
  grade_mod     text,

  sent          boolean not null default true,
  count         integer not null default 1,
  detailed      boolean not null default false,
  starred       boolean not null default false,

  route_name    text,
  setter        text,
  hold_color    text,
  tags          text[] not null default '{}',
  attempts      integer,
  session_count integer,
  notes         text,

  climbed_on    date not null default current_date,
  visibility    visibility not null default 'friends',
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),

  constraint grade_mod_shape check (grade_mod is null or grade_mod in ('+','-','a','b','c','d')),
  constraint count_positive check (count > 0),
  -- A tally row is a bare count; detail belongs to a detailed row.
  constraint tally_has_no_detail check (detailed or (route_name is null and notes is null and not starred))
);

create index if not exists climbs_user_date_idx on climbs (user_id, climbed_on desc);
create index if not exists climbs_session_idx on climbs (session_id);
create index if not exists climbs_pyramid_idx on climbs (user_id, discipline, grade_base);
create index if not exists climbs_starred_idx on climbs (user_id, starred) where starred;

-- ─── Climb media ───────────────────────────────────────────────────────────
-- Remote URLs only. On-device file:// paths are what cost 236 files last time,
-- so the constraint makes that unrepresentable.
create table if not exists climb_media (
  id          uuid primary key default gen_random_uuid(),
  climb_id    uuid not null references climbs(id) on delete cascade,
  user_id     uuid not null references profiles(user_id) on delete cascade,
  url         text not null,
  thumb_url   text,
  kind        text not null,
  attempt     integer,
  is_send     boolean not null default false,
  position    integer not null default 0,
  created_at  timestamptz not null default now(),
  constraint media_kind check (kind in ('image', 'video')),
  constraint media_is_remote check (url ~ '^https://'),
  constraint send_is_video check (not is_send or kind = 'video')
);

create index if not exists climb_media_climb_idx on climb_media (climb_id, position);
-- At most one send per climb.
create unique index if not exists climb_media_one_send_idx
  on climb_media (climb_id) where is_send;

-- ─── Per-user settings ─────────────────────────────────────────────────────
create table if not exists user_settings (
  user_id         uuid primary key references profiles(user_id) on delete cascade,
  -- The hexes from coolors, in the order pasted. The app derives the whole
  -- theme and the grade ramp from these.
  palette         text[] not null default array['faf3dd','c8d5b9','8fc0a9','68b0ab','4a7c59'],
  color_scheme    text not null default 'system',
  -- Which grades each pyramid shows, so "add a grade" persists.
  boulder_range   text[] not null default array['V1','V8'],
  rope_range      text[] not null default array['5.8','5.13'],
  -- Per-section visibility: {"climbs":"public","bio":"public",...}
  privacy         jsonb not null default '{}'::jsonb,
  home_layout     jsonb not null default '[]'::jsonb,
  updated_at      timestamptz not null default now(),
  constraint scheme_values check (color_scheme in ('light', 'dark', 'system')),
  constraint palette_size check (array_length(palette, 1) between 2 and 10)
);

-- ─── updated_at ────────────────────────────────────────────────────────────
create or replace function touch_updated_at() returns trigger as $$
begin new.updated_at = now(); return new; end;
$$ language plpgsql;

drop trigger if exists profiles_touch on profiles;
create trigger profiles_touch before update on profiles
  for each row execute function touch_updated_at();

drop trigger if exists climbs_touch on climbs;
create trigger climbs_touch before update on climbs
  for each row execute function touch_updated_at();

drop trigger if exists settings_touch on user_settings;
create trigger settings_touch before update on user_settings
  for each row execute function touch_updated_at();

-- ─── RLS on, policies next ─────────────────────────────────────────────────
-- Enabled here with NO policies, which denies everything by default, so there
-- is never a window where a table is exposed. Policies are in 002_rls.sql.
--
-- Neon's own warning: a table with RLS disabled is readable by every
-- authenticated user through the Data API. The old app shipped `using (true)`
-- on every table; that is not repeated here.
alter table profiles      enable row level security;
alter table venues        enable row level security;
alter table sessions      enable row level security;
alter table climbs        enable row level security;
alter table climb_media   enable row level security;
alter table user_settings enable row level security;
