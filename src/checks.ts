import { apeInches, formatApe, formatHeight, cmFromFeetInches } from './body.ts';
import { cleanHandle, describeHandleProblem, linkUrl } from './links.ts';
import { normaliseVenueName, sameVenueName, matchesVenue } from './venues.ts';
import { haversineKm, formatDistance, located, byDistance, atVenue, SAME_PLACE_KM } from './geo.ts';
import {
  isBareName, extensionFor, newMediaName, presentMedia, nextPosition,
  type MediaRow,
} from './media.ts';
import { buildTheme, gradeRamp, contrast, parseCoolorsUrl, DEFAULT_PALETTE } from './theme.ts';
import {
  cleanPalette, cleanScheme, settingsFrom, samePalette, isDefaultPalette,
} from './settings.ts';
import {
  audienceOf, withAudience, profileUrl, isBare, SECTIONS,
  nextVisibility, cleanVisibility, VISIBILITY_ICON, AUDIENCES,
  type PublicProfile, type Visibility,
} from './public-profile.ts';
import { tallyRows } from './use-session.ts';
import {
  parsePeriod, periodLabel, periodShort, inPeriod, allWrapped, wrappedFor,
  archive, cardsFor, shareText, buildGyms, buildSetters, buildGrades,
  tiedEnds, nameList, wrappedToOffer, previousMonthKey,
  type WrappedClimb,
} from './wrapped.ts';
import {
  isAvatarUri, isDisplayableAvatar, dataUri, imageBytes, formatBytes,
  avatarProblem, initialFor, MAX_AVATAR_CHARS,
} from './avatar.ts';
import {
  gradeOrder, hardestGrade, visibleScale, hiddenScale, rangeIncluding,
  modifiersFor, formatGrade, parseGrade,
} from './grades.ts';
import {
  summarise, pyramid, byMonth, byDay, rangeStart, withinRange, withinLens,
  prettyDay, monthOf, countSessions, hoursOnWall, formatHours, gradeSections,
  type ClimbRow, type SessionRow,
} from './stats.ts';

let failures = 0;
const check = (name: string, ok: boolean, detail = '') => {
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`);
};

// The theme promises specific contrast floors. Verify them, both schemes,
// across palettes with very different lightness spreads.
const palettes: [string, string[]][] = [
  ['Meadow', DEFAULT_PALETTE],
  ['Sage', ['cad2c5', '84a98c', '52796f', '354f52', '2f3e46']],
  ['Dusk', ['22223b', '4a4e69', '9a8c98', 'c9ada7', 'f2e9e4']],
  ['Sandstone', ['264653', '2a9d8f', 'e9c46a', 'f4a261', 'e76f51']],
  ['two-stop', ['000000', 'ffffff']],
];
for (const [name, palette] of palettes) {
  for (const scheme of ['light', 'dark'] as const) {
    const t = buildTheme(palette, scheme);
    const text = contrast(t.text, t.bg);
    const muted = contrast(t.muted, t.bg);
    const accent = contrast(t.accent, t.bg);
    const onAccent = contrast(t.onAccent, t.accent);
    check(`${name}/${scheme} text >= 7`, text >= 7, text.toFixed(2));
    check(`${name}/${scheme} muted >= 4.5`, muted >= 4.5, muted.toFixed(2));
    check(`${name}/${scheme} accent >= 4.5`, accent >= 4.5, accent.toFixed(2));
    check(`${name}/${scheme} onAccent >= 4.5`, onAccent >= 4.5, onAccent.toFixed(2));
  }
}

// The ramp must be monotonic in lightness, or "harder" stops reading as harder.
for (const scheme of ['light', 'dark'] as const) {
  const ramp = gradeRamp(DEFAULT_PALETTE, scheme, 10);
  const lums = ramp.map(c => contrast(c, '#ffffff'));
  const monotonic = lums.every((v, i) => i === 0 || (scheme === 'light' ? v >= lums[i - 1] : v <= lums[i - 1]));
  check(`ramp/${scheme} monotonic`, monotonic);
  check(`ramp/${scheme} length`, ramp.length === 10);
}

check('coolors palette url', JSON.stringify(parseCoolorsUrl('https://coolors.co/palette/faf3dd-c8d5b9-8fc0a9-68b0ab-4a7c59')) === JSON.stringify(['faf3dd','c8d5b9','8fc0a9','68b0ab','4a7c59']));
check('coolors bare url', parseCoolorsUrl('coolors.co/264653-2a9d8f-e9c46a')?.length === 3);
check('coolors rejects junk', parseCoolorsUrl('https://example.com/nope') === null);
check('coolors rejects bad hex', parseCoolorsUrl('coolors.co/zzzzzz-ffffff') === null);

check('V5+ above V5', gradeOrder('V5', '+') > gradeOrder('V5'));
check('V5+ below V6', gradeOrder('V5', '+') < gradeOrder('V6'));
check('5.11d above 5.11a', gradeOrder('5.11', 'd') > gradeOrder('5.11', 'a'));
check('VB below V0', gradeOrder('VB') < gradeOrder('V0'));
check('hardest picks V7', hardestGrade([{ base: 'V3' }, { base: 'V7' }, { base: 'V5', mod: '+' }])?.base === 'V7');
check('hardest of empty is null', hardestGrade([]) === null);
check('formatGrade plain', formatGrade('V4', '') === 'V4');
check('parseGrade V4+', parseGrade('V4+')?.mod === '+');
check('parseGrade junk', parseGrade('banana') === null);

check('visible V1-V8 is 8', visibleScale('boulder', ['V1', 'V8']).length === 8);
check('hidden excludes shown', !hiddenScale('boulder', ['V1', 'V8']).includes('V4'));
check('hidden includes VB', hiddenScale('boulder', ['V1', 'V8']).includes('VB'));
check('bad range falls back to full scale', visibleScale('boulder', ['V9', 'V2']).length === 17);
check('adding V11 widens upward', rangeIncluding('boulder', ['V1', 'V8'], 'V11')[1] === 'V11');
check('adding VB widens downward', rangeIncluding('boulder', ['V1', 'V8'], 'VB')[0] === 'VB');
check('rope modifiers include letters', modifiersFor('lead').includes('c'));
check('rope modifiers include signs', modifiersFor('lead').includes('+') && modifiersFor('lead').includes('-'));
// A rope grade written with a sign has to sort against one written with a
// letter, or a pyramid built from a mix of the two conventions is nonsense.
check('5.11- sorts below 5.11', gradeOrder('5.11', '-') < gradeOrder('5.11', ''));
check('5.11+ sorts above 5.11', gradeOrder('5.11', '+') > gradeOrder('5.11', ''));
check('5.11+ sorts below 5.12', gradeOrder('5.11', '+') < gradeOrder('5.12', ''));
check('5.11a sorts below 5.11d', gradeOrder('5.11', 'a') < gradeOrder('5.11', 'd'));
check('boulder modifiers are signs', modifiersFor('boulder').includes('+'));

// ─── stats ─────────────────────────────────────────────────────────────────

const row = (p: Partial<ClimbRow>): ClimbRow => ({
  id: Math.random().toString(36).slice(2),
  discipline: 'boulder', grade_base: 'V3', grade_mod: null,
  sent: true, count: 1, detailed: false, route_name: null,
  attempts: null, climbed_on: '2026-12-01', starred: false,
  ...p,
});

const sample: ClimbRow[] = [
  row({ grade_base: 'V3', count: 5, climbed_on: '2026-12-01' }),
  row({ grade_base: 'V5', count: 1, climbed_on: '2026-12-01' }),
  row({ grade_base: 'V6', count: 2, sent: false, climbed_on: '2026-12-01' }),
  row({ grade_base: 'V4', count: 1, climbed_on: '2026-11-20' }),
  row({ discipline: 'lead', grade_base: '5.11', grade_mod: 'a', climbed_on: '2026-11-20' }),
  row({ grade_base: 'V7', detailed: true, sent: false, route_name: 'Nemesis', climbed_on: '2026-10-05' }),
];

const all = summarise(sample);
// Eleven climbs from six rows: counting rows instead of summing `count` is
// the single most likely way for every number on this screen to be wrong.
check('a tally row counts as its count, not as one', all.climbs === 11, `got ${all.climbs}`);
check('sends exclude attempts', all.sends === 8, `got ${all.sends}`);
check('attempts are the remainder', all.attempts === 3, `got ${all.attempts}`);
check('days out counts distinct dates', all.days === 3, `got ${all.days}`);
// V7 and V6 are both unsent, so the hardest SEND is the V5.
check('hardest ignores unsent harder climbs', all.hardestLabel === 'V5', all.hardestLabel);
check('projects are named and unsent', all.projects === 1, `got ${all.projects}`);
check('empty summary does not crash', summarise([]).hardestLabel === '—');

const boulders = withinLens(sample, 'boulder');
check('lens filters by discipline', boulders.length === 5, `got ${boulders.length}`);
check('rope lens finds the one rope climb', withinLens(sample, 'lead').length === 1);
check('hardest rope grade reads back', summarise(withinLens(sample, 'lead')).hardestLabel === '5.11a');
check('rope lens covers top rope and lead', withinLens(sample, 'rope').length === 1);
check('rope lens excludes boulders', withinLens(sample, 'rope').every(r => r.discipline !== 'boulder'));

const bars = pyramid(boulders);
check('pyramid is hardest first', bars[0].grade === 'V7', bars[0].grade);
check('pyramid merges rows of the same grade', bars.find(b => b.grade === 'V3')?.sends === 5);
check('pyramid separates sends from attempts', bars.find(b => b.grade === 'V6')?.attempts === 2);
check('pyramid omits untouched grades', !bars.some(b => b.grade === 'V1'));

const now = new Date(2026, 11, 14);
check('month range starts on the first', rangeStart('month', now) === '2026-12-01');
check('year range starts in January', rangeStart('year', now) === '2026-01-01');
check('all time has no lower bound', rangeStart('all', now) === null);
check('range filter drops earlier months', withinRange(sample, 'month', now).length === 3);
check('all time keeps everything', withinRange(sample, 'all', now).length === 6);

const months = byMonth(sample, 3, now);
check('byMonth returns the span asked for', months.length === 3, `got ${months.length}`);
check('byMonth ends on the current month', months[2].month === '2026-12');
check('byMonth keeps empty months', byMonth(sample, 12, now).some(m => m.climbs === 0));
check('byMonth sums counts', months[2].climbs === 8, `got ${months[2].climbs}`);

const days = byDay(sample);
check('byDay is most recent first', days[0].day === '2026-12-01');
check('byDay sums the day', days[0].climbs === 8, `got ${days[0].climbs}`);
check('monthOf slices the month', monthOf('2026-12-14') === '2026-12');
// Formatted from the parts rather than through Date, so it cannot drift a
// day either side depending on where the phone is.
check('prettyDay names the weekday', prettyDay('2026-12-14', '2026-12-20') === 'Mon 14 Dec 2026', prettyDay('2026-12-14', '2026-12-20'));
check('prettyDay says Today for today', prettyDay('2026-12-14', '2026-12-14') === 'Today');

// ─── sessions ──────────────────────────────────────────────────────────────
// Counted from the sessions table, not from distinct days: two trips to the
// wall on one day are two sessions.
const sess: SessionRow[] = [
  { id: 's1', mode: 'boulder', started_at: new Date(2026, 11, 14, 10, 0).toISOString(), ended_at: new Date(2026, 11, 14, 12, 30).toISOString() },
  { id: 's2', mode: 'rope',    started_at: new Date(2026, 11, 14, 19, 0).toISOString(), ended_at: new Date(2026, 11, 14, 21, 0).toISOString() },
  { id: 's3', mode: 'both',    started_at: new Date(2026, 10, 2, 18, 0).toISOString(), ended_at: null },
  { id: 's4', mode: 'boulder', started_at: new Date(2025, 5, 1, 18, 0).toISOString(), ended_at: new Date(2025, 5, 1, 20, 0).toISOString() },
];
check('two sessions in one day count twice', countSessions(sess, 'month', 'all', now) === 2);
check('the year counts the earlier months too', countSessions(sess, 'year', 'all', now) === 3);
check('all time reaches last year', countSessions(sess, 'all', 'all', now) === 4);
check('the boulder lens drops a rope session', countSessions(sess, 'month', 'boulder', now) === 1);
check('the rope lens drops a boulder session', countSessions(sess, 'month', 'rope', now) === 1);
// A session logged as 'both' was spent on the rope AND on the boulders, so
// it belongs under either lens rather than neither.
check('a both session counts under boulder', countSessions(sess, 'year', 'boulder', now) === 2);
check('a both session counts under rope', countSessions(sess, 'year', 'rope', now) === 2);
check('no sessions is zero, not a crash', countSessions([], 'all', 'all', now) === 0);

// ─── profile ───────────────────────────────────────────────────────────────
// 2h30 + 2h + 2h, and the unended session contributes nothing.
check('hours on the wall sums ended sessions', hoursOnWall(sess) === 6.5, String(hoursOnWall(sess)));
check('a running session adds no hours', hoursOnWall([sess[2]]) === 0);
check('formatHours rounds to whole hours', formatHours(6.5) === '7h', formatHours(6.5));
check('formatHours falls back to minutes', formatHours(0.75) === '45m', formatHours(0.75));
check('formatHours survives nothing logged', formatHours(0) === '0h');

const secs = gradeSections(sample);
check('gradeSections splits boulders from rope', secs.length === 2, String(secs.length));
check('bouldering comes first', secs[0].title === 'Bouldering');
check('gradeSections is easiest first', secs[0].rows[0].label === 'V3', secs[0].rows[0].label);
check('gradeSections is hardest last', secs[0].rows[secs[0].rows.length - 1].label === 'V7');
// Unlike the pyramid, this counts attempts too: it is a portrait of where
// the time went, not a claim about what you have sent.
check('gradeSections counts attempts as well as sends',
  secs[0].rows.some(r => r.label === 'V6' && r.n === 2),
  JSON.stringify(secs[0].rows));
check('gradeSections sums tally counts', secs[0].rows.find(r => r.label === 'V3')?.n === 5);
check('gradeSections omits a section with nothing in it', gradeSections(boulders).length === 1);
check('gradeSections survives no climbs', gradeSections([]).length === 0);

const ape = apeInches(162.6, 167.6);
check('ape index is span minus height in inches', ape === 2, String(ape));
check('ape index needs both measurements', apeInches(162.6, null) === null);
check('height reads in feet and inches', formatHeight(162.6) === "5'4\"", formatHeight(162.6));
check('a round height survives the trip', formatHeight(cmFromFeetInches(5, 4)) === formatHeight(162.6));
check('an even span says so', formatApe(0) === 'EVEN APE');
check('a negative ape index uses a minus sign', formatApe(-1) === '−1" APE', formatApe(-1));

// ─── profile links ─────────────────────────────────────────────────────────
check('a bare handle is left alone', cleanHandle('briannata') === 'briannata');
check('an at-sign is stripped', cleanHandle('@briannata') === 'briannata');
check('a profile URL gives up its handle', cleanHandle('https://www.instagram.com/briannata/') === 'briannata');
check('a URL without a scheme still works', cleanHandle('instagram.com/briannata') === 'briannata');
check('a query string is discarded', cleanHandle('https://instagram.com/briannata?hl=en') === 'briannata');
check('blank stays blank', cleanHandle('   ') === '');
check('a good instagram handle passes', describeHandleProblem('instagram', 'bri.anna_ta') === null);
check('a space in an instagram handle fails', describeHandleProblem('instagram', 'bri anna') !== null);
// cleanHandle runs first, so a pasted link is judged on what it yields.
check('a pasted link is judged on its handle', describeHandleProblem('instagram', 'https://instagram.com/briannata/') === null);
check('an empty link is not a problem', describeHandleProblem('kilter', '') === null);
// A slash is read as a path separator, not as part of a name, so the last
// segment wins rather than the whole thing being rejected.
check('a slash is read as a path, last segment wins', cleanHandle('bri/anna') === 'anna');
check('an at-sign inside a board name fails', describeHandleProblem('kilter', 'bri@anna') !== null);
check('instagram chips link out', linkUrl('instagram', 'briannata') === 'https://www.instagram.com/briannata/');
// The board apps have no documented public profile page, so their handles
// are shown and not linked rather than pointing at a guess.
check('kilter handles do not link anywhere', linkUrl('kilter', 'briannata') === null);
check('tension handles do not link anywhere', linkUrl('tension', 'briannata') === null);
check('a blank handle has no link', linkUrl('instagram', '') === null);

// ─── venues ────────────────────────────────────────────────────────────────
check('venue names lose their padding', normaliseVenueName('  TRC Durham  ') === 'TRC Durham');
check('runs of spaces collapse', normaliseVenueName('TRC   Durham') === 'TRC Durham');
check('case does not make a second venue', sameVenueName('trc durham', 'TRC Durham'));
check('spacing does not make a second venue', sameVenueName('TRC  Durham ', 'TRC Durham'));
check('different walls stay different', !sameVenueName('TRC Durham', 'TRC Raleigh'));
const venue = { id: 'v1', kind: 'gym' as const, name: 'TRC Durham', address: 'Durham, NC', lat: null, lng: null };
check('search matches part of a name', matchesVenue(venue, 'durh'));
check('search ignores case', matchesVenue(venue, 'TRC'));
check('search also looks at the address', matchesVenue(venue, 'NC'));
check('an empty search matches everything', matchesVenue(venue, '  '));
check('search excludes what does not match', !matchesVenue(venue, 'raleigh'));

// ─── distance ──────────────────────────────────────────────────────────────
const SEA = { lat: 47.6062, lng: -122.3321 };   // Seattle
const PDX = { lat: 45.5152, lng: -122.6784 };   // Portland, ~233 km south
check('the same point is zero away', haversineKm(SEA, SEA) === 0);
// Seattle to Portland is about 233 km as the crow flies.
check('a known distance comes out right', Math.abs(haversineKm(SEA, PDX) - 233) < 3, haversineKm(SEA, PDX).toFixed(1));
check('distance is the same both ways', haversineKm(SEA, PDX) === haversineKm(PDX, SEA));
// A tenth of a degree of latitude is about 11.1 km anywhere on Earth.
check('a small step measures sensibly',
  Math.abs(haversineKm(SEA, { lat: SEA.lat + 0.1, lng: SEA.lng }) - 11.1) < 0.2);

check('a stride away reads in feet', formatDistance(0.05).endsWith(' ft'), formatDistance(0.05));
check('close by never rounds to nothing', formatDistance(0.001) === '50 ft', formatDistance(0.001));
check('a short trip reads in tenths', formatDistance(1.61) === '1.0 mi', formatDistance(1.61));
check('a long trip drops the decimal', formatDistance(80) === '50 mi', formatDistance(80));

const gym = (id: string, name: string, lat: number | null, lng: number | null) =>
  ({ id, kind: 'gym' as const, name, address: null, lat, lng });
const walls = [
  gym('a', 'Far Wall', 47.7, -122.33),
  gym('b', 'Next Door', 47.607, -122.3325),
  gym('c', 'Nameless Spot', null, null),
];
check('a venue with no coordinates is not ranked', located(walls).length === 2);
const ranked = byDistance(located(walls), SEA);
check('nearest comes first', ranked[0].name === 'Next Door', ranked[0].name);
check('ranking keeps everything it was given', ranked.length === 2);

// The threshold is deliberately loose: a first fix indoors drifts, and
// asking the wrong question costs a tap while asking none costs the feature.
check('the gym you are standing in is offered', atVenue(located(walls), SEA)?.name === 'Next Door');
check('a gym across town is not', atVenue(located([walls[0], walls[2]]), SEA) === null);
check('nothing placed means nothing to offer', atVenue(located([walls[2]]), SEA) === null);
check('the threshold stays within a mile or so', SAME_PLACE_KM < 1.61);

// ─── Local media ───────────────────────────────────────────────────────────
// v1 stored absolute paths and lost 236 files when iOS changed the app's
// container UUID. These checks exist so that the name written to the
// database can never again be something that a path could hide inside.
console.log('\n— local media —');

check('a plain filename is fine', isBareName('a3f9b1.jpg'));
check('an absolute iOS path is not',
  !isBareName('/var/mobile/Containers/Data/Application/AB/Documents/a.jpg'));
check('a file:// URI is not', !isBareName('file:///x/a.jpg'));
check('a photo library reference is not', !isBareName('ph://AB12-CD34'));
check('a relative path with a folder is not', !isBareName('media/a3f9.jpg'));
check('a windows path is not', !isBareName('C:\\x\\a.jpg'));
check('climbing out of the folder is not', !isBareName('../a3f9.jpg'));
check('a dotfile is not', !isBareName('.a3f9.jpg'));
check('a bare dot is not', !isBareName('.'));
check('a name with no extension is not', !isBareName('a3f9'));
check('an empty name is not', !isBareName(''));
check('a name with a space is not', !isBareName('my photo.jpg'));

// The extension follows the picker when we can show it, and otherwise
// falls back — a name the database would reject must never be built.
check('a jpeg keeps its extension', extensionFor('image', 'IMG_0042.JPEG') === 'jpeg');
check('case is not preserved', extensionFor('image', 'a.PNG') === 'png');
check('a query string is ignored', extensionFor('image', 'a.heic?w=1') === 'heic');
check('an unknown image type falls back', extensionFor('image', 'a.tiff') === 'jpg');
check('no extension falls back', extensionFor('image', 'IMG_0042') === 'jpg');
check('a video keeps mov', extensionFor('video', 'clip.mov') === 'mov');
check('a video given an image type falls back', extensionFor('video', 'clip.png') === 'mp4');

// Whatever the picker hands over, the generated name has to pass the same
// test the database applies.
for (const source of ['/var/x/IMG 1.JPEG', 'ph://AB', '../../etc/passwd', '', 'a.tiff?x=1']) {
  const made = newMediaName('image', source, () => 0.5);
  check(`a name built from ${JSON.stringify(source)} is storable`, isBareName(made), made);
}
check('two names differ', newMediaName('image', 'a.jpg') !== newMediaName('image', 'a.jpg'));
check('a video name is an mp4 by default', newMediaName('video', 'x').endsWith('.mp4'));

const shot = (id: string, name: string | null, position: number): MediaRow => ({
  id, climb_id: 'c1', local_name: name, url: null, kind: 'image', is_send: false, position,
});
const shots = [shot('b', 'two.jpg', 1), shot('a', 'one.jpg', 0), shot('c', 'gone.jpg', 2)];
const here = new Set(['one.jpg', 'two.jpg']);

check('media comes back in order', presentMedia(shots, here).map(r => r.local_name).join() === 'one.jpg,two.jpg');
// The case that matters: a second phone syncs the rows and not the bytes.
check('a row with no file on this device is skipped', presentMedia(shots, here).length === 2);
check('no files means nothing to show', presentMedia(shots, new Set()).length === 0);
check('a remote row is not mistaken for a local one',
  presentMedia([{ ...shot('d', null, 0), url: 'https://x/y.jpg' }], here).length === 0);
check('ties fall back to id', presentMedia([shot('z', 'one.jpg', 0), shot('a', 'two.jpg', 0)], here)[0].id === 'a');
check('the next slot goes on the end', nextPosition(shots) === 3);
check('the first slot is zero', nextPosition([]) === 0);

// ─── Settings ──────────────────────────────────────────────────────────────
// A stored row can be older than the code, or hand-edited in the console.
// Anything that reaches buildTheme has to be known-good, because a bad
// palette does not fail — it quietly paints the whole app wrong.
console.log('\n— settings —');

check('a real palette survives', cleanPalette(['faf3dd', '4a7c59'])?.length === 2);
check('case is normalised', cleanPalette(['FAF3DD', '4A7C59'])?.[0] === 'faf3dd');
check('one stop is not a palette', cleanPalette(['faf3dd']) === null);
check('eleven stops is not a palette', cleanPalette(new Array(11).fill('faf3dd')) === null);
check('a short hex is rejected', cleanPalette(['fff', '4a7c59']) === null);
check('a hash prefix is rejected', cleanPalette(['#faf3dd', '4a7c59']) === null);
check('a non-hex word is rejected', cleanPalette(['tomato', '4a7c59']) === null);
check('a string is not an array', cleanPalette('faf3dd-4a7c59') === null);
check('null is not a palette', cleanPalette(null) === null);

check('a known scheme is kept', cleanScheme('dark') === 'dark');
check('an unknown scheme falls back to system', cleanScheme('sepia') === 'system');
check('a missing scheme falls back to system', cleanScheme(undefined) === 'system');

check('no row means defaults', isDefaultPalette(settingsFrom(null).palette));
check('a broken palette falls back rather than painting wrong',
  isDefaultPalette(settingsFrom({ palette: ['nope'], color_scheme: 'dark' }).palette));
check('a broken palette does not take the scheme down with it',
  settingsFrom({ palette: ['nope'], color_scheme: 'dark' }).colorScheme === 'dark');
check('a good row is used', settingsFrom({ palette: ['000000', 'ffffff'], color_scheme: 'light' }).palette.length === 2);

check('the same palette compares equal', samePalette(['faf3dd', '4a7c59'], ['FAF3DD', '4A7C59']));
check('order matters', !samePalette(['faf3dd', '4a7c59'], ['4a7c59', 'faf3dd']));
check('a different length is different', !samePalette(['faf3dd'], ['faf3dd', '4a7c59']));

// Every preset on the settings screen has to parse, and has to produce a
// readable app in both schemes. A preset that fails this ships a palette
// the climber cannot read with.
const PRESETS = [
  DEFAULT_PALETTE,
  ['f8f9fa', 'dee2e6', 'adb5bd', '495057', '212529'],
  ['edf2f4', '8d99ae', '2b2d42', 'ef233c', 'd90429'],
  ['fec89a', 'f9dcc4', 'd4a373', 'a5714a', '6b4423'],
  ['caf0f8', '90e0ef', '00b4d8', '0077b6', '03045e'],
];
for (const stops of PRESETS) {
  const name = stops[0];
  check(`preset ${name} is a valid palette`, cleanPalette(stops) !== null);
  for (const scheme of ['light', 'dark'] as const) {
    const th = buildTheme(stops, scheme);
    check(`preset ${name} keeps text readable in ${scheme}`,
      contrast(th.text, th.bg) >= 7, contrast(th.text, th.bg).toFixed(1));
    check(`preset ${name} keeps the accent readable in ${scheme}`,
      contrast(th.accent, th.bg) >= 4.5, contrast(th.accent, th.bg).toFixed(1));
    check(`preset ${name} keeps labels on the accent readable in ${scheme}`,
      contrast(th.onAccent, th.accent) >= 4.5, contrast(th.onAccent, th.accent).toFixed(1));
  }
}

// ─── The public profile ────────────────────────────────────────────────────
// audienceOf has to agree with profile_section_is_public in
// db/006_public_profile.sql. If they drift, the settings screen tells the
// climber one thing and the database does another — and the database wins,
// so the screen is the one that lies.
console.log('\n— public profile —');

check('unset is public, matching the SQL default', audienceOf({}, 'bio') === 'public');
check('no settings at all is public', audienceOf(null, 'bio') === 'public');
check('a non-object is public', audienceOf('private', 'bio') === 'public');
check('private is read as private', audienceOf({ bio: 'private' }, 'bio') === 'private');
check('friends is read as friends', audienceOf({ bio: 'friends' }, 'bio') === 'friends');
// Anything unrecognised must not be read as a stricter-than-public value by
// one side and public by the other; both sides treat it as public.
check('an unknown value falls back to public', audienceOf({ bio: 'nobody' }, 'bio') === 'public');
check('sections do not bleed into each other', audienceOf({ bio: 'private' }, 'links') === 'public');

const set = withAudience({ bio: 'private' }, 'links', 'friends');
check('setting one section keeps the others', set.bio === 'private');
check('setting one section applies it', set.links === 'friends');
check('every section is written out, so none is left implicit',
  SECTIONS.every(s2 => s2.key in set), Object.keys(set).join(','));

check('a profile link is built from the handle',
  profileUrl('https://crux.example', 'brianna') === 'https://crux.example/u/brianna');
check('a trailing slash does not double up',
  profileUrl('https://crux.example/', 'brianna') === 'https://crux.example/u/brianna');

const bare = (over: Partial<PublicProfile> = {}): PublicProfile => ({
  user_id: 'u', username: 'someone', display_name: null, avatar_url: null,
  bio: null, pronouns: null, height_cm: null, wingspan_cm: null,
  instagram: null, kilter: null, tension: null, shows_stats: true,
  created_at: '2026-01-01', ...over,
});
check('a profile with only a handle is bare', isBare(bare()));
check('a bio is enough not to be bare', !isBare(bare({ bio: 'hi' })));
check('a height is enough not to be bare', !isBare(bare({ height_cm: 165 })));
check('a link is enough not to be bare', !isBare(bare({ instagram: 'x' })));
// Hidden and absent are deliberately indistinguishable: a hidden section
// that announces itself tells a stranger there is something to look for.
check('a hidden section looks exactly like an empty one',
  isBare(bare({ bio: null })) === isBare(bare()));

// ─── Climb visibility ──────────────────────────────────────────────────────
// The profile's "Climbing" section gates a block that can only ever hold
// public climbs, so these two settings have to agree about the same three
// words.
console.log('\n— climb visibility —');

check('the words match the profile audiences',
  AUDIENCES.every(a => cleanVisibility(a) === a), AUDIENCES.join(','));
check('an unknown value is read as friends, not public', cleanVisibility('everyone') === 'friends');
check('a missing value is read as friends', cleanVisibility(undefined) === 'friends');
check('null is read as friends', cleanVisibility(null) === 'friends');
// Friends behaves as private today, so the unsafe direction is only ever
// 'public' — nothing may land there by accident.
check('nothing unknown ever becomes public', cleanVisibility('public!') !== 'public');

check('cycling goes private to friends', nextVisibility('private') === 'friends');
check('cycling goes friends to public', nextVisibility('friends') === 'public');
check('cycling wraps public back to private', nextVisibility('public') === 'private');
let seen = new Set<Visibility>();
let at: Visibility = 'friends';
for (let i = 0; i < 3; i++) { seen.add(at); at = nextVisibility(at); }
check('three taps reach all three states', seen.size === 3);
check('three taps return to where they started', at === 'friends');
check('every state has an icon', AUDIENCES.every(a => !!VISIBILITY_ICON[a]));

// A tallied climb and a fully logged one must answer "who sees this" the
// same way, or the pyramid quietly publishes what the log form would not.
const tally = { counts: { 'boulder|V4|': 3 }, mode: 'boulder', startedAt: null, venueId: null, venueName: null };
const made = tallyRows(tally as never, 'user-1', null, 'public');
check('a tallied climb carries the visibility it was given', made[0]?.visibility === 'public', String(made[0]?.visibility));
const fallback = tallyRows(tally as never, 'user-1', null);
check('a tallied climb defaults to the database default, not public',
  fallback[0]?.visibility === 'friends', String(fallback[0]?.visibility));

// ─── Avatars ───────────────────────────────────────────────────────────────
// isAvatarUri has to agree with the avatar_shape constraint in
// db/008_avatar.sql. If this one is looser, a write the app thinks is fine
// is rejected by the database after the climber has already waited for it.
console.log('\n— avatars —');

const jpeg = dataUri('/9j/4AAQSkZJRgABAQAAAQ==');
check('a jpeg data uri is accepted', isAvatarUri(jpeg), jpeg.slice(0, 32));
check('png is accepted', isAvatarUri(dataUri('iVBORw0KGgo=', 'image/png')));
check('webp is accepted', isAvatarUri(dataUri('UklGRgA=', 'image/webp')));
check('gif is not', !isAvatarUri(dataUri('R0lGODlh', 'image/gif')));
check('svg is not', !isAvatarUri(dataUri('PHN2Zz4=', 'image/svg+xml')));
check('a bare base64 string is not a uri', !isAvatarUri('/9j/4AAQSkZJRg=='));
check('an http url is not a data uri', !isAvatarUri('https://example.com/a.jpg'));
check('an empty payload is rejected', !isAvatarUri('data:image/jpeg;base64,'));
check('whitespace in the payload is rejected', !isAvatarUri('data:image/jpeg;base64,AA AA'));
check('null is not a uri', !isAvatarUri(null));

// The column takes either shape, because an avatar may one day be a URL
// into a bucket without the column type changing.
check('a data uri is displayable', isDisplayableAvatar(jpeg));
check('an https url is displayable', isDisplayableAvatar('https://example.com/a.jpg'));
check('plain http is not', !isDisplayableAvatar('http://example.com/a.jpg'));
check('a file path is not', !isDisplayableAvatar('file:///a.jpg'));
check('nothing is not displayable', !isDisplayableAvatar(null));

check('four base64 characters are three bytes', imageBytes('data:image/jpeg;base64,AAAA') === 3);
check('one pad byte is counted', imageBytes('data:image/jpeg;base64,AAA=') === 2);
check('two pad bytes are counted', imageBytes('data:image/jpeg;base64,AA==') === 1);
check('kilobytes read as kilobytes', formatBytes(2_500) === '3 KB', formatBytes(2_500));
check('megabytes read as megabytes', formatBytes(2_500_000) === '2.5 MB', formatBytes(2_500_000));

check('a good avatar has no problem', avatarProblem(jpeg) === null);
check('a bad format is named as a format problem',
  (avatarProblem(dataUri('AAAA', 'image/gif')) ?? '').includes('format'));
const huge = dataUri('A'.repeat(MAX_AVATAR_CHARS));
// The message has to carry the size — "too big" with no number leaves
// someone guessing how much smaller is small enough.
check('an oversized avatar is refused', avatarProblem(huge) !== null);
check('and the refusal says how big it was', /\d/.test(avatarProblem(huge) ?? ''), avatarProblem(huge) ?? '');

check('the initial comes from the name', initialFor('Brianna', 'bri') === 'B');
check('a blank name falls back to the handle', initialFor('   ', 'bri') === 'B');
check('a missing name falls back to the handle', initialFor(null, 'zed') === 'Z');

// ─── Wrapped ───────────────────────────────────────────────────────────────
console.log('\n— wrapped —');

check('a month key parses as a month', parsePeriod('2026-07')?.kind === 'month');
check('a year key parses as a year', parsePeriod('2026')?.kind === 'year');
check('month 13 is not a period', parsePeriod('2026-13') === null);
check('month 00 is not a period', parsePeriod('2026-00') === null);
check('a full date is not a period', parsePeriod('2026-07-04') === null);
check('nonsense is not a period', parsePeriod('july') === null);
check('nothing is not a period', parsePeriod(null) === null);
check('a month reads as a name and year', periodLabel({ kind: 'month', key: '2026-07' }) === 'July 2026');
check('a year reads as itself', periodLabel({ kind: 'year', key: '2026' }) === '2026');
check('a month shortens to three letters', periodShort({ kind: 'month', key: '2026-07' }) === 'JUL');
check('a day inside the month is in it', inPeriod('2026-07-04', { kind: 'month', key: '2026-07' }));
check('a day in the next month is not', !inPeriod('2026-08-01', { kind: 'month', key: '2026-07' }));
check('a day inside the year is in it', inPeriod('2026-12-31', { kind: 'year', key: '2026' }));

const wc = (
  day: string, base: string, opts: Partial<WrappedClimb> = {},
): WrappedClimb => ({
  id: day + base + (opts.setter ?? '') + (opts.venue_id ?? '') + String(opts.count ?? 1),
  discipline: 'boulder', grade_base: base, grade_mod: null, sent: true, count: 1,
  detailed: false, route_name: null, attempts: null, climbed_on: day, starred: false,
  ...opts,
});

const gymNames = new Map([['g1', 'Seattle Bouldering Project'], ['g2', 'Vertical World']]);
const log: WrappedClimb[] = [
  wc('2026-07-04', 'V4', { venue_id: 'g1', setter: 'Ana', count: 3 }),
  wc('2026-07-04', 'V6', { venue_id: 'g1', setter: 'Ana' }),
  wc('2026-07-11', 'V5', { venue_id: 'g1', setter: 'Bo', attempts: 4, sent: false }),
  wc('2026-07-20', 'V2', { venue_id: 'g2', setter: 'Bo', count: 2 }),
  wc('2026-08-02', 'V7', { venue_id: 'g1', setter: 'Ana' }),
  wc('2025-11-09', 'V3', { venue_id: 'g2' }),
];

const july = wrappedFor(log, '2026-07', gymNames)!;
check('a month is found by its key', july?.label === 'July 2026');
// A row is not a climb: the V4 row carries count 3.
check('sends sum the count, not the rows', july.sends === 6, String(july.sends));
// 3 + 1 + max(4 attempts, 1) + 2 = 10
check('an explicit attempt count beats the row count', july.tries === 10, String(july.tries));
check('misses are tries less sends', july.misses === 4, String(july.misses));
check('the send rate is a whole percent', july.rate === 60, String(july.rate));
check('a session is a distinct day', july.sessions === 3, String(july.sessions));
check('the hardest send is the hardest sent', july.hardBoulder === 'V6', july.hardBoulder ?? '—');
// The V5 was never sent. A pyramid that counts it is flattering nonsense.
check('an unsent harder climb is not your hardest', july.hardBoulder !== 'V5');

check('a visit is one day at one gym', july.topGym?.visits === 2, String(july.topGym?.visits));
check('the busiest gym leads', july.topGym?.name === 'Seattle Bouldering Project');
check('the quietest gym is named too', july.leastGym?.name === 'Vertical World');
check('visits total across gyms', july.visits === 3, String(july.visits));
check('the most-sent setter leads', july.setMost[0]?.name === 'Ana', july.setMost[0]?.name ?? '—');
// Bo's only July send is the pair of V2s; the V5 was an attempt.
check('only sends count towards a setter', july.setLeast[0]?.sends === 2, String(july.setLeast[0]?.sends));

const aug = wrappedFor(log, '2026-08', gymNames)!;
check('a new high point says so', aug.progressLine.includes('new high point'), aug.progressLine);
// July beat the V3 from 2025, so it is a new high point too. The case
// worth pinning is the other one: a month that does not clear the bar.
const flat = [wc('2026-01-05', 'V5'), wc('2026-02-05', 'V4')];
check('a month that does not clear the bar says so plainly',
  wrappedFor(flat, '2026-02')!.progressLine.includes('base month'),
  wrappedFor(flat, '2026-02')!.progressLine);
check('and the month that set it does not call itself that',
  !wrappedFor(flat, '2026-02')!.progressLine.includes('new high point'));

const year = wrappedFor(log, '2026', gymNames)!;
check('a year gathers its months', year.sends === 7, String(year.sends));
check('a year draws twelve bars', year.months?.length === 12, String(year.months?.length));
check('the biggest month wins', year.bestMonth?.short === 'JUL', year.bestMonth?.short ?? '—');
// The year must not be beaten by its own months, or no ceiling reads as new.
check('a year is measured against the years before it',
  year.progressLine.includes('new high point'), year.progressLine);

// The setter card names most and least sent. With one setter there is no
// least, and the copy must not imply one.
const oneSetter = wrappedFor([wc('2026-03-01', 'V3', { setter: 'Ana' })], '2026-03')!;
check('one setter is named as the most sent', oneSetter.setterHeadline === 'Most sent setter', oneSetter.setterHeadline);
check('and no least-sent is promised', oneSetter.setLeast.length === 0);
check('the note says why', oneSetter.setterNote.includes('no least-sent'), oneSetter.setterNote);
check('two setters are named most and least sent',
  july.setterHeadline === 'Most sent, and least sent', july.setterHeadline);
check('and both ends are filled', july.setMost.length > 0 && july.setLeast.length > 0);

// Ties were being thrown away: taking the first and last of a sorted list
// names one person and silently drops whoever matched them.
const tieLog = [
  wc('2026-05-04', 'V3', { setter: 'Ana', count: 5 }),
  wc('2026-05-05', 'V3', { setter: 'Bo', count: 5 }),
  wc('2026-05-06', 'V3', { setter: 'Cass', count: 1 }),
];
const tied = wrappedFor(tieLog, '2026-05')!;
check('everyone level at the top is named', tied.setMost.length === 2, String(tied.setMost.length));
check('in a stable order', tied.setMost.map(x => x.name).join(',') === 'Ana,Bo', tied.setMost.map(x => x.name).join(','));
check('and the single bottom is still one', tied.setLeast.length === 1 && tied.setLeast[0].name === 'Cass');
check('tied setters share one count', tied.setMost[0].sends === 5 && tied.setMost[1].sends === 5);
check('a tie reads as a list', nameList(tied.setMost) === 'Ana and Bo', nameList(tied.setMost));
check('three read with commas and an and',
  nameList([{ name: 'Ana', sends: 1 }, { name: 'Bo', sends: 1 }, { name: 'Cass', sends: 1 }])
    === 'Ana, Bo and Cass');
check('the share text names every tied setter', shareText(tied).includes('Most sent setters: Ana and Bo (5)'),
  shareText(tied).split('\n').find(l => l.startsWith('Most sent')) ?? '—');
check('and the single least sent, with its count',
  shareText(tied).includes('Least sent setter: Cass (1)'));

// When every setter is level there is no bottom worth naming — the same
// people cannot be both the most and the least sent.
const allSquare = wrappedFor([
  wc('2026-06-01', 'V3', { setter: 'Ana', count: 4 }),
  wc('2026-06-02', 'V3', { setter: 'Bo', count: 4 }),
], '2026-06')!;
check('all level means one group', allSquare.setMost.length === 2 && allSquare.setLeast.length === 0);
check('and the copy says so', allSquare.setterHeadline === 'All square', allSquare.setterHeadline);
check('with the count they share', allSquare.setterNote.includes('all on 4'), allSquare.setterNote);
check('tiedEnds on nothing is empty', tiedEnds([]).most.length === 0 && tiedEnds([]).least.length === 0);
check('nameList on nothing is empty', nameList([]) === '');

// What the home screen offers when you open the app.
const jan = new Date(2027, 0, 9);
const feb = new Date(2026, 1, 9);
const mar = new Date(2026, 2, 9);
const dec = new Date(2026, 11, 9);

// Climbs in January, March and December 2026, so each rule has a month
// that can actually answer it.
const offerLog = [
  wc('2026-01-10', 'V3'), wc('2026-03-10', 'V3'), wc('2026-12-10', 'V4'),
];
check('the month just gone is offered', wrappedToOffer(offerLog, [], feb)?.key === '2026-01',
  wrappedToOffer(offerLog, [], feb)?.key ?? 'none');
// A wrapped for the month you are standing in is a half-told story, and
// offering it on the 3rd would spend the moment on three sessions.
check('the month you are in is never offered', wrappedToOffer(offerLog, [], dec)?.key !== '2026-12');
check('a month with no climbs is not offered', wrappedToOffer(offerLog, [], mar) === null,
  wrappedToOffer(offerLog, [], mar)?.key ?? 'none');
check('a dismissed month stays dismissed', wrappedToOffer(offerLog, ['2026-01'], feb) === null);
// Opening in June must not dig up March. An unopened wrapped waits in the
// archive rather than following you around.
check('only the month just gone, never a backlog',
  wrappedToOffer(offerLog, [], new Date(2026, 5, 9)) === null,
  wrappedToOffer(offerLog, [], new Date(2026, 5, 9))?.key ?? 'none');

// January: the year is the bigger story, and December is a tap away.
check('in January the year comes first', wrappedToOffer(offerLog, [], jan)?.key === '2026',
  wrappedToOffer(offerLog, [], jan)?.key ?? 'none');
check('and it is offered as a year', wrappedToOffer(offerLog, [], jan)?.kind === 'year');
check('once the year is seen, December gets its turn',
  wrappedToOffer(offerLog, ['2026'], jan)?.key === '2026-12',
  wrappedToOffer(offerLog, ['2026'], jan)?.key ?? 'none');
check('with both seen, nothing is offered', wrappedToOffer(offerLog, ['2026', '2026-12'], jan) === null);
check('an empty log offers nothing', wrappedToOffer([], [], feb) === null);
check('December rolls back to January', previousMonthKey(new Date(2027, 0, 5)) === '2026-12',
  previousMonthKey(new Date(2027, 0, 5)));
check('and March to February', previousMonthKey(new Date(2026, 2, 5)) === '2026-02');

const arch = archive(log, gymNames);
check('the archive lists a year per year', arch.length === 2, String(arch.length));
check('newest year first', arch[0].year.key === '2026', arch[0].year.key);
check('a year carries its months', arch[0].months.length === 2, String(arch[0].months.length));
check('newest month first', arch[0].months[0].key === '2026-08', arch[0].months[0].key);
check('an empty month is never listed',
  !arch.some(a => a.months.some(m => m.sends === 0 && m.tries === 0)));

check('a month shows no months card', !cardsFor(july).includes('months'));
check('a year does', cardsFor(year).includes('months'));
check('every run ends on the summary', cardsFor(july).at(-1) === 'summary');
check('a card is never shown twice', new Set(cardsFor(year)).size === cardsFor(year).length);
check('the share text names the period', shareText(july).startsWith('July 2026'));
check('and carries the home wall', shareText(july).includes('Seattle Bouldering Project'));

// A log with nothing in it must not throw or invent a period.
check('an empty log has no wrapped', allWrapped([]).length === 0);
check('an empty log has no archive', archive([]).length === 0);
check('a gym with no name is skipped', buildGyms([wc('2026-07-04', 'V1', { venue_id: 'ghost' })], gymNames).length === 0);
check('an unnamed setter is skipped', buildSetters([wc('2026-07-04', 'V1', { setter: '  ' })]).length === 0);
check('the grade chart stops at six bars',
  buildGrades(['V1','V2','V3','V4','V5','V6','V7','V8'].map(g => wc('2026-07-04', g))).grades.length === 6);
check('and keeps the hardest six',
  buildGrades(['V1','V2','V3','V4','V5','V6','V7','V8'].map(g => wc('2026-07-04', g)))
    .grades.at(-1)?.grade === 'V8');
check('ropes label the chart when there are no boulders',
  buildGrades([wc('2026-07-04', '5.11', { discipline: 'lead' })]).systemLabel === 'Route');

console.log(failures === 0 ? '\nALL PASS' : `\n${failures} FAILED`);
process.exit(failures === 0 ? 0 : 1);
