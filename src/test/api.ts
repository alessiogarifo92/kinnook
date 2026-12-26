import { vi } from 'vitest'
import type { Me } from '../lib/me.ts'

export const marta = { id: 'm1', name: 'Marta', color: '#B03A2E', removed: false }
export const luca = { id: 'm2', name: 'Luca', color: '#1D6B4F', removed: false }
export const anna = { id: 'm3', name: 'Anna', color: '#2456A6', removed: true }

/** Marta is signed in; Luca is active, Anna was removed. */
export const me: Me = {
  member: marta,
  family: { id: 'f1', name: 'Rossi', currency: 'EUR', timezone: 'Europe/Rome' },
  members: [marta, luca, anna],
}

export const failure = (status: number, error: string) => () => Response.json({ error }, { status })
export const signedOut = failure(401, 'signed_out')
export const offline = () => Promise.reject(new TypeError('Failed to fetch'))

/** Never answers: the call ends only when its signal says so. */
export const hanging = ({ signal }: RequestInit) =>
  new Promise<Response>((_, reject) => signal?.addEventListener('abort', () => reject(signal.reason)))

type Answer = object | ((init: RequestInit) => Response | Promise<Response>)

/**
 * Answers the API calls of a test. Keys are `METHOD /path`; a value is the JSON of a 200, or a function that makes the
 * answer. An unexpected call gets a 404. Returns the list of the calls made so far.
 */
export function stubApi(routes: Record<string, Answer>) {
  const calls: { route: string; body: unknown }[] = []
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const route = `${init.method} ${url.replace('/api', '')}`
    calls.push({ route, body: init.body === undefined ? undefined : JSON.parse(init.body as string) })
    const answer = routes[route]
    if (answer === undefined) return Response.json({ error: 'not_found' }, { status: 404 })
    return typeof answer === 'function' ? answer(init) : Response.json(answer)
  })
  return calls
}

export const noContent = () => new Response(null, { status: 204 })
