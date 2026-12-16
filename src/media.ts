/**
 * Naming and shape rules for media that lives on the phone.
 *
 * Pure on purpose: `checks.ts` runs under `node --experimental-strip-types`,
 * which cannot import .tsx, and nothing here should need a device to test.
 * The file operations live in media-store.ts.
 *
 * ── The rule this module exists to enforce ──
 * A stored name is a BARE FILENAME. Never a path, never a URI.
 *
 * v1 stored absolute paths and lost 236 files. iOS puts the app under
 *   …/Containers/Data/Application/<UUID>/Documents/…
 * and that UUID can change when the app updates, so every saved path goes
 * stale at once and the whole library looks deleted. Apple's guidance is to
 * keep a relative name and rebuild the absolute path at read time, which is
 * what `media-store.ts` does. Keeping the name unable to express a path is
 * what stops the old bug coming back by accident.
 */

export type MediaKind = 'image' | 'video';

/** Mirrors the media_local_is_bare_name constraint in db/005_local_media.sql. */
const BARE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}\.[A-Za-z0-9]{2,5}$/;

/**
 * True only for a plain filename. Rejects directories, both slash flavours,
 * schemes like file:// and ph://, `..`, and dotfiles.
 *
 * The regex alone would pass "a..b.jpg" and similar oddities, which are
 * harmless — the point is that nothing path-shaped survives.
 */
export function isBareName(name: string): boolean {
  return BARE_NAME.test(name);
}

const EXTENSION: Record<MediaKind, string> = { image: 'jpg', video: 'mp4' };

/**
 * The extension the picker gave us, lowercased, when it is one we are
 * prepared to display; otherwise the default for the kind.
 *
 * Trusting the source extension blindly is how a ".mov.jpg" or a bare "."
 * reaches the database, and the constraint would then reject the row after
 * the file had already been copied.
 */
export function extensionFor(kind: MediaKind, source: string): string {
  const match = /\.([A-Za-z0-9]{2,5})$/.exec(source.split('?')[0] ?? '');
  const ext = match?.[1]?.toLowerCase();
  const allowed = kind === 'image'
    ? ['jpg', 'jpeg', 'png', 'heic', 'webp']
    : ['mp4', 'mov', 'm4v'];
  return ext && allowed.includes(ext) ? ext : EXTENSION[kind];
}

/**
 * A fresh name for a copied file.
 *
 * Random rather than derived from the climb: a climb can hold several
 * photos, and a name that encodes its climb would have to change if the
 * media ever moved between climbs.
 */
export function newMediaName(kind: MediaKind, source: string, rand = Math.random): string {
  let id = '';
  while (id.length < 16) id += Math.floor(rand() * 36 ** 8).toString(36).padStart(8, '0');
  return `${id.slice(0, 16)}.${extensionFor(kind, source)}`;
}

/** What the picker hands back, narrowed to what we store. */
export type Picked = { uri: string; kind: MediaKind };

/**
 * A climb's media, as the database holds it.
 *
 * `local_name` is null for a row whose file is on a server, `url` is null
 * for one that is on a phone, and the database rejects a row that is
 * neither. Only the local half is in use today.
 */
export type MediaRow = {
  id: string;
  climb_id: string;
  local_name: string | null;
  url: string | null;
  kind: MediaKind;
  is_send: boolean;
  position: number;
};

/**
 * The media to show for a climb, in order, limited to what this device
 * actually holds.
 *
 * A row can outlive its file: the link syncs between phones and the bytes
 * do not, so a second device reads rows whose files it has never seen.
 * That is an ordinary state, not an error — the caller passes the names it
 * found on disk and anything else is simply not shown.
 */
export function presentMedia(rows: MediaRow[], onDisk: Set<string>): MediaRow[] {
  return rows
    .filter(r => r.local_name !== null && onDisk.has(r.local_name))
    .sort((a, b) => a.position - b.position || a.id.localeCompare(b.id));
}

/**
 * Where a new row goes: after everything already there.
 *
 * Gaps and duplicates in `position` are tolerated — ordering falls back to
 * id, so a tie is stable rather than jumping around between renders.
 */
export function nextPosition(rows: MediaRow[]): number {
  return rows.reduce((max, r) => Math.max(max, r.position + 1), 0);
}
