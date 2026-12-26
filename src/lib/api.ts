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

type Options = { method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'; body?: unknown; signal?: AbortSignal }

/** Fired on `window` when a call finds that the session has ended. `/me` answers for itself (src/app/session.tsx). */
export const SIGNED_OUT = 'kinnook:signed-out'

/** Calls `/api{path}` and returns the JSON answer; anything else is thrown as an ApiError. */
export async function api<T>(path: string, { method = 'GET', body, signal }: Options = {}): Promise<T> {
  let res: Response
  try {
    res = await fetch(`/api${path}`, {
      method,
      ...(signal && { signal }),
      ...(body !== undefined && {
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }),
    })
  } catch {
    throw new ApiError(0, 'offline')
  }
  if (res.status === 204) return undefined as T

  const data: unknown = await res.json().catch(() => {
    throw new ApiError(res.status, 'invalid_response')
  })
  if (!res.ok) {
    if (res.status === 401 && path !== '/me') window.dispatchEvent(new Event(SIGNED_OUT))
    const code = (data as { error?: unknown } | null)?.error
    throw new ApiError(res.status, typeof code === 'string' ? code : 'invalid_response')
  }
  return data as T
}
