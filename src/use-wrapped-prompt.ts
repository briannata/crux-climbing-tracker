/**
 * The wrapped offer on the home screen, and remembering it was dismissed.
 *
 * "Seen" lives on the device rather than the server on purpose: it is not
 * a fact about the climber, it is a fact about this phone's home screen.
 * Syncing it would mean a migration and a write path for something whose
 * worst failure is seeing a card twice.
 */
import { useCallback, useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

import { useClimbs } from './use-climbs.ts';
import { wrappedToOffer, type Period } from './wrapped.ts';

const SEEN_KEY = 'crux.wrapped.seen.v1';

/** Enough to cover a lifetime of periods without growing forever. */
const KEEP = 48;

export function useWrappedPrompt() {
  const { rows } = useClimbs();
  const [seen, setSeen] = useState<string[] | null>(null);

  useEffect(() => {
    let alive = true;
    AsyncStorage.getItem(SEEN_KEY)
      .then(raw => {
        if (!alive) return;
        const parsed: unknown = raw ? JSON.parse(raw) : [];
        setSeen(Array.isArray(parsed) ? parsed.filter(k => typeof k === 'string') : []);
      })
      // A failed read must not hide the card forever, but it also must not
      // crash the home screen. An empty list is the safe wrong answer:
      // worst case the card comes back.
      .catch(() => { if (alive) setSeen([]); });
    return () => { alive = false; };
  }, []);

  // Nothing is offered until the dismissals are known, so a cold start
  // cannot flash a card that was dismissed months ago.
  const offer: Period | null = seen === null || rows === null
    ? null
    : wrappedToOffer(rows, seen, new Date());

  const dismiss = useCallback(() => {
    if (!offer) return;
    setSeen(prev => {
      const next = [...(prev ?? []), offer.key].slice(-KEEP);
      void AsyncStorage.setItem(SEEN_KEY, JSON.stringify(next)).catch(() => {});
      return next;
    });
  }, [offer]);

  return { offer, dismiss };
}
