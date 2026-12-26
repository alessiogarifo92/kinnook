-- Finds out when a form was opened before somebody else changed what it shows, so that saving it does not undo that
-- change (worker/lib/version.ts).
--
-- `version` grows by one at every change. `last_save` is the id of the form that made the last one, so that the same form
-- can be sent again when its answer was lost; an expense or a recipe just added has its own id there. What was saved
-- before this migration has none: it can be changed, but its first version cannot be sent again.
ALTER TABLE expenses ADD COLUMN version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE expenses ADD COLUMN last_save TEXT;
ALTER TABLE events ADD COLUMN version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE events ADD COLUMN last_save TEXT;
ALTER TABLE recipes ADD COLUMN version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE recipes ADD COLUMN last_save TEXT;
