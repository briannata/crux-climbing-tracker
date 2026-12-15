/**
 * Profile links.
 *
 * Handles are stored, never URLs. A stored link is a stored destination:
 * it can be a redirector, it survives nowhere nicely when a site changes
 * its URL shape, and it is long where a handle is short. So a handle goes
 * in, the URL is built on the way out, and a pasted link is unwrapped
 * rather than rejected — people paste links, and telling them off for it
 * is worse than understanding them.
 */
export type LinkKind = 'instagram' | 'kilter' | 'tension';

export const LINK_LABEL: Record<LinkKind, string> = {
  instagram: 'Instagram',
  kilter: 'Kilter',
  tension: 'Tension',
};

/** Matches the check constraints in db/004_links.sql. */
const SHAPE: Record<LinkKind, RegExp> = {
  instagram: /^[A-Za-z0-9._]{1,30}$/,
  kilter: /^[^\s@/]{1,40}$/,
  tension: /^[^\s@/]{1,40}$/,
};

/**
 * Pulls the handle out of whatever was typed: a bare handle, an @handle,
 * or a full profile URL with or without a query string.
 */
export function cleanHandle(input: string): string {
  let v = input.trim();
  if (v === '') return '';
  // Drop a scheme and host, then take the first path segment.
  const url = v.match(/^(?:https?:\/\/)?(?:www\.)?[a-z0-9.-]+\.[a-z]{2,}\/(.+)$/i);
  if (url) v = url[1];
  v = v.split(/[?#]/)[0];
  v = v.replace(/\/+$/, '');
  const last = v.split('/').filter(Boolean).pop() ?? '';
  return last.replace(/^@+/, '');
}

/** Null when it is fine, otherwise something worth showing. */
export function describeHandleProblem(kind: LinkKind, input: string): string | null {
  const v = cleanHandle(input);
  if (v === '') return null;
  if (SHAPE[kind].test(v)) return null;
  return kind === 'instagram'
    ? 'Instagram handles are letters, numbers, dots and underscores.'
    : 'No spaces, slashes or at-signs.';
}

/**
 * The public page for a handle, or null when there is nothing to open.
 *
 * Only Instagram has one. The Kilter and Tension board apps have no
 * documented public profile URL, so their handles are shown and not
 * linked: a chip that opens a 404 is worse than a chip that just tells
 * you what to search for inside the app.
 */
export function linkUrl(kind: LinkKind, handle: string | null): string | null {
  const v = (handle ?? '').trim();
  if (v === '' || kind !== 'instagram') return null;
  return `https://www.instagram.com/${encodeURIComponent(v)}/`;
}
