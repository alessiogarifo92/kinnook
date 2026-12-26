import { describe, expect, it, vi } from 'vitest'
import { buildCalendar, escapeText, foldLine, type FeedEvent } from './ics.ts'

const NOW = new Date('2026-12-26T10:00:00.000Z')
const dentist: FeedEvent = {
  id: 'e1', title: 'Dentista', date: '2027-01-11', time: '17:00', repeat: null, repeatUntil: null, cancelled: [], who: ['Marta'],
}
const build = (...events: FeedEvent[]) => buildCalendar({ name: 'Rossi', timezone: 'Europe/Rome', events, now: NOW })
/** The lines of the first VEVENT. */
function lines(event: Partial<FeedEvent>) {
  const all = build({ ...dentist, ...event }).split('\r\n')
  return all.slice(all.indexOf('BEGIN:VEVENT') + 1, all.indexOf('END:VEVENT'))
}

it('wraps the events in a calendar with its time zone', () => {
  const text = build(dentist, { ...dentist, id: 'e2' })
  expect(text.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:')).toBe(true)
  expect(text.endsWith('END:VEVENT\r\nEND:VCALENDAR\r\n')).toBe(true)
  expect(text).toContain('\r\nX-WR-CALNAME:Kinnook Rossi\r\n')
  expect(text.indexOf('END:VTIMEZONE')).toBeLessThan(text.indexOf('BEGIN:VEVENT'))
  expect(text.replaceAll('\r\n', '')).not.toMatch(/[\r\n]/)
})

it('writes a timed event in local time', () => {
  expect(lines({})).toEqual([
    'UID:e1@kinnook',
    'DTSTAMP:20261226T100000Z',
    'DTSTART;TZID=Europe/Rome:20270111T170000',
    'SUMMARY:Dentista',
    'DESCRIPTION:Marta',
  ])
})

it('writes an all-day event as a date, for everyone', () => {
  expect(lines({ time: null, who: ['Marta', 'Luca'] })).toEqual([
    'UID:e1@kinnook',
    'DTSTAMP:20261226T100000Z',
    'DTSTART;VALUE=DATE:20270111',
    'SUMMARY:Dentista',
    'DESCRIPTION:Marta\\, Luca',
  ])
})

it('leaves out the description when nobody is left', () => {
  expect(lines({ who: [] }).join()).not.toContain('DESCRIPTION')
})

describe('recurrence', () => {
  it.each([
    ['daily', 'RRULE:FREQ=DAILY'],
    ['weekly', 'RRULE:FREQ=WEEKLY'],
    ['monthly', 'RRULE:FREQ=MONTHLY'],
    ['yearly', 'RRULE:FREQ=YEARLY'],
  ] as const)('%s', (repeat, rule) => {
    expect(lines({ repeat })).toContain(rule)
  })

  it('ends a timed series in UTC, with the offset of its last day', () => {
    expect(lines({ repeat: 'weekly', repeatUntil: '2027-03-22' })).toContain('RRULE:FREQ=WEEKLY;UNTIL=20270322T160000Z')
    expect(lines({ repeat: 'weekly', repeatUntil: '2027-04-05' })).toContain('RRULE:FREQ=WEEKLY;UNTIL=20270405T150000Z')
  })

  it('ends an all-day series with a date', () => {
    expect(lines({ time: null, repeat: 'yearly', repeatUntil: '2030-01-11' })).toContain('RRULE:FREQ=YEARLY;UNTIL=20300111')
  })

  it('lists cancelled days in the same form as the start', () => {
    const cancelled = ['2027-01-18', '2027-03-29']
    expect(lines({ repeat: 'weekly', cancelled })).toContain('EXDATE;TZID=Europe/Rome:20270118T170000,20270329T170000')
    expect(lines({ repeat: 'weekly', cancelled, time: null })).toContain('EXDATE;VALUE=DATE:20270118,20270329')
  })
})

it('creates one formatter, whatever the number of events: they are what costs most', () => {
  const format = vi.spyOn(Intl, 'DateTimeFormat')
  try {
    build(...Array.from({ length: 50 }, (_, i) => ({ ...dentist, id: `e${i}`, repeat: 'weekly' as const, repeatUntil: '2027-03-22' })))
    expect(format).toHaveBeenCalledTimes(1)
  } finally {
    format.mockRestore()
  }
})

describe('text', () => {
  it('escapes what has a meaning in the format', () => {
    expect(escapeText('Pane; latte, uova \\ "ok": sì\r\nBEGIN:VEVENT\nx')).toBe(
      'Pane\\; latte\\, uova \\\\ "ok": sì\\nBEGIN:VEVENT\\nx',
    )
  })

  it('drops the other control characters, which the format forbids', () => {
    expect(escapeText('a\u0000b\u0007c\u007f')).toBe('abc')
  })

  it('cannot be left by a title or a name', () => {
    const text = build({ ...dentist, title: 'x\r\nEND:VEVENT\r\nBEGIN:VEVENT', who: ['y\nUID:z'] })
    expect(text.match(/^BEGIN:VEVENT/gm)).toHaveLength(1)
    expect(text.match(/^UID:/gm)).toHaveLength(1)
  })

  it.each(['a'.repeat(300), 'è'.repeat(120), '👨‍👩‍👧 cena '.repeat(30), 'a'.repeat(74) + 'è', 'è'.repeat(34), '€'.repeat(23), '👨‍👩‍👧'.repeat(4)])(
    'folds long lines at 75 bytes without cutting a character',
    (value) => {
      const line = `SUMMARY:${value}`
      const folded = foldLine(line)
      const bytes = folded.split('\r\n').map((part) => new TextEncoder().encode(part).length)
      expect(Math.max(...bytes)).toBeLessThanOrEqual(75)
      expect(folded).not.toContain('\uFFFD')
      expect(folded.replaceAll('\r\n ', '')).toBe(line)
    },
  )

  it('does not fold a line of exactly 75 bytes', () => {
    for (const line of ['a'.repeat(75), 'è'.repeat(37) + 'a', '€'.repeat(25), '']) expect(foldLine(line)).toBe(line)
  })

  it('does not go through a short line character by character', () => {
    const characters = vi.spyOn(String.prototype, Symbol.iterator)
    try {
      foldLine('DTSTART;TZID=Europe/Rome:20270111T170000')
      expect(characters).not.toHaveBeenCalled()
    } finally {
      characters.mockRestore()
    }
  })
})
