-- Unified activity & system event log (auto-pruned after 14 days)
CREATE TABLE IF NOT EXISTS activity_logs (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  level TEXT NOT NULL DEFAULT 'info',
  category TEXT NOT NULL DEFAULT 'system',
  action TEXT NOT NULL,
  message TEXT NOT NULL,
  entity_id TEXT,
  details_json TEXT
);

CREATE INDEX IF NOT EXISTS idx_activity_logs_created ON activity_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_activity_logs_cat_created ON activity_logs(category, created_at DESC);
