import type { Context } from 'hono'
import { apiError } from './lib/errors.ts'
import { keyedHash } from './lib/tokens.ts'

const MINUTE = 60 * 1000
const DAY = 24 * 60 * MINUTE

/** Attempts in one window. */
const LIMITS = {
  // Per client. A whole family may join from the same home address.
  recovery: { max: 10, windowMs: 15 * MINUTE },
  join: { max: 30, windowMs: 15 * MINUTE },
  askCode: { max: 10, windowMs: 15 * MINUTE },
  askCodeDay: { max: 20, windowMs: DAY },
  checkCode: { max: 20, windowMs: 15 * MINUTE },
  // Codes sent to one mailbox. Those of a day also bound how often somebody can guess one.
  emailCodes: { max: 3, windowMs: 60 * MINUTE },
  emailCodesDay: { max: 10, windowMs: DAY },
  // Codes sent to everybody, 100 a day: Gmail stops an account that sends many more. Who floods the new families does not
  // keep out who comes back.
  createCodes: { max: 70, windowMs: DAY },
  recoverCodes: { max: 30, windowMs: DAY },
}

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

/**
 * Counts one attempt in each of the given buckets, all or none: once one is used up it writes nothing, so a flood costs no
 * writes. The value of a bucket is whose attempts they are. Returns the first bucket used up, or null to go on.
 */
export async function countAttempts<B extends Bucket>(env: Env, whose: Partial<Record<B, string>>, now: number): Promise<B | null> {
  const db = env.DB
  // Either secret may be missing; the label keeps the key from being empty, which HMAC refuses.
  const secret = `rate-limit:${env.EMAIL_HASH_SECRET ?? ''}:${env.RECOVERY_SECRET ?? ''}`
  const buckets = Object.keys(whose) as B[]
  const rows = await Promise.all(
    buckets.map(async (bucket) => {
      const { max, windowMs } = LIMITS[bucket]
      return { hash: await keyedHash(secret, `${bucket}:${whose[bucket]}`), max, ends: new Date(now + windowMs).toISOString() }
    }),
  )
  const usedUp = `FROM json_each(?1) g JOIN rate_limits r ON r.key_hash = g.value ->> 'hash' WHERE r.attempts >= g.value ->> 'max'`
  const json = JSON.stringify(rows)
  const [, full] = await db.batch<{ position: number }>([
    db.prepare('DELETE FROM rate_limits WHERE window_ends_at <= ?').bind(new Date(now).toISOString()),
    db.prepare(`SELECT g.key AS position ${usedUp} ORDER BY g.key LIMIT 1`).bind(json),
    db
      .prepare(
        `INSERT INTO rate_limits (key_hash, attempts, window_ends_at)
         SELECT value ->> 'hash', 1, value ->> 'ends' FROM json_each(?1) WHERE NOT EXISTS (SELECT 1 ${usedUp})
         ON CONFLICT (key_hash) DO UPDATE SET attempts = attempts + 1`,
      )
      .bind(json),
  ])
  const reached = full!.results[0]
  return reached ? buckets[reached.position]! : null
}

/** Whose attempts those of this request are. Cloudflare always sets the header and overwrites one sent by the client. */
export const thisClient = (c: Context<{ Bindings: Env }>) => clientKey(c.req.header('CF-Connecting-IP') ?? 'unknown')

/** Refuses the request once its client has used up the attempts of `bucket`. */
export async function limitAttempts(c: Context<{ Bindings: Env }>, bucket: 'recovery' | 'join' | 'checkCode') {
  const whose = { [bucket]: thisClient(c) } as Record<typeof bucket, string>
  if (await countAttempts(c.env, whose, Date.now())) throw apiError(429, 'too_many_attempts')
}
