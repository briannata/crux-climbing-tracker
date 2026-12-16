-- ─── Media that lives on the phone ─────────────────────────────────────────
-- climb_media was written for a cloud bucket: `url` had to be https, because
-- storing on-device file:// paths is what cost 236 files in v1.
--
-- Files now stay on the device and only the *link* syncs. That brings the old
-- hazard back, so this migration is careful about which half of it returns.
--
-- The v1 loss was not caused by keeping files locally. It was caused by
-- storing an ABSOLUTE path. iOS puts the app under
--   …/Containers/Data/Application/<UUID>/Documents/…
-- and that UUID can change when the app updates. Apple's own guidance is to
-- store a relative path and rebuild the absolute one at read time. A saved
-- absolute path makes every file look deleted at once.
--
-- So `local_name` is a BARE FILENAME and the constraint below enforces it:
-- no slashes, no scheme, no leading dot. A path cannot be written here, which
-- is the same trick the old https constraint played, pointed at the real
-- cause this time.

alter table climb_media add column if not exists local_name text;

-- `url` was not null. A local row has no URL, so it has to give.
alter table climb_media alter column url drop not null;

-- Exactly one of the two. A row is either on this phone or on a server, and
-- a row that is neither is a dangling thumbnail with nothing behind it.
alter table climb_media drop constraint if exists media_has_one_source;
alter table climb_media add constraint media_has_one_source
  check ((url is null) <> (local_name is null));

-- The original guard, now only when a URL is actually present.
alter table climb_media drop constraint if exists media_is_remote;
alter table climb_media add constraint media_is_remote
  check (url is null or url ~ '^https://');

-- A filename, and nothing that could be read as a path:
--   • no / or \  — no directories, no absolute paths
--   • no :       — no file:// or ph:// scheme
--   • not . or .., and no leading dot
--   • something before the extension, and a plausible extension
alter table climb_media drop constraint if exists media_local_is_bare_name;
alter table climb_media add constraint media_local_is_bare_name
  check (local_name is null or local_name ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,99}\.[A-Za-z0-9]{2,5}$');

-- Rows point at files this device may not have: a second phone syncs the
-- link and not the bytes. Readers check the file exists and skip it if not,
-- so a missing file shows nothing rather than a broken frame.
comment on column climb_media.local_name is
  'Bare filename inside the app media folder. Resolve against the document directory at read time; never store a path.';
