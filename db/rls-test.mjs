/**
 * End-to-end security test for the Data API.
 *
 * Creates two throwaway users through Neon Auth, exercises the policies with
 * real JWTs, then deletes both. Reading a policy and believing it is not the
 * same as watching user B fail to read user A's rows, which is the only
 * evidence that counts.
 *
 *   npm run check:rls
 *
 * Re-run this whenever a table or policy changes.
 */
import { readFileSync, existsSync } from 'node:fs';
import pg from 'pg';

if (existsSync('.env')) {
  for (const raw of readFileSync('.env', 'utf8').split(/\r?\n/)) {
    const l = raw.trim(); if (!l || l.startsWith('#')) continue;
    const i = l.indexOf('='); if (i === -1) continue;
    const k = l.slice(0, i).trim(); let v = l.slice(i + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    if (!(k in process.env)) process.env[k] = v;
  }
}

const AUTH = process.env.EXPO_PUBLIC_NEON_AUTH_BASE_URL;
const DATA = process.env.EXPO_PUBLIC_NEON_DATA_API_URL;
const DB = process.env.DATABASE_URL;
if (!AUTH || !DATA || !DB) {
  console.error('Needs EXPO_PUBLIC_NEON_AUTH_BASE_URL, EXPO_PUBLIC_NEON_DATA_API_URL and DATABASE_URL in .env');
  process.exit(1);
}

// Better Auth rejects requests with no Origin; allow_localhost covers this one.
const ORIGIN = 'http://localhost:8081';
const MARKER = 'crux-rlstest-';

let fails = 0;
const check = (name, ok, detail = '') => {
  if (!ok) fails++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`);
};

async function makeUser(tag) {
  const headers = { 'content-type': 'application/json', origin: ORIGIN };
  const up = await fetch(`${AUTH}/sign-up/email`, {
    method: 'POST', headers,
    body: JSON.stringify({
      email: `${MARKER}${tag}-${crypto.randomUUID().slice(0, 8)}@example.com`,
      password: crypto.randomUUID() + 'Aa1!',
      name: `RLS ${tag}`,
    }),
  });
  if (up.status !== 200) throw new Error(`sign-up failed: ${up.status}`);
  const cookie = (up.headers.get('set-cookie') || '').split(';')[0];
  const { user } = await up.json();
  const { token } = await (await fetch(`${AUTH}/token`, { headers: { ...headers, cookie } })).json();
  return { id: user.id, jwt: token, username: `rls_${tag}_${user.id.slice(0, 6)}`.toLowerCase() };
}

const api = (jwt) => async (method, path, body, prefer) => {
  const res = await fetch(`${DATA}${path}`, {
    method,
    headers: {
      authorization: `Bearer ${jwt}`,
      'content-type': 'application/json',
      ...(prefer ? { prefer } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  let json = null;
  try { json = await res.json(); } catch {}
  return { status: res.status, json };
};

try {
  const A = await makeUser('a');
  const B = await makeUser('b');
  check('two users created', !!A.jwt && !!B.jwt && A.id !== B.id);

  const a = api(A.jwt), b = api(B.jwt);

  const pa = await a('POST', '/profiles', { user_id: A.id, username: A.username }, 'return=representation');
  const pb = await b('POST', '/profiles', { user_id: B.id, username: B.username }, 'return=representation');
  check('A creates own profile', pa.status === 201, `status ${pa.status}`);
  check('B creates own profile', pb.status === 201, `status ${pb.status}`);

  const forged = await b('POST', '/profiles', { user_id: A.id, username: 'forged_by_b' }, 'return=representation');
  check('B cannot create a profile as A', forged.status >= 400, `status ${forged.status}`);

  const priv = await a('POST', '/climbs', { user_id: A.id, discipline: 'boulder', grade_base: 'V5', visibility: 'private' }, 'return=representation');
  const pub = await a('POST', '/climbs', { user_id: A.id, discipline: 'boulder', grade_base: 'V3', visibility: 'public' }, 'return=representation');
  check('A logs a private climb', priv.status === 201, `status ${priv.status}`);
  check('A logs a public climb', pub.status === 201, `status ${pub.status}`);

  const privId = priv.json?.[0]?.id;
  const pubId = pub.json?.[0]?.id;

  // Assert on ids, not grades or counts: other people's public climbs are
  // legitimately visible, so a count would make this test lie either way.
  const aSees = await a('GET', `/climbs?user_id=eq.${A.id}&select=id`);
  const bSees = await b('GET', '/climbs?select=id');
  const bIds = new Set((bSees.json || []).map(r => r.id));
  check('A sees both of their own climbs', (aSees.json || []).length === 2, `saw ${(aSees.json || []).length}`);
  check('B cannot see A private climb', !bIds.has(privId));
  check('B can see A public climb', bIds.has(pubId));

  const hijack = await b('PATCH', `/climbs?id=eq.${priv.json?.[0]?.id}`, { grade_base: 'V99' }, 'return=representation');
  check('B cannot modify A climb', (hijack.json || []).length === 0, `rows changed ${(hijack.json || []).length}`);

  await a('POST', '/user_settings', { user_id: A.id }, 'return=representation');
  const bSettings = await b('GET', '/user_settings?select=user_id');
  check('B cannot read A settings', (bSettings.json || []).every(r => r.user_id === B.id));

  // ─── Projects: visits, the totals trigger, and isolation ────────────────
  // Over REST rather than SQL on purpose. A table can exist in the database
  // and still be unreachable by the app if the Data API has not picked it up,
  // which is exactly how a migration goes unnoticed for weeks.
  const proj = await a('POST', '/climbs', {
    user_id: A.id, discipline: 'boulder', grade_base: 'V7',
    detailed: true, sent: false, route_name: 'Test Project', visibility: 'private',
  }, 'return=representation');
  const projId = proj.json?.[0]?.id;
  check('a project climb can be created', !!projId, `status ${proj.status}`);

  const v1 = await a('POST', '/climb_visits', {
    climb_id: projId, user_id: A.id, visited_on: '2026-12-01', attempts: 6, sent: false,
  }, 'return=representation');
  check('climb_visits is reachable over the Data API', v1.status < 300, `status ${v1.status}`);

  const afterOne = await a('GET', `/climbs?id=eq.${projId}&select=attempts,session_count,sent`);
  check('totals follow the first visit',
    afterOne.json?.[0]?.attempts === 6 && afterOne.json?.[0]?.session_count === 1 && afterOne.json?.[0]?.sent === false,
    JSON.stringify(afterOne.json?.[0]));

  await a('POST', '/climb_visits', {
    climb_id: projId, user_id: A.id, visited_on: '2026-12-13', attempts: 2, sent: true,
  }, 'return=representation');
  const afterTwo = await a('GET', `/climbs?id=eq.${projId}&select=attempts,session_count,sent`);
  check('a second visit sums attempts and marks the send',
    afterTwo.json?.[0]?.attempts === 8 && afterTwo.json?.[0]?.session_count === 2 && afterTwo.json?.[0]?.sent === true,
    JSON.stringify(afterTwo.json?.[0]));

  const steal = await b('POST', '/climb_visits', {
    climb_id: projId, user_id: B.id, visited_on: '2026-12-13', attempts: 1, sent: true,
  }, 'return=representation');
  // 401/403 specifically. A plain >=400 would let a 404 from a stale schema
  // cache masquerade as a permission denial, which is how a security test
  // ends up passing while testing nothing at all.
  check('B cannot add a visit to A project', steal.status === 401 || steal.status === 403, `status ${steal.status}`);

  const peek = await b('GET', `/climb_visits?climb_id=eq.${projId}&select=id`);
  // Must be a real 200 with an empty array. Reading .length off a 404's
  // error object yields undefined, which is not 0 - but an unparsed body
  // yields null, which IS length 0, so this assertion flipped between pass
  // and fail on the same broken state until it checked the status too.
  check('B cannot read A private project history',
    peek.status === 200 && Array.isArray(peek.json) && peek.json.length === 0,
    `status ${peek.status}`);

  const anon = await fetch(`${DATA}/climbs?select=id`);
  check('a request with no token at all is refused', anon.status >= 400, `status ${anon.status}`);

  // ─── The public profile boundary (006) ───────────────────────────────────
  // A guest holds a real JWT with role "anonymous" and no subject. It is the
  // only identity a stranger with a profile link ever has, so what it can
  // reach is the whole public surface of this app.
  const { token: guestJwt } = await (await fetch(`${AUTH}/token/anonymous`, {
    headers: { origin: ORIGIN },
  })).json();
  const guest = api(guestJwt);

  const gTable = await guest('GET', `/profiles?select=bio&username=eq.${A.username}`);
  check('a guest cannot read the profiles table',
    gTable.status >= 400 || (Array.isArray(gTable.json) && gTable.json.length === 0),
    `status ${gTable.status}`);

  const bTable = await b('GET', `/profiles?select=bio&username=eq.${A.username}`);
  check('one member cannot read another member\u2019s profile row',
    bTable.status === 200 && Array.isArray(bTable.json) && bTable.json.length === 0,
    `status ${bTable.status}`);

  const gView = await guest('GET', `/public_profiles?select=username,bio,shows_stats&username=eq.${A.username}`);
  check('a guest can read the public view',
    gView.status === 200 && Array.isArray(gView.json) && gView.json.length === 1,
    `status ${gView.status}`);

  const gWrite = await guest('POST', '/public_profiles', { username: 'guest_wrote' }, 'return=representation');
  check('a guest cannot write through the view', gWrite.status >= 400, `status ${gWrite.status}`);

  // Checked in the catalog, not by watching a write fail. Neon grants a new
  // relation to `authenticated` by default, and this view runs with the
  // owner's rights without consulting the policies on `profiles` — so a
  // writable version of it would be a way around row-level security. The
  // write above happens to fail because a view over a join is not
  // auto-updatable, which is Postgres declining rather than us refusing.
  const client0 = new pg.Client({ connectionString: DB, ssl: { rejectUnauthorized: false } });
  await client0.connect();

  const grants = await client0.query(
    `select grantee, privilege_type from information_schema.role_table_grants
       where table_schema = 'public' and table_name = 'public_profiles'
         and grantee in ('anonymous', 'authenticated')`,
  );
  check('the public view is read-only for both API roles',
    grants.rows.length > 0 && grants.rows.every(r => r.privilege_type === 'SELECT'),
    grants.rows.map(r => `${r.grantee}:${r.privilege_type}`).join(' '));

  const anonOnTable = await client0.query(
    `select privilege_type from information_schema.role_table_grants
       where table_schema = 'public' and table_name = 'profiles' and grantee = 'anonymous'`,
  );
  check('a guest has no grant on the profiles table at all',
    anonOnTable.rows.length === 0,
    anonOnTable.rows.map(r => r.privilege_type).join(' '));

  await client0.end();

  const gSettings = await guest('GET', '/user_settings?select=privacy&limit=1');
  check('a guest cannot read anyone\u2019s settings',
    gSettings.status >= 400 || (Array.isArray(gSettings.json) && gSettings.json.length === 0),
    `status ${gSettings.status}`);

  // Hiding a section has to remove the value, not just stop the app drawing
  // it: the whole point of the view is that the field never leaves Postgres.
  await a('POST', '/user_settings?on_conflict=user_id',
    { user_id: A.id, privacy: { bio: 'private' } },
    'return=representation,resolution=merge-duplicates');
  await a('PATCH', `/profiles?user_id=eq.${A.id}`, { bio: 'visible to nobody' }, 'return=representation');
  const hidden = await guest('GET', `/public_profiles?select=username,bio&username=eq.${A.username}`);
  check('a hidden bio is null in the response, not merely unrendered',
    hidden.json?.[0]?.bio === null, JSON.stringify(hidden.json?.[0]));
  check('the handle survives hiding everything else',
    hidden.json?.[0]?.username === A.username);

  const gClimbs = await guest('GET', `/climbs?select=id,grade_base,visibility&user_id=eq.${A.id}`);
  check('a guest sees no private climbs',
    gClimbs.status === 200 && Array.isArray(gClimbs.json)
      && gClimbs.json.every(r => r.visibility === 'public'),
    `status ${gClimbs.status} ${JSON.stringify(gClimbs.json)}`);
  // Said separately, because "every row is public" is also true of no rows
  // at all — which would pass while the feature was entirely broken.
  check('a guest does see the public one',
    Array.isArray(gClimbs.json) && gClimbs.json.some(r => r.grade_base === 'V3'),
    JSON.stringify(gClimbs.json));

  // Turning the Climbing section off hides the summary; the climbs keep
  // their own policy, which is why both halves are checked.
  await a('POST', '/user_settings?on_conflict=user_id',
    { user_id: A.id, privacy: { stats: 'private' } },
    'return=representation,resolution=merge-duplicates');
  const offView = await guest('GET', `/public_profiles?select=shows_stats&username=eq.${A.username}`);
  check('the climbing section can be switched off', offView.json?.[0]?.shows_stats === false,
    JSON.stringify(offView.json?.[0]));

  // ─── The count column (not the aggregate) ────────────────────────────────
  // A bare `count` in a select list is parsed by PostgREST as the aggregate
  // function and comes back as 1 for every row — silently, with a 200. That
  // made every tally row count as a single climb. Quoting names the column.
  // This asserts the behaviour rather than the spelling, so it still fails
  // if a future PostgREST changes its mind.
  const tally = await a('POST', '/climbs',
    { user_id: A.id, discipline: 'boulder', grade_base: 'V2', detailed: false, sent: true, count: 5 },
    'return=representation');
  check('a tally row of five saves as five', tally.json?.[0]?.count === 5, `count ${tally.json?.[0]?.count}`);

  const bare = await a('GET', `/climbs?select=id,count&user_id=eq.${A.id}&limit=1`);
  check('a bare count in a select is the aggregate, not the column',
    bare.json?.[0]?.count === 1, `got ${bare.json?.[0]?.count}`);

  const quoted = await a('GET', `/climbs?select=id,"count"&user_id=eq.${A.id}&order=count.desc&limit=1`);
  check('a quoted count is the column', quoted.json?.[0]?.count === 5, `got ${quoted.json?.[0]?.count}`);

  // ─── Avatars (008) ───────────────────────────────────────────────────────
  // The shape and size constraints have to refuse over REST, not only in
  // psql, and the 'photo' section has to hide the column like any other.
  const okAvatar = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQ==';
  const setAvatar = await a('PATCH', `/profiles?user_id=eq.${A.id}`,
    { avatar_url: okAvatar }, 'return=representation');
  check('an avatar can be saved', setAvatar.status === 200 && setAvatar.json?.[0]?.avatar_url === okAvatar,
    `status ${setAvatar.status}`);

  for (const [label, value] of [
    ['an svg', 'data:image/svg+xml;base64,PHN2Zz4='],
    ['a gif', 'data:image/gif;base64,R0lGODlh'],
    ['a plain http url', 'http://example.com/a.jpg'],
    ['a file path', 'file:///tmp/a.jpg'],
    ['a bare string', 'not-an-image'],
  ]) {
    const bad = await a('PATCH', `/profiles?user_id=eq.${A.id}`, { avatar_url: value }, 'return=representation');
    check(`${label} is refused as an avatar`, bad.status === 400, `status ${bad.status}`);
  }
  const tooBig = await a('PATCH', `/profiles?user_id=eq.${A.id}`,
    { avatar_url: 'data:image/jpeg;base64,' + 'A'.repeat(300001) }, 'return=representation');
  check('an oversized avatar is refused', tooBig.status === 400, `status ${tooBig.status}`);

  const shownPhoto = await guest('GET', `/public_profiles?select=avatar_url&username=eq.${A.username}`);
  check('a guest sees the avatar by default', shownPhoto.json?.[0]?.avatar_url === okAvatar);

  await a('POST', '/user_settings?on_conflict=user_id',
    { user_id: A.id, privacy: { photo: 'private' } },
    'return=representation,resolution=merge-duplicates');
  const hiddenPhoto = await guest('GET', `/public_profiles?select=avatar_url&username=eq.${A.username}`);
  check('hiding the photo nulls it in the response', hiddenPhoto.json?.[0]?.avatar_url === null,
    JSON.stringify(hiddenPhoto.json?.[0])?.slice(0, 60));

  const defaults = await a('GET', `/user_settings?select=default_visibility&user_id=eq.${A.id}`);
  check('a new account keeps new climbs off the public page by default',
    defaults.json?.[0]?.default_visibility === 'friends',
    JSON.stringify(defaults.json?.[0]));
} finally {
  // Always tidy up, even on failure: deleting the auth user cascades through
  // profiles, climbs, media and settings.
  const client = new pg.Client({ connectionString: DB, ssl: { rejectUnauthorized: false } });
  await client.connect();
  const gone = await client.query(`delete from neon_auth."user" where email like $1`, [`${MARKER}%`]);
  await client.end();
  console.log(`\ncleanup: removed ${gone.rowCount} test user(s)`);
}

console.log(fails === 0 ? 'ALL PASS' : `${fails} FAILED`);
process.exit(fails === 0 ? 0 : 1);
