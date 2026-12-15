/**
 * The shared registry of walls and crags.
 *
 * Venues are not private: everyone reads the same list and signed-in
 * climbers may add one that is missing. That is the point — two people at
 * the same gym should end up pointing at the same row, so a feed can one
 * day say "three people climbing at TRC Durham tonight" without having to
 * guess which of four spellings mean the same building.
 *
 * Pure on purpose: src/use-venues.ts does the fetching. These are the
 * rules about what counts as the same venue, and they are worth testing
 * without React in the room.
 */
export type VenueKind = 'gym' | 'crag';

export type Venue = {
  id: string;
  kind: VenueKind;
  name: string;
  address: string | null;
  /** Null for a venue someone typed in by hand rather than picked off a map. */
  lat: number | null;
  lng: number | null;
};

/**
 * Collapses the spacing and case differences that would otherwise make
 * "TRC  durham" a second venue. The unique index does the same with
 * lower(name), so this keeps the client's idea of a duplicate in step
 * with the database's.
 */
export function normaliseVenueName(input: string): string {
  return input.trim().replace(/\s+/g, ' ');
}

export function sameVenueName(a: string, b: string): boolean {
  return normaliseVenueName(a).toLowerCase() === normaliseVenueName(b).toLowerCase();
}

/** Case- and space-insensitive contains, for the search box. */
export function matchesVenue(venue: Venue, query: string): boolean {
  const q = normaliseVenueName(query).toLowerCase();
  if (q === '') return true;
  return (
    venue.name.toLowerCase().includes(q) ||
    (venue.address ?? '').toLowerCase().includes(q)
  );
}
