import type { Context } from 'hono'
import { apiError } from './lib/errors.ts'
import { hashToken } from './lib/tokens.ts'

const WINDOW_MS = 15 * 60 * 1000

/** Attempts per client in one window. A whole family may join from the same home address. */
const LIMITS = { setup: 10, join: 30 }

type Bucket = keyof typeof LIMITS

/** Counts one attempt and says whether it may go on. A refused attempt writes nothing, so a flood costs no writes. */
export async function allowAttempt(db: D1Database, bucket: Bucket, ip: string, now: number) {
  const [, counted] = await db.batch([
    db.prepare('DELETE FROM rate_limits WHERE window_ends_at <= ?').bind(new Date(now).toISOString()),
    db
      .prepare(
        `INSERT INTO rate_limits (key_hash, attempts, window_ends_at) VALUES (?, 1, ?)
         ON CONFLICT (key_hash) DO UPDATE SET attempts = attempts + 1 WHERE attempts < ?
         RETURNING attempts`,
      )
      .bind(await hashToken(`${bucket}:${ip}`), new Date(now + WINDOW_MS).toISOString(), LIMITS[bucket]),
  ])
  return counted!.results.length > 0
}

/** Refuses the request once its client has used up the attempts of `bucket`. */
export async function limitAttempts(c: Context<{ Bindings: Env }>, bucket: Bucket) {
  // Cloudflare always sets this header and overwrites one sent by the client.
  const ip = c.req.header('CF-Connecting-IP') ?? 'unknown'
  if (!(await allowAttempt(c.env.DB, bucket, ip, Date.now()))) throw apiError(429, 'too_many_attempts')
}
