import { useCallback, useEffect, useState } from 'react'
import { api, TIMEOUT_MS } from '../lib/api.ts'

type Options = {
  /** Reads again this often while the app is visible, and also as `whenBack`. */
  everyMs?: number
  /** Reads again when the app or the connection comes back. */
  whenBack?: boolean
  /** Id of the family on screen, for the routes that check it (src/lib/api.ts). */
  family?: string
}

type Answer<T> = { key: string; data?: T; error?: unknown }

/**
 * Reads an API path for a screen. Neither `data` nor `error` is there while the first answer is on its way; `reload`
 * starts over. When it reads again by itself and that fails, what was read before stays.
 */
export function useApi<T>(path: string, { everyMs, whenBack = everyMs !== undefined, family }: Options = {}) {
  const [attempt, setAttempt] = useState(0)
  const [answer, setAnswer] = useState<Answer<T> | null>(null)
  const key = `${attempt} ${path}`

  useEffect(() => {
    let left = false
    let latest = 0
    async function load() {
      const started = ++latest
      const next: Answer<T> = await api<T>(path, { signal: AbortSignal.timeout(TIMEOUT_MS), ...(family !== undefined && { family }) }).then(
        (data) => ({ key, data }),
        (error: unknown) => ({ key, error }),
      )
      if (left || started !== latest) return
      setAnswer((shown) => (next.error !== undefined && shown?.key === key && shown.data !== undefined ? shown : next))
    }
    void load()
    const whenVisible = () => document.visibilityState === 'visible' && void load()
    const timer = everyMs === undefined ? undefined : setInterval(whenVisible, everyMs)
    if (whenBack) {
      document.addEventListener('visibilitychange', whenVisible)
      window.addEventListener('online', whenVisible)
    }
    return () => {
      left = true
      clearInterval(timer)
      document.removeEventListener('visibilitychange', whenVisible)
      window.removeEventListener('online', whenVisible)
    }
  }, [path, key, everyMs, whenBack, family])

  const reload = useCallback(() => setAttempt((n) => n + 1), [])
  // An answer for another path is not shown, not even for a moment.
  const current = answer?.key === key ? answer : null
  return { data: current?.data, error: current?.error, reload }
}
