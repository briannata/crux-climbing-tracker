import { Platform, Share } from 'react-native';

import { profileUrl } from './public-profile.ts';

/**
 * Where this app's profile pages live on the web.
 *
 * Set EXPO_PUBLIC_WEB_ORIGIN once the web build is deployed, e.g.
 * https://crux.example. Until then the phone has no address to hand out —
 * the dev server on localhost is no use to anyone else — so sharing falls
 * back to the handle, which is still enough for someone to look you up.
 *
 * On the web the app is already being served from somewhere, so the page's
 * own origin is the right answer and needs no configuration.
 */
export function webOrigin(): string | null {
  const configured = process.env.EXPO_PUBLIC_WEB_ORIGIN;
  if (configured) return configured.replace(/\/$/, '');
  if (Platform.OS === 'web' && typeof window !== 'undefined') return window.location.origin;
  return null;
}

/** The link to a profile, or null when this build has no web address yet. */
export function linkFor(username: string): string | null {
  const origin = webOrigin();
  return origin ? profileUrl(origin, username) : null;
}

/**
 * Hand a profile to someone.
 *
 * Returns what was shared so the caller can confirm it, or null if the
 * climber dismissed the sheet.
 */
export async function shareProfile(username: string): Promise<string | null> {
  const link = linkFor(username);
  const message = link ?? `@${username} on Crux`;

  // The web share sheet exists only on some browsers and only over https;
  // the clipboard is the honest fallback, and both beat a dead button.
  if (Platform.OS === 'web') {
    const nav: Navigator | null = typeof navigator === 'undefined' ? null : navigator;
    if (nav && typeof nav.share === 'function') {
      try {
        await nav.share({ title: `@${username} on Crux`, text: message, ...(link ? { url: link } : {}) });
        return message;
      } catch {
        return null; // dismissed, or refused by the browser
      }
    }
    if (nav && nav.clipboard) {
      try { await nav.clipboard.writeText(message); return message; } catch { return null; }
    }
    return null;
  }

  const result = await Share.share({ message });
  return result.action === Share.sharedAction ? message : null;
}
