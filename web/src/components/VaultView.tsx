import { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  FolderOpen,
  FolderPlus,
  Loader2,
  RefreshCw,
  Send,
  Trash2,
  ChevronLeft,
  ChevronRight,
  HardDrive,
} from 'lucide-react';
import type { BunkrAlbum, BunkrUploadFile, TelegramRecipientOption } from '@shared/types.ts';
import { api } from '../lib/api.ts';
import { copyToClipboard, fmtBytes, fmtUnixTime } from '../lib/format.ts';
import { Modal } from './Modal.tsx';
import { TelegramRecipientModal } from './TelegramRecipientModal.tsx';

interface VaultViewProps {
  albums: BunkrAlbum[];
  albumsLoading?: boolean;
  onRefreshAlbums: () => Promise<void>;
  telegramRecipients?: TelegramRecipientOption[];
  onRefreshTelegramRecipients?: () => Promise<void>;
  onOpenSettings?: () => void;
  onSentToTelegram?: (jobIds: string[]) => void;
  notify: (msg: string, type?: 'ok' | 'err' | 'warn' | 'info') => void;
}

export function VaultView({
  albums,
  albumsLoading = false,
  onRefreshAlbums,
  telegramRecipients = [],
  onRefreshTelegramRecipients,
  onOpenSettings,
  onSentToTelegram,
  notify,
}: VaultViewProps) {
  const [files, setFiles] = useState<BunkrUploadFile[]>([]);
  const [count, setCount] = useState(0);
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(true);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [newAlbumOpen, setNewAlbumOpen] = useState(false);
  const [albumName, setAlbumName] = useState('');
  const [albumDesc, setAlbumDesc] = useState('');
  const [albumPublic, setAlbumPublic] = useState(false);
  const [creatingAlbum, setCreatingAlbum] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<BunkrUploadFile | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [tgTarget, setTgTarget] = useState<BunkrUploadFile | null>(null);
  const [sendingTg, setSendingTg] = useState(false);
  const [refreshingTgRecs, setRefreshingTgRecs] = useState(false);

  const loadUploads = useCallback(async (p: number) => {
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
  }, [notify]);

  useEffect(() => {
    void loadUploads(page);
  }, [page, loadUploads]);

  async function handleCopy(key: string, text: string) {
    if (await copyToClipboard(text)) {
      setCopiedId(key);
      notify('Copied link to clipboard', 'ok');
      setTimeout(() => setCopiedId((c) => (c === key ? null : c)), 1500);
    }
  }

  async function handleCreateAlbum() {
    if (!albumName.trim()) return;
    setCreatingAlbum(true);
    try {
      await api.createAlbum({ name: albumName.trim(), description: albumDesc.trim(), public: albumPublic });
      notify(`Created album "${albumName.trim()}"`, 'ok');
      setAlbumName('');
      setAlbumDesc('');
      setAlbumPublic(false);
      setNewAlbumOpen(false);
      await onRefreshAlbums();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to create album', 'err');
    } finally {
      setCreatingAlbum(false);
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

  const albumById = new Map(albums.map((a) => [a.id, a]));

  return (
    <div className="stack-lg">
      {/* Albums Section */}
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
            <button type="button" className="btn btn-sm btn-primary" onClick={() => setNewAlbumOpen(true)}>
              <FolderPlus size={13} /> New Album
            </button>
          </div>
        </div>
        <div className="panel-body">
          {albumsLoading && albums.length === 0 ? (
            <div className="preset-grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))' }} aria-busy="true" aria-label="Loading albums">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="pf-item" style={{ padding: '11px 12px', gap: 9 }} aria-hidden="true">
                  <div className="skel-row">
                    <div className="skel" style={{ width: '54%', height: 13 }} />
                    <div className="skel" style={{ width: 48, height: 17 }} />
                  </div>
                  <div className="skel" style={{ width: '42%', height: 11 }} />
                  <div className="row" style={{ gap: 5, marginTop: 2 }}>
                    <div className="skel" style={{ flex: 1, height: 23 }} />
                    <div className="skel" style={{ flex: 1, height: 23 }} />
                  </div>
                </div>
              ))}
            </div>
          ) : albums.length === 0 ? (
            <div style={{ color: 'var(--text-3)', fontSize: 12.5 }}>No albums yet. Create one to organize compressed batches.</div>
          ) : (
            <div className="preset-grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))' }}>
              {albums.map((a) => (
                <div key={a.id} className="pf-item" style={{ padding: '11px 12px', gap: 7 }}>
                  <div className="row-between">
                    <span style={{ fontWeight: 600, fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={a.name}>
                      {a.name}
                    </span>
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
                  <div className="mono" style={{ fontSize: 11, color: 'var(--text-3)' }}>
                    {a.uploads ?? 0} file{(a.uploads ?? 0) === 1 ? '' : 's'}
                    {a.size ? ` · ${fmtBytes(a.size)}` : ''}
                  </div>
                  <div className="row" style={{ gap: 5, marginTop: 2 }}>
                    <button
                      type="button"
                      className="btn btn-xs"
                      style={{ flex: 1 }}
                      onClick={() => void handleCopy(`alb-${a.id}`, a.url)}
                    >
                      {copiedId === `alb-${a.id}` ? <Check size={11} /> : <Copy size={11} />}
                      Copy URL
                    </button>
                    <a href={a.url} target="_blank" rel="noreferrer" className="btn btn-xs" style={{ flex: 1 }}>
                      Open <ExternalLink size={10} />
                    </a>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Recent Uploads */}
      <section className="panel">
        <div className="panel-head">
          <h2 className="panel-title">
            <HardDrive size={14} />
            Recent Uploads
            {loading && files.length === 0 ? (
              <span className="skel" style={{ width: 28, height: 17 }} aria-hidden="true" />
            ) : (
              <span className="badge">{count}</span>
            )}
          </h2>
          <div className="row" style={{ gap: 6 }}>
            <button
              type="button"
              className="btn btn-sm"
              disabled={files.length === 0}
              onClick={() => void handleCopy('page-all', files.map((f) => f.url).join('\n'))}
            >
              <Copy size={12} /> Copy Page Links
            </button>
            <button
              type="button"
              className="btn btn-sm"
              disabled={loading}
              onClick={() => void Promise.all([loadUploads(page), onRefreshAlbums()])}
            >
              <RefreshCw size={12} className={loading ? 'spin' : ''} />
            </button>
          </div>
        </div>

        <div className="panel-body stack-md">
          {loading && files.length === 0 ? (
            <div className="table-wrap" role="status" aria-busy="true" aria-label="Loading Bunkr uploads">
              <span className="sr-only">Loading Bunkr files…</span>
              <table className="data-table" aria-hidden="true">
                <thead>
                  <tr>
                    <th>Filename</th>
                    <th>Album</th>
                    <th>Size</th>
                    <th>Uploaded</th>
                    <th style={{ textAlign: 'right' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {[0, 1, 2, 3, 4, 5].map((i) => (
                    <tr key={i}>
                      <td><div className="skel" style={{ width: `${52 + (i % 3) * 14}%`, height: 12 }} /></td>
                      <td><div className="skel" style={{ width: 64, height: 18 }} /></td>
                      <td><div className="skel" style={{ width: 58, height: 12 }} /></td>
                      <td><div className="skel" style={{ width: 92, height: 12 }} /></td>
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
          ) : files.length === 0 ? (
            <div className="empty-state">
              <span>No files on this page.</span>
            </div>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Filename</th>
                    <th>Album</th>
                    <th>Size</th>
                    <th>Uploaded</th>
                    <th style={{ textAlign: 'right' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {files.map((f, i) => {
                    const key = String(f.id ?? `${f.name}-${i}`);
                    const alb = f.albumid ? albumById.get(f.albumid) : undefined;
                    return (
                      <tr key={key}>
                        <td style={{ maxWidth: 360 }}>
                          <div className="mono" style={{ fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={f.original || f.name}>
                            {f.original || f.name}
                          </div>
                        </td>
                        <td>
                          {alb ? (
                            <a href={alb.url} target="_blank" rel="noreferrer" className="badge" style={{ textDecoration: 'none' }}>
                              {alb.name}
                            </a>
                          ) : (
                            <span style={{ color: 'var(--text-3)' }}>—</span>
                          )}
                        </td>
                        <td className="mono" style={{ whiteSpace: 'nowrap', color: 'var(--text-2)' }}>
                          {fmtBytes(f.size)}
                        </td>
                        <td className="mono" style={{ whiteSpace: 'nowrap', color: 'var(--text-3)', fontSize: 11.5 }}>
                          {fmtUnixTime(f.timestamp)}
                        </td>
                        <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                          <div className="row" style={{ justifyContent: 'flex-end', gap: 5 }}>
                            <button
                              type="button"
                              className="btn btn-xs"
                              aria-label={`Send to Telegram: ${f.original || f.name}`}
                              title="Send this Bunkr file to Telegram (no re-encoding)"
                              onClick={() => setTgTarget(f)}
                            >
                              <Send size={10} aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              className="btn btn-xs"
                              aria-label={`Copy link: ${f.original || f.name}`}
                              onClick={() => void handleCopy(key, f.url)}
                            >
                              {copiedId === key ? <Check size={11} aria-hidden="true" /> : <Copy size={11} aria-hidden="true" />}
                            </button>
                            <a
                              href={f.url}
                              target="_blank"
                              rel="noreferrer"
                              className="btn btn-xs"
                              aria-label={`Open ${f.original || f.name}`}
                            >
                              <ExternalLink size={10} aria-hidden="true" />
                            </a>
                            {f.id ? (
                              <button
                                type="button"
                                className="btn btn-xs btn-danger"
                                aria-label={`Delete ${f.original || f.name}`}
                                onClick={() => setDeleteTarget(f)}
                              >
                                <Trash2 size={10} />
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

          <div className="row-between">
            <span className="mono" style={{ fontSize: 11.5, color: 'var(--text-3)' }}>
              Page {page + 1}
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
                disabled={files.length < 25 || loading}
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
      </Modal>

      <TelegramRecipientModal
        open={Boolean(tgTarget)}
        delivery="telegram"
        titleOverride="Send Bunkr File to Telegram"
        noteText="Fetches directly from Bunkr with zero re-encoding, attaches a 12-frame contact sheet for videos, and sends to everyone selected."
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
