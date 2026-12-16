/**
 * Avatars, as data URIs.
 *
 * Pure on purpose: checks.ts cannot import .tsx, and none of this needs a
 * device. The picking lives in use-avatar.ts.
 *
 * Why a data URI and not a bucket: an avatar must be visible to strangers,
 * so the local-file approach used for climb photos cannot work — those
 * never leave the phone. A bucket would mean a credential that must never
 * reach the app plus a server-side function to mint presigned URLs, which
 * is a lot of machinery for an image the size of an email signature. See
 * db/008_avatar.sql.
 */

/** Mirrors the avatar_shape constraint in db/008_avatar.sql. */
const DATA_URI = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/;

/** Mirrors avatar_size. The client aims far below it; this is the backstop. */
export const MAX_AVATAR_CHARS = 300_000;

/**
 * What the picker should aim for.
 *
 * No resizing module is involved — adding one would mean a native
 * dependency and a question about whether Expo Go still works — so the
 * square crop and the compression both come from the system picker, and
 * the result is measured rather than assumed. A photo that still comes
 * back too big is rejected with something the climber can act on.
 */
export const AVATAR_QUALITY = 0.4;
export const TARGET_AVATAR_CHARS = 200_000;

export function isAvatarUri(value: unknown): value is string {
  return typeof value === 'string' && DATA_URI.test(value);
}

/** True for anything the profile screens can actually render. */
export function isDisplayableAvatar(value: unknown): value is string {
  return typeof value === 'string'
    && (value.startsWith('https://') || DATA_URI.test(value));
}

export function dataUri(base64: string, mime = 'image/jpeg'): string {
  return `data:${mime};base64,${base64}`;
}

/** Roughly how many bytes of image a base64 payload of this length holds. */
export function imageBytes(uri: string): number {
  const comma = uri.indexOf(',');
  const body = comma === -1 ? uri : uri.slice(comma + 1);
  const padding = body.endsWith('==') ? 2 : body.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((body.length * 3) / 4) - padding);
}

export function formatBytes(bytes: number): string {
  if (bytes >= 1_000_000) return `${(bytes / 1_000_000).toFixed(1)} MB`;
  if (bytes >= 1_000) return `${Math.round(bytes / 1_000)} KB`;
  return `${bytes} bytes`;
}

/**
 * Why this image cannot be used, or null if it can.
 *
 * Says the size, because "too big" without a number leaves someone
 * guessing how much smaller is small enough.
 */
export function avatarProblem(uri: string): string | null {
  if (!isAvatarUri(uri)) return 'That image is in a format Crux cannot use. Try a JPEG or a PNG.';
  if (uri.length > MAX_AVATAR_CHARS) {
    return `That photo is ${formatBytes(imageBytes(uri))}, which is too big. Crop it tighter and try again.`;
  }
  return null;
}

/** The letter shown when there is no photo, or it is hidden. */
export function initialFor(displayName: string | null, username: string): string {
  const source = displayName?.trim() || username;
  return source.slice(0, 1).toUpperCase();
}
