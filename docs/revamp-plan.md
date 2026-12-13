# Crux 2.0 — revamp plan

Living document. Written 2026-12-12. Supersedes nothing; the current app keeps
running until Phase 1 ships.

## Decisions locked

| Decision | Choice |
|---|---|
| Runtime | Development build via EAS, not Expo Go |
| Approach | Fresh rebuild, no data carried over |
| Counters | Preset catalogue you can switch on, plus your own |
| First milestone after foundation | Sessions and fast logging |

## Stack

| Layer | Choice | Why |
|---|---|---|
| Database | **Neon** (Postgres) | Docs state plainly that Neon *doesn't pause free projects for inactivity*. Compute sleeps after 5 min and auto-resumes in a few hundred ms — same connection string, no restore step. 1 GB per project. |
| Data access | **Neon Data API** (PostgREST-compatible) + RLS | Same shape as Supabase: the app talks to Postgres over HTTPS, no API server to run or pay for. Access is decided by RLS policies against the JWT's `sub`. |
| Auth | **Neon Auth** (Managed Better Auth) | Email + password, email OTP, magic link, Google. Up to 60k monthly users free. |
| Media | **Cloudflare R2** | 10 GB free and **zero egress fees** — the figure that matters when serving video. |
| App | Expo SDK 57+, expo-router, dev build | Push, native Google sign-in and location all need a dev build. |

Rejected: **Firebase** — the free Spark plan lists Cloud Storage as "Not
applicable" and phone auth is Blaze-only, which rules it out for a video app.
**Supabase** — the pause behaviour we just got caught by.

### The security difference that matters

Today every policy is `using (true)` — anyone with the anon key can read and
write every row. That was fine for a single-user app with no login. The moment
there are accounts, profiles and private climbs, RLS becomes the only thing
standing between users' data and the internet.

Neon warns that a table with RLS *disabled* is readable by every authenticated
user. So: **every table gets RLS from the first migration**, and Neon's Data API
advisors get run before any build goes out. No table ships with a permissive
policy "for now".

---

## Phase 0 — Clean slate

No data is carried over. The existing climbs, media and accounts are abandoned
deliberately, which removes the single fiddliest piece of Phase 1.

- [ ] Delete the Supabase project from the dashboard, or leave it paused to age
      out on its own. Deleting is irreversible — that is the intent here.
- [ ] Keep the old app installed until the rebuild is usable, as a reference for
      behaviour worth keeping. It writes to a database that no longer exists, so
      anything logged in it from now on is scratch.
- [ ] Nothing to export, nothing to migrate, no import tooling to write.

Starting empty also lets the new schema drop every piece of legacy baggage: no
`route_media`/`climb_media` slots, no fallback folding two shapes into one list,
no dead `file://` URIs, no missing-column retry path. The media model is the
list from PR #1 and nothing else.

---

## Data model

Sketch, not final DDL. Everything carries `user_id` and an RLS policy.

**Identity**
- `profiles` — `user_id`, **`username` (unique, case-insensitive)**, display name,
  bio, avatar, `pronouns`, `height_cm`, `ape_index_cm`, home gym
- `profile_visibility` — per section (`climbs`, `bio`, `photo`, `stats`, `gyms`,
  `sessions`, `counters`) → `public | friends | private`
- `external_links` — `kind` (`instagram | kilter | tension | other`) + handle/URL

**Places**
- `gyms` — name, **`kind` (`gym | crag`)** so outdoor climbs tag properly,
  lat/lng, address, created_by, verified
- Gym history (#5) is derived from sessions rather than stored twice

**Climbing**
- `sessions` — gym, `started_at`, `ended_at`, notes, visibility
- `climbs` — nullable `session_id` so logging still works outside a session (#6),
  grade low/high, style, sent, attempts, `count`, setter, tags, hold colour,
  visibility
- `climb_media` — R2 key, kind, thumb, `attempt`, `is_send`, position
  (carries over from the model shipped in PR #1)

**Social**
- `follows` — follower, followee, `status` (mutual accept = "friends")
- `likes`, `comments` — polymorphic over climb/session

**Extras**
- `counters` + `counter_events` — event rows hold `happened_at`, lat/lng, gym
- `home_layout` — ordered widget list as JSON (#3)
- `push_tokens` — Expo push token per device
- `wrapped_cache` — generated monthly/yearly payloads, so the archive is cheap

Fast logging (#14) needs no new table: a `climbs` row with `count = N` and no
media *is* the fast log, which keeps the pyramid and the year total honest.

---

## Phases

### 1. Foundation — blocks everything
New Expo project, EAS dev build on your phone, Neon project, schema + RLS, Neon
Auth with email and Google, username claim after signup, and an R2 bucket with
signed uploads.

*Done when:* you sign up, claim a username, and log one climb that survives a
restart and appears on another device.

### 2. Design — the rigorous pass
Runs once the data model is real and before screens get built. Moodboard →
three or four full visual directions to choose between (the way Nocturne was
chosen) → tokens and components → high-fidelity screens for session, log,
profile, feed, wrapped and home.

### 3. Sessions and fast logging — first milestone (#6, #7, #14, #5)
Start/stop session with a running timer. Location picks the gym from nearby
matches, with "add a gym" when it's missing. A grade grid for tallying climbs in
two taps. Full logging (media, setter, tags) still available. Gym visit history.

### 4. Profile and identity (#4, #12, #11)
Public profile at a unique username, shareable. Pronouns, height, ape index.
Per-section visibility. Instagram and board links.

### 5. Social (#9, #10)
Friends first, then likes and comments, then the nearby-public feed. Post
visibility toggles. Music as a linked track.

### 6. Wrapped, home and counters (#8, #3, #13)
Monthly wrapped generated on the 1st with a push notification, plus the archive.
Yearly wrapped focused on progress: top gyms and crags, grade distribution, best
and worst setters, session count, pie charts. Customisable home layout. Counters.

**Counter catalogue** (all optional, plus your own): crashout · flash · personal
best · new gym · whipper · skin split · beta spray · climbed with friends.

---

## Risks and things that will bend

- **Social features need other users.** A nearby-public feed with nobody in it
  is an empty screen. Profile and sharing come first so there's something to
  send people; the public feed waits until there's a reason for it.
- **Broadcasting where you climb** is a real privacy question — nearby-public
  should default off and probably coarsen location to the gym, never the person.
- **Phone sign-in costs money.** It's SMS, everywhere. Neon also has no
  phone-first signup — a number gets linked to an existing account. Email and
  Google ship first; phone is a later decision with a bill attached.
- **Music can't work the way it's pictured.** Attaching songs to posts needs
  licensing. The legal version is a linked Spotify/Apple track: artwork, title,
  deep link, maybe a 30-second preview.
- **Kilter and Tension have no public API.** Unofficial ones break and carry ToS
  risk. Realistic version is a pasted link or board username rendered as a card.
- **10 GB of free media is roughly 200–400 clips.** Fine for one person, not for
  a user base. Video compression on upload buys a lot of headroom.
- **The first yearly wrapped will be thin.** You asked for a yearly wrapped
  built around progress, and starting empty means there is no prior year to
  measure against until the end of 2027. Monthly wrapped works from the first
  month; year-over-year comparisons do not.
- **This is months of work**, and Phase 1 is the long pole — though shorter now
  that nothing has to be migrated.

## Still open

- Which preset counters actually earn their place
- Whether outdoor climbs need grade systems beyond V and YDS (Font, French)
- Whether "friends" is mutual-accept or simple following
- Whether the old app stays installed as a fallback during the rebuild
