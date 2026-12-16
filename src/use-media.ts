import { useCallback, useEffect, useRef, useState } from 'react';
import * as ImagePicker from 'expo-image-picker';

import { useAuth } from './auth-context.tsx';
import { nextPosition, presentMedia, type MediaKind, type MediaRow } from './media.ts';
import { forgetLocally, keepLocally, namesOnDisk, uriFor } from './media-store.ts';

/** Columns the app reads. Kept here so every caller asks for the same shape. */
export const MEDIA_FIELDS = 'id,climb_id,local_name,url,kind,is_send,position';

/**
 * How hard the picker compresses before handing the file over.
 *
 * 0.7 is where a phone photo stops being 4 MB and starts being well under
 * one, with nothing visible lost on a climb photo. Video is asked for at
 * medium quality through the system picker, which is the only transcoding
 * available without a native module — and it is the one that matters, since
 * a minute of 4K is larger than a year of stills.
 */
const IMAGE_QUALITY = 0.7;
const VIDEO_SECONDS = 60;

export type Staged = { name: string; kind: MediaKind };

/**
 * Media picked for a climb that does not exist yet.
 *
 * The log form has no climb id until it saves, so files are copied in
 * straight away and the rows are written afterwards. Copying first means a
 * crash leaves an orphan file rather than a row pointing at nothing — the
 * cheaper of the two failures, and `sweepOrphans` clears it later.
 */
export function useMediaDraft() {
  const [staged, setStaged] = useState<Staged[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Read in cleanup, which must not re-run every time the list changes.
  const latest = useRef<Staged[]>([]);
  const kept = useRef(false);
  latest.current = staged;

  const add = useCallback(async (kind: MediaKind) => {
    setError(null);
    setBusy(true);
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: kind === 'image' ? ['images'] : ['videos'],
        quality: IMAGE_QUALITY,
        videoMaxDuration: VIDEO_SECONDS,
        videoQuality: ImagePicker.UIImagePickerControllerQualityType.Medium,
      });
      if (result.canceled) return;
      const picked = result.assets[0];
      if (!picked) return;
      const name = await keepLocally(picked.uri, kind);
      setStaged(list => [...list, { name, kind }]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add that.');
    } finally {
      setBusy(false);
    }
  }, []);

  const remove = useCallback((name: string) => {
    forgetLocally(name);
    setStaged(list => list.filter(m => m.name !== name));
  }, []);

  /**
   * Hand the staged files to a climb that now exists.
   *
   * Called by the form after the insert succeeds. Marks the draft as kept
   * so unmounting no longer deletes the files.
   */
  const attachTo = useCallback(async (
    climbId: string,
    userId: string,
    insert: (rows: object[]) => Promise<unknown>,
  ) => {
    const list = latest.current;
    kept.current = true;
    if (list.length === 0) return;
    await insert(list.map((m, i) => ({
      climb_id: climbId,
      user_id: userId,
      local_name: m.name,
      kind: m.kind,
      position: i,
    })));
  }, []);

  // Abandoning the form takes its files with it. Without this, every
  // cancelled log leaves bytes on the phone that nothing will ever
  // reference or show.
  useEffect(() => () => {
    if (kept.current) return;
    for (const m of latest.current) forgetLocally(m.name);
  }, []);

  return { staged, add, remove, attachTo, busy, error, uriFor };
}

/**
 * The media a climb has, limited to what this device actually holds.
 *
 * A row can outlive its file: the link syncs between phones and the bytes
 * do not. Rows whose file is missing are not shown and not treated as an
 * error — there is simply nothing to display.
 */
export function useClimbMedia(climbId: string | null) {
  const { api } = useAuth();
  const [rows, setRows] = useState<MediaRow[]>([]);
  const [loading, setLoading] = useState(climbId !== null);

  const load = useCallback(async () => {
    if (!climbId) { setRows([]); setLoading(false); return; }
    setLoading(true);
    try {
      const found = await api.select<MediaRow>('climb_media', {
        select: MEDIA_FIELDS,
        where: { climb_id: `eq.${climbId}` },
        order: 'position.asc',
      });
      setRows(presentMedia(found, namesOnDisk()));
    } catch {
      // A climb that will not load its pictures still shows its grade,
      // its notes and its date. Failing loudly here would cost more than
      // it explains.
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [api, climbId]);

  useEffect(() => { void load(); }, [load]);

  return { rows, loading, reload: load, uriFor };
}

/**
 * Deletes files that no row claims any more.
 *
 * Needed because the two halves can only be written one at a time: a crash
 * between copying a file and inserting its row, or a climb deleted on
 * another device so its rows cascade away while this phone keeps the bytes.
 * Neither is visible to the climber, both waste space, and both are safe to
 * resolve by trusting the database.
 *
 * Deliberately NOT the other direction: a row with no file here is normal
 * on a second phone and must never be deleted on that basis.
 */
export function useOrphanSweep() {
  const { api, user } = useAuth();

  return useCallback(async (): Promise<number> => {
    if (!user) return 0;
    const onDisk = namesOnDisk();
    if (onDisk.size === 0) return 0;
    const rows = await api.select<{ local_name: string | null }>('climb_media', {
      select: 'local_name',
      where: { user_id: `eq.${user.id}`, local_name: 'not.is.null' },
      limit: 5000,
    });
    const claimed = new Set(rows.map(r => r.local_name).filter((n): n is string => n !== null));
    let freed = 0;
    for (const name of onDisk) {
      if (claimed.has(name)) continue;
      forgetLocally(name);
      freed++;
    }
    return freed;
  }, [api, user]);
}

/**
 * Every climb's media in one query, grouped by climb.
 *
 * The history list would otherwise ask once per row, which is a request per
 * climb on a screen built to scroll through years of them. One fetch, one
 * directory read, and the grouping happens here.
 */
export function useAllMedia() {
  const { api, user } = useAuth();
  const [byClimb, setByClimb] = useState<Map<string, MediaRow[]>>(new Map());

  const load = useCallback(async () => {
    if (!user) { setByClimb(new Map()); return; }
    try {
      const found = await api.select<MediaRow>('climb_media', {
        select: MEDIA_FIELDS,
        where: { user_id: `eq.${user.id}`, local_name: 'not.is.null' },
        order: 'position.asc',
        limit: 5000,
      });
      const onDisk = namesOnDisk();
      const map = new Map<string, MediaRow[]>();
      for (const row of presentMedia(found, onDisk)) {
        const list = map.get(row.climb_id);
        if (list) list.push(row);
        else map.set(row.climb_id, [row]);
      }
      setByClimb(map);
    } catch {
      // Pictures are an extra on this screen. A climb with none still
      // shows its grade, its date and whether it went.
      setByClimb(new Map());
    }
  }, [api, user]);

  useEffect(() => { void load(); }, [load]);

  return { byClimb, reload: load, uriFor };
}

export function nextSlot(rows: MediaRow[]): number {
  return nextPosition(rows);
}
