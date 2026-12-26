import { useState } from 'react'
import { api, ApiError, TIMEOUT_MS } from '../lib/api.ts'
import { errorMessage } from '../lib/messages.ts'
import { useMe } from './session.tsx'

/**
 * For the form that changes something saved. `save` refuses to undo what somebody else did after `opened` was read: then
 * `current` becomes what is saved now, from `path`, and `warning` says so. Start the form again with `current.version` as
 * its key and show the warning. If that cannot be read either, what was typed stays, with the reason.
 */
export function useChange<T extends { version: number }>(opened: T, path: string) {
  const { family } = useMe()
  const [current, setCurrent] = useState(opened)
  const [warning, setWarning] = useState<string | null>(null)
  // One id for every try, so that a change whose answer was lost is not taken for one of somebody else.
  const [saveId] = useState(() => crypto.randomUUID())

  /** `to` is the path that takes the change, when it is not the one it is read from. */
  async function save(input: object, to = path) {
    try {
      const signal = AbortSignal.timeout(TIMEOUT_MS)
      await api(to, { method: 'PUT', body: { ...input, version: current.version, saveId }, family: family.id, signal })
    } catch (e) {
      if (e instanceof ApiError && e.status === 409 && e.code.endsWith('_changed')) {
        setCurrent(await api<T>(path, { family: family.id, signal: AbortSignal.timeout(TIMEOUT_MS) }))
        setWarning(errorMessage(e))
      }
      throw e
    }
  }

  return { current, warning, save }
}
