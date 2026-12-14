/**
 * Exercises the real auth and Data API clients against the live services.
 *
 *   npm run check:client
 *
 * Node has no cookie jar, and the shipped client now relies on the
 * platform's. So each client here is given a fetch wrapper that stores and
 * replays cookies, standing in for the browser or React Native. Without
 * that, these tests would pass against an implementation that cannot hold a
 * session in a browser at all - which is precisely the bug this file missed
 * the first time, by reading Set-Cookie directly, something Node allows and
 * browsers forbid.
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

const AUTH_URL = process.env.EXPO_PUBLIC_NEON_AUTH_BASE_URL!;
const DATA_URL = process.env.EXPO_PUBLIC_NEON_DATA_API_URL!;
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

let tokenCalls = 0;

/** A minimal cookie jar, standing in for the one a browser or RN provides. */
function jarFetch(): typeof fetch {
  const jar = new Map<string, string>();
  return async (input: any, init: any = {}) => {
    if (String(input).endsWith('/token')) tokenCalls++;
    const headers = { ...(init.headers ?? {}) };
    if (jar.size) {
      headers.cookie = [...jar.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
    }
    const res = await fetch(input, { ...init, headers });
    // getSetCookie preserves multiple Set-Cookie headers; get() joins them.
    const cookies: string[] = (res.headers as any).getSetCookie?.() ?? [];
    for (const c of cookies) {
      const [pair] = c.split(';');
      const eq = pair.indexOf('=');
      if (eq === -1) continue;
      const name = pair.slice(0, eq).trim();
      const value = pair.slice(eq + 1).trim();
      // An empty value is the server clearing the cookie, as on sign-out.
      if (value === '' || /expires=thu, 01 jan 1970/i.test(c)) jar.delete(name);
      else jar.set(name, value);
    }
    return res;
  };
}

const makeAuth = () => createAuth({ baseUrl: AUTH_URL, storage: memory(), fetch: jarFetch() });

try {
  const auth = makeAuth();
  const api = createApi({ baseUrl: DATA_URL, getToken: () => auth.getToken() });

  check('starts signed out', (await auth.currentUser()) === null);
  check('no token when signed out', (await auth.getToken()) === null);

  let noSession: ApiError | null = null;
  try { await api.select('climbs'); } catch (e) { noSession = e as ApiError; }
  check('api refuses when signed out', noSession?.code === 'NO_SESSION', noSession?.message);

  const email = `${MARKER}${crypto.randomUUID().slice(0, 8)}@example.com`;
  const password = crypto.randomUUID() + 'Aa1!';
  const user = await auth.signUp(email, password, 'Client Test');
  check('sign up returns a user', !!user?.id);

  // The session must survive on the cookie alone - no hand-held token.
  const whoami = await auth.currentUser();
  check('session holds via the cookie jar', whoami?.id === user.id);

  tokenCalls = 0;
  const t1 = await auth.getToken();
  const t2 = await auth.getToken();
  check('token issued', !!t1);
  check('token is cached, not refetched', tokenCalls === 1, `${tokenCalls} call(s) to /token`);
  check('cached token is the same', t1 === t2);

  // Concurrent callers must share one request rather than stampede.
  const cold = makeAuth();
  await cold.signIn(email, password);
  tokenCalls = 0;
  const together = await Promise.all([cold.getToken(), cold.getToken(), cold.getToken()]);
  check('concurrent getToken shares one request', tokenCalls === 1, `${tokenCalls} call(s)`);
  check('concurrent calls agree', new Set(together).size === 1 && !!together[0]);

  // Regression: asking for a token while signed out must not poison the
  // client. The in-flight guard once kept a resolved null forever.
  const revived = makeAuth();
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

  let dupe: ApiError | null = null;
  try { await api.insert('profiles', { user_id: user.id, username }); }
  catch (e) { dupe = e as ApiError; }
  check('duplicate profile is rejected', !!dupe && dupe.status >= 400, `status ${dupe?.status}`);

  let bad: ApiError | null = null;
  try {
    await api.insert('climbs', {
      user_id: user.id, discipline: 'boulder', grade_base: 'V2',
      detailed: false, route_name: 'should not be allowed',
    });
  } catch (e) { bad = e as ApiError; }
  check('check constraint is surfaced', !!bad && bad.status >= 400);

  await api.remove('climbs', { id: `eq.${climb.id}` });
  const after = await api.select('climbs', { where: { user_id: `eq.${user.id}` } });
  check('delete removes the row', after.length === 0);

  await auth.signOut();
  check('signed out', (await auth.currentUser()) === null);
  check('no token after sign out', (await auth.getToken()) === null);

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
