-- Encrypted transient payloads for runner fetch (AES-256-GCM blobs; wiped after completion)
CREATE TABLE IF NOT EXISTS job_payloads (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  payload_enc TEXT NOT NULL,
  fetch_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
