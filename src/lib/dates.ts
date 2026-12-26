// Dates are `YYYY-MM-DD` strings in the time zone of the family. They compare as strings; the arithmetic runs in UTC, so
// that the clocks of the device never matter.

const DAY_MS = 24 * 60 * 60 * 1000
const parse = (date: string) => Date.parse(`${date}T00:00:00Z`)

/** The Swedish format is `YYYY-MM-DD`. */
export const today = (timezone: string) => new Date().toLocaleDateString('sv-SE', { timeZone: timezone })

export function isDate(value: string) {
  const ms = /^\d{4}-\d\d-\d\d$/.test(value) ? parse(value) : NaN
  return !Number.isNaN(ms) && new Date(ms).toISOString().startsWith(value)
}

export const addDays = (date: string, days: number) => new Date(parse(date) + days * DAY_MS).toISOString().slice(0, 10)

/** Grows by one every day. */
export const dayNumber = (date: string) => parse(date) / DAY_MS

/** The Monday on or before a date. */
export const startOfWeek = (date: string) => addDays(date, -((new Date(parse(date)).getUTCDay() + 6) % 7))

function format(date: string, options: Intl.DateTimeFormatOptions) {
  const text = new Date(parse(date)).toLocaleDateString('it-IT', { ...options, timeZone: 'UTC' })
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/** "Sabato 26" */
export const dayLabel = (date: string) => format(date, { weekday: 'long', day: 'numeric' })
/** "Sabato 26 dicembre" */
export const longDate = (date: string) => format(date, { weekday: 'long', day: 'numeric', month: 'long' })
/** "26 dicembre 2026" */
export const fullDate = (date: string) => format(date, { day: 'numeric', month: 'long', year: 'numeric' })
/** "Dicembre 2026" */
export const monthLabel = (date: string) => format(date, { month: 'long', year: 'numeric' })
/** "sab" */
export const shortWeekday = (date: string) => format(date, { weekday: 'short' }).toLowerCase()
