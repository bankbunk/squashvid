import type { EncoderConfig, SourceType } from '@shared/types.ts';

export function fmtBytes(bytes?: number | null, decimals = 1): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes) || bytes <= 0) return '—';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let val = bytes;
  let i = 0;
  while (val >= 1000 && i < units.length - 1) {
    val /= 1000;
    i++;
  }
  const d = i <= 1 ? 0 : i >= 3 ? Math.max(decimals, 2) : decimals;
  return `${val.toFixed(d)} ${units[i]}`;
}

export function fmtDuration(sec?: number | null): string {
  if (sec === null || sec === undefined || !Number.isFinite(sec) || sec <= 0) return '—';
  const s = Math.round(sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  if (h > 0) return `${h}h ${String(m).padStart(2, '0')}m`;
  if (m > 0) return `${m}m ${String(r).padStart(2, '0')}s`;
  return `${r}s`;
}

/** Video-style clock: 45:12 or 1:05:12 (used for media duration, not for elapsed/ETA). */
export function fmtClock(sec?: number | null): string {
  if (sec === null || sec === undefined || !Number.isFinite(sec) || sec <= 0) return '';
  const s = Math.round(sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  const mm = String(m).padStart(2, '0');
  const rr = String(r).padStart(2, '0');
  return h > 0 ? `${h}:${mm}:${rr}` : `${m}:${rr}`;
}

export function fmtRelativeTime(iso?: string | null): string {
  if (!iso) return '—';
  const ts = new Date(iso).getTime();
  if (!Number.isFinite(ts)) return '—';
  const diffSec = Math.floor((Date.now() - ts) / 1000);
  if (diffSec < 15) return 'just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const m = Math.floor(diffSec / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  if (d < 30) return `${d}d ago`;
  return new Date(ts).toLocaleDateString();
}

export function fmtUnixTime(ts?: number | null): string {
  if (!ts) return '—';
  const ms = ts > 1e12 ? ts : ts * 1000;
  return new Date(ms).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function sourceLabel(t: SourceType): string {
  const map: Record<SourceType, string> = {
    auto: 'Auto',
    direct: 'Direct',
    ytdlp: 'yt-dlp',
    hls: 'HLS',
    pixeldrain: 'Pixeldrain',
    gofile: 'Gofile',
    gdrive: 'GDrive',
    dropbox: 'Dropbox',
    mediafire: 'MediaFire',
    mega: 'MEGA',
    bunkr: 'Bunkr',
    embed: 'Stream',
    archive: 'Archive',
    torrent: 'Torrent',
    magnet: 'Magnet',
    telegram: 'Telegram',
  };
  return map[t] || t;
}

export { formatBunkrAlbumUrl } from '@shared/presets.ts';

export function fmtSourceDisplay(url: string): string {
  const raw = String(url || '').trim();
  const low = raw.toLowerCase();
  if (low.startsWith('seedbox://')) {
    const rest = raw.slice('seedbox://'.length);
    const slash = rest.indexOf('/');
    const nameRaw = slash >= 0 ? rest.slice(slash + 1) : '';
    let name = nameRaw;
    try { name = decodeURIComponent(nameRaw); } catch {}
    const hashShort = (slash >= 0 ? rest.slice(0, slash) : rest).slice(0, 8);
    return ['Seedbox', name || hashShort].filter(Boolean).join(' · ');
  }
  if (!low.startsWith('telegram://')) return raw;
  try {
    const u = new URL(raw);
    const msgId = u.pathname.replace(/^\/+/, '').split('/')[0] || '';
    const name = u.searchParams.get('name');
    return ['Telegram DM', msgId ? `msg #${msgId}` : '', name || ''].filter(Boolean).join(' · ');
  } catch {
    return 'Telegram DM media';
  }
}

export function summarizeConfig(cfg: EncoderConfig): string {
  if (cfg.videoCodec === 'none') {
    const a = cfg.audioCodec === 'copy' ? 'Audio Copy' : cfg.audioCodec === 'flac' ? 'FLAC' : `${cfg.audioCodec.replace('lib', '').toUpperCase()} ${cfg.audioBitrateKbps}k`;
    return `Audio Only · ${a} · .${cfg.container}`;
  }
  const codec =
    cfg.videoCodec === 'libx265'
      ? `HEVC ${cfg.bitDepth}b`
      : cfg.videoCodec === 'libsvtav1'
        ? `AV1 ${cfg.bitDepth}b`
        : cfg.videoCodec === 'libx264'
          ? 'H.264 8b'
          : 'Copy';
  const rate =
    cfg.videoCodec === 'copy'
      ? 'stream copy'
      : cfg.rateControl === 'crf'
        ? `CRF ${cfg.crf}`
        : cfg.rateControl === 'abr'
          ? `${cfg.bitrateKbps}k${cfg.twoPass ? ' 2p' : ' 1p'}`
          : `≤${cfg.targetSizeMb}MB 2p`;
  const preset = cfg.videoCodec === 'copy' ? '' : cfg.videoCodec === 'libsvtav1' ? `p${cfg.encoderPreset}` : cfg.encoderPreset;
  const res = cfg.maxResolution === 'source' ? 'orig res' : `≤${cfg.maxResolution}p`;
  const fps = cfg.maxFps === 'source' ? '' : `${cfg.fpsMode === 'cfr' ? 'CFR' : 'peak'} ${cfg.maxFps}fps`;
  const audio =
    cfg.audioCodec === 'none'
      ? 'muted'
      : cfg.audioCodec === 'copy'
        ? 'a:copy'
        : cfg.audioCodec === 'flac'
          ? 'FLAC'
          : `${cfg.audioCodec.replace('lib', '').toUpperCase()} ${cfg.audioBitrateKbps}k`;
  const dark =
    cfg.videoCodec === 'libx265' && cfg.aqDarkBias
      ? 'aq3'
      : cfg.videoCodec === 'libsvtav1' && (cfg.av1FilmGrain || 0) > 0
        ? `fg${cfg.av1FilmGrain}`
        : '';
  return [codec, rate, preset, dark, res, fps, audio, `.${cfg.container}`].filter(Boolean).join(' · ');
}

export function compressIndices(ids: string[]): string {
  const nums = ids.map((s) => Number(s)).filter((n) => Number.isInteger(n) && n > 0).sort((a, b) => a - b);
  if (!nums.length) return '';
  const ranges: string[] = [];
  let start = nums[0];
  let prev = nums[0];
  for (let i = 1; i < nums.length; i++) {
    if (nums[i] === prev + 1) {
      prev = nums[i];
    } else {
      ranges.push(start === prev ? `${start}` : `${start}-${prev}`);
      start = nums[i];
      prev = nums[i];
    }
  }
  ranges.push(start === prev ? `${start}` : `${start}-${prev}`);
  return ranges.join(',');
}

export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  }
}
