import { type FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import {
  Bell,
  Check,
  Cloud,
  ExternalLink,
  Eye,
  EyeOff,
  History,
  KeyRound,
  Loader2,
  Lock,
  LogOut,
  Pencil,
  Plus,
  RefreshCw,
  Save,
  Search,
  Send,
  Server,
  Shield,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import type {
  ActivityLogEntry,
  AppSettings,
  BunkrAlbum,
  ComposerSavedState,
  EncoderConfig,
  JobVisibility,
  OwnerWorkspaceSettings,
  PresetDefinition,
  SeedboxCleanupPolicy,
  SeedboxHealth,
  TelegramBotStatus,
  TelegramRecipientOption,
  ToastLevel,
  UserRole,
} from '@shared/types.ts';
import { BUILTIN_PRESETS } from '@shared/presets.ts';
import { api, type BunkrHealth, type GofileTokensResponse, type RepoInfo } from '../lib/api.ts';
import { fmtBytes, fmtRelativeTime } from '../lib/format.ts';

const SHARED_PRESET_ENCODING_KEYS: ReadonlyArray<keyof EncoderConfig> = [
  'videoCodec',
  'bitDepth',
  'rateControl',
  'crf',
  'bitrateKbps',
  'twoPass',
  'targetSizeMb',
  'encoderPreset',
  'aqDarkBias',
  'av1FilmGrain',
  'encoderProfile',
  'encoderLevel',
  'container',
  'faststart',
  'extraVideoArgs',
  'maxResolution',
  'maxFps',
  'fpsMode',
  'denoise',
  'deinterlace',
  'trimStart',
  'trimEnd',
  'audioCodec',
  'audioBitrateKbps',
  'audioCopyIfSmaller',
  'audioSampleRate',
  'audioNormalize',
  'keepSubtitles',
  'embedYtdlpSubs',
  'keepChapters',
  'keepMetadata',
  'sponsorBlock',
];

interface SettingsViewProps {
  role?: UserRole;
  settings: AppSettings;
  onSave: (next: AppSettings) => Promise<void>;
  ownerSettings?: OwnerWorkspaceSettings;
  onSaveOwnerSettings?: (next: OwnerWorkspaceSettings) => Promise<void>;
  sharedComposerState?: ComposerSavedState;
  onSaveSharedComposerState?: (next: Partial<ComposerSavedState>) => Promise<void>;
  onLogoutShared?: () => Promise<void>;
  customPresets: PresetDefinition[];
  albums: BunkrAlbum[];
  bunkrHealth: BunkrHealth | null;
  repoInfo: RepoInfo | null;
  seedboxHealth: SeedboxHealth | null;
  onSeedboxHealthChange?: (h: SeedboxHealth) => void;
  onTelegramRecipientsChange?: (recipients: TelegramRecipientOption[], configured?: boolean) => void;
  onLogout: () => Promise<void>;
  onLogoutAll: (includeCurrent: boolean) => Promise<void>;
  onRunsPurged?: () => void;
  notify: (msg: string, type?: ToastLevel) => void;
}

export function SettingsView({
  role = 'shared',
  settings,
  onSave,
  ownerSettings,
  onSaveOwnerSettings,
  sharedComposerState,
  onSaveSharedComposerState,
  onLogoutShared,
  customPresets,
  albums,
  bunkrHealth: initialBunkr,
  repoInfo: initialRepo,
  seedboxHealth: initialSeedbox,
  onSeedboxHealthChange,
  onTelegramRecipientsChange,
  onLogout,
  onLogoutAll,
  onRunsPurged,
  notify,
}: SettingsViewProps) {
  const isOwner = role === 'owner';
  const [draft, setDraft] = useState<AppSettings>(settings);
  const [saving, setSaving] = useState(false);
  const [ownerDraft, setOwnerDraft] = useState<OwnerWorkspaceSettings>(
    ownerSettings || {
      defaultPresetId: 'asmr-av1-essential',
      defaultAlbumId: '',
      defaultAlbumName: '',
      defaultDispatchVisibility: 'private',
    },
  );
  const [savingOwner, setSavingOwner] = useState(false);
  const [sharedAlbumMode, setSharedAlbumMode] = useState<'none' | 'existing' | 'auto_per_batch'>(
    sharedComposerState?.albumMode === 'existing' || sharedComposerState?.albumMode === 'auto_per_batch'
      ? sharedComposerState.albumMode
      : 'none',
  );
  const [sharedAlbumId, setSharedAlbumId] = useState<string>(sharedComposerState?.albumId || '');
  const [sharedPresetId, setSharedPresetId] = useState<string>(sharedComposerState?.presetId || 'asmr-av1-essential');
  const [savingSharedComposer, setSavingSharedComposer] = useState(false);
  const [revokingShared, setRevokingShared] = useState(false);

  const [curPw, setCurPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [confirmPw, setConfirmPw] = useState('');
  const [showCurPw, setShowCurPw] = useState(false);
  const [showNewPw, setShowNewPw] = useState(false);
  const [savingPw, setSavingPw] = useState(false);
  const [pwError, setPwError] = useState<string | null>(null);
  const [pwFieldError, setPwFieldError] = useState<'cur' | 'new' | 'confirm' | null>(null);
  const curPwRef = useRef<HTMLInputElement | null>(null);
  const newPwRef = useRef<HTMLInputElement | null>(null);
  const confirmPwRef = useRef<HTMLInputElement | null>(null);
  const [bunkr, setBunkr] = useState<BunkrHealth | null>(initialBunkr);
  const [repo, setRepo] = useState<RepoInfo | null>(initialRepo);
  const [seedbox, setSeedbox] = useState<SeedboxHealth | null>(initialSeedbox);
  const [runs, setRuns] = useState<Array<{ id: number; name: string; status: string; conclusion: string | null; html_url: string; created_at: string }>>([]);
  const [checkingHealth, setCheckingHealth] = useState(false);
  const [purgingRuns, setPurgingRuns] = useState(false);
  const [updatingSbPrivacy, setUpdatingSbPrivacy] = useState(false);
  const [tgStatus, setTgStatus] = useState<TelegramBotStatus | null>(null);
  const [tgBusy, setTgBusy] = useState<string | null>(null);
  const [showTgToken, setShowTgToken] = useState(false);
  const [newTgUserId, setNewTgUserId] = useState('');
  const [newTgUserLabel, setNewTgUserLabel] = useState('');
  const [editingTgUserId, setEditingTgUserId] = useState<string | null>(null);
  const [editingTgLabel, setEditingTgLabel] = useState('');
  const [gofileInfo, setGofileInfo] = useState<GofileTokensResponse | null>(null);
  const [gfBusy, setGfBusy] = useState<string | null>(null);
  const [newGfLabel, setNewGfLabel] = useState('');
  const [newGfToken, setNewGfToken] = useState('');
  const [showGfToken, setShowGfToken] = useState(false);
  const [gfError, setGfError] = useState<string | null>(null);
  const gfTokenInputRef = useRef<HTMLInputElement | null>(null);
  const [logs, setLogs] = useState<ActivityLogEntry[]>([]);
  const [logsTotal, setLogsTotal] = useState(0);
  const [logsRetentionDays, setLogsRetentionDays] = useState(14);
  const [logsLoading, setLogsLoading] = useState(false);
  const [clearingLogs, setClearingLogs] = useState(false);
  const [logCategory, setLogCategory] = useState<string>('all');
  const [logIssuesOnly, setLogIssuesOnly] = useState(false);
  const [logQuery, setLogQuery] = useState('');

  useEffect(() => {
    setDraft(settings);
  }, [settings]);

  useEffect(() => {
    if (ownerSettings) setOwnerDraft(ownerSettings);
  }, [ownerSettings]);

  useEffect(() => {
    if (!sharedComposerState) return;
    setSharedAlbumMode(
      sharedComposerState.albumMode === 'existing' || sharedComposerState.albumMode === 'auto_per_batch'
        ? sharedComposerState.albumMode
        : 'none',
    );
    setSharedAlbumId(sharedComposerState.albumId || '');
    setSharedPresetId(sharedComposerState.presetId || 'asmr-av1-essential');
  }, [sharedComposerState]);

  const loadHealth = useCallback(async () => {
    setCheckingHealth(true);
    try {
      const [res, tgRes, gfRes] = await Promise.all([
        api.systemHealth(),
        isOwner ? api.telegramStatus().catch(() => null) : Promise.resolve(null),
        api.listGofileTokens().catch(() => null),
      ]);
      if (gfRes?.ok) {
        setGofileInfo(gfRes);
      }
      setBunkr(res.bunkrHealth);
      setRepo(res.repoInfo);
      if (res.seedboxHealth) {
        setSeedbox(res.seedboxHealth);
        onSeedboxHealthChange?.(res.seedboxHealth);
      }
      setRuns(res.recentRuns);
      if (tgRes?.ok) {
        setTgStatus(tgRes.status);
        const st = tgRes.status;
        const recs: TelegramRecipientOption[] = [];
        if (st.ownerId && /^\d{5,16}$/.test(st.ownerId)) {
          recs.push({
            id: st.ownerId,
            label: st.ownerLabel || undefined,
            username: st.ownerUsername || undefined,
            firstName: st.ownerFirstName || undefined,
            isOwner: true,
          });
        }
        for (const u of st.allowedUsers || []) {
          if (st.ownerId && u.id === st.ownerId) continue;
          recs.push({ id: u.id, label: u.label, username: u.username, firstName: u.firstName, isOwner: false });
        }
        onTelegramRecipientsChange?.(recs, Boolean(st.configured));
      }
    } catch {
      // ignore
    } finally {
      setCheckingHealth(false);
    }
  }, [isOwner, onSeedboxHealthChange, onTelegramRecipientsChange]);

  const loadLogs = useCallback(async () => {
    setLogsLoading(true);
    try {
      const res = await api.listLogs({
        category: logCategory,
        level: logIssuesOnly ? 'issues' : 'all',
        q: logQuery,
        limit: 120,
      });
      setLogs(res.logs);
      setLogsTotal(res.totalCount);
      setLogsRetentionDays(res.retentionDays || 14);
    } catch {
      // ignore
    } finally {
      setLogsLoading(false);
    }
  }, [logCategory, logIssuesOnly, logQuery]);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadLogs();
    }, logQuery ? 250 : 0);
    return () => clearTimeout(t);
  }, [loadLogs, logQuery]);

  async function handleClearLogs() {
    setClearingLogs(true);
    try {
      const res = await api.clearLogs();
      setLogs([]);
      setLogsTotal(0);
      notify(res.deleted > 0 ? `Cleared ${res.deleted} log entries` : 'Activity log is already empty', 'info');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to clear activity log', 'err');
    } finally {
      setClearingLogs(false);
    }
  }

  useEffect(() => {
    void loadHealth();
  }, [loadHealth]);

  async function handleDisableSeedboxDhtPex() {
    setUpdatingSbPrivacy(true);
    try {
      const res = await api.seedboxSetPrivacy({ dht: false, pex: false, lsd: false });
      if (res.health) {
        setSeedbox(res.health);
        onSeedboxHealthChange?.(res.health);
      }
      notify('Disabled DHT, PeX, and LSD on Seedbox — private & registered trackers are now isolated', 'ok');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to update Seedbox privacy settings', 'err');
    } finally {
      setUpdatingSbPrivacy(false);
    }
  }

  async function handleSave() {
    setSaving(true);
    try {
      await onSave(draft);
      notify('Settings saved to Cloudflare D1', 'ok');
      void loadHealth();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to save settings', 'err');
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveOwner() {
    if (!onSaveOwnerSettings) return;
    setSavingOwner(true);
    try {
      await onSaveOwnerSettings(ownerDraft);
      notify('Owner personal defaults saved', 'ok');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to save Owner defaults', 'err');
    } finally {
      setSavingOwner(false);
    }
  }

  async function handleSaveSharedComposer() {
    if (!onSaveSharedComposerState) return;
    setSavingSharedComposer(true);
    try {
      const matchedPreset = allPresets.find((p) => p.id === sharedPresetId);
      let nextCfg: EncoderConfig | undefined;
      if (matchedPreset && sharedComposerState?.config) {
        const merged: EncoderConfig = { ...sharedComposerState.config };
        for (const k of SHARED_PRESET_ENCODING_KEYS) {
          (merged as unknown as Record<string, unknown>)[k] = matchedPreset.config[k];
        }
        nextCfg = merged;
      }
      await onSaveSharedComposerState({
        albumMode: sharedAlbumMode,
        albumId: sharedAlbumMode === 'existing' ? sharedAlbumId : '',
        presetId: sharedPresetId,
        ...(nextCfg ? { config: nextCfg } : {}),
      });
      notify("Updated Shared account's active Composer settings", 'ok');
    } catch (err) {
      notify(err instanceof Error ? err.message : "Failed to update Shared account's Composer", 'err');
    } finally {
      setSavingSharedComposer(false);
    }
  }

  async function handleChangeOwnerPassword(e: FormEvent) {
    e.preventDefault();
    if (!curPw) {
      setPwError('Enter your current Owner password.');
      setPwFieldError('cur');
      curPwRef.current?.focus();
      return;
    }
    if (newPw.length < 6) {
      setPwError('New Owner password must be at least 6 characters.');
      setPwFieldError('new');
      newPwRef.current?.focus();
      return;
    }
    if (newPw !== confirmPw) {
      setPwError('New passwords do not match.');
      setPwFieldError('confirm');
      confirmPwRef.current?.focus();
      return;
    }
    setPwError(null);
    setPwFieldError(null);
    setSavingPw(true);
    try {
      await api.updateOwnerPassword(curPw, newPw);
      setCurPw('');
      setNewPw('');
      setConfirmPw('');
      setShowCurPw(false);
      setShowNewPw(false);
      notify('Owner password updated (other Owner devices signed out)', 'ok');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to update Owner password';
      setPwError(msg);
      setPwFieldError('cur');
      curPwRef.current?.focus();
      notify(msg, 'err');
    } finally {
      setSavingPw(false);
    }
  }

  async function requestBrowserNotifs(enabled: boolean) {
    if (enabled && 'Notification' in window && Notification.permission === 'default') {
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') {
        notify('Browser notification permission was denied', 'info');
        setDraft((d) => ({ ...d, browserNotifications: false }));
        return;
      }
    }
    setDraft((d) => ({ ...d, browserNotifications: enabled }));
  }

  async function handleTgSetup() {
    setTgBusy('setup');
    try {
      const res = await api.telegramSetup();
      setTgStatus(res.status);
      notify('Telegram Bot webhook & commands registered!', 'ok');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to connect Telegram Bot', 'err');
    } finally {
      setTgBusy(null);
    }
  }

  async function handleTgDisconnect() {
    setTgBusy('disc');
    try {
      const res = await api.telegramDisconnect();
      setTgStatus(res.status);
      notify('Telegram Bot webhook disconnected (notifications still work)', 'info');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to disconnect webhook', 'err');
    } finally {
      setTgBusy(null);
    }
  }

  async function handleTgTest() {
    setTgBusy('test');
    try {
      await api.telegramTest();
      notify('Sent test message to your Telegram DM!', 'ok');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to send test message', 'err');
    } finally {
      setTgBusy(null);
    }
  }

  async function handleAddTgUser() {
    const cleanId = newTgUserId.trim();
    if (!/^\d{5,16}$/.test(cleanId)) {
      notify('Enter a valid numeric Telegram User ID (5–16 digits)', 'err');
      return;
    }
    setTgBusy('add-user');
    try {
      const res = await api.telegramAddUser(cleanId, newTgUserLabel.trim() || undefined);
      setTgStatus((prev) => (prev ? { ...prev, allowedUsers: res.users } : prev));
      if (res.recipients) onTelegramRecipientsChange?.(res.recipients);
      setNewTgUserId('');
      setNewTgUserLabel('');
      notify(`Allowed Telegram user ${cleanId}`, 'ok');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to add user ID', 'err');
    } finally {
      setTgBusy(null);
    }
  }

  async function handleRenameTgUser(id: string) {
    setTgBusy(`ren-${id}`);
    try {
      const clean = editingTgLabel.trim();
      const res = await api.telegramRenameUser(id, clean);
      setTgStatus((prev) =>
        prev
          ? {
              ...prev,
              allowedUsers: res.users,
              ...(res.isOwner ? { ownerLabel: res.ownerLabel } : {}),
            }
          : prev,
      );
      if (res.recipients) onTelegramRecipientsChange?.(res.recipients);
      setEditingTgUserId(null);
      setEditingTgLabel('');
      notify(clean ? `Renamed Telegram account to "${clean}"` : 'Cleared custom label', 'ok');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to rename account', 'err');
    } finally {
      setTgBusy(null);
    }
  }

  async function handleRemoveTgUser(id: string) {
    setTgBusy(`rm-${id}`);
    try {
      const res = await api.telegramRemoveUser(id);
      setTgStatus((prev) => (prev ? { ...prev, allowedUsers: res.users } : prev));
      if (res.recipients) onTelegramRecipientsChange?.(res.recipients);
      if (editingTgUserId === id) {
        setEditingTgUserId(null);
        setEditingTgLabel('');
      }
      notify(`Revoked Telegram access for ${id}`, 'info');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to remove user', 'err');
    } finally {
      setTgBusy(null);
    }
  }

  async function handleAddGofileToken(e: FormEvent) {
    e.preventDefault();
    const rawTok = newGfToken.trim();
    if (rawTok.length < 12 || /\s/.test(rawTok)) {
      setGfError('Enter a valid Gofile API token (from gofile.io → My Profile → API).');
      gfTokenInputRef.current?.focus();
      return;
    }
    setGfError(null);
    setGfBusy('add');
    try {
      const res = await api.addGofileToken({
        label: newGfLabel.trim() || undefined,
        token: rawTok,
      });
      setGofileInfo((prev) =>
        prev
          ? { ...prev, tokens: [...prev.tokens, res.token] }
          : { ok: true, envConfigured: true, envPreview: null, tokens: [res.token] },
      );
      setNewGfLabel('');
      setNewGfToken('');
      setShowGfToken(false);
      notify(`Verified & added Gofile token "${res.token.label}"`, 'ok');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to verify Gofile token';
      setGfError(msg);
      gfTokenInputRef.current?.focus();
      notify(msg, 'err');
    } finally {
      setGfBusy(null);
    }
  }

  async function handleDeleteGofileToken(id: string, label: string) {
    setGfBusy(`del-${id}`);
    try {
      await api.deleteGofileToken(id);
      setGofileInfo((prev) => (prev ? { ...prev, tokens: prev.tokens.filter((t) => t.id !== id) } : prev));
      notify(`Removed Gofile token "${label}"`, 'info');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to remove Gofile token', 'err');
    } finally {
      setGfBusy(null);
    }
  }

  async function handleToggleTgPasswordLogin(enabled: boolean) {
    setTgBusy('pw-cfg');
    try {
      const res = await api.telegramSetAuthConfig(enabled);
      setTgStatus((prev) => (prev ? { ...prev, allowPasswordLogin: res.allowPasswordLogin } : prev));
      notify(
        res.allowPasswordLogin
          ? 'Bot password unlock enabled (new accounts can unlock with your Squash password)'
          : 'Bot password unlock disabled (only listed User IDs can use the bot)',
        'info',
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to update bot auth setting', 'err');
    } finally {
      setTgBusy(null);
    }
  }

  async function handlePurgeRuns() {
    if (!window.confirm('Delete all finished GitHub Actions runs and logs now? Your job history and Bunkr links in Squash are kept.')) {
      return;
    }
    setPurgingRuns(true);
    try {
      const res = await api.purgeActionsRuns(0);
      if (res.deleted === 0) {
        notify('No finished GitHub Actions runs to delete', 'info');
      } else {
        const extra = [
          res.remaining > 0 ? `${res.remaining} more remaining — click again` : '',
          res.failed > 0 ? `${res.failed} failed` : '',
        ].filter(Boolean).join(', ');
        notify(
          `Deleted ${res.deleted} finished GitHub Actions run${res.deleted === 1 ? '' : 's'}${extra ? ` (${extra})` : ''}`,
          res.failed > 0 ? 'info' : 'ok',
        );
      }
      await loadHealth();
      onRunsPurged?.();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to clean workflow runs', 'err');
    } finally {
      setPurgingRuns(false);
    }
  }

  const allPresets = [...BUILTIN_PRESETS, ...customPresets];
  const sharedAlbums = albums.filter((a) => !a.isPrivate);

  return (
    <div className="stack-lg">
      {/* Owner Personal Workspace & Shared Composer Override (Owner only) */}
      {isOwner ? (
        <section className="panel">
          <div className="panel-head">
            <h2 className="panel-title">
              <Lock size={14} style={{ color: 'var(--purple)' }} />
              Owner Personal Workspace
              <span className="badge purple">private</span>
            </h2>
            <button
              type="button"
              className="btn btn-sm btn-primary"
              disabled={savingOwner}
              onClick={() => void handleSaveOwner()}
            >
              {savingOwner ? <Loader2 size={13} className="spin" /> : <Save size={13} />}
              Save Owner Defaults
            </button>
          </div>
          <div className="panel-body stack-md">
            <div style={{ fontSize: 12, color: 'var(--text-3)' }}>
              Your Composer settings (Bunkr album, preset, and delivery) are stored separately from the Shared account, so changing albums as Owner never changes them for your friend.
            </div>

            <div className="form-grid-3">
              <div className="field">
                <label htmlFor="own-preset" className="field-label">My Default Preset</label>
                <select
                  id="own-preset"
                  className="select"
                  value={ownerDraft.defaultPresetId}
                  onChange={(e) => setOwnerDraft({ ...ownerDraft, defaultPresetId: e.target.value })}
                >
                  {allPresets.map((p) => (
                    <option key={p.id} value={p.id}>{p.name}</option>
                  ))}
                </select>
              </div>

              <div className="field">
                <label htmlFor="own-album" className="field-label">My Default Bunkr Album</label>
                <select
                  id="own-album"
                  className="select"
                  value={ownerDraft.defaultAlbumId}
                  onChange={(e) => {
                    const found = albums.find((a) => String(a.id) === e.target.value);
                    setOwnerDraft({ ...ownerDraft, defaultAlbumId: e.target.value, defaultAlbumName: found?.name || '' });
                  }}
                >
                  <option value="">None (root dashboard)</option>
                  {albums.map((a) => (
                    <option key={a.id} value={String(a.id)}>
                      {a.isPrivate ? '🔒 ' : ''}{a.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="field">
                <label htmlFor="own-vis" className="field-label">Default New Job Visibility</label>
                <select
                  id="own-vis"
                  className="select"
                  value={ownerDraft.defaultDispatchVisibility}
                  onChange={(e) =>
                    setOwnerDraft({
                      ...ownerDraft,
                      defaultDispatchVisibility: e.target.value === 'shared' ? 'shared' : ('private' as JobVisibility),
                    })
                  }
                >
                  <option value="private">🔒 Private (Owner only)</option>
                  <option value="shared">👥 Shared (visible to both)</option>
                </select>
              </div>
            </div>

            <div style={{ paddingTop: 12, borderTop: '1px solid var(--border)' }} className="stack-sm">
              <div className="row-between" style={{ flexWrap: 'wrap', gap: 8 }}>
                <div className="row-wrap" style={{ gap: 6 }}>
                  <Users size={13} style={{ color: 'var(--amber)' }} />
                  <span style={{ fontWeight: 600, fontSize: 12.5 }}>Shared Account Active Composer</span>
                  <span className="badge amber">friend&apos;s live controls</span>
                </div>
                <button
                  type="button"
                  className="btn btn-xs btn-primary"
                  disabled={savingSharedComposer}
                  onClick={() => void handleSaveSharedComposer()}
                >
                  {savingSharedComposer ? <Loader2 size={11} className="spin" /> : <Save size={11} />}
                  Update Shared Composer
                </button>
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--text-3)' }}>
                Change your friend&apos;s active Bunkr destination or preset without signing out or switching modes.
              </div>
              <div className="form-grid-3">
                <div className="field">
                  <label htmlFor="sh-preset" className="field-label">Shared Active Preset</label>
                  <select
                    id="sh-preset"
                    className="select"
                    value={sharedPresetId}
                    onChange={(e) => setSharedPresetId(e.target.value)}
                  >
                    {allPresets.map((p) => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                  </select>
                </div>

                <div className="field">
                  <label htmlFor="sh-alb-mode" className="field-label">Shared Album Mode</label>
                  <select
                    id="sh-alb-mode"
                    className="select"
                    value={sharedAlbumMode}
                    onChange={(e) => setSharedAlbumMode(e.target.value as 'none' | 'existing' | 'auto_per_batch')}
                  >
                    <option value="none">No Album</option>
                    <option value="existing">Existing Album</option>
                    <option value="auto_per_batch">Auto Batch Album</option>
                  </select>
                </div>

                <div className="field">
                  <label htmlFor="sh-album" className="field-label">Shared Active Bunkr Album</label>
                  <select
                    id="sh-album"
                    className="select"
                    disabled={sharedAlbumMode !== 'existing'}
                    value={sharedAlbumId}
                    onChange={(e) => setSharedAlbumId(e.target.value)}
                  >
                    <option value="">None (root dashboard)</option>
                    {sharedAlbums.map((a) => (
                      <option key={a.id} value={String(a.id)}>{a.name}</option>
                    ))}
                  </select>
                </div>
              </div>
            </div>
          </div>
        </section>
      ) : null}

      {/* Cloud-synced defaults */}
      <section className="panel">
        <div className="panel-head">
          <h2 className="panel-title">
            <Cloud size={14} />
            {isOwner ? 'Shared / Global Workspace Defaults' : 'Cloud-Synced Workspace Defaults'}
          </h2>
          <button type="button" className="btn btn-sm btn-primary" disabled={saving} onClick={() => void handleSave()}>
            {saving ? <Loader2 size={13} className="spin" /> : <Save size={13} />}
            Save Settings
          </button>
        </div>
        <div className="panel-body stack-md">
          <div style={{ fontSize: 12, color: 'var(--text-3)' }}>
            {isOwner
              ? 'Global defaults shared across both accounts (including Seedbox rules, chunk size, and fallback behavior). Stored in Cloudflare D1.'
              : 'All workspace preferences, composer encoder settings, and custom presets are stored in your private Cloudflare D1 database and automatically restored on any device when you sign in.'}
          </div>

          <div className="form-grid-4">
            <div className="field">
              <label htmlFor="set-preset" className="field-label">Default Preset</label>
              <select
                id="set-preset"
                className="select"
                value={draft.defaultPresetId}
                onChange={(e) => setDraft({ ...draft, defaultPresetId: e.target.value })}
              >
                {allPresets.map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
            </div>

            <div className="field">
              <label htmlFor="set-album" className="field-label">Default Bunkr Album</label>
              <select
                id="set-album"
                className="select"
                value={draft.defaultAlbumId}
                onChange={(e) => {
                  const found = albums.find((a) => String(a.id) === e.target.value);
                  setDraft({ ...draft, defaultAlbumId: e.target.value, defaultAlbumName: found?.name || '' });
                }}
              >
                <option value="">None (root dashboard)</option>
                {(isOwner ? sharedAlbums : albums).map((a) => (
                  <option key={a.id} value={String(a.id)}>{a.name}</option>
                ))}
                {isOwner &&
                draft.defaultAlbumId &&
                !sharedAlbums.some((a) => String(a.id) === String(draft.defaultAlbumId)) ? (
                  <option value={draft.defaultAlbumId}>
                    🔒 {draft.defaultAlbumName || `Album #${draft.defaultAlbumId}`} (private)
                  </option>
                ) : null}
              </select>
            </div>

            <div className="field">
              <label htmlFor="set-chunk" className="field-label">
                Bunkr Upload Chunk
                <span className="field-hint">Max {bunkr?.maxChunkMb || 95} MB</span>
              </label>
              <select
                id="set-chunk"
                className="select mono"
                value={draft.bunkrChunkMb}
                onChange={(e) => setDraft({ ...draft, bunkrChunkMb: Number(e.target.value) })}
              >
                <option value={25}>25 MB (default safe)</option>
                <option value={50}>50 MB (recommended)</option>
                <option value={75}>75 MB (fast fewer reqs)</option>
                <option value={85}>85 MB (max speed)</option>
              </select>
            </div>

            <div className="field">
              <label htmlFor="set-budget" className="field-label">
                Monthly Quota (min)
                <span className="field-hint">Free private = 2,000</span>
              </label>
              <input
                id="set-budget"
                type="number"
                className="input mono"
                min={100}
                max={100000}
                step={100}
                value={draft.monthlyMinuteBudget}
                onChange={(e) => setDraft({ ...draft, monthlyMinuteBudget: Number(e.target.value) || 2000 })}
              />
            </div>
          </div>

          <div className="form-grid-2">
            <label className="check-row">
              <input
                type="checkbox"
                checked={draft.autoFitTimeout}
                onChange={(e) => setDraft({ ...draft, autoFitTimeout: e.target.checked })}
              />
              <span>
                Auto-fit 6-hour GitHub job limit
                <span className="check-sub">8s mid-video probe steps preset faster when an encode would exceed 5h</span>
              </span>
            </label>
            <label className="check-row">
              <input
                type="checkbox"
                checked={draft.neverInflate}
                onChange={(e) => setDraft({ ...draft, neverInflate: e.target.checked })}
              />
              <span>
                Never-inflate guard
                <span className="check-sub">Keep untouched original if compressed file saves less than 4%</span>
              </span>
            </label>
            <label className="check-row">
              <input
                type="checkbox"
                checked={draft.fallbackToRelease}
                onChange={(e) => setDraft({ ...draft, fallbackToRelease: e.target.checked })}
              />
              <span>
                Fallback to temporary private GitHub Release
                <span className="check-sub">Protects multi-hour encodes if Bunkr has an outage or rate-limit</span>
              </span>
            </label>
            <label className="check-row">
              <input
                type="checkbox"
                checked={draft.autoPurgeLogs}
                onChange={(e) => setDraft({ ...draft, autoPurgeLogs: e.target.checked })}
              />
              <span>
                Auto-delete finished GitHub Actions runs after 48 hours
                <span className="check-sub">Removes completed, failed, and cancelled workflow runs &amp; logs after 48h; job history &amp; links stay in Squash</span>
              </span>
            </label>
          </div>

          {seedbox?.configured ? (
            <div style={{ marginTop: 6, paddingTop: 12, borderTop: '1px solid var(--border)' }} className="stack-md">
              <label className="check-row">
                <input
                  type="checkbox"
                  checked={draft.seedboxEnabled}
                  onChange={(e) => setDraft({ ...draft, seedboxEnabled: e.target.checked })}
                />
                <span>
                  Enable {seedbox.label || 'Seedbox'} torrent integration
                  <span className="check-sub">Auto-routes torrents through your Seedbox when free space fits and accelerates magnet inspection (turn off to hide all Seedbox features)</span>
                </span>
              </label>
              <div className="form-grid-4">
                <div className="field">
                  <label htmlFor="set-sb-pub" className="field-label">Public Torrent After Upload</label>
                  <select
                    id="set-sb-pub"
                    className="select"
                    value={draft.seedboxDefaultPublicCleanup}
                    onChange={(e) => setDraft({ ...draft, seedboxDefaultPublicCleanup: e.target.value as SeedboxCleanupPolicy })}
                  >
                    <option value="delete_after">Delete from Seedbox</option>
                    <option value="keep_seeding">Keep on Seedbox (auto-stopped)</option>
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="set-sb-priv" className="field-label">Private Torrent After Upload</label>
                  <select
                    id="set-sb-priv"
                    className="select"
                    value={draft.seedboxDefaultPrivateCleanup}
                    onChange={(e) => setDraft({ ...draft, seedboxDefaultPrivateCleanup: e.target.value as SeedboxCleanupPolicy })}
                  >
                    <option value="keep_seeding">Keep Seeding</option>
                    <option value="delete_after">Delete from Seedbox</option>
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="set-sb-ratio" className="field-label">
                    Private Max Ratio
                    <span className="field-hint">0 = qBt default</span>
                  </label>
                  <input
                    id="set-sb-ratio"
                    type="number"
                    className="input mono"
                    min={0}
                    max={50}
                    step={0.5}
                    value={draft.seedboxPrivateMaxRatio}
                    onChange={(e) => setDraft({ ...draft, seedboxPrivateMaxRatio: Math.max(0, Number(e.target.value) || 0) })}
                  />
                </div>
                <div className="field">
                  <label htmlFor="set-sb-quota" className="field-label">
                    Monthly Quota (GiB)
                    <span className="field-hint">Resets day {draft.seedboxCycleResetDay}</span>
                  </label>
                  <input
                    id="set-sb-quota"
                    type="number"
                    className="input mono"
                    min={50}
                    max={100000}
                    step={50}
                    value={draft.seedboxQuotaGb}
                    onChange={(e) => setDraft({ ...draft, seedboxQuotaGb: Number(e.target.value) || 500 })}
                  />
                </div>
              </div>
              <div className="form-grid-2">
                <div className="field">
                  <label htmlFor="set-sb-pub-ul" className="field-label">
                    Public Torrent Upload Cap (During Download)
                    <span className="field-hint">Stops at 0× after 100%</span>
                  </label>
                  <select
                    id="set-sb-pub-ul"
                    className="select"
                    value={String(draft.seedboxPublicUploadLimitKbps ?? -1)}
                    onChange={(e) => setDraft({ ...draft, seedboxPublicUploadLimitKbps: Number(e.target.value) })}
                  >
                    <option value="-1">Auto (50 KB/s · smart boost on rare swarms)</option>
                    <option value="15">Strict (15 KB/s fixed)</option>
                    <option value="50">Low (50 KB/s fixed)</option>
                    <option value="150">Moderate (150 KB/s fixed)</option>
                    <option value="0">Normal (qBittorrent default)</option>
                  </select>
                </div>
                <div className="field" style={{ justifyContent: 'center' }}>
                  <label className="check-row" style={{ marginTop: 14 }}>
                    <input
                      type="checkbox"
                      checked={draft.seedboxPublicSequential !== false}
                      onChange={(e) => setDraft({ ...draft, seedboxPublicSequential: e.target.checked })}
                    />
                    <span>
                      Sequential download on multi-file public packs
                      <span className="check-sub">Finishes Video #1 first so encoding starts right away (kept off on Private &amp; Registered trackers for best ratio)</span>
                    </span>
                  </label>
                </div>
              </div>
            </div>
          ) : null}
        </div>
      </section>

      {/* Notifications */}
      <section className="panel">
        <div className="panel-head">
          <h2 className="panel-title">
            <Bell size={14} />
            Notifications (Optional)
          </h2>
          <button type="button" className="btn btn-sm btn-primary" disabled={saving} onClick={() => void handleSave()}>
            <Save size={13} /> Save
          </button>
        </div>
        <div className="panel-body stack-md">
          <label className="check-row">
            <input
              type="checkbox"
              checked={draft.browserNotifications}
              onChange={(e) => void requestBrowserNotifs(e.target.checked)}
            />
            <span>
              Browser desktop notifications
              <span className="check-sub">Alert when an active job completes or fails while tab is open</span>
            </span>
          </label>

          {isOwner ? (
            <>
              <div className="field">
                <label htmlFor="set-discord" className="field-label">Discord Webhook URL</label>
                <input
                  id="set-discord"
                  type="url"
                  className="input mono"
                  placeholder="https://discord.com/api/webhooks/..."
                  value={draft.discordWebhookUrl}
                  onChange={(e) => setDraft({ ...draft, discordWebhookUrl: e.target.value })}
                />
              </div>

          <div className="form-grid-2">
            <div className="field">
              <div className="row-between">
                <label htmlFor="set-tg-tok" className="field-label">Telegram Bot Token</label>
                <button
                  type="button"
                  className="btn btn-xs btn-ghost"
                  style={{ padding: '0 6px', height: 20, fontSize: 10.5 }}
                  onClick={() => setShowTgToken((v) => !v)}
                >
                  {showTgToken ? 'Hide' : 'Show'}
                </button>
              </div>
              <input
                id="set-tg-tok"
                type={showTgToken ? 'text' : 'password'}
                autoComplete="off"
                className="input mono"
                placeholder="123456:ABC-DEF..."
                value={draft.telegramBotToken}
                onChange={(e) => setDraft({ ...draft, telegramBotToken: e.target.value })}
              />
            </div>
            <div className="field">
              <label htmlFor="set-tg-chat" className="field-label">Telegram Owner / Chat ID</label>
              <input
                id="set-tg-chat"
                type="text"
                className="input mono"
                placeholder="e.g. 987654321"
                value={draft.telegramChatId}
                onChange={(e) => setDraft({ ...draft, telegramChatId: e.target.value })}
              />
            </div>
          </div>

          {/* Interactive Telegram Bot Intake Controls */}
          <div className="pf-item" style={{ marginTop: 4 }}>
            <div className="row-between" style={{ flexWrap: 'wrap', gap: 8 }}>
              <div className="row-wrap" style={{ gap: 6 }}>
                <Send size={13} />
                <span style={{ fontWeight: 600 }}>
                  Interactive Telegram Bot{tgStatus?.botUsername ? ` (@${tgStatus.botUsername})` : ''}
                </span>
                <span className={`badge ${tgStatus?.webhookActive ? 'green' : tgStatus?.configured ? 'amber' : ''}`}>
                  {tgStatus?.webhookActive ? 'Webhook active' : tgStatus?.configured ? 'Webhook off' : 'Not configured'}
                </span>
                {tgStatus?.ownerIdLocked ? (
                  <span className="badge">
                    <Users size={10} /> {(tgStatus.allowedUsers?.length || 0) + 1} allowed
                  </span>
                ) : null}
                {tgStatus && tgStatus.inboxCount > 0 ? (
                  <span className="badge cyan">{tgStatus.inboxCount} queued in inbox</span>
                ) : null}
              </div>
              <div className="row-wrap" style={{ gap: 6 }}>
                <button
                  type="button"
                  className="btn btn-xs btn-primary"
                  disabled={tgBusy !== null || !draft.telegramBotToken.trim()}
                  onClick={() => void handleTgSetup()}
                >
                  {tgBusy === 'setup' ? <Loader2 size={11} className="spin" /> : <RefreshCw size={11} />}
                  {tgStatus?.webhookActive ? 'Re-sync Webhook' : 'Connect Bot'}
                </button>
                <button
                  type="button"
                  className="btn btn-xs"
                  disabled={tgBusy !== null || !draft.telegramBotToken.trim()}
                  onClick={() => void handleTgTest()}
                >
                  {tgBusy === 'test' ? <Loader2 size={11} className="spin" /> : <Send size={11} />}
                  Test DM
                </button>
                {tgStatus?.webhookActive ? (
                  <button
                    type="button"
                    className="btn btn-xs"
                    disabled={tgBusy !== null}
                    onClick={() => void handleTgDisconnect()}
                  >
                    Disconnect
                  </button>
                ) : null}
              </div>
            </div>
            <div className="mono" style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 6 }}>
              Forward videos (up to 2 GB free / 4 GB Premium via MTProto), .torrents, or links directly to your bot. Each account gets its own independent inbox &amp; bot settings (separate from this website).
            </div>
            {tgStatus?.lastError ? (
              <div className="mono" style={{ fontSize: 11, color: 'var(--rose)', marginTop: 4 }}>
                Last webhook error: {tgStatus.lastError}
              </div>
            ) : null}

            {/* Allowed Telegram Accounts & Password Unlock */}
            <div style={{ marginTop: 12, paddingTop: 10, borderTop: '1px solid var(--border)' }} className="stack-sm">
              <label className="check-row" style={{ margin: 0 }}>
                <input
                  type="checkbox"
                  disabled={tgBusy === 'pw-cfg'}
                  checked={tgStatus ? tgStatus.allowPasswordLogin : true}
                  onChange={(e) => void handleToggleTgPasswordLogin(e.target.checked)}
                />
                <span>
                  Allow password unlock in bot DM
                  <span className="check-sub">
                    Other Telegram accounts can send /start and enter your Squash password once for permanent access (5 wrong tries → 30 min lock; you get a DM alert with one-tap Revoke)
                  </span>
                </span>
              </label>

              <div className="row-between" style={{ marginTop: 4 }}>
                <span className="field-label" style={{ margin: 0 }}>Allowed Telegram Accounts</span>
                <span className="mono" style={{ fontSize: 10.5, color: 'var(--text-3)' }}>
                  Group chats always ignored
                </span>
              </div>

              <div className="stack-sm" style={{ gap: 5 }}>
                {(tgStatus?.ownerId || draft.telegramChatId.trim()) ? (() => {
                  const ownerId = tgStatus?.ownerId || draft.telegramChatId.trim();
                  const isEditingOwner = editingTgUserId === ownerId;
                  const ownerDisplay =
                    tgStatus?.ownerLabel ||
                    tgStatus?.ownerFirstName ||
                    (tgStatus?.ownerUsername ? `@${tgStatus.ownerUsername}` : '');
                  return (
                    <div className="out-file-row" style={{ padding: '5px 9px' }}>
                      {isEditingOwner ? (
                        <div className="row" style={{ gap: 5, flex: 1, minWidth: 0 }}>
                          <span className="mono" style={{ fontSize: 11.5, color: 'var(--text-3)', flexShrink: 0 }}>
                            {ownerId}
                          </span>
                          <input
                            type="text"
                            className="input"
                            style={{ height: 26, fontSize: 12, flex: 1, minWidth: 120 }}
                            placeholder={tgStatus?.ownerFirstName || 'Display name (e.g. Me / Main)'}
                            aria-label={`Rename owner account ${ownerId}`}
                            maxLength={60}
                            autoFocus
                            value={editingTgLabel}
                            onChange={(e) => setEditingTgLabel(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') void handleRenameTgUser(ownerId);
                              if (e.key === 'Escape') {
                                setEditingTgUserId(null);
                                setEditingTgLabel('');
                              }
                            }}
                          />
                          <button
                            type="button"
                            className="btn btn-xs btn-primary"
                            disabled={tgBusy !== null}
                            onClick={() => void handleRenameTgUser(ownerId)}
                            title="Save display name"
                          >
                            {tgBusy === `ren-${ownerId}` ? <Loader2 size={10} className="spin" /> : <Check size={10} />}
                            Save
                          </button>
                          <button
                            type="button"
                            className="btn btn-xs"
                            disabled={tgBusy !== null}
                            onClick={() => {
                              setEditingTgUserId(null);
                              setEditingTgLabel('');
                            }}
                            aria-label="Cancel rename"
                          >
                            <X size={10} />
                          </button>
                        </div>
                      ) : (
                        <>
                          <div className="row-wrap" style={{ gap: 6, minWidth: 0, flex: 1 }}>
                            <span className="mono" style={{ fontSize: 12, fontWeight: 600 }}>{ownerId}</span>
                            {ownerDisplay ? (
                              <span style={{ fontSize: 12, color: 'var(--text-1)', fontWeight: 500 }}>{ownerDisplay}</span>
                            ) : null}
                            {tgStatus?.ownerLabel &&
                            tgStatus?.ownerFirstName &&
                            tgStatus.ownerFirstName.toLowerCase() !== tgStatus.ownerLabel.toLowerCase() ? (
                              <span className="mono" style={{ fontSize: 11, color: 'var(--text-3)' }}>
                                ({tgStatus.ownerFirstName})
                              </span>
                            ) : null}
                            {tgStatus?.ownerUsername && !ownerDisplay.includes(`@${tgStatus.ownerUsername}`) ? (
                              <span className="mono" style={{ fontSize: 11, color: 'var(--text-3)' }}>
                                @{tgStatus.ownerUsername}
                              </span>
                            ) : null}
                            <span className="badge green">owner</span>
                            <span className="mono" style={{ fontSize: 10.5, color: 'var(--text-3)' }}>
                              permanent · admin commands
                            </span>
                          </div>
                          {tgStatus?.ownerId ? (
                            <button
                              type="button"
                              className="btn btn-xs"
                              disabled={tgBusy !== null}
                              onClick={() => {
                                setEditingTgUserId(ownerId);
                                setEditingTgLabel(tgStatus.ownerLabel || '');
                              }}
                              title="Set or change display name for owner account"
                            >
                              <Pencil size={10} /> Rename
                            </button>
                          ) : null}
                        </>
                      )}
                    </div>
                  );
                })() : null}

                {(tgStatus?.allowedUsers || []).map((u) => {
                  const isEditing = editingTgUserId === u.id;
                  const display = u.label || u.firstName || (u.username ? `@${u.username}` : 'Allowed user');
                  return (
                    <div key={u.id} className="out-file-row" style={{ padding: '5px 9px' }}>
                      {isEditing ? (
                        <div className="row" style={{ gap: 5, flex: 1, minWidth: 0 }}>
                          <span className="mono" style={{ fontSize: 11.5, color: 'var(--text-3)', flexShrink: 0 }}>
                            {u.id}
                          </span>
                          <input
                            type="text"
                            className="input"
                            style={{ height: 26, fontSize: 12, flex: 1, minWidth: 120 }}
                            placeholder={u.firstName || (u.username ? `@${u.username}` : 'Custom label')}
                            aria-label={`Rename Telegram account ${u.id}`}
                            maxLength={60}
                            autoFocus
                            value={editingTgLabel}
                            onChange={(e) => setEditingTgLabel(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') void handleRenameTgUser(u.id);
                              if (e.key === 'Escape') {
                                setEditingTgUserId(null);
                                setEditingTgLabel('');
                              }
                            }}
                          />
                          <button
                            type="button"
                            className="btn btn-xs btn-primary"
                            disabled={tgBusy !== null}
                            onClick={() => void handleRenameTgUser(u.id)}
                            title="Save label (leave blank to use Telegram name)"
                          >
                            {tgBusy === `ren-${u.id}` ? <Loader2 size={10} className="spin" /> : <Check size={10} />}
                            Save
                          </button>
                          <button
                            type="button"
                            className="btn btn-xs"
                            disabled={tgBusy !== null}
                            onClick={() => {
                              setEditingTgUserId(null);
                              setEditingTgLabel('');
                            }}
                            aria-label="Cancel rename"
                          >
                            <X size={10} />
                          </button>
                        </div>
                      ) : (
                        <>
                          <div className="row-wrap" style={{ gap: 6, minWidth: 0, flex: 1 }}>
                            <span className="mono" style={{ fontSize: 12, fontWeight: 600 }}>{u.id}</span>
                            <span style={{ fontSize: 12, color: 'var(--text-1)', fontWeight: 500 }}>{display}</span>
                            {u.label && u.firstName && u.firstName.toLowerCase() !== u.label.toLowerCase() ? (
                              <span className="mono" style={{ fontSize: 11, color: 'var(--text-3)' }}>
                                ({u.firstName})
                              </span>
                            ) : null}
                            {u.username && !display.includes(`@${u.username}`) ? (
                              <span className="mono" style={{ fontSize: 11, color: 'var(--text-3)' }}>@{u.username}</span>
                            ) : null}
                            <span className={`badge ${u.addedVia === 'password' ? 'cyan' : ''}`}>
                              {u.addedVia === 'password' ? 'via password' : 'added manually'}
                            </span>
                            <span className="mono" style={{ fontSize: 10.5, color: 'var(--text-3)' }}>
                              {fmtRelativeTime(u.addedAt)}
                            </span>
                          </div>
                          <div className="row" style={{ gap: 5, flexShrink: 0 }}>
                            <button
                              type="button"
                              className="btn btn-xs"
                              disabled={tgBusy !== null}
                              onClick={() => {
                                setEditingTgUserId(u.id);
                                setEditingTgLabel(u.label || '');
                              }}
                              title={`Rename label for ${u.id}`}
                            >
                              <Pencil size={10} /> Rename
                            </button>
                            <button
                              type="button"
                              className="btn btn-xs btn-danger"
                              disabled={tgBusy !== null}
                              onClick={() => void handleRemoveTgUser(u.id)}
                              title={`Revoke access for ${u.id}`}
                            >
                              {tgBusy === `rm-${u.id}` ? <Loader2 size={10} className="spin" /> : <Trash2 size={10} />}
                              Remove
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="row-wrap" style={{ gap: 6, marginTop: 4 }}>
                <input
                  type="text"
                  inputMode="numeric"
                  className="input mono"
                  style={{ flex: '1 1 150px', height: 30, fontSize: 12 }}
                  placeholder="User ID (e.g. 123456789)"
                  value={newTgUserId}
                  onChange={(e) => setNewTgUserId(e.target.value.replace(/[^\d]/g, ''))}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void handleAddTgUser();
                  }}
                />
                <input
                  type="text"
                  className="input"
                  style={{ flex: '1 1 160px', height: 30, fontSize: 12 }}
                  placeholder="Label (optional, e.g. Alt / Friend)"
                  value={newTgUserLabel}
                  onChange={(e) => setNewTgUserLabel(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void handleAddTgUser();
                  }}
                />
                <button
                  type="button"
                  className="btn btn-xs btn-primary"
                  style={{ height: 30, padding: '0 10px' }}
                  disabled={tgBusy !== null || !newTgUserId.trim()}
                  onClick={() => void handleAddTgUser()}
                >
                  {tgBusy === 'add-user' ? <Loader2 size={11} className="spin" /> : <UserPlus size={11} />}
                  Add User ID
                </button>
              </div>
              <div className="mono" style={{ fontSize: 10.5, color: 'var(--text-3)' }}>
                Tip: Anyone can send <code>/start</code> to {tgStatus?.botUsername ? `@${tgStatus.botUsername}` : 'the bot'} to see their numeric User ID (or unlock immediately with your Squash password).
              </div>
            </div>
          </div>
            </>
          ) : null}
        </div>
      </section>

      {/* Gofile Accounts */}
      <section className="panel">
        <div className="panel-head">
          <h2 id="gofile-accounts-title" className="panel-title">
            <KeyRound size={14} />
            Gofile Accounts
          </h2>
          {gofileInfo ? (
            <span className={`badge ${gofileInfo.envConfigured || gofileInfo.tokens.length > 0 ? 'green' : 'amber'}`}>
              {(gofileInfo.envConfigured ? 1 : 0) + gofileInfo.tokens.length} active
            </span>
          ) : null}
        </div>
        <div className="panel-body stack-md">
          <div className="stack-sm" style={{ gap: 5 }}>
            <div className="out-file-row" style={{ padding: '6px 10px' }}>
              <div className="row-wrap" style={{ gap: 6, minWidth: 0, flex: 1 }}>
                <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-1)' }}>Primary Server Token</span>
                <span className="mono" style={{ fontSize: 11.5, color: 'var(--text-2)' }}>
                  {gofileInfo?.envPreview || (gofileInfo ? 'Not configured' : 'Loading…')}
                </span>
                <span className={`badge ${gofileInfo?.envConfigured ? 'green' : 'amber'}`}>
                  {gofileInfo?.envConfigured ? 'primary · env' : 'unset'}
                </span>
              </div>
              <span className="mono" style={{ fontSize: 10.5, color: 'var(--text-3)' }}>
                Vercel &amp; GitHub Secret
              </span>
            </div>

            {(gofileInfo?.tokens || []).map((t) => {
              const tierLow = (t.tier || '').toLowerCase();
              const tierCls = tierLow === 'premium' ? 'cyan' : tierLow === 'guest' ? 'amber' : 'green';
              const tierLabel = tierLow === 'guest' ? 'guest · expires' : t.tier || 'verified';
              return (
                <div key={t.id} className="out-file-row" style={{ padding: '6px 10px' }}>
                  <div className="row-wrap" style={{ gap: 6, minWidth: 0, flex: 1 }}>
                    <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-1)' }}>{t.label}</span>
                    <span className="mono" style={{ fontSize: 11.5, color: 'var(--text-2)' }}>{t.preview}</span>
                    {t.email ? (
                      <span className="mono" style={{ fontSize: 11, color: 'var(--text-3)' }}>{t.email}</span>
                    ) : null}
                    <span className={`badge ${tierCls}`}>{tierLabel}</span>
                    <span className="mono" style={{ fontSize: 10.5, color: 'var(--text-3)' }}>
                      {fmtRelativeTime(t.addedAt)}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="btn btn-xs btn-danger"
                    disabled={gfBusy !== null}
                    onClick={() => void handleDeleteGofileToken(t.id, t.label)}
                    title={`Remove Gofile token "${t.label}"`}
                  >
                    {gfBusy === `del-${t.id}` ? <Loader2 size={10} className="spin" /> : <Trash2 size={10} />}
                    Remove
                  </button>
                </div>
              );
            })}
          </div>

          <form
            aria-labelledby="gofile-accounts-title"
            method="POST"
            noValidate
            onSubmit={(e) => void handleAddGofileToken(e)}
            className="stack-sm"
            style={{ paddingTop: 10, borderTop: '1px solid var(--border)' }}
          >
            <div className="form-grid-2">
              <div className="field">
                <label className="field-label" htmlFor="gf-label-input">
                  Account Label
                </label>
                <input
                  id="gf-label-input"
                  name="label"
                  type="text"
                  className="input"
                  maxLength={48}
                  enterKeyHint="next"
                  placeholder="e.g. Friend / Alt account"
                  value={newGfLabel}
                  onChange={(e) => setNewGfLabel(e.target.value)}
                />
              </div>
              <div className="field">
                <label className="field-label" htmlFor="gf-token-input">
                  Gofile API Token <span aria-hidden="true">*</span>
                </label>
                <div className="row" style={{ gap: 6 }}>
                  <input
                    ref={gfTokenInputRef}
                    id="gf-token-input"
                    name="token"
                    type={showGfToken ? 'text' : 'password'}
                    className="input mono"
                    style={{ flex: 1, minWidth: 0 }}
                    required
                    minLength={12}
                    maxLength={128}
                    autoComplete="off"
                    autoCorrect="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    enterKeyHint="done"
                    aria-invalid={Boolean(gfError)}
                    aria-describedby={gfError ? 'gf-token-error gf-token-help' : 'gf-token-help'}
                    placeholder="Paste token from gofile.io → API"
                    value={newGfToken}
                    onChange={(e) => {
                      setNewGfToken(e.target.value);
                      if (gfError) setGfError(null);
                    }}
                  />
                  <button
                    type="button"
                    className="btn btn-sm"
                    aria-pressed={showGfToken}
                    aria-label={showGfToken ? 'Hide Gofile API token' : 'Show Gofile API token'}
                    onClick={() => setShowGfToken((v) => !v)}
                  >
                    {showGfToken ? <EyeOff size={13} /> : <Eye size={13} />}
                  </button>
                </div>
              </div>
            </div>

            {gfError ? (
              <div id="gf-token-error" role="alert" className="mono" style={{ fontSize: 11.5, color: 'var(--rose)' }}>
                {gfError}
              </div>
            ) : null}

            <div className="row-between" style={{ flexWrap: 'wrap', gap: 8 }}>
              <div id="gf-token-help" className="mono" style={{ fontSize: 11, color: 'var(--text-3)', flex: '1 1 320px' }}>
                Extra tokens are encrypted in D1 and tried automatically on <code>*.gofile.io/download/…</code> links (useful when a friend copies download URLs from their own browser). Use a free registered Gofile account so tokens never expire.
              </div>
              <button
                type="submit"
                className="btn btn-sm btn-primary"
                disabled={gfBusy === 'add'}
              >
                {gfBusy === 'add' ? <Loader2 size={12} className="spin" /> : <Plus size={12} />}
                {gfBusy === 'add' ? 'Verifying…' : 'Verify & Add Token'}
              </button>
            </div>
          </form>
        </div>
      </section>

      {/* System Health */}
      <section className="panel">
        <div className="panel-head">
          <h2 className="panel-title">
            <Server size={14} />
            {isOwner ? 'System Health & Recent Runners' : 'System Health'}
          </h2>
          <div className="row-wrap" style={{ gap: 6 }}>
            {isOwner ? (
              <button
                type="button"
                className="btn btn-sm"
                disabled={purgingRuns || checkingHealth}
                onClick={() => void handlePurgeRuns()}
                title="Delete all finished GitHub Actions workflow runs and logs immediately"
              >
                {purgingRuns ? <Loader2 size={12} className="spin" /> : <Trash2 size={12} />}
                {purgingRuns ? 'Cleaning…' : 'Clean finished runs'}
              </button>
            ) : null}
            <button type="button" className="btn btn-sm" disabled={checkingHealth || purgingRuns} onClick={() => void loadHealth()}>
              <RefreshCw size={12} className={checkingHealth ? 'spin' : ''} /> Re-check
            </button>
          </div>
        </div>
        <div className="panel-body stack-md">
          <div className="form-grid-2">
            <div className="pf-item">
              <div className="row-between">
                <span style={{ fontWeight: 600 }}>Bunkr Storage API</span>
                {checkingHealth && !bunkr ? (
                  <span className="skel" style={{ width: 50, height: 18 }} aria-hidden="true" />
                ) : (
                  <span className={`badge ${bunkr?.ok ? 'green' : 'rose'}`}>
                    {bunkr?.ok ? 'Online' : bunkr?.maintenance ? 'Maintenance' : 'Error'}
                  </span>
                )}
              </div>
              {checkingHealth && !bunkr ? (
                <>
                  <div className="skel" style={{ width: '68%', height: 12, marginTop: 2 }} aria-hidden="true" />
                  <div className="skel" style={{ width: '52%', height: 11 }} aria-hidden="true" />
                </>
              ) : (
                <>
                  <div className="mono" style={{ fontSize: 11.5, color: 'var(--text-2)' }}>
                    Limit: {bunkr?.maxSize || '2000MB'} · Max chunk: {bunkr?.maxChunkMb || 95}MB
                  </div>
                  <div className="mono" style={{ fontSize: 11, color: 'var(--text-3)' }}>
                    Node: {bunkr?.nodeUrl || bunkr?.error || '—'}
                  </div>
                </>
              )}
            </div>

            <div className="pf-item">
              <div className="row-between">
                <span style={{ fontWeight: 600 }}>GitHub Actions Runner</span>
                {checkingHealth && !repo ? (
                  <span className="skel" style={{ width: 48, height: 18 }} aria-hidden="true" />
                ) : (
                  <span className={`badge ${repo?.ok ? 'green' : 'rose'}`}>
                    {repo?.ok ? (repo.isPrivate ? 'Private' : 'Public') : 'Error'}
                  </span>
                )}
              </div>
              {checkingHealth && !repo ? (
                <>
                  <div className="skel" style={{ width: '64%', height: 12, marginTop: 2 }} aria-hidden="true" />
                  <div className="skel" style={{ width: '48%', height: 11 }} aria-hidden="true" />
                </>
              ) : (
                <>
                  <div className="mono" style={{ fontSize: 11.5, color: 'var(--text-2)' }}>
                    {repo?.fullName || 'bankbunk/squashvid'} ({repo?.defaultBranch || 'main'})
                  </div>
                  <div className="mono" style={{ fontSize: 11, color: 'var(--text-3)' }}>
                    Spec: {repo?.runnerSpec || '2 vCPU · 8 GB RAM'}
                  </div>
                </>
              )}
            </div>
          </div>

          {seedbox?.configured ? (() => {
            const totDisk = seedbox.totalDiskBytes || 125 * 1024 ** 3;
            const freeDisk = seedbox.freeDiskBytes ?? 0;
            const usedPct = seedbox.ok ? Math.min(100, Math.round(((totDisk - freeDisk) / Math.max(1, totDisk)) * 100)) : 0;
            const quotaPct =
              seedbox.ok && seedbox.cycleQuotaBytes
                ? Math.min(100, Math.round(((seedbox.cycleUpBytes || 0) / seedbox.cycleQuotaBytes) * 100))
                : 0;
            return (
              <div className="pf-item">
                <div className="row-between" style={{ flexWrap: 'wrap', gap: 8 }}>
                  <div className="row-wrap" style={{ gap: 6 }}>
                    <span style={{ fontWeight: 600 }}>Seedbox ({seedbox.label || 'Giga-Rapid'})</span>
                    {seedbox.qbtVersion ? <span className="badge">qBt {seedbox.qbtVersion}</span> : null}
                    {seedbox.transport ? <span className="badge cyan">{seedbox.transport.toUpperCase()}</span> : null}
                  </div>
                  <div className="row-wrap" style={{ gap: 6 }}>
                    {seedbox.ok && typeof seedbox.dhtEnabled === 'boolean' ? (
                      seedbox.dhtEnabled || seedbox.pexEnabled || seedbox.lsdEnabled ? (
                        <>
                          <span
                            className="badge amber"
                            title="DHT/PeX/LSD is ON in qBittorrent — semi-private trackers like Pornolab (Private: No) can leak upload to public DHT peers"
                          >
                            DHT/PeX ON
                          </span>
                          <button
                            type="button"
                            className="btn btn-xs"
                            disabled={updatingSbPrivacy}
                            onClick={() => void handleDisableSeedboxDhtPex()}
                            title="Disable DHT, PeX, and LSD globally on Giga-Rapid qBittorrent (Squash adds public trackers automatically to public torrents)"
                          >
                            {updatingSbPrivacy ? <Loader2 size={10} className="spin" /> : <Shield size={10} />}
                            Disable DHT/PeX
                          </button>
                        </>
                      ) : (
                        <span
                          className="badge green"
                          title="DHT, PeX, and LSD are disabled globally — private & registered trackers (e.g. Pornolab) only upload to tracker peers"
                        >
                          DHT/PeX Off
                        </span>
                      )
                    ) : null}
                    {seedbox.ok && quotaPct >= 85 ? (
                      <span
                        className={`badge ${quotaPct >= 100 ? 'rose' : 'amber'}`}
                        title={`Estimated monthly outgoing upload is at ${quotaPct}% of your ${Math.round((seedbox.cycleQuotaBytes || 0) / 1024 ** 3)} GiB soft limit`}
                      >
                        {quotaPct >= 100 ? 'Quota Limit Reached' : `Quota ${quotaPct}%`}
                      </span>
                    ) : null}
                    <span className={`badge ${seedbox.ok ? 'green' : 'rose'}`}>
                      {seedbox.ok ? 'Online' : 'Offline'}
                    </span>
                  </div>
                </div>
                {seedbox.ok ? (
                  <>
                    <div className="row-between" style={{ gap: 10, flexWrap: 'wrap' }}>
                      <span className="mono" style={{ fontSize: 11.5, color: 'var(--text-2)' }}>
                        Disk: {fmtBytes(freeDisk, 1)} free / {fmtBytes(totDisk, 0)} (safe headroom {fmtBytes(seedbox.effectiveFreeBytes ?? freeDisk, 1)}) · {seedbox.torrentCount ?? 0} torrent(s)
                      </span>
                      <span className="mono" style={{ fontSize: 11, color: 'var(--text-3)' }}>
                        Est. cycle ↑{fmtBytes(seedbox.cycleUpBytes || 0, 1)} / {fmtBytes(seedbox.cycleQuotaBytes || 500 * 1024 ** 3, 0)} ({quotaPct}%) · {seedbox.connectionStatus || 'connected'}
                      </span>
                    </div>
                    <progress
                      className={`sb-meter sb-meter-wide${usedPct >= 88 ? ' is-warn' : ''}`}
                      value={usedPct}
                      max={100}
                      aria-label={`Seedbox disk usage ${usedPct}%`}
                    />
                  </>
                ) : (
                  <div className="mono" style={{ fontSize: 11.5, color: 'var(--text-3)' }}>
                    {seedbox.error || 'Unreachable — Seedbox features are hidden automatically until connection is restored.'}
                  </div>
                )}
              </div>
            );
          })() : null}

          {isOwner ? (
            checkingHealth && runs.length === 0 ? (
              <div className="table-wrap" aria-busy="true" aria-label="Loading workflow runs">
                <table className="data-table" aria-hidden="true">
                  <thead>
                    <tr>
                      <th>Workflow</th>
                      <th>Status</th>
                      <th>Started</th>
                      <th style={{ textAlign: 'right' }}>Log</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[0, 1, 2].map((i) => (
                      <tr key={i}>
                        <td><div className="skel" style={{ width: `${48 + i * 12}%`, height: 12 }} /></td>
                        <td><div className="skel" style={{ width: 66, height: 18 }} /></td>
                        <td><div className="skel" style={{ width: 74, height: 12 }} /></td>
                        <td><div className="skel" style={{ width: 42, height: 20, marginLeft: 'auto' }} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : runs.length > 0 ? (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Workflow</th>
                      <th>Status</th>
                      <th>Started</th>
                      <th style={{ textAlign: 'right' }}>GitHub</th>
                    </tr>
                  </thead>
                  <tbody>
                    {runs.map((r) => (
                      <tr key={r.id}>
                        <td className="mono" style={{ fontSize: 12 }}>{r.name} #{r.id}</td>
                        <td>
                          <span
                            className={`badge ${
                              r.conclusion === 'success'
                                ? 'green'
                                : r.conclusion === 'failure'
                                  ? 'rose'
                                  : r.status !== 'completed'
                                    ? 'cyan'
                                    : ''
                            }`}
                          >
                            {r.status === 'completed' ? r.conclusion || 'done' : r.status}
                          </span>
                        </td>
                        <td className="mono" style={{ fontSize: 11.5, color: 'var(--text-3)' }}>
                          {fmtRelativeTime(r.created_at)}
                        </td>
                        <td style={{ textAlign: 'right' }}>
                          <a href={r.html_url} target="_blank" rel="noreferrer" className="btn btn-xs">
                            Logs <ExternalLink size={10} />
                          </a>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="mono" style={{ fontSize: 11.5, color: 'var(--text-3)' }}>
                No workflow runs currently stored on GitHub Actions.
              </div>
            )
          ) : null}
        </div>
      </section>

      {/* Activity Log History (14-day auto-retention) */}
      <section className="panel">
        <div className="panel-head">
          <h2 id="activity-log-title" className="panel-title">
            <History size={14} />
            Activity Log
            <span className="badge">{logsRetentionDays}d auto-clear</span>
            {logsTotal > 0 ? <span className="badge muted">{logsTotal}</span> : null}
          </h2>
          <div className="row-wrap" style={{ gap: 6 }}>
            <button
              type="button"
              className="btn btn-sm"
              disabled={clearingLogs || logsLoading || logs.length === 0}
              onClick={() => void handleClearLogs()}
              title="Clear all stored activity log entries now"
            >
              {clearingLogs ? <Loader2 size={12} className="spin" /> : <Trash2 size={12} />}
              Clear
            </button>
            <button
              type="button"
              className="btn btn-sm"
              disabled={logsLoading}
              onClick={() => void loadLogs()}
            >
              <RefreshCw size={12} className={logsLoading ? 'spin' : ''} /> Refresh
            </button>
          </div>
        </div>
        <div className="panel-body stack-md">
          <div className="row-between" style={{ gap: 8, flexWrap: 'wrap' }}>
            <div className="row-wrap" style={{ gap: 5 }}>
              {(
                [
                  ['all', 'All'],
                  ['job', 'Jobs'],
                  ['seedbox', 'Seedbox'],
                  ['github', 'GitHub'],
                  ['telegram', 'Telegram'],
                  ['auth', 'Auth'],
                  ['system', 'System'],
                ] as const
              ).map(([cat, lbl]) => (
                <button
                  key={cat}
                  type="button"
                  className={`btn btn-xs${logCategory === cat ? ' btn-primary' : ''}`}
                  onClick={() => setLogCategory(cat)}
                >
                  {lbl}
                </button>
              ))}
              <button
                type="button"
                className={`btn btn-xs${logIssuesOnly ? ' btn-danger' : ''}`}
                onClick={() => setLogIssuesOnly((v) => !v)}
                title="Show only warnings and errors"
              >
                Warnings &amp; Errors
              </button>
            </div>
            <div style={{ position: 'relative', minWidth: 190, flex: '0 1 240px' }}>
              <Search
                size={12}
                style={{ position: 'absolute', left: 9, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-3)', pointerEvents: 'none' }}
              />
              <input
                type="search"
                className="input"
                value={logQuery}
                onChange={(e) => setLogQuery(e.target.value)}
                placeholder="Filter logs…"
                aria-label="Filter activity logs"
                style={{ paddingLeft: 28, height: 28, fontSize: 12 }}
              />
            </div>
          </div>

          {logsLoading && logs.length === 0 ? (
            <div className="stack-sm" aria-busy="true">
              {[0, 1, 2].map((i) => (
                <div key={i} className="skel" style={{ width: '100%', height: 28 }} aria-hidden="true" />
              ))}
            </div>
          ) : logs.length > 0 ? (
            <div tabIndex={0} role="region" aria-labelledby="activity-log-title" className="log-table-wrap">
              <table className="data-table log-table">
                <thead>
                  <tr>
                    <th scope="col">Time</th>
                    <th scope="col">Level</th>
                    <th scope="col">Area</th>
                    <th scope="col">Event</th>
                  </tr>
                </thead>
                <tbody>
                  {logs.map((entry) => {
                    const lvlCls =
                      entry.level === 'ok'
                        ? 'green'
                        : entry.level === 'err'
                          ? 'rose'
                          : entry.level === 'warn'
                            ? 'amber'
                            : 'cyan';
                    return (
                      <tr key={entry.id}>
                        <th scope="row" className="mono log-col-time" title={new Date(entry.created_at).toLocaleString()}>
                          {fmtRelativeTime(entry.created_at)}
                        </th>
                        <td>
                          <span className={`badge ${lvlCls}`}>{entry.level}</span>
                        </td>
                        <td>
                          <div className="row-wrap" style={{ gap: 4 }}>
                            <span className="badge">{entry.category}</span>
                            {isOwner && entry.visibility === 'private' ? (
                              <span className="badge purple">private</span>
                            ) : null}
                          </div>
                        </td>
                        <td className="log-col-msg">
                          <div>{entry.message}</div>
                          <div className="mono" style={{ fontSize: 10.5, color: 'var(--text-3)', marginTop: 2 }}>
                            {entry.action}
                            {entry.entity_id ? ` · ${entry.entity_id}` : ''}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="mono" style={{ fontSize: 11.5, color: 'var(--text-3)' }}>
              No matching events recorded in the last {logsRetentionDays} days. Entries automatically expire after {logsRetentionDays} days.
            </div>
          )}
        </div>
      </section>

      {/* Session Security */}
      <section className="panel">
        <div className="panel-head">
          <h2 className="panel-title">
            <Shield size={14} />
            Session &amp; Security
          </h2>
        </div>
        <div className="panel-body stack-md">
          <div className="row-between" style={{ flexWrap: 'wrap', gap: 12 }}>
            <div style={{ fontSize: 12, color: 'var(--text-2)', maxWidth: 520 }}>
              Your login cookie uses a <strong>400-day auto-renewing sliding window</strong> (refreshed every active day), so this browser stays signed in virtually forever while keeping credentials encrypted server-side.
            </div>
            <div className="row-wrap">
              <button type="button" className="btn btn-sm" onClick={() => void onLogoutAll(false)}>
                {isOwner ? 'Revoke my other devices' : 'Revoke other devices'}
              </button>
              {isOwner && onLogoutShared ? (
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={revokingShared}
                  onClick={async () => {
                    if (!window.confirm('Sign out all devices logged into the Shared account?')) return;
                    setRevokingShared(true);
                    try {
                      await onLogoutShared();
                    } finally {
                      setRevokingShared(false);
                    }
                  }}
                >
                  {revokingShared ? <Loader2 size={12} className="spin" /> : <Users size={12} />}
                  Sign out Shared devices
                </button>
              ) : null}
              <button type="button" className="btn btn-sm btn-danger" onClick={() => void onLogout()}>
                <LogOut size={13} /> Sign out
              </button>
            </div>
          </div>

          {isOwner ? (
            <form
              aria-labelledby="owner-pw-title"
              action="/api/auth/owner-password"
              method="POST"
              noValidate
              onSubmit={(e) => void handleChangeOwnerPassword(e)}
              className="stack-sm"
              style={{ paddingTop: 12, borderTop: '1px solid var(--border)' }}
            >
              <div className="row-wrap" style={{ gap: 6 }}>
                <KeyRound size={13} style={{ color: 'var(--purple)' }} />
                <h3 id="owner-pw-title" style={{ margin: 0, fontSize: 12.5, fontWeight: 600 }}>
                  Change Owner Password
                </h3>
              </div>
              <div className="form-grid-3">
                <div className="field">
                  <label className="field-label" htmlFor="own-cur-pw">
                    Current Owner Password <span aria-hidden="true">*</span>
                  </label>
                  <div className="row" style={{ gap: 6 }}>
                    <input
                      ref={curPwRef}
                      id="own-cur-pw"
                      name="currentPassword"
                      type={showCurPw ? 'text' : 'password'}
                      className="input"
                      style={{ flex: 1, minWidth: 0 }}
                      required
                      autoComplete="current-password"
                      enterKeyHint="next"
                      aria-invalid={pwFieldError === 'cur' ? true : undefined}
                      aria-describedby={pwError ? 'owner-pw-error owner-pw-help' : 'owner-pw-help'}
                      value={curPw}
                      onChange={(e) => {
                        setCurPw(e.target.value);
                        if (pwError) {
                          setPwError(null);
                          setPwFieldError(null);
                        }
                      }}
                    />
                    <button
                      type="button"
                      className="btn btn-sm"
                      aria-pressed={showCurPw}
                      aria-label={showCurPw ? 'Hide current Owner password' : 'Show current Owner password'}
                      onClick={() => setShowCurPw((v) => !v)}
                    >
                      {showCurPw ? <EyeOff size={13} /> : <Eye size={13} />}
                    </button>
                  </div>
                </div>

                <div className="field">
                  <label className="field-label" htmlFor="own-new-pw">
                    New Owner Password <span aria-hidden="true">*</span>
                  </label>
                  <div className="row" style={{ gap: 6 }}>
                    <input
                      ref={newPwRef}
                      id="own-new-pw"
                      name="newPassword"
                      type={showNewPw ? 'text' : 'password'}
                      className="input"
                      style={{ flex: 1, minWidth: 0 }}
                      required
                      minLength={6}
                      autoComplete="new-password"
                      enterKeyHint="next"
                      aria-invalid={pwFieldError === 'new' ? true : undefined}
                      aria-describedby={pwError ? 'owner-pw-error owner-pw-help' : 'owner-pw-help'}
                      value={newPw}
                      onChange={(e) => {
                        setNewPw(e.target.value);
                        if (pwError) {
                          setPwError(null);
                          setPwFieldError(null);
                        }
                      }}
                    />
                    <button
                      type="button"
                      className="btn btn-sm"
                      aria-pressed={showNewPw}
                      aria-label={showNewPw ? 'Hide new Owner password' : 'Show new Owner password'}
                      onClick={() => setShowNewPw((v) => !v)}
                    >
                      {showNewPw ? <EyeOff size={13} /> : <Eye size={13} />}
                    </button>
                  </div>
                </div>

                <div className="field">
                  <label className="field-label" htmlFor="own-confirm-pw">
                    Confirm New Password <span aria-hidden="true">*</span>
                  </label>
                  <input
                    ref={confirmPwRef}
                    id="own-confirm-pw"
                    name="confirmPassword"
                    type={showNewPw ? 'text' : 'password'}
                    className="input"
                    required
                    minLength={6}
                    autoComplete="new-password"
                    enterKeyHint="done"
                    aria-invalid={pwFieldError === 'confirm' ? true : undefined}
                    aria-describedby={pwError ? 'owner-pw-error owner-pw-help' : 'owner-pw-help'}
                    value={confirmPw}
                    onChange={(e) => {
                      setConfirmPw(e.target.value);
                      if (pwError) {
                        setPwError(null);
                        setPwFieldError(null);
                      }
                    }}
                  />
                </div>
              </div>

              {pwError ? (
                <div id="owner-pw-error" role="alert" className="mono" style={{ fontSize: 11.5, color: 'var(--rose)' }}>
                  {pwError}
                </div>
              ) : null}

              <div className="row-between" style={{ flexWrap: 'wrap', gap: 8 }}>
                <div id="owner-pw-help" className="mono" style={{ fontSize: 11, color: 'var(--text-3)' }}>
                  At least 6 characters and different from the Shared password. Stored as PBKDF2-SHA256 in D1; keeps this browser signed in and signs out other Owner devices.
                </div>
                <button type="submit" className="btn btn-sm btn-primary" disabled={savingPw}>
                  {savingPw ? <Loader2 size={12} className="spin" /> : <Save size={12} />}
                  {savingPw ? 'Updating…' : 'Update Owner Password'}
                </button>
              </div>
            </form>
          ) : null}
        </div>
      </section>
    </div>
  );
}
