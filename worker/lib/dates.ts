// Local calendar dates (`YYYY-MM-DD`). They compare as strings, and the arithmetic never depends on a time zone.

const DAY_MS = 24 * 60 * 60 * 1000

const parse = (date: string) => Date.parse(`${date}T00:00:00Z`)

/** Whether it is a real date in the form `YYYY-MM-DD`. */
export function isDate(value: string) {
  const ms = /^\d{4}-\d\d-\d\d$/.test(value) ? parse(value) : NaN
  return !Number.isNaN(ms) && new Date(ms).toISOString().startsWith(value)
}

export const addDays = (date: string, days: number) => new Date(parse(date) + days * DAY_MS).toISOString().slice(0, 10)

/** Days from `from` to `to`; negative when `to` comes first. */
export const daysBetween = (from: string, to: string) => (parse(to) - parse(from)) / DAY_MS
