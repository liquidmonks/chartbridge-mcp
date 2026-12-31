-- ChartBridge MCP local cache schema (SQLite, v2 with multi-profile scoping).
-- Lives only on the user's machine. Payloads are AES-256-GCM sealed when cache encryption
-- is enabled (default). No plaintext clinical dates or full-text index are stored, so
-- ordering and search happen in memory after decryption.

CREATE TABLE IF NOT EXISTS meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS records (
  profile     TEXT    NOT NULL DEFAULT 'default',
  id          TEXT    NOT NULL,
  source      TEXT    NOT NULL CHECK (source IN ('epic-fhir', 'google-health', 'pharmacy')),
  category    TEXT    NOT NULL CHECK (category IN ('patient', 'allergy', 'medication', 'condition', 'immunization', 'vital', 'note')),
  payload     TEXT    NOT NULL,
  encrypted   INTEGER NOT NULL DEFAULT 1 CHECK (encrypted IN (0, 1)),
  fetched_at  TEXT    NOT NULL,
  expires_at  INTEGER NOT NULL,
  PRIMARY KEY (profile, source, category, id)
);

CREATE INDEX IF NOT EXISTS idx_records_category         ON records (category);
CREATE INDEX IF NOT EXISTS idx_records_profile_category ON records (profile, category);
CREATE INDEX IF NOT EXISTS idx_records_expires          ON records (expires_at);

CREATE TABLE IF NOT EXISTS sync_state (
  profile         TEXT NOT NULL DEFAULT 'default',
  source          TEXT NOT NULL,
  last_sync_at    TEXT NOT NULL,
  granted_scopes  TEXT NOT NULL DEFAULT '[]',
  warnings        TEXT NOT NULL DEFAULT '[]',
  PRIMARY KEY (profile, source)
);
