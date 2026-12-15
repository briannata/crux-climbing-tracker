/**
 * Finding real places, from OpenStreetMap.
 *
 * Two free services, no API key, no billing, and no account of Brianna's
 * on anybody's books:
 *
 *   • Photon (photon.komoot.io) answers "what is this called", with the
 *     typo tolerance you want while typing. It indexes a subset of OSM
 *     tags, and `sport` is not among them — filtering it to climbing
 *     returns nothing — so it searches everything and the result says
 *     what kind of place it is.
 *   • Overpass answers "what climbing gyms are around here", which it can
 *     do precisely because it queries raw OSM tags.
 *
 * Both are volunteer-run and go down. Nothing here is load-bearing: the
 * picker works off Crux's own venue list first and treats anything from
 * out here as a bonus, so a failed call is a quiet no-result and never an
 * error in anyone's face.
 *
 * Only a search term and a coarse location leave the device, and only
 * when a search is actually typed or the climber taps to find their gym.
 */
import type { Point } from './geo.ts';
import type { VenueKind } from './venues.ts';

/** Identifies the app to volunteer-run services, as their policies ask. */
const UA = 'crux-climbing-tracker (climbing logbook)';

const PHOTON = 'https://photon.komoot.io/api/';
const OVERPASS = 'https://overpass-api.de/api/interpreter';

/** A place as found out in the world, not yet a venue in Crux. */
export type Place = {
  /** Stable enough to dedupe one result list, e.g. "N2323794477". */
  ref: string;
  name: string;
  kind: VenueKind;
  lat: number;
  lng: number;
  /** One line, for telling two gyms of the same name apart. */
  where: string | null;
  /** What OSM calls it — "sports centre", "cafe". Null when unremarkable. */
  category: string | null;
};

/**
 * OSM keys that describe somewhere you could stand and climb.
 *
 * Without this the search is useless: Photon indexes the whole map, so
 * typing "upper" offers Upper Austria, the Upper Savoy and a river before
 * it offers a gym. Regions, boundaries, roads and waterways are not
 * venues, and no amount of ranking makes them into one.
 */
const VENUE_KEYS = new Set([
  'leisure',   // sports centre, fitness centre, climbing
  'sport',
  'club',
  'amenity',   // the odd gym tagged this way
  'shop',      // gear shops with a wall in the back, which OSM does tag
  'tourism',
  'natural',   // cliff, rock — crags
]);

/**
 * How much this looks like somewhere you climb.
 *
 * Photon ranks by how well the name matches, which leaves a convenience
 * store called "Movement" above the climbing gym of the same name. This
 * reorders within that: climbing first, then the places climbing gyms are
 * usually tagged as, then everything else that survived the filter.
 */
function climbingScore(key: string, value: string): number {
  if (value.includes('climb') || key === 'sport') return 0;
  if (value === 'sports_centre' || value === 'fitness_centre') return 1;
  if (key === 'leisure' || key === 'natural') return 2;
  return 3;
}

/**
 * Crags are outdoors, everything else is treated as a gym. Getting this
 * wrong is cosmetic — the climber can switch it — so it guesses rather
 * than asking.
 */
function kindOf(key: string, value: string): VenueKind {
  if (key === 'natural' || value === 'climbing' || value === 'cliff') return 'crag';
  return 'gym';
}

function prettyCategory(key: string, value: string): string | null {
  if (!value || value === 'yes') return null;
  return value.replace(/_/g, ' ');
}

/** "Seattle, WA" from whichever of the parts came back. */
function whereFrom(p: Record<string, string | undefined>): string | null {
  const parts = [p.street, p.city ?? p.locality ?? p.district, p.state].filter(Boolean);
  return parts.length ? parts.join(', ') : null;
}

async function getJson(url: string, signal: AbortSignal): Promise<any> {
  const res = await fetch(url, { signal, headers: { 'user-agent': UA } });
  if (!res.ok) throw new Error(`lookup failed (${res.status})`);
  return res.json();
}

/**
 * Free-text search, biased towards where the climber is.
 *
 * `near` only shifts the ranking; without it the same query still works,
 * which matters because location is optional throughout.
 */
export async function searchPlaces(
  query: string, near: Point | null, signal: AbortSignal,
): Promise<Place[]> {
  const q = query.trim();
  if (q.length < 3) return [];
  const params = new URLSearchParams({ q, limit: '8', lang: 'en' });
  if (near) {
    params.set('lat', near.lat.toFixed(4));
    params.set('lon', near.lng.toFixed(4));
  }
  const json = await getJson(`${PHOTON}?${params}`, signal);
  const out: (Place & { score: number })[] = [];
  const seen = new Set<string>();
  for (const f of json?.features ?? []) {
    const p = f?.properties ?? {};
    const [lng, lat] = f?.geometry?.coordinates ?? [];
    // A result with no name is a street or a postcode, not somewhere you
    // can say you climbed.
    if (!p.name || typeof lat !== 'number' || typeof lng !== 'number') continue;
    if (!VENUE_KEYS.has(p.osm_key ?? '')) continue;
    const ref = `${p.osm_type ?? '?'}${p.osm_id ?? ''}`;
    // Photon happily returns the same building under several tags.
    const dedupe = `${p.name}|${lat.toFixed(3)}|${lng.toFixed(3)}`;
    if (seen.has(dedupe)) continue;
    seen.add(dedupe);
    out.push({
      ref,
      name: p.name,
      kind: kindOf(p.osm_key ?? '', p.osm_value ?? ''),
      lat,
      lng,
      where: whereFrom(p),
      category: prettyCategory(p.osm_key ?? '', p.osm_value ?? ''),
      score: climbingScore(p.osm_key ?? '', p.osm_value ?? ''),
    });
  }
  // Stable: Photon's own name ranking decides between two results that
  // look equally climbable.
  return out
    .map((p, i) => ({ p, i }))
    .sort((a, b) => a.p.score - b.p.score || a.i - b.i)
    .map(({ p }) => { const { score, ...rest } = p; return rest; });
}

/**
 * Climbing walls and crags around a point, nearest first.
 *
 * `sport=climbing` is the tag that actually marks a climbing venue —
 * an indoor gym is usually a sports or fitness centre carrying it — and
 * `leisure=climbing` catches outdoor areas.
 */
export async function climbingNear(
  near: Point, signal: AbortSignal, radiusM = 25_000,
): Promise<Place[]> {
  const ql = `[out:json][timeout:20];(` +
    `nwr(around:${radiusM},${near.lat.toFixed(5)},${near.lng.toFixed(5)})[sport=climbing];` +
    `nwr(around:${radiusM},${near.lat.toFixed(5)},${near.lng.toFixed(5)})[leisure=climbing];` +
    `);out center tags 40;`;
  const res = await fetch(OVERPASS, {
    method: 'POST',
    signal,
    headers: { 'content-type': 'application/x-www-form-urlencoded', 'user-agent': UA },
    body: new URLSearchParams({ data: ql }).toString(),
  });
  // Overpass answers "at capacity" with a 504 and an HTML page. Nothing to
  // be done about it and nothing worth saying: no gyms found.
  if (!res.ok) return [];
  const json = await res.json().catch(() => null);
  const out: Place[] = [];
  for (const e of json?.elements ?? []) {
    const tags = e?.tags ?? {};
    const lat = e.lat ?? e.center?.lat;
    const lng = e.lon ?? e.center?.lon;
    if (!tags.name || typeof lat !== 'number' || typeof lng !== 'number') continue;
    out.push({
      ref: `${String(e.type ?? '?')[0].toUpperCase()}${e.id}`,
      name: tags.name,
      kind: tags.leisure === 'climbing' || tags.natural ? 'crag' : 'gym',
      lat,
      lng,
      where: whereFrom({
        street: tags['addr:street'],
        city: tags['addr:city'],
        state: tags['addr:state'],
      }),
      category: tags.leisure === 'climbing' ? 'climbing area' : 'climbing gym',
    });
  }
  return out;
}
