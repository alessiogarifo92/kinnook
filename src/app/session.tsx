import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { api, ApiError, SIGNED_OUT } from '../lib/api.ts'
import { forgetMe, savedMe, saveMe, type Me } from '../lib/me.ts'

type Session =
  | { status: 'loading' }
  | { status: 'error'; error: unknown }
  /** `ended`: this device was connected, and somebody else disconnected it. */
  | { status: 'out'; ended: boolean }
  /** Without a connection `me` is the copy saved on the device. */
  | { status: 'in'; me: Me }

type SessionContext = {
  session: Session
  /**
   * Reads the member and the family again and returns them, or null if this device is not signed in. A failure keeps
   * what is already shown.
   */
  refresh: () => Promise<Me | null>
  /** Starts the session with the answer of a call that signed this device in. */
  signIn: (me: Me) => void
  /** Ends the session of this device. */
  logOut: () => Promise<void>
}

const Context = createContext<SessionContext>({
  session: { status: 'out', ended: false },
  refresh: async () => null,
  signIn: () => {},
  logOut: async () => {},
})

export const useSession = () => useContext(Context)

/** Who uses the app and their family. For screens shown only to signed-in members, which is every section. */
export function useMe() {
  const { session } = useSession()
  if (session.status !== 'in') throw new Error('useMe needs a signed-in member')
  return session.me
}

// What a failed `GET /me` changes, or null when what is shown stays.

/** The server does not know this device, or not any more. */
function whenSignedOut(current: Session): Session | null {
  if (current.status === 'out') return null
  return { status: 'out', ended: current.status === 'in' || savedMe() !== null }
}

/** No useful answer. The family, or a form that is being filled in, stays; a cold start uses the saved copy. */
function whenUnreachable(current: Session, error: unknown): Session | null {
  if (current.status === 'in' || current.status === 'out') return null
  const me = savedMe()
  return me ? { status: 'in', me } : { status: 'error', error }
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session>({ status: 'loading' })
  // The latest session, for callbacks that outlive the render they come from.
  const latest = useRef(session)
  // Counts the changes of session, so that a slow answer never overwrites a newer state.
  const version = useRef(0)

  const change = useCallback((next: Session) => {
    version.current++
    latest.current = next
    if (next.status === 'in') saveMe(next.me)
    if (next.status === 'out') forgetMe()
    setSession(next)
  }, [])

  const end = useCallback(() => {
    const next = whenSignedOut(latest.current)
    if (next) change(next)
  }, [change])

  const refresh = useCallback(async () => {
    const started = ++version.current
    let next: Session | null
    try {
      next = { status: 'in', me: await api<Me>('/me') }
    } catch (error) {
      const signedOut = error instanceof ApiError && error.status === 401
      next = signedOut ? whenSignedOut(latest.current) : whenUnreachable(latest.current, error)
    }
    if (next && started === version.current) change(next)
    return latest.current.status === 'in' ? latest.current.me : null
  }, [change])

  const signIn = useCallback((me: Me) => change({ status: 'in', me }), [change])

  const logOut = useCallback(async () => {
    await api('/logout', { method: 'POST' })
    change({ status: 'out', ended: false })
  }, [change])

  useEffect(() => {
    void refresh()
    const onVisible = () => document.visibilityState === 'visible' && void refresh()
    const onOnline = () => void refresh()
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('online', onOnline)
    window.addEventListener(SIGNED_OUT, end)
    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('online', onOnline)
      window.removeEventListener(SIGNED_OUT, end)
    }
  }, [refresh, end])

  return <Context value={{ session, refresh, signIn, logOut }}>{children}</Context>
}
