const MINUTE_MS = 60 * 1000
const DAY_MS = 24 * 60 * MINUTE_MS

/** Minutes ahead of UTC, as a function of the moment. */
export type Offset = (ms: number) => number

/** The offset of a time zone. Creating it is slow: do it once per request. */
export function offsetOf(timezone: string): Offset {
  const format = new Intl.DateTimeFormat('en-US', { timeZone: timezone, timeZoneName: 'longOffset' })
  return (ms) => {
    // "GMT+01:00", or just "GMT".
    const name = format.formatToParts(ms).find(({ type }) => type === 'timeZoneName')!.value
    const [, sign, hours, minutes] = /([+-])(\d\d):(\d\d)/.exec(name) ?? [null, '+', '0', '0']
    return (sign === '-' ? -1 : 1) * (Number(hours) * 60 + Number(minutes))
  }
}

/**
 * The moment of a local wall time. As in RFC 5545, a time skipped when the clocks go forward uses the offset before the
 * change, and one that happens twice when they go back is the first.
 */
export function localToUtc(date: string, time: string, offset: Offset) {
  const local = Date.parse(`${date}T${time}:00Z`)
  const before = offset(local - DAY_MS)
  const after = offset(local + DAY_MS)
  const early = local - before * MINUTE_MS
  const late = local - after * MINUTE_MS
  return new Date(offset(early) !== before && offset(late) === after ? late : early)
}

const pad = (n: number) => String(n).padStart(2, '0')
const formatOffset = (minutes: number) =>
  `${minutes < 0 ? '-' : '+'}${pad(Math.floor(Math.abs(minutes) / 60))}${pad(Math.abs(minutes) % 60)}`

/** The first minute after a change of offset between two moments. */
function findChange(offset: Offset, from: number, to: number) {
  const before = offset(from)
  while (to - from > MINUTE_MS) {
    const middle = from + Math.floor((to - from) / 2 / MINUTE_MS) * MINUTE_MS
    if (offset(middle) === before) from = middle
    else to = middle
  }
  return to
}

/** One yearly change of the clocks. It starts in 1970, the usual anchor, on the day the rule gives for that year. */
function observance(at: number, from: number, to: number) {
  const local = new Date(at + from * MINUTE_MS)
  const month = local.getUTCMonth()
  const day = local.getUTCDate()
  const weekday = local.getUTCDay()
  // A change in the last days of a month is on its last such weekday; any other counts from the start.
  const week = day > 24 ? -1 : Math.ceil(day / 7)

  const anchor = new Date(Date.UTC(1970, week === -1 ? month + 1 : month, week === -1 ? 0 : 1))
  const toWeekday = week === -1 ? -((anchor.getUTCDay() - weekday + 7) % 7) : ((weekday - anchor.getUTCDay() + 7) % 7) + (week - 1) * 7
  anchor.setUTCDate(anchor.getUTCDate() + toWeekday)
  const start = `${anchor.toISOString().slice(0, 10)}T${local.toISOString().slice(11, 19)}`

  const kind = to > from ? 'DAYLIGHT' : 'STANDARD'
  return [
    `BEGIN:${kind}`,
    `DTSTART:${start.replace(/[-:]/g, '')}`,
    `TZOFFSETFROM:${formatOffset(from)}`,
    `TZOFFSETTO:${formatOffset(to)}`,
    `RRULE:FREQ=YEARLY;BYMONTH=${month + 1};BYDAY=${week}${['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'][weekday]}`,
    `END:${kind}`,
  ]
}

/** The VTIMEZONE lines of a zone, with the rules it follows in `year`. */
export function vtimezone(timezone: string, year: number, offset: Offset) {
  const months = Array.from({ length: 13 }, (_, month) => Date.UTC(year, month))
  const changes = months.slice(1).flatMap((end, i) => {
    const start = months[i]!
    return offset(start) === offset(end) ? [] : observance(findChange(offset, start, end), offset(start), offset(end))
  })
  const fixed = formatOffset(offset(months[0]!))
  return [
    'BEGIN:VTIMEZONE',
    `TZID:${timezone}`,
    ...(changes.length > 0
      ? changes
      : ['BEGIN:STANDARD', 'DTSTART:19700101T000000', `TZOFFSETFROM:${fixed}`, `TZOFFSETTO:${fixed}`, 'END:STANDARD']),
    'END:VTIMEZONE',
  ]
}
