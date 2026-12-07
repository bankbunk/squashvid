import type { InspectedFileItem, TorrentTrackerTier } from './types.ts';
import { VIDEO_EXTENSIONS } from './presets.ts';

type BencodeValue = number | Uint8Array | BencodeValue[] | { [key: string]: BencodeValue };

const decoder = new TextDecoder('utf-8');

function bytesToString(bytes: Uint8Array): string {
  return decoder.decode(bytes);
}

function parseAt(buf: Uint8Array, pos: number): [BencodeValue, number] {
  if (pos >= buf.length) throw new Error('Unexpected end of bencode data');
  const ch = buf[pos];

  if (ch === 105) { // 'i' integer
    const end = buf.indexOf(101, pos + 1); // 'e'
    if (end === -1) throw new Error('Unterminated bencode integer');
    const numStr = bytesToString(buf.subarray(pos + 1, end));
    const num = Number(numStr);
    if (!Number.isFinite(num)) throw new Error(`Invalid integer: ${numStr}`);
    return [num, end + 1];
  }

  if (ch === 108) { // 'l' list
    const list: BencodeValue[] = [];
    let i = pos + 1;
    while (i < buf.length && buf[i] !== 101) {
      const [val, next] = parseAt(buf, i);
      list.push(val);
      i = next;
    }
    if (i >= buf.length) throw new Error('Unterminated bencode list');
    return [list, i + 1];
  }

  if (ch === 100) { // 'd' dict
    const dict: { [key: string]: BencodeValue } = {};
    let i = pos + 1;
    while (i < buf.length && buf[i] !== 101) {
      const [keyRaw, afterKey] = parseAt(buf, i);
      if (!(keyRaw instanceof Uint8Array)) throw new Error('Dict key must be bytes');
      const key = bytesToString(keyRaw);
      const [val, afterVal] = parseAt(buf, afterKey);
      dict[key] = val;
      i = afterVal;
    }
    if (i >= buf.length) throw new Error('Unterminated bencode dict');
    return [dict, i + 1];
  }

  if (ch >= 48 && ch <= 57) { // byte string
    const colon = buf.indexOf(58, pos); // ':'
    if (colon === -1) throw new Error('Malformed bencode string length');
    const len = Number(bytesToString(buf.subarray(pos, colon)));
    if (!Number.isInteger(len) || len < 0) throw new Error('Invalid bencode string length');
    const start = colon + 1;
    const end = start + len;
    if (end > buf.length) throw new Error('Bencode string out of bounds');
    return [buf.subarray(start, end), end];
  }

  throw new Error(`Unexpected bencode byte 0x${ch.toString(16)} at offset ${pos}`);
}

export interface TorrentTrackerClassification {
  tier: TorrentTrackerTier;
  isRatioTracked: boolean;
  trackerLabel: string | null;
}

export interface ParsedTorrent {
  name: string;
  totalSizeBytes: number;
  files: InspectedFileItem[];
  isPrivate: boolean;
  trackerTier: TorrentTrackerTier;
  trackerLabel: string | null;
  isRatioTracked: boolean;
  trackerCount: number;
  isV2Only: boolean;
  infoBytes: Uint8Array;
}

const KNOWN_PUBLIC_TRACKER_SUFFIXES = [
  'opentrackr.org',
  'openbittorrent.com',
  'publicbt.com',
  'torrent.eu.org',
  'exodus.desync.com',
  'open.stealth.si',
  'open.demonii.com',
  'explodie.org',
  'tiny-vps.com',
  'moeking.me',
  'dler.org',
  'cyberia.is',
  'leechers-paradise.org',
  'coppersurfer.tk',
  'rarbg.to',
  'rarbg.me',
  'nyaa.si',
  'tracker.wf',
  'arenabg.com',
  'internetwarriors.net',
  'xxx-tracker.com',
  'retracker.local',
  'retracker.hq.ertelecom.ru',
  'bt.t-ru.org',
  'tracker.gbitt.info',
  'open.acgnxtracker.com',
  'tracker.bittor.pw',
  'tracker.filemail.com',
  'tracker.bt4g.com',
  'tracker.qu.ax',
];

const KNOWN_REGISTERED_TRACKER_SUFFIXES = [
  'plab.site',
  'pornolab.net',
  'pornolab.cc',
  'pornolab.biz',
  'kinozal.tv',
  'nnmclub.to',
  'nnm-club.me',
  'tapochek.net',
  'hdclub.org',
  'bluebird-hd.org',
  'uniongang.tv',
  'baibako.tv',
  'lostfilm.tv',
  'newstudio.tv',
  'anidub.com',
];

const PASSKEY_QUERY_KEYS = new Set([
  'uk',
  'pk',
  'passkey',
  'authkey',
  'pid',
  'uid',
  'key',
  'token',
  'secret',
  'pass',
  'auth',
  'h',
]);

function hostMatchesList(host: string, list: string[]): boolean {
  const h = host.toLowerCase().replace(/\.+$/, '');
  return list.some((s) => h === s || h.endsWith(`.${s}`));
}

function cleanTrackerDisplayHost(host: string): string {
  return host
    .toLowerCase()
    .replace(/^(?:bt\d*|tracker\d*|ann\d*|announce\d*|t\d*)\./, '')
    .replace(/^www\./, '');
}

function trackerHasPersonalPasskey(rawUrl: string): { matched: boolean; host: string | null } {
  const u = String(rawUrl || '').trim();
  if (!u || u.startsWith('**')) return { matched: false, host: null };
  let parsed: URL;
  try {
    parsed = new URL(u);
  } catch {
    return { matched: false, host: null };
  }
  const host = (parsed.hostname || '').toLowerCase();
  if (!host) return { matched: false, host: null };
  if (hostMatchesList(host, KNOWN_PUBLIC_TRACKER_SUFFIXES)) {
    return { matched: false, host };
  }
  if (hostMatchesList(host, KNOWN_REGISTERED_TRACKER_SUFFIXES)) {
    return { matched: true, host };
  }
  // Check personal passkey query params (e.g. ?uk=10-char-token on plab.site / ?passkey=...)
  for (const [k, v] of parsed.searchParams.entries()) {
    const kl = k.toLowerCase();
    const val = v.trim();
    if (PASSKEY_QUERY_KEYS.has(kl) && val.length >= 6 && /^[A-Za-z0-9._-]+$/.test(val)) {
      return { matched: true, host };
    }
  }
  // Check passkey token in path segment (e.g. /<24..64 hex or alnum>/announce or /announce/<token>)
  const segs = parsed.pathname.split('/').filter(Boolean);
  for (const seg of segs) {
    const low = seg.toLowerCase();
    if (low === 'announce' || low === 'scrape' || low === 'ann' || low.endsWith('.php')) continue;
    if (/^[a-f0-9]{20,64}$/i.test(seg) || (/^[A-Za-z0-9_-]{24,64}$/.test(seg) && /[0-9]/.test(seg) && /[a-zA-Z]/.test(seg))) {
      return { matched: true, host };
    }
  }
  return { matched: false, host };
}

/**
 * 3-tier torrent tracker classification:
 * - 'private': BitTorrent `info.private === 1`
 * - 'registered': `private` unset/0 BUT tracker has personal passkey or is a known ratio-tracked semi-private tracker (e.g. plab.site / pornolab.net)
 * - 'public': Truly public (e.g. 1337x, Nyaa, opentrackr, public DHT) — safe for zero-seed + upload cap
 */
export function classifyTorrentTrackers(
  isPrivateFlag: boolean,
  trackerUrls: string[],
  hints?: { publisher?: string; comment?: string },
): TorrentTrackerClassification {
  let firstNonPublicHost: string | null = null;
  let registeredHost: string | null = null;

  for (const raw of trackerUrls) {
    const res = trackerHasPersonalPasskey(raw);
    if (res.host && !firstNonPublicHost && !hostMatchesList(res.host, KNOWN_PUBLIC_TRACKER_SUFFIXES)) {
      firstNonPublicHost = res.host;
    }
    if (res.matched && res.host && !registeredHost) {
      registeredHost = res.host;
    }
  }

  if (isPrivateFlag) {
    return {
      tier: 'private',
      isRatioTracked: true,
      trackerLabel: firstNonPublicHost ? cleanTrackerDisplayHost(firstNonPublicHost) : null,
    };
  }

  if (registeredHost) {
    return {
      tier: 'registered',
      isRatioTracked: true,
      trackerLabel: cleanTrackerDisplayHost(registeredHost),
    };
  }

  // Secondary check on publisher/comment for semi-private torrents whose tracker host uses an alias
  const hintBlob = `${hints?.publisher || ''} ${hints?.comment || ''}`.toLowerCase();
  for (const suffix of KNOWN_REGISTERED_TRACKER_SUFFIXES) {
    if (hintBlob.includes(suffix)) {
      return {
        tier: 'registered',
        isRatioTracked: true,
        trackerLabel: cleanTrackerDisplayHost(suffix),
      };
    }
  }

  return {
    tier: 'public',
    isRatioTracked: false,
    trackerLabel: null,
  };
}

export function extractMagnetTrackers(magnetUri: string): string[] {
  const out: string[] = [];
  const raw = String(magnetUri || '').trim();
  if (!raw.toLowerCase().startsWith('magnet:')) return out;
  const qIdx = raw.indexOf('?');
  if (qIdx < 0) return out;
  try {
    const sp = new URLSearchParams(raw.slice(qIdx + 1));
    for (const tr of sp.getAll('tr')) {
      const clean = tr.trim();
      if (clean) out.push(clean);
    }
  } catch {
    // ignore malformed query
  }
  return out;
}

function bytesToHex(buf: ArrayBuffer): string {
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function computeTorrentInfoHash(parsed: ParsedTorrent): Promise<string> {
  const algo = parsed.isV2Only ? 'SHA-256' : 'SHA-1';
  const copy = new Uint8Array(parsed.infoBytes.byteLength);
  copy.set(parsed.infoBytes);
  const digest = await crypto.subtle.digest(algo, copy.buffer);
  return bytesToHex(digest);
}

function getExt(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot >= 0 ? name.slice(dot).toLowerCase() : '';
}

function walkV2FileTree(
  tree: { [key: string]: BencodeValue },
  prefix: string[],
  out: Array<{ parts: string[]; length: number }>,
): void {
  for (const [k, v] of Object.entries(tree)) {
    if (!v || typeof v !== 'object' || Array.isArray(v) || v instanceof Uint8Array) continue;
    const leaf = v[''];
    if (leaf && typeof leaf === 'object' && !Array.isArray(leaf) && !(leaf instanceof Uint8Array)) {
      const len = typeof leaf.length === 'number' ? leaf.length : 0;
      out.push({ parts: [...prefix, k], length: len });
    } else {
      walkV2FileTree(v, [...prefix, k], out);
    }
  }
}

export function parseTorrentBytes(bytes: Uint8Array): ParsedTorrent {
  if (bytes.length === 0 || bytes[0] !== 100) {
    throw new Error('Torrent root is not a dictionary');
  }
  // Parse root dict while capturing exact raw byte slice of the `info` dictionary for canonical info_hash
  const root: { [key: string]: BencodeValue } = {};
  let infoStart = -1;
  let infoEnd = -1;
  let pos = 1;
  while (pos < bytes.length && bytes[pos] !== 101) {
    const [keyRaw, afterKey] = parseAt(bytes, pos);
    if (!(keyRaw instanceof Uint8Array)) throw new Error('Dict key must be bytes');
    const key = bytesToString(keyRaw);
    const valStart = afterKey;
    const [val, afterVal] = parseAt(bytes, afterKey);
    if (key === 'info') {
      infoStart = valStart;
      infoEnd = afterVal;
    }
    root[key] = val;
    pos = afterVal;
  }
  const info = root.info;
  if (!info || typeof info !== 'object' || Array.isArray(info) || info instanceof Uint8Array || infoStart < 0 || infoEnd <= infoStart) {
    throw new Error('Missing torrent info dictionary');
  }
  const infoBytes = bytes.subarray(infoStart, infoEnd);
  const nameRaw = info['name.utf-8'] ?? info.name;
  const rootName = nameRaw instanceof Uint8Array ? bytesToString(nameRaw) : 'Torrent';
  const isPrivate = info.private === 1;
  const isV2Only = info['meta version'] === 2 && !(info.pieces instanceof Uint8Array);

  const trackers = new Set<string>();
  if (root.announce instanceof Uint8Array) {
    const a = bytesToString(root.announce).trim();
    if (a) trackers.add(a);
  }
  if (Array.isArray(root['announce-list'])) {
    for (const tier of root['announce-list']) {
      if (!Array.isArray(tier)) continue;
      for (const item of tier) {
        if (item instanceof Uint8Array) {
          const u = bytesToString(item).trim();
          if (u) trackers.add(u);
        }
      }
    }
  }

  const files: InspectedFileItem[] = [];
  let totalSizeBytes = 0;

  if (Array.isArray(info.files)) {
    // Multi-file BitTorrent v1 (or hybrid): 1-based file indices matching info.files order
    info.files.forEach((entry, idx) => {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry) || entry instanceof Uint8Array) return;
      const len = typeof entry.length === 'number' ? entry.length : 0;
      const attr = entry.attr instanceof Uint8Array ? bytesToString(entry.attr) : '';
      const pathArr = Array.isArray(entry['path.utf-8'])
        ? entry['path.utf-8']
        : Array.isArray(entry.path)
          ? entry.path
          : [];
      const parts = pathArr
        .filter((p): p is Uint8Array => p instanceof Uint8Array)
        .map(bytesToString);
      // Skip BEP-47 padding files while keeping idx+1 accurate for torrent file indices!
      if (attr.includes('p') || parts.some((p) => p.startsWith('_____padding_file_'))) return;
      const relPath = parts.join('/') || `file_${idx + 1}`;
      const name = parts[parts.length - 1] || relPath;
      const ext = getExt(name);
      totalSizeBytes += len;
      files.push({
        id: String(idx + 1),
        name,
        path: `${rootName}/${relPath}`,
        relPath,
        sizeBytes: len,
        isVideo: VIDEO_EXTENSIONS.has(ext),
        ext,
      });
    });
  } else if (
    typeof info.length !== 'number' &&
    info['file tree'] &&
    typeof info['file tree'] === 'object' &&
    !Array.isArray(info['file tree']) &&
    !(info['file tree'] instanceof Uint8Array)
  ) {
    // Pure BitTorrent v2 file tree
    const v2Entries: Array<{ parts: string[]; length: number }> = [];
    walkV2FileTree(info['file tree'], [], v2Entries);
    v2Entries.forEach((ent, idx) => {
      const relPath = ent.parts.join('/') || `file_${idx + 1}`;
      const name = ent.parts[ent.parts.length - 1] || relPath;
      const ext = getExt(name);
      totalSizeBytes += ent.length;
      files.push({
        id: String(idx + 1),
        name,
        path: ent.parts.length > 1 ? `${rootName}/${relPath}` : relPath,
        relPath,
        sizeBytes: ent.length,
        isVideo: VIDEO_EXTENSIONS.has(ext),
        ext,
      });
    });
  } else {
    const len = typeof info.length === 'number' ? info.length : 0;
    const ext = getExt(rootName);
    totalSizeBytes = len;
    files.push({
      id: '1',
      name: rootName,
      path: rootName,
      relPath: rootName,
      sizeBytes: len,
      isVideo: VIDEO_EXTENSIONS.has(ext),
      ext,
    });
  }

  const publisher = root.publisher instanceof Uint8Array ? bytesToString(root.publisher).trim() : '';
  const comment = root.comment instanceof Uint8Array ? bytesToString(root.comment).trim() : '';
  const cls = classifyTorrentTrackers(isPrivate, Array.from(trackers), { publisher, comment });

  return {
    name: rootName,
    totalSizeBytes,
    files,
    isPrivate: cls.isRatioTracked,
    trackerTier: cls.tier,
    trackerLabel: cls.trackerLabel,
    isRatioTracked: cls.isRatioTracked,
    trackerCount: trackers.size,
    isV2Only,
    infoBytes,
  };
}
