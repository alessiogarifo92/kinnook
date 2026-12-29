import { Hono } from 'hono'
import { checkCode, readEmail, USABLE_CODE, consumeCode, wrongCode } from '../codes.ts'
import type { AppEnv } from '../env.ts'
import { createRecoveryInvite, newInvite, redeemInvite } from '../invites.ts'
import { apiError } from '../lib/errors.ts'
import { readBody } from '../lib/input.ts'
import { loadMe } from '../members.ts'
import { requireRecoverySecret } from '../secrets.ts'

/**
 * Way back in when no device of a family is signed in any more, or when somebody removed the others. Who holds the
 * recovery secret runs this installation, so they may see every family. Who created a family comes back alone, with a
 * code sent to their email (`/email`). These are the only routes that take a family id from the request.
 */
export const recovery = new Hono<AppEnv>()

type Row = { family_id: string; family: string; id: string; name: string; color: string; removed: number }

recovery.post('/', async (c) => {
  const { recoverySecret } = await readBody(c)
  await requireRecoverySecret(c, recoverySecret)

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
  await requireRecoverySecret(c, recoverySecret)
  return c.json(await createRecoveryInvite(c.env.DB, String(familyId), String(memberId)), 201)
})

/**
 * Signs in whoever created a family. An email with more than one family gets their names first: the same call, with the
 * chosen `familyId`, then goes on with the same code.
 */
recovery.post('/email', async (c) => {
  const { email, code: given, familyId, logOutOthers } = await readBody(c)
  const code = await checkCode(c, 'recover', readEmail(email), given)
  const { DB } = c.env
  const { results: families } = await DB.prepare(
    `SELECT f.id, f.name FROM recovery_emails r
     JOIN members m ON m.family_id = r.family_id AND m.id = r.member_id
     JOIN families f ON f.id = r.family_id
     WHERE r.email_hash = ? AND m.removed_at IS NULL ORDER BY f.name, f.id`,
  )
    .bind(code.emailHash)
    .all<{ id: string; name: string }>()
  if (families.length === 0) {
    await consumeCode(DB, code).run()
    throw apiError(404, 'no_family')
  }
  if (families.length > 1 && familyId === undefined) return c.json({ families })
  const family = familyId === undefined ? families[0] : families.find(({ id }) => id === familyId)
  if (!family) throw apiError(404, 'no_family')

  // The code becomes an invite of the member, redeemed at once: from there on the rules are those of a re-join link.
  const { hash, expiresAt } = await newInvite()
  const results = await DB.batch([
    DB.prepare(
      `INSERT INTO invites (token_hash, family_id, member_id, expires_at)
       SELECT ?4, r.family_id, r.member_id, ?5
       FROM recovery_emails r JOIN members m ON m.family_id = r.family_id AND m.id = r.member_id
       WHERE r.email_hash = ?1 AND r.family_id = ?6 AND m.removed_at IS NULL
       AND EXISTS (SELECT 1 FROM email_codes WHERE ${USABLE_CODE})`,
    ).bind(code.emailHash, code.purpose, code.codeHash, hash, expiresAt, family.id),
    consumeCode(DB, code),
  ])
  if (results.at(-1)!.results.length === 0) throw wrongCode()
  const joined = await redeemInvite(c, hash, { name: '', logOutOthers: logOutOthers === true })
  // Removed from the family in the meantime.
  if (!joined) throw apiError(404, 'no_family')
  return c.json({ me: await loadMe(DB, joined.family_id, joined.member_id) })
})
