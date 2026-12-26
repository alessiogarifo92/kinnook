import { useSyncExternalStore } from 'react'
import { today } from '../lib/dates.ts'

const CHECK_MS = 30_000

function subscribe(check: () => void) {
  const timer = setInterval(check, CHECK_MS)
  document.addEventListener('visibilitychange', check)
  return () => {
    clearInterval(timer)
    document.removeEventListener('visibilitychange', check)
  }
}

/** The current day in a time zone. A screen left open past midnight, or opened again the day after, gets the new one. */
export const useToday = (timezone: string) => useSyncExternalStore(subscribe, () => today(timezone))
