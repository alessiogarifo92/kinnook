import { Hono } from 'hono'
import type { AppEnv } from '../env.ts'
import { createRecoveryInvite } from '../invites.ts'
import { readBody } from '../lib/input.ts'
import { requireSecret } from '../secrets.ts'

/**
 * Way back in when no device of a family is signed in any more, or when somebody removed the others. Who holds the
 * recovery secret runs this installation, so they may see every family. These are the only routes that take a family
 * id from the request.
 */
export const recovery = new Hono<AppEnv>()

type Row = { family_id: string; family: string; id: string; name: string; color: string; removed: number }

recovery.post('/', async (c) => {
  const { recoverySecret } = await readBody(c)
  await requireSecret(c, 'recovery', recoverySecret)

  const { results } = await c.env.DB.prepare(
    `SELECT f.id AS family_id, f.name AS family, m.id, m.name, m.color, m.removed_at IS NOT NULL AS removed
     FROM families f JOIN members m ON m.family_id = f.id ORDER BY f.name, f.id, m.rowid`,
  ).all<Row>()
  const families = Map.groupBy(results, (row) => row.family_id)
  return c.json({
    families: Array.from(families, ([id, rows]) => ({
      id,
      name: rows[0]!.family,
      members: rows.map(({ id, name, color, removed }) => ({ id, name, color, removed: removed === 1 })),
    })),
  })
})

recovery.post('/link', async (c) => {
  const { recoverySecret, familyId, memberId } = await readBody(c)
  await requireSecret(c, 'recovery', recoverySecret)
  return c.json(await createRecoveryInvite(c.env.DB, String(familyId), String(memberId)), 201)
})
