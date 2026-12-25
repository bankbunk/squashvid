import type { Env } from './env.ts';
import type { InspectedFileItem, PreflightItemResult, SourceType } from '../../shared/types.ts';
import { ARCHIVE_EXTENSIONS, VIDEO_EXTENSIONS } from '../../shared/presets.ts';
import { isSplitArchivePartName } from '../../shared/split-archives.ts';
import { classifyTorrentTrackers, computeTorrentInfoHash, extractMagnetTrackers, parseTorrentBytes } from '../../shared/bencode.ts';
import { isAllowedHttpUrl, nowIso, randomId } from './env.ts';
import { sha256Hex, toBase64 } from './crypto.ts';
import { BUNKR_HOST_RE, resolveBunkrAlbumMeta, resolveBunkrFileMeta } from './bunkr.ts';
import { callEdgeWorkerProbe, extractEmbedMirrorsFromHtml, isEmbedSourceHost, resolveEmbedPreflight } from './embed.ts';

const GIB = 1024 ** 3;
const DEFAULT_FREE_BYTES = 14 * GIB;
const MAX_RUNNER_INPUT_BYTES = 58 * GIB;
const DEFAULT_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';

const YTDLP_HOSTS = [
  'youtube.com', 'youtu.be', 'vimeo.com', 'dailymotion.com', 'twitch.tv',
  'twitter.com', 'x.com', 'reddit.com', 'v.redd.it', 'tiktok.com',
  'instagram.com', 'facebook.com', 'fb.watch', 'bilibili.com',
  'nicovideo.jp', 'soundcloud.com', 'bandcamp.com', 'rumble.com',
  'odysee.com', 'kick.com', 'streamable.com', 'patreon.com', 'loom.com',
  'vk.com', 'ok.ru',
];

function getExt(pathStr: string): string {
  const clean = pathStr.split('?')[0].split('#')[0];
  const base = clean.split('/').pop() || '';
  const dot = base.lastIndexOf('.');
  return dot >= 0 ? base.slice(dot).toLowerCase() : '';
}

export function classifySourceUrl(rawUrl: string, override: SourceType = 'auto'): SourceType {
  if (override && override !== 'auto') return override;
  const trimmed = rawUrl.trim();
  const low = trimmed.toLowerCase();
  if (low.startsWith('magnet:')) return 'magnet';
  if (low.startsWith('telegram://')) return 'telegram';
  if (low.startsWith('torrent://') || low.startsWith('seedbox://')) return 'torrent';

  let u: URL;
  try {
    u = new URL(trimmed);
  } catch {
    return 'direct';
  }
  const host = u.hostname.toLowerCase();
  const path = u.pathname.toLowerCase();

  if (path.endsWith('.torrent')) return 'torrent';
  if (path.endsWith('.m3u8') || path.endsWith('.mpd')) return 'hls';
  if (host.includes('pixeldrain.com') || host.includes('pixeldrain.net')) return 'pixeldrain';
  if ((host === 'gofile.io' || host === 'www.gofile.io') && path.startsWith('/d/')) return 'gofile';
  if ((host === 'gofile.io' || host.endsWith('.gofile.io')) && path.startsWith('/download/')) return 'direct';
  if (host.includes('drive.google.com') || host.includes('drive.usercontent.google.com')) return 'gdrive';
  if (host.includes('dropbox.com') || host.includes('dropboxusercontent.com')) return 'dropbox';
  if (host.includes('mediafire.com')) return 'mediafire';
  if (host === 'mega.nz' || host.endsWith('.mega.nz') || host === 'mega.co.nz') return 'mega';
  if (BUNKR_HOST_RE.test(host)) return 'bunkr';
  if (isEmbedSourceHost(host)) return 'embed';
  if (
    path.endsWith('.tar.gz') ||
    path.endsWith('.tar.xz') ||
    path.endsWith('.tar.bz2') ||
    ARCHIVE_EXTENSIONS.has(getExt(path))
  ) {
    return 'archive';
  }
  if (VIDEO_EXTENSIONS.has(getExt(path))) return 'direct';
  if (YTDLP_HOSTS.some((d) => host.includes(d))) return 'ytdlp';
  return 'direct';
}

export function extractMagnetName(uri: string): string | undefined {
  const m = uri.match(/[?&]dn=([^&]+)/i);
  if (!m) return undefined;
  try {
    return decodeURIComponent(m[1].replace(/\+/g, ' '));
  } catch {
    return m[1];
  }
}

export function filenameFromUrl(url: string): string {
  if (url.toLowerCase().startsWith('magnet:')) {
    return extractMagnetName(url) || 'Magnet Torrent';
  }
  if (url.toLowerCase().startsWith('telegram://')) {
    try {
      const u = new URL(url);
      const nm = u.searchParams.get('name');
      if (nm) return decodeURIComponent(nm).slice(0, 140);
      const seg = u.pathname.split('/').filter(Boolean).pop();
      return seg ? `telegram_${seg}.mp4` : 'Telegram Video';
    } catch {
      return 'Telegram Video';
    }
  }
  if (url.toLowerCase().startsWith('torrent://') || url.toLowerCase().startsWith('seedbox://')) {
    const rest = url.slice(url.indexOf('://') + 3);
    const seg = rest.split('/').filter(Boolean).pop() || rest;
    try {
      return decodeURIComponent(seg).slice(0, 140) || 'Torrent';
    } catch {
      return seg.slice(0, 140) || 'Torrent';
    }
  }
  try {
    const u = new URL(url);
    const seg = u.pathname.split('/').filter(Boolean).pop();
    if (seg) return decodeURIComponent(seg).slice(0, 140);
    return u.hostname;
  } catch {
    return 'Video';
  }
}

function parseContentDisposition(cd: string | null): string | undefined {
  if (!cd) return undefined;
  const utf = cd.match(/filename\*=UTF-8''([^;]+)/i);
  if (utf) {
    try {
      return decodeURIComponent(utf[1].trim());
    } catch {
      return utf[1].trim();
    }
  }
  const std = cd.match(/filename="?([^";]+)"?/i);
  return std ? std[1].trim() : undefined;
}

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs = 6500): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal, redirect: 'follow' });
  } finally {
    clearTimeout(timer);
  }
}

function diskFlags(sizeBytes: number | null | undefined, isArchive = false) {
  if (!sizeBytes || sizeBytes <= 0) {
    return { needsDiskCleanup: undefined, exceedsRunnerDisk: false };
  }
  const req = isArchive
    ? sizeBytes * 2.4 + 2.5 * GIB
    : sizeBytes + Math.min(sizeBytes, 2.5 * GIB) + 2.5 * GIB;
  return {
    needsDiskCleanup: req > DEFAULT_FREE_BYTES,
    exceedsRunnerDisk: sizeBytes > MAX_RUNNER_INPUT_BYTES,
  };
}

async function findDuplicate(
  env: Env,
  normalizedUrl: string,
  allowPrivate = true,
): Promise<PreflightItemResult['duplicateJob']> {
  const hash = await sha256Hex(normalizedUrl);
  const visAnd = allowPrivate ? '' : "AND COALESCE(j.visibility, 'shared') = 'shared'";
  const row = await env.DB.prepare(
    `SELECT j.id, j.title, j.completed_at, j.preset_name, j.album_url,
            (SELECT f.url FROM job_files f WHERE f.job_id = j.id ORDER BY f.part_index ASC LIMIT 1) AS first_url
     FROM jobs j
     WHERE j.source_url_hash = ? AND j.status = 'completed' ${visAnd}
     ORDER BY j.completed_at DESC LIMIT 1`,
  )
    .bind(hash)
    .first<{
      id: string;
      title: string;
      completed_at: string;
      preset_name: string;
      album_url: string | null;
      first_url: string | null;
    }>();
  if (!row) return null;
  return {
    id: row.id,
    title: row.title,
    completedAt: row.completed_at,
    presetName: row.preset_name,
    firstUrl: row.first_url || undefined,
    albumUrl: row.album_url,
  };
}

function parseHlsManifest(text: string): {
  variants: Array<{ resolution: string; bandwidthKbps: number }>;
  durationSec: number | null;
} {
  const variants: Array<{ resolution: string; bandwidthKbps: number }> = [];
  const lines = text.split(/\r?\n/);
  let durSum = 0;
  let hasInf = false;
  for (const line of lines) {
    if (line.startsWith('#EXT-X-STREAM-INF:')) {
      const bw = line.match(/BANDWIDTH=(\d+)/i);
      const res = line.match(/RESOLUTION=(\d+x\d+)/i);
      variants.push({
        resolution: res ? res[1] : 'adaptive',
        bandwidthKbps: bw ? Math.round(Number(bw[1]) / 1000) : 0,
      });
    } else if (line.startsWith('#EXTINF:')) {
      const m = line.match(/#EXTINF:([0-9.]+)/);
      if (m) {
        durSum += Number(m[1]);
        hasInf = true;
      }
    }
  }
  variants.sort((a, b) => b.bandwidthKbps - a.bandwidthKbps);
  return { variants, durationSec: hasInf && durSum > 0 ? Math.round(durSum) : null };
}

export interface PreflightOptions {
  referer?: string;
  userAgent?: string;
  cookie?: string;
  sourceOverride?: SourceType;
  gofileTokens?: string[];
  allowPrivate?: boolean;
}

export async function runPreflightForUrl(
  env: Env,
  rawUrl: string,
  opts: PreflightOptions = {},
): Promise<PreflightItemResult & { inspectionId?: string }> {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { url: rawUrl, normalizedUrl: '', sourceType: 'direct', status: 'error', message: 'Empty URL' };
  }

  const sourceType = classifySourceUrl(trimmed, opts.sourceOverride || 'auto');
  const duplicateJob = await findDuplicate(env, trimmed, opts.allowPrivate !== false);

  // Magnet URI
  if (sourceType === 'magnet') {
    const valid = /^magnet:\?.*xt=urn:btih:[a-zA-Z0-9]{32,40}/i.test(trimmed) || /^magnet:\?.*xt=urn:btmh:/i.test(trimmed);
    const dn = extractMagnetName(trimmed) || 'Magnet Torrent';
    if (!valid) {
      return {
        url: rawUrl, normalizedUrl: trimmed, sourceType: 'magnet',
        status: 'error', message: 'Invalid magnet URI (missing btih info-hash)', duplicateJob,
      };
    }
    const magCls = classifyTorrentTrackers(false, extractMagnetTrackers(trimmed));
    return {
      url: rawUrl, normalizedUrl: trimmed, sourceType: 'magnet',
      status: 'unverified',
      filename: dn,
      isPrivate: magCls.isRatioTracked,
      trackerTier: magCls.tier,
      trackerLabel: magCls.trackerLabel,
      needsRemoteInspect: true,
      message: 'Valid magnet — use Remote Inspect to pick files (0 idle min) or dispatch full torrent.',
      duplicateJob,
    };
  }

  if (!isAllowedHttpUrl(trimmed)) {
    return {
      url: rawUrl, normalizedUrl: trimmed, sourceType,
      status: 'error', message: 'Invalid or blocked URL (only public http/https or magnet allowed)',
    };
  }

  const reqHeaders: Record<string, string> = {
    'User-Agent': opts.userAgent?.trim() || DEFAULT_UA,
  };
  if (opts.referer?.trim()) reqHeaders.Referer = opts.referer.trim();
  if (opts.cookie?.trim() && !opts.cookie.includes('\t')) {
    reqHeaders.Cookie = opts.cookie.trim().replace(/\r?\n/g, '; ');
  }
  const gofileTokenPool = Array.from(
    new Set(
      [(env.GOFILE_TOKEN || '').trim(), ...(opts.gofileTokens || []).map((t) => String(t || '').trim())].filter(
        (t) => t.length >= 8,
      ),
    ),
  );
  const gofileToken = gofileTokenPool[0] || '';
  let isGofileDirect = false;
  try {
    const pu = new URL(trimmed);
    const ph = pu.hostname.toLowerCase();
    isGofileDirect = (ph === 'gofile.io' || ph.endsWith('.gofile.io')) && pu.pathname.toLowerCase().startsWith('/download/');
    if (isGofileDirect) {
      if (gofileToken) {
        const curCookie = reqHeaders.Cookie || '';
        if (!/(^|;\s*)accountToken=/i.test(curCookie)) {
          reqHeaders.Cookie = curCookie ? `${curCookie}; accountToken=${gofileToken}` : `accountToken=${gofileToken}`;
        }
      }
      if (!reqHeaders.Referer) reqHeaders.Referer = 'https://gofile.io/';
    }
  } catch {
    // Ignore malformed URL (already validated above)
  }

  try {
    // 1. Remote .torrent file — INSTANT Bencode parsing right inside CF Worker!
    if (sourceType === 'torrent') {
      const res = await fetchWithTimeout(trimmed, { headers: reqHeaders }, 7000);
      if (!res.ok) {
        return {
          url: rawUrl, normalizedUrl: trimmed, sourceType: 'torrent',
          status: res.status === 404 || res.status === 410 ? 'error' : 'unverified',
          httpStatus: res.status,
          message: `Could not fetch .torrent (HTTP ${res.status})`,
          duplicateJob,
        };
      }
      const buf = new Uint8Array(await res.arrayBuffer());
      if (buf.byteLength > 2_000_000) {
        return {
          url: rawUrl, normalizedUrl: trimmed, sourceType: 'torrent',
          status: 'unverified', message: '.torrent file too large for instant preview; runner will handle it.',
          duplicateJob,
        };
      }
      const parsed = parseTorrentBytes(buf);
      const infoHash = await computeTorrentInfoHash(parsed).catch(() => null);
      const inspId = randomId('insp');
      const ts = nowIso();
      await env.DB.prepare(
        `INSERT INTO inspections (id, source_url, source_type, title, status, files_json, torrent_b64, total_size_bytes, created_at, updated_at)
         VALUES (?, ?, 'torrent', ?, 'ready', ?, ?, ?, ?, ?)`,
      )
        .bind(inspId, trimmed, parsed.name, JSON.stringify(parsed.files), toBase64(buf), parsed.totalSizeBytes, ts, ts)
        .run();
      const df = diskFlags(parsed.totalSizeBytes, false);
      const videoCount = parsed.files.filter((f) => f.isVideo).length;
      return {
        url: rawUrl, normalizedUrl: trimmed, sourceType: 'torrent',
        status: df.exceedsRunnerDisk ? 'error' : 'ready',
        httpStatus: 200,
        filename: parsed.name,
        sizeBytes: parsed.totalSizeBytes,
        files: parsed.files,
        infoHash,
        isPrivate: parsed.isRatioTracked,
        trackerTier: parsed.trackerTier,
        trackerLabel: parsed.trackerLabel,
        inspectionId: inspId,
        ...df,
        message: df.exceedsRunnerDisk
          ? `Torrent total exceeds ~58 GB runner max — select fewer files below!`
          : `Parsed ${parsed.files.length} file(s) (${videoCount} video) instantly · 0 Actions min used.`,
        duplicateJob,
      };
    }

    // 2. Pixeldrain native API
    if (sourceType === 'pixeldrain') {
      const mFile = trimmed.match(/pixeldrain\.(?:com|net)\/u\/([A-Za-z0-9_-]+)/);
      const mList = trimmed.match(/pixeldrain\.(?:com|net)\/l\/([A-Za-z0-9_-]+)/);
      if (mFile) {
        const r = await fetchWithTimeout(`https://pixeldrain.com/api/file/${mFile[1]}/info`, { headers: { Accept: 'application/json' } });
        if (r.status === 404) {
          return { url: rawUrl, normalizedUrl: trimmed, sourceType, status: 'error', httpStatus: 404, message: 'Pixeldrain file not found (404)', duplicateJob };
        }
        if (r.ok) {
          const info = (await r.json()) as { name?: string; size?: number; mime_type?: string; can_download?: boolean };
          const size = Number(info.size || 0) || null;
          const isArc = ARCHIVE_EXTENSIONS.has(getExt(info.name || ''));
          const df = diskFlags(size, isArc);
          return {
            url: rawUrl, normalizedUrl: trimmed, sourceType,
            status: df.exceedsRunnerDisk ? 'error' : 'ready',
            httpStatus: 200,
            filename: info.name,
            contentType: info.mime_type,
            sizeBytes: size,
            acceptRanges: true,
            ...df,
            message: df.exceedsRunnerDisk ? 'Exceeds ~58 GB runner disk cap' : 'Verified via Pixeldrain API',
            duplicateJob,
          };
        }
      } else if (mList) {
        const r = await fetchWithTimeout(`https://pixeldrain.com/api/list/${mList[1]}`, { headers: { Accept: 'application/json' } });
        if (r.ok) {
          const data = (await r.json()) as { title?: string; files?: Array<{ id: string; name: string; size: number }> };
          const files: InspectedFileItem[] = (data.files || []).map((f, i) => {
            const ext = getExt(f.name);
            return {
              id: String(i + 1),
              name: f.name,
              path: f.name,
              sizeBytes: f.size,
              isVideo: VIDEO_EXTENSIONS.has(ext),
              ext,
              directUrl: `https://pixeldrain.com/u/${f.id}`,
            };
          });
          const total = files.reduce((a, b) => a + (b.sizeBytes || 0), 0);
          const df = diskFlags(total, false);
          return {
            url: rawUrl, normalizedUrl: trimmed, sourceType,
            status: 'ready', httpStatus: 200,
            filename: data.title || 'Pixeldrain Album',
            sizeBytes: total,
            files,
            ...df,
            message: `Album with ${files.length} file(s) verified instantly`,
            duplicateJob,
          };
        }
      }
    }

    // 3. Gofile native API (official Bearer token; /contents/{id} requires Premium)
    if (sourceType === 'gofile') {
      const m = trimmed.match(/gofile\.io\/d\/([A-Za-z0-9_-]+)/);
      if (m) {
        if (gofileTokenPool.length === 0) {
          return {
            url: rawUrl, normalizedUrl: trimmed, sourceType,
            status: 'error', httpStatus: 401,
            filename: filenameFromUrl(trimmed),
            message: 'Gofile /d/ folder API requires a Premium token. Paste direct *.gofile.io/download/... link(s) instead.',
            duplicateJob,
          };
        }
        let lastStatus = 401;
        let lastApiStatus = 'error-notPremium';
        for (const tok of gofileTokenPool) {
          const cRes = await fetchWithTimeout(`https://api.gofile.io/contents/${m[1]}`, {
            headers: { Authorization: `Bearer ${tok}`, 'User-Agent': DEFAULT_UA },
          });
          lastStatus = cRes.status;
          const cj = (await cRes.json().catch(() => ({}))) as {
            status?: string;
            data?: {
              name?: string;
              password?: string;
              children?: Record<string, { type?: string; name?: string; size?: number }>;
            };
          };
          lastApiStatus = cj.status || `HTTP ${cRes.status}`;
          if (cj.status === 'error-notFound' || cRes.status === 404) {
            return { url: rawUrl, normalizedUrl: trimmed, sourceType, status: 'error', httpStatus: 404, message: 'Gofile folder not found or expired', duplicateJob };
          }
          if (cRes.ok && cj.status === 'ok' && cj.data) {
            const entries = Object.values(cj.data.children || {}).filter((c) => c.type === 'file');
            const files: InspectedFileItem[] = entries.map((c, i) => {
              const name = c.name || `file_${i + 1}`;
              const ext = getExt(name);
              return { id: String(i + 1), name, path: name, sizeBytes: Number(c.size || 0), isVideo: VIDEO_EXTENSIONS.has(ext), ext };
            });
            const total = files.reduce((a, b) => a + (b.sizeBytes || 0), 0);
            const df = diskFlags(total, false);
            return {
              url: rawUrl, normalizedUrl: trimmed, sourceType,
              status: files.length ? 'ready' : 'error',
              httpStatus: 200,
              filename: cj.data.name || `Gofile ${m[1]}`,
              sizeBytes: total,
              files,
              ...df,
              message: files.length ? `Gofile verified: ${files.length} file(s)` : 'Gofile folder is empty',
              duplicateJob,
            };
          }
        }
        if (lastApiStatus === 'error-notPremium' || lastStatus === 401) {
          return {
            url: rawUrl, normalizedUrl: trimmed, sourceType,
            status: 'error', httpStatus: 401,
            filename: filenameFromUrl(trimmed),
            message: 'Gofile /d/ folder listing requires a Premium plan (error-notPremium). Paste direct *.gofile.io/download/... file link(s) — saved Gofile tokens apply automatically.',
            duplicateJob,
          };
        }
        return {
          url: rawUrl, normalizedUrl: trimmed, sourceType,
          status: 'unverified', httpStatus: lastStatus,
          filename: filenameFromUrl(trimmed),
          message: `Gofile API returned ${lastApiStatus}.`,
          duplicateJob,
        };
      }
      return {
        url: rawUrl, normalizedUrl: trimmed, sourceType,
        status: 'error', filename: filenameFromUrl(trimmed),
        message: 'Invalid Gofile folder URL (expected gofile.io/d/<code>).', duplicateJob,
      };
    }

    // 3b. Direct *.gofile.io/download/... URL: test every configured Gofile token until one unlocks media
    if (isGofileDirect) {
      const manualCookie = opts.cookie?.trim() && !opts.cookie.includes('\t') ? opts.cookie.trim() : '';
      const hasManualAcct = /(^|;\s*)accountToken=/i.test(manualCookie);
      const candidates = hasManualAcct ? [''] : gofileTokenPool.length > 0 ? gofileTokenPool : [''];
      let lastHttp = 0;
      for (const tok of candidates) {
        const hdrs: Record<string, string> = {
          ...reqHeaders,
          Referer: reqHeaders.Referer || 'https://gofile.io/',
          Range: 'bytes=0-0',
        };
        if (tok) {
          const baseC = manualCookie.replace(/(^|;\s*)accountToken=[^;]*/gi, '').replace(/^;\s*|;\s*$/g, '');
          hdrs.Cookie = baseC ? `${baseC}; accountToken=${tok}` : `accountToken=${tok}`;
        }
        const r = await fetchWithTimeout(trimmed, { method: 'GET', headers: hdrs }, 6500).catch(() => null);
        if (!r) continue;
        lastHttp = r.status;
        const ct = (r.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase();
        const cr = r.headers.get('Content-Range') || '';
        const cl = r.headers.get('Content-Length');
        const disp = r.headers.get('Content-Disposition');
        const finalU = r.url || trimmed;
        try { await r.body?.cancel(); } catch { /* ignore */ }
        if ((r.status === 200 || r.status === 206) && !ct.includes('text/html')) {
          const cm = cr.match(/\/(\d+)$/);
          const sizeBytes = cm ? Number(cm[1]) : (cl && /^\d+$/.test(cl) ? Number(cl) : null);
          const fname = parseContentDisposition(disp) || filenameFromUrl(finalU) || filenameFromUrl(trimmed);
          const isArc = ARCHIVE_EXTENSIONS.has(getExt(fname));
          const df = diskFlags(sizeBytes, isArc);
          return {
            url: rawUrl,
            normalizedUrl: trimmed,
            sourceType: isArc ? 'archive' : 'direct',
            status: df.exceedsRunnerDisk ? 'error' : 'ready',
            httpStatus: r.status,
            filename: fname,
            contentType: ct,
            sizeBytes,
            acceptRanges: r.status === 206 || (r.headers.get('Accept-Ranges') || '').toLowerCase().includes('bytes'),
            ...df,
            message: df.exceedsRunnerDisk
              ? 'File exceeds ~58 GB runner disk cap'
              : `Gofile direct stream verified (${r.status})`,
            duplicateJob,
          };
        }
        if (r.status === 404 || r.status === 410) {
          return {
            url: rawUrl, normalizedUrl: trimmed, sourceType: 'direct',
            status: 'error', httpStatus: r.status, filename: filenameFromUrl(trimmed),
            message: `Gofile file not found or expired (HTTP ${r.status})`, duplicateJob,
          };
        }
      }
      return {
        url: rawUrl,
        normalizedUrl: trimmed,
        sourceType: 'direct',
        status: 'error',
        httpStatus: lastHttp || 403,
        filename: filenameFromUrl(trimmed),
        message:
          gofileTokenPool.length > 0
            ? `Gofile rejected all ${gofileTokenPool.length} saved token(s) — add the Gofile account token from the browser that opened this link in Settings → Gofile.`
            : 'Gofile direct link requires an account token — add your Gofile API token in Settings → Gofile.',
        duplicateJob,
      };
    }

    // 4. HLS .m3u8 manifest instant parser
    if (sourceType === 'hls' && trimmed.toLowerCase().split('?')[0].endsWith('.m3u8')) {
      const r = await fetchWithTimeout(trimmed, { headers: reqHeaders });
      if (r.status === 404 || r.status === 410) {
        return { url: rawUrl, normalizedUrl: trimmed, sourceType, status: 'error', httpStatus: r.status, message: `Stream not found (HTTP ${r.status})`, duplicateJob };
      }
      if (r.ok) {
        const text = await r.text();
        if (text.includes('#EXTM3U')) {
          const parsed = parseHlsManifest(text);
          const top = parsed.variants[0];
          return {
            url: rawUrl, normalizedUrl: trimmed, sourceType: 'hls',
            status: 'ready', httpStatus: 200,
            filename: filenameFromUrl(trimmed),
            durationSec: parsed.durationSec,
            hlsVariants: parsed.variants.slice(0, 6),
            message: top
              ? `HLS master playlist · up to ${top.resolution} (${top.bandwidthKbps} kbps)`
              : parsed.durationSec
                ? `HLS stream verified · ~${Math.round(parsed.durationSec / 60)} min`
                : 'Valid HLS manifest verified',
            duplicateJob,
          };
        }
      }
    }

    // 5. yt-dlp, MEGA, GDrive, MediaFire, Bunkr quick checks
    if (sourceType === 'mega') {
      return {
        url: rawUrl, normalizedUrl: trimmed, sourceType,
        status: 'unverified', filename: 'MEGA Link',
        message: 'MEGA uses end-to-end encryption — runner will fetch with megadl.',
        duplicateJob,
      };
    }

    if (sourceType === 'ytdlp') {
      // Quick oEmbed check for YouTube so we show real title instantly!
      if (/(youtube\.com|youtu\.be)/i.test(trimmed)) {
        const oe = await fetchWithTimeout(`https://www.youtube.com/oembed?url=${encodeURIComponent(trimmed)}&format=json`, {}, 4000).catch(() => null);
        if (oe && oe.ok) {
          const oj = (await oe.json()) as { title?: string; author_name?: string };
          const isPl = /[?&]list=/i.test(trimmed);
          return {
            url: rawUrl, normalizedUrl: trimmed, sourceType: 'ytdlp',
            status: 'ready', httpStatus: 200,
            filename: oj.title || 'YouTube Video',
            needsRemoteInspect: isPl,
            message: isPl ? 'YouTube playlist detected — use Remote Inspect to pick videos.' : `Verified · ${oj.author_name || 'YouTube'} (yt-dlp)`,
            duplicateJob,
          };
        }
      }
      return {
        url: rawUrl, normalizedUrl: trimmed, sourceType: 'ytdlp',
        status: 'unverified', filename: filenameFromUrl(trimmed),
        needsRemoteInspect: true,
        message: 'Media page (yt-dlp) — ready to dispatch, or run Remote Inspect for playlist/format list.',
        duplicateJob,
      };
    }

    if (sourceType === 'bunkr') {
      const parsedB = new URL(trimmed);
      if (/^\/a\/[A-Za-z0-9_-]+/i.test(parsedB.pathname)) {
        const alb = await resolveBunkrAlbumMeta(trimmed, env);
        if (alb.ok && alb.files.length > 0) {
          const files: InspectedFileItem[] = alb.files.map((f, i) => {
            const ext = getExt(f.name);
            return {
              id: String(i + 1),
              name: f.name,
              path: f.name,
              sizeBytes: f.sizeBytes,
              isVideo: VIDEO_EXTENSIONS.has(ext),
              ext,
              directUrl: f.directUrl,
            };
          });
          const total = files.reduce((a, b) => a + (b.sizeBytes || 0), 0);
          const df = diskFlags(total || null, false);
          return {
            url: rawUrl,
            normalizedUrl: trimmed,
            sourceType,
            status: 'ready',
            httpStatus: 200,
            filename: alb.title || filenameFromUrl(trimmed),
            sizeBytes: total || null,
            files,
            ...df,
            message: `Bunkr album verified · ${files.length} file${files.length === 1 ? '' : 's'}`,
            duplicateJob,
          };
        }
        return {
          url: rawUrl,
          normalizedUrl: trimmed,
          sourceType,
          status: alb.notFound ? 'error' : 'unverified',
          httpStatus: alb.httpStatus,
          filename: alb.title || filenameFromUrl(trimmed),
          message: alb.error || 'Could not inspect Bunkr album; runner will retry directly.',
          duplicateJob,
        };
      }

      const bf = await resolveBunkrFileMeta(trimmed, env);
      if (bf.ok) {
        const fname = bf.filename || filenameFromUrl(trimmed);
        const isArc = ARCHIVE_EXTENSIONS.has(getExt(fname)) || isSplitArchivePartName(fname);
        const df = diskFlags(bf.sizeBytes, isArc);
        return {
          url: rawUrl,
          normalizedUrl: trimmed,
          sourceType,
          status: df.exceedsRunnerDisk ? 'error' : 'ready',
          httpStatus: 200,
          filename: fname,
          sizeBytes: bf.sizeBytes ?? null,
          acceptRanges: true,
          ...df,
          message: df.exceedsRunnerDisk
            ? 'File exceeds ~58 GB runner disk cap'
            : bf.sizeBytes
              ? `Verified via Bunkr API · 16x resume supported${df.needsDiskCleanup ? ' · auto disk cleanup will run' : ''}`
              : 'Verified via Bunkr API',
          duplicateJob,
        };
      }
      return {
        url: rawUrl,
        normalizedUrl: trimmed,
        sourceType,
        status: bf.notFound ? 'error' : 'unverified',
        httpStatus: bf.httpStatus,
        filename: filenameFromUrl(trimmed),
        message: bf.error || 'Bunkr edge check failed — runner will retry with mirror fallback.',
        duplicateJob,
      };
    }

    if (sourceType === 'embed') {
      const em = await resolveEmbedPreflight(trimmed, env);
      if (em.ok && em.mirrors.length > 0) {
        const uniqueLabels = Array.from(new Set(em.mirrors.map((m) => m.label.replace(/\s+\d+$/, ''))));
        const baseName = em.title || filenameFromUrl(trimmed);
        const fname = /\.(mp4|mkv|webm|mov)$/i.test(baseName) ? baseName : `${baseName}.mp4`;
        const df = diskFlags(em.sizeBytes, false);
        return {
          url: rawUrl,
          normalizedUrl: trimmed,
          sourceType: 'embed',
          status: df.exceedsRunnerDisk ? 'error' : 'ready',
          httpStatus: 200,
          filename: fname,
          sizeBytes: em.sizeBytes ?? null,
          acceptRanges: em.mirrors.some((m) => m.kind === 'mixdrop'),
          ...df,
          message: df.exceedsRunnerDisk
            ? 'File exceeds ~58 GB runner disk cap'
            : `Verified · ${uniqueLabels.join(', ')} (runner auto-picks best quality)`,
          duplicateJob,
        };
      }
      return {
        url: rawUrl,
        normalizedUrl: trimmed,
        sourceType: 'embed',
        status: em.notFound ? 'error' : 'unverified',
        httpStatus: em.httpStatus,
        filename: em.title || filenameFromUrl(trimmed),
        message: em.error || 'Could not probe mirrors from edge — runner will retry directly.',
        duplicateJob,
      };
    }

    if (sourceType === 'gdrive' || sourceType === 'mediafire') {
      const r = await fetchWithTimeout(trimmed, { method: 'GET', headers: { ...reqHeaders, Range: 'bytes=0-2048' } }, 5000).catch(() => null);
      if (r && (r.status === 404 || r.status === 410)) {
        return { url: rawUrl, normalizedUrl: trimmed, sourceType, status: 'error', httpStatus: r.status, message: `Link appears deleted (HTTP ${r.status})`, duplicateJob };
      }
      return {
        url: rawUrl, normalizedUrl: trimmed, sourceType,
        status: r && r.ok ? 'ready' : 'unverified',
        httpStatus: r?.status,
        filename: filenameFromUrl(trimmed),
        message: r && r.ok ? `Reachable (${sourceType}) — runner will extract direct stream.` : `Host edge probe returned ${r?.status ?? 'timeout'}; runner will retry directly.`,
        duplicateJob,
      };
    }

    // 6. Direct / Archive / Dropbox HTTP HEAD (+ Range fallback)
    let probeUrl = trimmed;
    if (sourceType === 'dropbox') {
      const du = new URL(trimmed);
      du.searchParams.set('dl', '1');
      probeUrl = du.toString();
    }

    let resp = await fetchWithTimeout(probeUrl, { method: 'HEAD', headers: reqHeaders });
    let sizeBytes: number | null = null;
    let acceptRanges = (resp.headers.get('Accept-Ranges') || '').toLowerCase().includes('bytes');

    if (resp.status === 405 || resp.status === 403 || !resp.headers.get('Content-Length')) {
      const rGet = await fetchWithTimeout(probeUrl, {
        method: 'GET',
        headers: { ...reqHeaders, Range: 'bytes=0-0' },
      }).catch(() => null);
      if (rGet) {
        if (rGet.status === 206 || rGet.status === 200) {
          resp = rGet;
          const cr = rGet.headers.get('Content-Range') || '';
          const m = cr.match(/\/(\d+)$/);
          if (m) {
            sizeBytes = Number(m[1]);
            acceptRanges = true;
          }
        }
        try { await rGet.body?.cancel(); } catch { /* ignore */ }
      }
    }

    if (sizeBytes === null) {
      const cl = resp.headers.get('Content-Length');
      if (cl && /^\d+$/.test(cl)) sizeBytes = Number(cl);
    }

    const ctype = (resp.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase();
    const fname = parseContentDisposition(resp.headers.get('Content-Disposition')) || filenameFromUrl(resp.url || trimmed);
    const isArc = sourceType === 'archive' || ARCHIVE_EXTENSIONS.has(getExt(fname)) || isSplitArchivePartName(fname);
    const finalType: SourceType = isArc ? 'archive' : sourceType;

    if (resp.status === 404 || resp.status === 410) {
      return {
        url: rawUrl, normalizedUrl: trimmed, sourceType: finalType,
        status: 'error', httpStatus: resp.status, filename: fname,
        message: `File not found / expired (HTTP ${resp.status})`, duplicateJob,
      };
    }
    if (resp.status === 401 || resp.status === 403) {
      // Fallback via general Cloudflare Edge Worker (handles sister stream sites & hosts that block AWS IPs)
      if (resp.status === 403 && env.EDGE_WORKER_URL) {
        const cfHead = await callEdgeWorkerProbe(env, trimmed, 'head');
        if (cfHead?.ok && cfHead.contentType && !cfHead.contentType.includes('text/html')) {
          const cfName = parseContentDisposition(cfHead.contentDisposition || null) || filenameFromUrl(cfHead.finalUrl || trimmed);
          const cfArc = sourceType === 'archive' || ARCHIVE_EXTENSIONS.has(getExt(cfName)) || isSplitArchivePartName(cfName);
          const cfType: SourceType = cfArc ? 'archive' : sourceType;
          const df = diskFlags(cfHead.sizeBytes, cfArc);
          return {
            url: rawUrl,
            normalizedUrl: trimmed,
            sourceType: cfType,
            status: df.exceedsRunnerDisk ? 'error' : 'ready',
            httpStatus: cfHead.status || 200,
            filename: cfName,
            contentType: cfHead.contentType,
            sizeBytes: cfHead.sizeBytes ?? null,
            acceptRanges: Boolean(cfHead.acceptRanges),
            ...df,
            message: df.exceedsRunnerDisk
              ? 'File exceeds ~58 GB runner disk cap'
              : cfHead.sizeBytes
                ? `Verified via CF Edge · ${cfHead.acceptRanges ? '16x resume supported' : 'single-stream'}`
                : 'Verified via CF Edge',
            duplicateJob,
          };
        }
        const cfEm = await resolveEmbedPreflight(trimmed, env);
        if (cfEm.ok && cfEm.mirrors.length > 0) {
          const uniqueLabels = Array.from(new Set(cfEm.mirrors.map((m) => m.label.replace(/\s+\d+$/, ''))));
          const baseName = cfEm.title || fname;
          const outName = /\.(mp4|mkv|webm|mov)$/i.test(baseName) ? baseName : `${baseName}.mp4`;
          const df = diskFlags(cfEm.sizeBytes, false);
          return {
            url: rawUrl,
            normalizedUrl: trimmed,
            sourceType: 'embed',
            status: df.exceedsRunnerDisk ? 'error' : 'ready',
            httpStatus: 200,
            filename: outName,
            sizeBytes: cfEm.sizeBytes ?? null,
            acceptRanges: cfEm.mirrors.some((m) => m.kind === 'mixdrop'),
            ...df,
            message: `Verified · ${uniqueLabels.join(', ')} (runner auto-picks best quality)`,
            duplicateJob,
          };
        }
      }
      return {
        url: rawUrl, normalizedUrl: trimmed, sourceType: finalType,
        status: 'unverified', httpStatus: resp.status, filename: fname,
        message: `HTTP ${resp.status} from CF edge — may need Referer/Cookies, or runner IP may still succeed.`,
        duplicateJob,
      };
    }
    if (ctype.includes('text/html')) {
      // Auto-detect sister sites using the same data-servers / MixDrop / VOE / LuluStream player template
      try {
        const htmlRes = await fetchWithTimeout(trimmed, { headers: reqHeaders }, 5500);
        if (htmlRes.ok) {
          const htmlBody = await htmlRes.text();
          if (htmlBody.includes('data-servers=') || /mixdrop|voe\.sx|lulustream/i.test(htmlBody)) {
            const parsedEm = extractEmbedMirrorsFromHtml(htmlBody);
            if (parsedEm.mirrors.length > 0) {
              const em = await resolveEmbedPreflight(trimmed, env, htmlBody);
              if (em.ok && em.mirrors.length > 0) {
                const uniqueLabels = Array.from(new Set(em.mirrors.map((m) => m.label.replace(/\s+\d+$/, ''))));
                const baseName = em.title || fname;
                const outName = /\.(mp4|mkv|webm|mov)$/i.test(baseName) ? baseName : `${baseName}.mp4`;
                const df = diskFlags(em.sizeBytes, false);
                return {
                  url: rawUrl,
                  normalizedUrl: trimmed,
                  sourceType: 'embed',
                  status: df.exceedsRunnerDisk ? 'error' : 'ready',
                  httpStatus: 200,
                  filename: outName,
                  sizeBytes: em.sizeBytes ?? null,
                  acceptRanges: em.mirrors.some((m) => m.kind === 'mixdrop'),
                  ...df,
                  message: `Verified · ${uniqueLabels.join(', ')} (runner auto-picks best quality)`,
                  duplicateJob,
                };
              }
            }
          }
        }
      } catch {
        /* fall through to generic yt-dlp */
      }
      return {
        url: rawUrl, normalizedUrl: trimmed, sourceType: 'ytdlp',
        status: 'unverified', httpStatus: resp.status, filename: fname, contentType: ctype,
        needsRemoteInspect: true,
        message: 'Returned HTML webpage (not direct media) — runner will try yt-dlp, or check link/cookies.',
        duplicateJob,
      };
    }

    const df = diskFlags(sizeBytes, isArc);
    return {
      url: rawUrl, normalizedUrl: trimmed, sourceType: finalType,
      status: df.exceedsRunnerDisk ? 'error' : resp.ok || resp.status === 206 ? 'ready' : 'unverified',
      httpStatus: resp.status,
      filename: fname,
      contentType: ctype || undefined,
      sizeBytes,
      acceptRanges,
      ...df,
      message: df.exceedsRunnerDisk
        ? 'File exceeds ~58 GB maximum cleaned GitHub runner SSD!'
        : sizeBytes
          ? `Verified · ${acceptRanges ? '16x resume supported' : 'single-stream'}${df.needsDiskCleanup ? ' · auto disk cleanup will run' : ''}`
          : 'Reachable (server omitted file size)',
      duplicateJob,
    };
  } catch (err) {
    const msg = err instanceof Error && err.name === 'AbortError'
      ? 'Edge probe timed out (6.5s) — server slow or blocking CF; runner can still try.'
      : `Edge probe failed — runner can still try directly.`;
    return {
      url: rawUrl, normalizedUrl: trimmed, sourceType,
      status: 'unverified', filename: filenameFromUrl(trimmed),
      message: msg, duplicateJob,
    };
  }
}
