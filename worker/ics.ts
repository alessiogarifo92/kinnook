import type { Schedule } from './lib/recurrence.ts'
import { localToUtc, vtimezone } from './lib/timezone.ts'

// Calendar feed in the iCalendar format (RFC 5545).

export type FeedEvent = Schedule & {
  id: string
  title: string
  /** `HH:MM`, or null when it lasts all day. */
  time: string | null
  /** Days of the series that were cancelled. */
  cancelled: string[]
  /** Names of the people it is for. */
  who: string[]
}

type Feed = { name: string; timezone: string; events: FeedEvent[]; now: Date }

const MAX_LINE_BYTES = 75
const encoder = new TextEncoder()

/** The value of a text property. Without this a title could add lines of its own to the calendar. */
export const escapeText = (text: string) =>
  text
    .replace(/[\\;,]/g, '\\$&')
    .replace(/\r\n|\r|\n/g, '\\n')
    .replace(/\p{Cc}/gu, '')

/** Splits a line longer than 75 bytes into continuation lines, which start with a space. */
export function foldLine(line: string) {
  let folded = ''
  let bytes = 0
  for (const character of line) {
    const size = encoder.encode(character).length
    if (bytes + size > MAX_LINE_BYTES) {
      folded += '\r\n '
      bytes = 1
    }
    folded += character
    bytes += size
  }
  return folded
}

const compactDate = (date: string) => date.replaceAll('-', '')
const compactTime = (time: string) => `T${time.replace(':', '')}00`
const utcStamp = (moment: Date) => moment.toISOString().replace(/[-:]|\.\d+/g, '')

function eventLines({ id, title, date, time, repeat, repeatUntil, cancelled, who }: FeedEvent, timezone: string, stamp: string) {
  const type = time === null ? 'VALUE=DATE' : `TZID=${timezone}`
  const value = (day: string) => compactDate(day) + (time === null ? '' : compactTime(time))
  // The end of a series has the type of its start, but a local time must be given in UTC.
  const until = repeatUntil && (time === null ? compactDate(repeatUntil) : utcStamp(localToUtc(repeatUntil, time, timezone)))
  return [
    'BEGIN:VEVENT',
    `UID:${id}@kinnook`,
    `DTSTAMP:${stamp}`,
    `DTSTART;${type}:${value(date)}`,
    ...(repeat ? [`RRULE:FREQ=${repeat.toUpperCase()}${until ? `;UNTIL=${until}` : ''}`] : []),
    ...(cancelled.length > 0 ? [`EXDATE;${type}:${cancelled.map(value).join(',')}`] : []),
    `SUMMARY:${escapeText(title)}`,
    ...(who.length > 0 ? [`DESCRIPTION:${escapeText(who.join(', '))}`] : []),
    'END:VEVENT',
  ]
}

export function buildCalendar({ name, timezone, events, now }: Feed) {
  const stamp = utcStamp(now)
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Kinnook//Kinnook//IT',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeText(`Kinnook ${name}`)}`,
    `X-WR-TIMEZONE:${timezone}`,
    ...vtimezone(timezone, now.getUTCFullYear()),
    ...events.flatMap((event) => eventLines(event, timezone, stamp)),
    'END:VCALENDAR',
  ]
  return lines.map((line) => `${foldLine(line)}\r\n`).join('')
}
