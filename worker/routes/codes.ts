import { Hono } from 'hono'
import { readEmail, sendCode } from '../codes.ts'
import type { AppEnv } from '../env.ts'
import { apiError } from '../lib/errors.ts'
import { readBody } from '../lib/input.ts'

export const codes = new Hono<AppEnv>()

/** Sends a code to an email: `purpose` is `create` for a new family, `recover` to come back into one. */
codes.post('/', async (c) => {
  const { email, purpose } = await readBody(c)
  if (purpose !== 'create' && purpose !== 'recover') throw apiError(400, 'invalid_purpose')
  await sendCode(c, purpose, readEmail(email))
  return c.body(null, 204)
})
