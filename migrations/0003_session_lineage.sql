-- Who could have opened a session, so that removing a member also ends the sessions they opened as somebody else.
--
-- `lineage` is a JSON array of member ids. A session born from a re-join link that ANOTHER member created has that
-- member in its lineage; every link hands on the lineage of the session that created it.
ALTER TABLE sessions ADD COLUMN lineage TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(lineage));

-- Rebuilt because ALTER TABLE cannot add a composite foreign key. Pending invites are dropped: create new ones.
DROP TABLE invites;

-- member_id is set only when the invite re-adds a device of an existing member.
-- created_by is empty when the link comes from recovery, which has no session.
CREATE TABLE invites (
  token_hash TEXT NOT NULL PRIMARY KEY,
  family_id TEXT NOT NULL REFERENCES families (id),
  member_id TEXT,
  created_by TEXT,
  creator_lineage TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(creator_lineage)),
  expires_at TEXT NOT NULL,
  used_at TEXT,
  FOREIGN KEY (family_id, member_id) REFERENCES members (family_id, id),
  FOREIGN KEY (family_id, created_by) REFERENCES members (family_id, id)
) STRICT;

CREATE INDEX invites_family ON invites (family_id);
