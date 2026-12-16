/**
 * Loading, caching and saving the climber's settings.
 *
 * Three places hold the palette, for three different reasons:
 *   • the theme context — what the app is painted with right now
 *   • AsyncStorage      — so a cold start paints correctly before the
 *                         network answers, and keeps working offline
 *   • user_settings     — the record that follows them to another device
 *
 * The cache is what stops the app opening in the default green every time
 * and snapping to the real palette a second later.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

import { useAuth } from './auth-context.tsx';
import { useTheme } from './theme-context.tsx';
import {
  DEFAULT_SETTINGS, settingsFrom, cleanPalette, cleanScheme,
  type Settings, type SettingsRow,
} from './settings.ts';
import type { ColorScheme } from './theme.ts';
import {
  withAudience, cleanVisibility,
  type Audience, type Section, type Visibility,
} from './public-profile.ts';

const CACHE_KEY = 'crux.settings.v1';

/**
 * Who sees each section of your profile.
 *
 * Not cached and not part of the theme: this is not what the app is painted
 * with, it is what leaves the database. The settings screen reads it fresh
 * so it can never show a stale answer about what strangers can see, and the
 * only thing that actually enforces it is the public_profiles view.
 */
export function usePrivacy() {
  const { api, user } = useAuth();
  const [privacy, setPrivacy] = useState<unknown>({});
  const [defaultVisibility, setDefaultVisibility] = useState<Visibility>('friends');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!user) { setLoading(false); return; }
    try {
      const row = await api.selectOne<{ privacy: unknown; default_visibility: unknown }>('user_settings', {
        select: 'privacy,default_visibility',
        where: { user_id: `eq.${user.id}` },
      });
      setPrivacy(row?.privacy ?? {});
      setDefaultVisibility(cleanVisibility(row?.default_visibility));
    } catch {
      // Unknown is shown as the default, which is what the database would
      // also conclude from a missing row.
      setPrivacy({});
    } finally {
      setLoading(false);
    }
  }, [api, user]);

  useEffect(() => { void load(); }, [load]);

  const choose = useCallback(async (section: Section, audience: Audience) => {
    if (!user) return;
    const next = withAudience(privacy, section, audience);
    setPrivacy(next);
    setError(null);
    try {
      await api.upsert('user_settings', {
        user_id: user.id, privacy: next, updated_at: new Date().toISOString(),
      }, 'user_id');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save that.');
      void load(); // put the screen back to what the database actually says
    }
  }, [api, user, privacy, load]);

  /**
   * What new climbs will be. Never applied retroactively: deciding to go
   * public today should not publish everything you logged before.
   */
  const chooseDefaultVisibility = useCallback(async (next: Visibility) => {
    if (!user) return;
    const previous = defaultVisibility;
    setDefaultVisibility(next);
    setError(null);
    try {
      await api.upsert('user_settings', {
        user_id: user.id, default_visibility: next, updated_at: new Date().toISOString(),
      }, 'user_id');
    } catch (err) {
      setDefaultVisibility(previous);
      setError(err instanceof Error ? err.message : 'Could not save that.');
    }
  }, [api, user, defaultVisibility]);

  return { privacy, choose, defaultVisibility, chooseDefaultVisibility, loading, error };
}

async function readCache(): Promise<Settings | null> {
  try {
    const raw = await AsyncStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { palette?: unknown; colorScheme?: unknown };
    const palette = cleanPalette(parsed.palette);
    if (!palette) return null;
    return { palette, colorScheme: cleanScheme(parsed.colorScheme) };
  } catch {
    // A corrupt cache is not worth a crash on launch, and the default
    // palette is always a valid thing to paint with.
    return null;
  }
}

async function writeCache(settings: Settings): Promise<void> {
  try {
    await AsyncStorage.setItem(CACHE_KEY, JSON.stringify(settings));
  } catch {
    // Losing the cache costs a flash of the default on next launch.
  }
}

/**
 * Keeps the theme in step with the stored settings.
 *
 * Mounted once, inside the auth provider and below the theme provider. The
 * cache is applied first and the server's answer second, so the common case
 * — nothing changed since last launch — never visibly repaints.
 */
export function useSettingsSync() {
  const { api, user, status } = useAuth();
  const { setPalette, setPreference } = useTheme();
  const applied = useRef(false);

  // Cache first, and only until the server answers.
  useEffect(() => {
    if (applied.current) return;
    void readCache().then(cached => {
      if (!cached || applied.current) return;
      setPalette(cached.palette);
      setPreference(cached.colorScheme);
    });
  }, [setPalette, setPreference]);

  useEffect(() => {
    if (status !== 'ready' || !user) return;
    let live = true;
    void (async () => {
      try {
        const row = await api.selectOne<SettingsRow>('user_settings', {
          select: 'palette,color_scheme',
          where: { user_id: `eq.${user.id}` },
        });
        if (!live) return;
        const settings = settingsFrom(row);
        applied.current = true;
        setPalette(settings.palette);
        setPreference(settings.colorScheme);
        void writeCache(settings);
      } catch {
        // Offline, or the row is not there yet. The cache already painted
        // the app, and saving a change will create the row.
      }
    })();
    return () => { live = false; };
  }, [api, user, status, setPalette, setPreference]);
}

/**
 * Read and write settings from the settings screen.
 *
 * Writes go to the theme immediately and to the server afterwards: changing
 * a palette should look instant, and a save that fails should say so
 * without having blocked the preview.
 */
export function useSettings() {
  const { api, user } = useAuth();
  const { palette, preference, setPalette, setPreference } = useTheme();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const persist = useCallback(async (next: Settings) => {
    void writeCache(next);
    if (!user) return;
    setSaving(true);
    setError(null);
    try {
      // Upsert: the row is created lazily, so a climber who has never
      // opened settings has no row to update.
      await api.upsert('user_settings', {
        user_id: user.id,
        palette: next.palette,
        color_scheme: next.colorScheme,
        updated_at: new Date().toISOString(),
      }, 'user_id');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save that.');
    } finally {
      setSaving(false);
    }
  }, [api, user]);

  const choosePalette = useCallback((next: string[]) => {
    setPalette(next);
    void persist({ palette: next, colorScheme: preference });
  }, [persist, preference, setPalette]);

  const chooseScheme = useCallback((next: ColorScheme) => {
    setPreference(next);
    void persist({ palette, colorScheme: next });
  }, [palette, persist, setPreference]);

  return {
    palette,
    preference,
    choosePalette,
    chooseScheme,
    saving,
    error,
    defaults: DEFAULT_SETTINGS,
  };
}
