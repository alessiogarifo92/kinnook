import type { Context } from 'hono'
import type { AppEnv } from './env.ts'
import { apiError } from './lib/errors.ts'
import { sameSecret } from './lib/tokens.ts'
import { limitAttempts } from './rate-limit.ts'

/** Lets only who knows SETUP_SECRET go on. Every check counts as an attempt. */
export async function requireSetupSecret(c: Context<AppEnv>, given: unknown) {
  if (!c.env.SETUP_SECRET) throw apiError(503, 'setup_disabled')
  await limitAttempts(c, 'setup')
  if (typeof given !== 'string' || !(await sameSecret(given, c.env.SETUP_SECRET))) {
    throw apiError(403, 'wrong_setup_secret')
  }
}
