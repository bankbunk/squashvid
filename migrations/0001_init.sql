-- Squash (Video Compressor) D1 Schema

CREATE TABLE IF NOT EXISTS auth_meta (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  session_version INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL
);

INSERT OR IGNORE INTO auth_meta (id, session_version, updated_at)
VALUES (1, 1, datetime('now'));

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS presets (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  badge TEXT NOT NULL DEFAULT 'Custom',
  config_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS inspections (
  id TEXT PRIMARY KEY,
  source_url TEXT NOT NULL,
  source_type TEXT NOT NULL,
  title TEXT,
  status TEXT NOT NULL DEFAULT 'queued',
  gh_run_id INTEGER,
  files_json TEXT,
  torrent_b64 TEXT,
  total_size_bytes INTEGER,
  error_message TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_inspections_created ON inspections(created_at DESC);

CREATE TABLE IF NOT EXISTS jobs (
  id TEXT PRIMARY KEY,
  batch_id TEXT,
  title TEXT NOT NULL,
  source_url TEXT NOT NULL,
  source_url_hash TEXT NOT NULL,
  source_type TEXT NOT NULL DEFAULT 'direct',
  status TEXT NOT NULL DEFAULT 'queued',
  stage_label TEXT NOT NULL DEFAULT 'Queued',
  progress_pct REAL NOT NULL DEFAULT 0,
  speed_text TEXT,
  eta_sec INTEGER,
  current_file_index INTEGER NOT NULL DEFAULT 0,
  total_files_count INTEGER NOT NULL DEFAULT 1,
  preset_id TEXT NOT NULL,
  preset_name TEXT NOT NULL,
  config_json TEXT NOT NULL,
  album_id TEXT,
  album_name TEXT,
  album_url TEXT,
  selected_files TEXT,
  inspection_id TEXT,
  disk_cleaned INTEGER NOT NULL DEFAULT 0,
  runner_cores INTEGER,
  input_size_bytes INTEGER,
  output_size_bytes INTEGER,
  duration_sec REAL,
  input_info_json TEXT,
  output_info_json TEXT,
  probe_est_json TEXT,
  destination TEXT NOT NULL DEFAULT 'bunkr',
  release_tag TEXT,
  gh_run_id INTEGER,
  gh_run_url TEXT,
  gh_job_started_at TEXT,
  gh_duration_sec INTEGER,
  log_purged INTEGER NOT NULL DEFAULT 0,
  error_message TEXT,
  warnings_json TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  completed_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_jobs_created ON jobs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_jobs_status ON jobs(status);
CREATE INDEX IF NOT EXISTS idx_jobs_url_hash ON jobs(source_url_hash);
CREATE INDEX IF NOT EXISTS idx_jobs_batch ON jobs(batch_id);

CREATE TABLE IF NOT EXISTS job_files (
  id TEXT PRIMARY KEY,
  job_id TEXT NOT NULL,
  file_name TEXT NOT NULL,
  original_name TEXT,
  input_size_bytes INTEGER,
  output_size_bytes INTEGER,
  duration_sec REAL,
  url TEXT NOT NULL,
  album_url TEXT,
  destination TEXT NOT NULL DEFAULT 'bunkr',
  part_index INTEGER NOT NULL DEFAULT 1,
  part_total INTEGER NOT NULL DEFAULT 1,
  skipped_reencode INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_job_files_job_id ON job_files(job_id);
