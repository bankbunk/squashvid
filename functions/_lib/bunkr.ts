import type { Env } from './env.ts';
import type { BunkrAlbum, BunkrUploadFile } from '../../shared/types.ts';

const BUNKR_API = 'https://dash.bunkr.cr/api';
const BUNKR_RETRY_STATUSES = new Set([408, 429, 500, 502, 503, 504, 520, 521, 522, 523, 524, 525, 526, 530]);
const BUNKR_GATEWAY_RETRY_STATUSES = new Set([408, 429, 502, 503, 504, 520, 521, 522, 523, 524, 525, 526, 530]);

function bunkrHeaders(token: string, extra?: Record<string, string>): Record<string, string> {
  return {
    token: token.trim(),
    Accept: 'application/json',
    Origin: 'https://dash.bunkr.cr',
    Referer: 'https://dash.bunkr.cr/',
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36',
    ...extra,
  };
}

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function bunkrApiFetch(
  path: string,
  init: RequestInit,
  opts: { attempts?: number; timeoutMs?: number; retryStatuses?: Set<number> } = {},
): Promise<Response> {
  const attempts = Math.max(1, opts.attempts ?? 4);
  const timeoutMs = opts.timeoutMs ?? 7000;
  const retryStatuses = opts.retryStatuses ?? BUNKR_RETRY_STATUSES;
  const url = `${BUNKR_API}${path.startsWith('/') ? path : `/${path}`}`;
  let lastRes: Response | null = null;
  let lastErr: unknown = null;

  for (let i = 0; i < attempts; i++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(url, { ...init, signal: ctrl.signal });
      clearTimeout(timer);
      if (res.ok || !retryStatuses.has(res.status) || i === attempts - 1) {
        return res;
      }
      lastRes = res;
      res.body?.cancel().catch(() => {});
    } catch (err) {
      clearTimeout(timer);
      lastErr = err;
      if (i === attempts - 1) break;
    }
    const backoff = Math.min(1600, 280 * Math.pow(2, i)) + Math.floor(Math.random() * 140);
    await sleepMs(backoff);
  }

  if (lastRes) return lastRes;
  throw lastErr instanceof Error ? lastErr : new Error('Bunkr API unreachable');
}

export async function bunkrCheck(env: Env): Promise<{
  ok: boolean;
  maintenance: boolean;
  maxSize: string;
  maxSizeMb: number;
  defaultChunkMb: number;
  maxChunkMb: number;
  nodeUrl?: string;
  error?: string;
}> {
  try {
    const [checkRes, nodeRes] = await Promise.all([
      bunkrApiFetch('/check', { headers: bunkrHeaders(env.BUNKR_TOKEN) }, { attempts: 4, timeoutMs: 6500 }),
      bunkrApiFetch('/node', { headers: bunkrHeaders(env.BUNKR_TOKEN) }, { attempts: 4, timeoutMs: 6500 }),
    ]);
    if (!checkRes.ok) {
      return { ok: false, maintenance: false, maxSize: '2000MB', maxSizeMb: 2000, defaultChunkMb: 25, maxChunkMb: 95, error: `HTTP ${checkRes.status}` };
    }
    const c = (await checkRes.json()) as {
      maintenance?: boolean;
      maxSize?: string;
      chunkSize?: { default?: string; max?: string };
    };
    const parseNum = (s: string | undefined, fb: number) => {
      const m = s?.match(/\d+/);
      return m ? Number(m[0]) : fb;
    };
    let nodeUrl: string | undefined;
    if (nodeRes.ok) {
      const nj = (await nodeRes.json()) as { success?: boolean; url?: string };
      if (nj.success && nj.url) nodeUrl = nj.url;
    }
    return {
      ok: !c.maintenance && Boolean(nodeUrl),
      maintenance: Boolean(c.maintenance),
      maxSize: c.maxSize || '2000MB',
      maxSizeMb: parseNum(c.maxSize, 2000),
      defaultChunkMb: parseNum(c.chunkSize?.default, 25),
      maxChunkMb: parseNum(c.chunkSize?.max, 95),
      nodeUrl,
      error: c.maintenance ? 'Bunkr maintenance mode active' : !nodeUrl ? 'No active storage node returned' : undefined,
    };
  } catch (err) {
    return {
      ok: false,
      maintenance: false,
      maxSize: '2000MB',
      maxSizeMb: 2000,
      defaultChunkMb: 25,
      maxChunkMb: 95,
      error: err instanceof Error ? err.message : 'Bunkr unreachable',
    };
  }
}

export async function bunkrListAlbums(env: Env): Promise<BunkrAlbum[]> {
  const res = await bunkrApiFetch('/albums', { headers: bunkrHeaders(env.BUNKR_TOKEN) }, { attempts: 4, timeoutMs: 7000 });
  if (!res.ok) throw new Error(`Bunkr albums HTTP ${res.status}`);
  const data = (await res.json()) as {
    success?: boolean;
    homeDomain?: string;
    albums?: Array<{
      id: number;
      name: string;
      identifier: string;
      enabled?: number;
      timestamp?: number;
      editedAt?: number;
      download?: boolean;
      public?: boolean;
      description?: string;
      uploads?: number;
      size?: number;
    }>;
  };
  const domain = (data.homeDomain || 'https://bunkr.cr').replace(/\/$/, '');
  return (data.albums || []).map((a) => ({
    ...a,
    url: `${domain}/a/${a.identifier}`,
  }));
}

export async function bunkrCreateAlbum(
  env: Env,
  name: string,
  description = '',
  publicListing = false,
): Promise<BunkrAlbum> {
  const cleanName = name.trim().slice(0, 120);
  const cleanDesc = description.trim().slice(0, 300);
  const res = await bunkrApiFetch(
    '/albums',
    {
      method: 'POST',
      headers: bunkrHeaders(env.BUNKR_TOKEN, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        name: cleanName,
        description: cleanDesc,
        // Bunkr API quirk: `download` controls "Enable Public Listing on bunkr-albums.io"
        // and `public` controls "Enable public link" (/a/<identifier> accessibility).
        download: Boolean(publicListing),
        public: true,
      }),
    },
    { attempts: 3, timeoutMs: 8000, retryStatuses: BUNKR_GATEWAY_RETRY_STATUSES },
  );
  if (!res.ok) throw new Error(`Create album failed (HTTP ${res.status})`);
  const data = (await res.json()) as { success?: boolean; id?: number; description?: string };
  if (!data.success || !data.id) {
    throw new Error(data.description || 'Bunkr rejected album creation');
  }

  // POST /api/albums ignores `download` and defaults Public Listing ON — immediately enforce
  // download=publicListing (OFF by default) and public=true (accessible /a/<id> link ON).
  await bunkrApiFetch(
    '/albums/edit',
    {
      method: 'POST',
      headers: bunkrHeaders(env.BUNKR_TOKEN, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        id: data.id,
        name: cleanName,
        description: cleanDesc,
        download: Boolean(publicListing),
        public: true,
        requestLink: false,
      }),
    },
    { attempts: 3, timeoutMs: 7000 },
  ).catch(() => {});

  const albums = await bunkrListAlbums(env);
  const created = albums.find((a) => a.id === data.id);
  if (created) return created;
  return {
    id: data.id,
    name: cleanName,
    identifier: '',
    download: Boolean(publicListing),
    public: true,
    description: cleanDesc,
    uploads: 0,
    size: 0,
    url: 'https://dash.bunkr.cr/dashboard',
  };
}

export async function bunkrListUploads(env: Env, page = 0): Promise<{
  files: BunkrUploadFile[];
  count: number;
  basedomain: string;
}> {
  const res = await bunkrApiFetch(
    `/uploads/${Math.max(0, page)}`,
    { headers: bunkrHeaders(env.BUNKR_TOKEN) },
    { attempts: 4, timeoutMs: 7500 },
  );
  if (!res.ok) throw new Error(`Bunkr uploads HTTP ${res.status}`);
  const data = (await res.json()) as {
    success?: boolean;
    count?: number;
    basedomain?: string;
    files?: Array<{
      id?: number;
      name: string;
      original?: string;
      type?: string;
      size?: number;
      timestamp?: number;
      albumid?: number | null;
      cdnEndpoint?: string;
      finalurl?: string;
      basedomain?: string;
      slug?: string;
      thumb?: string;
    }>;
  };
  const base = (data.basedomain || 'https://bunkr.cr').replace(/\/$/, '');
  const files: BunkrUploadFile[] = (data.files || []).map((f) => {
    const fileUrl = f.finalurl?.startsWith('http')
      ? f.finalurl
      : f.slug
        ? `https://bunkr.cr/f/${f.slug}`
        : f.basedomain?.startsWith('http')
          ? `${f.basedomain.replace(/\/$/, '')}/${f.name}`
          : f.cdnEndpoint
            ? `${f.cdnEndpoint.replace(/\/$/, '')}/${f.name}`
            : `${base}/f/${f.name}`;
    return {
      id: f.id,
      name: f.name,
      original: f.original || f.name,
      type: f.type,
      size: Number(f.size || 0),
      timestamp: f.timestamp,
      albumid: f.albumid,
      url: fileUrl,
      thumb: f.thumb,
    };
  });
  return { files, count: Number(data.count || files.length), basedomain: base };
}

export async function bunkrDeleteFile(env: Env, fileId: number): Promise<void> {
  // lolisafe/bunkr uses POST /api/uploads/delete with {id} or DELETE /api/uploads/{id}
  const res = await bunkrApiFetch(
    '/uploads/delete',
    {
      method: 'POST',
      headers: bunkrHeaders(env.BUNKR_TOKEN, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({ id: fileId }),
    },
    { attempts: 3, timeoutMs: 7000 },
  );
  if (res.ok) {
    const j = (await res.json().catch(() => ({}))) as { success?: boolean; description?: string };
    if (j.success !== false) return;
    throw new Error(j.description || 'Delete failed');
  }
  throw new Error(`Bunkr delete returned HTTP ${res.status}`);
}

// ---------------------------------------------------------------------------
// Future-proof Bunkr file (/f/, /v/, /d/, /i/, dl.*/file/<id>) & album (/a/) resolver
// ---------------------------------------------------------------------------

export const BUNKR_HOST_RE = /(^|\.)bunkr[a-z0-9-]*\.[a-z]{2,}$/i;
const BUNKR_FALLBACK_HOSTS = ['bunkr.cr', 'bunkr.pk', 'bunkr.si', 'bunkr.sk'];
const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';

let cachedHomeDomain = 'https://bunkr.cr';
let cachedHomeDomainAt = 0;

async function fetchTimed(url: string, init: RequestInit = {}, timeoutMs = 6500): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal, redirect: 'follow' });
  } finally {
    clearTimeout(timer);
  }
}

function decodeHtmlEntities(s: string): string {
  return s
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
}

function decodeJsString(s: string): string {
  try {
    return JSON.parse(`"${s}"`);
  } catch {
    return s
      .replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
      .replace(/\\"/g, '"')
      .replace(/\\\\/g, '\\');
  }
}

function parseHumanBytes(text: string | null | undefined): number | null {
  if (!text) return null;
  const m = text.match(/(\d+(?:\.\d+)?)\s*(TB|GB|MB|KB|TiB|GiB|MiB|KiB|B)\b/i);
  if (!m) return null;
  const val = Number(m[1]);
  if (!Number.isFinite(val) || val <= 0) return null;
  const unit = m[2].toLowerCase();
  const mult: Record<string, number> = {
    b: 1,
    kb: 1024,
    kib: 1024,
    mb: 1024 ** 2,
    mib: 1024 ** 2,
    gb: 1024 ** 3,
    gib: 1024 ** 3,
    tb: 1024 ** 4,
    tib: 1024 ** 4,
  };
  return Math.round(val * (mult[unit] || 1));
}

export async function getBunkrHomeDomain(env?: Env): Promise<string> {
  if (Date.now() - cachedHomeDomainAt < 600_000) return cachedHomeDomain;
  if (env?.BUNKR_TOKEN) {
    try {
      const r = await bunkrApiFetch('/albums', { headers: bunkrHeaders(env.BUNKR_TOKEN) }, { attempts: 2, timeoutMs: 4000 });
      if (r.ok) {
        const j = (await r.json()) as { homeDomain?: string };
        if (j.homeDomain && /^https?:\/\//i.test(j.homeDomain)) {
          cachedHomeDomain = j.homeDomain.replace(/\/$/, '');
          cachedHomeDomainAt = Date.now();
          return cachedHomeDomain;
        }
      }
    } catch {
      /* keep cached default */
    }
  }
  return cachedHomeDomain;
}

async function buildCandidateHosts(origHost: string, env?: Env): Promise<string[]> {
  const home = await getBunkrHomeDomain(env);
  let homeHost = 'bunkr.cr';
  try {
    homeHost = new URL(home).hostname.toLowerCase();
  } catch {
    /* ignore */
  }
  const out: string[] = [];
  const push = (h: string) => {
    const clean = h.trim().toLowerCase();
    if (!clean || clean.startsWith('dash.') || clean.startsWith('dl.')) return;
    if (!out.includes(clean)) out.push(clean);
  };
  push(origHost);
  push(homeHost);
  for (const h of BUNKR_FALLBACK_HOSTS) push(h);
  return out;
}

export interface ResolvedBunkrFile {
  ok: boolean;
  notFound?: boolean;
  httpStatus?: number;
  id?: string;
  filename?: string;
  sizeBytes?: number | null;
  canonicalUrl?: string;
  dlHost?: string;
  cdnHost?: string;
  cdnStatus?: number;
  cdnReachable?: boolean;
  error?: string;
}

export async function resolveBunkrFileMeta(rawUrl: string, env?: Env): Promise<ResolvedBunkrFile> {
  let u: URL;
  try {
    u = new URL(rawUrl.trim());
  } catch {
    return { ok: false, error: 'Invalid URL' };
  }
  const origHost = u.hostname.toLowerCase();
  const path = u.pathname;

  let dlHost = '';
  let fileId = '';
  let workingUrl = rawUrl.trim();
  let lastStatus: number | undefined;

  // Direct dl.bunkr.*/file/<id> URL
  const mDirectDl = path.match(/^\/file\/(\d+)/i);
  if (origHost.startsWith('dl.') && mDirectDl) {
    dlHost = origHost;
    fileId = mDirectDl[1];
  } else {
    const hosts = await buildCandidateHosts(origHost, env);
    let saw404 = false;
    for (const host of hosts) {
      const tryUrl = `https://${host}${path}${u.search}`;
      try {
        const r = await fetchTimed(tryUrl, { headers: { 'User-Agent': BROWSER_UA } }, 5500);
        lastStatus = r.status;
        if (r.status === 404 || r.status === 410) {
          saw404 = true;
          // If canonical domain says 404, file is genuinely deleted
          if (host === hosts[1] || hosts.length === 1 || host === 'bunkr.cr') {
            return { ok: false, notFound: true, httpStatus: r.status, error: `Bunkr file not found (HTTP ${r.status})` };
          }
          continue;
        }
        if (!r.ok) continue;
        const html = await r.text();
        const mDl = html.match(/https?:\/\/(dl\.bunkr[a-z0-9.-]*\.[a-z]{2,})\/file\/(\d+)/i);
        if (mDl) {
          dlHost = mDl[1];
          fileId = mDl[2];
          workingUrl = r.url || tryUrl;
          break;
        }
      } catch {
        continue;
      }
    }
    if (!fileId) {
      return {
        ok: false,
        notFound: saw404,
        httpStatus: lastStatus,
        error: saw404 ? 'Bunkr file not found (404)' : `Could not resolve Bunkr download link (HTTP ${lastStatus ?? 'timeout'})`,
      };
    }
  }

  // Fetch dl.* page dynamically to read apiPath & SIGN_SERVICE_URL (future-proof!)
  let apiPath = '/api/_001_v2';
  let signUrl = 'https://glb-apisign.cdn.cr/sign';
  let fallbackName = '';
  let fallbackSize: number | null = null;
  try {
    const rDl = await fetchTimed(
      `https://${dlHost}/file/${fileId}`,
      { headers: { 'User-Agent': BROWSER_UA, Referer: workingUrl } },
      5000,
    );
    if (rDl.ok) {
      const dlHtml = await rDl.text();
      const mApi = dlHtml.match(/fetch\(\s*['"](\/api\/[^'"]+)['"]/i);
      if (mApi) apiPath = mApi[1];
      const mSign = dlHtml.match(/SIGN_SERVICE_URL\s*=\s*['"]([^'"]+)['"]/i);
      if (mSign) signUrl = mSign[1];
      const mH1 = dlHtml.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
      if (mH1) fallbackName = decodeHtmlEntities(mH1[1].replace(/<[^>]+>/g, '').trim());
      const mSz = dlHtml.match(/<p[^>]*class="[^"]*text-xs[^"]*"[^>]*>([^<]+)<\/p>/i);
      if (mSz) fallbackSize = parseHumanBytes(mSz[1]);
    }
  } catch {
    /* keep defaults */
  }

  // Call JSON metadata endpoint
  let filename = fallbackName;
  let sizeBytes = fallbackSize;
  let cdnHost: string | undefined;
  let cdnStatus: number | undefined;
  let cdnReachable: boolean | undefined;
  try {
    const rMeta = await fetchTimed(
      `https://${dlHost}${apiPath}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: `https://${dlHost}`,
          Referer: `https://${dlHost}/file/${fileId}`,
          'User-Agent': BROWSER_UA,
        },
        body: JSON.stringify({ id: fileId }),
      },
      5500,
    );
    if (rMeta.ok) {
      const meta = (await rMeta.json()) as { mediafiles?: string; path?: string; original?: string };
      if (meta.original) filename = meta.original.trim();
      if (meta.mediafiles && meta.path) {
        // Fetch exact byte size via signed Range 0-0 probe (fast, confirms CDN liveness)
        try {
          const rawCdn = `${meta.mediafiles}${meta.path}`;
          const parsedCdn = new URL(rawCdn);
          cdnHost = parsedCdn.hostname.toLowerCase();
          const cdnPath = decodeURIComponent(parsedCdn.pathname);
          const rSign = await fetchTimed(
            `${signUrl}?path=${encodeURIComponent(cdnPath)}`,
            { headers: { Origin: `https://${dlHost}`, Referer: `https://${dlHost}/`, 'User-Agent': BROWSER_UA } },
            4000,
          );
          if (rSign.ok) {
            const sig = (await rSign.json()) as { token?: string; ex?: string | number };
            if (sig.token && sig.ex !== undefined) {
              const signed = new URL(rawCdn);
              if (filename) signed.searchParams.set('n', filename);
              signed.searchParams.set('token', String(sig.token));
              signed.searchParams.set('ex', String(sig.ex));
              try {
                const rProbe = await fetchTimed(
                  signed.toString(),
                  {
                    method: 'GET',
                    headers: { Range: 'bytes=0-0', Referer: `https://${dlHost}/`, 'User-Agent': BROWSER_UA },
                  },
                  4500,
                );
                cdnStatus = rProbe.status;
                const ct = (rProbe.headers.get('Content-Type') || '').toLowerCase();
                cdnReachable = (rProbe.status === 200 || rProbe.status === 206) && !ct.includes('text/html');
                const cr = rProbe.headers.get('Content-Range') || '';
                const mTot = cr.match(/\/(\d+)$/);
                if (mTot) sizeBytes = Number(mTot[1]);
                else {
                  const cl = rProbe.headers.get('Content-Length');
                  if (cl && /^\d+$/.test(cl) && Number(cl) > 1) sizeBytes = Number(cl);
                }
                try {
                  await rProbe.body?.cancel();
                } catch {
                  /* ignore */
                }
              } catch {
                cdnReachable = false;
              }
            }
          }
        } catch {
          /* fallbackSize already populated from dl.* page */
        }
      }
    }
  } catch {
    /* use fallbackName/fallbackSize */
  }

  return {
    ok: true,
    httpStatus: 200,
    id: fileId,
    filename: filename || `bunkr_${fileId}.mp4`,
    sizeBytes,
    canonicalUrl: workingUrl,
    dlHost,
    cdnHost,
    cdnStatus,
    cdnReachable,
  };
}

export interface ResolvedBunkrAlbumItem {
  bunkrId?: string;
  name: string;
  slug: string;
  sizeBytes: number | null;
  directUrl: string;
}

export interface ResolvedBunkrAlbum {
  ok: boolean;
  notFound?: boolean;
  httpStatus?: number;
  title?: string;
  canonicalHost?: string;
  files: ResolvedBunkrAlbumItem[];
  error?: string;
}

export async function resolveBunkrAlbumMeta(rawUrl: string, env?: Env): Promise<ResolvedBunkrAlbum> {
  let u: URL;
  try {
    u = new URL(rawUrl.trim());
  } catch {
    return { ok: false, files: [], error: 'Invalid URL' };
  }
  const mAlb = u.pathname.match(/^\/a\/([A-Za-z0-9_-]+)/i);
  if (!mAlb) return { ok: false, files: [], error: 'Not a Bunkr album URL' };
  const albumIdent = mAlb[1];
  const hosts = await buildCandidateHosts(u.hostname.toLowerCase(), env);

  let html = '';
  let workingHost = hosts[0] || 'bunkr.cr';
  let lastStatus: number | undefined;
  let saw404 = false;

  for (const host of hosts) {
    try {
      const r = await fetchTimed(
        `https://${host}/a/${albumIdent}?advanced=1`,
        { headers: { 'User-Agent': BROWSER_UA } },
        6500,
      );
      lastStatus = r.status;
      if (r.status === 404 || r.status === 410) {
        saw404 = true;
        if (host === 'bunkr.cr' || host === hosts[1]) {
          return { ok: false, notFound: true, httpStatus: r.status, files: [], error: `Bunkr album not found (HTTP ${r.status})` };
        }
        continue;
      }
      if (!r.ok) continue;
      const body = await r.text();
      if (body.includes('albumFiles') || body.includes('theItem') || body.includes('/f/')) {
        html = body;
        try {
          workingHost = new URL(r.url).hostname.toLowerCase();
        } catch {
          workingHost = host;
        }
        break;
      }
    } catch {
      continue;
    }
  }

  if (!html) {
    return {
      ok: false,
      notFound: saw404,
      httpStatus: lastStatus,
      files: [],
      error: saw404 ? 'Bunkr album not found (404)' : `Could not fetch Bunkr album (HTTP ${lastStatus ?? 'timeout'})`,
    };
  }

  const h1Match = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  const albumTitle = h1Match ? decodeHtmlEntities(h1Match[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()) : `Bunkr Album ${albumIdent}`;

  const items: ResolvedBunkrAlbumItem[] = [];
  const seenSlugs = new Set<string>();

  // 1. Prefer window.albumFiles JS array (complete list with exact byte sizes & IDs)
  const afMatch = html.match(/window\.albumFiles\s*=\s*\[([\s\S]*?)\]\s*;/);
  if (afMatch) {
    const objRegex = /\{([^{}]*)\}/g;
    let om: RegExpExecArray | null;
    while ((om = objRegex.exec(afMatch[1])) !== null) {
      const blk = om[1];
      const slugM = blk.match(/\bslug\s*:\s*"([^"]+)"/);
      if (!slugM) continue;
      const slug = slugM[1].trim();
      if (!slug || seenSlugs.has(slug)) continue;
      seenSlugs.add(slug);
      const idM = blk.match(/\bid\s*:\s*(\d+)/);
      const origM = blk.match(/\boriginal\s*:\s*"((?:\\.|[^"\\])*)"/);
      const nameM = blk.match(/\bname\s*:\s*"((?:\\.|[^"\\])*)"/);
      const sizeM = blk.match(/\bsize\s*:\s*(\d+)/);
      const rawName = origM ? decodeJsString(origM[1]) : nameM ? decodeJsString(nameM[1]) : slug;
      items.push({
        bunkrId: idM ? idM[1] : undefined,
        name: decodeHtmlEntities(rawName).trim() || slug,
        slug,
        sizeBytes: sizeM ? Number(sizeM[1]) : null,
        directUrl: `https://${workingHost}/f/${slug}`,
      });
    }
  }

  // 2. Fallback: parse .theItem DOM blocks
  if (items.length === 0) {
    const blocks = html.split(/(?=<div[^>]*class="[^"]*\btheItem\b)/);
    for (let i = 1; i < blocks.length; i++) {
      const blk = blocks[i];
      const hrefM = blk.match(/href=["'](?:https?:\/\/[^"']+)?\/f\/([A-Za-z0-9._-]+)["']/i);
      if (!hrefM) continue;
      const slug = hrefM[1];
      if (seenSlugs.has(slug)) continue;
      seenSlugs.add(slug);
      const nameM =
        blk.match(/class="[^"]*\btheName\b[^"]*"[^>]*>([\s\S]*?)<\/p>/i) ||
        blk.match(/\btitle="([^"]+)"/i);
      const sizeM = blk.match(/class="[^"]*\btheSize\b[^"]*"[^>]*>([^<]+)<\/p>/i);
      const name = nameM ? decodeHtmlEntities(nameM[1].replace(/<[^>]+>/g, '').trim()) : slug;
      items.push({
        name: name || slug,
        slug,
        sizeBytes: sizeM ? parseHumanBytes(sizeM[1]) : null,
        directUrl: `https://${workingHost}/f/${slug}`,
      });
    }
  }

  return {
    ok: items.length > 0,
    httpStatus: 200,
    title: albumTitle,
    canonicalHost: workingHost,
    files: items,
    error: items.length === 0 ? 'Bunkr album appears empty or private' : undefined,
  };
}
