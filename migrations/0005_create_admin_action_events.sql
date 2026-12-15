-- Append-only administrative workflow history. No visitor contact details are stored here.
CREATE TABLE IF NOT EXISTS admin_action_events (
  id TEXT PRIMARY KEY,
  submission_id TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('status_changed')),
  from_status TEXT,
  to_status TEXT NOT NULL,
  actor TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (submission_id) REFERENCES submissions(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_admin_action_events_submission
  ON admin_action_events(submission_id, created_at);
