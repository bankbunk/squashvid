import type { InspectedFileItem } from './types.ts';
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

export interface ParsedTorrent {
  name: string;
  totalSizeBytes: number;
  files: InspectedFileItem[];
  isPrivate: boolean;
  trackerCount: number;
  isV2Only: boolean;
  infoBytes: Uint8Array;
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

  return {
    name: rootName,
    totalSizeBytes,
    files,
    isPrivate,
    trackerCount: trackers.size,
    isV2Only,
    infoBytes,
  };
}
