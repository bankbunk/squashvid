import type { Env } from './env.ts';
import type { BunkrAlbum, BunkrUploadFile } from '../../shared/types.ts';

const BUNKR_API = 'https://dash.bunkr.cr/api';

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
      fetch(`${BUNKR_API}/check`, { headers: bunkrHeaders(env.BUNKR_TOKEN) }),
      fetch(`${BUNKR_API}/node`, { headers: bunkrHeaders(env.BUNKR_TOKEN) }),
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
  const res = await fetch(`${BUNKR_API}/albums`, { headers: bunkrHeaders(env.BUNKR_TOKEN) });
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
  const res = await fetch(`${BUNKR_API}/albums`, {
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
  });
  if (!res.ok) throw new Error(`Create album failed (HTTP ${res.status})`);
  const data = (await res.json()) as { success?: boolean; id?: number; description?: string };
  if (!data.success || !data.id) {
    throw new Error(data.description || 'Bunkr rejected album creation');
  }

  // POST /api/albums ignores `download` and defaults Public Listing ON — immediately enforce
  // download=publicListing (OFF by default) and public=true (accessible /a/<id> link ON).
  await fetch(`${BUNKR_API}/albums/edit`, {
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
  }).catch(() => {});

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
  const res = await fetch(`${BUNKR_API}/uploads/${Math.max(0, page)}`, {
    headers: bunkrHeaders(env.BUNKR_TOKEN),
  });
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
  const res = await fetch(`${BUNKR_API}/uploads/delete`, {
    method: 'POST',
    headers: bunkrHeaders(env.BUNKR_TOKEN, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({ id: fileId }),
  });
  if (res.ok) {
    const j = (await res.json().catch(() => ({}))) as { success?: boolean; description?: string };
    if (j.success !== false) return;
    throw new Error(j.description || 'Delete failed');
  }
  throw new Error(`Bunkr delete returned HTTP ${res.status}`);
}
