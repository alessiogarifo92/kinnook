import { useState } from 'react'
import { navigate } from '../app/router.tsx'
import { useSession } from '../app/session.tsx'
import { useAction } from '../app/useAction.ts'
import { api, ApiError } from '../lib/api.ts'
import { codePath, forgetPending, PATHS, savedPending, savePending, type Pending } from './pending.ts'

/** The code asked by email on a screen: what was typed before it, and how to ask for one. */
export function useCode(purpose: Pending['purpose'], step: string | undefined) {
  const action = useAction()
  const { refresh } = useSession()
  // What went wrong with the code says nothing about the form, and the other way round.
  const [lastStep, setLastStep] = useState(step)
  if (step !== lastStep) {
    setLastStep(step)
    action.clearError()
  }
  const [pending, setPending] = useState(() => {
    const saved = savedPending()
    return saved?.purpose === purpose ? saved : null
  })

  async function send(typed: Omit<Pending, 'purpose' | 'sentAt'>) {
    await api('/codes', { method: 'POST', body: { email: typed.email, purpose } })
    const next = { ...typed, purpose, sentAt: Date.now() }
    savePending(next)
    setPending(next)
  }

  return {
    ...action,
    pending,
    /** Sends the first code and opens the screen where it is typed. */
    ask: (typed: Omit<Pending, 'purpose' | 'sentAt'>) =>
      void action.run(async () => {
        // Told now, not after the code has been used for nothing.
        if (typed.familyName === '' || typed.memberName === '') throw new ApiError(400, 'invalid_name')
        await send(typed)
        // Unless they have gone elsewhere in the meantime.
        if (window.location.pathname === PATHS[purpose]) navigate(codePath(purpose))
      }),
    /** Uses the code. When the answer is lost it may have worked: then this device is signed in, and App leaves this screen. */
    use: async <T,>(path: string, body: object) => {
      try {
        return await api<T>(path, { method: 'POST', body })
      } catch (e) {
        const isRefused = e instanceof ApiError && e.status >= 400 && e.status < 500
        if (isRefused || !(await refresh())) throw e
        return null
      }
    },
    askAgain: () => void action.run(() => send(pending!)),
    forget: () => {
      forgetPending()
      setPending(null)
    },
  }
}
