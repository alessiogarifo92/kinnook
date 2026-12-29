import { Hono } from 'hono'
import type { SessionEnv } from '../env.ts'
import { apiError } from '../lib/errors.ts'

export const members = new Hono<SessionEnv>()

// Soft removal: the row stays because expenses, events and balances refer to it.
members.delete('/:id', async (c) => {
  const familyId = c.get('familyId')
  const id = c.req.param('id')
  if (id === c.get('memberId')) throw apiError(409, 'cannot_remove_yourself')

  const { DB } = c.env
  const now = new Date().toISOString()
  // True only when the first statement below has just removed the member.
  const justRemoved = 'EXISTS (SELECT 1 FROM members WHERE family_id = ?1 AND id = ?2 AND removed_at = ?3)'
  const [removed] = await DB.batch([
    // Reading the session again keeps two members from removing each other at the same moment.
    DB.prepare(
      `UPDATE members SET removed_at = ?3, ics_token_hash = NULL
       WHERE family_id = ?1 AND id = ?2 AND removed_at IS NULL AND EXISTS (
         SELECT 1 FROM sessions WHERE token_hash = ?4
       )`,
    ).bind(familyId, id, now, c.get('sessionHash')),
    // Their own sessions and those they may have opened as somebody else. The one that is removing them is no exception:
    // it may be one of these, trying to get rid of its own trace.
    DB.prepare(
      `DELETE FROM sessions WHERE family_id = ?1 AND ${justRemoved}
       AND (member_id = ?2 OR EXISTS (SELECT 1 FROM json_each(lineage) WHERE value = ?2))`,
    ).bind(familyId, id, now),
    // So do the calendar links they may have created as somebody else.
    DB.prepare(
      `UPDATE members SET ics_token_hash = NULL
       WHERE family_id = ?1 AND ${justRemoved} AND EXISTS (SELECT 1 FROM json_each(ics_token_lineage) WHERE value = ?2)`,
    ).bind(familyId, id, now),
    // They cannot come back with their email either.
    DB.prepare(`DELETE FROM recovery_emails WHERE family_id = ?1 AND member_id = ?2 AND ${justRemoved}`).bind(familyId, id, now),
    // They may have kept any link that is still unused.
    DB.prepare(`DELETE FROM invites WHERE family_id = ?1 AND used_at IS NULL AND ${justRemoved}`).bind(familyId, id, now),
  ])
  if (removed!.meta.changes === 0) throw apiError(404, 'member_not_found')
  return c.body(null, 204)
})
