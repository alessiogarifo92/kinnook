import { useCallback, useEffect, useState } from 'react'
import { api } from '../lib/api.ts'

type Answer<T> = { key: string; data?: T; error?: unknown }

/**
 * Reads an API path for a screen. Neither `data` nor `error` is there while the first answer is on its way; `reload`
 * starts over. With `everyMs` it keeps reading while the app is visible, and at once when the app or the connection
 * comes back; if that fails, what was read before stays.
 */
export function useApi<T>(path: string, { everyMs }: { everyMs?: number } = {}) {
  const [attempt, setAttempt] = useState(0)
  const [answer, setAnswer] = useState<Answer<T> | null>(null)
  const key = `${attempt} ${path}`

  useEffect(() => {
    let left = false
    let latest = 0
    async function load() {
      const started = ++latest
      const next: Answer<T> = await api<T>(path).then(
        (data) => ({ key, data }),
        (error: unknown) => ({ key, error }),
      )
      if (left || started !== latest) return
      setAnswer((shown) => (next.error !== undefined && shown?.key === key && shown.data !== undefined ? shown : next))
    }
    void load()
    const whenVisible = () => document.visibilityState === 'visible' && void load()
    const timer = everyMs === undefined ? undefined : setInterval(whenVisible, everyMs)
    if (everyMs !== undefined) {
      document.addEventListener('visibilitychange', whenVisible)
      window.addEventListener('online', whenVisible)
    }
    return () => {
      left = true
      clearInterval(timer)
      document.removeEventListener('visibilitychange', whenVisible)
      window.removeEventListener('online', whenVisible)
    }
  }, [path, key, everyMs])

  const reload = useCallback(() => setAttempt((n) => n + 1), [])
  // An answer for another path is not shown, not even for a moment.
  const current = answer?.key === key ? answer : null
  return { data: current?.data, error: current?.error, reload }
}
