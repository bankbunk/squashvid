/**
 * Minimal Cloudflare D1 HTTPS REST adapter implementing the subset of D1Database
 * used by Squash's API routes, allowing the exact same backend to run on Vercel
 * (or any standard Node/Web runtime) against your existing Cloudflare D1 database.
 */

interface D1RestConfig {
  accountId: string;
  databaseId: string;
  apiToken?: string;
  email?: string;
  apiKey?: string;
}

interface D1QueryResult<T = Record<string, unknown>> {
  results?: T[];
  success: boolean;
  meta?: Record<string, unknown>;
}

interface D1ApiResponse<T = Record<string, unknown>> {
  success: boolean;
  errors?: Array<{ code?: number; message?: string }>;
  result?: Array<D1QueryResult<T>>;
}

interface BoundStatement {
  sql: string;
  params: unknown[];
}

class RestPreparedStatement {
  private readonly adapter: D1RestClient;
  readonly sql: string;
  private params: unknown[] = [];

  constructor(adapter: D1RestClient, sql: string, params: unknown[] = []) {
    this.adapter = adapter;
    this.sql = sql;
    this.params = params;
  }

  bind(...values: unknown[]): RestPreparedStatement {
    const normalized = values.map((v) => (v === undefined ? null : v));
    return new RestPreparedStatement(this.adapter, this.sql, normalized);
  }

  toSpec(): BoundStatement {
    return { sql: this.sql, params: this.params };
  }

  async first<T = Record<string, unknown>>(colName?: string): Promise<T | null> {
    const res = await this.adapter.execOne<Record<string, unknown>>(this.sql, this.params);
    const row = res.results?.[0];
    if (!row) return null;
    if (colName) return (row[colName] as T) ?? null;
    return row as unknown as T;
  }

  async all<T = Record<string, unknown>>(): Promise<{ results: T[]; success: boolean; meta: Record<string, unknown> }> {
    const res = await this.adapter.execOne<T>(this.sql, this.params);
    return {
      results: res.results || [],
      success: Boolean(res.success),
      meta: res.meta || {},
    };
  }

  async run(): Promise<{ results: unknown[]; success: boolean; meta: Record<string, unknown> }> {
    const res = await this.adapter.execOne<unknown>(this.sql, this.params);
    return {
      results: res.results || [],
      success: Boolean(res.success),
      meta: res.meta || {},
    };
  }
}

class D1RestClient {
  private readonly endpoint: string;
  private readonly headers: Record<string, string>;

  constructor(cfg: D1RestConfig) {
    this.endpoint = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(cfg.accountId)}/d1/database/${encodeURIComponent(cfg.databaseId)}/query`;
    this.headers = { 'Content-Type': 'application/json' };
    if (cfg.apiToken?.trim()) {
      this.headers.Authorization = `Bearer ${cfg.apiToken.trim()}`;
    } else if (cfg.email?.trim() && cfg.apiKey?.trim()) {
      this.headers['X-Auth-Email'] = cfg.email.trim();
      this.headers['X-Auth-Key'] = cfg.apiKey.trim();
    } else {
      throw new Error('D1 REST adapter requires CLOUDFLARE_API_TOKEN or CLOUDFLARE_EMAIL + CLOUDFLARE_API_KEY');
    }
  }

  private async post<T>(payload: unknown): Promise<Array<D1QueryResult<T>>> {
    const resp = await fetch(this.endpoint, {
      method: 'POST',
      headers: this.headers,
      body: JSON.stringify(payload),
    });
    const text = await resp.text();
    let data: D1ApiResponse<T>;
    try {
      data = JSON.parse(text) as D1ApiResponse<T>;
    } catch {
      throw new Error(`D1 REST HTTP ${resp.status}: ${text.slice(0, 200)}`);
    }
    if (!resp.ok || !data.success) {
      const msg = data.errors?.map((e) => e.message).filter(Boolean).join('; ') || `HTTP ${resp.status}`;
      throw new Error(`D1 REST error: ${msg}`);
    }
    return data.result || [];
  }

  async execOne<T>(sql: string, params: unknown[]): Promise<D1QueryResult<T>> {
    const body = params.length > 0 ? { sql, params } : { sql };
    const results = await this.post<T>(body);
    return results[0] || { results: [], success: true, meta: {} };
  }

  prepare(sql: string): RestPreparedStatement {
    return new RestPreparedStatement(this, sql);
  }

  async batch<T = Record<string, unknown>>(statements: RestPreparedStatement[]): Promise<Array<D1QueryResult<T>>> {
    if (!statements.length) return [];
    const batch = statements.map((st) => {
      const spec = st.toSpec();
      return spec.params.length > 0 ? { sql: spec.sql, params: spec.params } : { sql: spec.sql };
    });
    return this.post<T>({ batch });
  }
}

export function createD1RestDatabase(cfg: D1RestConfig): D1Database {
  const client = new D1RestClient(cfg);
  return client as unknown as D1Database;
}
