/**
 * Theme derivation.
 *
 * A user pastes a coolors.co palette — five hex stops and nothing else. Five
 * hexes do not say which colour is the background, which is the accent, or
 * how to colour fourteen grades. This module answers all three, and is the
 * single source of colour for every screen.
 *
 * Two decisions worth knowing:
 *
 * 1. The ground is EXTENDED past the palette, not picked from it. The default
 *    Meadow palette's darkest stop is a mid-tone green — white on it reaches
 *    only 4.4:1, under the readable threshold — so dark mode pushes past it
 *    and light mode lifts past the lightest. That lets one palette express
 *    both schemes.
 *
 * 2. Grade colours are a sequential RAMP, not a hue per grade. Grades are
 *    ordered data, so lightness is the honest encoding, and it means any
 *    palette works rather than only ones with enough distinct hues.
 */

export type Scheme = 'light' | 'dark';
export type ColorScheme = Scheme | 'system';

export const DEFAULT_PALETTE = ['faf3dd', 'c8d5b9', '8fc0a9', '68b0ab', '4a7c59'];

export type Theme = {
  /** Page ground. */
  bg: string;
  /** Cards, inputs, bar tracks — one step off the ground. */
  surface: string;
  /** Hairlines and borders. */
  line: string;
  /** Primary text. Held to 7:1 against the ground. */
  text: string;
  /** Secondary text, still fully readable. */
  body: string;
  /** Labels and captions. Held to 4.5:1 — never below. */
  muted: string;
  /** The one colour that carries emphasis. Held to 4.5:1. */
  accent: string;
  /** Text and icons sitting on top of `accent`. */
  onAccent: string;
};

// ─── Colour maths ──────────────────────────────────────────────────────────

/** Accepts `#rrggbb` or `rrggbb`, so derived values can be chained safely. */
function rgb(hex: string): [number, number, number] {
  const s = hex.replace('#', '');
  return [
    parseInt(s.slice(0, 2), 16),
    parseInt(s.slice(2, 4), 16),
    parseInt(s.slice(4, 6), 16),
  ];
}

function toHex(channels: number[]): string {
  return (
    '#' +
    channels
      .map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0'))
      .join('')
  );
}

/** Always returns a `#`-prefixed value, whatever form came in. */
export function normalizeHex(hex: string): string {
  return hex.startsWith('#') ? hex : `#${hex}`;
}

function channelLuminance(c: number): number {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

/** WCAG relative luminance, 0 (black) to 1 (white). */
export function luminance(hex: string): number {
  const [r, g, b] = rgb(hex);
  return (
    0.2126 * channelLuminance(r) +
    0.7152 * channelLuminance(g) +
    0.0722 * channelLuminance(b)
  );
}

/** WCAG contrast ratio, 1 to 21. 4.5 is the floor for body text. */
export function contrast(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  const hi = Math.max(la, lb);
  const lo = Math.min(la, lb);
  return (hi + 0.05) / (lo + 0.05);
}

/** Linear blend; `t` of 0 returns `a`, 1 returns `b`. */
export function mix(a: string, b: string, t: number): string {
  const x = rgb(a);
  const y = rgb(b);
  return toHex([0, 1, 2].map(i => x[i] + (y[i] - x[i]) * t));
}

/** Distance between the most and least intense channel — a cheap saturation. */
function chroma(hex: string): number {
  const c = rgb(hex);
  return Math.max(...c) - Math.min(...c);
}

/** Palette stops ordered dark to light, which every derivation below assumes. */
function sortByLuminance(palette: string[]): string[] {
  return [...palette].sort((a, b) => luminance(a) - luminance(b));
}

// ─── Deriving a theme ──────────────────────────────────────────────────────

/**
 * Nudge `color` toward `target` until it clears `ratio` against `ground`.
 * Capped so a pathological palette terminates rather than spinning.
 */
function ensureContrast(color: string, ground: string, target: number, towards: string): string {
  let out = color;
  for (let i = 0; i < 20 && contrast(out, ground) < target; i++) {
    out = mix(out, towards, 0.08);
  }
  return out;
}

export function buildTheme(palette: string[] = DEFAULT_PALETTE, scheme: Scheme = 'light'): Theme {
  const stops = sortByLuminance(palette.length >= 2 ? palette : DEFAULT_PALETTE);
  const darkest = stops[0];
  const lightest = stops[stops.length - 1];
  const dark = scheme === 'dark';

  const bg = dark ? mix(darkest, '0b100d', 0.78) : mix(lightest, 'ffffff', 0.5);
  // Which way to push a colour to gain contrast against this ground.
  const towards = dark ? lightest : '0e1410';

  const surface = dark ? mix(bg, lightest, 0.1) : mix(bg, darkest, 0.08);
  const line = dark ? mix(bg, lightest, 0.22) : mix(bg, darkest, 0.2);
  const text = ensureContrast(dark ? lightest : darkest, bg, 7, towards);
  const body = mix(text, bg, 0.2);
  const muted = ensureContrast(mix(text, bg, 0.45), bg, 4.5, towards);

  // The accent is the most saturated of the middle stops: never the ground,
  // never the ink.
  const middle = stops.slice(1, -1).sort((a, b) => chroma(b) - chroma(a));
  const accent = ensureContrast(middle[0] ?? stops[1], bg, 4.5, towards);
  const onAccent = contrast('#ffffff', accent) >= 4.5 ? '#ffffff' : mix(darkest, '000000', 0.6);

  return {
    bg: normalizeHex(bg),
    surface: normalizeHex(surface),
    line: normalizeHex(line),
    text: normalizeHex(text),
    body: normalizeHex(body),
    muted: normalizeHex(muted),
    accent: normalizeHex(accent),
    onAccent: normalizeHex(onAccent),
  };
}

// ─── Grade ramp ────────────────────────────────────────────────────────────

/** Colour at position `t` (0–1) along the palette, interpolating between stops. */
function rampAt(stops: string[], t: number): string {
  const clamped = Math.max(0, Math.min(1, t));
  const segment = (stops.length - 1) * clamped;
  const i = Math.min(stops.length - 2, Math.floor(segment));
  return mix(stops[i], stops[i + 1], segment - i);
}

/**
 * `count` colours for `count` grades, easiest first.
 *
 * Harder always reads stronger: lighter against a dark ground, darker against
 * a light one. The range is deliberately short of the full palette at both
 * ends — a bar the same colour as the page is not a bar.
 */
export function gradeRamp(
  palette: string[] = DEFAULT_PALETTE,
  scheme: Scheme = 'light',
  count = 8
): string[] {
  const stops = sortByLuminance(palette.length >= 2 ? palette : DEFAULT_PALETTE);
  const n = Math.max(1, count - 1);
  return Array.from({ length: count }, (_, i) => {
    const t = i / n;
    return normalizeHex(scheme === 'dark' ? rampAt(stops, 0.42 + t * 0.58) : rampAt(stops, 0.38 - t * 0.38));
  });
}

// ─── coolors.co ────────────────────────────────────────────────────────────

/**
 * Pull the hex stops out of a coolors.co URL. Handles both shapes the site
 * produces (`/palette/aaa-bbb` and the bare `/aaa-bbb`), with or without
 * scheme and `www.`. Returns null when it isn't one, so the caller can show
 * an error rather than silently theming the app with nothing.
 */
export function parseCoolorsUrl(input: string): string[] | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  const match = trimmed.match(/^(?:https?:\/\/)?(?:www\.)?coolors\.co\/(?:palette\/)?([0-9a-fA-F-]+)\/?$/);
  if (!match) return null;

  const stops = match[1].split('-').filter(Boolean);
  if (stops.length < 2 || stops.length > 10) return null;
  if (!stops.every(s => /^[0-9a-fA-F]{6}$/.test(s))) return null;

  return stops.map(s => s.toLowerCase());
}
