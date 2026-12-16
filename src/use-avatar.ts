import { useCallback, useState } from 'react';
import * as ImagePicker from 'expo-image-picker';

import { useAuth } from './auth-context.tsx';
import {
  avatarProblem, dataUri, AVATAR_QUALITY, TARGET_AVATAR_CHARS,
  imageBytes, formatBytes,
} from './avatar.ts';

/**
 * Choosing and saving a profile photo.
 *
 * The system picker does the cropping: `allowsEditing` with a 1:1 aspect
 * gives a square without a resizing module, which keeps this working in
 * Expo Go and keeps a native dependency out of the project. The cost is
 * that the pixel dimensions are whatever the climber's crop happened to
 * be, so the result is measured and refused if it is too large rather than
 * assumed to be small.
 */
export function useAvatar(onSaved?: () => void) {
  const { api, user } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = useCallback(async (value: string | null) => {
    if (!user) return false;
    setError(null);
    setBusy(true);
    try {
      const rows = await api.update<{ user_id: string }>(
        'profiles', { user_id: `eq.${user.id}` }, { avatar_url: value },
      );
      // RLS makes a forbidden update a no-op rather than an error, so an
      // empty result means it did not happen.
      if (rows.length === 0) throw new Error('That profile is not yours to edit.');
      onSaved?.();
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save that photo.');
      return false;
    } finally {
      setBusy(false);
    }
  }, [api, user, onSaved]);

  const pick = useCallback(async () => {
    setError(null);
    setBusy(true);
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [1, 1],
        quality: AVATAR_QUALITY,
        base64: true,
      });
      if (result.canceled) return;
      const picked = result.assets[0];
      if (!picked?.base64) {
        setError('That image could not be read. Try another.');
        return;
      }
      // The picker reports the mime type of what it produced; quality < 1
      // means JPEG in practice, but trusting the report costs nothing and
      // being wrong here would fail the shape constraint on write.
      const mime = picked.mimeType && /^image\/(jpeg|png|webp)$/.test(picked.mimeType)
        ? picked.mimeType
        : 'image/jpeg';
      const uri = dataUri(picked.base64, mime);

      const problem = avatarProblem(uri);
      if (problem) { setError(problem); return; }
      if (uri.length > TARGET_AVATAR_CHARS) {
        // Allowed, but worth saying: every profile fetch now carries this.
        console.warn(`avatar is ${formatBytes(imageBytes(uri))}, larger than intended`);
      }
      await save(uri);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not open your photos.');
    } finally {
      setBusy(false);
    }
  }, [save]);

  const remove = useCallback(() => save(null), [save]);

  return { pick, remove, busy, error };
}
