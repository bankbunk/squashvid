import { onRequest } from '../api/[[route]].ts';
import { createD1RestDatabase } from './d1-rest.ts';
import type { AppContext, Env } from './env.ts';

declare const process: { env: Record<string, string | undefined> };
declare const __SQUASH_BUILD_ID__: string | undefined;

const SQUASH_BUILD_ID = typeof __SQUASH_BUILD_ID__ === 'string' && __SQUASH_BUILD_ID__ !== 'dev' ? __SQUASH_BUILD_ID__ : '';

const VERCEL_CTX_SYMBOL = Symbol.for('@vercel/request-context');

function getVercelWaitUntil(): ((promise: Promise<unknown>) => void) | null {
  const holder = (
    globalThis as Record<
      symbol,
      { get?: () => { waitUntil?: (promise: Promise<unknown>) => void } } | undefined
    >
  )[VERCEL_CTX_SYMBOL];
  const reqCtx = holder?.get?.();
  return typeof reqCtx?.waitUntil === 'function' ? reqCtx.waitUntil.bind(reqCtx) : null;
}

export const maxDuration = 30;

let cachedDb: D1Database | null = null;

function getEnv(): Env {
  const e = process.env;
  if (!cachedDb) {
    const accountId = (e.CLOUDFLARE_ACCOUNT_ID || '').trim();
    const databaseId = (e.D1_DATABASE_ID || '').trim();
    if (!accountId || !databaseId) {
      throw new Error('Missing CLOUDFLARE_ACCOUNT_ID or D1_DATABASE_ID environment variables');
    }
    cachedDb = createD1RestDatabase({
      accountId,
      databaseId,
      apiToken: e.CLOUDFLARE_API_TOKEN,
      email: e.CLOUDFLARE_EMAIL,
      apiKey: e.CLOUDFLARE_API_KEY,
    });
  }

  return {
    DB: cachedDb,
    GITHUB_OWNER: (e.GITHUB_OWNER || 'bankbunk').trim(),
    GITHUB_REPO: (e.GITHUB_REPO || 'squashvid').trim(),
    GITHUB_BRANCH: (e.GITHUB_BRANCH || 'main').trim(),
    APP_NAME: (e.APP_NAME || 'Squash').trim(),
    GITHUB_TOKEN: (e.GITHUB_TOKEN || '').trim(),
    BUNKR_TOKEN: (e.BUNKR_TOKEN || '').trim(),
    GOFILE_TOKEN: (e.GOFILE_TOKEN || '').trim() || undefined,
    TG_BOT_TOKEN: (e.TG_BOT_TOKEN || '').trim() || undefined,
    TG_OWNER_ID: (e.TG_OWNER_ID || '').trim() || undefined,
    TG_WEBHOOK_SECRET: (e.TG_WEBHOOK_SECRET || '').trim() || undefined,
    APP_BASE_URL: (e.APP_BASE_URL || '').trim() || undefined,
    EDGE_WORKER_URL: (e.EDGE_WORKER_URL || '').trim() || undefined,
    MEDIA_GITHUB_REPO: (e.MEDIA_GITHUB_REPO || '').trim() || undefined,
    MEDIA_GITHUB_TOKEN: (e.MEDIA_GITHUB_TOKEN || '').trim() || undefined,
    PAYLOAD_SECRET: (e.PAYLOAD_SECRET || '').trim(),
    WEBHOOK_SECRET: (e.WEBHOOK_SECRET || '').trim(),
    SESSION_SECRET: (e.SESSION_SECRET || '').trim(),
    APP_PASSWORD_HASH: (e.APP_PASSWORD_HASH || '').trim(),
    OWNER_PASSWORD_HASH: (e.OWNER_PASSWORD_HASH || '').trim() || undefined,
    SEEDBOX_QBT_URL: (e.SEEDBOX_QBT_URL || '').trim() || undefined,
    SEEDBOX_QBT_USER: (e.SEEDBOX_QBT_USER || '').trim() || undefined,
    SEEDBOX_QBT_PASS: (e.SEEDBOX_QBT_PASS || '').trim() || undefined,
    SEEDBOX_HTTP_URL: (e.SEEDBOX_HTTP_URL || '').trim() || undefined,
    SEEDBOX_HTTP_USER: (e.SEEDBOX_HTTP_USER || '').trim() || undefined,
    SEEDBOX_HTTP_PASS: (e.SEEDBOX_HTTP_PASS || '').trim() || undefined,
    SEEDBOX_FTP_HOST: (e.SEEDBOX_FTP_HOST || '').trim() || undefined,
    SEEDBOX_FTP_PORT: (e.SEEDBOX_FTP_PORT || '').trim() || undefined,
    SEEDBOX_FTP_USER: (e.SEEDBOX_FTP_USER || '').trim() || undefined,
    SEEDBOX_FTP_PASS: (e.SEEDBOX_FTP_PASS || '').trim() || undefined,
    SEEDBOX_ROOT_STRIP: (e.SEEDBOX_ROOT_STRIP || '').trim() || undefined,
    SEEDBOX_TOTAL_DISK_GB: (e.SEEDBOX_TOTAL_DISK_GB || '').trim() || undefined,
    SEEDBOX_LABEL: (e.SEEDBOX_LABEL || '').trim() || undefined,
  };
}

function normalizeRewrittenRequest(request: Request): Request {
  const url = new URL(request.url);
  const routeParam = url.searchParams.get('__route');
  if (routeParam === null) return request;

  url.searchParams.delete('__route');
  if (url.pathname === '/api/index' || url.pathname === '/api/index.mjs' || url.pathname === '/api') {
    const clean = routeParam.replace(/^\/+/, '');
    url.pathname = `/api/${clean}`;
  }
  const hasBody = request.method !== 'GET' && request.method !== 'HEAD';
  const init: RequestInit & { duplex?: 'half' } = {
    method: request.method,
    headers: request.headers,
  };
  if (hasBody && request.body) {
    init.body = request.body;
    init.duplex = 'half';
  }
  return new Request(url.toString(), init);
}

export default {
  async fetch(request: Request): Promise<Response> {
    const bgTasks: Promise<unknown>[] = [];
    let env: Env;
    try {
      env = getEnv();
    } catch (err) {
      return new Response(
        JSON.stringify({ ok: false, error: err instanceof Error ? err.message : 'Server misconfigured' }),
        { status: 500, headers: { 'Content-Type': 'application/json; charset=utf-8' } },
      );
    }

    const req = normalizeRewrittenRequest(request);
    const nativeWaitUntil = getVercelWaitUntil();
    const ctx = {
      request: req as unknown as AppContext['request'],
      env,
      params: {},
      data: {},
      functionPath: new URL(req.url).pathname,
      waitUntil(promise: Promise<unknown>) {
        const safe = promise.catch(() => {});
        if (nativeWaitUntil) {
          nativeWaitUntil(safe);
        } else {
          bgTasks.push(safe);
        }
      },
      passThroughOnException() {},
      next: async () => new Response('Not Found', { status: 404 }),
    } as unknown as AppContext;

    const response = await onRequest(ctx);

    if (!nativeWaitUntil && bgTasks.length > 0) {
      await Promise.race([
        Promise.allSettled(bgTasks),
        new Promise((r) => setTimeout(r, 12_000)),
      ]);
    }

    if (SQUASH_BUILD_ID) {
      const headers = new Headers(response.headers);
      headers.set('X-Squash-Build', SQUASH_BUILD_ID);
      return new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers,
      });
    }

    return response;
  },
};
