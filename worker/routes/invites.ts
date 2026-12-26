import { Hono } from 'hono'
import type { SessionEnv } from '../env.ts'
import { inviteDevice, invitePerson } from '../invites.ts'
import { readBody } from '../lib/input.ts'

export const invites = new Hono<SessionEnv>()

// With a memberId the link adds a device to that member, without one it adds a new person.
invites.post('/', async (c) => {
  const { memberId } = await readBody(c)
  const invite =
    memberId === undefined
      ? await invitePerson(c.env.DB, c.get('familyId'))
      : await inviteDevice(c.env.DB, c.get('familyId'), String(memberId))
  return c.json(invite, 201)
})
