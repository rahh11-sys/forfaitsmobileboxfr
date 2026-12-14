CREATE TABLE IF NOT EXISTS leads (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT,
  request_type TEXT NOT NULL,
  street TEXT,
  address_extra TEXT,
  postal_code TEXT NOT NULL,
  city TEXT NOT NULL,
  pto TEXT,
  operator TEXT,
  message TEXT,
  consent_at TEXT NOT NULL,
  source_path TEXT NOT NULL DEFAULT '/',
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_leads_created_at ON leads(created_at);
CREATE INDEX IF NOT EXISTS idx_leads_email ON leads(email);

CREATE TABLE IF NOT EXISTS submission_limits (
  email_hash TEXT PRIMARY KEY,
  window_start INTEGER NOT NULL,
  submission_count INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_submission_limits_window ON submission_limits(window_start);
