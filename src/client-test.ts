/**
 * Exercises the real auth and Data API clients against the live services.
 *
 *   npm run check:client
 *
 * Uses an in-memory store in place of AsyncStorage, so the same code the app
 * ships runs here. Creates throwaway users and deletes them afterwards.
 */
import { readFileSync, existsSync } from 'node:fs';
import pg from 'pg';
import { createAuth, AuthError, type Storage } from './auth.ts';
import { createApi, ApiError } from './api.ts';

if (existsSync('.env')) {
  for (const raw of readFileSync('.env', 'utf8').split(/\r?\n/)) {
    const l = raw.trim(); if (!l || l.startsWith('#')) continue;
    const i = l.indexOf('='); if (i === -1) continue;
    const k = l.slice(0, i).trim(); let v = l.slice(i + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    if (!(k in process.env)) process.env[k] = v;
  }
}

const MARKER = 'crux-clienttest-';
let fails = 0;
const check = (name: string, ok: boolean, detail = '') => {
  if (!ok) fails++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`);
};

const memory = (): Storage => {
  const m = new Map<string, string>();
  return {
    async getItem(k) { return m.get(k) ?? null; },
    async setItem(k, v) { m.set(k, v); },
    async removeItem(k) { m.delete(k); },
  };
};

// Count calls so token caching can be observed rather than assumed.
let tokenCalls = 0;
const countingFetch: typeof fetch = (input, init) => {
  if (String(input).endsWith('/token')) tokenCalls++;
  return fetch(input as any, init);
};

try {
  const auth = createAuth({
    baseUrl: process.env.EXPO_PUBLIC_NEON_AUTH_BASE_URL!,
    storage: memory(),
    fetch: countingFetch,
  });
  const api = createApi({
    baseUrl: process.env.EXPO_PUBLIC_NEON_DATA_API_URL!,
    getToken: () => auth.getToken(),
  });

  check('starts signed out', !(await auth.isSignedIn()));
  check('no token when signed out', (await auth.getToken()) === null);

  // An API call with no session must fail clearly, not hang or send a
  // header saying "Bearer null".
  let noSession: ApiError | null = null;
  try { await api.select('climbs'); } catch (e) { noSession = e as ApiError; }
  check('api refuses when signed out', noSession?.code === 'NO_SESSION', noSession?.message);

  const email = `${MARKER}${crypto.randomUUID().slice(0, 8)}@example.com`;
  const password = crypto.randomUUID() + 'Aa1!';
  const user = await auth.signUp(email, password, 'Client Test');
  check('sign up returns a user', !!user?.id);
  check('signed in after sign up', await auth.isSignedIn());

  tokenCalls = 0;
  const t1 = await auth.getToken();
  const t2 = await auth.getToken();
  check('token issued', !!t1);
  check('token is cached, not refetched', tokenCalls === 1, `${tokenCalls} call(s) to /token`);
  check('cached token is the same', t1 === t2);

  // Concurrent callers must share one request rather than stampede. Race a
  // cold client, where there is genuinely no cached token to hide the bug.
  const cold = createAuth({
    baseUrl: process.env.EXPO_PUBLIC_NEON_AUTH_BASE_URL!,
    storage: memory(),
    fetch: countingFetch,
  });
  await cold.signIn(email, password);
  tokenCalls = 0;
  const together = await Promise.all([cold.getToken(), cold.getToken(), cold.getToken()]);
  check('concurrent getToken shares one request', tokenCalls === 1, `${tokenCalls} call(s)`);
  check('concurrent calls agree', new Set(together).size === 1 && !!together[0]);

  // Regression: asking for a token while signed out must not poison the
  // client. The in-flight guard once kept a resolved null forever, so every
  // call after signing in returned null until the app restarted.
  const revived = createAuth({
    baseUrl: process.env.EXPO_PUBLIC_NEON_AUTH_BASE_URL!,
    storage: memory(),
  });
  check('cold token is null', (await revived.getToken()) === null);
  await revived.signIn(email, password);
  check('token works after a signed-out miss', !!(await revived.getToken()));

  const username = `ct_${user.id.slice(0, 8)}`.toLowerCase();
  const [profile] = await api.insert<{ user_id: string; username: string }>('profiles', {
    user_id: user.id, username,
  });
  check('insert profile', profile?.username === username);

  const [climb] = await api.insert<{ id: string; grade_base: string }>('climbs', {
    user_id: user.id, discipline: 'boulder', grade_base: 'V4', count: 3,
  });
  check('insert climb', climb?.grade_base === 'V4');

  const mine = await api.select<{ id: string }>('climbs', {
    select: 'id,grade_base', where: { user_id: `eq.${user.id}` },
  });
  check('select own climbs', mine.length === 1);

  const found = await api.selectOne<{ username: string }>('profiles', {
    where: { user_id: `eq.${user.id}` },
  });
  check('selectOne finds the profile', found?.username === username);

  const missing = await api.selectOne('profiles', { where: { username: 'eq.definitely_not_here' } });
  check('selectOne returns null when absent', missing === null);

  const changed = await api.update('climbs', { id: `eq.${climb.id}` }, { grade_base: 'V5' });
  check('update returns changed rows', changed.length === 1);

  // A unique username is a real constraint; the client must surface it.
  let dupe: ApiError | null = null;
  try {
    await api.insert('profiles', { user_id: user.id, username });
  } catch (e) { dupe = e as ApiError; }
  check('duplicate profile is rejected', !!dupe && dupe.status >= 400, `status ${dupe?.status}`);

  // The schema forbids detail on a tally row; the error must reach us.
  let bad: ApiError | null = null;
  try {
    await api.insert('climbs', {
      user_id: user.id, discipline: 'boulder', grade_base: 'V2',
      detailed: false, route_name: 'should not be allowed',
    });
  } catch (e) { bad = e as ApiError; }
  check('check constraint is surfaced', !!bad && bad.status >= 400, bad?.message?.slice(0, 60));

  await api.remove('climbs', { id: `eq.${climb.id}` });
  const after = await api.select('climbs', { where: { user_id: `eq.${user.id}` } });
  check('delete removes the row', after.length === 0);

  await auth.signOut();
  check('signed out', !(await auth.isSignedIn()));
  check('no token after sign out', (await auth.getToken()) === null);

  // The returning-user path.
  const back = await auth.signIn(email, password);
  check('sign in again', back.id === user.id);
  check('token after sign in', !!(await auth.getToken()));

  let wrong: AuthError | null = null;
  try { await auth.signIn(email, 'wrong-password-entirely'); } catch (e) { wrong = e as AuthError; }
  check('wrong password is rejected', !!wrong && wrong.status >= 400, `status ${wrong?.status}`);
} catch (err) {
  fails++;
  console.log(`FAIL  unexpected error — ${(err as Error).message}`);
} finally {
  const client = new pg.Client({
    connectionString: process.env.DATABASE_URL,
    ssl: { rejectUnauthorized: false },
  });
  await client.connect();
  const gone = await client.query(`delete from neon_auth."user" where email like $1`, [`${MARKER}%`]);
  await client.end();
  console.log(`\ncleanup: removed ${gone.rowCount} test user(s)`);
}

console.log(fails === 0 ? 'ALL PASS' : `${fails} FAILED`);
process.exit(fails === 0 ? 0 : 1);
