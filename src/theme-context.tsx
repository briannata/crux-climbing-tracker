/**
 * Supplies the palette-derived theme to the tree.
 *
 * The palette is the user's choice (settings), so every colour in the app has
 * to come from here rather than from a constant. Nothing downstream should
 * ever hard-code a hex value: if it does, it will not follow their palette,
 * which is the whole point of the feature.
 */
import React, { createContext, useContext, useMemo, useState, type ReactNode } from 'react';
import { useColorScheme } from 'react-native';
import {
  buildTheme, gradeRamp, DEFAULT_PALETTE,
  type Theme, type Scheme, type ColorScheme,
} from './theme.ts';

type ThemeContextValue = {
  theme: Theme;
  scheme: Scheme;
  palette: string[];
  /** 'system' follows the device; the other two pin it. */
  preference: ColorScheme;
  setPreference: (next: ColorScheme) => void;
  setPalette: (next: string[]) => void;
  /** `count` evenly spaced grade colours, easiest to hardest. */
  ramp: (count: number) => string[];
};

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({
  children,
  initialPalette = DEFAULT_PALETTE,
  initialPreference = 'system',
}: {
  children: ReactNode;
  initialPalette?: string[];
  initialPreference?: ColorScheme;
}) {
  const device = useColorScheme();
  const [palette, setPalette] = useState(initialPalette);
  const [preference, setPreference] = useState<ColorScheme>(initialPreference);

  // RN reports 'unspecified' as well as null, and neither means dark.
  const scheme: Scheme =
    preference === 'system' ? (device === 'dark' ? 'dark' : 'light') : preference;

  const value = useMemo<ThemeContextValue>(() => {
    const theme = buildTheme(palette, scheme);
    const rampCache = new Map<number, string[]>();
    return {
      theme,
      scheme,
      palette,
      preference,
      setPreference,
      setPalette,
      ramp: (count: number) => {
        let r = rampCache.get(count);
        if (!r) {
          r = gradeRamp(palette, scheme, count);
          rampCache.set(count, r);
        }
        return r;
      },
    };
  }, [palette, scheme, preference]);

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used inside a ThemeProvider');
  return ctx;
}
