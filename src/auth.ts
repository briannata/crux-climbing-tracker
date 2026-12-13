/**
 * Neon Auth (Managed Better Auth) client.
 *
 * Deliberately hand-rolled over fetch rather than pulling in better-auth's
 * browser client: that client assumes a same-origin server and a browser
 * cookie jar, and we are a mobile app talking to Neon's hosted auth directly.
 *
 * Two things this has to get right, both learned by probing the live server:
 *
 *  1. Better Auth rejects any request without an Origin header
 *     (MISSING_ORIGIN). The project has allow_localhost on, so we send a
 *     localhost origin. If `trusted_origins` is ever locked down, this is the
 *     value that has to be on the list.
 *
 *  2. The Data API will not accept the session token. It needs a JWT with a
 *     `sub` claim, minted at /token, and that endpoint authenticates with the
 *     session cookie. So we hold the cookie and exchange it for a short-lived
 *     JWT, rather than storing a JWT and hoping it lasts.
 */

export type Storage = {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
};

export type AuthUser = { id: string; email: string; name?: string | null };

export type AuthConfig = {
  baseUrl: string;
  storage: Storage;
  origin?: string;
  fetch?: typeof fetch;
};

const COOKIE_KEY = 'crux.auth.cookie';

/** Refresh a little early: a token that expires mid-flight reads as a bug. */
const EXPIRY_SKEW_MS = 60_000;

export class AuthError extends Error {
  code: string;
  status: number;
  constructor(message: string, code: string, status: number) {
    super(message);
    this.name = 'AuthError';
    this.code = code;
    this.status = status;
  }
}

/** Decode a JWT payload without verifying. Only used to read `exp` for
 *  caching; the server verifies properly, so this never gates access. */
function readExpiry(jwt: string): number | null {
  try {
    const part = jwt.split('.')[1];
    if (!part) return null;
    const pad = part.length % 4 === 0 ? '' : '='.repeat(4 - (part.length % 4));
    const json = atob(part.replace(/-/g, '+').replace(/_/g, '/') + pad);
    const exp = JSON.parse(json)?.exp;
    return typeof exp === 'number' ? exp * 1000 : null;
  } catch {
    return null;
  }
}

export function createAuth(config: AuthConfig) {
  const doFetch = config.fetch ?? fetch;
  const origin = config.origin ?? 'http://localhost:8081';
  const base = config.baseUrl.replace(/\/$/, '');

  let cookie: string | null = null;
  let loaded = false;
  let jwt: string | null = null;
  let jwtExpiry = 0;
  let inFlight: Promise<string | null> | null = null;

  async function cookieValue(): Promise<string | null> {
    if (!loaded) {
      cookie = await config.storage.getItem(COOKIE_KEY);
      loaded = true;
    }
    return cookie;
  }

  async function setCookie(value: string | null) {
    cookie = value;
    loaded = true;
    jwt = null;
    jwtExpiry = 0;
    if (value) await config.storage.setItem(COOKIE_KEY, value);
    else await config.storage.removeItem(COOKIE_KEY);
  }

  async function call(path: string, init: RequestInit = {}, withCookie = false) {
    // Only declare JSON when there is actually a body: Better Auth rejects
    // an empty body sent with a JSON content-type, which is how sign-out,
    // a POST with nothing to send, is shaped.
    const headers: Record<string, string> = {
      origin,
      ...(init.body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(init.headers as Record<string, string> | undefined),
    };
    if (withCookie) {
      const c = await cookieValue();
      if (c) headers.cookie = c;
    }
    const res = await doFetch(`${base}${path}`, { ...init, headers });
    let body: any = null;
    try { body = await res.json(); } catch {}
    if (!res.ok) {
      throw new AuthError(
        body?.message ?? `request failed (${res.status})`,
        body?.code ?? 'UNKNOWN',
        res.status,
      );
    }
    return { res, body };
  }

  async function capture(res: Response) {
    const raw = res.headers.get('set-cookie');
    if (raw) await setCookie(raw.split(';')[0]);
  }

  return {
    async signUp(email: string, password: string, name: string): Promise<AuthUser> {
      const { res, body } = await call('/sign-up/email', {
        method: 'POST',
        body: JSON.stringify({ email, password, name }),
      });
      await capture(res);
      return body.user;
    },

    async signIn(email: string, password: string): Promise<AuthUser> {
      const { res, body } = await call('/sign-in/email', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      await capture(res);
      return body.user;
    },

    async signOut(): Promise<void> {
      try {
        await call('/sign-out', { method: 'POST' }, true);
      } finally {
        // Drop the local session even if the server call fails, so a user
        // who taps sign out on a bad connection is not left signed in.
        await setCookie(null);
      }
    },

    async currentUser(): Promise<AuthUser | null> {
      if (!(await cookieValue())) return null;
      try {
        const { body } = await call('/get-session', {}, true);
        return body?.user ?? null;
      } catch (err) {
        if (err instanceof AuthError && err.status === 401) {
          await setCookie(null);
        }
        return null;
      }
    },

    /** A JWT for the Data API, cached until just before it expires.
     *  Concurrent callers share one request rather than racing. */
    async getToken(): Promise<string | null> {
      if (jwt && Date.now() < jwtExpiry - EXPIRY_SKEW_MS) return jwt;
      if (inFlight) return inFlight;

      // The whole body must sit inside the try: an early return that
      // skipped the finally would leave inFlight holding a resolved promise
      // of null forever, so every later call short-circuits to null. That
      // is exactly the app's startup order - check for a token, find none,
      // then sign in - and it would never recover without a restart.
      inFlight = (async () => {
        try {
          if (!(await cookieValue())) return null;
          const { body } = await call('/token', {}, true);
          if (!body?.token) return null;
          jwt = body.token;
          jwtExpiry = readExpiry(body.token) ?? Date.now() + 5 * 60_000;
          return jwt;
        } catch (err) {
          if (err instanceof AuthError && err.status === 401) {
            await setCookie(null);
          }
          return null;
        } finally {
          inFlight = null;
        }
      })();

      return inFlight;
    },

    async isSignedIn(): Promise<boolean> {
      return (await cookieValue()) !== null;
    },
  };
}

export type Auth = ReturnType<typeof createAuth>;
