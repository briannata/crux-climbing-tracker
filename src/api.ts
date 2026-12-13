/**
 * Thin PostgREST client for the Neon Data API.
 *
 * No supabase-js: that library carries an auth stack, a realtime socket and a
 * storage client we do not use, and the query surface we need is small.
 *
 * Every request carries a fresh JWT from the auth client. There is no
 * service key and no way to bypass RLS from the app, which is the point:
 * the database refuses other people's rows whatever the client asks for.
 */

export class ApiError extends Error {
  status: number;
  code?: string;
  details?: string;
  constructor(message: string, status: number, code?: string, details?: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
  /** True when the row was rejected by RLS rather than being malformed. */
  get isPermission() {
    return this.status === 401 || this.status === 403;
  }
}

export type ApiConfig = {
  baseUrl: string;
  getToken: () => Promise<string | null>;
  fetch?: typeof fetch;
};

export type Query = {
  select?: string;
  /** Raw PostgREST filters, e.g. { user_id: 'eq.123', grade_base: 'in.(V1,V2)' } */
  where?: Record<string, string>;
  order?: string;
  limit?: number;
  offset?: number;
};

function queryString(q: Query = {}): string {
  const params = new URLSearchParams();
  if (q.select) params.set('select', q.select);
  for (const [k, v] of Object.entries(q.where ?? {})) params.set(k, v);
  if (q.order) params.set('order', q.order);
  if (q.limit != null) params.set('limit', String(q.limit));
  if (q.offset != null) params.set('offset', String(q.offset));
  const s = params.toString();
  return s ? `?${s}` : '';
}

export function createApi(config: ApiConfig) {
  const doFetch = config.fetch ?? fetch;
  const base = config.baseUrl.replace(/\/$/, '');

  async function request<T>(
    method: string,
    path: string,
    body?: unknown,
    prefer?: string,
  ): Promise<T> {
    const token = await config.getToken();
    if (!token) {
      throw new ApiError('not signed in', 401, 'NO_SESSION');
    }
    const res = await doFetch(`${base}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'application/json',
        ...(prefer ? { prefer } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });

    let json: any = null;
    try { json = await res.json(); } catch {}

    if (!res.ok) {
      throw new ApiError(
        json?.message ?? `request failed (${res.status})`,
        res.status,
        json?.code,
        json?.details,
      );
    }
    return json as T;
  }

  return {
    select<T>(table: string, q?: Query): Promise<T[]> {
      return request<T[]>('GET', `/${table}${queryString(q)}`);
    },

    async selectOne<T>(table: string, q?: Query): Promise<T | null> {
      const rows = await request<T[]>('GET', `/${table}${queryString({ ...q, limit: 1 })}`);
      return rows[0] ?? null;
    },

    async insert<T>(table: string, rows: object | object[]): Promise<T[]> {
      return request<T[]>('POST', `/${table}`, rows, 'return=representation');
    },

    /** Insert or update on conflict. `onConflict` names the unique column(s). */
    async upsert<T>(table: string, rows: object | object[], onConflict: string): Promise<T[]> {
      return request<T[]>(
        'POST',
        `/${table}?on_conflict=${encodeURIComponent(onConflict)}`,
        rows,
        'return=representation,resolution=merge-duplicates',
      );
    },

    /**
     * Returns the rows actually changed. RLS makes a forbidden update a
     * no-op rather than an error, so an empty array means "not yours" —
     * callers that care must check, not assume success.
     */
    update<T>(table: string, where: Record<string, string>, patch: object): Promise<T[]> {
      return request<T[]>('PATCH', `/${table}${queryString({ where })}`, patch, 'return=representation');
    },

    remove<T>(table: string, where: Record<string, string>): Promise<T[]> {
      return request<T[]>('DELETE', `/${table}${queryString({ where })}`, undefined, 'return=representation');
    },
  };
}

export type Api = ReturnType<typeof createApi>;
