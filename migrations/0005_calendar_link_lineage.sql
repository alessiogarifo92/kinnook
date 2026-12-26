-- Lineage (0003) of the session that created the calendar link of a member, so that removing somebody also turns off
-- the links they created as somebody else. Inviters (0004) are not needed: a link lasts as long as its session would.
ALTER TABLE members ADD COLUMN ics_token_lineage TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(ics_token_lineage));

-- Nobody knows where the links created before come from: create new ones.
UPDATE members SET ics_token_hash = NULL;

-- Lists the series without reading the past events, nor the series that ended long ago.
CREATE INDEX events_series ON events (family_id, repeat_until) WHERE repeat IS NOT NULL;
