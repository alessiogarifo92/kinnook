import type { Context } from 'hono'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import { defineMiddleware } from 'hono/handler'
import type { SessionEnv } from './env.ts'
import { apiError } from './lib/errors.ts'
import { hashToken, newToken } from './lib/tokens.ts'

const COOKIE = 'session'
const DAY_MS = 24 * 60 * 60 * 1000
/** The longest life browsers give to a cookie. Daily use renews it. */
const SESSION_DAYS = 400

const expiry = (now: number) => new Date(now + SESSION_DAYS * DAY_MS).toISOString()

function cookieOptions(c: Context) {
  // WebKit does not send Secure cookies over http://localhost, where development and browser tests run.
  const { hostname } = new URL(c.req.url)
  return { httpOnly: true, secure: hostname !== 'localhost' && hostname !== '127.0.0.1', sameSite: 'Lax' } as const
}

const sendCookie = (c: Context, token: string) =>
  setCookie(c, COOKIE, token, { ...cookieOptions(c), maxAge: (SESSION_DAYS * DAY_MS) / 1000 })

/** The values of a new `sessions` row. Call `send` once the row is stored. */
export async function newSession(c: Context) {
  const token = newToken()
  const now = Date.now()
  return {
    hash: await hashToken(token),
    lastSeenAt: new Date(now).toISOString(),
    expiresAt: expiry(now),
    send: () => sendCookie(c, token),
  }
}

/** Hash of the session cookie of this device, valid or not. */
export const currentSessionHash = (c: Context) => hashToken(getCookie(c, COOKIE) ?? '')

export async function endSession(c: Context<SessionEnv>) {
  await c.env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(c.get('sessionHash')).run()
  deleteCookie(c, COOKIE, cookieOptions(c))
}

/** Only a signed-in member goes on; the handlers read their family and member id from the context. */
export const requireSession = defineMiddleware<SessionEnv>(async (c, next) => {
  const token = getCookie(c, COOKIE)
  if (!token) throw apiError(401, 'signed_out')

  const now = Date.now()
  const hash = await hashToken(token)
  const session = await c.env.DB.prepare(
    `SELECT s.family_id, s.member_id, s.last_seen_at
     FROM sessions s JOIN members m ON m.family_id = s.family_id AND m.id = s.member_id
     WHERE s.token_hash = ? AND s.expires_at > ? AND m.removed_at IS NULL`,
  )
    .bind(hash, new Date(now).toISOString())
    .first<{ family_id: string; member_id: string; last_seen_at: string }>()
  if (!session) throw apiError(401, 'signed_out')

  if (now - Date.parse(session.last_seen_at) >= DAY_MS) {
    await c.env.DB.prepare('UPDATE sessions SET last_seen_at = ?, expires_at = ? WHERE token_hash = ?')
      .bind(new Date(now).toISOString(), expiry(now), hash)
      .run()
    sendCookie(c, token)
  }

  c.set('familyId', session.family_id)
  c.set('memberId', session.member_id)
  c.set('sessionHash', hash)
  await next()
})

/**
 * Refuses a request that a window still open on another family made after this device changed family. The header is only
 * compared: what a request can read and change always comes from the session. Use it after `requireSession`.
 */
export const requireSameFamily = defineMiddleware<SessionEnv>(async (c, next) => {
  const shown = c.req.header('X-Family-Id')
  if (shown !== undefined && shown !== c.get('familyId')) throw apiError(409, 'other_family')
  await next()
})

/** Refuses state-changing requests that do not come from the app itself. */
export const requireSameOrigin = defineMiddleware(async (c, next) => {
  const safe = c.req.method === 'GET' || c.req.method === 'HEAD'
  if (!safe && c.req.header('Origin') !== new URL(c.req.url).origin) throw apiError(403, 'wrong_origin')
  await next()
})
