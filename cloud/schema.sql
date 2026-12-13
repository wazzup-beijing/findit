CREATE TABLE IF NOT EXISTS cloud_runs (
  owner TEXT NOT NULL, kind TEXT NOT NULL, id TEXT NOT NULL, hash TEXT NOT NULL,
  status TEXT NOT NULL, result TEXT, error TEXT, attempts INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL, retry_at INTEGER,
  PRIMARY KEY(owner,kind,id)
);
CREATE TABLE IF NOT EXISTS cloud_indices (
  owner TEXT NOT NULL, model TEXT NOT NULL, data TEXT NOT NULL,
  PRIMARY KEY(owner,model)
);
CREATE TABLE IF NOT EXISTS cloud_log (
  seq INTEGER PRIMARY KEY AUTOINCREMENT, owner TEXT NOT NULL, kind TEXT NOT NULL,
  operation_id TEXT NOT NULL, event TEXT NOT NULL, at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS cloud_log_owner ON cloud_log(owner,kind,seq);
CREATE TABLE IF NOT EXISTS cloud_daily_usage (day TEXT PRIMARY KEY, used INTEGER NOT NULL);
