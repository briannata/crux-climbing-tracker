/**
 * Where the phone is, asked for once and never kept.
 *
 * Location is strictly optional here. It is requested at the moment it is
 * useful — the climber opening the gym picker — rather than at launch,
 * and a refusal is final for that session: no nagging, no second dialog,
 * and the picker carries on working by hand.
 *
 * The fix is held in memory for as long as the picker is open and is
 * never written to the database or sent anywhere except, as coordinates
 * alone, to the place lookups in src/places.ts.
 */
import { useCallback, useRef, useState } from 'react';
import * as Location from 'expo-location';

import type { Point } from './geo.ts';

export type LocationState = 'idle' | 'asking' | 'ready' | 'denied' | 'failed';

export function useLocation() {
  const [state, setState] = useState<LocationState>('idle');
  const [point, setPoint] = useState<Point | null>(null);
  // Asked once per mount. Repeating a refused request is just nagging.
  const asked = useRef(false);

  const request = useCallback(async (): Promise<Point | null> => {
    if (point) return point;
    if (asked.current) return null;
    asked.current = true;
    setState('asking');
    try {
      const { granted } = await Location.requestForegroundPermissionsAsync();
      if (!granted) { setState('denied'); return null; }
      // Balanced accuracy: this picks a building out of a list, it does
      // not navigate, and the high-accuracy fix costs seconds and battery
      // for precision nobody here can use.
      const fix = await Location.getLastKnownPositionAsync()
        ?? await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      if (!fix) { setState('failed'); return null; }
      const next = { lat: fix.coords.latitude, lng: fix.coords.longitude };
      setPoint(next);
      setState('ready');
      return next;
    } catch {
      setState('failed');
      return null;
    }
  }, [point]);

  return { state, point, request };
}
