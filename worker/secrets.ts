import type { Context } from 'hono'
import type { AppEnv } from './env.ts'
import { apiError } from './lib/errors.ts'
import { sameSecret } from './lib/tokens.ts'
import { limitAttempts } from './rate-limit.ts'

/** A shorter secret could be guessed, so it counts as not set. */
export const MIN_SECRET_LENGTH = 24

/** Lets only who knows the recovery secret of the Worker go on. Every check counts as an attempt. */
export async function requireRecoverySecret(c: Context<AppEnv>, given: unknown) {
  // The types promise a string, but nothing forces a deployed Worker to have it.
  const expected: string | undefined = c.env.RECOVERY_SECRET
  if (!expected || expected.length < MIN_SECRET_LENGTH) throw apiError(503, 'recovery_disabled')
  await limitAttempts(c, 'recovery')
  if (typeof given !== 'string' || !(await sameSecret(given, expected))) throw apiError(403, 'wrong_recovery_secret')
}
