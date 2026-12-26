-- Who brought a new person in, so that nobody can hide behind a guest they invited themselves.
--
-- `inviters` is a JSON array of member ids: who invited the person of this session, who had invited that member, and so
-- on. Removing one of them does not end the session. The ids move into the lineage (0003) only when the session creates
-- a re-join link for ANOTHER member. Sessions opened before this migration name nobody.
ALTER TABLE sessions ADD COLUMN inviters TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(inviters));

-- `inviters` of the session that created the link.
ALTER TABLE invites ADD COLUMN creator_inviters TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(creator_inviters));
