-- Attempts per client in the current fixed window (worker/rate-limit.ts).
-- `key_hash` is the SHA-256 of bucket and client IP: no address is stored in clear.
CREATE TABLE rate_limits (
  key_hash TEXT NOT NULL PRIMARY KEY,
  attempts INTEGER NOT NULL,
  window_ends_at TEXT NOT NULL
) STRICT;

CREATE INDEX rate_limits_window ON rate_limits (window_ends_at);
