/**
 * Neon Auth (Managed Better Auth) client.
 *
 * Hand-rolled over fetch rather than better-auth's browser client, which
 * assumes a same-origin server; we are an app talking to Neon's hosted auth
 * across origins.
 *
 * Three things this has to get right, all learned by probing the live server:
 *
 *  1. Better Auth rejects any request without an Origin header
 *     (MISSING_ORIGIN). allow_localhost covers the dev origin; a packaged
 *     build will need its origin in `trusted_origins`.
 *
 *  2. Sessions are cookies, and the cookie is signed, so the `token` in the
 *     sign-up response is NOT the cookie value — replaying it, or sending it
 *     as a bearer, both come back 401 (the bearer plugin is not enabled).
 *     The only workable approach is `credentials: 'include'` and letting the
 *     platform's cookie jar hold it. Reading Set-Cookie by hand works in
 *     Node and silently captures nothing in a browser, where that header is
 *     withheld from JavaScript. The server sends
 *     access-control-allow-credentials: true, so this is the intended path.
 *
 *  3. The Data API will not take the session cookie. It needs a JWT with a
 *     `sub` claim, minted at /token, which authenticates with that cookie.
 *
 * Because the cookie jar is the platform's, `signedIn` is only a hint for
 * startup. The server is always the authority.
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

const HINT_KEY = 'crux.auth.signedin';

/** Refresh early: a token that expires mid-flight reads as a bug. */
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

/** Read `exp` without verifying. Only used for caching, never for access. */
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

  let jwt: string | null = null;
  let jwtExpiry = 0;
  let inFlight: Promise<string | null> | null = null;
  let guestJwt: string | null = null;
  let guestExpiry = 0;
  let guestInFlight: Promise<string | null> | null = null;

  const setHint = async (value: boolean) => {
    jwt = null;
    jwtExpiry = 0;
    try {
      if (value) await config.storage.setItem(HINT_KEY, '1');
      else await config.storage.removeItem(HINT_KEY);
    } catch {
      // The hint is an optimisation; losing it costs one network call.
    }
  };

  async function call(path: string, init: RequestInit = {}) {
    const headers: Record<string, string> = {
      origin,
      // Only declare JSON when there is a body: Better Auth rejects an empty
      // body sent with a JSON content-type, which is how sign-out is shaped.
      ...(init.body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(init.headers as Record<string, string> | undefined),
    };
    const res = await doFetch(`${base}${path}`, {
      ...init,
      headers,
      credentials: 'include',
    });
    let body: any = null;
    try { body = await res.json(); } catch {}
    if (!res.ok) {
      throw new AuthError(
        body?.message ?? `request failed (${res.status})`,
        body?.code ?? 'UNKNOWN',
        res.status,
      );
    }
    return body;
  }

  return {
    async signUp(email: string, password: string, name: string): Promise<AuthUser> {
      const body = await call('/sign-up/email', {
        method: 'POST',
        body: JSON.stringify({ email, password, name }),
      });
      await setHint(true);
      return body.user;
    },

    async signIn(email: string, password: string): Promise<AuthUser> {
      const body = await call('/sign-in/email', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      await setHint(true);
      return body.user;
    },

    async signOut(): Promise<void> {
      try {
        await call('/sign-out', { method: 'POST' });
      } finally {
        // Drop local state even if the call fails, so a user who taps sign
        // out on a bad connection is not left looking signed in.
        await setHint(false);
      }
    },

    async currentUser(): Promise<AuthUser | null> {
      try {
        const body = await call('/get-session');
        const user = body?.user ?? null;
        await setHint(!!user);
        return user;
      } catch (err) {
        if (err instanceof AuthError && err.status === 401) await setHint(false);
        return null;
      }
    },

    /** A JWT for the Data API, cached until just before it expires.
     *  Concurrent callers share one request rather than stampeding. */
    async getToken(): Promise<string | null> {
      if (jwt && Date.now() < jwtExpiry - EXPIRY_SKEW_MS) return jwt;
      if (inFlight) return inFlight;

      // The whole body sits inside the try: an early return that skipped the
      // finally would leave inFlight holding a resolved null forever, so
      // every later call short-circuits. That is exactly the app's startup
      // order - look for a token, find none, then sign in.
      inFlight = (async () => {
        try {
          const body = await call('/token');
          if (!body?.token) return null;
          jwt = body.token;
          jwtExpiry = readExpiry(body.token) ?? Date.now() + 5 * 60_000;
          return jwt;
        } catch (err) {
          if (err instanceof AuthError && err.status === 401) await setHint(false);
          return null;
        } finally {
          inFlight = null;
        }
      })();

      return inFlight;
    },

    /**
     * A token for reading public data, with no account behind it.
     *
     * The Data API refuses a request with no Authorization header at all,
     * so "signed out" still means holding a JWT — just one that carries
     * `role: anonymous` and no subject. That role is granted the public
     * profile view and nothing else, so this is a key to the front window,
     * not the front door.
     *
     * Cached like the real token, and deliberately separate from it: a
     * guest token must never be mistaken for a session, or signing out
     * would look like staying signed in.
     */
    async getGuestToken(): Promise<string | null> {
      if (guestJwt && Date.now() < guestExpiry - EXPIRY_SKEW_MS) return guestJwt;
      if (guestInFlight) return guestInFlight;

      guestInFlight = (async () => {
        try {
          const body = await call('/token/anonymous');
          if (!body?.token) return null;
          guestJwt = body.token;
          guestExpiry = readExpiry(body.token) ?? Date.now() + 5 * 60_000;
          return guestJwt;
        } catch {
          return null;
        } finally {
          guestInFlight = null;
        }
      })();

      return guestInFlight;
    },

    /** A fast hint for startup only. Never trust it for access decisions. */
    async probablySignedIn(): Promise<boolean> {
      try {
        return (await config.storage.getItem(HINT_KEY)) === '1';
      } catch {
        return false;
      }
    },
  };
}

export type Auth = ReturnType<typeof createAuth>;
