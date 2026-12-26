import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { api, ApiError, SIGNED_OUT } from '../lib/api.ts'
import type { Me } from '../lib/me.ts'

type Session = { status: 'loading' } | { status: 'error'; error: unknown } | { status: 'out' } | { status: 'in'; me: Me }

type SessionContext = {
  session: Session
  /** Reads the member and the family again. A failure keeps what is already shown. */
  refresh: () => Promise<void>
  /** Starts the session with the answer of a call that signed this device in. */
  signIn: (me: Me) => void
  /** Ends the session of this device. */
  logOut: () => Promise<void>
}

const Context = createContext<SessionContext>({
  session: { status: 'out' },
  refresh: async () => {},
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

export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session>({ status: 'loading' })
  // Counts the changes of session, so that a slow answer never overwrites a newer state.
  const version = useRef(0)

  const change = useCallback((next: Session) => {
    version.current++
    setSession(next)
  }, [])

  const refresh = useCallback(async () => {
    const started = ++version.current
    let next: Session
    try {
      next = { status: 'in', me: await api<Me>('/me') }
    } catch (error) {
      const signedOut = error instanceof ApiError && error.status === 401
      next = signedOut ? { status: 'out' } : { status: 'error', error }
    }
    if (started !== version.current) return
    setSession((current) => (next.status === 'error' && current.status === 'in' ? current : next))
  }, [])

  const signIn = useCallback((me: Me) => change({ status: 'in', me }), [change])

  const logOut = useCallback(async () => {
    await api('/logout', { method: 'POST' })
    change({ status: 'out' })
  }, [change])

  useEffect(() => {
    void refresh()
    const onVisible = () => document.visibilityState === 'visible' && void refresh()
    const onOnline = () => void refresh()
    const onSignedOut = () => change({ status: 'out' })
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('online', onOnline)
    window.addEventListener(SIGNED_OUT, onSignedOut)
    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('online', onOnline)
      window.removeEventListener(SIGNED_OUT, onSignedOut)
    }
  }, [refresh, change])

  return <Context value={{ session, refresh, signIn, logOut }}>{children}</Context>
}
