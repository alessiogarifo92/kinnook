import { Hono } from 'hono'
import type { SessionEnv } from '../env.ts'
import { loadMe } from '../members.ts'

export const me = new Hono<SessionEnv>()

me.get('/', async (c) => c.json(await loadMe(c.env.DB, c.get('familyId'), c.get('memberId'))))
