import { Hono } from 'hono'
import { checkCode, readEmail, USABLE_CODE, consumeCode, wrongCode } from '../codes.ts'
import type { AppEnv } from '../env.ts'
import { readBody, readName } from '../lib/input.ts'
import { loadMe, MEMBER_COLORS } from '../members.ts'
import { newSession } from '../session.ts'

export const families = new Hono<AppEnv>()

/** Creates a family for whoever has the code sent to their email, which can let them back in later. */
families.post('/', async (c) => {
  const body = await readBody(c)
  const familyName = readName(body.familyName)
  const memberName = readName(body.memberName)
  const code = await checkCode(c, 'create', readEmail(body.email), body.code)

  const { DB } = c.env
  const familyId = crypto.randomUUID()
  const memberId = crypto.randomUUID()
  const session = await newSession(c)
  const { emailHash, purpose, codeHash } = code
  const usable = `FROM email_codes WHERE ${USABLE_CODE}`
  // One transaction: the same code sent twice creates one family.
  const results = await DB.batch([
    DB.prepare(`INSERT INTO families (id, name) SELECT ?4, ?5 ${usable}`).bind(emailHash, purpose, codeHash, familyId, familyName),
    DB.prepare(`INSERT INTO members (family_id, id, name, color) SELECT ?4, ?5, ?6, ?7 ${usable}`).bind(
      emailHash,
      purpose,
      codeHash,
      familyId,
      memberId,
      memberName,
      MEMBER_COLORS[0],
    ),
    DB.prepare(`INSERT INTO recovery_emails (family_id, member_id, email_hash) SELECT ?4, ?5, email_hash ${usable}`).bind(
      emailHash,
      purpose,
      codeHash,
      familyId,
      memberId,
    ),
    DB.prepare(
      `INSERT INTO sessions (token_hash, family_id, member_id, last_seen_at, expires_at) SELECT ?4, ?5, ?6, ?7, ?8 ${usable}`,
    ).bind(emailHash, purpose, codeHash, session.hash, familyId, memberId, session.lastSeenAt, session.expiresAt),
    consumeCode(DB, code),
  ])
  if (results.at(-1)!.results.length === 0) throw wrongCode()
  session.send()
  return c.json(await loadMe(DB, familyId, memberId), 201)
})
