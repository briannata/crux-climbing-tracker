-- Crux 2.0 — projects: working one climb across several days
--
-- A boulder you are projecting is not a single event. You turn up, throw
-- yourself at it six times, go home, come back a fortnight later and do it
-- in two. `climbs.attempts` and `climbs.session_count` could only ever hold
-- the totals, which meant the history - which day, how many that day,
-- whether this was the one - had nowhere to live.
--
-- So a climb now owns a list of visits. One row per day you worked it.
--
-- Vocabulary warning: `sessions` is a gym session (an evening at the wall),
-- and a session can contain many climbs. A *visit* is the other axis: one
-- climb, one day. A visit optionally points at the gym session it happened
-- in, when it was logged live.
create table if not exists climb_visits (
  id          uuid primary key default gen_random_uuid(),
  climb_id    uuid not null references climbs(id) on delete cascade,
  user_id     uuid not null references profiles(user_id) on delete cascade,
  session_id  uuid references sessions(id) on delete set null,
  visited_on  date not null default current_date,
  attempts    integer,
  sent        boolean not null default false,
  notes       text,
  created_at  timestamptz not null default now(),
  constraint visit_attempts_positive check (attempts is null or attempts > 0)
);

create index if not exists climb_visits_climb_idx on climb_visits (climb_id, visited_on);
create index if not exists climb_visits_user_idx  on climb_visits (user_id, visited_on desc);

-- ─── Keeping the climb's totals honest ─────────────────────────────────────
-- `climbs.attempts`, `.session_count` and `.sent` stay as a cache so that the
-- pyramid and every existing read keep working untouched. They are maintained
-- here rather than by the client: a total that the app has to remember to
-- recompute is a total that will silently drift the first time a write path
-- is added without it.
--
-- SECURITY DEFINER is deliberate and narrow. The function only ever touches
-- the single climb row the visit already belongs to, and the caller could
-- update that row themselves anyway under climbs_update_own; running it as
-- owner just stops a legitimate visit from failing on an RLS edge.
create or replace function sync_climb_totals() returns trigger
language plpgsql security definer set search_path = public as $$
declare target uuid;
begin
  target := coalesce(new.climb_id, old.climb_id);
  update climbs c set
    attempts      = (select sum(v.attempts) from climb_visits v where v.climb_id = target),
    session_count = (select count(*) from climb_visits v where v.climb_id = target),
    sent          = (select coalesce(bool_or(v.sent), false) from climb_visits v where v.climb_id = target)
  where c.id = target
    and exists (select 1 from climb_visits v where v.climb_id = target);
  return null;
end $$;

drop trigger if exists climb_visits_sync on climb_visits;
create trigger climb_visits_sync
  after insert or update or delete on climb_visits
  for each row execute function sync_climb_totals();

-- ─── Row-level security ────────────────────────────────────────────────────
-- A visit is visible exactly when its climb is, the same rule climb_media
-- already follows, so a public project's history is public and a private
-- one's is not.
alter table climb_visits enable row level security;

drop policy if exists climb_visits_read on climb_visits;
create policy climb_visits_read on climb_visits
  for select using (
    exists (
      select 1 from climbs c
      where c.id = climb_visits.climb_id
        and (c.user_id = auth.uid() or c.visibility = 'public')
    )
  );

drop policy if exists climb_visits_insert_own on climb_visits;
create policy climb_visits_insert_own on climb_visits
  for insert with check (
    user_id = auth.uid()
    and exists (select 1 from climbs c where c.id = climb_id and c.user_id = auth.uid())
  );

drop policy if exists climb_visits_update_own on climb_visits;
create policy climb_visits_update_own on climb_visits
  for update using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists climb_visits_delete_own on climb_visits;
create policy climb_visits_delete_own on climb_visits
  for delete using (user_id = auth.uid());
