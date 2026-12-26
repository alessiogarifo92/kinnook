export type Member = { id: string; name: string; color: string; removed: boolean }

/** Answer of `GET /me`. */
export type Me = {
  /** Who uses this device. */
  member: Member
  family: { id: string; name: string; currency: string; timezone: string }
  /** Everyone, in order of arrival. Removed members are still here because old expenses and events name them. */
  members: Member[]
}

/** How to show somebody who has just joined, before this phone knows them. */
export const UNKNOWN = { name: 'Qualcuno', color: '#222222' }

const KEY = 'kinnook.me'

// The last answer of `GET /me` stays on the device, so that the app opens without a connection. Storage can be full or
// switched off; then the app only loses that.

export function saveMe(me: Me) {
  try {
    localStorage.setItem(KEY, JSON.stringify(me))
  } catch {
    // See above.
  }
}

export function savedMe(): Me | null {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? 'null') as Me | null
  } catch {
    return null
  }
}

export function forgetMe() {
  try {
    localStorage.removeItem(KEY)
  } catch {
    // See above.
  }
}
