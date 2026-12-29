-- Codes sent by email to whoever creates a family or comes back into one (worker/codes.ts). No address is stored: only
-- its HMAC, whose key is a secret of the Worker, as for the codes. The latest code of an address replaces the one before.
CREATE TABLE email_codes (
  email_hash TEXT NOT NULL,
  purpose TEXT NOT NULL CHECK (purpose IN ('create', 'recover')),
  code_hash TEXT NOT NULL,
  -- Wrong ones only.
  attempts INTEGER NOT NULL DEFAULT 0,
  expires_at TEXT NOT NULL,
  PRIMARY KEY (email_hash, purpose)
) STRICT;

-- The email that lets a member back in: that of who created the family. Removing the member deletes it.
CREATE TABLE recovery_emails (
  family_id TEXT NOT NULL,
  member_id TEXT NOT NULL,
  email_hash TEXT NOT NULL,
  PRIMARY KEY (family_id, member_id),
  FOREIGN KEY (family_id, member_id) REFERENCES members (family_id, id)
) STRICT;

CREATE INDEX recovery_emails_hash ON recovery_emails (email_hash);
