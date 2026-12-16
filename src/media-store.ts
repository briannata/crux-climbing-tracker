import { Directory, File, Paths } from 'expo-file-system';

import { isBareName, newMediaName, type MediaKind } from './media.ts';

/**
 * The media folder on this device, and the only place the app keeps files.
 *
 * ── Why a name and not a path is stored ──
 * `Paths.document` is resolved fresh on every call, never saved. On iOS the
 * app lives under …/Containers/Data/Application/<UUID>/Documents/… and that
 * UUID can change when the app updates; a saved absolute path then points at
 * nothing and the entire library looks deleted at once. That is what cost
 * v1 236 files. Apple's own guidance is to keep a relative name and rebuild
 * the absolute path at read time, which is exactly what `uriFor` does.
 *
 * `document` rather than `cache`: the system may delete the cache directory
 * when the device runs low on space, and media the climber chose to keep is
 * not disposable. It is also the directory iOS includes in a device backup,
 * so an iPhone-to-iPhone restore carries the files across for free.
 */
const FOLDER = 'media';

function folder(): Directory {
  return new Directory(Paths.document, FOLDER);
}

/** Idempotent: safe to call on every operation, cheap when it already exists. */
function ensureFolder(): Directory {
  const dir = folder();
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  return dir;
}

/**
 * The absolute URI for a stored name, rebuilt against today's document
 * directory. Call this at the point of use; do not hold the result.
 */
export function uriFor(name: string): string {
  return new File(folder(), name).uri;
}

/**
 * Copies a picked file into the app's own folder and returns the bare name
 * to store.
 *
 * The copy is the point. A picker hands back either a cache URI, which the
 * system may clear, or a reference into the photo library, which dies when
 * the climber tidies up their camera roll. Neither survives, and a logbook
 * whose pictures evaporate is not a logbook. Owning the bytes costs disk
 * and nothing else.
 */
export async function keepLocally(uri: string, kind: MediaKind): Promise<string> {
  const dir = ensureFolder();
  const name = newMediaName(kind, uri);
  // newMediaName cannot produce a path, but it is the one value that reaches
  // both the filesystem and the database, so it is checked rather than
  // trusted.
  if (!isBareName(name)) throw new Error('Refusing to store a name that is not a plain filename.');
  await new File(uri).copy(new File(dir, name));
  return name;
}

/**
 * Deletes the file behind a name. Missing is success: the row is going away
 * either way, and a delete that fails because the file already left would
 * stop the climber tidying up.
 */
export function forgetLocally(name: string): void {
  if (!isBareName(name)) return;
  const file = new File(folder(), name);
  if (file.exists) file.delete();
}

/**
 * Every filename currently on this device.
 *
 * Read once per screen and passed to `presentMedia`, which drops rows whose
 * file is absent. Rows outlive files by design — the link syncs between
 * phones and the bytes do not — so this set is what separates "we have it"
 * from "we only know about it".
 */
export function namesOnDisk(): Set<string> {
  const dir = folder();
  if (!dir.exists) return new Set();
  return new Set(dir.list().map(entry => entry.name).filter(isBareName));
}

/** Total bytes held, for a settings screen that wants to show the cost. */
export function bytesHeld(): number {
  const dir = folder();
  if (!dir.exists) return 0;
  return dir.list().reduce((sum, entry) => sum + (entry instanceof File ? entry.size ?? 0 : 0), 0);
}
