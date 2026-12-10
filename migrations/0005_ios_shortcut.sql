CREATE TABLE device_credentials (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  prefix TEXT NOT NULL,
  scope TEXT NOT NULL CHECK (scope = 'imports:create'),
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  last_used_at TEXT,
  revoked_at TEXT
);
CREATE INDEX device_credentials_by_owner ON device_credentials (user_id, created_at DESC);

CREATE TABLE ios_capture_rate_limits (
  actor TEXT PRIMARY KEY NOT NULL,
  bucket INTEGER NOT NULL,
  attempts INTEGER NOT NULL
);

ALTER TABLE transactions ADD COLUMN canonical_fingerprint TEXT;
ALTER TABLE transactions ADD COLUMN capture_request_key TEXT;
CREATE UNIQUE INDEX transactions_by_canonical_fingerprint ON transactions (user_id, canonical_fingerprint);
CREATE UNIQUE INDEX transactions_by_capture_request ON transactions (user_id, capture_request_key);
