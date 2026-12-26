import { Hono } from 'hono'
import { loadBalances } from '../balances.ts'
import type { SessionEnv } from '../env.ts'
import { requireSameFamily } from '../session.ts'

export const balances = new Hono<SessionEnv>()

// The people on screen must be those of the balances.
balances.use(requireSameFamily)

balances.get('/', async (c) => c.json(await loadBalances(c.env.DB, c.get('familyId'))))
