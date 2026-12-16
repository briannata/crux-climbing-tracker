/**
 * The settings row, and the rules for reading one safely.
 *
 * Pure on purpose: `checks.ts` runs under `node --experimental-strip-types`
 * and cannot import .tsx, so nothing here may touch React. The loading and
 * saving live in use-settings.ts.
 */
import { DEFAULT_PALETTE, type ColorScheme } from './theme.ts';

export type Settings = {
  palette: string[];
  colorScheme: ColorScheme;
};

export const DEFAULT_SETTINGS: Settings = {
  palette: DEFAULT_PALETTE,
  colorScheme: 'system',
};

/** Mirrors the palette_size constraint in db/001_core.sql. */
const MIN_STOPS = 2;
const MAX_STOPS = 10;

function isHex(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-fA-F]{6}$/.test(value);
}

/**
 * A palette the app can actually theme itself with, or null.
 *
 * Checked rather than trusted because the row can be older than the code:
 * a palette saved before a constraint existed, or hand-edited in the
 * console, would otherwise reach `buildTheme` and colour the whole app with
 * nonsense. Null means "use the default", which is always safe.
 */
export function cleanPalette(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  if (value.length < MIN_STOPS || value.length > MAX_STOPS) return null;
  if (!value.every(isHex)) return null;
  return value.map(v => v.toLowerCase());
}

export function cleanScheme(value: unknown): ColorScheme {
  return value === 'light' || value === 'dark' || value === 'system' ? value : 'system';
}

/** The shape stored in the database, loosely typed because it may be stale. */
export type SettingsRow = {
  palette?: unknown;
  color_scheme?: unknown;
};

export function settingsFrom(row: SettingsRow | null): Settings {
  if (!row) return DEFAULT_SETTINGS;
  return {
    palette: cleanPalette(row.palette) ?? DEFAULT_PALETTE,
    colorScheme: cleanScheme(row.color_scheme),
  };
}

/** True when two palettes would theme the app identically. */
export function samePalette(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((hex, i) => hex.toLowerCase() === b[i]?.toLowerCase());
}

export function isDefaultPalette(palette: string[]): boolean {
  return samePalette(palette, DEFAULT_PALETTE);
}

export const SCHEME_LABEL: Record<ColorScheme, string> = {
  system: 'System',
  light: 'Light',
  dark: 'Dark',
};

export const SCHEMES: ColorScheme[] = ['system', 'light', 'dark'];
