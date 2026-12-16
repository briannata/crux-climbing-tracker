-- ─── Avatars ───────────────────────────────────────────────────────────────
-- `avatar_url` has existed since 001 and 006 already gates it behind the
-- 'photo' privacy section. Nothing ever wrote to it, because there was
-- nowhere to put an image.
--
-- It goes in the column, as a data URI. That is unusual enough to justify:
--
--   • An avatar has to be visible to strangers, so the local-files approach
--     used for climb photos is out — those never leave the phone.
--   • Object storage would mean a bucket, a credential that must never reach
--     the app, and a server-side function to mint presigned URLs. That is
--     real infrastructure for an image the size of an email signature.
--   • A square avatar at picker quality is tens of kilobytes. The free
--     Postgres allowance is a gigabyte. Ten thousand climbers would use a
--     fraction of it.
--
-- The trade is that the bytes travel with the row, so callers must not
-- select this column when listing profiles — only when showing one. The
-- cap below is what stops a careless write making that expensive.
--
-- If avatars ever need to be large, or there are ever enough of them to
-- matter, this becomes a URL into a bucket and the column type does not
-- change. That is the main reason for allowing both shapes.

alter table profiles drop constraint if exists avatar_shape;
alter table profiles add constraint avatar_shape check (
  avatar_url is null
  or avatar_url ~ '^https://'
  or avatar_url ~ '^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$'
);

-- Roughly 300 KB of base64, so about 220 KB of image. Generous for a face
-- at the size it is drawn, and small enough that a profile fetch stays a
-- single quick request. The client aims far below this; the constraint is
-- the backstop, not the target.
alter table profiles drop constraint if exists avatar_size;
alter table profiles add constraint avatar_size check (
  avatar_url is null or length(avatar_url) <= 300000
);

comment on column profiles.avatar_url is
  'Either an https URL or a small data:image URI. Never select this when listing profiles — only when showing one.';
