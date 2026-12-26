import { addDays, daysBetween, isDate } from './dates.ts'

export const REPEATS = ['daily', 'weekly', 'monthly', 'yearly'] as const

/** When an event happens: from `date`, once or repeating until `repeatUntil` (included) or for ever. */
export type Schedule = { date: string; repeat: (typeof REPEATS)[number] | null; repeatUntil: string | null }

const monthNumber = (date: string) => Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1

/**
 * The days between `from` and `to`, both included, on which an event happens. Like RRULE, a monthly or yearly event
 * skips the months without its day. Cancelled occurrences are not known here.
 */
export function occurrenceDates({ date, repeat, repeatUntil }: Schedule, from: string, to: string) {
  const first = from > date ? from : date
  const last = repeatUntil !== null && repeatUntil < to ? repeatUntil : to
  const dates: string[] = []

  if (repeat === null) {
    if (date >= first && date <= last) dates.push(date)
  } else if (repeat === 'daily' || repeat === 'weekly') {
    const step = repeat === 'daily' ? 1 : 7
    const start = addDays(date, Math.ceil(daysBetween(date, first) / step) * step)
    for (let day = start; day <= last; day = addDays(day, step)) dates.push(day)
  } else {
    const step = repeat === 'monthly' ? 1 : 12
    const start = monthNumber(date)
    let month = start + Math.floor((monthNumber(first) - start) / step) * step
    for (; month <= monthNumber(last); month += step) {
      const day = `${Math.floor(month / 12)}-${String((month % 12) + 1).padStart(2, '0')}-${date.slice(8)}`
      if (day >= first && day <= last && isDate(day)) dates.push(day)
    }
  }
  return dates
}
