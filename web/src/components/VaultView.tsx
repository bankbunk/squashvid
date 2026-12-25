import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
  FolderOpen,
  FolderPlus,
  HardDrive,
  Loader2,
  Lock,
  RefreshCw,
  Search,
  Send,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import type { BunkrAlbum, BunkrUploadFile, TelegramRecipientOption, UserRole } from '@shared/types.ts';
import { api } from '../lib/api.ts';
import { copyToClipboard, fmtBytes, fmtUnixTime, formatBunkrAlbumUrl } from '../lib/format.ts';
import { Modal } from './Modal.tsx';
import { PreviewLightbox, type CustomLightboxPreview } from './PreviewLightbox.tsx';
import { TelegramRecipientModal } from './TelegramRecipientModal.tsx';

const PAGE_SIZE = 25;

interface VaultViewProps {
  role?: UserRole;
  albums: BunkrAlbum[];
  onAlbumsChange?: (next: BunkrAlbum[]) => void;
  albumsLoading?: boolean;
  onRefreshAlbums: () => Promise<void>;
  telegramRecipients?: TelegramRecipientOption[];
  onRefreshTelegramRecipients?: () => Promise<void>;
  onOpenSettings?: () => void;
  onSentToTelegram?: (jobIds: string[]) => void;
  notify: (msg: string, type?: 'ok' | 'err' | 'warn' | 'info') => void;
}

export function VaultView({
  role = 'shared',
  albums,
  onAlbumsChange,
  albumsLoading = false,
  onRefreshAlbums,
  telegramRecipients = [],
  onRefreshTelegramRecipients,
  onOpenSettings,
  onSentToTelegram,
  notify,
}: VaultViewProps) {
  const tableCaptionId = useId();
  const [files, setFiles] = useState<BunkrUploadFile[]>([]);
  const [count, setCount] = useState(0);
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(true);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [albumFilter, setAlbumFilter] = useState<string>('all'); // 'all' | 'none' | String(album.id)

  const [newAlbumOpen, setNewAlbumOpen] = useState(false);
  const [albumName, setAlbumName] = useState('');
  const [albumDesc, setAlbumDesc] = useState('');
  const [albumPublic, setAlbumPublic] = useState(false);
  const [albumOwnerPrivate, setAlbumOwnerPrivate] = useState(role === 'owner');
  const [creatingAlbum, setCreatingAlbum] = useState(false);
  const [togglingAlbumId, setTogglingAlbumId] = useState<number | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<BunkrUploadFile | null>(null);
  const [vaultPreview, setVaultPreview] = useState<CustomLightboxPreview | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [tgTarget, setTgTarget] = useState<BunkrUploadFile | null>(null);
  const [sendingTg, setSendingTg] = useState(false);
  const [refreshingTgRecs, setRefreshingTgRecs] = useState(false);

  const loadUploads = useCallback(
    async (p: number) => {
      setLoading(true);
      try {
        const res = await api.listUploads(p);
        setFiles(res.files);
        setCount(res.count);
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Failed to load Bunkr uploads', 'err');
      } finally {
        setLoading(false);
      }
    },
    [notify],
  );

  useEffect(() => {
    void loadUploads(page);
  }, [page, loadUploads]);

  const albumById = useMemo(() => new Map(albums.map((a) => [a.id, a])), [albums]);

  const vaultStats = useMemo(() => {
    let totalAlbumBytes = 0;
    let totalAlbumFiles = 0;
    let unlisted = 0;
    let listed = 0;
    for (const a of albums) {
      totalAlbumBytes += a.size || 0;
      totalAlbumFiles += a.uploads || 0;
      if (a.public === false) continue;
      if (a.download) listed++;
      else unlisted++;
    }
    const maxAlbumBytes = albums.reduce((m, a) => Math.max(m, a.size || 0), 0);
    return { totalAlbumBytes, totalAlbumFiles, unlisted, listed, maxAlbumBytes };
  }, [albums]);

  const filteredFiles = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return files.filter((f) => {
      if (albumFilter === 'none') {
        if (f.albumid) return false;
      } else if (albumFilter !== 'all') {
        if (String(f.albumid ?? '') !== albumFilter) return false;
      }
      if (q) {
        const name = (f.original || f.name || '').toLowerCase();
        const albName = f.albumid ? (albumById.get(f.albumid)?.name || '').toLowerCase() : '';
        if (!name.includes(q) && !albName.includes(q)) return false;
      }
      return true;
    });
  }, [files, albumFilter, searchQuery, albumById]);

  const totalPages = Math.max(1, Math.ceil(count / PAGE_SIZE));
  const rangeStart = count === 0 ? 0 : page * PAGE_SIZE + 1;
  const rangeEnd = Math.min(count, page * PAGE_SIZE + files.length);
  const activeFilterAlbum =
    albumFilter !== 'all' && albumFilter !== 'none' ? albumById.get(Number(albumFilter)) || null : null;

  async function handleCopy(key: string, text: string, label = 'Copied link to clipboard') {
    if (await copyToClipboard(text)) {
      setCopiedId(key);
      notify(label, 'ok');
      setTimeout(() => setCopiedId((c) => (c === key ? null : c)), 1500);
    }
  }

  async function handleCreateAlbum() {
    if (!albumName.trim()) return;
    setCreatingAlbum(true);
    try {
      await api.createAlbum({
        name: albumName.trim(),
        description: albumDesc.trim(),
        public: albumPublic,
        isPrivate: role === 'owner' ? albumOwnerPrivate : false,
      });
      notify(
        role === 'owner' && albumOwnerPrivate
          ? `Created private album "${albumName.trim()}"`
          : `Created album "${albumName.trim()}"`,
        'ok',
      );
      setAlbumName('');
      setAlbumDesc('');
      setAlbumPublic(false);
      setAlbumOwnerPrivate(role === 'owner');
      setNewAlbumOpen(false);
      await onRefreshAlbums();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to create album', 'err');
    } finally {
      setCreatingAlbum(false);
    }
  }

  async function handleToggleAlbumPrivacy(album: BunkrAlbum) {
    if (togglingAlbumId !== null) return;
    const nextPriv = !album.isPrivate;
    setTogglingAlbumId(album.id);
    try {
      await api.setAlbumPrivacy(album.id, nextPriv);
      onAlbumsChange?.(albums.map((a) => (a.id === album.id ? { ...a, isPrivate: nextPriv } : a)));
      notify(
        nextPriv
          ? `Album "${album.name}" is now Private (hidden from Shared account)`
          : `Album "${album.name}" is now visible to Shared account`,
        'ok',
      );
      void onRefreshAlbums();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not update album visibility', 'err');
    } finally {
      setTogglingAlbumId(null);
    }
  }

  async function confirmDelete() {
    if (!deleteTarget?.id) return;
    setDeleting(true);
    try {
      await api.deleteUpload(deleteTarget.id);
      notify(`Deleted "${deleteTarget.original || deleteTarget.name}" from Bunkr`, 'ok');
      setDeleteTarget(null);
      await Promise.all([loadUploads(page), onRefreshAlbums()]);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Delete failed on Bunkr', 'err');
    } finally {
      setDeleting(false);
    }
  }

  async function confirmSendVaultToTelegram(recipientIds: string[]) {
    if (!tgTarget) return;
    setSendingTg(true);
    try {
      const alb = tgTarget.albumid ? albumById.get(tgTarget.albumid) : undefined;
      const res = await api.sendVaultFileToTelegram({
        fileId: tgTarget.id,
        url: tgTarget.url,
        fileName: tgTarget.original || tgTarget.name,
        sizeBytes: tgTarget.size,
        albumName: alb?.name || null,
        albumUrl: alb?.url || null,
        recipients: recipientIds,
        visibility: role === 'owner' ? 'private' : 'shared',
      });
      notify(
        `Queued "${(tgTarget.original || tgTarget.name).slice(0, 50)}" → Telegram (${recipientIds.length} user${recipientIds.length === 1 ? '' : 's'})`,
        'ok',
      );
      setTgTarget(null);
      onSentToTelegram?.(res.jobId ? [res.jobId] : []);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to send file to Telegram', 'err');
    } finally {
      setSendingTg(false);
    }
  }

  return (
    <div className="stack-lg">
      {/* Compact Vault KPI Strip */}
      <div className="vault-kpi-grid">
        <div className="kpi-card">
          <div className="kpi-label">
            <span>Vault Storage</span>
            <HardDrive size={13} style={{ color: 'var(--accent)' }} />
          </div>
          <div className="kpi-val" style={{ color: 'var(--accent-bright)' }}>
            {albumsLoading && albums.length === 0 ? '…' : vaultStats.totalAlbumBytes > 0 ? fmtBytes(vaultStats.totalAlbumBytes, 2) : '0 MB'}
          </div>
          <div className="kpi-sub">Across {albums.length} album{albums.length === 1 ? '' : 's'}</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-label">
            <span>Total Uploads</span>
            <FolderOpen size={13} style={{ color: 'var(--cyan)' }} />
          </div>
          <div className="kpi-val">{loading && count === 0 ? '…' : count}</div>
          <div className="kpi-sub">
            {count > 0 ? `Showing ${rangeStart}–${rangeEnd} · Page ${page + 1}/${totalPages}` : 'No uploads yet'}
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-label">
            <span>Albums</span>
          </div>
          <div className="kpi-val">{albumsLoading && albums.length === 0 ? '…' : albums.length}</div>
          <div className="kpi-sub">
            {vaultStats.unlisted} unlisted · {vaultStats.listed} listed
          </div>
        </div>
      </div>

      {/* Bunkr Albums Grid */}
      <section className="panel">
        <div className="panel-head">
          <h2 className="panel-title">
            <FolderOpen size={14} />
            Bunkr Albums
            {albumsLoading && albums.length === 0 ? (
              <span className="skel" style={{ width: 22, height: 17 }} aria-hidden="true" />
            ) : (
              <span className="badge">{albums.length}</span>
            )}
          </h2>
          <div className="row" style={{ gap: 6 }}>
            <a href="https://dash.bunkr.cr/dashboard" target="_blank" rel="noreferrer" className="btn btn-sm">
              Dashboard <ExternalLink size={11} />
            </a>
            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={() => {
                setAlbumOwnerPrivate(role === 'owner');
                setNewAlbumOpen(true);
              }}
            >
              <FolderPlus size={13} /> New Album
            </button>
          </div>
        </div>

        <div className="panel-body">
          {albumsLoading && albums.length === 0 ? (
            <div className="vault-album-grid" aria-busy="true" aria-label="Loading albums">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="vault-album-card" aria-hidden="true">
                  <div className="skel-row">
                    <div className="skel" style={{ width: '58%', height: 13 }} />
                    <div className="skel" style={{ width: 48, height: 17 }} />
                  </div>
                  <div className="skel" style={{ width: '44%', height: 11 }} />
                  <div className="skel" style={{ width: '100%', height: 3 }} />
                  <div className="row" style={{ gap: 6, marginTop: 2 }}>
                    <div className="skel" style={{ flex: 1, height: 24 }} />
                    <div className="skel" style={{ flex: 1, height: 24 }} />
                  </div>
                </div>
              ))}
            </div>
          ) : albums.length === 0 ? (
            <div style={{ color: 'var(--text-3)', fontSize: 12.5 }}>
              No albums yet. Create one to organize compressed batches.
            </div>
          ) : (
            <div className="vault-album-grid">
              {albums.map((a) => {
                const isSelected = albumFilter === String(a.id);
                const sharePct =
                  vaultStats.maxAlbumBytes > 0 && a.size
                    ? Math.max(4, Math.min(100, (a.size / vaultStats.maxAlbumBytes) * 100))
                    : 0;
                return (
                  <div
                    key={a.id}
                    className={`vault-album-card${isSelected ? ' is-active' : ''}`}
                  >
                    <button
                      type="button"
                      className="vault-album-hit"
                      aria-pressed={isSelected}
                      title={isSelected ? `Clear "${a.name}" filter` : `Filter recent uploads by "${a.name}"`}
                      onClick={() => setAlbumFilter((cur) => (cur === String(a.id) ? 'all' : String(a.id)))}
                    >
                      <div className="row-between" style={{ gap: 8 }}>
                        <span className="vault-album-name" title={a.name}>
                          {a.name}
                        </span>
                        <div className="row" style={{ gap: 4, flexShrink: 0 }}>
                          {role === 'owner' && a.isPrivate ? (
                            <span
                              className="badge purple"
                              title="Private to Owner — hidden from Shared account"
                            >
                              <Lock size={9} aria-hidden="true" /> private
                            </span>
                          ) : null}
                          <span
                            className={`badge ${a.public === false ? 'rose' : a.download ? 'amber' : 'green'}`}
                            title={
                              a.public === false
                                ? 'Album link disabled on Bunkr'
                                : a.download
                                  ? 'Publicly listed on bunkr-albums.io'
                                  : 'Unlisted — accessible via direct link, hidden from bunkr-albums.io'
                            }
                          >
                            {a.public === false ? 'link off' : a.download ? 'listed' : 'unlisted'}
                          </span>
                        </div>
                      </div>
                      <div className="mono vault-album-meta">
                        <span>
                          {a.uploads ?? 0} file{(a.uploads ?? 0) === 1 ? '' : 's'}
                        </span>
                        {a.size ? <span>{fmtBytes(a.size, 2)}</span> : null}
                      </div>
                      <div className="vault-album-bar" aria-hidden="true">
                        <div className="vault-album-bar-fill" style={{ width: `${sharePct}%` }} />
                      </div>
                    </button>

                    <div className="vault-album-actions">
                      <button
                        type="button"
                        className="btn btn-xs"
                        style={{ flex: 1 }}
                        onClick={() => void handleCopy(`alb-${a.id}`, formatBunkrAlbumUrl(a.url))}
                      >
                        {copiedId === `alb-${a.id}` ? <Check size={11} /> : <Copy size={11} />}
                        Copy URL
                      </button>
                      <a href={formatBunkrAlbumUrl(a.url)} target="_blank" rel="noreferrer" className="btn btn-xs" style={{ flex: 1 }}>
                        Open <ExternalLink size={10} />
                      </a>
                      {role === 'owner' ? (
                        <button
                          type="button"
                          className="btn btn-xs"
                          disabled={togglingAlbumId === a.id}
                          aria-label={
                            a.isPrivate
                              ? `Make "${a.name}" visible to Shared account`
                              : `Hide "${a.name}" from Shared account`
                          }
                          title={
                            a.isPrivate
                              ? 'Make album & its uploads visible to Shared account'
                              : 'Hide album & its uploads from Shared account'
                          }
                          onClick={() => void handleToggleAlbumPrivacy(a)}
                        >
                          {togglingAlbumId === a.id ? (
                            <Loader2 size={10} className="spin" aria-hidden="true" />
                          ) : a.isPrivate ? (
                            <Unlock size={10} aria-hidden="true" />
                          ) : (
                            <Lock size={10} aria-hidden="true" />
                          )}
                        </button>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* Recent Uploads */}
      <section className="panel">
        <div className="panel-head" style={{ flexWrap: 'wrap', gap: 10 }}>
          <h2 className="panel-title">
            <HardDrive size={14} />
            Recent Uploads
            {loading && files.length === 0 ? (
              <span className="skel" style={{ width: 28, height: 17 }} aria-hidden="true" />
            ) : (
              <span className="badge">
                {searchQuery.trim() || albumFilter !== 'all' ? `${filteredFiles.length} / ${files.length}` : count}
              </span>
            )}
            {activeFilterAlbum ? (
              <button
                type="button"
                className="badge green vault-filter-chip"
                onClick={() => setAlbumFilter('all')}
                title="Clear album filter"
              >
                {activeFilterAlbum.name} <X size={10} />
              </button>
            ) : albumFilter === 'none' ? (
              <button
                type="button"
                className="badge vault-filter-chip"
                onClick={() => setAlbumFilter('all')}
                title="Clear album filter"
              >
                No Album <X size={10} />
              </button>
            ) : null}
          </h2>

          <div className="vault-toolbar">
            <div className="vault-search-wrap">
              <Search size={12} className="vault-search-ico" aria-hidden="true" />
              <input
                type="search"
                className="input vault-search-input"
                aria-label="Filter uploads on this page"
                placeholder="Filter page by filename…"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>
            <select
              aria-label="Filter uploads by album"
              className="select vault-filter-select"
              value={albumFilter}
              onChange={(e) => setAlbumFilter(e.target.value)}
            >
              <option value="all">All albums</option>
              <option value="none">No album</option>
              {albums.map((a) => (
                <option key={a.id} value={String(a.id)}>
                  {a.isPrivate ? '🔒 ' : ''}{a.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="btn btn-sm"
              disabled={filteredFiles.length === 0}
              onClick={() =>
                void handleCopy(
                  'page-all',
                  filteredFiles.map((f) => f.url).join('\n'),
                  `Copied ${filteredFiles.length} link${filteredFiles.length === 1 ? '' : 's'} to clipboard`,
                )
              }
              title="Copy Bunkr page URLs for all visible rows"
            >
              {copiedId === 'page-all' ? <Check size={12} /> : <Copy size={12} />}
              Copy Links
            </button>
            <button
              type="button"
              className="btn btn-sm btn-icon"
              disabled={loading}
              aria-label="Refresh Bunkr uploads and albums"
              title="Refresh uploads & albums"
              onClick={() => void Promise.all([loadUploads(page), onRefreshAlbums()])}
            >
              <RefreshCw size={12} className={loading ? 'spin' : ''} />
            </button>
          </div>
        </div>

        <div className="panel-body stack-md">
          {loading && files.length === 0 ? (
            <div className="vault-table-wrap" role="status" aria-busy="true" aria-label="Loading Bunkr uploads">
              <span className="sr-only">Loading Bunkr files…</span>
              <table className="vault-table" aria-hidden="true">
                <thead>
                  <tr>
                    <th className="vault-col-name">Filename</th>
                    <th className="vault-col-album">Album</th>
                    <th className="vault-col-size">Size</th>
                    <th className="vault-col-date">Uploaded</th>
                    <th className="vault-col-act">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {[0, 1, 2, 3, 4, 5].map((i) => (
                    <tr key={i}>
                      <th scope="row"><div className="skel" style={{ width: `${52 + (i % 3) * 14}%`, height: 12 }} /></th>
                      <td><div className="skel" style={{ width: 58, height: 18 }} /></td>
                      <td><div className="skel" style={{ width: 56, height: 12, marginLeft: 'auto' }} /></td>
                      <td><div className="skel" style={{ width: 96, height: 12, marginLeft: 'auto' }} /></td>
                      <td>
                        <div className="row" style={{ justifyContent: 'flex-end', gap: 5 }}>
                          <div className="skel" style={{ width: 24, height: 22 }} />
                          <div className="skel" style={{ width: 24, height: 22 }} />
                          <div className="skel" style={{ width: 24, height: 22 }} />
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : filteredFiles.length === 0 ? (
            <div className="empty-state" style={{ padding: '26px 16px' }}>
              <span>
                {files.length === 0
                  ? 'No files on this page.'
                  : 'No files on this page match your filter — try clearing the filter or checking another page.'}
              </span>
              {files.length > 0 && (searchQuery || albumFilter !== 'all') ? (
                <button
                  type="button"
                  className="btn btn-xs"
                  onClick={() => {
                    setSearchQuery('');
                    setAlbumFilter('all');
                  }}
                >
                  Clear Filter
                </button>
              ) : null}
            </div>
          ) : (
            <div tabIndex={0} role="region" aria-labelledby={tableCaptionId} className="vault-table-wrap">
              <table className="vault-table">
                <caption id={tableCaptionId} className="sr-only">
                  Recent Bunkr uploads
                </caption>
                <thead>
                  <tr>
                    <th scope="col" className="vault-col-name">Filename</th>
                    <th scope="col" className="vault-col-album">Album</th>
                    <th scope="col" className="vault-col-size">Size</th>
                    <th scope="col" className="vault-col-date">Uploaded</th>
                    <th scope="col" className="vault-col-act">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredFiles.map((f, i) => {
                    const key = String(f.id ?? `${f.name}-${i}`);
                    const alb = f.albumid ? albumById.get(f.albumid) : undefined;
                    const displayName = f.original || f.name;
                    return (
                      <tr key={key}>
                        <th scope="row" className="vault-col-name">
                          <div className="row" style={{ gap: 8, minWidth: 0 }}>
                            {f.previewThumbUrl && f.previewFullUrl ? (
                              <button
                                type="button"
                                className="vault-thumb-btn"
                                title={`Open ${f.previewFrames || 16}-frame HD contact sheet`}
                                aria-label={`Preview ${displayName}`}
                                onClick={() =>
                                  setVaultPreview({
                                    title: displayName,
                                    thumbUrl: f.previewThumbUrl!,
                                    fullUrl: f.previewFullUrl!,
                                    frames: f.previewFrames,
                                    openUrl: f.url,
                                  })
                                }
                              >
                                <img src={f.previewThumbUrl} alt="" loading="lazy" decoding="async" />
                              </button>
                            ) : null}
                            <a
                              href={f.url}
                              target="_blank"
                              rel="noreferrer"
                              className="vault-file-link mono"
                              title={displayName}
                            >
                              {displayName}
                            </a>
                          </div>
                        </th>
                        <td className="vault-col-album">
                          {alb ? (
                            <button
                              type="button"
                              className="badge vault-alb-pill"
                              title={`Filter by album "${alb.name}"`}
                              onClick={() => setAlbumFilter((cur) => (cur === String(alb.id) ? 'all' : String(alb.id)))}
                            >
                              {alb.isPrivate ? '🔒 ' : ''}{alb.name}
                            </button>
                          ) : (
                            <span style={{ color: 'var(--text-3)' }}>—</span>
                          )}
                        </td>
                        <td className="vault-col-size mono">{fmtBytes(f.size)}</td>
                        <td className="vault-col-date mono">{fmtUnixTime(f.timestamp)}</td>
                        <td className="vault-col-act">
                          <div className="vault-row-actions">
                            <button
                              type="button"
                              className="btn btn-xs"
                              aria-label={`Send to Telegram: ${displayName}`}
                              title="Send to Telegram (no re-encoding)"
                              onClick={() => setTgTarget(f)}
                            >
                              <Send size={10} aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              className="btn btn-xs"
                              aria-label={`Copy link: ${displayName}`}
                              title="Copy Bunkr page link"
                              onClick={() => void handleCopy(key, f.url)}
                            >
                              {copiedId === key ? <Check size={11} aria-hidden="true" /> : <Copy size={11} aria-hidden="true" />}
                            </button>
                            <a
                              href={f.url}
                              target="_blank"
                              rel="noreferrer"
                              className="btn btn-xs"
                              aria-label={`Open ${displayName}`}
                              title="Open on Bunkr"
                            >
                              <ExternalLink size={10} aria-hidden="true" />
                            </a>
                            {f.id ? (
                              <button
                                type="button"
                                className="btn btn-xs btn-danger"
                                aria-label={`Delete ${displayName}`}
                                title="Delete permanently from Bunkr"
                                onClick={() => setDeleteTarget(f)}
                              >
                                <Trash2 size={10} aria-hidden="true" />
                              </button>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          <div className="row-between" style={{ flexWrap: 'wrap', gap: 8 }}>
            <span className="mono" style={{ fontSize: 11.5, color: 'var(--text-3)' }}>
              {count > 0
                ? `Showing ${rangeStart}–${rangeEnd} of ${count} · Page ${page + 1} of ${totalPages}`
                : `Page ${page + 1}`}
            </span>
            <div className="row" style={{ gap: 6 }}>
              <button
                type="button"
                className="btn btn-sm"
                disabled={page === 0 || loading}
                onClick={() => setPage((p) => Math.max(0, p - 1))}
              >
                <ChevronLeft size={13} /> Prev
              </button>
              <button
                type="button"
                className="btn btn-sm"
                disabled={(page + 1) * PAGE_SIZE >= count || files.length < PAGE_SIZE || loading}
                onClick={() => setPage((p) => p + 1)}
              >
                Next <ChevronRight size={13} />
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* New Album Modal */}
      <Modal
        open={newAlbumOpen}
        title="Create Bunkr Album"
        onClose={() => setNewAlbumOpen(false)}
        footer={
          <>
            <button type="button" className="btn" onClick={() => setNewAlbumOpen(false)}>Cancel</button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={!albumName.trim() || creatingAlbum}
              onClick={() => void handleCreateAlbum()}
            >
              {creatingAlbum ? <Loader2 size={13} className="spin" /> : <FolderPlus size={13} />}
              Create
            </button>
          </>
        }
      >
        <div className="field">
          <label htmlFor="new-alb-name" className="field-label">Album Name</label>
          <input
            id="new-alb-name"
            type="text"
            className="input"
            placeholder="e.g. Favorites"
            value={albumName}
            onChange={(e) => setAlbumName(e.target.value)}
            maxLength={120}
          />
        </div>
        <div className="field">
          <label htmlFor="new-alb-desc" className="field-label">Description (optional)</label>
          <input
            id="new-alb-desc"
            type="text"
            className="input"
            value={albumDesc}
            onChange={(e) => setAlbumDesc(e.target.value)}
            maxLength={300}
          />
        </div>
        <label className="check-row">
          <input type="checkbox" checked={albumPublic} onChange={(e) => setAlbumPublic(e.target.checked)} />
          <span>List publicly on bunkr-albums.io (leave off for unlisted accessible link)</span>
        </label>
        {role === 'owner' ? (
          <label className="check-row">
            <input
              type="checkbox"
              checked={albumOwnerPrivate}
              onChange={(e) => setAlbumOwnerPrivate(e.target.checked)}
            />
            <span>Private to Owner (hide this album &amp; its uploads from Shared account)</span>
          </label>
        ) : null}
      </Modal>

      <TelegramRecipientModal
        open={Boolean(tgTarget)}
        delivery="telegram"
        titleOverride="Send Bunkr File to Telegram"
        noteText="Fetches directly from Bunkr with zero re-encoding, attaches an HD contact sheet for videos, and sends to everyone selected."
        summaryText={tgTarget ? `${tgTarget.original || tgTarget.name} (${fmtBytes(tgTarget.size)})` : undefined}
        confirmVerb="Send"
        recipients={telegramRecipients}
        submitting={sendingTg}
        refreshing={refreshingTgRecs}
        onRefreshRecipients={
          onRefreshTelegramRecipients
            ? () => {
                setRefreshingTgRecs(true);
                void onRefreshTelegramRecipients().finally(() => setRefreshingTgRecs(false));
              }
            : undefined
        }
        onOpenSettings={onOpenSettings}
        onClose={() => setTgTarget(null)}
        onConfirm={(ids) => void confirmSendVaultToTelegram(ids)}
      />

      {/* Vault Permanent Preview Lightbox */}
      <PreviewLightbox customPreview={vaultPreview} onClose={() => setVaultPreview(null)} />

      {/* Delete File Confirmation Modal */}
      <Modal
        open={Boolean(deleteTarget)}
        title="Delete File from Bunkr?"
        onClose={() => setDeleteTarget(null)}
        footer={
          <>
            <button type="button" className="btn" onClick={() => setDeleteTarget(null)}>Cancel</button>
            <button type="button" className="btn btn-danger" disabled={deleting} onClick={() => void confirmDelete()}>
              {deleting ? <Loader2 size={13} className="spin" /> : <Trash2 size={13} />}
              Delete Permanently
            </button>
          </>
        }
      >
        <div style={{ fontSize: 13, color: 'var(--text-2)' }}>
          This permanently deletes the file from your Bunkr account:
        </div>
        <div className="pipeline-strip" style={{ wordBreak: 'break-all' }}>
          {deleteTarget?.original || deleteTarget?.name} ({fmtBytes(deleteTarget?.size)})
        </div>
      </Modal>
    </div>
  );
}
