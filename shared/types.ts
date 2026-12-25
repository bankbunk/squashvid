export type SourceType =
  | 'auto'
  | 'direct'
  | 'ytdlp'
  | 'hls'
  | 'pixeldrain'
  | 'gofile'
  | 'gdrive'
  | 'dropbox'
  | 'mediafire'
  | 'mega'
  | 'bunkr'
  | 'embed'
  | 'archive'
  | 'torrent'
  | 'magnet'
  | 'telegram';

export type DeliveryMode = 'bunkr' | 'telegram' | 'both';
export type UserRole = 'owner' | 'shared';
export type JobVisibility = 'shared' | 'private';
export type JobScopeFilter = 'all' | 'private' | 'shared';

export interface OwnerWorkspaceSettings {
  defaultPresetId: string;
  defaultAlbumId: string;
  defaultAlbumName: string;
  defaultDispatchVisibility: JobVisibility;
}

export interface TelegramSourceMeta {
  chatId: string;
  messageId: number;
  fileId?: string;
  fileUniqueId?: string;
  fileName?: string;
  mimeType?: string;
  sizeBytes?: number | null;
  durationSec?: number | null;
  replyToMessageId?: number | null;
}

export interface TelegramInboxItem {
  id: string;
  kind: 'media' | 'url';
  chat_id: string;
  message_id: number;
  media_group_id?: string | null;
  file_id?: string | null;
  file_unique_id?: string | null;
  source_url: string;
  source_type: SourceType;
  title: string;
  custom_name?: string | null;
  mime_type?: string | null;
  size_bytes?: number | null;
  duration_sec?: number | null;
  width?: number | null;
  height?: number | null;
  inspection_id?: string | null;
  is_duplicate: boolean;
  duplicate_url?: string | null;
  status: 'queued' | 'dispatched' | 'removed';
  job_id?: string | null;
  sender_label?: string | null;
  created_at: string;
}

export interface TelegramAllowedUser {
  id: string;
  label?: string;
  username?: string;
  firstName?: string;
  addedVia: 'password' | 'admin';
  addedAt: string;
  lastSeenAt?: string;
}

export interface TelegramRecipientOption {
  id: string;
  label?: string;
  username?: string;
  firstName?: string;
  isOwner?: boolean;
}

export interface TelegramBotStatus {
  configured: boolean;
  hasWebhookSecret: boolean;
  webhookActive: boolean;
  webhookUrl: string;
  expectedWebhookUrl: string;
  pendingUpdates: number;
  lastError: string | null;
  botUsername: string | null;
  botName: string | null;
  ownerIdLocked: boolean;
  ownerId: string | null;
  ownerLabel?: string | null;
  ownerUsername?: string | null;
  ownerFirstName?: string | null;
  allowPasswordLogin: boolean;
  allowedUsers: TelegramAllowedUser[];
  inboxCount: number;
}

export type VideoCodec = 'libx265' | 'libsvtav1' | 'libx264' | 'copy' | 'none';
export type RateControl = 'crf' | 'abr' | 'target_mb';
export type BitDepth = 8 | 10;
export type FpsMode = 'peak' | 'cfr';
export type MaxResolution = 'source' | '2160' | '1440' | '1080' | '720' | '480';
export type MaxFps = 'source' | '60' | '30' | '24';
export type DenoiseLevel = 'off' | 'light' | 'medium';
export type ContainerFormat = 'mp4' | 'mkv' | 'webm' | 'opus' | 'm4a' | 'flac';
export type AudioCodec = 'aac' | 'libopus' | 'flac' | 'copy' | 'none';
export type OverLimitPolicy = 'reencode_1900' | 'split_video' | 'split_zip';
export type NonVideoPolicy = 'skip' | 'upload_as_is';
export type AlbumMode = 'none' | 'existing' | 'create_new' | 'auto_per_batch';
export type TorrentPackMode = 'streaming' | 'balanced' | 'parallel';
export type TorrentDownloadEngine = 'seedbox' | 'runner';
export type SeedboxCleanupPolicy = 'keep_seeding' | 'delete_after';
export type SeedboxStatusState = 'unconfigured' | 'offline' | 'ready';
export type TorrentTrackerTier = 'private' | 'registered' | 'public';

export interface SeedboxMatchInfo {
  hash: string;
  name: string;
  progress: number;
  state: string;
  sizeBytes: number;
  isPrivate: boolean;
  trackerTier?: TorrentTrackerTier;
  trackerLabel?: string | null;
  isSquashOwned: boolean;
}

export interface SeedboxHealth {
  configured: boolean;
  status: SeedboxStatusState;
  ok: boolean;
  label?: string;
  qbtVersion?: string;
  transport?: 'https+ftps' | 'https' | 'ftps' | 'none';
  freeDiskBytes?: number;
  effectiveFreeBytes?: number;
  totalDiskBytes?: number;
  pendingDownloadBytes?: number;
  activeDownloads?: number;
  activeSeeds?: number;
  torrentCount?: number;
  dlSpeedBytes?: number;
  upSpeedBytes?: number;
  alltimeUpBytes?: number;
  cycleUpBytes?: number;
  cycleQuotaBytes?: number;
  connectionStatus?: string;
  dhtEnabled?: boolean;
  pexEnabled?: boolean;
  lsdEnabled?: boolean;
  error?: string;
}

export interface SeedboxTorrentSummary {
  hash: string;
  name: string;
  sizeBytes: number;
  totalSizeBytes: number;
  progress: number;
  state: string;
  dlspeed: number;
  upspeed: number;
  eta: number;
  ratio: number;
  uploadedBytes: number;
  amountLeftBytes: number;
  numSeeds: number;
  numLeechs: number;
  addedOn: number;
  completionOn: number;
  category: string;
  tags: string[];
  isPrivate: boolean;
  trackerTier?: TorrentTrackerTier;
  trackerLabel?: string | null;
  isSquashOwned: boolean;
  savePath: string;
}

export interface TorrentFileHistoryItem {
  status: 'completed' | 'active' | 'failed';
  jobId: string;
  url?: string | null;
  albumUrl?: string | null;
  completedAt?: string | null;
}

export interface TelegramRelayState {
  relayId: string;
  status: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';
  stageLabel: string;
  progressPct: number;
  speedText?: string | null;
  etaSec?: number | null;
  recipients: string[];
  fileIds?: string[];
  ghRunId?: number | null;
  ghRunUrl?: string | null;
  error?: string | null;
  startedAt: string;
  updatedAt: string;
  completedAt?: string | null;
}

export interface TelegramDeliveredMessageRef {
  fileIndex: number;
  fileName: string;
  chatId: string;
  messageIds: number[];
  fileUrl?: string | null;
}

export interface DeferredRetryState {
  active: boolean;
  attempt: number;
  maxAttempts: number;
  nextCheckAt: string;
  startedAt: string;
  lastError: string;
  cdnHost?: string | null;
}

export interface BunkrFallbackAsset {
  assetId: number;
  assetName: string;
  displayName: string;
  originalName?: string | null;
  size: number;
  partIndex: number;
  partTotal: number;
  inputSizeBytes?: number | null;
  durationSec?: number | null;
  skippedReencode?: number;
  fallbackUrl?: string | null;
  transferred?: boolean;
}

export interface BunkrTransferState {
  status: 'waiting' | 'queued' | 'running' | 'completed' | 'failed';
  repo: string;
  releaseTag: string;
  releaseId?: number | null;
  assets: BunkrFallbackAsset[];
  transferId?: string | null;
  attempts: number;
  maxAttempts: number;
  nextCheckAt?: string | null;
  stageLabel: string;
  progressPct: number;
  speedText?: string | null;
  etaSec?: number | null;
  ghRunId?: number | null;
  ghRunUrl?: string | null;
  error?: string | null;
  startedAt: string;
  updatedAt: string;
  completedAt?: string | null;
}

export interface EncoderConfig {
  // Video tab
  videoCodec: VideoCodec;
  bitDepth: BitDepth;
  rateControl: RateControl;
  crf: number;
  bitrateKbps: number;
  twoPass: boolean;
  targetSizeMb: number;
  encoderPreset: string; // e.g. '6' for SVT-AV1-Essential, or 'medium'/'fast' for x265/x264
  aqDarkBias: boolean; // x265 aq-mode=3 + strong-intra-smoothing=0
  av1FilmGrain?: number; // SVT-AV1 film-grain synthesis level (0 = off, 4-16 for noisy dark footage)
  encoderProfile: string; // 'auto' | 'main' | 'main10' | 'high'
  encoderLevel: string; // 'auto' | '4.0' | '4.1' | '5.0' | '5.1'
  container: ContainerFormat;
  faststart: boolean;
  extraVideoArgs: string;

  // Dimensions & Filters tab
  maxResolution: MaxResolution;
  maxFps: MaxFps;
  fpsMode: FpsMode;
  denoise: DenoiseLevel;
  deinterlace: boolean;
  trimStart: string; // '' or 'HH:MM:SS' / seconds
  trimEnd: string;

  // Audio tab
  audioCodec: AudioCodec;
  audioBitrateKbps: number;
  audioCopyIfSmaller: boolean;
  audioSampleRate: 'source' | '48000' | '44100';
  audioNormalize: boolean;

  // Subtitles & Chapters tab
  keepSubtitles: boolean;
  embedYtdlpSubs: boolean;
  keepChapters: boolean;
  keepMetadata: boolean;
  sponsorBlock: boolean;

  // Delivery & Safety tab
  unpackArchives: boolean;
  nonVideoPolicy: NonVideoPolicy;
  overLimitPolicy: OverLimitPolicy;
  neverInflate: boolean;
  autoFitTimeout: boolean;
  fallbackToRelease: boolean;
  extractPlaylist: boolean;
  playlistItems: string; // e.g. '1-5,8'
  ytdlpQuality: 'best' | '2160' | '1080' | '720';
  customName: string;
  referer: string;
  userAgent: string;
  sourceOverride: SourceType;
  torrentWarp?: boolean; // Route BitTorrent/magnet traffic through isolated Free Cloudflare WARP inside runner
  torrentNoCompress?: boolean; // Direct Leech: upload torrent files raw without FFmpeg encoding (split .zip if >1950 MB)
  torrentBundleNonVideo?: boolean; // Bundle selected non-video torrent files into one .zip archive
  torrentPackZip?: boolean; // Pack ALL selected Direct Leech files (preserving folder tree) into stored split .zip parts
  torrentInfoHash?: string; // Canonical BitTorrent info_hash for automatic per-file duplicate tagging
  torrentSelectedNames?: string[]; // Exact original filenames included in this job for duplicate tagging
  torrentEngine?: TorrentDownloadEngine; // 'seedbox' (Giga-Rapid) or 'runner' (GitHub Actions WARP)
  seedboxHash?: string; // Canonical lowercase infohash staged on remote seedbox
  seedboxOwned?: boolean; // True ONLY when Squash freshly added the torrent (safe for auto-cleanup)
  seedboxCleanup?: SeedboxCleanupPolicy; // Post-upload seedbox action for Squash-owned torrents
  seedboxRatioLimit?: number | null; // Optional per-torrent ratio limit (>0 custom, -1 unlimited, null = default)
  seedboxSavePath?: string; // Remote save_path reported by qBittorrent
  seedboxSelectedPaths?: string[]; // Exact relative paths in torrent for path-first matching
  seedboxDeferred?: boolean; // True while waiting on Seedbox to reach 100% before launching GitHub Actions
  seedboxDeferredMaxParallel?: number; // Preserved maxParallel cap for deferred Seedbox batch dispatch
  deferredRetry?: DeferredRetryState | null; // Zero-runner background auto-retry when an upstream CDN node is temporarily offline
  seedboxPublicAutoUpload?: boolean; // Safe adaptive upload guard for Squash-owned public torrents while downloading
  seedboxInitialUpLimitBytes?: number; // Initial upload limit bytes set at staging
  skipEncodeRequested?: boolean; // Mid-job signal to abort FFmpeg and upload raw downloaded file directly
  skipEncodeDelivery?: DeliveryMode; // Optional destination override when skipping encode mid-job
  skipEncodeRecipients?: string[]; // Optional explicit Telegram recipient IDs when skipping encode mid-job
  delivery?: DeliveryMode;
  telegramRecipients?: string[]; // Explicit numeric Telegram user IDs to deliver output media to (never falls back to TG_OWNER_ID)
  telegramSentRecipients?: string[]; // Recipients who have already received all files of this job on Telegram
  telegramDeliveredMsgs?: TelegramDeliveredMessageRef[]; // Bot-owned chatId+messageIds for instant zero-runner copyMessages re-sends
  telegramRelay?: TelegramRelayState | null; // Live in-place Bunkr -> Telegram relay progress for completed jobs
  bunkrTransfer?: BunkrTransferState | null; // Automatic private GitHub Release -> Bunkr transfer queue & progress
  directRelay?: boolean; // Direct passthrough send without FFmpeg encoding (e.g., Vault -> Telegram)
  bunkrFileId?: string; // Optional numeric Bunkr file ID (skips /f/<slug> lookup)
  sourceUrls?: string[]; // Ordered multi-volume split-archive part URLs handled together on 1 runner
  sourceFileNames?: string[]; // Exact original volume filenames matching sourceUrls (e.g. part1.rar..part4.rar)
  archivePassword?: string; // Optional password for encrypted .rar/.zip/.7z archives (stripped from public config_json, stored only in encrypted job_payloads)
  tgMeta?: TelegramSourceMeta;
}

export interface PresetDefinition {
  id: string;
  name: string;
  description: string;
  badge: string;
  estLabel: string;
  builtIn?: boolean;
  config: EncoderConfig;
}

export interface ComposerSavedState {
  presetId: string;
  config: EncoderConfig;
  albumMode: AlbumMode;
  albumId: string;
  newAlbumName: string;
  newAlbumPublic: boolean;
  maxParallel: number;
  activeSettingsTab: 'video' | 'dimensions' | 'audio' | 'subtitles' | 'delivery';
  settingsExpanded: boolean;
}

export interface AppSettings {
  defaultPresetId: string;
  defaultAlbumId: string;
  defaultAlbumName: string;
  autoFitTimeout: boolean;
  neverInflate: boolean;
  fallbackToRelease: boolean;
  autoPurgeLogs: boolean;
  monthlyMinuteBudget: number;
  bunkrChunkMb: number;
  browserNotifications: boolean;
  discordWebhookUrl: string;
  telegramBotToken: string;
  telegramChatId: string;
  seedboxEnabled: boolean;
  seedboxQuotaGb: number;
  seedboxCycleResetDay: number;
  seedboxDefaultPublicCleanup: SeedboxCleanupPolicy;
  seedboxDefaultPrivateCleanup: SeedboxCleanupPolicy;
  seedboxPrivateMaxRatio: number;
  seedboxPublicUploadLimitKbps: number;
  seedboxPublicSequential: boolean;
}

export type JobStatus =
  | 'queued'
  | 'preflight'
  | 'cleanup'
  | 'downloading'
  | 'probing'
  | 'encoding'
  | 'splitting'
  | 'uploading'
  | 'completed'
  | 'failed'
  | 'cancelled';

export interface MediaStreamInfo {
  codec?: string;
  width?: number;
  height?: number;
  fps?: number;
  bitrateKbps?: number;
  pixFmt?: string;
  audioCodec?: string;
  audioChannels?: number;
  audioBitrateKbps?: number;
  audioSampleRate?: number;
  encoderPresetUsed?: string;
  autoAdjustedReason?: string;
  uploadedOriginal?: boolean;
  torrentUploadedBytes?: number;
  torrentDownloadedBytes?: number;
  torrentRatio?: number;
  torrentSeedingSec?: number;
  torrentPrivate?: boolean;
  torrentRoute?: string;
  seedboxTransport?: string;
}

export interface ProbeEstimate {
  estTimeSec: number;
  estSizeBytes: number;
  sampleFps: number;
  sampleSpeed: number;
  adjustedPreset?: string;
  reason?: string;
  fileIndex?: number;
  fileName?: string;
  inputBytes?: number;
  durationSec?: number;
  writtenBytes?: number;
  liveBitrateKbps?: number | null;
  isLive?: boolean;
}

export interface JobPreviewItem {
  fileIndex: number;
  fileName?: string | null;
  thumbUrl?: string | null;
  fullUrl?: string | null;
  frames?: number | null;
}

export interface JobFileRecord {
  id: string;
  job_id: string;
  file_name: string;
  original_name?: string | null;
  input_size_bytes?: number | null;
  output_size_bytes?: number | null;
  duration_sec?: number | null;
  url: string;
  album_url?: string | null;
  destination: 'bunkr' | 'github_release' | 'telegram' | 'both';
  part_index: number;
  part_total: number;
  skipped_reencode: number;
  created_at: string;
}

export interface JobRecord {
  id: string;
  batch_id?: string | null;
  visibility?: JobVisibility;
  title: string;
  source_url: string;
  source_type: SourceType;
  status: JobStatus;
  stage_label: string;
  progress_pct: number;
  speed_text?: string | null;
  eta_sec?: number | null;
  current_file_index: number;
  total_files_count: number;
  preset_id: string;
  preset_name: string;
  config: EncoderConfig;
  album_id?: string | null;
  album_name?: string | null;
  album_url?: string | null;
  selected_files?: string | null;
  inspection_id?: string | null;
  disk_cleaned: boolean;
  runner_cores?: number | null;
  input_size_bytes?: number | null;
  output_size_bytes?: number | null;
  duration_sec?: number | null;
  input_info?: MediaStreamInfo | null;
  output_info?: MediaStreamInfo | null;
  probe_est?: ProbeEstimate | null;
  destination: 'bunkr' | 'github_release' | 'telegram' | 'both';
  release_tag?: string | null;
  gh_run_id?: number | null;
  gh_run_url?: string | null;
  gh_duration_sec?: number | null;
  log_purged: boolean;
  error_message?: string | null;
  warnings: string[];
  created_at: string;
  updated_at: string;
  completed_at?: string | null;
  has_preview?: boolean;
  preview_thumb_url?: string | null;
  preview_full_url?: string | null;
  preview_frames?: number | null;
  preview_items?: JobPreviewItem[];
  files: JobFileRecord[];
}

export interface InspectedFileItem {
  id: string;
  name: string;
  path: string;
  relPath?: string;
  sizeBytes?: number | null;
  durationSec?: number | null;
  resolution?: string | null;
  isVideo: boolean;
  ext: string;
  directUrl?: string;
  progress?: number;
  seedboxPriority?: number;
  history?: TorrentFileHistoryItem | null;
}

export interface PreflightItemResult {
  url: string;
  normalizedUrl: string;
  sourceType: SourceType;
  status: 'ready' | 'unverified' | 'error';
  message: string;
  httpStatus?: number;
  filename?: string;
  contentType?: string;
  sizeBytes?: number | null;
  durationSec?: number | null;
  acceptRanges?: boolean;
  needsDiskCleanup?: boolean;
  exceedsRunnerDisk?: boolean;
  needsRemoteInspect?: boolean;
  hlsVariants?: Array<{ resolution: string; bandwidthKbps: number }>;
  files?: InspectedFileItem[];
  infoHash?: string | null;
  isPrivate?: boolean;
  trackerTier?: TorrentTrackerTier;
  trackerLabel?: string | null;
  seedboxMatch?: SeedboxMatchInfo | null;
  duplicateJob?: {
    id: string;
    title: string;
    completedAt: string;
    presetName: string;
    firstUrl?: string;
    albumUrl?: string | null;
  } | null;
}

export interface BunkrAlbum {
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
  url: string;
  isPrivate?: boolean;
}

export interface BunkrUploadFile {
  id?: number;
  name: string;
  original?: string;
  type?: string;
  size: number;
  timestamp?: number;
  albumid?: number | null;
  url: string;
  thumb?: string;
  previewThumbUrl?: string | null;
  previewFullUrl?: string | null;
  previewFrames?: number | null;
}

export interface DashboardStats {
  totalJobs: number;
  activeJobs: number;
  completedJobs: number;
  failedJobs: number;
  totalInputBytes: number;
  totalOutputBytes: number;
  totalSavedBytes: number;
  savedPct: number;
  monthMinutesUsed: number;
  monthMinuteBudget: number;
}

export type ActivityLogLevel = 'info' | 'ok' | 'warn' | 'err';

export type ActivityLogCategory = 'job' | 'seedbox' | 'github' | 'telegram' | 'auth' | 'vault' | 'system';

export interface ActivityLogEntry {
  id: string;
  created_at: string;
  level: ActivityLogLevel;
  category: ActivityLogCategory;
  action: string;
  message: string;
  entity_id: string | null;
  details: Record<string, unknown> | null;
  visibility?: JobVisibility;
}

export type ToastLevel = 'ok' | 'err' | 'warn' | 'info';
