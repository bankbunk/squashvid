/**
 * Edge preflight resolver for multi-mirror streaming pages (Pornkino, SpeedPorn,
 * generic data-servers pages) and standalone MixDrop / VOE / LuluStream links.
 */

import type { Env } from './env.ts';
import { hmacSha256Hex } from './crypto.ts';

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';
const PAGE_HEADERS: Record<string, string> = {
  'User-Agent': BROWSER_UA,
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'en-US,en;q=0.9',
};

export const EMBED_PAGE_HOST_RE = /(^|\.)(?:pornkino|speedporn)\.[a-z]{2,}$/i;
export const MIXDROP_HOST_RE = /(^|\.)(?:mixdrop|mxdrop|mdy48tn97|mdfx9dc8n|md3b0j6hj)\.[a-z]{2,}$/i;
export const VOE_HOST_RE = /(^|\.)voe\.[a-z]{2,}$/i;
export const LULU_HOST_RE = /(^|\.)(?:lulustream|luluvdo|luluvid|lplaygo|lulu)\.[a-z]{2,}$/i;

export function isEmbedSourceHost(host: string): boolean {
  const h = (host || '').trim().toLowerCase();
  return EMBED_PAGE_HOST_RE.test(h) || MIXDROP_HOST_RE.test(h) || VOE_HOST_RE.test(h) || LULU_HOST_RE.test(h);
}

function classifyEmbedHost(url: string, hint = ''): 'mixdrop' | 'voe' | 'lulustream' | null {
  const lowHint = hint.toLowerCase();
  if (lowHint.includes('dood') || lowHint.includes('playmogo')) return null;
  let host = '';
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return null;
  }
  if (MIXDROP_HOST_RE.test(host) || lowHint.includes('mixdrop')) return 'mixdrop';
  if (VOE_HOST_RE.test(host) || lowHint === 'voe') return 'voe';
  if (LULU_HOST_RE.test(host) || lowHint.includes('lulu')) return 'lulustream';
  return null;
}

function decodeHtml(s: string): string {
  return s
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
}

export function cleanEmbedTitle(raw: string | null | undefined): string {
  if (!raw) return '';
  let s = decodeHtml(raw.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
  s = s.replace(/^(?:Screening|Watch)\s*[:\-]?\s+/i, '');
  s = s.replace(/\s+(?:Porn\s+Movie|Full\s+Movie|Movie|Video)?\s*Online\s+Free\s*$/i, '');
  s = s.replace(/\s*[-|–]\s*(?:PornKino|SpeedPorn)\s*$/i, '');
  return s.trim().slice(0, 160);
}

async function fetchTimed(url: string, init: RequestInit = {}, timeoutMs = 6000): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal, redirect: 'follow' });
  } finally {
    clearTimeout(timer);
  }
}

function unpackDeanEdwards(p: string, a: number, c: number, k: string[]): string {
  const chars = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const baseN = (num: number, base: number): string => {
    if (num === 0) return '0';
    let n = num;
    let out = '';
    while (n > 0) {
      out = chars[n % base] + out;
      n = Math.floor(n / base);
    }
    return out;
  };
  const dict = new Map<string, string>();
  for (let i = c - 1; i >= 0; i--) {
    const key = baseN(i, a);
    dict.set(key, k[i] || key);
  }
  return p.replace(/\b\w+\b/g, (tok) => dict.get(tok) ?? tok);
}

async function quickProbeMixDropSize(embedUrl: string, pageReferer: string): Promise<number | null> {
  try {
    const r = await fetchTimed(embedUrl, { headers: { 'User-Agent': BROWSER_UA, Referer: pageReferer } }, 5000);
    if (!r.ok) return null;
    const html = await r.text();
    const pat =
      /eval\(function\(p,a,c,k,e,[dr]\)\{[\s\S]*?\}\('((?:\\.|[^'\\])*)'\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*'((?:\\.|[^'\\])*)'\.split\('\|'\)/g;
    let m: RegExpExecArray | null;
    let mp4Url = '';
    while ((m = pat.exec(html)) !== null) {
      const p = m[1].replace(/\\'/g, "'").replace(/\\\\/g, '\\');
      const unpacked = unpackDeanEdwards(p, Number(m[2]), Number(m[3]), m[4].split('|'));
      const wm = unpacked.match(/wurl\s*=\s*"([^"]+)"/) || unpacked.match(/https?:\/\/[^\s"'<>\\]+\.mp4[^\s"'<>\\]*/);
      if (wm) {
        let u = wm[1] || wm[0];
        if (u.startsWith('//')) u = 'https:' + u;
        if (u.startsWith('http')) {
          mp4Url = u;
          break;
        }
      }
    }
    if (!mp4Url) return null;
    const pr = await fetchTimed(
      mp4Url,
      {
        method: 'GET',
        headers: { 'User-Agent': BROWSER_UA, Referer: r.url || embedUrl, Range: 'bytes=0-0' },
      },
      4500,
    );
    const cr = pr.headers.get('Content-Range') || '';
    const mt = cr.match(/\/(\d+)$/);
    try {
      await pr.body?.cancel();
    } catch {
      /* ignore */
    }
    if (mt) return Number(mt[1]);
    const cl = pr.headers.get('Content-Length');
    if (cl && /^\d+$/.test(cl) && Number(cl) > 1000) return Number(cl);
  } catch {
    /* non-fatal */
  }
  return null;
}

export interface EmbedPreflightMeta {
  ok: boolean;
  notFound?: boolean;
  httpStatus?: number;
  title?: string;
  mirrors: Array<{ kind: 'mixdrop' | 'voe' | 'lulustream'; label: string; url: string }>;
  sizeBytes?: number | null;
  error?: string;
}

export function extractEmbedMirrorsFromHtml(
  pageHtml: string,
): { title: string; mirrors: Array<{ kind: 'mixdrop' | 'voe' | 'lulustream'; label: string; url: string }> } {
  const h1 = pageHtml.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  const ttl = pageHtml.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = cleanEmbedTitle(h1 ? h1[1] : ttl ? ttl[1] : '');

  const mirrors: Array<{ kind: 'mixdrop' | 'voe' | 'lulustream'; label: string; url: string }> = [];
  const seen = new Set<string>();
  const add = (url: string, label = '', hint = '') => {
    const clean = url.trim();
    if (!/^https?:\/\//i.test(clean) || seen.has(clean)) return;
    const kind = classifyEmbedHost(clean, hint || label);
    if (!kind) return;
    seen.add(clean);
    mirrors.push({ kind, label: label || kind, url: clean });
  };

  const dsRe = /data-servers="([^"]+)"/gi;
  let m: RegExpExecArray | null;
  while ((m = dsRe.exec(pageHtml)) !== null) {
    try {
      const arr = JSON.parse(decodeHtml(m[1]));
      if (Array.isArray(arr)) {
        for (const it of arr) {
          if (it && typeof it === 'object' && typeof it.u === 'string') {
            add(it.u, String(it.l || ''), String(it.x || ''));
          }
        }
      }
    } catch {
      /* ignore malformed attribute */
    }
  }

  const ifRe = /<iframe[^>]+src=["'](https?:\/\/[^"']+)["']/gi;
  while ((m = ifRe.exec(pageHtml)) !== null) {
    add(m[1]);
  }

  return { title, mirrors };
}

export interface EdgeWorkerProbeResult {
  ok: boolean;
  status?: number;
  finalUrl?: string;
  contentType?: string;
  contentDisposition?: string | null;
  sizeBytes?: number | null;
  acceptRanges?: boolean;
  title?: string | null;
  mirrors?: Array<{ kind: 'mixdrop' | 'voe' | 'lulustream'; label: string; url: string }>;
  error?: string;
}

export async function callEdgeWorkerProbe(
  env: Env | undefined,
  url: string,
  mode: 'embed' | 'head' | 'html' = 'embed',
  headers?: Record<string, string>,
): Promise<EdgeWorkerProbeResult | null> {
  const base = (env?.EDGE_WORKER_URL || '').trim().replace(/\/$/, '');
  const secret = (env?.WEBHOOK_SECRET || '').trim();
  if (!base || !secret) return null;
  try {
    const path = '/probe';
    const bodyStr = JSON.stringify({ url, mode, ...(headers ? { headers } : {}) });
    const ts = String(Math.floor(Date.now() / 1000));
    const sig = await hmacSha256Hex(secret, `${ts}.POST.${path}.${bodyStr}`);
    const r = await fetchTimed(
      `${base}${path}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Squash-Timestamp': ts,
          'X-Squash-Signature': sig,
        },
        body: bodyStr,
      },
      7500,
    );
    if (!r.ok) return null;
    return (await r.json()) as EdgeWorkerProbeResult;
  } catch {
    return null;
  }
}

export async function resolveEmbedPreflight(
  rawUrl: string,
  env?: Env,
  prefetchedHtml?: string,
): Promise<EmbedPreflightMeta> {
  const trimmed = rawUrl.trim();
  const standalone = classifyEmbedHost(trimmed);
  if (standalone) {
    const sizeBytes = standalone === 'mixdrop' ? await quickProbeMixDropSize(trimmed, trimmed) : null;
    return {
      ok: true,
      httpStatus: 200,
      mirrors: [
        {
          kind: standalone,
          label: standalone === 'mixdrop' ? 'MixDrop' : standalone === 'voe' ? 'VOE' : 'LuluStream',
          url: trimmed,
        },
      ],
      sizeBytes,
    };
  }

  let title = '';
  let mirrors: Array<{ kind: 'mixdrop' | 'voe' | 'lulustream'; label: string; url: string }> = [];
  let lastStatus: number | undefined;
  let notFound = false;

  if (prefetchedHtml) {
    const extracted = extractEmbedMirrorsFromHtml(prefetchedHtml);
    title = extracted.title;
    mirrors = extracted.mirrors;
  } else {
    let host = '';
    try {
      host = new URL(trimmed).hostname.toLowerCase();
    } catch {
      /* ignore */
    }
    const preferEdgeWorker = Boolean(env?.EDGE_WORKER_URL && EMBED_PAGE_HOST_RE.test(host));
    let resolvedViaEdge = false;

    // For known Cloudflare-protected embed hosts (pornkino/speedporn), go straight through
    // the Cloudflare Edge Worker to skip Vercel's guaranteed HTTP 403 round-trip.
    if (preferEdgeWorker) {
      const cfRes = await callEdgeWorkerProbe(env, trimmed, 'embed');
      if (cfRes) {
        lastStatus = cfRes.status ?? lastStatus;
        if (cfRes.status === 404 || cfRes.status === 410) {
          notFound = true;
          resolvedViaEdge = true;
        } else if (cfRes.ok && Array.isArray(cfRes.mirrors)) {
          title = (cfRes.title || '').trim();
          mirrors = cfRes.mirrors;
          resolvedViaEdge = true;
        }
      }
    }

    if (!resolvedViaEdge && !notFound) {
      let directOk = false;
      try {
        const r = await fetchTimed(trimmed, { headers: PAGE_HEADERS }, 5500);
        lastStatus = r.status;
        if (r.status === 404 || r.status === 410) {
          notFound = true;
        } else if (r.ok) {
          const extracted = extractEmbedMirrorsFromHtml(await r.text());
          title = extracted.title;
          mirrors = extracted.mirrors;
          directOk = true;
        }
      } catch {
        /* fall through to Cloudflare Edge Worker */
      }

      if (!directOk && !notFound && !preferEdgeWorker && env?.EDGE_WORKER_URL) {
        const cfRes = await callEdgeWorkerProbe(env, trimmed, 'embed');
        if (cfRes) {
          lastStatus = cfRes.status ?? lastStatus;
          if (cfRes.status === 404 || cfRes.status === 410) {
            notFound = true;
          } else if (cfRes.ok && Array.isArray(cfRes.mirrors)) {
            title = (cfRes.title || '').trim();
            mirrors = cfRes.mirrors;
          }
        }
      }
    }
  }

  if (notFound) {
    return { ok: false, notFound: true, httpStatus: lastStatus || 404, mirrors: [], error: `Page not found (HTTP ${lastStatus || 404})` };
  }
  if (mirrors.length === 0) {
    return {
      ok: false,
      httpStatus: lastStatus,
      title: title || undefined,
      mirrors: [],
      error: lastStatus && lastStatus !== 200
        ? `Edge probe got HTTP ${lastStatus} — ready to dispatch (runner will try extracting best mirror directly).`
        : 'No supported captcha-free mirrors (MixDrop / VOE / LuluStream) found on page.',
    };
  }

  const firstMixDrop = mirrors.find((x) => x.kind === 'mixdrop');
  const sizeBytes = firstMixDrop ? await quickProbeMixDropSize(firstMixDrop.url, trimmed) : null;

  return {
    ok: true,
    httpStatus: 200,
    title: title || undefined,
    mirrors,
    sizeBytes,
  };
}
