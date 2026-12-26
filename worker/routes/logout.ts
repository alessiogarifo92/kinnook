import { Hono } from 'hono'
import type { SessionEnv } from '../env.ts'
import { endSession } from '../session.ts'

export const logout = new Hono<SessionEnv>()

logout.post('/', async (c) => {
  await endSession(c)
  return c.body(null, 204)
})
