-- Public, normalized reference data only. Never store visitor or prospect information here.
CREATE TABLE IF NOT EXISTS network_grid (
  id TEXT PRIMARY KEY,
  operator_code TEXT NOT NULL,
  technology TEXT NOT NULL,
  latitude REAL NOT NULL,
  longitude REAL NOT NULL,
  coverage_level TEXT,
  qos_observations INTEGER NOT NULL DEFAULT 0,
  qos_download_observations INTEGER NOT NULL DEFAULT 0,
  qos_upload_observations INTEGER NOT NULL DEFAULT 0,
  median_download REAL,
  median_upload REAL,
  qos_campaign_year INTEGER,
  source_version TEXT NOT NULL,
  granularity TEXT NOT NULL DEFAULT 'grid_500m',
  method TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_network_grid_location ON network_grid(latitude, longitude);
CREATE INDEX IF NOT EXISTS idx_network_grid_operator_tech ON network_grid(operator_code, technology);
