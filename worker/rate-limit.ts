import type { Context } from 'hono'
import { apiError } from './lib/errors.ts'
import { keyedHash } from './lib/tokens.ts'

const WINDOW_MS = 15 * 60 * 1000

/** Attempts per client in one window. A whole family may join from the same home address. */
const LIMITS = { setup: 10, recovery: 10, join: 30, mailTest: 5 }

type Bucket = keyof typeof LIMITS

/**
 * What counts as one client. An IPv6 customer holds at least a whole /64 and can use any address in it, so only the
 * first four groups count.
 */
export function clientKey(ip: string) {
  if (!ip.includes(':')) return ip
  // IPv4 written as IPv6 (::ffff:192.0.2.1).
  if (ip.includes('.')) return ip.slice(ip.lastIndexOf(':') + 1)
  const [head = '', tail] = ip.split('::')
  const groups = head.split(':').filter(Boolean)
  if (tail !== undefined) {
    const last = tail.split(':').filter(Boolean)
    while (groups.length + last.length < 8) groups.push('0')
    groups.push(...last)
  }
  return `${groups.slice(0, 4).map((group) => parseInt(group, 16).toString(16)).join(':')}::/64`
}

/** Counts one attempt and says whether it may go on. A refused attempt writes nothing, so a flood costs no writes. */
export async function allowAttempt(env: Env, bucket: Bucket, ip: string, now: number) {
  const db = env.DB
  // Either secret may be missing; the label keeps the key from being empty, which HMAC refuses.
  const secret = `rate-limit:${env.SETUP_SECRET ?? ''}:${env.RECOVERY_SECRET ?? ''}`
  const [, counted] = await db.batch([
    db.prepare('DELETE FROM rate_limits WHERE window_ends_at <= ?').bind(new Date(now).toISOString()),
    db
      .prepare(
        `INSERT INTO rate_limits (key_hash, attempts, window_ends_at) VALUES (?, 1, ?)
         ON CONFLICT (key_hash) DO UPDATE SET attempts = attempts + 1 WHERE attempts < ?
         RETURNING attempts`,
      )
      .bind(await keyedHash(secret, `${bucket}:${clientKey(ip)}`), new Date(now + WINDOW_MS).toISOString(), LIMITS[bucket]),
  ])
  return counted!.results.length > 0
}

/** Refuses the request once its client has used up the attempts of `bucket`. */
export async function limitAttempts(c: Context<{ Bindings: Env }>, bucket: Bucket) {
  // Cloudflare always sets this header and overwrites one sent by the client.
  const ip = c.req.header('CF-Connecting-IP') ?? 'unknown'
  if (!(await allowAttempt(c.env, bucket, ip, Date.now()))) throw apiError(429, 'too_many_attempts')
}
