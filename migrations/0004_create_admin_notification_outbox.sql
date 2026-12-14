-- Internal admin alerts for submitted requests.
-- No visitor PII, message body, email address, phone number or location coordinates
-- may be stored in this table. The encrypted submission remains the source record.
CREATE TABLE IF NOT EXISTS admin_notification_outbox (
  id TEXT PRIMARY KEY,
  submission_id TEXT NOT NULL,
  event_type TEXT NOT NULL DEFAULT 'new_submission',
  status TEXT NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued', 'sending', 'sent', 'retry', 'failed')),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  created_at INTEGER NOT NULL,
  next_attempt_at INTEGER,
  sent_at INTEGER,
  last_error_code TEXT,
  idempotency_key TEXT NOT NULL UNIQUE,
  FOREIGN KEY (submission_id) REFERENCES submissions(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_admin_outbox_ready
  ON admin_notification_outbox(status, next_attempt_at, created_at);

CREATE INDEX IF NOT EXISTS idx_admin_outbox_submission
  ON admin_notification_outbox(submission_id);

-- Append-only consent/permission changes. Store purpose and channel identifiers,
-- choice, policy version and timestamp only; never store the form's personal data.
CREATE TABLE IF NOT EXISTS consent_events (
  id TEXT PRIMARY KEY,
  submission_id TEXT NOT NULL,
  purpose TEXT NOT NULL
    CHECK (purpose IN ('request_processing', 'request_reply', 'phone_callback', 'email_marketing', 'partner_transfer', 'geolocation')),
  channel TEXT NOT NULL
    CHECK (channel IN ('service', 'phone', 'email', 'partner', 'device_location', 'none')),
  decision TEXT NOT NULL CHECK (decision IN ('granted', 'denied', 'withdrawn')),
  policy_version TEXT NOT NULL,
  captured_at INTEGER NOT NULL,
  evidence_ref TEXT,
  FOREIGN KEY (submission_id) REFERENCES submissions(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_consent_events_submission
  ON consent_events(submission_id, captured_at);

-- Operational status is not a permission. Keep the two concepts separate.
CREATE TABLE IF NOT EXISTS submission_workflow (
  submission_id TEXT PRIMARY KEY,
  status TEXT NOT NULL DEFAULT 'new'
    CHECK (status IN ('new', 'to_process', 'reply_authorized', 'callback_authorized', 'contacted', 'waiting', 'processed', 'no_callback_authorized', 'do_not_solicit', 'archived')),
  updated_at INTEGER NOT NULL,
  updated_by TEXT NOT NULL DEFAULT 'system',
  FOREIGN KEY (submission_id) REFERENCES submissions(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_submission_workflow_status
  ON submission_workflow(status, updated_at);
