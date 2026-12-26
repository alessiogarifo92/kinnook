import type { FeedEvent } from './ics.ts'
import { isDate } from './lib/dates.ts'
import { apiError } from './lib/errors.ts'
import { occurrenceDates, type Schedule } from './lib/recurrence.ts'
import type { Basis } from './lib/version.ts'

/** What a member writes. `time` is null when the event lasts all day; `memberIds` has no duplicates. */
export type EventInput = Schedule & { title: string; time: string | null; memberIds: string[] }

/** One day on which an event happens. The client type is `Occurrence` in src/sections/calendar/events.ts. */
export type Occurrence = {
  eventId: string
  date: string
  title: string
  time: string | null
  repeats: boolean
  memberIds: string[]
}

// Far enough for a grandparent's birthday; anything else is a year typed halfway.
const FIRST_DATE = '1900-01-01'
const LAST_DATE = '2199-12-31'

export const isEventDate = (value: unknown): value is string =>
  typeof value === 'string' && isDate(value) && value >= FIRST_DATE && value <= LAST_DATE

type EventRow = Schedule & { id: string; version: number; title: string; time: string | null; memberIds: string }

const COLUMNS = `e.id, e.version, e.title, e.date, e.time, e.repeat, e.repeat_until AS repeatUntil,
  (SELECT json_group_array(member_id) FROM event_members WHERE family_id = e.family_id AND event_id = e.id) AS memberIds`
const CANCELLED =
  '(SELECT json_group_array(date ORDER BY date) FROM event_exceptions WHERE family_id = e.family_id AND event_id = e.id)'

/**
 * SQL subquery: the events of the family ?1 that may happen between ?2 and ?3. Events that do not repeat are found by
 * date and series apart, so that the query does not read all the past. The `+` keeps SQLite
 * from looking for the series by date, which would.
 */
export const SHOWN_EVENTS = `(
  SELECT * FROM events WHERE family_id = ?1 AND repeat IS NULL AND date BETWEEN ?2 AND ?3
  UNION ALL SELECT * FROM events WHERE family_id = ?1 AND repeat IS NOT NULL AND repeat_until IS NULL AND +date <= ?3
  UNION ALL SELECT * FROM events WHERE family_id = ?1 AND repeat IS NOT NULL AND repeat_until >= ?2 AND date <= ?3
)`

/**
 * What happens in a family between two days, both included, in the order to show it. Dates and times are local to the
 * family. For a single day pass it twice.
 */
export async function loadOccurrences(db: D1Database, familyId: string, from: string, to: string): Promise<Occurrence[]> {
  const { results } = await db
    .prepare(`SELECT ${COLUMNS}, ${CANCELLED} AS cancelled FROM ${SHOWN_EVENTS} e`)
    .bind(familyId, from, to)
    .all<EventRow & { cancelled: string }>()

  return results
    .flatMap((row) => {
      const cancelled = JSON.parse(row.cancelled) as string[]
      const memberIds = JSON.parse(row.memberIds) as string[]
      return occurrenceDates(row, from, to)
        .filter((date) => !cancelled.includes(date))
        .map((date) => ({ eventId: row.id, date, title: row.title, time: row.time, repeats: row.repeat !== null, memberIds }))
    })
    .sort((a, b) => sortKey(a).localeCompare(sortKey(b), 'it'))
}

/** All-day events come before the first time of the day. */
const sortKey = ({ date, time, title }: Occurrence) => `${date} ${time ?? '00:00'} ${time === null ? 0 : 1} ${title}`

const toEvent = (row: EventRow) => ({ ...row, memberIds: JSON.parse(row.memberIds) as string[] })

/** An event with all its occurrences. */
export async function loadEvent(db: D1Database, familyId: string, id: string) {
  const row = await db.prepare(`SELECT ${COLUMNS} FROM events e WHERE e.family_id = ? AND e.id = ?`).bind(familyId, id).first<EventRow>()
  if (!row) throw apiError(404, 'event_not_found')
  return toEvent(row)
}

/** The event that happens on a day. A day that is cancelled, or on which it never happens, is a 404. */
export async function loadEventOn(db: D1Database, familyId: string, id: string, date: string) {
  if (!isEventDate(date)) throw apiError(404, 'event_not_found')
  const row = await db
    .prepare(
      `SELECT ${COLUMNS} FROM events e
       WHERE e.family_id = ?1 AND e.id = ?2
         AND NOT EXISTS (SELECT 1 FROM event_exceptions WHERE family_id = ?1 AND event_id = ?2 AND date = ?3)`,
    )
    .bind(familyId, id, date)
    .first<EventRow>()
  if (!row || occurrenceDates(row, date, date).length === 0) throw apiError(404, 'event_not_found')
  return toEvent(row)
}

/** The events of a family for its calendar feed, without what ended more than a year ago. */
export async function loadFeedEvents(db: D1Database, familyId: string, now: Date): Promise<FeedEvent[]> {
  // Only compared: it may be a 29 February that does not exist.
  const aYearAgo = `${now.getUTCFullYear() - 1}${now.toISOString().slice(4, 10)}`
  const { results } = await db
    .prepare(
      `SELECT e.id, e.title, e.date, e.time, e.repeat, e.repeat_until AS repeatUntil, ${CANCELLED} AS cancelled,
         (SELECT json_group_array(m.name ORDER BY m.rowid)
          FROM event_members em JOIN members m ON m.family_id = em.family_id AND m.id = em.member_id
          WHERE em.family_id = e.family_id AND em.event_id = e.id) AS who
       FROM ${SHOWN_EVENTS} e ORDER BY e.date, e.id`,
    )
    .bind(familyId, aYearAgo, LAST_DATE)
    .all<Schedule & { id: string; title: string; time: string | null; cancelled: string; who: string }>()
  return results.map((row) => ({
    ...row,
    cancelled: JSON.parse(row.cancelled) as string[],
    who: JSON.parse(row.who) as string[],
  }))
}

/** SQL condition: everybody in the JSON array ?3 is an active member of the family ?1. */
const MEMBERS_ACTIVE = `(SELECT count(*) FROM members
  WHERE family_id = ?1 AND removed_at IS NULL AND id IN (SELECT value FROM json_each(?3))) = json_array_length(?3)`

/** Links the members of the JSON array ?3 to the event ?2, only if it has been saved by the form ?4 and has nobody yet. */
const linkMembers = (db: D1Database, familyId: string, id: string, members: string, saveId = id) =>
  db
    .prepare(
      `INSERT INTO event_members (family_id, event_id, member_id)
       SELECT e.family_id, e.id, chosen.value FROM events e, json_each(?3) chosen
       WHERE e.family_id = ?1 AND e.id = ?2 AND e.last_save = ?4 AND ${MEMBERS_ACTIVE}
         AND NOT EXISTS (SELECT 1 FROM event_members WHERE family_id = ?1 AND event_id = ?2)`,
    )
    .bind(familyId, id, members, saveId)

// Events have no length yet, so end_date is always the start.
const INSERT_EVENT = `INSERT INTO events (family_id, id, title, date, time, end_date, all_day, repeat, repeat_until, last_save)
  SELECT ?1, ?2, ?4, ?5, ?6, ?5, ?6 IS NULL, ?7, ?8, ?2 WHERE ${MEMBERS_ACTIVE}`

/**
 * Adds an event. When the id is there already the same form is sent again, maybe with a correction: it is saved, but not
 * over what somebody has made of the event since.
 */
export async function createEvent(db: D1Database, familyId: string, id: string, input: EventInput) {
  const { title, date, time, repeat, repeatUntil } = input
  const members = JSON.stringify(input.memberIds)
  const [created] = await db.batch([
    db.prepare(`${INSERT_EVENT} ON CONFLICT DO NOTHING`).bind(familyId, id, members, title, date, time, repeat, repeatUntil),
    linkMembers(db, familyId, id, members),
  ])
  if (created!.meta.changes === 0) await updateEvent(db, familyId, id, input, { version: null, saveId: id })
}

/**
 * Changes every occurrence. When a daily or weekly series is moved, its cancelled days move with it. When any other is
 * moved, or the rhythm changes, no day corresponds to them any more: they are forgotten, and the form says so.
 */
export async function updateEvent(db: D1Database, familyId: string, id: string, input: EventInput, basis: Basis) {
  const { title, date, time, repeat, repeatUntil } = input
  const members = JSON.stringify(input.memberIds)
  // Every statement has the same conditions, so that either all of them change something or none does.
  const start = [familyId, id, members, basis.version, basis.saveId] as const
  const stored = 'FROM events WHERE family_id = ?1 AND id = ?2 AND (version = ?4 OR last_save = ?5)'
  const moved = `family_id = ?1 AND event_id = ?2 AND ${MEMBERS_ACTIVE} AND EXISTS (SELECT 1 ${stored} AND date <> ?6)`
  const [, , , updated] = await db.batch([
    db
      .prepare(
        `DELETE FROM event_exceptions WHERE family_id = ?1 AND event_id = ?2 AND ${MEMBERS_ACTIVE} AND EXISTS (
           SELECT 1 ${stored} AND (repeat IS NOT ?7 OR (date <> ?6 AND repeat NOT IN ('daily', 'weekly')))
         )`,
      )
      .bind(...start, date, repeat),
    // Two steps, by way of a far future: in one, a day could land on another that has not moved yet, which is an error.
    db.prepare(`UPDATE event_exceptions SET date = date(date, '+1000000 days') WHERE ${moved}`).bind(...start, date),
    db
      .prepare(
        `UPDATE event_exceptions
         SET date = date(date, '-1000000 days', (SELECT CAST(julianday(?6) - julianday(date) AS INTEGER) ${stored}) || ' days')
         WHERE ${moved}`,
      )
      .bind(...start, date),
    db
      .prepare(
        `UPDATE events SET title = ?6, date = ?7, time = ?8, end_date = ?7, end_time = NULL, all_day = ?8 IS NULL,
           repeat = ?9, repeat_until = ?10, version = version + 1, last_save = ?5
         WHERE family_id = ?1 AND id = ?2 AND (version = ?4 OR last_save = ?5) AND ${MEMBERS_ACTIVE}`,
      )
      .bind(...start, title, date, time, repeat, repeatUntil),
    // From here on the event has a new version, and its last change is the one of this form.
    db
      .prepare(
        `DELETE FROM event_members WHERE family_id = ?1 AND event_id = ?2 AND ${MEMBERS_ACTIVE}
           AND EXISTS (SELECT 1 FROM events WHERE family_id = ?1 AND id = ?2 AND last_save = ?4)`,
      )
      .bind(familyId, id, members, basis.saveId),
    linkMembers(db, familyId, id, members, basis.saveId),
  ])
  if (updated!.meta.changes === 0) throw await refusal(db, familyId, id, basis)
}

export async function deleteEvent(db: D1Database, familyId: string, id: string) {
  const { meta } = await db.prepare('DELETE FROM events WHERE family_id = ? AND id = ?').bind(familyId, id).run()
  if (meta.changes === 0) throw apiError(404, 'event_not_found')
}

/** Cancels one occurrence of a repeating event. */
export async function cancelOccurrence(db: D1Database, familyId: string, id: string, date: string) {
  await loadEventOn(db, familyId, id, date)
  const { meta } = await db
    .prepare(
      `INSERT INTO event_exceptions (family_id, event_id, date)
       SELECT family_id, id, ?3 FROM events WHERE family_id = ?1 AND id = ?2 AND repeat IS NOT NULL
       ON CONFLICT DO NOTHING`,
    )
    .bind(familyId, id, date)
    .run()
  if (meta.changes === 0) throw apiError(404, 'event_not_found')
}

/**
 * Changes one occurrence of a repeating event: a new event that does not repeat takes its place, and the day is
 * cancelled in the series. Either both are saved or neither. Returns the id of the new event, which is the one of the form:
 * when it is there already the same form is sent again, maybe with a correction, and changes it. The series does not get a
 * new version, so that two people can change two days of it.
 */
export async function replaceOccurrence(
  db: D1Database,
  familyId: string,
  seriesId: string,
  day: string,
  input: EventInput,
  basis: Basis,
) {
  const id = basis.saveId
  try {
    await takeOccurrence(db, familyId, seriesId, day, input, basis)
  } catch (e) {
    const isSaved = await db.prepare('SELECT 1 FROM events WHERE family_id = ? AND id = ?').bind(familyId, id).first()
    if (!isSaved) throw e
    await updateEvent(db, familyId, id, { ...input, repeat: null, repeatUntil: null }, { version: null, saveId: id })
  }
  return id
}

/** The first time that a form changes one occurrence. */
async function takeOccurrence(
  db: D1Database,
  familyId: string,
  seriesId: string,
  day: string,
  input: EventInput,
  basis: Basis,
) {
  await loadEventOn(db, familyId, seriesId, day)
  const id = basis.saveId
  const members = JSON.stringify(input.memberIds)
  const [created] = await db.batch([
    db
      .prepare(
        `${INSERT_EVENT} AND EXISTS (SELECT 1 FROM events WHERE family_id = ?1 AND id = ?9 AND repeat IS NOT NULL AND (version = ?11 OR last_save = ?12))
         AND NOT EXISTS (SELECT 1 FROM event_exceptions WHERE family_id = ?1 AND event_id = ?9 AND date = ?10)`,
      )
      .bind(familyId, id, members, input.title, input.date, input.time, null, null, seriesId, day, basis.version, basis.saveId),
    linkMembers(db, familyId, id, members),
    // Only if the new event has been saved.
    db
      .prepare(
        `INSERT INTO event_exceptions (family_id, event_id, date)
         SELECT family_id, ?3, ?4 FROM events WHERE family_id = ?1 AND id = ?2`,
      )
      .bind(familyId, id, seriesId, day),
  ])
  if (created!.meta.changes === 0) {
    await loadEventOn(db, familyId, seriesId, day)
    throw await refusal(db, familyId, seriesId, basis)
  }
}

/**
 * Why a change was not saved: the event is gone, somebody else has changed it, or one of the people is gone. Without a
 * version the form adds the event, so that it is not there only because of the people.
 */
async function refusal(db: D1Database, familyId: string, id: string, { version, saveId }: Basis) {
  const isCurrent = await db
    .prepare('SELECT version IS ? OR last_save IS ? AS is_current FROM events WHERE family_id = ? AND id = ?')
    .bind(version, saveId, familyId, id)
    .first<number>('is_current')
  if (isCurrent === null) return apiError(404, version === null ? 'member_not_found' : 'event_not_found')
  if (isCurrent) return apiError(404, 'member_not_found')
  return apiError(409, version === null ? 'event_already_saved' : 'event_changed')
}
