import { savedMe } from '../lib/me.ts'

/** The code this device is waiting for, with what was typed before it. */
export type Pending = {
  purpose: 'create' | 'recover'
  email: string
  /** Only to create a family. */
  familyName?: string
  memberName?: string
  sentAt: number
}

const KEY = 'kinnook.code'
/** As long as a code lasts. */
const KEPT_MS = 10 * 60 * 1000

export const PATHS = { create: '/crea-famiglia', recover: '/recupero' }
export const codePath = (purpose: Pending['purpose']) => `${PATHS[purpose]}/codice`

// An iPhone can close the installed app while the email is being read: what was typed waits on the device, but no longer
// than the code. Storage can be full or switched off; then the app only loses that.

export function savePending(pending: Pending) {
  try {
    localStorage.setItem(KEY, JSON.stringify(pending))
  } catch {
    // See above.
  }
}

export function forgetPending() {
  try {
    localStorage.removeItem(KEY)
  } catch {
    // See above.
  }
}

export function savedPending(): Pending | null {
  try {
    const pending = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Pending | null
    if (!pending) return null
    const age = Date.now() - pending.sentAt
    if (age >= 0 && age < KEPT_MS) return pending
    // The address does not stay longer than it is needed.
    localStorage.removeItem(KEY)
  } catch {
    // See above.
  }
  return null
}

/** Where the app starts instead of its first page: at the code, if this device is waiting for one. */
export function resumePath(path: string) {
  const pending = savedPending()
  return path === '/' && pending && !savedMe() ? codePath(pending.purpose) : null
}
