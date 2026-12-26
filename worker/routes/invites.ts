import { Hono } from 'hono'
import type { SessionEnv } from '../env.ts'
import { createInvite } from '../invites.ts'
import { readBody } from '../lib/input.ts'

export const invites = new Hono<SessionEnv>()

// With a memberId the link adds a device to that member, without one it adds a new person.
invites.post('/', async (c) => {
  const { memberId } = await readBody(c)
  const target = memberId === undefined ? null : String(memberId)
  return c.json(await createInvite(c.env.DB, c.get('sessionHash'), target), 201)
})
