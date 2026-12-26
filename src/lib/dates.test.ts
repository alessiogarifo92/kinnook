import { afterEach, describe, expect, it, vi } from 'vitest'
import { addDays, dayLabel, isDate, longDate, monthLabel, startOfWeek, today } from './dates.ts'

afterEach(() => vi.useRealTimers())

describe('today in the time zone of the family', () => {
  it.each([
    ['2026-12-26T22:59:00Z', '2026-12-26'],
    ['2026-12-26T23:00:00Z', '2026-12-27'],
    ['2027-07-01T21:59:00Z', '2027-07-01'],
    ['2027-07-01T22:00:00Z', '2027-07-02'],
  ])('at %s it is %s in Rome', (now, expected) => {
    vi.useFakeTimers({ now: new Date(now) })
    expect(today('Europe/Rome')).toBe(expected)
  })
})

it('adds days across months, years and clock changes', () => {
  expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
  expect(addDays('2027-03-27', 2)).toBe('2027-03-29')
  expect(addDays('2027-11-01', -2)).toBe('2027-10-30')
})

it.each([
  ['2026-12-21', '2026-12-21'],
  ['2026-12-26', '2026-12-21'],
  ['2026-12-27', '2026-12-21'],
  ['2027-01-01', '2026-12-28'],
])('the week of %s starts on Monday %s', (date, monday) => {
  expect(startOfWeek(date)).toBe(monday)
})

it('writes dates in Italian', () => {
  expect(dayLabel('2026-12-26')).toBe('Sabato 26')
  expect(longDate('2026-12-26')).toBe('Sabato 26 dicembre')
  expect(monthLabel('2026-12-26')).toBe('Dicembre 2026')
})

it('knows real dates', () => {
  expect(['2028-02-29', '2027-02-29', 'nuovo', '2027-1-1'].map(isDate)).toEqual([true, false, false, false])
})
