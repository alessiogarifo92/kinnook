import { Hono } from 'hono'
import { loadBalances } from '../balances.ts'
import type { SessionEnv } from '../env.ts'

export const balances = new Hono<SessionEnv>()

balances.get('/', async (c) => c.json(await loadBalances(c.env.DB, c.get('familyId'))))
