import { Hono } from 'hono'
import type { AppEnv } from '../env.ts'
import { readBody, readName } from '../lib/input.ts'
import { loadMe, MEMBER_COLORS } from '../members.ts'
import { newSession } from '../session.ts'
import { requireSetupSecret } from '../setup-secret.ts'

export const families = new Hono<AppEnv>()

families.post('/', async (c) => {
  const body = await readBody(c)
  const familyName = readName(body.familyName)
  const memberName = readName(body.memberName)
  await requireSetupSecret(c, body.setupSecret)

  const { DB } = c.env
  const familyId = crypto.randomUUID()
  const memberId = crypto.randomUUID()
  const session = await newSession(c)
  await DB.batch([
    DB.prepare('INSERT INTO families (id, name) VALUES (?, ?)').bind(familyId, familyName),
    DB.prepare('INSERT INTO members (family_id, id, name, color) VALUES (?, ?, ?, ?)').bind(
      familyId,
      memberId,
      memberName,
      MEMBER_COLORS[0],
    ),
    DB.prepare(
      'INSERT INTO sessions (token_hash, family_id, member_id, last_seen_at, expires_at) VALUES (?, ?, ?, ?, ?)',
    ).bind(session.hash, familyId, memberId, session.lastSeenAt, session.expiresAt),
  ])
  session.send()
  return c.json(await loadMe(DB, familyId, memberId), 201)
})
