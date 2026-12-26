import { describe, expect, it } from 'vitest'
import { localToUtc, offsetOf, vtimezone } from './timezone.ts'

const rome = offsetOf('Europe/Rome')

describe('localToUtc in Europe/Rome', () => {
  it.each([
    ['winter', '2026-12-26', '09:30', '2026-12-26T08:30:00.000Z'],
    ['summer', '2027-07-01', '09:30', '2027-07-01T07:30:00.000Z'],
    ['just after midnight', '2027-07-01', '00:30', '2027-06-30T22:30:00.000Z'],
    ['just before the clocks go forward', '2027-03-28', '01:59', '2027-03-28T00:59:00.000Z'],
    ['just after the clocks go forward', '2027-03-28', '03:00', '2027-03-28T01:00:00.000Z'],
    // RFC 5545, 3.3.5: a time that does not exist uses the offset before the gap; one that happens twice is the first.
    ['a time that the change skips', '2027-03-28', '02:30', '2027-03-28T01:30:00.000Z'],
    ['a time that happens twice', '2027-10-31', '02:30', '2027-10-31T00:30:00.000Z'],
    ['just after the clocks go back', '2027-10-31', '03:00', '2027-10-31T02:00:00.000Z'],
    ['the evening of a change', '2027-10-31', '20:00', '2027-10-31T19:00:00.000Z'],
  ])('%s', (_, date, time, expected) => {
    expect(localToUtc(date, time, rome).toISOString()).toBe(expected)
  })
})

describe('vtimezone', () => {
  it('describes Europe/Rome with the European rule', () => {
    expect(vtimezone('Europe/Rome', 2026, rome)).toEqual([
      'BEGIN:VTIMEZONE',
      'TZID:Europe/Rome',
      'BEGIN:DAYLIGHT',
      'DTSTART:19700329T020000',
      'TZOFFSETFROM:+0100',
      'TZOFFSETTO:+0200',
      'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU',
      'END:DAYLIGHT',
      'BEGIN:STANDARD',
      'DTSTART:19701025T030000',
      'TZOFFSETFROM:+0200',
      'TZOFFSETTO:+0100',
      'RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU',
      'END:STANDARD',
      'END:VTIMEZONE',
    ])
  })

  it('gives the same rule whatever the year', () => {
    for (let year = 2027; year < 2040; year++) expect(vtimezone('Europe/Rome', year, rome)).toEqual(vtimezone('Europe/Rome', 2026, rome))
  })

  it('works for a rule that counts from the start of the month, and for a zone without changes', () => {
    expect(vtimezone('America/New_York', 2026, offsetOf('America/New_York'))).toEqual(
      expect.arrayContaining(['RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU', 'RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU', 'DTSTART:19700308T020000']),
    )
    expect(vtimezone('Asia/Tokyo', 2026, offsetOf('Asia/Tokyo'))).toEqual([
      'BEGIN:VTIMEZONE', 'TZID:Asia/Tokyo', 'BEGIN:STANDARD', 'DTSTART:19700101T000000', 'TZOFFSETFROM:+0900',
      'TZOFFSETTO:+0900', 'END:STANDARD', 'END:VTIMEZONE',
    ])
  })
})
