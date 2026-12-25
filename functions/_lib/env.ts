export interface Env {
  DB: D1Database;
  GITHUB_OWNER: string;
  GITHUB_REPO: string;
  GITHUB_BRANCH: string;
  APP_NAME: string;
  // Encrypted Cloudflare Pages Secrets
  GITHUB_TOKEN: string;
  BUNKR_TOKEN: string;
  GOFILE_TOKEN?: string;
  TG_BOT_TOKEN?: string;
  TG_OWNER_ID?: string;
  TG_WEBHOOK_SECRET?: string;
  APP_BASE_URL?: string;
  EDGE_WORKER_URL?: string;
  MEDIA_GITHUB_REPO?: string;
  MEDIA_GITHUB_TOKEN?: string;
  PAYLOAD_SECRET: string;
  WEBHOOK_SECRET: string;
  SESSION_SECRET: string;
  APP_PASSWORD_HASH: string;
  OWNER_PASSWORD_HASH?: string;
  // Optional Seedbox (Giga-Rapid qBittorrent + Exempt HTTPS/FTPS)
  SEEDBOX_QBT_URL?: string;
  SEEDBOX_QBT_USER?: string;
  SEEDBOX_QBT_PASS?: string;
  SEEDBOX_HTTP_URL?: string;
  SEEDBOX_HTTP_USER?: string;
  SEEDBOX_HTTP_PASS?: string;
  SEEDBOX_FTP_HOST?: string;
  SEEDBOX_FTP_PORT?: string;
  SEEDBOX_FTP_USER?: string;
  SEEDBOX_FTP_PASS?: string;
  SEEDBOX_ROOT_STRIP?: string;
  SEEDBOX_TOTAL_DISK_GB?: string;
  SEEDBOX_LABEL?: string;
}

export type AppContext = EventContext<Env, string, Record<string, unknown>>;

export function json(data: unknown, status = 200, extraHeaders?: HeadersInit): Response {
  const headers = new Headers(extraHeaders);
  headers.set('Content-Type', 'application/json; charset=utf-8');
  headers.set('Cache-Control', 'no-store');
  return new Response(JSON.stringify(data), { status, headers });
}

export function errorJson(message: string, status = 400): Response {
  return json({ ok: false, error: message }, status);
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function randomId(prefix: string): string {
  const bytes = new Uint8Array(7);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${prefix}_${Date.now().toString(36)}_${hex.slice(0, 8)}`;
}

export function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function isAllowedHttpUrl(input: string): boolean {
  try {
    const u = new URL(input);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
    const h = u.hostname.toLowerCase();
    if (
      h === 'localhost' ||
      h === '0.0.0.0' ||
      h.endsWith('.local') ||
      h.endsWith('.internal') ||
      h === '[::1]' ||
      h.startsWith('127.') ||
      h.startsWith('10.') ||
      h.startsWith('192.168.') ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(h) ||
      h.startsWith('169.254.')
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}
