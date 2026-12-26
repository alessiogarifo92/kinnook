-- Full MVP schema (docs/architecture.md, data model plus review amendments).
--
-- Family isolation: every table a family owns is keyed by (family_id, id), and every reference is a
-- composite foreign key that includes family_id, so a row cannot point to another family's parent.
-- The composite key also lets clients generate ids without clashing with, or probing, other families.
--
-- Timestamps (*_at) are UTC ISO-8601. Dates (YYYY-MM-DD) and times (HH:MM) are local wall time in
-- families.timezone; `x IS date(x)` accepts NULL and rejects anything that is not a real, normalized date.

CREATE TABLE families (
  id TEXT NOT NULL PRIMARY KEY,
  name TEXT NOT NULL,
  currency TEXT NOT NULL DEFAULT 'EUR',
  timezone TEXT NOT NULL DEFAULT 'Europe/Rome'
) STRICT;

CREATE TABLE members (
  family_id TEXT NOT NULL REFERENCES families (id),
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  color TEXT NOT NULL,
  ics_token_hash TEXT UNIQUE,
  removed_at TEXT,
  PRIMARY KEY (family_id, id)
) STRICT;

CREATE TABLE sessions (
  token_hash TEXT NOT NULL PRIMARY KEY,
  family_id TEXT NOT NULL,
  member_id TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  FOREIGN KEY (family_id, member_id) REFERENCES members (family_id, id)
) STRICT;

CREATE INDEX sessions_member ON sessions (family_id, member_id);

-- member_id is set only when the invite re-adds a device of an existing member.
CREATE TABLE invites (
  token_hash TEXT NOT NULL PRIMARY KEY,
  family_id TEXT NOT NULL REFERENCES families (id),
  member_id TEXT,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  FOREIGN KEY (family_id, member_id) REFERENCES members (family_id, id)
) STRICT;

CREATE TABLE items (
  family_id TEXT NOT NULL,
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  qty TEXT,
  aisle TEXT,
  added_by TEXT NOT NULL,
  done_at TEXT,
  deleted_at TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (family_id, id),
  FOREIGN KEY (family_id, added_by) REFERENCES members (family_id, id)
) STRICT;

CREATE INDEX items_active ON items (family_id, done_at) WHERE deleted_at IS NULL;

CREATE TABLE events (
  family_id TEXT NOT NULL REFERENCES families (id),
  id TEXT NOT NULL,
  title TEXT NOT NULL,
  date TEXT NOT NULL CHECK (date IS date(date)),
  time TEXT CHECK (time IS strftime('%H:%M', time)),
  end_date TEXT NOT NULL CHECK (end_date IS date(end_date)),
  end_time TEXT CHECK (end_time IS strftime('%H:%M', end_time)),
  all_day INTEGER NOT NULL DEFAULT 0 CHECK (all_day IN (0, 1)),
  repeat TEXT CHECK (repeat IN ('daily', 'weekly', 'monthly', 'yearly')),
  repeat_until TEXT CHECK (repeat_until IS date(repeat_until)),
  place TEXT,
  PRIMARY KEY (family_id, id),
  CHECK (all_day = (time IS NULL)),
  CHECK (all_day = 0 OR end_time IS NULL),
  CHECK (end_date > date OR (end_date = date AND (end_time IS NULL OR end_time >= time))),
  CHECK (repeat_until IS NULL OR repeat IS NOT NULL)
) STRICT;

CREATE INDEX events_date ON events (family_id, date);

CREATE TABLE event_members (
  family_id TEXT NOT NULL,
  event_id TEXT NOT NULL,
  member_id TEXT NOT NULL,
  PRIMARY KEY (family_id, event_id, member_id),
  FOREIGN KEY (family_id, event_id) REFERENCES events (family_id, id) ON DELETE CASCADE,
  FOREIGN KEY (family_id, member_id) REFERENCES members (family_id, id)
) STRICT;

-- Cancelled occurrences of a repeating event (EXDATE).
CREATE TABLE event_exceptions (
  family_id TEXT NOT NULL,
  event_id TEXT NOT NULL,
  date TEXT NOT NULL CHECK (date IS date(date)),
  PRIMARY KEY (family_id, event_id, date),
  FOREIGN KEY (family_id, event_id) REFERENCES events (family_id, id) ON DELETE CASCADE
) STRICT;

CREATE TABLE expenses (
  family_id TEXT NOT NULL,
  id TEXT NOT NULL,
  title TEXT NOT NULL,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  category TEXT,
  paid_by TEXT NOT NULL,
  date TEXT NOT NULL CHECK (date IS date(date)),
  kind TEXT NOT NULL CHECK (kind IN ('expense', 'settlement')),
  deleted_at TEXT,
  PRIMARY KEY (family_id, id),
  FOREIGN KEY (family_id, paid_by) REFERENCES members (family_id, id)
) STRICT;

CREATE INDEX expenses_active ON expenses (family_id, date) WHERE deleted_at IS NULL;

-- The shares of an expense add up to its amount_cents; the API enforces it, SQLite cannot.
CREATE TABLE expense_shares (
  family_id TEXT NOT NULL,
  expense_id TEXT NOT NULL,
  member_id TEXT NOT NULL,
  cents INTEGER NOT NULL CHECK (cents >= 0),
  PRIMARY KEY (family_id, expense_id, member_id),
  FOREIGN KEY (family_id, expense_id) REFERENCES expenses (family_id, id) ON DELETE CASCADE,
  FOREIGN KEY (family_id, member_id) REFERENCES members (family_id, id)
) STRICT;

CREATE TABLE recipes (
  family_id TEXT NOT NULL,
  id TEXT NOT NULL,
  title TEXT NOT NULL,
  servings INTEGER CHECK (servings > 0),
  steps TEXT NOT NULL DEFAULT '',
  created_by TEXT NOT NULL,
  deleted_at TEXT,
  PRIMARY KEY (family_id, id),
  FOREIGN KEY (family_id, created_by) REFERENCES members (family_id, id)
) STRICT;

CREATE TABLE ingredients (
  family_id TEXT NOT NULL,
  recipe_id TEXT NOT NULL,
  position INTEGER NOT NULL,
  name TEXT NOT NULL,
  qty TEXT,
  PRIMARY KEY (family_id, recipe_id, position),
  FOREIGN KEY (family_id, recipe_id) REFERENCES recipes (family_id, id) ON DELETE CASCADE
) STRICT;
