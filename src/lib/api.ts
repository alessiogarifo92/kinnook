import { holdUpdate, releaseUpdate } from './update.ts'

/** `status` is 0 when no answer arrived. `code` is the `error` field sent by the Worker, or one of the two below. */
export class ApiError extends Error {
  readonly status: number
  readonly code: string

  constructor(status: number, code: 'offline' | 'invalid_response' | (string & {})) {
    super(`API error ${status}: ${code}`)
    this.name = 'ApiError'
    this.status = status
    this.code = code
  }
}

type Options = {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  body?: unknown
  signal?: AbortSignal
  /** Id of the family the call is about. Only a guard: routes that check it answer 409 if the session has another one. */
  family?: string
}

/**
 * Fired on `window` when a call finds that the session has ended or has another family. It may be the late answer to an
 * older session, so src/app/session.tsx asks `/me`, which answers for itself.
 */
export const SESSION_CHANGED = 'kinnook:session-changed'

let clockOffset = 0

/** The time by the clock of the server, as far as its answers told. At most a moment late when this phone's is wrong. */
export const serverNow = () => Date.now() + clockOffset

/**
 * `Date` has whole seconds and was written at some point between `sentAt` and now. While that can be true the clock of
 * the phone is right; otherwise it is corrected, rather too early than into the future of the server.
 */
function compareClocks(res: Response, sentAt: number) {
  const server = Date.parse(res.headers.get('Date') ?? '')
  if (Number.isNaN(server)) return
  const now = Date.now()
  clockOffset = server + 1000 < sentAt || server > now ? server - now : 0
}

/** With a weak signal a call can hang for minutes. Saving, which can be tried again, waits this long for an answer. */
export const TIMEOUT_MS = 10_000

/** Calls `/api{path}` and returns the JSON answer; anything else is thrown as an ApiError. */
export async function api<T>(path: string, options: Options = {}): Promise<T> {
  if ((options.method ?? 'GET') === 'GET') return call<T>(path, options)
  // Loading a new version of the app would abort the change, or leave its form on screen meanwhile.
  const change = {}
  holdUpdate(change)
  try {
    return await call<T>(path, options)
  } finally {
    // Not before the caller has dealt with the answer.
    setTimeout(releaseUpdate, 0, change)
  }
}

async function call<T>(path: string, { method = 'GET', body, signal, family }: Options): Promise<T> {
  const headers = {
    ...(body !== undefined && { 'Content-Type': 'application/json' }),
    ...(family !== undefined && { 'X-Family-Id': family }),
  }
  const sentAt = Date.now()
  let res: Response
  try {
    res = await fetch(`/api${path}`, {
      method,
      ...(signal && { signal }),
      ...(Object.keys(headers).length > 0 && { headers }),
      ...(body !== undefined && { body: JSON.stringify(body) }),
    })
  } catch {
    throw new ApiError(0, 'offline')
  }
  const data: unknown =
    res.status === 204
      ? undefined
      : await res.json().catch(() => {
          throw new ApiError(res.status, 'invalid_response')
        })
  compareClocks(res, sentAt)
  if (!res.ok) {
    const code = (data as { error?: unknown } | null)?.error
    const isOtherSession = res.status === 401 || code === 'other_family'
    if (isOtherSession && path !== '/me') window.dispatchEvent(new Event(SESSION_CHANGED))
    throw new ApiError(res.status, typeof code === 'string' ? code : 'invalid_response')
  }
  return data as T
}

/**
 * Deletes something that has its own id. Not finding it counts as done: the answer to an earlier try was lost, or somebody
 * else did it. Not for one occurrence of an event, which may have been moved.
 */
export async function apiDelete(path: string, family: string) {
  try {
    await api(path, { method: 'DELETE', family })
  } catch (e) {
    // Not `not_found`, which is about the address.
    if (!(e instanceof ApiError && e.status === 404 && e.code.endsWith('_not_found'))) throw e
  }
}
