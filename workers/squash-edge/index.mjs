/**
 * General Squash Edge Worker (Cloudflare Workers)
 *
 * HMAC-authenticated helper used by Squash for:
 *  - Multi-mirror streaming page probes (Pornkino, SpeedPorn, generic data-servers pages)
 *    where AWS/Vercel IPs get HTTP 403 but Cloudflare edge gets HTTP 200.
 *  - General HTTP HEAD/Range metadata probes & extensible future edge helpers.
 *  - 1-minute Cron Trigger (`scheduled`) calling signed POST /api/webhook/maintenance for:
 *      1) 24/7 Seedbox 100% auto-handoff to GitHub Actions runners
 *      2) Background GitHub job & Telegram relay reconciliation when browser tab is closed
 *      3) Periodic housekeeping (expired previews, old workflow logs, stale inspections/payloads)
 *
 * Bindings required:
 *  - WEBHOOK_SECRET (secret): HMAC-SHA256 secret shared with Squash API
 *  - WEBHOOK_BASE_URL (plain_text, optional): defaults to https://squashvid.vercel.app
 *  - MEDIA_GITHUB_REPO (plain_text, optional): private GitHub repo storing Release Asset previews
 *  - MEDIA_GITHUB_TOKEN (secret, optional): single-repo fine-grained PAT for MEDIA_GITHUB_REPO
 */

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';

const MIXDROP_HOST_RE = /(^|\.)(?:mixdrop|mxdrop|mdy48tn97|mdfx9dc8n|md3b0j6hj)\.[a-z]{2,}$/i;
const VOE_HOST_RE = /(^|\.)voe\.[a-z]{2,}$/i;
const LULU_HOST_RE = /(^|\.)(?:lulustream|luluvdo|luluvid|lplaygo|lulu)\.[a-z]{2,}$/i;

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

function isPublicHttpUrl(raw) {
  let u;
  try {
    u = new URL(String(raw || '').trim());
  } catch {
    return false;
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
  const h = u.hostname.toLowerCase();
  if (
    h === 'localhost' ||
    h.endsWith('.local') ||
    h.endsWith('.internal') ||
    /^(127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(h) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(h) ||
    h.includes(':')
  ) {
    return false;
  }
  return true;
}

async function signHmacHex(secret, message) {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(String(secret || '').trim()),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const data = typeof message === 'string' ? new TextEncoder().encode(message) : message;
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, data));
  return Array.from(mac)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function verifyHmac(request, secret, bodyBytes) {
  const ts = request.headers.get('X-Squash-Timestamp') || '';
  const sig = (request.headers.get('X-Squash-Signature') || '').trim().toLowerCase();
  if (!secret || !ts || !sig || !/^\d+$/.test(ts)) return false;
  const age = Math.abs(Math.floor(Date.now() / 1000) - Number(ts));
  if (age > 300) return false;

  const url = new URL(request.url);
  const prefix = new TextEncoder().encode(`${ts}.${request.method.toUpperCase()}.${url.pathname}.`);
  const input = new Uint8Array(prefix.length + bodyBytes.length);
  input.set(prefix, 0);
  input.set(bodyBytes, prefix.length);

  const expected = await signHmacHex(secret, input);
  if (expected.length !== sig.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ sig.charCodeAt(i);
  return diff === 0;
}

function decodeHtml(s) {
  return s
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
}

function cleanEmbedTitle(raw) {
  if (!raw) return '';
  let s = decodeHtml(String(raw).replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
  s = s.replace(/^(?:Screening|Watch)\s*[:\-]?\s+/i, '');
  s = s.replace(/\s+(?:Porn\s+Movie|Full\s+Movie|Movie|Video)?\s*Online\s+Free\s*$/i, '');
  s = s.replace(/\s*[-|–]\s*(?:PornKino|SpeedPorn)\s*$/i, '');
  return s.trim().slice(0, 160);
}

function classifyMirror(url, hint = '') {
  const lowHint = String(hint || '').toLowerCase();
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

function extractEmbedMirrors(pageHtml) {
  const h1 = pageHtml.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  const ttl = pageHtml.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = cleanEmbedTitle(h1 ? h1[1] : ttl ? ttl[1] : '');

  const mirrors = [];
  const seen = new Set();
  const add = (url, label = '', hint = '') => {
    const clean = String(url || '').trim();
    if (!/^https?:\/\//i.test(clean) || seen.has(clean)) return;
    const kind = classifyMirror(clean, hint || label);
    if (!kind) return;
    seen.add(clean);
    mirrors.push({ kind, label: label || kind, url: clean });
  };

  const dsRe = /data-servers="([^"]+)"/gi;
  let m;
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
      /* ignore */
    }
  }

  const ifRe = /<iframe[^>]+src=["'](https?:\/\/[^"']+)["']/gi;
  while ((m = ifRe.exec(pageHtml)) !== null) {
    add(m[1]);
  }

  return { title, mirrors };
}

function timingSafeEqualHex(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function sniffImageMime(bytes, fallback = 'image/webp') {
  if (bytes.length >= 12 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) {
    return 'image/webp';
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  if (bytes.length >= 4 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return 'image/png';
  }
  return fallback;
}

async function fetchWithRetry(url, init, attempts = 2) {
  let lastErr = null;
  for (let i = 0; i < attempts; i++) {
    try {
      const resp = await fetch(url, init);
      if (resp.status < 500 || i === attempts - 1) return resp;
    } catch (err) {
      lastErr = err;
      if (i === attempts - 1) throw err;
    }
    await new Promise((r) => setTimeout(r, 350 * (i + 1)));
  }
  throw lastErr || new Error('Fetch failed');
}

async function handleMediaAssetRequest(request, env, ctx, assetId) {
  const url = new URL(request.url);
  const exp = (url.searchParams.get('exp') || '').trim();
  const sig = (url.searchParams.get('sig') || '').trim().toLowerCase();
  const secret = String(env.WEBHOOK_SECRET || '').trim();
  if (!secret || !/^\d+$/.test(exp) || !sig) {
    return new Response('Forbidden', { status: 403, headers: { 'Cache-Control': 'no-store' } });
  }
  if (Number(exp) < Math.floor(Date.now() / 1000)) {
    return new Response('Expired', { status: 403, headers: { 'Cache-Control': 'no-store' } });
  }
  const expected = await signHmacHex(secret, `media:gh:${assetId}:${exp}`);
  if (!timingSafeEqualHex(expected, sig)) {
    return new Response('Forbidden', { status: 403, headers: { 'Cache-Control': 'no-store' } });
  }

  const repo = String(env.MEDIA_GITHUB_REPO || '').trim();
  const token = String(env.MEDIA_GITHUB_TOKEN || '').trim();
  if (!repo || !token) {
    return new Response('Media storage not configured', { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }

  const cache = caches.default;
  const cacheKey = new Request(`https://squash-media.cache/gh/${assetId}`, { method: 'GET' });
  const cached = await cache.match(cacheKey);
  if (cached) {
    const outHeaders = new Headers(cached.headers);
    outHeaders.set('Cache-Control', 'private, max-age=2592000, immutable');
    outHeaders.set('X-Content-Type-Options', 'nosniff');
    outHeaders.set('X-Media-Cache', 'HIT');
    return new Response(request.method === 'HEAD' ? null : cached.body, {
      status: 200,
      headers: outHeaders,
    });
  }

  let apiResp;
  try {
    apiResp = await fetchWithRetry(`https://api.github.com/repos/${repo}/releases/assets/${assetId}`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/octet-stream',
        'User-Agent': 'Squash-Edge',
        'X-GitHub-Api-Version': '2022-11-28',
      },
      redirect: 'manual',
    }, 2);
  } catch {
    return new Response('Upstream unavailable', { status: 502, headers: { 'Cache-Control': 'no-store' } });
  }

  let blobResp = apiResp;
  if (apiResp.status >= 300 && apiResp.status < 400) {
    const loc = apiResp.headers.get('Location');
    if (!loc) {
      return new Response('Upstream redirect missing Location', { status: 502, headers: { 'Cache-Control': 'no-store' } });
    }
    // Strip Authorization header before fetching Azure Blob (objects.githubusercontent.com rejects Bearer auth)
    try {
      blobResp = await fetchWithRetry(loc, {
        method: 'GET',
        headers: { 'User-Agent': 'Squash-Edge' },
        redirect: 'follow',
      }, 2);
    } catch {
      return new Response('Upstream blob unavailable', { status: 502, headers: { 'Cache-Control': 'no-store' } });
    }
  }

  if (!blobResp.ok) {
    return new Response(blobResp.status === 404 ? 'Not Found' : 'Upstream error', {
      status: blobResp.status === 404 ? 404 : 502,
      headers: { 'Cache-Control': 'no-store' },
    });
  }

  const buf = await blobResp.arrayBuffer();
  const bytes = new Uint8Array(buf);
  const rawCt = (blobResp.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase();
  const mime = rawCt.startsWith('image/') ? rawCt : sniffImageMime(bytes, 'image/webp');

  const cacheResp = new Response(buf, {
    status: 200,
    headers: {
      'Content-Type': mime,
      'Cache-Control': 'public, max-age=31536000, immutable',
    },
  });
  ctx.waitUntil(cache.put(cacheKey, cacheResp.clone()));

  return new Response(request.method === 'HEAD' ? null : buf, {
    status: 200,
    headers: {
      'Content-Type': mime,
      'Cache-Control': 'private, max-age=2592000, immutable',
      'X-Content-Type-Options': 'nosniff',
      'X-Media-Cache': 'MISS',
    },
  });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (request.method === 'GET' && url.pathname === '/health') {
      return json({
        ok: true,
        service: 'squash-edge',
        cron: true,
        media: Boolean(env.MEDIA_GITHUB_REPO && env.MEDIA_GITHUB_TOKEN),
      });
    }

    const mMedia = url.pathname.match(/^\/media\/gh\/(\d{1,20})$/);
    if (mMedia && (request.method === 'GET' || request.method === 'HEAD')) {
      return handleMediaAssetRequest(request, env, ctx, mMedia[1]);
    }

    if (request.method !== 'POST' || url.pathname !== '/probe') {
      return json({ ok: false, error: 'Not found' }, 404);
    }

    const bodyBytes = new Uint8Array(await request.arrayBuffer());
    const valid = await verifyHmac(request, env.WEBHOOK_SECRET, bodyBytes);
    if (!valid) {
      return json({ ok: false, error: 'Unauthorized' }, 401);
    }

    let body = {};
    try {
      body = JSON.parse(new TextDecoder().decode(bodyBytes) || '{}');
    } catch {
      return json({ ok: false, error: 'Invalid JSON' }, 400);
    }

    const targetUrl = String(body.url || '').trim();
    const mode = String(body.mode || 'embed').toLowerCase();
    if (!isPublicHttpUrl(targetUrl)) {
      return json({ ok: false, error: 'Invalid or disallowed target URL' }, 400);
    }

    const extraHeaders = body.headers && typeof body.headers === 'object' ? body.headers : {};
    const reqHeaders = {
      'User-Agent': BROWSER_UA,
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'en-US,en;q=0.9',
      ...extraHeaders,
    };

    try {
      if (mode === 'head') {
        let resp = await fetch(targetUrl, { method: 'HEAD', headers: reqHeaders, redirect: 'follow' });
        let sizeBytes = null;
        let acceptRanges = (resp.headers.get('Accept-Ranges') || '').toLowerCase().includes('bytes');
        if (resp.status === 405 || resp.status === 403 || !resp.headers.get('Content-Length')) {
          const rGet = await fetch(targetUrl, {
            method: 'GET',
            headers: { ...reqHeaders, Range: 'bytes=0-0' },
            redirect: 'follow',
          });
          if (rGet.status === 206 || rGet.status === 200) {
            resp = rGet;
            const cr = rGet.headers.get('Content-Range') || '';
            const mt = cr.match(/\/(\d+)$/);
            if (mt) {
              sizeBytes = Number(mt[1]);
              acceptRanges = true;
            }
          }
          try {
            await rGet.body?.cancel();
          } catch {
            /* ignore */
          }
        }
        if (sizeBytes === null) {
          const cl = resp.headers.get('Content-Length');
          if (cl && /^\d+$/.test(cl)) sizeBytes = Number(cl);
        }
        return json({
          ok: resp.ok || resp.status === 206,
          status: resp.status,
          finalUrl: resp.url || targetUrl,
          contentType: (resp.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase(),
          contentDisposition: resp.headers.get('Content-Disposition') || null,
          sizeBytes,
          acceptRanges,
        });
      }

      const resp = await fetch(targetUrl, { method: 'GET', headers: reqHeaders, redirect: 'follow' });
      const contentType = (resp.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase();
      if (!resp.ok) {
        return json({ ok: false, status: resp.status, finalUrl: resp.url || targetUrl, contentType });
      }
      const html = await resp.text();
      if (mode === 'html') {
        return json({
          ok: true,
          status: resp.status,
          finalUrl: resp.url || targetUrl,
          contentType,
          html: html.slice(0, 260_000),
        });
      }

      const { title, mirrors } = extractEmbedMirrors(html);
      return json({
        ok: true,
        status: resp.status,
        finalUrl: resp.url || targetUrl,
        contentType,
        title: title || null,
        mirrors,
      });
    } catch (err) {
      return json({ ok: false, status: 502, error: err instanceof Error ? err.message : String(err) }, 502);
    }
  },

  async scheduled(controller, env, ctx) {
    const run = async () => {
      const secret = String(env.WEBHOOK_SECRET || '').trim();
      if (!secret) return;
      const base = String(env.WEBHOOK_BASE_URL || 'https://squashvid.vercel.app')
        .trim()
        .replace(/\/+$/, '');
      const path = '/api/webhook/maintenance';
      const bodyStr = JSON.stringify({
        source: 'cron',
        scheduledTime: controller?.scheduledTime || Date.now(),
      });
      const ts = String(Math.floor(Date.now() / 1000));
      const sig = await signHmacHex(secret, `${ts}.POST.${path}.${bodyStr}`);
      const resp = await fetch(`${base}${path}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Squash-Timestamp': ts,
          'X-Squash-Signature': sig,
        },
        body: bodyStr,
      });
      if (!resp.ok) {
        const text = await resp.text().catch(() => '');
        console.error(`[squash-edge cron] maintenance HTTP ${resp.status}: ${text.slice(0, 200)}`);
      }
    };
    ctx.waitUntil(run().catch((err) => console.error('[squash-edge cron] error:', err)));
  },
};
