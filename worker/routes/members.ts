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
  // Checking again that who removes is still active keeps two members from removing each other at the same moment.
  const [removed] = await DB.batch([
    DB.prepare(
      `UPDATE members SET removed_at = ?1, ics_token_hash = NULL
       WHERE family_id = ?2 AND id = ?3 AND removed_at IS NULL AND EXISTS (
         SELECT 1 FROM members WHERE family_id = ?2 AND id = ?4 AND removed_at IS NULL
       )`,
    ).bind(new Date().toISOString(), familyId, id, c.get('memberId')),
    ...['DELETE FROM sessions WHERE', 'DELETE FROM invites WHERE used_at IS NULL AND'].map((sql) =>
      DB.prepare(
        `${sql} (family_id, member_id) IN (
           SELECT family_id, id FROM members WHERE family_id = ? AND id = ? AND removed_at IS NOT NULL
         )`,
      ).bind(familyId, id),
    ),
  ])
  if (removed!.meta.changes === 0) throw apiError(404, 'member_not_found')
  return c.body(null, 204)
})
