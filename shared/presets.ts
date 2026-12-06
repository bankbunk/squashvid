import type { AppSettings, ComposerSavedState, EncoderConfig, InspectedFileItem, PresetDefinition } from './types.ts';

export const BASE_ENCODER_CONFIG: EncoderConfig = {
  videoCodec: 'libsvtav1',
  bitDepth: 10,
  rateControl: 'crf',
  crf: 46,
  bitrateKbps: 500,
  twoPass: false,
  targetSizeMb: 450,
  encoderPreset: '6',
  aqDarkBias: false,
  av1FilmGrain: 0,
  encoderProfile: 'auto',
  encoderLevel: 'auto',
  container: 'mp4',
  faststart: true,
  extraVideoArgs: '',

  maxResolution: '1080',
  maxFps: '30',
  fpsMode: 'peak',
  denoise: 'off',
  deinterlace: false,
  trimStart: '',
  trimEnd: '',

  audioCodec: 'copy',
  audioBitrateKbps: 192,
  audioCopyIfSmaller: true,
  audioSampleRate: 'source',
  audioNormalize: false,

  keepSubtitles: true,
  embedYtdlpSubs: false,
  keepChapters: true,
  keepMetadata: true,
  sponsorBlock: false,

  unpackArchives: true,
  nonVideoPolicy: 'skip',
  overLimitPolicy: 'reencode_1900',
  neverInflate: true,
  autoFitTimeout: true,
  fallbackToRelease: true,
  extractPlaylist: false,
  playlistItems: '',
  ytdlpQuality: 'best',
  customName: '',
  referer: '',
  userAgent: '',
  sourceOverride: 'auto',
  torrentWarp: true,
  delivery: 'bunkr',
};

export const BUILTIN_PRESETS: PresetDefinition[] = [
  {
    id: 'asmr-av1-essential',
    name: 'ASMR AV1 Essential',
    description: 'SVT-AV1-Essential 10-bit CRF 46 · P6 (tune=0) + untouched audio copy. ~22% smaller, cleaner shadows & ~1.9× faster than HEVC.',
    badge: 'Recommended',
    estLabel: '~250–380 MB/hr',
    builtIn: true,
    config: {
      ...BASE_ENCODER_CONFIG,
      videoCodec: 'libsvtav1',
      bitDepth: 10,
      rateControl: 'crf',
      crf: 46,
      encoderPreset: '6',
      aqDarkBias: false,
      av1FilmGrain: 0,
      maxResolution: '1080',
      maxFps: '30',
      fpsMode: 'peak',
      audioCodec: 'copy',
      audioBitrateKbps: 192,
      container: 'mp4',
    },
  },
  {
    id: 'asmr-ultra-av1',
    name: 'ASMR AV1 Tiny',
    description: 'SVT-AV1-Essential 10-bit CRF 50 · P5 + untouched audio copy. Maximum squeeze for smallest file sizes.',
    badge: 'Smallest',
    estLabel: '~190–300 MB/hr',
    builtIn: true,
    config: {
      ...BASE_ENCODER_CONFIG,
      videoCodec: 'libsvtav1',
      bitDepth: 10,
      rateControl: 'crf',
      crf: 50,
      encoderPreset: '5',
      aqDarkBias: false,
      av1FilmGrain: 0,
      maxResolution: '1080',
      maxFps: '30',
      fpsMode: 'peak',
      audioCodec: 'copy',
      audioBitrateKbps: 160,
      container: 'mp4',
    },
  },
  {
    id: 'asmr-smart-crf',
    name: 'ASMR HEVC CRF',
    description: '10-bit HEVC (libx265) CRF 28 with dark-scene bias (aq-mode=3) + untouched audio. Best for older iPhones (14 & below).',
    badge: 'Apple / HEVC',
    estLabel: '~350–550 MB/hr',
    builtIn: true,
    config: {
      ...BASE_ENCODER_CONFIG,
      videoCodec: 'libx265',
      bitDepth: 10,
      rateControl: 'crf',
      crf: 28,
      encoderPreset: 'medium',
      aqDarkBias: true,
      maxResolution: '1080',
      maxFps: '30',
      fpsMode: 'peak',
      audioCodec: 'copy',
      audioBitrateKbps: 192,
      container: 'mp4',
    },
  },
  {
    id: 'asmr-950k-match',
    name: 'ASMR 950k (PC+)',
    description: 'Matches your HandBrake 950 kbps · 30 fps baseline using 2-pass 10-bit software HEVC for much sharper dark scenes.',
    badge: 'PC Match',
    estLabel: '~490 MB/hr',
    builtIn: true,
    config: {
      ...BASE_ENCODER_CONFIG,
      videoCodec: 'libx265',
      bitDepth: 10,
      rateControl: 'abr',
      bitrateKbps: 950,
      twoPass: true,
      encoderPreset: 'medium',
      aqDarkBias: true,
      maxResolution: '1080',
      maxFps: '30',
      fpsMode: 'peak',
      audioCodec: 'copy',
      audioBitrateKbps: 192,
      container: 'mp4',
    },
  },
  {
    id: 'universal-h264',
    name: 'Universal H.264',
    description: '8-bit H.264 MP4 +faststart. Guaranteed native playback in every browser, TV, and Bunkr preview player.',
    badge: 'Compatible',
    estLabel: '~520–800 MB/hr',
    builtIn: true,
    config: {
      ...BASE_ENCODER_CONFIG,
      videoCodec: 'libx264',
      bitDepth: 8,
      rateControl: 'crf',
      crf: 24,
      encoderPreset: 'medium',
      aqDarkBias: false,
      maxResolution: '1080',
      maxFps: '30',
      fpsMode: 'peak',
      audioCodec: 'copy',
      audioBitrateKbps: 192,
      container: 'mp4',
    },
  },
  {
    id: 'high-fidelity',
    name: 'High Fidelity',
    description: 'Near-transparent 10-bit HEVC CRF 22, original resolution & FPS, high-bitrate stereo audio for favorites.',
    badge: 'Archive',
    estLabel: '~0.9–1.4 GB/hr',
    builtIn: true,
    config: {
      ...BASE_ENCODER_CONFIG,
      videoCodec: 'libx265',
      bitDepth: 10,
      rateControl: 'crf',
      crf: 22,
      encoderPreset: 'medium',
      aqDarkBias: true,
      maxResolution: 'source',
      maxFps: 'source',
      fpsMode: 'peak',
      audioCodec: 'copy',
      audioBitrateKbps: 256,
      container: 'mp4',
    },
  },
  {
    id: 'mobile-720p',
    name: 'Mobile 720p',
    description: 'Compact 720p 30 fps HEVC 10-bit with crisp stereo audio — great for phone storage & fast downloads.',
    badge: 'Tiny',
    estLabel: '~200–310 MB/hr',
    builtIn: true,
    config: {
      ...BASE_ENCODER_CONFIG,
      videoCodec: 'libx265',
      bitDepth: 10,
      rateControl: 'crf',
      crf: 29,
      encoderPreset: 'medium',
      aqDarkBias: true,
      maxResolution: '720',
      maxFps: '30',
      fpsMode: 'peak',
      audioCodec: 'copy',
      audioBitrateKbps: 160,
      container: 'mp4',
    },
  },
  {
    id: 'audio-only',
    name: 'Audio Only',
    description: 'Strips video completely for pure ASMR listening. Converts in seconds with minimal Actions minutes.',
    badge: 'Instant',
    estLabel: '~65–85 MB/hr',
    builtIn: true,
    config: {
      ...BASE_ENCODER_CONFIG,
      videoCodec: 'none',
      container: 'm4a',
      audioCodec: 'copy',
      audioBitrateKbps: 192,
      audioCopyIfSmaller: true,
      keepSubtitles: false,
    },
  },
];

export const MAX_PARALLEL_RUNNERS = 20;

export const DEFAULT_COMPOSER_STATE: ComposerSavedState = {
  presetId: 'asmr-av1-essential',
  config: { ...BUILTIN_PRESETS[0].config },
  albumMode: 'none',
  albumId: '',
  newAlbumName: '',
  newAlbumPublic: false,
  maxParallel: 3,
  activeSettingsTab: 'video',
  settingsExpanded: false,
};

export const DEFAULT_APP_SETTINGS: AppSettings = {
  defaultPresetId: 'asmr-av1-essential',
  defaultAlbumId: '',
  defaultAlbumName: '',
  autoFitTimeout: true,
  neverInflate: true,
  fallbackToRelease: true,
  autoPurgeLogs: false,
  monthlyMinuteBudget: 2000,
  bunkrChunkMb: 50,
  browserNotifications: true,
  discordWebhookUrl: '',
  telegramBotToken: '',
  telegramChatId: '',
};

export const VIDEO_EXTENSIONS = new Set([
  '.mp4', '.mkv', '.mov', '.avi', '.wmv', '.flv', '.webm', '.m4v',
  '.ts', '.m2ts', '.mts', '.mpg', '.mpeg', '.vob', '.ogv', '.3gp',
  '.divx', '.rmvb', '.asf', '.f4v',
]);

export const ARCHIVE_EXTENSIONS = new Set([
  '.zip', '.7z', '.rar', '.tar', '.gz', '.tgz', '.xz', '.bz2',
]);

export function getPresetById(id: string, customPresets: PresetDefinition[] = []): PresetDefinition | undefined {
  return BUILTIN_PRESETS.find((p) => p.id === id) ?? customPresets.find((p) => p.id === id);
}

export function estimateVideoKbps(config: EncoderConfig): number {
  if (config.videoCodec === 'none') return 0;
  if (config.videoCodec === 'copy') return 4000;
  if (config.rateControl === 'abr') return Math.max(100, config.bitrateKbps);
  // Empirical low-motion ASMR 1080p30 estimates
  const resFactor =
    config.maxResolution === '2160' ? 2.4
    : config.maxResolution === '1440' ? 1.5
    : config.maxResolution === '720' ? 0.58
    : config.maxResolution === '480' ? 0.34
    : 1.0;
  const fpsFactor = config.maxFps === '60' || config.maxFps === 'source' ? 1.25 : config.maxFps === '24' ? 0.88 : 1.0;

  let base = 750;
  if (config.videoCodec === 'libx265') {
    base = 720 * Math.pow(2, (28 - config.crf) / 6);
  } else if (config.videoCodec === 'libsvtav1') {
    // Calibrated to SVT-AV1-Essential v4.3.1 (1080p30 tune=0: CRF46≈460k, CRF42≈600k, CRF38≈820k)
    base = 460 * Math.pow(2, (46 - config.crf) / 9.5);
  } else if (config.videoCodec === 'libx264') {
    base = 1050 * Math.pow(2, (24 - config.crf) / 6);
  }
  return Math.max(120, Math.round(base * resFactor * fpsFactor));
}

export function estimateOutputSizeBytes(config: EncoderConfig, durationSec: number): number {
  if (!durationSec || durationSec <= 0) return 0;
  if (config.videoCodec !== 'none' && config.rateControl === 'target_mb') {
    return Math.round(config.targetSizeMb * 1_000_000);
  }
  const vKbps = estimateVideoKbps(config);
  const aKbps = config.audioCodec === 'none' ? 0 : config.audioCodec === 'flac' ? 850 : config.audioBitrateKbps;
  return Math.round(((vKbps + aKbps) * 1000 / 8) * durationSec * 1.02);
}

export function estimateEncodeMinutes(config: EncoderConfig, durationSec: number, cores = 2): number {
  if (!durationSec || durationSec <= 0) return 0;
  if (config.videoCodec === 'none' || config.videoCodec === 'copy') {
    return Math.max(1, Math.ceil(durationSec / 600));
  }
  // Calibrated to real GitHub Linux runner measurements (1080p30/1440p60->1080p30 on 2 vCPU; scales linearly on 4c public)
  let speed = 0.45;
  if (config.videoCodec === 'libx264') {
    const p = config.encoderPreset;
    speed = p === 'ultrafast' ? 3.2 : p === 'superfast' ? 2.4 : p === 'veryfast' ? 1.8 : p === 'faster' ? 1.35 : p === 'fast' ? 1.0 : p === 'medium' ? 0.72 : p === 'slow' ? 0.35 : 0.16;
  } else if (config.videoCodec === 'libx265') {
    const p = config.encoderPreset;
    speed = p === 'ultrafast' ? 2.1 : p === 'superfast' ? 1.5 : p === 'veryfast' ? 0.95 : p === 'faster' ? 0.62 : p === 'fast' ? 0.36 : p === 'medium' ? 0.25 : p === 'slow' ? 0.13 : p === 'slower' ? 0.065 : 0.035;
  } else if (config.videoCodec === 'libsvtav1') {
    const n = Number(config.encoderPreset) || 6;
    // Calibrated to SVT-AV1-Essential v4.3.1 (2c base; doubles on 4c public: P6≈1.0x, P4≈0.72x)
    speed = n >= 10 ? 1.2 : n >= 8 ? 0.8 : n >= 7 ? 0.62 : n >= 6 ? 0.5 : n >= 5 ? 0.43 : n >= 4 ? 0.36 : n >= 3 ? 0.22 : 0.13;
    if ((config.av1FilmGrain || 0) > 0) speed *= 0.65;
  }
  const resFactor = config.maxResolution === '2160' ? 0.28 : config.maxResolution === '1440' ? 0.55 : config.maxResolution === '720' ? 1.9 : config.maxResolution === '480' ? 3.2 : 1.0;
  const passFactor = config.twoPass || config.rateControl === 'target_mb' ? 0.68 : 1.0;
  const coreFactor = Math.max(1, cores) / 2;
  const effSpeed = Math.max(0.04, speed * resFactor * passFactor * coreFactor);
  return Math.max(1, Math.ceil((durationSec / effSpeed) / 60));
}

export const SMALL_FILE_THRESHOLD_BYTES = 200_000_000; // 200 MB
export const SMALL_BATCH_MAX_BYTES = 1_500_000_000; // 1.5 GB per grouped small-file runner
export const SMALL_BATCH_MAX_FILES = 12;
const LONE_SMALL_MERGE_MAX_BIG = 3_500_000_000; // Only piggyback a lone <200MB file onto a <=3.5 GB runner

export interface PackedRunnerGroup {
  files: InspectedFileItem[];
  totalBytes: number | null;
  groupedSmallCount: number;
}

/**
 * Splits checked files across parallel matrix runners:
 * - Each file >= 200 MB (or unknown size) gets its own dedicated runner VM.
 * - Small files (< 200 MB) are packed together (<= 1.5 GB & <= 12 files per runner)
 *   to avoid wasting VM boot time and per-job minute rounding.
 * - A single lone < 200 MB file piggybacks onto the smallest big runner (if <= 3.5 GB).
 */
export function packFilesIntoRunners(
  allFiles: InspectedFileItem[],
  selectedIds: Set<string>,
  smallThresholdBytes = SMALL_FILE_THRESHOLD_BYTES,
): { groups: PackedRunnerGroup[]; smallGroupedTotal: number } {
  const selected = allFiles.filter((f) => selectedIds.has(f.id));
  if (selected.length === 0) return { groups: [], smallGroupedTotal: 0 };
  if (selected.length === 1) {
    const f = selected[0];
    return {
      groups: [{ files: [f], totalBytes: f.sizeBytes ?? null, groupedSmallCount: 0 }],
      smallGroupedTotal: 0,
    };
  }

  const big: InspectedFileItem[] = [];
  const small: InspectedFileItem[] = [];
  for (const f of selected) {
    if (typeof f.sizeBytes === 'number' && f.sizeBytes > 0 && f.sizeBytes < smallThresholdBytes) {
      small.push(f);
    } else {
      big.push(f);
    }
  }

  const groups: PackedRunnerGroup[] = big.map((f) => ({
    files: [f],
    totalBytes: f.sizeBytes ?? null,
    groupedSmallCount: 0,
  }));

  let smallGroupedTotal = 0;

  if (small.length === 1 && groups.length > 0) {
    // Piggyback a single tiny file onto the smallest big runner (staying well under 6 GB/IP cap)
    let bestIdx = -1;
    let bestSize = Infinity;
    for (let i = 0; i < groups.length; i++) {
      const sz = groups[i].totalBytes;
      if (typeof sz === 'number' && sz > 0 && sz <= LONE_SMALL_MERGE_MAX_BIG && sz < bestSize) {
        bestSize = sz;
        bestIdx = i;
      }
    }
    if (bestIdx !== -1) {
      groups[bestIdx].files.push(small[0]);
      groups[bestIdx].totalBytes = bestSize + (small[0].sizeBytes || 0);
      groups[bestIdx].groupedSmallCount = 1;
      smallGroupedTotal = 1;
    } else {
      groups.push({ files: [small[0]], totalBytes: small[0].sizeBytes ?? null, groupedSmallCount: 0 });
    }
  } else if (small.length > 0) {
    // Greedy pack small files (<200 MB) in original order
    let curFiles: InspectedFileItem[] = [];
    let curBytes = 0;
    for (const sf of small) {
      const sz = sf.sizeBytes || 0;
      if (
        curFiles.length > 0 &&
        (curBytes + sz > SMALL_BATCH_MAX_BYTES || curFiles.length >= SMALL_BATCH_MAX_FILES)
      ) {
        groups.push({
          files: curFiles,
          totalBytes: curBytes,
          groupedSmallCount: curFiles.length > 1 ? curFiles.length : 0,
        });
        if (curFiles.length > 1) smallGroupedTotal += curFiles.length;
        curFiles = [];
        curBytes = 0;
      }
      curFiles.push(sf);
      curBytes += sz;
    }
    if (curFiles.length > 0) {
      groups.push({
        files: curFiles,
        totalBytes: curBytes,
        groupedSmallCount: curFiles.length > 1 ? curFiles.length : 0,
      });
      if (curFiles.length > 1) smallGroupedTotal += curFiles.length;
    }
  }

  return { groups, smallGroupedTotal };
}
