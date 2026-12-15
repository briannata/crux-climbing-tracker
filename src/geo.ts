/**
 * Distance on the ground.
 *
 * Pure and small on purpose: "is this the gym I am standing in" is a
 * question the app answers without asking anyone, from coordinates it
 * already has. Nothing here talks to a network.
 */
import type { Venue } from './venues.ts';

export type Point = { lat: number; lng: number };

const EARTH_KM = 6371.0088;
const KM_PER_MILE = 1.609344;
const rad = (deg: number) => (deg * Math.PI) / 180;

/**
 * Great-circle distance in kilometres.
 *
 * Haversine rather than anything cleverer: at the scale that matters here
 * — a few miles — it is accurate to metres, and it cannot blow up on two
 * points that happen to be identical.
 */
export function haversineKm(a: Point, b: Point): number {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_KM * Math.asin(Math.min(1, Math.sqrt(s)));
}

export const milesFromKm = (km: number) => km / KM_PER_MILE;

/**
 * Close enough to read, no closer. Under a quarter mile the exact figure
 * is noise — you can see the building — so it says so in feet.
 */
export function formatDistance(km: number): string {
  const miles = milesFromKm(km);
  if (miles < 0.19) return `${Math.max(50, Math.round((miles * 5280) / 50) * 50)} ft`;
  if (miles < 10) return `${miles.toFixed(1)} mi`;
  return `${Math.round(miles)} mi`;
}

export type Located = Venue & { lat: number; lng: number };

export type Nearby = Located & { km: number };

/** Venues that have coordinates at all. The rest cannot be ranked. */
export function located(venues: Venue[]): Located[] {
  return venues.flatMap(v =>
    v.lat != null && v.lng != null ? [{ ...v, lat: v.lat, lng: v.lng }] : [],
  );
}

/** Nearest first. Ties keep their original order, so it is stable. */
export function byDistance(venues: Located[], from: Point): Nearby[] {
  return venues
    .map(v => ({ ...v, km: haversineKm(from, { lat: v.lat, lng: v.lng }) }))
    .sort((a, b) => a.km - b.km);
}

/**
 * How close you have to be before the app will say "are you near X?".
 *
 * Generous rather than tight: a phone's first fix indoors can be a few
 * hundred metres out, and the question is a question — getting it wrong
 * costs a tap, while being too strict costs the whole feature.
 */
export const SAME_PLACE_KM = 1.2;

export function atVenue(venues: Located[], from: Point): Nearby | null {
  const [closest] = byDistance(venues, from);
  return closest && closest.km <= SAME_PLACE_KM ? closest : null;
}
