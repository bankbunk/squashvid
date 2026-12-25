-- Two-tier visibility scoping (owner vs shared) for jobs and activity logs.
-- Existing rows default to 'shared' so shared history remains untouched.
ALTER TABLE jobs ADD COLUMN visibility TEXT NOT NULL DEFAULT 'shared';
CREATE INDEX IF NOT EXISTS idx_jobs_visibility_created ON jobs(visibility, created_at DESC);

ALTER TABLE activity_logs ADD COLUMN visibility TEXT NOT NULL DEFAULT 'shared';
CREATE INDEX IF NOT EXISTS idx_activity_logs_vis_created ON activity_logs(visibility, created_at DESC);
