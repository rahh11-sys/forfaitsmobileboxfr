-- Encrypted storage: no personal fields are stored in plaintext.
CREATE TABLE IF NOT EXISTS submissions (
  id TEXT PRIMARY KEY,
  encrypted_data TEXT NOT NULL,
  iv TEXT NOT NULL,
  key_version TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  email_reply INTEGER NOT NULL DEFAULT 0,
  phone_call INTEGER NOT NULL DEFAULT 0,
  other_contact INTEGER NOT NULL DEFAULT 0,
  marketing_opt_in INTEGER NOT NULL DEFAULT 0,
  partner_transfer INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_submissions_created_at ON submissions(created_at);

-- Separate, encrypted contactable-prospect register. Rows are created only
-- when at least one contact channel or marketing purpose is explicitly opted in.
CREATE TABLE IF NOT EXISTS prospects (
  id TEXT PRIMARY KEY,
  encrypted_data TEXT NOT NULL,
  iv TEXT NOT NULL,
  key_version TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  email_reply INTEGER NOT NULL DEFAULT 0,
  phone_call INTEGER NOT NULL DEFAULT 0,
  other_contact INTEGER NOT NULL DEFAULT 0,
  marketing_opt_in INTEGER NOT NULL DEFAULT 0,
  partner_transfer INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_prospects_created_at ON prospects(created_at);

-- Minimal export audit trail: no email, address, IP or exported content.
CREATE TABLE IF NOT EXISTS audit_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_type TEXT NOT NULL,
  record_count INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_events_created_at ON audit_events(created_at);
