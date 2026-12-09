import { useEffect, useMemo, useState } from 'react';
import { Check, Loader2, RefreshCw, Send, Settings, Users } from 'lucide-react';
import type { DeliveryMode, TelegramRecipientOption } from '@shared/types.ts';
import { Modal } from './Modal.tsx';

const LAST_RECIPIENTS_KEY = 'squash_last_tg_recipients';

export function formatTelegramRecipientName(u: TelegramRecipientOption): string {
  return u.label || u.firstName || (u.username ? `@${u.username}` : u.isOwner ? 'Owner' : `ID ${u.id}`);
}

export function loadLastTelegramRecipients(): string[] {
  try {
    const raw = window.localStorage.getItem(LAST_RECIPIENTS_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return [];
    return arr.map((x) => String(x || '').trim()).filter((x) => /^\d{5,16}$/.test(x));
  } catch {
    return [];
  }
}

export function saveLastTelegramRecipients(ids: string[]): void {
  try {
    const clean = Array.from(new Set(ids.map((x) => String(x || '').trim()).filter((x) => /^\d{5,16}$/.test(x))));
    if (clean.length > 0) {
      window.localStorage.setItem(LAST_RECIPIENTS_KEY, JSON.stringify(clean));
    }
  } catch {
    /* ignore storage failures */
  }
}

interface TelegramRecipientChecklistProps {
  recipients: TelegramRecipientOption[];
  selectedIds: string[];
  onChange: (next: string[]) => void;
  originSenderIds?: string[];
  sentRecipientIds?: string[];
  disabled?: boolean;
  autoFocusFirst?: boolean;
  onOpenSettings?: () => void;
}

export function TelegramRecipientChecklist({
  recipients,
  selectedIds,
  onChange,
  originSenderIds,
  sentRecipientIds,
  disabled = false,
  autoFocusFirst = false,
  onOpenSettings,
}: TelegramRecipientChecklistProps) {
  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const originSet = useMemo(() => new Set(originSenderIds || []), [originSenderIds]);
  const sentSet = useMemo(() => new Set(sentRecipientIds || []), [sentRecipientIds]);
  const validIds = useMemo(() => new Set(recipients.map((r) => r.id)), [recipients]);

  const lastValid = useMemo(() => {
    const saved = loadLastTelegramRecipients();
    return saved.filter((id) => validIds.has(id));
  }, [validIds]);

  const validOriginSenders = useMemo(
    () => Array.from(originSet).filter((id) => validIds.has(id)),
    [originSet, validIds],
  );

  const toggle = (id: string) => {
    if (disabled) return;
    if (selectedSet.has(id)) {
      onChange(selectedIds.filter((x) => x !== id));
    } else {
      onChange([...selectedIds, id]);
    }
  };

  if (recipients.length === 0) {
    return (
      <div className="alert warn" style={{ alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
        <span style={{ fontSize: 12 }}>
          No Telegram accounts are configured yet. Connect your bot or add accounts in Settings first.
        </span>
        {onOpenSettings ? (
          <button type="button" className="btn btn-xs" onClick={onOpenSettings}>
            <Settings size={11} /> Settings
          </button>
        ) : null}
      </div>
    );
  }

  const allSelected = recipients.length > 0 && recipients.every((r) => selectedSet.has(r.id));
  const lastPreviewNames = lastValid
    .map((id) => recipients.find((r) => r.id === id))
    .filter((r): r is TelegramRecipientOption => Boolean(r))
    .map(formatTelegramRecipientName);

  return (
    <div className="stack-sm">
      <div className="tg-rec-bar">
        <div className="row-wrap" style={{ gap: 5 }}>
          <button
            type="button"
            className="btn btn-xs"
            disabled={disabled || allSelected}
            onClick={() => onChange(recipients.map((r) => r.id))}
          >
            <Users size={11} /> All ({recipients.length})
          </button>
          <button
            type="button"
            className="btn btn-xs"
            disabled={disabled || selectedIds.length === 0}
            onClick={() => onChange([])}
          >
            Clear
          </button>
          {validOriginSenders.length > 0 ? (
            <button
              type="button"
              className="btn btn-xs"
              disabled={disabled}
              onClick={() => onChange(validOriginSenders)}
              title="Select whoever forwarded the inbox item(s)"
            >
              Original sender{validOriginSenders.length > 1 ? 's' : ''}
            </button>
          ) : null}
          {lastValid.length > 0 ? (
            <button
              type="button"
              className="btn btn-xs"
              disabled={disabled}
              onClick={() => onChange(lastValid)}
              title={`Fill previous selection: ${lastPreviewNames.join(', ')}`}
            >
              Last: {lastPreviewNames.length <= 2 ? lastPreviewNames.join(', ') : `${lastPreviewNames.length} users`}
            </button>
          ) : null}
        </div>
        <span className={`badge ${selectedIds.length > 0 ? 'cyan' : ''}`}>
          {selectedIds.length} / {recipients.length} selected
        </span>
      </div>

      <div className="tg-rec-list" role="group" aria-label="Telegram recipients">
        {recipients.map((u, idx) => {
          const checked = selectedSet.has(u.id);
          const display = formatTelegramRecipientName(u);
          const subParts: string[] = [];
          if (u.label && u.firstName && u.firstName.toLowerCase() !== u.label.toLowerCase()) {
            subParts.push(u.firstName);
          }
          if (u.username && !display.includes(`@${u.username}`)) {
            subParts.push(`@${u.username}`);
          }
          subParts.push(u.id);
          return (
            <label
              key={u.id}
              className={`tg-rec-row${checked ? ' is-selected' : ''}${disabled ? ' is-disabled' : ''}`}
            >
              <input
                type="checkbox"
                checked={checked}
                disabled={disabled}
                autoFocus={autoFocusFirst && idx === 0}
                onChange={() => toggle(u.id)}
              />
              <div className="tg-rec-info">
                <div className="row-wrap" style={{ gap: 5 }}>
                  <span className="tg-rec-name">{display}</span>
                  {u.isOwner ? <span className="badge green">owner</span> : null}
                  {originSet.has(u.id) ? <span className="badge cyan">sender</span> : null}
                  {sentSet.has(u.id) ? (
                    <span className="badge" title="Already delivered to this account">sent</span>
                  ) : null}
                </div>
                <div className="tg-rec-sub mono">{subParts.join(' · ')}</div>
              </div>
              <span className="tg-rec-check" aria-hidden="true">
                {checked ? <Check size={13} /> : null}
              </span>
            </label>
          );
        })}
      </div>
    </div>
  );
}

interface TelegramRecipientModalProps {
  open: boolean;
  delivery: DeliveryMode;
  titleOverride?: string;
  noteText?: string;
  summaryText?: string;
  confirmVerb?: string;
  recipients: TelegramRecipientOption[];
  originSenderIds?: string[];
  sentRecipientIds?: string[];
  initialSelectedIds?: string[];
  submitting?: boolean;
  refreshing?: boolean;
  onRefreshRecipients?: () => void;
  onOpenSettings?: () => void;
  onClose: () => void;
  onConfirm: (recipientIds: string[]) => void;
}

export function TelegramRecipientModal({
  open,
  delivery,
  titleOverride,
  noteText,
  summaryText,
  confirmVerb = 'Start & Send',
  recipients,
  originSenderIds,
  sentRecipientIds,
  initialSelectedIds,
  submitting = false,
  refreshing = false,
  onRefreshRecipients,
  onOpenSettings,
  onClose,
  onConfirm,
}: TelegramRecipientModalProps) {
  const [selected, setSelected] = useState<string[]>([]);

  // Reset to empty (or explicit initialSelectedIds when editing an active job's recipients) on open
  useEffect(() => {
    if (open) {
      setSelected(Array.isArray(initialSelectedIds) && initialSelectedIds.length > 0 ? [...initialSelectedIds] : []);
    }
  }, [open, initialSelectedIds]);

  const selectedNames = useMemo(
    () =>
      selected
        .map((id) => recipients.find((r) => r.id === id))
        .filter((r): r is TelegramRecipientOption => Boolean(r))
        .map(formatTelegramRecipientName),
    [selected, recipients],
  );

  const destLabel = delivery === 'both' ? 'Bunkr + Telegram' : 'Telegram only';
  const confirmLabel =
    submitting
      ? 'Dispatching…'
      : selected.length === 0
        ? 'Choose recipient(s)'
        : selected.length === 1 && selectedNames[0]
          ? `${confirmVerb} → ${selectedNames[0].slice(0, 22)}`
          : `${confirmVerb} to ${selected.length} Users`;

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!submitting) onClose();
      }}
      title={titleOverride || `Send to Telegram (${destLabel})`}
      footer={
        <>
          {onRefreshRecipients ? (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              style={{ marginRight: 'auto' }}
              disabled={submitting || refreshing}
              onClick={onRefreshRecipients}
              title="Refresh allowed Telegram accounts & labels"
            >
              <RefreshCw size={12} className={refreshing ? 'spin' : ''} />
              Refresh
            </button>
          ) : null}
          <button
            type="button"
            className="btn"
            disabled={submitting}
            autoFocus={recipients.length === 0}
            onClick={onClose}
          >
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={submitting || selected.length === 0}
            onClick={() => {
              if (selected.length === 0) return;
              saveLastTelegramRecipients(selected);
              onConfirm(selected);
            }}
          >
            {submitting ? <Loader2 size={13} className="spin" /> : <Send size={13} />}
            {confirmLabel}
          </button>
        </>
      }
    >
      <div className="stack-md">
        <div style={{ fontSize: 12, color: 'var(--text-2)', lineHeight: 1.45 }}>
          {summaryText ? <strong style={{ color: 'var(--text-1)' }}>{summaryText}</strong> : null}
          {summaryText ? ' · ' : null}
          {noteText ||
            'Pick one or more Telegram accounts to receive the output. Uploads once and copies instantly to everyone selected (no forwarded header).'}
        </div>

        <TelegramRecipientChecklist
          recipients={recipients}
          selectedIds={selected}
          onChange={setSelected}
          originSenderIds={originSenderIds}
          sentRecipientIds={sentRecipientIds}
          disabled={submitting}
          autoFocusFirst={open && recipients.length > 0}
          onOpenSettings={
            onOpenSettings
              ? () => {
                  onClose();
                  onOpenSettings();
                }
              : undefined
          }
        />

        {recipients.length > 0 && onOpenSettings ? (
          <div className="row-between" style={{ fontSize: 11, color: 'var(--text-3)' }}>
            <span>Need to add or rename an account?</span>
            <button
              type="button"
              className="btn btn-xs btn-ghost"
              onClick={() => {
                onClose();
                onOpenSettings();
              }}
            >
              <Settings size={10} /> Manage in Settings
            </button>
          </div>
        ) : null}
      </div>
    </Modal>
  );
}
