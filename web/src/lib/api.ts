import type {
  ActivityLogEntry,
  AppSettings,
  BunkrAlbum,
  BunkrUploadFile,
  ComposerSavedState,
  DashboardStats,
  DeliveryMode,
  EncoderConfig,
  InspectedFileItem,
  JobRecord,
  JobScopeFilter,
  JobVisibility,
  OwnerWorkspaceSettings,
  PreflightItemResult,
  PresetDefinition,
  SeedboxHealth,
  SeedboxMatchInfo,
  SeedboxTorrentSummary,
  SourceType,
  TelegramAllowedUser,
  TelegramBotStatus,
  TelegramInboxItem,
  TelegramRecipientOption,
  TorrentTrackerTier,
  UserRole,
} from '@shared/types.ts';

export class ApiError extends Error {
  status: number;
  isChallenge: boolean;
  constructor(message: string, status: number, isChallenge = false) {
    super(message);
    this.status = status;
    this.isChallenge = isChallenge;
  }
}

export const VERIFY_NEEDED_EVENT = 'squash:verify-needed';
export const VERIFY_OK_EVENT = 'squash:verify-ok';
export const NEW_BUILD_EVENT = 'squash:new-build';

let cachedClientBuildId: string | null | undefined;
export function getClientBuildId(): string | null {
  if (cachedClientBuildId !== undefined) return cachedClientBuildId;
  if (typeof document === 'undefined') return null;
  const val = document.querySelector('meta[name="squash-build"]')?.getAttribute('content')?.trim() || '';
  cachedClientBuildId = val && val !== 'dev' ? val : null;
  return cachedClientBuildId;
}

let lastNotifiedBuildId: string | null = null;
export function reportObservedBuildId(serverBuildId: string | null | undefined): void {
  const srv = (serverBuildId || '').trim();
  const local = getClientBuildId();
  if (!srv || !local || srv === 'dev' || srv === local || srv === lastNotifiedBuildId) return;
  lastNotifiedBuildId = srv;
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(NEW_BUILD_EVENT, { detail: { buildId: srv } }));
  }
}

async function req<T>(url: string, init?: RequestInit, timeoutMs?: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let ctrl: AbortController | null = null;
  let signal = init?.signal;
  if (timeoutMs && timeoutMs > 0 && typeof AbortController !== 'undefined') {
    ctrl = new AbortController();
    if (init?.signal) {
      if (init.signal.aborted) {
        ctrl.abort();
      } else {
        init.signal.addEventListener('abort', () => ctrl?.abort(), { once: true });
      }
    }
    signal = ctrl.signal;
    timer = setTimeout(() => ctrl?.abort(), timeoutMs);
  }
  let res: Response;
  try {
    res = await fetch(url, {
      credentials: 'same-origin',
      cache: 'no-store',
      ...init,
      ...(signal ? { signal } : {}),
      headers: {
        ...(init?.body && !(init.body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}),
        ...(init?.headers || {}),
      },
    });
  } catch (err) {
    if (timer) clearTimeout(timer);
    if (err instanceof DOMException && err.name === 'AbortError' && !init?.signal?.aborted) {
      throw new ApiError('Request timed out — check your internet connection.', 408);
    }
    throw err;
  } finally {
    if (timer) clearTimeout(timer);
  }
  const srvBuild = res.headers.get('X-Squash-Build');
  if (srvBuild) reportObservedBuildId(srvBuild);
  const ctype = (res.headers.get('content-type') || '').toLowerCase();
  const mitigated = (res.headers.get('x-vercel-mitigated') || '').toLowerCase();
  const rawText = await res.text();
  let data = {} as { error?: string; code?: string } & T;
  if (rawText && !ctype.includes('text/html')) {
    try {
      data = JSON.parse(rawText) as { error?: string; code?: string } & T;
    } catch {
      // Non-JSON payload handled below
    }
  }
  const looksLikeChallenge =
    mitigated === 'challenge' ||
    ((res.status === 403 || res.status === 429 || res.status === 503) &&
      (ctype.includes('text/html') || data.code === 'challenge' || rawText.includes('Vercel Security Checkpoint')));
  if (looksLikeChallenge) {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(VERIFY_NEEDED_EVENT, { detail: { status: res.status } }));
    }
    throw new ApiError('Browser verification required — reload the page to continue.', res.status, true);
  }
  if (!res.ok) {
    throw new ApiError(data.error || `Request failed (${res.status})`, res.status);
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(VERIFY_OK_EVENT));
  }
  return data;
}

export interface BunkrHealth {
  ok: boolean;
  maintenance: boolean;
  maxSize: string;
  maxSizeMb: number;
  defaultChunkMb: number;
  maxChunkMb: number;
  nodeUrl?: string;
  error?: string;
}

export interface RepoInfo {
  fullName: string;
  isPrivate: boolean;
  defaultBranch: string;
  runnerSpec: string;
  privateFallbackAvailable?: boolean;
  fallbackRepo?: string | null;
  ok: boolean;
  error?: string;
}

export interface GofileTokenEntry {
  id: string;
  label: string;
  preview: string;
  email: string | null;
  tier: string | null;
  addedAt: string;
}

export interface GofileTokensResponse {
  ok: boolean;
  envConfigured: boolean;
  envPreview: string | null;
  tokens: GofileTokenEntry[];
}

export interface BootstrapResponse {
  ok: true;
  appName: string;
  role: UserRole;
  appSettings: AppSettings;
  composerState: ComposerSavedState;
  ownerSettings?: OwnerWorkspaceSettings;
  sharedComposerState?: ComposerSavedState;
  privateAlbumIds?: string[];
  customPresets: PresetDefinition[];
  albums: BunkrAlbum[];
  stats: DashboardStats;
  bunkrHealth: BunkrHealth;
  repoInfo: RepoInfo;
  seedboxHealth?: SeedboxHealth;
  telegramConfigured?: boolean;
  telegramRecipients?: TelegramRecipientOption[];
}

export interface InspectionResponse {
  id: string;
  source_url: string;
  source_type: SourceType;
  title: string;
  status: 'queued' | 'running' | 'ready' | 'failed';
  total_size_bytes?: number | null;
  info_hash?: string | null;
  already_done_count?: number;
  is_private?: boolean;
  tracker_tier?: TorrentTrackerTier;
  tracker_label?: string | null;
  tracker_count?: number;
  is_v2_only?: boolean;
  seedbox_match?: SeedboxMatchInfo | null;
  error_message?: string | null;
  files: InspectedFileItem[];
}

export const api = {
  authStatus: () =>
    req<{ authenticated: boolean; appName: string; role?: UserRole; ownerPasswordConfigured?: boolean }>('/api/auth/status'),
  login: (password: string) =>
    req<{ ok: boolean; authenticated: boolean; role?: UserRole }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ password }),
    }),
  logout: () => req<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),
  logoutAll: (includeCurrent = false, targetRole?: 'self' | 'shared' | 'all') =>
    req<{ ok: boolean; loggedOut: boolean; revokedRole?: string }>('/api/auth/logout-all', {
      method: 'POST',
      body: JSON.stringify({ includeCurrent, ...(targetRole ? { targetRole } : {}) }),
    }),
  updateOwnerPassword: (currentPassword: string, newPassword: string) =>
    req<{ ok: boolean }>('/api/auth/owner-password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword }),
    }),

  bootstrap: () => req<BootstrapResponse>('/api/bootstrap'),

  saveComposerState: (state: ComposerSavedState) =>
    req<{ ok: boolean; state: ComposerSavedState }>('/api/composer-state', {
      method: 'PUT',
      body: JSON.stringify(state),
    }),

  saveSharedComposerState: (state: Partial<ComposerSavedState>) =>
    req<{ ok: boolean; state: ComposerSavedState }>('/api/composer-state/shared', {
      method: 'PUT',
      body: JSON.stringify(state),
    }),

  saveSettings: (settings: Partial<AppSettings>) =>
    req<{ ok: boolean; settings: AppSettings }>('/api/settings', {
      method: 'PUT',
      body: JSON.stringify(settings),
    }),

  saveOwnerSettings: (ownerSettings: Partial<OwnerWorkspaceSettings>) =>
    req<{ ok: boolean; ownerSettings: OwnerWorkspaceSettings }>('/api/settings/owner', {
      method: 'PUT',
      body: JSON.stringify(ownerSettings),
    }),

  createPreset: (payload: { name: string; description?: string; badge?: string; config: EncoderConfig }) =>
    req<{ ok: boolean; preset: PresetDefinition }>('/api/presets', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deletePreset: (id: string) => req<{ ok: boolean }>(`/api/presets/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  preflight: (payload: {
    urls: string[];
    referer?: string;
    userAgent?: string;
    cookie?: string;
    sourceOverride?: SourceType;
    skipHealthCheck?: boolean;
  }) =>
    req<{ ok: boolean; bunkrHealth: BunkrHealth | null; items: Array<PreflightItemResult & { inspectionId?: string }> }>(
      '/api/preflight',
      { method: 'POST', body: JSON.stringify(payload) },
    ),

  uploadTorrentFile: (file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    return req<{ ok: boolean; inspection: InspectionResponse }>('/api/inspect/torrent-upload', {
      method: 'POST',
      body: fd,
    });
  },

  startRemoteInspect: (payload: {
    url: string;
    sourceType?: SourceType;
    referer?: string;
    userAgent?: string;
    cookies?: string;
  }) =>
    req<{ ok: boolean; id: string; status: string; via?: 'seedbox' | 'runner'; inspection?: InspectionResponse }>(
      '/api/inspect/remote',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),

  getInspection: (id: string) =>
    req<{ ok: boolean; inspection: InspectionResponse }>(`/api/inspect/${encodeURIComponent(id)}`),

  listJobs: (params?: {
    status?: string;
    scope?: JobScopeFilter;
    q?: string;
    reconcile?: boolean | 'force';
    fast?: boolean;
    signal?: AbortSignal;
    timeoutMs?: number;
  }) => {
    const qs = new URLSearchParams();
    if (params?.status && params.status !== 'all') qs.set('status', params.status);
    if (params?.scope && params.scope !== 'all') qs.set('scope', params.scope);
    if (params?.q?.trim()) qs.set('q', params.q.trim());
    if (params?.fast) qs.set('fast', '1');
    else if (params?.reconcile === false) qs.set('reconcile', '0');
    else if (params?.reconcile === 'force') qs.set('reconcile', 'force');
    const s = qs.toString();
    return req<{
      ok: boolean;
      jobs: JobRecord[];
      stats: DashboardStats;
      scopeCounts?: { all: number; private: number; shared: number };
    }>(
      `/api/jobs${s ? '?' + s : ''}`,
      params?.signal ? { signal: params.signal } : undefined,
      params?.timeoutMs ?? 15_000,
    );
  },

  createJobs: (payload: {
    items: Array<{
      url: string;
      sourceUrls?: string[];
      sourceFileNames?: string[];
      title?: string;
      sourceType?: SourceType;
      selectedFiles?: string;
      inspectionId?: string;
      knownSizeBytes?: number | null;
      customName?: string;
      fileNames?: Record<string, string>;
      torrentInfoHash?: string;
      torrentSelectedNames?: string[];
      torrentNoCompress?: boolean;
      torrentBundleNonVideo?: boolean;
      torrentPackZip?: boolean;
      torrentEngine?: 'seedbox' | 'runner';
      seedboxHash?: string;
      seedboxCleanup?: 'keep_seeding' | 'delete_after';
      seedboxRatioLimit?: number | null;
      seedboxSelectedPaths?: string[];
      torrentIsPrivate?: boolean;
      torrentTrackerTier?: TorrentTrackerTier;
    }>;
    presetId: string;
    presetName: string;
    config: EncoderConfig;
    cookies?: string;
    archivePassword?: string;
    albumMode: 'none' | 'existing' | 'create_new' | 'auto_per_batch';
    albumId?: string;
    albumName?: string;
    albumUrl?: string;
    newAlbumName?: string;
    newAlbumPublic?: boolean;
    maxParallel: number;
    visibility?: JobVisibility;
  }) =>
    req<{
      ok: boolean;
      batchId: string | null;
      jobIds: string[];
      deferredCount?: number;
      album: { id: string; name: string; url: string } | null;
      createdAlbum?: BunkrAlbum | null;
      warnings?: string[];
    }>('/api/jobs', { method: 'POST', body: JSON.stringify(payload) }),

  setJobVisibility: (id: string, visibility: JobVisibility) =>
    req<{ ok: boolean; id: string; visibility: JobVisibility }>(
      `/api/jobs/${encodeURIComponent(id)}/visibility`,
      { method: 'PATCH', body: JSON.stringify({ visibility }) },
    ),

  updateJobsAlbum: (payload: {
    jobIds: string[];
    albumMode: 'none' | 'existing' | 'create_new';
    albumId?: string;
    albumName?: string;
    albumUrl?: string;
    newAlbumName?: string;
    newAlbumPublic?: boolean;
  }) =>
    req<{
      ok: boolean;
      updatedIds: string[];
      uploadingIds: string[];
      skippedIds: string[];
      album: { id: string; name: string | null; url: string | null } | null;
      createdAlbum?: BunkrAlbum | null;
    }>('/api/jobs/album', { method: 'PATCH', body: JSON.stringify(payload) }),

  cancelJob: (id: string) =>
    req<{ ok: boolean; ghCancelled: boolean; cooperativeOnly?: boolean; otherActiveSiblings?: number; seedboxCleaned?: boolean }>(
      `/api/jobs/${encodeURIComponent(id)}/cancel`,
      { method: 'POST' },
    ),

  renameJob: (id: string, title: string) =>
    req<{ ok: boolean; id: string; title: string; status: string }>(
      `/api/jobs/${encodeURIComponent(id)}/rename`,
      { method: 'PATCH', body: JSON.stringify({ title }) },
    ),

  skipEncodeJob: (id: string, delivery?: DeliveryMode, recipients?: string[]) =>
    req<{ ok: boolean; delivery: DeliveryMode; status: string }>(
      `/api/jobs/${encodeURIComponent(id)}/skip-encode`,
      {
        method: 'POST',
        body: JSON.stringify({
          ...(delivery ? { delivery } : {}),
          ...(recipients && recipients.length > 0 ? { recipients } : {}),
        }),
      },
    ),

  sendJobToTelegram: (
    id: string,
    payload: { recipients: string[]; fileIds?: string[]; replaceRecipients?: boolean },
  ) =>
    req<{
      ok: boolean;
      mode: 'live_sync' | 'instant' | 'relay';
      status?: string;
      destination?: DeliveryMode;
      recipients?: string[];
      deliveredCount?: number;
      deliveredChatIds?: string[];
      failedRecipients?: Record<string, string>;
      relayId?: string;
      fileCount?: number;
    }>(`/api/jobs/${encodeURIComponent(id)}/send-telegram`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  cancelJobTelegramRelay: (id: string) =>
    req<{ ok: boolean; ghCancelled?: boolean; alreadyStopped?: boolean }>(
      `/api/jobs/${encodeURIComponent(id)}/send-telegram/cancel`,
      { method: 'POST' },
    ),

  dismissJobTelegramRelay: (id: string) =>
    req<{ ok: boolean }>(`/api/jobs/${encodeURIComponent(id)}/send-telegram/dismiss`, {
      method: 'POST',
    }),

  bulkSendJobsToTelegram: (jobIds: string[], recipients: string[]) =>
    req<{
      ok: boolean;
      updatedIds: string[];
      uploadingIds: string[];
      skippedIds: string[];
      recipients: string[];
    }>('/api/jobs/bulk-send-telegram', {
      method: 'POST',
      body: JSON.stringify({ jobIds, recipients }),
    }),

  sendVaultFileToTelegram: (payload: {
    fileId?: number | string;
    url: string;
    fileName?: string;
    sizeBytes?: number;
    albumName?: string | null;
    albumUrl?: string | null;
    recipients: string[];
    visibility?: JobVisibility;
  }) =>
    req<{ ok: boolean; jobId: string; recipients: string[] }>('/api/bunkr/uploads/send-telegram', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  jobPreviewUrl: (id: string, size: 'thumb' | 'full' = 'thumb', fileIndex?: number) =>
    `/api/jobs/${encodeURIComponent(id)}/preview?size=${size}${fileIndex && fileIndex >= 1 ? `&idx=${fileIndex}` : ''}`,

  retryJobNow: (id: string) =>
    req<{ ok: boolean; runId: number | null }>(`/api/jobs/${encodeURIComponent(id)}/retry-now`, {
      method: 'POST',
    }),
  transferBunkrJob: (id: string) =>
    req<{ ok: boolean; transferId: string | null }>(`/api/jobs/${encodeURIComponent(id)}/transfer-bunkr`, {
      method: 'POST',
    }),
  retryJob: (id: string, body?: { config?: Partial<EncoderConfig>; cookies?: string; archivePassword?: string }) =>
    req<{ ok: boolean; jobId: string; deferred?: boolean }>(`/api/jobs/${encodeURIComponent(id)}/retry`, {
      method: 'POST',
      body: JSON.stringify(body || {}),
    }),

  retryBatch: (jobIds?: string[], dedupe = true) =>
    req<{ ok: boolean; jobIds: string[]; batchId: string | null; skipped: number }>('/api/jobs/retry-batch', {
      method: 'POST',
      body: JSON.stringify({ jobIds, dedupe }),
    }),

  clearFailedJobs: () => req<{ ok: boolean; deleted: number }>('/api/jobs/failed', { method: 'DELETE' }),

  deleteJob: (id: string, deleteRelease = false) =>
    req<{ ok: boolean }>(`/api/jobs/${encodeURIComponent(id)}${deleteRelease ? '?deleteRelease=1' : ''}`, {
      method: 'DELETE',
    }),

  deleteJobRelease: (id: string) =>
    req<{ ok: boolean }>(`/api/jobs/${encodeURIComponent(id)}/release`, { method: 'DELETE' }),

  bunkrHealth: () => req<{ ok: boolean; health: BunkrHealth }>('/api/bunkr/health', undefined, 10_000),
  listGofileTokens: () => req<GofileTokensResponse>('/api/gofile/tokens'),
  addGofileToken: (payload: { label?: string; token: string }) =>
    req<{ ok: boolean; token: GofileTokenEntry }>('/api/gofile/tokens', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deleteGofileToken: (id: string) =>
    req<{ ok: boolean }>(`/api/gofile/tokens/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  listAlbums: () => req<{ ok: boolean; albums: BunkrAlbum[] }>('/api/bunkr/albums'),
  createAlbum: (payload: { name: string; description?: string; public?: boolean; isPrivate?: boolean }) =>
    req<{ ok: boolean; album: BunkrAlbum }>('/api/bunkr/albums', { method: 'POST', body: JSON.stringify(payload) }),
  setAlbumPrivacy: (id: number | string, isPrivate: boolean) =>
    req<{ ok: boolean; id: string; isPrivate: boolean; privateAlbumIds: string[] }>(
      `/api/bunkr/albums/${encodeURIComponent(String(id))}/privacy`,
      { method: 'PATCH', body: JSON.stringify({ isPrivate }) },
    ),

  listUploads: (page = 0) =>
    req<{ ok: boolean; files: BunkrUploadFile[]; count: number; basedomain: string }>(
      `/api/bunkr/uploads?page=${page}`,
    ),
  deleteUpload: (id: number) =>
    req<{ ok: boolean }>('/api/bunkr/uploads/delete', { method: 'POST', body: JSON.stringify({ id }) }),

  systemHealth: () =>
    req<{
      ok: boolean;
      bunkrHealth: BunkrHealth;
      repoInfo: RepoInfo;
      seedboxHealth?: SeedboxHealth;
      recentRuns: Array<{ id: number; name: string; status: string; conclusion: string | null; html_url: string; created_at: string; updated_at?: string }>;
      stats: DashboardStats;
    }>('/api/health/system'),

  seedboxStatus: () => req<{ ok: boolean; health: SeedboxHealth }>('/api/seedbox/status'),
  seedboxSetPrivacy: (payload: { dht: boolean; pex: boolean; lsd: boolean }) =>
    req<{ ok: boolean; dht?: boolean; pex?: boolean; lsd?: boolean; health?: SeedboxHealth }>('/api/seedbox/privacy', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  seedboxTorrents: () =>
    req<{ ok: boolean; health: SeedboxHealth; torrents: SeedboxTorrentSummary[] }>('/api/seedbox/torrents'),
  seedboxTorrentFiles: (hash: string) =>
    req<{
      ok: boolean;
      torrent: SeedboxTorrentSummary;
      files: InspectedFileItem[];
      already_done_count: number;
    }>(`/api/seedbox/torrents/${encodeURIComponent(hash)}/files`),
  seedboxDeleteTorrent: (hash: string) =>
    req<{ ok: boolean }>(`/api/seedbox/torrents/${encodeURIComponent(hash)}`, { method: 'DELETE' }),

  purgeActionsRuns: (maxAgeHours = 0) =>
    req<{ ok: boolean; deleted: number; failed: number; kept: number; remaining: number }>(
      '/api/actions/purge',
      { method: 'POST', body: JSON.stringify({ maxAgeHours }) },
    ),

  telegramStatus: () => req<{ ok: boolean; status: TelegramBotStatus }>('/api/telegram/status'),
  telegramSetup: () =>
    req<{ ok: boolean; webhookUrl: string; status: TelegramBotStatus }>('/api/telegram/setup', { method: 'POST' }),
  telegramDisconnect: () =>
    req<{ ok: boolean; status: TelegramBotStatus }>('/api/telegram/disconnect', { method: 'POST' }),
  telegramTest: () => req<{ ok: boolean }>('/api/telegram/test', { method: 'POST' }),
  telegramUsers: () =>
    req<{
      ok: boolean;
      users: TelegramAllowedUser[];
      recipients: TelegramRecipientOption[];
      configured: boolean;
      ownerId: string | null;
      ownerLabel: string | null;
      ownerUsername: string | null;
      ownerFirstName: string | null;
      allowPasswordLogin: boolean;
    }>('/api/telegram/users'),
  telegramAddUser: (id: string, label?: string) =>
    req<{ ok: boolean; user: TelegramAllowedUser; users: TelegramAllowedUser[]; recipients?: TelegramRecipientOption[] }>(
      '/api/telegram/users',
      {
        method: 'POST',
        body: JSON.stringify({ id, label }),
      },
    ),
  telegramRenameUser: (id: string, label: string) =>
    req<{
      ok: boolean;
      isOwner: boolean;
      ownerLabel: string | null;
      user: TelegramAllowedUser | null;
      users: TelegramAllowedUser[];
      recipients?: TelegramRecipientOption[];
    }>(`/api/telegram/users/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ label }),
    }),
  telegramRemoveUser: (id: string) =>
    req<{ ok: boolean; removed: boolean; users: TelegramAllowedUser[]; recipients?: TelegramRecipientOption[] }>(
      `/api/telegram/users/${encodeURIComponent(id)}`,
      { method: 'DELETE' },
    ),
  telegramSetAuthConfig: (allowPasswordLogin: boolean) =>
    req<{ ok: boolean; allowPasswordLogin: boolean }>('/api/telegram/users/config', {
      method: 'PATCH',
      body: JSON.stringify({ allowPasswordLogin }),
    }),
  telegramInbox: () => req<{ ok: boolean; items: TelegramInboxItem[] }>('/api/telegram/inbox'),
  telegramRenameItem: (id: string, customName: string) =>
    req<{ ok: boolean }>(`/api/telegram/inbox/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ customName }),
    }),
  telegramRemoveItem: (id: string) =>
    req<{ ok: boolean }>(`/api/telegram/inbox/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  telegramClearInbox: () => req<{ ok: boolean; cleared: number }>('/api/telegram/inbox', { method: 'DELETE' }),
  telegramStartInbox: (payload: {
    itemIds?: string[];
    presetId: string;
    presetName: string;
    config: EncoderConfig;
    albumMode: 'none' | 'existing' | 'create_new' | 'auto_per_batch';
    albumId?: string;
    albumName?: string;
    albumUrl?: string;
    newAlbumName?: string;
    newAlbumPublic?: boolean;
    maxParallel: number;
    cookies?: string;
    visibility?: JobVisibility;
  }) =>
    req<{
      ok: boolean;
      batchId: string | null;
      jobIds: string[];
      deferredCount?: number;
      album: { id: string; name: string; url: string } | null;
      createdAlbum?: BunkrAlbum | null;
    }>('/api/telegram/inbox/start', { method: 'POST', body: JSON.stringify(payload) }),

  listLogs: (params?: { category?: string; level?: string; q?: string; limit?: number }) => {
    const qs = new URLSearchParams();
    if (params?.category && params.category !== 'all') qs.set('category', params.category);
    if (params?.level && params.level !== 'all') qs.set('level', params.level);
    if (params?.q?.trim()) qs.set('q', params.q.trim());
    if (params?.limit) qs.set('limit', String(params.limit));
    const qstr = qs.toString();
    return req<{ ok: boolean; logs: ActivityLogEntry[]; retentionDays: number; totalCount: number }>(
      `/api/logs${qstr ? `?${qstr}` : ''}`,
    );
  },
  clearLogs: () => req<{ ok: boolean; deleted: number }>('/api/logs', { method: 'DELETE' }),
};
