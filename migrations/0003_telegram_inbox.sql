-- Squash Video Compressor — Telegram Bot Inbox Staging Table
CREATE TABLE IF NOT EXISTS telegram_inbox (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL DEFAULT 'media',
  chat_id TEXT NOT NULL,
  message_id INTEGER NOT NULL,
  media_group_id TEXT,
  file_id TEXT,
  file_unique_id TEXT,
  source_url TEXT NOT NULL,
  source_type TEXT NOT NULL DEFAULT 'telegram',
  title TEXT NOT NULL,
  custom_name TEXT,
  mime_type TEXT,
  size_bytes INTEGER,
  duration_sec REAL,
  width INTEGER,
  height INTEGER,
  inspection_id TEXT,
  is_duplicate INTEGER NOT NULL DEFAULT 0,
  duplicate_url TEXT,
  status TEXT NOT NULL DEFAULT 'queued',
  job_id TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_tg_inbox_status ON telegram_inbox(status, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_tg_inbox_msg ON telegram_inbox(chat_id, message_id);
