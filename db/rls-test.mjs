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

  const anon = await fetch(`${DATA}/climbs?select=id`);
  check('anonymous is refused', anon.status >= 400, `status ${anon.status}`);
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
