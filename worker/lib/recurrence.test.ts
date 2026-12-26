import { describe, expect, it } from 'vitest'
import { isDate } from './dates.ts'
import { occurrenceDates, type Schedule } from './recurrence.ts'

const every = (repeat: Schedule['repeat'], date: string, repeatUntil: string | null = null): Schedule => ({ date, repeat, repeatUntil })

it.each([
  ['2026-02-28', true],
  ['2028-02-29', true],
  ['2026-02-29', false],
  ['2026-02-31', false],
  ['2026-13-01', false],
  ['2026-1-1', false],
  ['', false],
])('knows whether %j is a real date', (date, expected) => {
  expect(isDate(date)).toBe(expected)
})

describe('an event that does not repeat', () => {
  it.each([
    ['2026-12-26', '2026-12-26', ['2026-12-26']],
    ['2026-12-20', '2026-12-31', ['2026-12-26']],
    ['2026-12-27', '2026-12-31', []],
    ['2026-12-01', '2026-12-25', []],
  ])('from %s to %s', (from, to, expected) => {
    expect(occurrenceDates(every(null, '2026-12-26'), from, to)).toEqual(expected)
  })
})

describe('daily and weekly', () => {
  it('starts on its first day and never before', () => {
    expect(occurrenceDates(every('daily', '2026-12-30'), '2026-12-01', '2027-01-02')).toEqual([
      '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02',
    ])
  })

  it('keeps the weekday years later', () => {
    expect(occurrenceDates(every('weekly', '2020-01-06'), '2026-12-22', '2027-01-05')).toEqual(['2026-12-28', '2027-01-04'])
  })

  it('includes the last day of a series that ends', () => {
    expect(occurrenceDates(every('weekly', '2026-12-07', '2026-12-21'), '2026-12-01', '2027-01-31')).toEqual([
      '2026-12-07', '2026-12-14', '2026-12-21',
    ])
    expect(occurrenceDates(every('daily', '2026-12-07', '2026-12-21'), '2026-12-22', '2026-12-31')).toEqual([])
  })

  // Europe/Rome changes the clocks on 2027-03-28 and 2027-10-31.
  it.each([
    ['2027-03-27', '2027-03-29', ['2027-03-27', '2027-03-28', '2027-03-29']],
    ['2027-10-30', '2027-11-01', ['2027-10-30', '2027-10-31', '2027-11-01']],
  ])('neither loses nor repeats a day when the clocks change (%s)', (from, to, expected) => {
    expect(occurrenceDates(every('daily', '2026-12-01'), from, to)).toEqual(expected)
  })
})

describe('monthly', () => {
  it('skips the months without the 31st', () => {
    expect(occurrenceDates(every('monthly', '2026-12-31'), '2026-12-01', '2027-08-31')).toEqual([
      '2026-12-31', '2027-01-31', '2027-03-31', '2027-05-31', '2027-07-31', '2027-08-31',
    ])
  })

  it('has the 29th of February only in leap years', () => {
    const rent = every('monthly', '2027-01-29')
    expect(occurrenceDates(rent, '2027-02-01', '2027-03-31')).toEqual(['2027-03-29'])
    expect(occurrenceDates(rent, '2028-02-01', '2028-03-31')).toEqual(['2028-02-29', '2028-03-29'])
  })

  it('finds a day in the first and last month asked for', () => {
    expect(occurrenceDates(every('monthly', '2026-01-15'), '2026-11-16', '2027-01-15')).toEqual(['2026-12-15', '2027-01-15'])
  })
})

describe('yearly', () => {
  it('comes back on the same day', () => {
    expect(occurrenceDates(every('yearly', '1948-05-02'), '2026-01-01', '2027-12-31')).toEqual(['2026-05-02', '2027-05-02'])
    expect(occurrenceDates(every('yearly', '1948-05-02'), '2026-05-03', '2027-05-01')).toEqual([])
  })

  it('skips the years without the 29th of February', () => {
    expect(occurrenceDates(every('yearly', '2024-02-29'), '2024-01-01', '2032-12-31')).toEqual([
      '2024-02-29', '2028-02-29', '2032-02-29',
    ])
  })
})
