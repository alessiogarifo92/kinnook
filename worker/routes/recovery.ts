import { Hono } from 'hono'
import type { AppEnv } from '../env.ts'
import { inviteDevice } from '../invites.ts'
import { readBody } from '../lib/input.ts'
import { requireSetupSecret } from '../setup-secret.ts'

/**
 * Way back in when no device of a family is signed in any more. Who holds the setup secret runs this installation, so
 * they may see every family. These are the only routes that take a family id from the request.
 */
export const recovery = new Hono<AppEnv>()

type Row = { family_id: string; family: string; id: string; name: string; color: string }

recovery.post('/', async (c) => {
  const { setupSecret } = await readBody(c)
  await requireSetupSecret(c, setupSecret)

  const { results } = await c.env.DB.prepare(
    `SELECT f.id AS family_id, f.name AS family, m.id, m.name, m.color
     FROM families f JOIN members m ON m.family_id = f.id
     WHERE m.removed_at IS NULL ORDER BY f.name, f.id, m.rowid`,
  ).all<Row>()
  const families = Map.groupBy(results, (row) => row.family_id)
  return c.json({
    families: Array.from(families, ([id, rows]) => ({
      id,
      name: rows[0]!.family,
      members: rows.map(({ id, name, color }) => ({ id, name, color })),
    })),
  })
})

recovery.post('/link', async (c) => {
  const { setupSecret, familyId, memberId } = await readBody(c)
  await requireSetupSecret(c, setupSecret)
  return c.json(await inviteDevice(c.env.DB, String(familyId), String(memberId)), 201)
})
