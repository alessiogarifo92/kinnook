import type { Context } from 'hono'
import type { AppEnv } from './env.ts'
import { apiError } from './lib/errors.ts'
import { sameSecret } from './lib/tokens.ts'
import { limitAttempts } from './rate-limit.ts'

/** A shorter secret could be guessed, so it counts as not set. */
const MIN_LENGTH = 24

const BINDINGS = { setup: 'SETUP_SECRET', recovery: 'RECOVERY_SECRET' } as const

/** Lets only who knows the secret of the Worker go on. Every check counts as an attempt. */
export async function requireSecret(c: Context<AppEnv>, purpose: keyof typeof BINDINGS, given: unknown) {
  // The types promise a string, but nothing forces a deployed Worker to have it.
  const expected: string | undefined = c.env[BINDINGS[purpose]]
  // One value for both would let whoever may create a family into every other one.
  const shared = purpose === 'recovery' && expected === c.env.SETUP_SECRET
  if (!expected || expected.length < MIN_LENGTH || shared) throw apiError(503, `${purpose}_disabled`)
  await limitAttempts(c, purpose)
  if (typeof given !== 'string' || !(await sameSecret(given, expected))) throw apiError(403, `wrong_${purpose}_secret`)
}
