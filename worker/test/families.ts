import { env } from 'cloudflare:workers'
import app from '../index.ts'
import { hashToken, newToken } from '../lib/tokens.ts'

export const ORIGIN = 'https://kinnook.test'

type Init = { method?: string; body?: unknown; headers?: Record<string, string> }

/** Calls the API like the app does: JSON body, same origin. Every call gets its own client address unless one is given. */
export async function call(path: string, { method = 'GET', body, headers }: Init = {}) {
  const init = {
    method,
    headers: { Origin: ORIGIN, 'CF-Connecting-IP': crypto.randomUUID(), ...headers },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  }
  // Not through the entry point of the Worker, which would not see what a test replaces with vi.mock.
  return app.request(`${ORIGIN}/api${path}`, init, env)
}

export type TestMember = {
  familyId: string
  memberId: string
  name: string
  /** `Cookie` header value of this member's session. */
  cookie: string
  /** Calls the API as this member. */
  call: typeof call
}

/** Opens one more session (a second device) for a member. */
export async function signIn(member: Omit<TestMember, 'cookie' | 'call'>): Promise<TestMember> {
  const token = newToken()
  await env.DB.prepare(
    'INSERT INTO sessions (token_hash, family_id, member_id, last_seen_at, expires_at) VALUES (?, ?, ?, ?, ?)',
  )
    .bind(await hashToken(token), member.familyId, member.memberId, new Date().toISOString(), '2999-01-01T00:00:00.000Z')
    .run()
  const cookie = `session=${token}`
  return { ...member, cookie, call: (path, init = {}) => call(path, { ...init, headers: { Cookie: cookie, ...init.headers } }) }
}

/** Adds a signed-in member to an existing family. */
export async function createMember(familyId: string, name: string, color = '#B03A2E'): Promise<TestMember> {
  const memberId = crypto.randomUUID()
  await env.DB.prepare('INSERT INTO members (family_id, id, name, color) VALUES (?, ?, ?, ?)')
    .bind(familyId, memberId, name, color)
    .run()
  return signIn({ familyId, memberId, name })
}

/** Creates a family and signs in its first member. */
export async function createFamily(familyName: string, memberName: string): Promise<TestMember> {
  const familyId = crypto.randomUUID()
  await env.DB.prepare('INSERT INTO families (id, name) VALUES (?, ?)').bind(familyId, familyName).run()
  return createMember(familyId, memberName)
}

/** Two unrelated families for cross-family tests: `ours` must never read or write what belongs to `theirs`. */
export async function createTwoFamilies() {
  return { ours: await createFamily('Rossi', 'Marta'), theirs: await createFamily('Bianchi', 'Paolo') }
}
