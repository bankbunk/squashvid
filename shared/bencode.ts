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
}

function getExt(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot >= 0 ? name.slice(dot).toLowerCase() : '';
}

export function parseTorrentBytes(bytes: Uint8Array): ParsedTorrent {
  const [root] = parseAt(bytes, 0);
  if (!root || typeof root !== 'object' || Array.isArray(root) || root instanceof Uint8Array) {
    throw new Error('Torrent root is not a dictionary');
  }
  const info = root.info;
  if (!info || typeof info !== 'object' || Array.isArray(info) || info instanceof Uint8Array) {
    throw new Error('Missing torrent info dictionary');
  }
  const nameRaw = info['name.utf-8'] ?? info.name;
  const rootName = nameRaw instanceof Uint8Array ? bytesToString(nameRaw) : 'Torrent';

  const files: InspectedFileItem[] = [];
  let totalSizeBytes = 0;

  if (Array.isArray(info.files)) {
    // Multi-file torrent: aria2c uses 1-based file indices matching info.files order
    info.files.forEach((entry, idx) => {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry) || entry instanceof Uint8Array) return;
      const len = typeof entry.length === 'number' ? entry.length : 0;
      const pathArr = Array.isArray(entry['path.utf-8'])
        ? entry['path.utf-8']
        : Array.isArray(entry.path)
          ? entry.path
          : [];
      const parts = pathArr
        .filter((p): p is Uint8Array => p instanceof Uint8Array)
        .map(bytesToString);
      // Skip BitTorrent v1/BEP-47 padding files (still keep idx+1 accurate for aria2c!)
      if (parts.some((p) => p.startsWith('_____padding_file_'))) return;
      const relPath = parts.join('/') || `file_${idx + 1}`;
      const name = parts[parts.length - 1] || relPath;
      const ext = getExt(name);
      totalSizeBytes += len;
      files.push({
        id: String(idx + 1),
        name,
        path: `${rootName}/${relPath}`,
        sizeBytes: len,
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
      sizeBytes: len,
      isVideo: VIDEO_EXTENSIONS.has(ext),
      ext,
    });
  }

  return { name: rootName, totalSizeBytes, files };
}
